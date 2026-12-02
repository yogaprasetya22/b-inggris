#!/usr/bin/env node
import {
  addQuestionExamples,
  appendAiThread,
  findLessonAndQuestionFromDb as findLessonAndQuestion,
  getAiThread,
  getCurriculumFromDb,
  getExampleQa,
  getFullProgress,
  getQuestionExamples,
  saveAiEvaluationForQuestion,
} from '../src/utils/db.ts';

function formatQuestionDetail(lesson, question, progress) {
  const lp = progress.lessons?.[lesson.id] || { answers: {}, completed: false, score: 0 };
  const savedAnswer = lp.answers?.[question.id] || null;
  const thread = getAiThread(question.id);
  const customExamples = getQuestionExamples(question.id);
  const exampleQa = getExampleQa(question.id);

  return {
    lesson: {
      id: lesson.id,
      week: lesson.week,
      title: lesson.title,
      goal: lesson.goal,
      goldenRule: lesson.goldenRule,
      formulas: lesson.formulas,
    },
    question,
    studentState: {
      lessonScore: `${lp.score || 0}/${lesson.questions.length}`,
      savedAnswer,
      activeDraftAnswer:
        progress.activeContext?.questionId === question.id
          ? progress.activeContext.currentAnswer || ''
          : '',
      aiThread: thread,
      customExamples,
      exampleQa,
    },
  };
}

const TOOLS = {
  dev_english_get_active_question: {
    description:
      'Membaca soal DevEnglish yang sedang aktif dibuka siswa di browser dari SQLite dev-english.db beserta materi pertemuan, jawaban siswa, contoh AI, dan riwayat tanya-jawab.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    run: async () => {
      const progress = getFullProgress();
      const ctx = progress.activeContext;
      if (!ctx || !ctx.questionId) {
        const curriculum = progress.curriculum || getCurriculumFromDb();
        const firstLesson = curriculum[0];
        return {
          note: 'Belum ada konteks soal aktif dari browser; menampilkan Pertemuan 1 Soal 1 sebagai default.',
          ...formatQuestionDetail(firstLesson, firstLesson.questions[0], progress),
        };
      }
      const found = findLessonAndQuestion({ questionId: ctx.questionId, lessonId: ctx.lessonId });
      if (!found) {
        return { error: `Soal aktif tidak ditemukan: ${ctx.questionId}` };
      }
      return {
        activeUpdatedAt: ctx.updatedAt || null,
        ...formatQuestionDetail(found.lesson, found.question, progress),
      };
    },
  },

  dev_english_get_question: {
    description:
      'Mengambil detail satu soal tertentu dari SQLite berdasarkan questionId (contoh: "p1-q3", "p1-q25") atau lessonId (1-12) dan questionNumber (1-25).',
    inputSchema: {
      type: 'object',
      properties: {
        questionId: { type: 'string', description: 'ID soal, misal p1-q3 atau p1-q25' },
        lessonId: { type: 'number', description: 'Nomor pertemuan (1-12)' },
        questionNumber: { type: 'number', description: 'Nomor soal dalam pertemuan (1-25)' },
      },
    },
    run: async (args) => {
      const progress = getFullProgress();
      const found = findLessonAndQuestion(args || {});
      if (!found) {
        throw new Error('Soal tidak ditemukan. Berikan questionId (misal p1-q3) atau lessonId + questionNumber.');
      }
      return formatQuestionDetail(found.lesson, found.question, progress);
    },
  },

  dev_english_get_student_sentences: {
    description:
      'Membaca semua kalimat buatan siswa, pertanyaan pada contoh kalimat, dan status penilaian BENAR/SALAH dari database SQLite lokal dev-english.db.',
    inputSchema: {
      type: 'object',
      properties: {
        lessonId: { type: 'number', description: 'Opsional: filter hanya 1 pertemuan tertentu' },
      },
    },
    run: async ({ lessonId } = {}) => {
      const progress = getFullProgress();
      const challengeSentences = [];
      const testedSentences = [];
      const exampleQuestions = [];

      const curriculum = progress.curriculum || getCurriculumFromDb();
      for (const lesson of curriculum) {
        if (lessonId && lesson.id !== Number(lessonId)) continue;
        const answers = progress.lessons?.[lesson.id]?.answers || {};
        for (const q of lesson.questions) {
          const ans = answers[q.id];
          if (ans && (q.type === 'challenge' || q.type === 'typing')) {
            challengeSentences.push({
              lessonId: lesson.id,
              lessonTitle: lesson.title,
              questionId: q.id,
              type: q.type,
              prompt: q.prompt,
              studentSentence: ans.userAnswer,
              passed: ans.passed,
              aiEvaluation: ans.aiEvaluation || null,
              answeredAt: ans.answeredAt,
            });
          }
          const thread = progress.aiThreads?.[q.id] || [];
          for (const msg of thread) {
            if (msg.role === 'ai' && msg.evaluation) {
              testedSentences.push({
                lessonId: lesson.id,
                questionId: q.id,
                sentence: msg.sentence || '',
                verdict: msg.evaluation.verdict,
                passed: msg.evaluation.passed,
                reply: msg.evaluation.reply,
                correction: msg.evaluation.correction || '',
                createdAt: msg.createdAt,
              });
            }
          }
          const exQa = progress.exampleQa?.[q.id];
          if (exQa) {
            exampleQuestions.push({ lessonId: lesson.id, questionId: q.id, qaByExample: exQa });
          }
        }
      }

      return {
        xp: progress.xp || 0,
        updatedAt: progress.updatedAt,
        activeContext: progress.activeContext || null,
        challengeAndTypingAnswers: challengeSentences,
        testedSentences,
        exampleQuestions,
      };
    },
  },

  dev_english_save_review: {
    description:
      'Menyimpan hasil penilaian kalimat siswa (BENAR / HAMPIR_BENAR / SALAH, alasan, perbaikan, dan contoh baru) ke database SQLite lokal dev-english.db.',
    inputSchema: {
      type: 'object',
      properties: {
        questionId: { type: 'string', description: 'ID soal, misal p1-q10' },
        sentence: { type: 'string', description: 'Kalimat Bahasa Inggris buatan siswa' },
        verdict: { type: 'string', enum: ['BENAR', 'HAMPIR_BENAR', 'SALAH'] },
        passed: { type: 'boolean', description: 'true jika kalimat benar/lulus, false jika salah' },
        reply: { type: 'string', description: 'Penjelasan alasan benar/salah dalam Bahasa Indonesia' },
        correction: { type: 'string', description: 'Kalimat perbaikan (kosongkan jika sudah sempurna)' },
        why: { type: 'string', description: 'Penjelasan konsep tata bahasa' },
        naturalTip: { type: 'string', description: 'Contoh pemakaian di case nyata' },
        realCases: {
          type: 'array',
          description: 'Opsional daftar contoh kasus nyata',
          items: {
            type: 'object',
            properties: {
              context: { type: 'string' },
              en: { type: 'string' },
              id: { type: 'string' },
              reason: { type: 'string' },
            },
          },
        },
      },
      required: ['questionId', 'sentence', 'verdict', 'passed', 'reply'],
    },
    run: async ({
      questionId,
      sentence,
      verdict,
      passed,
      reply,
      correction = '',
      why = '',
      naturalTip = '',
      realCases = [],
    }) => {
      const found = findLessonAndQuestion({ questionId });
      if (!found) {
        throw new Error(`questionId "${questionId}" tidak ditemukan.`);
      }
      const { lesson, question } = found;
      const now = new Date().toISOString();
      const evaluation = {
        verdict,
        passed: Boolean(passed),
        reply,
        correction,
        why,
        naturalTip,
        realCases,
      };

      appendAiThread(questionId, [
        { role: 'user', mode: 'check_sentence', text: sentence, createdAt: now },
        {
          role: 'ai',
          mode: 'check_sentence',
          sentence,
          text: reply,
          evaluation,
          createdAt: now,
        },
      ]);

      if (Array.isArray(realCases) && realCases.length > 0) {
        addQuestionExamples(questionId, realCases, 'ai', false);
      }

      if (question.type === 'challenge') {
        saveAiEvaluationForQuestion(lesson.id, question, sentence, evaluation);
      }

      const progress = getFullProgress();
      return {
        ok: true,
        questionId,
        verdict,
        passed: Boolean(passed),
        xp: progress.xp,
        updatedAt: progress.updatedAt,
      };
    },
  },
};

