import { parseTheme } from './src/utils/themes.ts';
import { getDailyPlan, getPhraseBank, getWeaknesses, recordFreeWrite } from './src/utils/daily.ts';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  askAntigravityTutor,
  askGlobalChat,
  checkFreeSentence,
  parseImageDataUrl,
  isKnownModel,
  listAiModels,
  prewarmModel,
  tutorModelContext,
  checkPracticeAnswer,
  explainFormula,
  explainWrongAnswer,
  explainOptions,
  explainWord,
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
  getStudentTheme,
  getThemeStatus,
  prepareThemeSet,
  setStudentTheme,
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
import {
  appendMessage,
  deleteConversation,
  ensureConversation,
  getConversation,
  historyForAi,
  listConversations,
} from './src/utils/chatHistory.ts';
import { getReviewState, listWeeks, recordReview, similarPractice, weeklyCards } from './src/utils/review.ts';
import { authConfig, getAccountForStudent, loginWithSupabase } from './src/utils/auth.ts';

// Muat .env (SUPABASE_URL dst.) ke process.env untuk API server
try {
  process.loadEnvFile('.env');
} catch {
  // .env tidak ada: login Google nonaktif
}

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
  const body = JSON.stringify(payload);
  // Lewat ngrok, JSON besar (progres ~1,4 MB) tanpa kompresi butuh beberapa detik; gzip memangkasnya ~10x
  if (body.length > 1024 && /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] || ''))) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    res.end(gzipSync(body, { level: 6 }));
    return;
  }
  res.end(body);
}

type Middlewares = ViteDevServer['middlewares'];

/** Batas permintaan AI per pengunjung (link ngrok bisa dibuka siapa saja; AI memakai akunmu) */
const AI_LIMIT_PER_MIN = Number(process.env.AI_RATE_LIMIT_PER_MIN) || 20;
const aiHits = new Map<string, number[]>();
function aiRateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (aiHits.get(key) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  aiHits.set(key, recent);
  if (aiHits.size > 5000) aiHits.clear();
  return recent.length > AI_LIMIT_PER_MIN;
}
const AI_PATHS = new Set(['/api/phrase-bank', '/api/weakness', '/api/free-write', '/api/global-chat', '/api/review/similar', '/api/wrong-explain', '/api/formula-explain', '/api/word-explain', '/api/ai-ask', '/api/ai-grade', '/api/practice-check', '/api/lesson/new-set']);

// Perintah vite selalu dijalankan dari folder proyek (npm run …)
const DIST_DIR = path.resolve(process.cwd(), 'dist');

/** Saat build: simpan versi .br & .gz untuk setiap aset teks, supaya server tinggal mengirim */
function precompressPlugin(): Plugin {
  return {
    name: 'precompress-assets',
    apply: 'build',
    closeBundle() {
      const walk = (dir: string): string[] =>
        fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
          e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
        );
      for (const file of walk(DIST_DIR)) {
        if (!/\.(js|css|html|svg|json|txt)$/.test(file)) continue;
        const raw = fs.readFileSync(file);
        if (raw.length < 1024) continue;
        fs.writeFileSync(`${file}.br`, brotliCompressSync(raw, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 } }));
        fs.writeFileSync(`${file}.gz`, gzipSync(raw, { level: 9 }));
      }
    },
  };
}

const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

