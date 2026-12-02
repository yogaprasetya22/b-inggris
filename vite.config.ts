import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  askAntigravityTutor,
  parseImageDataUrl,
  isKnownModel,
  listAiModels,
  prewarmModel,
  tutorModelContext,
  checkPracticeAnswer,
  isFollowUpRequest,
  findLessonAndQuestion,
  prewarmAntigravityWorker,
} from './src/utils/aiTutor.ts';
import {
  addExampleQa,
  addQuestionExamples,
  appendAiThread,
  deleteAiThreadTurn,
  getAiThread,
  getCurriculumFromDb,
  getFullProgress,
  getHandbookFromDb,
  getMethodCardsFromDb,
  getQuestionExamples,
  getUiConfigFromDb,
  saveAiEvaluationForQuestion,
  saveSubmittedProgress,
  setActiveContext,
} from './src/utils/db.ts';
import {
  evaluateLesson,
  getStudentCurriculum,
  buildTutorMemory,
  gradeWithAi,
  lastTutorRequest,
  requestNewSet,
  resolveStudent,
  startStockFiller,
  studentExists,
} from './src/utils/learning.ts';
import {
  lookupAndBuildHandbookEntry,
  syncPopularInternetBatch,
} from './src/utils/internetHandbook.ts';
import { getQuestionDeepExplanation } from './src/utils/explanations.ts';

const ttsCache = new Map<string, Buffer>();