function textResult(value) {
  return {
    content: [
      {
        type: 'text',
        text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
      },
    ],
  };
}

async function handleMessage(msg) {
  const { method, params } = msg;
  if (method === 'initialize') {
    return {
      protocolVersion: params?.protocolVersion || '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'dev-english', version: '2.0.0' },
    };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') {
    return {
      tools: Object.entries(TOOLS).map(([name, tool]) => ({
        name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
    };
  }
  if (method === 'tools/call') {
    const tool = TOOLS[params?.name];
    if (!tool) {
      return { isError: true, ...textResult(`Tool tidak dikenal: ${params?.name}`) };
    }
    try {
      const result = await tool.run(params.arguments || {});
      return textResult(result);
    } catch (err) {
      return { isError: true, ...textResult(err?.message || 'Tool execution error') };
    }
  }
  return undefined;
}

let buffer = '';
process.stdin.on('data', async (chunk) => {
  buffer += chunk.toString('utf-8');
  let newlineIdx;
  while ((newlineIdx = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, newlineIdx).trim();
    buffer = buffer.slice(newlineIdx + 1);
    if (!line) continue;

    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }

    const result = await handleMessage(msg);
    if (msg.id !== undefined && result !== undefined) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
    } else if (msg.id !== undefined) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32601, message: `Method not found: ${msg.method}` },
        }) + '\n'
      );
    }
  }
});