/** Mode produksi (npm run share): aset dikirim terkompres & di-cache permanen */
function installProductionMiddlewares(middlewares: Middlewares) {
  // Kirim file .br / .gz hasil build kalau browser mendukung
  middlewares.use((req, res, next) => {
    const url = (req.url || '/').split('?')[0];
    if (req.method !== 'GET' || url.startsWith('/api/')) return next();
    const rel = url === '/' ? '/index.html' : url;
    const file = path.join(DIST_DIR, path.normalize(rel));
    if (!file.startsWith(DIST_DIR + path.sep)) return next();
    const type = CONTENT_TYPES[path.extname(file)];
    if (!type) return next();
    const accept = String(req.headers['accept-encoding'] || '');
    const variant =
      /\bbr\b/.test(accept) && fs.existsSync(`${file}.br`)
        ? { ext: '.br', enc: 'br' }
        : /\bgzip\b/.test(accept) && fs.existsSync(`${file}.gz`)
        ? { ext: '.gz', enc: 'gzip' }
        : null;
    if (!variant) return next();
    const body = fs.readFileSync(`${file}${variant.ext}`);
    res.statusCode = 200;
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Encoding', variant.enc);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Length', body.length);
    res.setHeader('Cache-Control', url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.end(body);
  });
  middlewares.use((req, res, next) => {
    const url = req.url || '';
    if (url.startsWith('/assets/')) {
      // Nama file berisi hash → aman di-cache selamanya
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (!url.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
    next();
  });
}

function teacherSyncPlugin(): Plugin {
  return {
    name: 'teacher-sync-plugin',
    configureServer(server) {
      installApi(server.middlewares);
    },
    configurePreviewServer(server) {
      installProductionMiddlewares(server.middlewares);
      installApi(server.middlewares);
    },
  };
}

function installApi(middlewares: Middlewares) {
      prewarmAntigravityWorker();
      void listAiModels().catch(() => {});
      startStockFiller();
      // Model pilihan dari navbar berlaku untuk semua panggilan tutor dalam request ini
      middlewares.use((req, _res, next) => {
        const chosen = String(req.headers['x-ai-model'] || '');
        tutorModelContext.run(isKnownModel(chosen) ? chosen : undefined, next);
      });
      middlewares.use(async (req, res, next) => {
        const urlPath = req.url?.split('?')[0];

        if (urlPath && AI_PATHS.has(urlPath) && req.method === 'POST') {
          const who = String(req.headers['x-student-id'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?');
          if (aiRateLimited(who)) {
            sendJson(res, 429, { ok: false, error: 'Terlalu banyak permintaan ke AI. Tunggu sebentar lalu coba lagi.' });
            return;
          }
        }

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

        if (urlPath === '/api/auth/config' && req.method === 'GET') {
          const { enabled, url, key } = authConfig();
          sendJson(res, 200, { ok: true, enabled, url, key, account: getAccountForStudent(currentStudent()) });
          return;
        }

        if (urlPath === '/api/auth/google' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const account = await loginWithSupabase(String(incoming.accessToken || ''), headerStudent);
            sendJson(res, 200, { ok: true, ...account });
          } catch (err) {
            sendJson(res, 401, { ok: false, error: err instanceof Error ? err.message : 'Login gagal' });
          }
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

        if (urlPath === '/api/wrong-explain' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const explanation = await explainWrongAnswer(
              Number(incoming.lessonId),
              String(incoming.questionId || ''),
              String(incoming.userAnswer || '')
            );
            sendJson(res, 200, { ok: true, explanation });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Gagal menjelaskan' });
          }
          return;
        }

        if (urlPath === '/api/options-explain' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const options = await explainOptions(Number(incoming.lessonId), String(incoming.questionId || ''));
            sendJson(res, 200, { ok: true, options });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Gagal menjelaskan' });
          }
          return;
        }

        if (urlPath === '/api/formula-explain' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const f = incoming.formula || {};
            const explanation = await explainFormula(
              {
                id: Number(incoming.lessonId),
                title: String(incoming.lessonTitle || ''),
                goldenRule: String(incoming.goldenRule || ''),
              },
              {
                label: String(f.label || '').slice(0, 200),
                blocks: (Array.isArray(f.blocks) ? f.blocks : []).slice(0, 10).map((b: any) => ({ text: String(b?.text || '').slice(0, 80) })),
                examples: (Array.isArray(f.examples) ? f.examples : [])
                  .slice(0, 5)
                  .map((e: any) => ({ en: String(e?.en || '').slice(0, 200), id: String(e?.id || '').slice(0, 200) })),
              }
            );
            sendJson(res, 200, { ok: true, explanation });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Gagal menjelaskan rumus' });
          }
          return;
        }

        if (urlPath === '/api/word-explain' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const explanation = await explainWord(String(incoming.term || ''), String(incoming.lessonTitle || ''));
            sendJson(res, 200, { ok: true, explanation });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Gagal menjelaskan' });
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

        if (urlPath === '/api/phrase-bank' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const groups = await getPhraseBank(String(incoming.task || ''), String(incoming.rule || ''), getStudentTheme(currentStudent()));
            sendJson(res, 200, { ok: true, groups });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Bank kata gagal' });
          }
          return;
        }

        if (urlPath === '/api/theme' && req.method === 'GET') {
          sendJson(res, 200, { ok: true, ...getThemeStatus(currentStudent()) });
          return;
        }

        if (urlPath === '/api/theme' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const theme = parseTheme(incoming.theme);
            const studentId = currentStudent();
            const { released } = setStudentTheme(studentId, theme);
            // Pertemuan berikutnya yang belum dimulai: siapkan soal tema baru sekarang (±30-60 dtk)
            if (released.length) await prepareThemeSet(Math.min(...released), theme).catch(() => {});
            sendJson(res, 200, { ok: true, ...getThemeStatus(studentId), released, curriculum: getStudentCurriculum(studentId) });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Gagal ganti tema' });
          }
          return;
        }

        if (urlPath === '/api/daily' && req.method === 'GET') {
          sendJson(res, 200, { ok: true, ...getDailyPlan(currentStudent()) });
          return;
        }

        if (urlPath === '/api/weakness' && (req.method === 'GET' || req.method === 'POST')) {
          try {
            sendJson(res, 200, { ok: true, ...(await getWeaknesses(currentStudent(), req.method === 'POST')) });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Analisis gagal' });
          }
          return;
        }

        if (urlPath === '/api/free-write' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const result = await checkFreeSentence({
              task: String(incoming.task || ''),
              rule: String(incoming.rule || ''),
              sentence: String(incoming.sentence || ''),
              theme: getStudentTheme(currentStudent()),
            });
            recordFreeWrite(currentStudent(), {
              task: String(incoming.task || ''),
              sentence: String(incoming.sentence || ''),
              verdict: result.verdict,
              corrected: result.corrected,
            });
            sendJson(res, 200, { ok: true, result });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Penilaian gagal' });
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

        if (urlPath === '/api/review/weekly' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            sendJson(res, 200, { ok: true, cards: weeklyCards(currentStudent(), String(incoming.week || '')) });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Gagal memuat ulangan' });
          }
          return;
        }

        if (urlPath === '/api/review' && req.method === 'GET') {
          sendJson(res, 200, { ok: true, ...getReviewState(currentStudent()), weeks: listWeeks(currentStudent()) });
          return;
        }

        if (urlPath === '/api/chats' && req.method === 'GET') {
          sendJson(res, 200, { ok: true, conversations: listConversations(currentStudent()) });
          return;
        }

        const chatMatch = (urlPath || "").match(/^\/api\/chats\/(\d+)$/);
        if (chatMatch && req.method === 'GET') {
          const messages = getConversation(currentStudent(), Number(chatMatch[1]));
          if (!messages) sendJson(res, 404, { ok: false, error: 'Percakapan tidak ditemukan' });
          else sendJson(res, 200, { ok: true, messages });
          return;
        }
        if (chatMatch && req.method === 'DELETE') {
          sendJson(res, 200, { ok: deleteConversation(currentStudent(), Number(chatMatch[1])) });
          return;
        }

        if (urlPath === '/api/global-chat' && req.method === 'POST') {
          let clientGone = false;
          res.on('close', () => {
            if (!res.writableEnded) clientGone = true;
          });
          try {
            const incoming = await readJsonBody(req);
            const studentId = currentStudent();
            const question = String(incoming.question || '').trim();
            const conversationId = ensureConversation(studentId, Number(incoming.conversationId) || null, question);
            const history = historyForAi(studentId, conversationId);
            const answer = await askGlobalChat({
              question,
              history,
              lessonTitle: String(incoming.lessonTitle || ''),
              theme: getStudentTheme(currentStudent()),
            });
            // Dibatalkan siswa: jangan simpan apa pun
            if (clientGone) return;
            const userId = appendMessage(conversationId, 'user', question);
            const answerId = appendMessage(conversationId, 'assistant', answer.reply, answer.examples);
            sendJson(res, 200, { ok: true, conversationId, userId, answerId, ...answer });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'AI gagal menjawab' });
          }
          return;
        }

        if (urlPath === '/api/review/similar' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const examples = await similarPractice(
              Number(incoming.lessonId),
              String(incoming.questionId || ''),
              String(incoming.userAnswer || '')
            );
            sendJson(res, 200, { ok: true, examples });
          } catch (err) {
            sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Gagal membuat soal' });
          }
          return;
        }

        if (urlPath === '/api/review/answer' && req.method === 'POST') {
          try {
            const incoming = await readJsonBody(req);
            const result = recordReview(currentStudent(), {
              questionId: String(incoming.questionId || ''),
              passed: Boolean(incoming.passed),
              answer: String(incoming.answer || ''),
            });
            sendJson(res, 200, { ok: true, result });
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
          // Siswa menekan Batalkan → koneksi ditutup; hasil AI jangan disimpan ke riwayat
          let clientGone = false;
          res.on('close', () => {
            if (!res.writableEnded) clientGone = true;
          });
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

            if (clientGone) return;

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
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  preview: {
    port: Number(process.env.PORT) || 4180,
    host: true,
    // Diakses lewat domain ngrok
    allowedHosts: true,
  },
  build: {
    rollupOptions: {
      output: {
        // Pustaka jarang berubah → file terpisah, tetap ter-cache saat kode aplikasi diperbarui
        manualChunks: {
          react: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
          ui: ['radix-ui', 'lucide-react'],
        },
      },
    },
  },
  server: {
    allowedHosts: true,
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
  plugins: [
    precompressPlugin(),react(), tailwindcss(), teacherSyncPlugin()],
});