function readJsonBody(req: IncomingMessage): Promise<Record<string, any>> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function teacherSyncPlugin(): Plugin {
  return {
    name: 'teacher-sync-plugin',
    configureServer(server) {
      prewarmAntigravityWorker();
      void listAiModels().catch(() => {});
      startStockFiller();
      // Model pilihan dari navbar berlaku untuk semua panggilan tutor dalam request ini
      server.middlewares.use((req, _res, next) => {
        const chosen = String(req.headers['x-ai-model'] || '');
        tutorModelContext.run(isKnownModel(chosen) ? chosen : undefined, next);
      });
      server.middlewares.use(async (req, res, next) => {
        const urlPath = req.url?.split('?')[0];

        if (urlPath === '/api/ai-models' && req.method === 'GET') {
          try {
            sendJson(res, 200, { ok: true, ...(await listAiModels()) });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Gagal membaca model' });
          }
          return;
        }

        if (urlPath === '/api/ai-models/prewarm' && req.method === 'POST') {
          const incoming = await readJsonBody(req).catch(() => ({} as Record<string, any>));
          prewarmModel(String(incoming.model || ''));
          sendJson(res, 200, { ok: true });
          return;
        }
        // Kode siswa dikirim browser lewat header; dipakai semua endpoint progres
        const headerStudent = String(req.headers['x-student-id'] || '');
        const currentStudent = () => resolveStudent(headerStudent).studentId;

        if (urlPath === '/api/student/init' && req.method === 'POST') {
          const { studentId, isNew } = resolveStudent(headerStudent, { allowCreate: true });
          sendJson(res, 200, { ok: true, studentId, isNew });
          return;
        }

        if (urlPath === '/api/student/restore' && req.method === 'POST') {
          const incoming = await readJsonBody(req).catch(() => ({} as Record<string, any>));
          const code = String(incoming.code || '').trim().toUpperCase();
          if (!studentExists(code)) {
            sendJson(res, 404, { ok: false, error: 'Kode tidak ditemukan.' });
            return;
          }
          sendJson(res, 200, { ok: true, studentId: code });
          return;
        }

        if (urlPath === '/api/lesson/new-set' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const studentId = currentStudent();
            const { source } = await requestNewSet(studentId, Number(incoming.lessonId));
            sendJson(res, 200, { ok: true, source, curriculum: getStudentCurriculum(studentId) });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Gagal' });
          }
          return;
        }

        if (urlPath === '/api/practice-check' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const result = await checkPracticeAnswer({
              lessonId: Number(incoming.lessonId),
              questionId: String(incoming.questionId || ''),
              exercise: incoming.exercise || {},
              userAnswer: String(incoming.userAnswer || ''),
            });
            sendJson(res, 200, { ok: true, ...result });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Gagal memeriksa' });
          }
          return;
        }

        if (urlPath === '/api/ai-grade' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const studentId = currentStudent();
            const result = await gradeWithAi({
              studentId,
              lessonId: Number(incoming.lessonId),
              questionId: String(incoming.questionId || ''),
              userAnswer: String(incoming.userAnswer || ''),
            });
            sendJson(res, 200, {
              ok: true,
              ...result,
              curriculum: result.status?.unlockedNext != null ? getStudentCurriculum(studentId) : undefined,
            });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Penilaian AI gagal' });
          }
          return;
        }

        if (urlPath === '/api/tts' && req.method === 'GET') {
          try {
            const parsed = new URL(req.url || '/', 'http://localhost');
            const text = (parsed.searchParams.get('text') || '').trim().slice(0, 200);
            const slow = parsed.searchParams.get('slow') === '1';

            if (!text) {
              sendJson(res, 400, { ok: false, error: 'Missing text parameter' });
              return;
            }

            const speed = slow ? '0.24' : '1';
            const cacheKey = `${speed}:${text.toLowerCase()}`;

            const cached = ttsCache.get(cacheKey);
            if (cached) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'audio/mpeg');
              res.setHeader('Content-Length', cached.length);
              res.setHeader('Cache-Control', 'public, max-age=86400');
              res.end(cached);
              return;
            }

            const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&ttsspeed=${speed}&q=${encodeURIComponent(text)}`;
            const response = await fetch(ttsUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64)' },
            });

            if (!response.ok) {
              sendJson(res, 502, { ok: false, error: `Upstream TTS HTTP ${response.status}` });
              return;
            }

            const buf = Buffer.from(await response.arrayBuffer());
            ttsCache.set(cacheKey, buf);

            res.statusCode = 200;
            res.setHeader('Content-Type', 'audio/mpeg');
            res.setHeader('Content-Length', buf.length);
            res.setHeader('Cache-Control', 'public, max-age=86400');
            res.end(buf);
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'TTS error' });
          }
          return;
        }

        if (urlPath === '/api/curriculum' && req.method === 'GET') {
          sendJson(res, 200, { lessons: getStudentCurriculum(currentStudent()) });
          return;
        }

        if (urlPath === '/api/handbook' && req.method === 'GET') {
          sendJson(res, 200, { entries: getHandbookFromDb() });
          return;
        }

        if (urlPath === '/api/ui-config' && req.method === 'GET') {
          sendJson(res, 200, {
            methodCards: getMethodCardsFromDb(),
            uiConfig: getUiConfigFromDb(),
          });
          return;
        }

        if (urlPath === '/api/handbook/import' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const word = String(incoming.word || '').trim();
            const result = await lookupAndBuildHandbookEntry(word);
            if (!result.entry) {
              sendJson(res, 404, {
                ok: false,
                error: result.reason || 'Kata tidak ditemukan di kamus internet.',
              });
              return;
            }
            sendJson(res, 200, {
              ok: true,
              entry: result.entry,
              created: result.created,
              totalCount: getHandbookFromDb().length,
            });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : 'Gagal mengambil data dari internet.',
            });
          }
          return;
        }

        if (urlPath === '/api/handbook/sync-internet' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req).catch(() => ({} as Record<string, any>));
            const limit = Number(incoming?.limit || 12);
            const result = await syncPopularInternetBatch(limit);
            sendJson(res, 200, {
              ok: true,
              ...result,
            });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : 'Gagal sinkronisasi internet.',
            });
          }
          return;
        }

        if (urlPath === '/api/progress' && req.method === 'GET') {
          sendJson(res, 200, { ...getFullProgress(currentStudent()), studentId: currentStudent() });
          return;
        }

        if (urlPath === '/api/submit' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const studentId = currentStudent();
            const { savedAt, xp } = saveSubmittedProgress(incoming, studentId);
            const lessonId = incoming?.evaluateLessonId;
            const lessonStatus = lessonId != null ? evaluateLesson(studentId, Number(lessonId)) : null;
            sendJson(res, 200, {
              ok: true,
              savedAt,
              xp,
              lessonStatus,
              curriculum: lessonStatus?.unlockedNext != null ? getStudentCurriculum(studentId) : undefined,
            });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' });
          }
          return;
        }

        if (urlPath === '/api/active-context' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const { savedAt } = setActiveContext(incoming, currentStudent());
            sendJson(res, 200, { ok: true, savedAt });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' });
          }
          return;
        }

        if (urlPath === '/api/ai-ask' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const lessonId = Number(incoming.lessonId);
            const questionId = String(incoming.questionId || '');
            const allowedModes = ['qa', 'check_sentence', 'generate_examples', 'ask_example'];
            const mode = allowedModes.includes(incoming.mode) ? incoming.mode : 'qa';
            const userText =
              mode === 'check_sentence'
                ? String(incoming.sentence || '').trim()
                : String(incoming.userQuestion || '').trim();
            const currentAnswer = String(incoming.currentAnswer || '');

            const found = findLessonAndQuestion({ lessonId, questionId });
            if (!found) {
              sendJson(res, 404, { ok: false, error: 'Soal tidak ditemukan.' });
              return;
            }

            const existingThread = getAiThread(questionId);
            const staticDeep = getQuestionDeepExplanation(found.question, found.lesson);
            const storedExamples = getQuestionExamples(questionId);
            const existingExamples = [
              ...(staticDeep?.realCases || []).map((c) => c.en),
              ...storedExamples.map((c) => c.en),
            ];

            // Maksimal 3 gambar, masing-masing ≤ 1,5 MB (browser sudah memperkecilnya)
            const imageUrls: string[] = (Array.isArray(incoming.images) ? incoming.images : [])
              .slice(0, 3)
              .filter((u: unknown) => typeof u === 'string' && u.length <= 2_000_000 && parseImageDataUrl(u));
            // Memori sesi: jejak permintaan & profil belajar siswa ini (dari DB, bukan ingatan model)
            const studentForMemory = currentStudent();
            const memory = buildTutorMemory(studentForMemory, lessonId, questionId);
            const previous =
              mode === 'qa' && (incoming.responseFormat || 'auto') === 'auto' && isFollowUpRequest(userText)
                ? lastTutorRequest(studentForMemory, lessonId)
                : null;
            const aiResult = await askAntigravityTutor({
              memory,
              followUpOf: previous?.text || '',
              followUpQuestionType: previous
                ? findLessonAndQuestion({ questionId: previous.questionId })?.question.type || ''
                : '',
              images: imageUrls.map((u) => parseImageDataUrl(u)!),
              lessonId,
              questionId,
              mode,
              userQuestion: userText,
              sentence: userText,
              currentAnswer,
              chatHistory: existingThread,
              existingExamples,
              exampleContext: incoming.exampleContext || null,
              exampleCount: incoming.exampleCount ?? null,
              responseFormat: incoming.responseFormat || 'auto',
              contextStyle: incoming.contextStyle || 'auto',
            });

            const now = new Date().toISOString();
            setActiveContext({
              lessonId,
              questionId,
              currentAnswer: currentAnswer || (mode === 'check_sentence' ? userText : ''),
            }, currentStudent());

            if (mode === 'generate_examples') {
              const updatedExamples = addQuestionExamples(
                questionId,
                aiResult.examples || [],
                'ai',
                false
              );
              const progress = getFullProgress(currentStudent());
              sendJson(res, 200, {
                ok: true,
                savedAt: now,
                result: aiResult,
                customExamples: updatedExamples,
                progress,
              });
              return;
            }

            if (mode === 'ask_example') {
              const exampleEn = String(incoming.exampleContext?.en || '');
              const updatedExampleQa = addExampleQa({
                questionId,
                exampleEn,
                userQuestion: userText,
                aiReply: aiResult.reply,
                miniExampleEn: aiResult.miniExampleEn || '',
                miniExampleId: aiResult.miniExampleId || '',
                miniExamples: aiResult.miniExamples || [],
              });
              const progress = getFullProgress(currentStudent());
              sendJson(res, 200, {
                ok: true,
                savedAt: now,
                result: aiResult,
                exampleQa: updatedExampleQa,
                progress,
              });
              return;
            }

            const nextThread = appendAiThread(questionId, [
              {
                role: 'user',
                mode,
                text: userText,
                images: imageUrls,
                createdAt: now,
              },
              {
                role: 'ai',
                mode,
                sentence: mode === 'check_sentence' ? userText : undefined,
                text: aiResult.reply,
                responseFormat: aiResult.responseFormat || undefined,
                meta: aiResult.meta || null,
                exampleEn: aiResult.exampleEn || '',
                exampleId: aiResult.exampleId || '',
                examples: aiResult.examples || [],
                evaluation:
                  mode === 'check_sentence'
                    ? {
                        verdict: aiResult.verdict,
                        passed: aiResult.passed,
                        reply: aiResult.reply,
                        correction: aiResult.correction || '',
                        why: aiResult.why || '',
                        naturalTip: aiResult.naturalTip || '',
                        realCases: aiResult.realCases || [],
                      }
                    : null,
                createdAt: now,
              },
            ]);

            if (mode === 'check_sentence') {
              if (Array.isArray(aiResult.realCases) && aiResult.realCases.length > 0) {
                addQuestionExamples(questionId, aiResult.realCases, 'ai', true);
              }
              if (found.question.type === 'challenge') {
                saveAiEvaluationForQuestion(lessonId, found.question, userText, {
                  verdict: aiResult.verdict,
                  passed: aiResult.passed,
                  reply: aiResult.reply,
                  correction: aiResult.correction || '',
                  why: aiResult.why || '',
                  naturalTip: aiResult.naturalTip || '',
                  realCases: aiResult.realCases || [],
                }, currentStudent());
                evaluateLesson(currentStudent(), lessonId);
              }
            }

            const progress = getFullProgress(currentStudent());
            sendJson(res, 200, {
              ok: true,
              savedAt: now,
              result: aiResult,
              thread: nextThread,
              customExamples: progress.customExamples?.[questionId] || [],
              lessons: progress.lessons,
              xp: progress.xp,
              progress,
            });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : 'Gagal menghubungi Antigravity AI.',
            });
          }
          return;
        }

        if (urlPath === '/api/ai-thread-delete' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const questionId = String(incoming.questionId || '');
            if (!questionId) {
              sendJson(res, 400, { ok: false, error: 'Missing questionId' });
              return;
            }
            const thread = deleteAiThreadTurn(
              questionId,
              incoming.messageId != null ? Number(incoming.messageId) : null,
              incoming.createdAt ? String(incoming.createdAt) : null
            );
            sendJson(res, 200, { ok: true, thread });
          } catch (err) {
            sendJson(res, 400, {
              ok: false,
              error: err instanceof Error ? err.message : 'Gagal menghapus pesan.',
            });
          }
          return;
        }

        next();
      });
    },
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  server: {
    port: 5180,
    strictPort: false,
    host: true,
    watch: {
      ignored: ['**/*.db', '**/*.db-wal', '**/*.db-shm', '**/progress-siswa.json'],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  plugins: [react(), tailwindcss(), teacherSyncPlugin()],
});
