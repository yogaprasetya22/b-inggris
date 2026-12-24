import { randomInt } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { CheatSheetGroup, Lesson, LessonFormula, Question } from '../types/dev-english.ts';
import { askAntigravityTutor, isFollowUpRequest, runAiJsonPrompt } from './aiTutor.ts';
import {
  getAppState,
  getCurriculumFromDb,
  getDb,
  parseJsonSafe,
  saveAiEvaluationForQuestion,
  setAppState,
  setStudentCurriculumResolver,
} from './db.ts';
import {
  SET_COMPOSITION,
  SET_SIZE,
  coerceQuestion,
  normalizeAnswer,
  validateQuestionSet,
} from './questionValidator.ts';
import { DEFAULT_THEME, parseTheme, THEMES, type ThemeId } from './themes.ts';
import { getPhraseBank, hasPhraseBank } from './daily.ts';

type SqlRow = Record<string, any>;

/** Skor minimal untuk membuka pertemuan berikutnya */
export const PASS_RATIO = 0.7;
/** Set soal AI yang dijaga siap pakai per pertemuan */
const STOCK_TARGET = Math.max(1, Number(process.env.AI_SET_STOCK) || 3);
const GENERATE_ATTEMPTS = 2;
const FILLER_INTERVAL_MS = 20_000;

export interface LessonStatus {
  lessonId: number;
  total: number;
  answered: number;
  correct: number;
  score: number;
  passed: boolean;
  attempt: number;
  unlockedNext: number | null;
}

// ---------------------------------------------------------------------------
// Siswa
// ---------------------------------------------------------------------------

const GUEST_ID = 'TAMU';

const CODE_WORDS = [
  'KUCING', 'HARIMAU', 'ELANG', 'KOPI', 'MANGGA', 'RAJAWALI', 'KANCIL', 'MERAPI',
  'BAMBU', 'PELANGI', 'SAMUDRA', 'BINTANG', 'DURIAN', 'KELAPA', 'NAGA', 'MELATI',
];

function newStudentCode(db: DatabaseSync): string {
  for (let i = 0; i < 50; i += 1) {
    const code = `${CODE_WORDS[randomInt(CODE_WORDS.length)]}-${randomInt(1000, 10000)}`;
    const exists = db.prepare('SELECT 1 FROM students WHERE id = ?').get(code);
    if (!exists) return code;
  }
  throw new Error('Gagal membuat kode siswa unik.');
}

function insertStudent(db: DatabaseSync, id: string): void {
  const now = new Date().toISOString();
  db.prepare('INSERT INTO students (id, created_at, last_seen_at) VALUES (?, ?, ?)').run(id, now, now);
}

export function studentExists(id: string): boolean {
  if (!id) return false;
  return Boolean(getDb().prepare('SELECT 1 FROM students WHERE id = ?').get(id.trim().toUpperCase()));
}

/**
 * Kenali pengunjung dari kode yang dikirim browser.
 * Kode tidak dikenal → siswa baru. Pengunjung pertama tanpa kode mewarisi progres lama.
 */
export function resolveStudent(
  rawId?: string | null,
  { allowCreate = false }: { allowCreate?: boolean } = {}
): { studentId: string; isNew: boolean } {
  const db = getDb();
  migrateLegacyProgress(db);
  const id = String(rawId || '').trim().toUpperCase();
  if (id && db.prepare('SELECT 1 FROM students WHERE id = ?').get(id)) {
    db.prepare('UPDATE students SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    ensureFirstLessonUnlocked(db, id);
    return { studentId: id, isNew: false };
  }

  // Hanya /api/student/init yang boleh membuat siswa / mengklaim progres lama.
  // Request lain tanpa kode valid memakai akun tamu bersama supaya tidak membanjiri DB.
  if (!allowCreate) {
    if (!db.prepare('SELECT 1 FROM students WHERE id = ?').get(GUEST_ID)) insertStudent(db, GUEST_ID);
    ensureFirstLessonUnlocked(db, GUEST_ID);
    return { studentId: GUEST_ID, isNew: false };
  }

  const legacyId = getAppState<string | null>(db, 'legacyStudentId', null);
  if (!id && legacyId && !getAppState<boolean>(db, 'legacyStudentClaimed', false)) {
    setAppState(db, 'legacyStudentClaimed', true);
    return { studentId: legacyId, isNew: false };
  }

  const code = newStudentCode(db);
  insertStudent(db, code);
  ensureFirstLessonUnlocked(db, code);
  return { studentId: code, isNew: true };
}

// ---------------------------------------------------------------------------
// Migrasi progres lama (sebelum ada siswa) → siswa pertama
// ---------------------------------------------------------------------------

function migrateLegacyProgress(db: DatabaseSync): void {
  if (getAppState<boolean>(db, 'legacyProgressMigratedV1', false)) return;

  const answered = db
    .prepare("SELECT DISTINCT lesson_id FROM lesson_answers WHERE student_id = 'legacy'")
    .all() as SqlRow[];
  if (answered.length === 0) {
    setAppState(db, 'legacyProgressMigratedV1', true);
    return;
  }

  const code = newStudentCode(db);
  const now = new Date().toISOString();
  const lessons = getCurriculumFromDb(db);

  db.exec('BEGIN IMMEDIATE');
  try {
    insertStudent(db, code);
    db.prepare("UPDATE lesson_answers SET student_id = ? WHERE student_id = 'legacy'").run(code);
    db.prepare("UPDATE answer_history SET student_id = ? WHERE student_id = 'legacy'").run(code);

    // Soal lama tetap dipakai (set 'legacy') supaya jawaban & riwayat tutor tidak hilang
    const answeredIds = new Set(answered.map((r) => Number(r.lesson_id)));
    let lastPassedIdx = -1;
    lessons.forEach((lesson, idx) => {
      const status = computeScore(db, code, lesson.questions);
      if (status.total > 0 && status.answered === status.total && status.correct / status.total >= PASS_RATIO) {
        lastPassedIdx = idx;
      }
    });

    lessons.forEach((lesson, idx) => {
      if (!answeredIds.has(lesson.id) && idx > lastPassedIdx + 1 && idx !== 0) return;
      const setId = Number(
        db
          .prepare("INSERT INTO question_sets (lesson_id, source, assigned_to, created_at) VALUES (?, 'legacy', ?, ?)")
          .run(lesson.id, code, now).lastInsertRowid
      );
      const status = computeScore(db, code, lesson.questions);
      const passed = status.total > 0 && status.answered === status.total && status.correct / status.total >= PASS_RATIO;
      db.prepare(
        `INSERT OR IGNORE INTO student_lessons (student_id, lesson_id, set_id, attempt, passed, best_score, unlocked_at, passed_at)
         VALUES (?, ?, ?, 1, ?, ?, ?, ?)`
      ).run(code, lesson.id, setId, passed ? 1 : 0, status.score, now, passed ? now : null);
    });

    setAppState(db, 'legacyStudentId', code);
    setAppState(db, 'legacyStudentClaimed', false);
    setAppState(db, 'legacyProgressMigratedV1', true);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Kurikulum per siswa
// ---------------------------------------------------------------------------

function orderedLessons(db: DatabaseSync): Lesson[] {
  const base = getCurriculumFromDb(db);
  const materials = db.prepare('SELECT lesson_id, material_json FROM lesson_materials').all() as SqlRow[];
  const byId = new Map(materials.map((m) => [Number(m.lesson_id), parseJsonSafe<Record<string, any>>(m.material_json, {})]));
  return base.map((lesson) => {
    const m = byId.get(lesson.id);
    if (!m) return lesson;
    return {
      ...lesson,
      goldenRule: m.goldenRule || lesson.goldenRule,
      formulas: Array.isArray(m.formulas) && m.formulas.length ? m.formulas : lesson.formulas,
      cheatSheet: Array.isArray(m.cheatSheet) && m.cheatSheet.length ? m.cheatSheet : lesson.cheatSheet,
    };
  });
}

function ensureFirstLessonUnlocked(db: DatabaseSync, studentId: string): void {
  const first = getCurriculumFromDb(db)[0];
  if (!first) return;
  db.prepare(
    `INSERT OR IGNORE INTO student_lessons (student_id, lesson_id, set_id, attempt, passed, best_score, unlocked_at)
     VALUES (?, ?, NULL, 1, 0, 0, ?)`
  ).run(studentId, first.id, new Date().toISOString());
}

function setQuestions(db: DatabaseSync, setId: number, staticLesson: Lesson): Question[] {
  const set = db.prepare('SELECT source FROM question_sets WHERE id = ?').get(setId) as SqlRow | undefined;
  if (set?.source === 'legacy') return staticLesson.questions;
  const rows = db
    .prepare('SELECT question_json FROM set_questions WHERE set_id = ? ORDER BY sort_order ASC')
    .all(setId) as SqlRow[];
  return rows.map((r) => parseJsonSafe<Question | null>(r.question_json, null)).filter(Boolean) as Question[];
}

export function getStudentCurriculum(studentId: string): Lesson[] {
  const db = getDb();
  const lessons = orderedLessons(db);
  const rows = db.prepare('SELECT * FROM student_lessons WHERE student_id = ?').all(studentId) as SqlRow[];
  const byLesson = new Map(rows.map((r) => [Number(r.lesson_id), r]));

  return lessons.map((lesson, idx) => {
    let row = byLesson.get(lesson.id);
    if (!row) {
      const prev = lessons[idx - 1];
      return {
        ...lesson,
        questions: [],
        locked: true,
        lockedReason: prev ? `Selesaikan ${prev.title.split(':')[0]} dulu` : 'Terkunci',
      };
    }
    if (row.set_id == null) {
      assignSet(db, studentId, lesson);
      row = db
        .prepare('SELECT * FROM student_lessons WHERE student_id = ? AND lesson_id = ?')
        .get(studentId, lesson.id) as SqlRow;
    }
    const set = db.prepare('SELECT source FROM question_sets WHERE id = ?').get(row.set_id) as SqlRow | undefined;
    return {
      ...lesson,
      questions: setQuestions(db, Number(row.set_id), lesson),
      locked: false,
      passed: Boolean(row.passed),
      attempt: Number(row.attempt),
      bestScore: Number(row.best_score) || 0,
      setSource: (set?.source as Lesson['setSource']) || 'fallback',
    };
  });
}

setStudentCurriculumResolver(getStudentCurriculum);

// ---------------------------------------------------------------------------
// Set soal: ambil dari stok, atau cadangan buatan tangan
// ---------------------------------------------------------------------------

function insertSet(
  db: DatabaseSync,
  lessonId: number,
  source: 'ai' | 'fallback',
  questions: Question[],
  assignedTo: string | null,
  theme: ThemeId = DEFAULT_THEME
): number {
  const now = new Date().toISOString();
  const setId = Number(
    db
      .prepare('INSERT INTO question_sets (lesson_id, source, assigned_to, created_at, theme) VALUES (?, ?, ?, ?, ?)')
      .run(lessonId, source, assignedTo, now, theme).lastInsertRowid
  );
  const insertQ = db.prepare(
    'INSERT INTO set_questions (id, set_id, lesson_id, sort_order, question_json) VALUES (?, ?, ?, ?, ?)'
  );
  questions.forEach((q, i) => {
    const id = `s${setId}-q${i + 1}`;
    insertQ.run(id, setId, lessonId, i + 1, JSON.stringify({ ...q, id }));
  });
  queuePhraseBanks(questions, theme);
  return setId;
}

// Bank kata untuk soal latihan bebas dibuat begitu set soal dibuat, satu per satu di latar belakang
const phraseQueue: Array<{ task: string; rule: string; theme: ThemeId }> = [];
let phraseWorking = false;

export function queuePhraseBanks(questions: Question[], theme: ThemeId): void {
  if (process.env.AI_SET_GENERATION === 'off') return;
  for (const q of questions) {
    if (q.type === 'challenge' && !hasPhraseBank(q.prompt, q.instruction, theme)) {
      phraseQueue.push({ task: q.prompt, rule: q.instruction, theme });
    }
  }
  void drainPhraseQueue();
}

async function drainPhraseQueue(): Promise<void> {
  if (phraseWorking) return;
  phraseWorking = true;
  try {
    for (let job = phraseQueue.shift(); job; job = phraseQueue.shift()) {
      if (hasPhraseBank(job.task, job.rule, job.theme)) continue;
      await getPhraseBank(job.task, job.rule, job.theme, true).catch((err) =>
        console.warn(`[bank-kata] gagal: ${(err as Error).message}`)
      );
    }
  } finally {
    phraseWorking = false;
  }
}

/** Isi bank kata untuk semua soal latihan bebas yang sudah ada (migrasi sekali jalan, aman diulang). */
export function backfillPhraseBanks(): number {
  const rows = getDb()
    .prepare(
      `SELECT sq.question_json, qs.theme FROM set_questions sq JOIN question_sets qs ON qs.id = sq.set_id
       WHERE json_extract(sq.question_json, '$.type') = 'challenge'
       ORDER BY qs.assigned_to IS NULL, qs.id DESC`
    )
    .all() as SqlRow[];
  const before = phraseQueue.length;
  for (const r of rows) {
    const q = parseJsonSafe<Question | null>(r.question_json, null);
    if (q) queuePhraseBanks([q], parseTheme(r.theme));
  }
  return phraseQueue.length - before;
}

/** Ambil soal buatan tangan sesuai komposisi, dengan ID baru supaya tidak bentrok antar siswa */
export function buildFallbackQuestions(lesson: Lesson, seed = randomInt(1_000_000)): Question[] {
  const pool = [...lesson.questions];
  // Acak ringan tapi tetap jaga urutan mudah → sulit di dalam tiap tipe
  const picked: Question[] = [];
  for (const [type, need] of Object.entries(SET_COMPOSITION)) {
    const ofType = pool.filter((q) => q.type === type);
    const offset = ofType.length > need ? seed % (ofType.length - need + 1) : 0;
    picked.push(...ofType.slice(offset, offset + need));
  }
  if (picked.length < SET_SIZE) {
    for (const q of pool) {
      if (picked.length >= SET_SIZE) break;
      if (!picked.includes(q)) picked.push(q);
    }
  }
  const order = Object.keys(SET_COMPOSITION);
  return picked
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
    .map(({ deepExplanation: _drop, ...q }) => ({ ...q }));
}

function linkSetToStudent(db: DatabaseSync, studentId: string, lessonId: number, setId: number): void {
  db.prepare(
    `INSERT INTO student_lessons (student_id, lesson_id, set_id, attempt, passed, best_score, unlocked_at)
     VALUES (?, ?, ?, 1, 0, 0, ?)
     ON CONFLICT(student_id, lesson_id) DO UPDATE SET set_id = excluded.set_id`
  ).run(studentId, lessonId, setId, new Date().toISOString());
}

/** Ambil satu set AI dari stok untuk siswa; null kalau stok kosong */
function takeStockSet(db: DatabaseSync, studentId: string, lessonId: number): number | null {
  const stock = db
    .prepare(
      `SELECT qs.id FROM question_sets qs
       WHERE qs.lesson_id = ? AND qs.source = 'ai' AND qs.assigned_to IS NULL AND qs.theme = ?
         AND (SELECT COUNT(*) FROM set_questions sq WHERE sq.set_id = qs.id) = ?
       ORDER BY qs.id ASC LIMIT 1`
    )
    .get(lessonId, getStudentTheme(studentId), SET_SIZE) as SqlRow | undefined;
  if (!stock) return null;
  db.prepare('UPDATE question_sets SET assigned_to = ? WHERE id = ?').run(studentId, Number(stock.id));
  return Number(stock.id);
}

function assignSet(db: DatabaseSync, studentId: string, lesson: Lesson): number {
  let setId: number;
  const stockId = takeStockSet(db, studentId, lesson.id);
  if (stockId != null) {
    setId = stockId;
  } else {
    // Stok kosong: siswa tidak menunggu, pakai soal cadangan sambil stok diisi
    setId = insertSet(db, lesson.id, 'fallback', buildFallbackQuestions(lesson), studentId);
  }
  db.prepare(
    `INSERT INTO student_lessons (student_id, lesson_id, set_id, attempt, passed, best_score, unlocked_at)
     VALUES (?, ?, ?, 1, 0, 0, ?)
     ON CONFLICT(student_id, lesson_id) DO UPDATE SET set_id = excluded.set_id`
  ).run(studentId, lesson.id, setId, new Date().toISOString());
  triggerStockFill();
  return setId;
}

/** Skor < 70% setelah mengulang yang salah: siswa minta set baru */
const generatingFor = new Set<string>();

/**
 * Latihan ulang dengan set soal baru buatan AI.
 * Stok ada → langsung. Stok kosong → AI membuat set sekarang (±20-40 detik).
 * Kalau AI dimatikan / gagal, pakai soal cadangan supaya siswa tetap bisa latihan.
 */
export async function requestNewSet(studentId: string, lessonId: number): Promise<{ source: 'ai' | 'fallback' }> {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM student_lessons WHERE student_id = ? AND lesson_id = ?')
    .get(studentId, lessonId) as SqlRow | undefined;
  if (!row) throw new Error('Pertemuan ini masih terkunci.');
  const lesson = getCurriculumFromDb(db).find((l) => l.id === lessonId);
  if (!lesson) throw new Error('Pertemuan tidak ditemukan.');

  const lockKey = `${studentId}:${lessonId}`;
  if (generatingFor.has(lockKey)) throw new Error('Set soal baru sedang dibuat, tunggu sebentar.');
  generatingFor.add(lockKey);
  let source: 'ai' | 'fallback' = 'ai';
  try {
    let setId = takeStockSet(db, studentId, lessonId);
    if (setId == null && process.env.AI_SET_GENERATION !== 'off') {
      try {
        const theme = getStudentTheme(studentId);
        const questions = await generateQuestionSet(lesson, theme);
        setId = insertSet(db, lessonId, 'ai', questions, studentId, theme);
      } catch (err) {
        console.warn(`[set-baru] P${lessonId} AI gagal, pakai cadangan: ${(err as Error).message}`);
      }
    }
    if (setId == null) {
      setId = insertSet(db, lessonId, 'fallback', buildFallbackQuestions(lesson), studentId);
      source = 'fallback';
    }
    linkSetToStudent(db, studentId, lessonId, setId);
    triggerStockFill();
  } finally {
    generatingFor.delete(lockKey);
  }
  db.prepare('UPDATE student_lessons SET attempt = attempt + 1 WHERE student_id = ? AND lesson_id = ?').run(
    studentId,
    lessonId
  );
  return { source };
}

// ---------------------------------------------------------------------------
// Skor & buka kunci
// ---------------------------------------------------------------------------

function computeScore(db: DatabaseSync, studentId: string, questions: Question[]) {
  const total = questions.length;
  if (total === 0) return { total, answered: 0, correct: 0, score: 0 };
  const ids = questions.map((q) => q.id);
  const rows = db
    .prepare(
      `SELECT question_id, passed FROM lesson_answers
       WHERE student_id = ? AND question_id IN (${ids.map(() => '?').join(',')})`
    )
    .all(studentId, ...ids) as SqlRow[];
  const correct = rows.filter((r) => Number(r.passed) === 1).length;
  return { total, answered: rows.length, correct, score: correct / total };
}

/** Dipanggil setiap ada jawaban baru: hitung skor, tandai lulus, buka pertemuan berikutnya */
export function evaluateLesson(studentId: string, lessonId: number): LessonStatus | null {
  const db = getDb();
  const curriculum = getStudentCurriculum(studentId);
  const idx = curriculum.findIndex((l) => l.id === lessonId);
  const lesson = curriculum[idx];
  if (!lesson || lesson.locked) return null;

  const score = computeScore(db, studentId, lesson.questions);
  const row = db
    .prepare('SELECT * FROM student_lessons WHERE student_id = ? AND lesson_id = ?')
    .get(studentId, lessonId) as SqlRow;
  const nowPassed = score.answered === score.total && score.score >= PASS_RATIO;
  let unlockedNext: number | null = null;

  db.prepare('UPDATE student_lessons SET best_score = MAX(best_score, ?) WHERE student_id = ? AND lesson_id = ?').run(
    score.score,
    studentId,
    lessonId
  );

  if (nowPassed && !row.passed) {
    db.prepare('UPDATE student_lessons SET passed = 1, passed_at = ? WHERE student_id = ? AND lesson_id = ?').run(
      new Date().toISOString(),
      studentId,
      lessonId
    );
  }
  const next = curriculum[idx + 1];
  if ((nowPassed || row.passed) && next?.locked) {
    assignSet(db, studentId, next);
    unlockedNext = next.id;
  }

  return {
    lessonId,
    ...score,
    passed: nowPassed || Boolean(row.passed),
    attempt: Number(row.attempt),
    unlockedNext,
  };
}

// ---------------------------------------------------------------------------
// Penilaian AI untuk soal ketik & latihan bebas
// ---------------------------------------------------------------------------

export async function gradeWithAi({
  studentId,
  lessonId,
  questionId,
  userAnswer,
}: {
  studentId: string;
  lessonId: number;
  questionId: string;
  userAnswer: string;
}): Promise<{ passed: boolean; verdict: string; evaluation: Record<string, any>; status: LessonStatus | null }> {
  const lesson = getStudentCurriculum(studentId).find((l) => l.id === lessonId);
  const question = lesson?.questions.find((q) => q.id === questionId);
  if (!lesson || !question) throw new Error('Soal tidak ditemukan untuk siswa ini.');

  const ai = await askAntigravityTutor({
    memory: buildTutorMemory(studentId, lessonId, questionId),
    lessonId,
    questionId,
    mode: 'check_sentence',
    sentence: userAnswer,
    currentAnswer: userAnswer,
  });
  // HAMPIR_BENAR dihitung lulus (salah ketik kecil, artikel, dsb.), tetap diberi koreksi
  const passed = ai.verdict === 'BENAR' || ai.verdict === 'HAMPIR_BENAR';
  const evaluation = {
    passed,
    verdict: ai.verdict,
    reply: ai.reply,
    correction: ai.correction,
    why: ai.why,
    naturalTip: ai.naturalTip,
    realCases: ai.realCases || [],
    gradedBy: 'ai',
    gradedAt: new Date().toISOString(),
  };
  saveAiEvaluationForQuestion(lessonId, question, userAnswer, evaluation as any, studentId);
  return { passed, verdict: ai.verdict, evaluation, status: evaluateLesson(studentId, lessonId) };
}

// ---------------------------------------------------------------------------
// Generate oleh AI: materi (sekali per pertemuan) & set soal (stok)
// ---------------------------------------------------------------------------

function lessonContextBlock(lesson: Lesson): string {
  const formulas = lesson.formulas
    .map((f) => `- ${f.label}: ${f.blocks.map((b) => b.text).join(' + ')} | contoh: ${f.examples.map((e) => e.en).join(' / ')}`)
    .join('\n');
  return [
    `PERTEMUAN: ${lesson.title}`,
    `SUBJUDUL: ${lesson.subtitle}`,
    `TUJUAN: ${lesson.goal}`,
    `ATURAN INTI: ${lesson.goldenRule}`,
    `RUMUS:\n${formulas}`,
  ].join('\n');
}

function styleExamples(lesson: Lesson): string {
  const pick = (type: string) => lesson.questions.find((q) => q.type === type);
  return ['mcq', 'lego', 'typing', 'challenge']
    .map(pick)
    .filter(Boolean)
    .map((q) => {
      const { deepExplanation: _d, id: _i, ...rest } = q as Question;
      return JSON.stringify(rest);
    })
    .join('\n');
}

function buildSetPrompt(lesson: Lesson, avoidPrompts: string[], themeId: ThemeId): string {
  const theme = THEMES[themeId];
  const scenario = theme.scenarios[randomInt(theme.scenarios.length)];
  return [
    `Kamu penyusun soal kursus bahasa Inggris untuk ${theme.audience}.`,
    `TEMA: ${theme.world}. Semua situasi, kosakata, dan contoh harus dari tema ini.`,
    themeId === DEFAULT_THEME
      ? ''
      : 'Kalau judul pertemuan menyebut hal khas programmer (standup, bug, commit, API, kode), pakai padanan kasus di tema ini dengan TATA BAHASA yang sama persis.',
    'JANGAN memanggil tool apapun. Balas HANYA satu objek JSON valid.',
    '',
    lessonContextBlock(lesson),
    '',
    `Buat ${SET_SIZE} soal BARU dalam satu cerita kasus yang berurutan di konteks: ${scenario}.`,
    `Komposisi WAJIB dan urutan: ${SET_COMPOSITION.mcq} mcq, lalu ${SET_COMPOSITION.lego} lego, lalu ${SET_COMPOSITION.typing} typing, lalu ${SET_COMPOSITION.challenge} challenge. Dari mudah ke sulit.`,
    'Semua soal HANYA melatih materi pertemuan di atas dan pertemuan sebelumnya.',
    '',
    'ATURAN TIAP TIPE:',
    '- mcq: "template" berisi tepat satu "___"; "options" 3 pilihan berbeda; "acceptedAnswers" = [teks pilihan yang benar persis sama dengan salah satu options].',
    '- lego: "words" = kata-kata jawaban yang diacak, PERSIS kata-kata dari acceptedAnswers[0] tanpa kata tambahan, tanpa tanda baca; "acceptedAnswers" = [kalimat huruf kecil tanpa tanda baca].',
    '- typing: "acceptedAnswers" 1-4 variasi jawaban benar, huruf kecil tanpa tanda baca akhir (sertakan bentuk singkatan seperti "don\'t" bila wajar).',
    '- challenge: latihan bebas; "requiredKeywords" 2-8 kata kunci huruf kecil (cukup salah satu muncul); "placeholder" contoh jawaban.',
    '- "prompt": situasi + kalimat Indonesia yang harus diterjemahkan/disusun. "instruction": perintah singkat. JANGAN tulis jawaban bahasa Inggris di prompt atau instruction.',
    '- "hint": petunjuk pola, boleh menyebut rumus, jangan menyalin jawaban utuh. "explanation": 1 kalimat kenapa jawabannya benar.',
    '- "caseTitle": "Bagian N • judul singkat".',
    avoidPrompts.length ? `\nJANGAN mengulang situasi ini:\n${avoidPrompts.map((p) => `- ${p}`).join('\n')}` : '',
    '',
    'Contoh gaya soal (jangan disalin):',
    styleExamples(lesson),
    '',
    'Format balasan: {"questions":[{"type":"mcq","caseTitle":"...","prompt":"...","instruction":"...","template":"...","options":["..."],"acceptedAnswers":["..."],"hint":"...","explanation":"..."}, ...]}',
  ].join('\n');
}

export async function generateQuestionSet(lesson: Lesson, theme: ThemeId = DEFAULT_THEME): Promise<Question[]> {
  const db = getDb();
  const recent = db
    .prepare(
      `SELECT sq.question_json FROM set_questions sq JOIN question_sets qs ON qs.id = sq.set_id
       WHERE qs.lesson_id = ? AND qs.source = 'ai' AND qs.theme = ? ORDER BY qs.id DESC, sq.sort_order ASC LIMIT 30`
    )
    .all(lesson.id, theme) as SqlRow[];
  const avoid = recent
    .map((r) => parseJsonSafe<Question | null>(r.question_json, null)?.prompt)
    .filter(Boolean)
    .slice(0, 12) as string[];

  let lastErrors: string[] = [];
  for (let attempt = 1; attempt <= GENERATE_ATTEMPTS; attempt += 1) {
    const data = await runAiJsonPrompt(buildSetPrompt(lesson, avoid, theme), 150_000);
    const rawList: any[] = Array.isArray(data?.questions) ? data!.questions : [];
    const questions = rawList
      .map((raw, i) => coerceQuestion(raw, `draft-${i + 1}`))
      .filter(Boolean) as Question[];
    lastErrors = validateQuestionSet(questions);
    if (lastErrors.length === 0) return questions;
    console.warn(`[stok-soal] P${lesson.id} percobaan ${attempt} ditolak: ${lastErrors.slice(0, 4).join('; ')}`);
  }
  throw new Error(`Set soal AI tidak lolos validasi: ${lastErrors.slice(0, 3).join('; ')}`);
}

const BLOCK_TYPES = new Set(['subject', 'bridge', 'verb', 'extra', 'object']);

/** Materi bersama untuk semua siswa; hasil ditolak kalau bentuknya tidak cocok dengan UI */
export async function generateLessonMaterial(lesson: Lesson): Promise<boolean> {
  const prompt = [
    'Kamu guru bahasa Inggris untuk programmer pemula Indonesia.',
    'JANGAN memanggil tool apapun. Balas HANYA satu objek JSON valid.',
    '',
    lessonContextBlock(lesson),
    '',
    'Tulis ulang materi pertemuan ini supaya lebih jelas, tetap dengan topik yang sama:',
    '- "goldenRule": 1-3 kalimat Indonesia, aturan paling penting.',
    '- "formulas": 2-3 rumus. Tiap rumus {"label","blocks":[{"text","type"}],"examples":[{"en","id"}]}. type salah satu: subject, bridge, verb, extra.',
    '- "cheatSheet": 2-3 grup {"group","color","items":[{"en","id"}]}; color salah satu: subject, bridge, verb, extra.',
    'Format: {"goldenRule":"...","formulas":[...],"cheatSheet":[...]}',
  ].join('\n');

  const data = await runAiJsonPrompt(prompt, 120_000);
  const formulas = (Array.isArray(data?.formulas) ? data!.formulas : []) as LessonFormula[];
  const cheatSheet = (Array.isArray(data?.cheatSheet) ? data!.cheatSheet : []) as CheatSheetGroup[];
  const ok =
    typeof data?.goldenRule === 'string' &&
    data.goldenRule.trim().length > 10 &&
    formulas.length >= 2 &&
    formulas.every(
      (f) =>
        f?.label &&
        Array.isArray(f.blocks) &&
        f.blocks.length > 0 &&
        f.blocks.every((b) => b?.text && BLOCK_TYPES.has(b.type)) &&
        Array.isArray(f.examples) &&
        f.examples.every((e) => e?.en && e?.id)
    ) &&
    cheatSheet.length >= 2 &&
    cheatSheet.every((g) => g?.group && BLOCK_TYPES.has(String(g.color)) && Array.isArray(g.items) && g.items.every((i) => i?.en && i?.id));
  if (!ok) {
    console.warn(`[materi] P${lesson.id} hasil AI ditolak, tetap pakai materi bawaan`);
    return false;
  }

  getDb()
    .prepare(
      `INSERT INTO lesson_materials (lesson_id, material_json, source, created_at) VALUES (?, ?, 'ai', ?)
       ON CONFLICT(lesson_id) DO UPDATE SET material_json = excluded.material_json, created_at = excluded.created_at`
    )
    .run(lesson.id, JSON.stringify({ goldenRule: data!.goldenRule.trim(), formulas, cheatSheet }), new Date().toISOString());
  return true;
}

// ---------------------------------------------------------------------------
// Pengisi stok di latar belakang
// ---------------------------------------------------------------------------

let fillerTimer: ReturnType<typeof setInterval> | null = null;
let filling = false;
/** Pertemuan yang terus gagal tidak dicoba terus-menerus */
const cooldownUntil = new Map<string, number>();

/** Pertemuan yang perlu stok: yang sudah terbuka bagi siapa pun + satu sesudahnya */
function lessonsNeedingStock(db: DatabaseSync): Lesson[] {
  const lessons = getCurriculumFromDb(db);
  const open = new Set(
    (db.prepare('SELECT DISTINCT lesson_id FROM student_lessons').all() as SqlRow[]).map((r) => Number(r.lesson_id))
  );
  const needed = new Set<number>([lessons[0]?.id]);
  lessons.forEach((l, i) => {
    if (open.has(l.id)) {
      needed.add(l.id);
      if (lessons[i + 1]) needed.add(lessons[i + 1].id);
    }
  });
  return lessons.filter((l) => needed.has(l.id));
}

async function fillOnce(): Promise<void> {
  if (filling) return;
  filling = true;
  try {
    const db = getDb();
    for (const lesson of lessonsNeedingStock(db)) {
      const now = Date.now();

      const matKey = `mat-${lesson.id}`;
      const hasMaterial = db.prepare('SELECT 1 FROM lesson_materials WHERE lesson_id = ?').get(lesson.id);
      if (!hasMaterial && (cooldownUntil.get(matKey) || 0) < now) {
        try {
          const ok = await generateLessonMaterial(lesson);
          if (!ok) cooldownUntil.set(matKey, now + 30 * 60_000);
          else console.log(`[materi] P${lesson.id} dibuat AI`);
        } catch (err) {
          cooldownUntil.set(matKey, now + 10 * 60_000);
          console.warn(`[materi] P${lesson.id} gagal: ${(err as Error).message}`);
        }
      }

      // Stok per tema yang sedang dipakai siswa; tema selain bawaan cukup 1 set cadangan
      let made = false;
      for (const theme of themesInUse()) {
        const target = theme === DEFAULT_THEME ? STOCK_TARGET : 1;
        const setKey = `set-${lesson.id}-${theme}`;
        const stock = db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM question_sets WHERE lesson_id = ? AND source = 'ai' AND assigned_to IS NULL AND theme = ?"
          )
          .get(lesson.id, theme) as SqlRow;
        if (Number(stock.cnt) >= target || (cooldownUntil.get(setKey) || 0) > now) continue;
        try {
          const started = Date.now();
          const questions = await generateQuestionSet(lesson, theme);
          insertSet(db, lesson.id, 'ai', questions, null, theme);
          console.log(
            `[stok-soal] P${lesson.id} ${theme} +1 set (${((Date.now() - started) / 1000).toFixed(0)} dtk, stok ${Number(stock.cnt) + 1}/${target})`
          );
        } catch (err) {
          cooldownUntil.set(setKey, now + 10 * 60_000);
          console.warn(`[stok-soal] P${lesson.id} ${theme} gagal: ${(err as Error).message}`);
        }
        made = true;
        break;
      }
      // Satu set per putaran supaya tutor tetap kebagian waktu AI
      if (made) break;
    }
  } finally {
    filling = false;
  }
}

export function triggerStockFill(): void {
  if (process.env.AI_SET_GENERATION === 'off') return;
  void fillOnce();
}

/** Stok yang dibuat dengan ukuran set lama tidak dipakai lagi */
function purgeOutdatedStock(db: DatabaseSync): void {
  const old = db
    .prepare(
      `SELECT qs.id FROM question_sets qs LEFT JOIN set_questions sq ON sq.set_id = qs.id
       WHERE qs.source = 'ai' AND qs.assigned_to IS NULL
       GROUP BY qs.id HAVING COUNT(sq.id) <> ?`
    )
    .all(SET_SIZE) as SqlRow[];
  for (const r of old) {
    db.prepare('DELETE FROM set_questions WHERE set_id = ?').run(r.id);
    db.prepare('DELETE FROM question_sets WHERE id = ?').run(r.id);
  }
  if (old.length) console.log(`[stok-soal] ${old.length} set ukuran lama dibuang`);
}

export function startStockFiller(): void {
  if (fillerTimer || process.env.AI_SET_GENERATION === 'off') return;
  purgeOutdatedStock(getDb());
  setTimeout(() => {
    const n = backfillPhraseBanks();
    if (n) console.log(`[bank-kata] ${n} soal latihan bebas diantrekan`);
  }, 10_000);
  fillerTimer = setInterval(() => void fillOnce(), FILLER_INTERVAL_MS);
  setTimeout(() => void fillOnce(), 3_000);
}

export { normalizeAnswer };

// ---------------------------------------------------------------------------
// Memori Tutor Pribadi: dirakit ulang dari data nyata di setiap pertanyaan
// ---------------------------------------------------------------------------

/** Jejak sesi dianggap satu sesi belajar kalau masih dalam rentang ini */
const SESSION_WINDOW_MS = 6 * 60 * 60 * 1000;

const FORMAT_LABEL: Record<string, string> = {
  practice: 'minta latihan soal',
  real_cases: 'minta contoh case nyata',
  vocab_list: 'tanya kosakata',
  comparison: 'minta perbandingan',
  common_mistakes: 'tanya kesalahan umum',
  mini_dialog: 'minta dialog',
  explanation: 'minta penjelasan',
};

interface TutorTurn {
  questionId: string;
  questionNo: number;
  text: string;
  mode: string;
  format: string;
  createdAt: string;
}

/** Permintaan siswa ke tutor di pertemuan ini (lintas soal), terbaru di akhir */
export function getTutorTrail(studentId: string, lessonId: number, limit = 8): TutorTurn[] {
  const db = getDb();
  const lesson = getStudentCurriculum(studentId).find((l) => l.id === lessonId);
  if (!lesson || lesson.questions.length === 0) return [];
  const indexOf = new Map(lesson.questions.map((q, i) => [q.id, i + 1]));
  const ids = [...indexOf.keys()];
  const since = new Date(Date.now() - SESSION_WINDOW_MS).toISOString();
  const rows = db
    .prepare(
      `SELECT id, question_id, role, mode, text, response_format, created_at FROM ai_threads
       WHERE question_id IN (${ids.map(() => '?').join(',')}) AND created_at >= ?
       ORDER BY id ASC`
    )
    .all(...ids, since) as SqlRow[];

  const turns: TutorTurn[] = [];
  rows.forEach((row, i) => {
    if (row.role !== 'user') return;
    const reply = rows[i + 1]?.role === 'ai' ? rows[i + 1] : null;
    turns.push({
      questionId: String(row.question_id),
      questionNo: indexOf.get(String(row.question_id)) || 0,
      text: String(row.text || '').replace(/\s+/g, ' ').slice(0, 200),
      mode: String(row.mode || 'qa'),
      format: String(reply?.response_format || (row.mode === 'check_sentence' ? 'check_sentence' : 'explanation')),
      createdAt: String(row.created_at),
    });
  });
  return turns.slice(-limit);
}

/** Permintaan sebelumnya yang jadi dasar kalau siswa hanya bilang "lagi dong" */
export function lastTutorRequest(studentId: string, lessonId: number): TutorTurn | null {
  // Lewati lanjutan ("lagi", "lagi dong") supaya "lagi" berkali-kali tetap merujuk permintaan aslinya
  const trail = getTutorTrail(studentId, lessonId, 12).filter((t) => t.mode === 'qa' && !isFollowUpRequest(t.text));
  return trail[trail.length - 1] || null;
}

/**
 * Ringkasan untuk prompt: jejak sesi + profil belajar.
 * Sengaja dibuat dari data, bukan dari ingatan model, supaya akurat dan tidak bocor antar siswa.
 */
export function buildTutorMemory(studentId: string, lessonId: number, questionId: string): string {
  const db = getDb();
  const curriculum = getStudentCurriculum(studentId);
  const lesson = curriculum.find((l) => l.id === lessonId);
  if (!lesson) return '';
  const currentNo = lesson.questions.findIndex((q) => q.id === questionId) + 1;
  const lines: string[] = [];

  // 1. Jejak sesi
  const trail = getTutorTrail(studentId, lessonId);
  if (trail.length) {
    lines.push('Permintaan siswa ke tutor di sesi ini (lama → baru):');
    for (const t of trail) {
      const label = t.mode === 'check_sentence' ? 'uji kalimat' : FORMAT_LABEL[t.format] || t.format;
      const where = t.questionNo === currentNo ? 'soal ini' : `soal ${t.questionNo}`;
      lines.push(`- [${where}, ${label}] "${t.text}"`);
    }
  }

  // 2. Posisi & progres
  const passed = curriculum.filter((l) => l.passed).length;
  const ids = lesson.questions.map((q) => q.id);
  const answers = ids.length
    ? (db
        .prepare(
          `SELECT question_id, prompt, user_answer, passed, mistake_tag FROM lesson_answers
           WHERE student_id = ? AND question_id IN (${ids.map(() => '?').join(',')})`
        )
        .all(studentId, ...ids) as SqlRow[])
    : [];
  const correct = answers.filter((a) => Number(a.passed) === 1).length;
  lines.push(
    `Posisi: ${lesson.title.split(':')[0]}, soal ${currentNo} dari ${lesson.questions.length}. ` +
      `Benar ${correct}/${lesson.questions.length} di pertemuan ini, ${passed} pertemuan sudah lulus.`
  );

  // 3. Kesalahan yang sering muncul (semua pertemuan)
  const mistakes = db
    .prepare(
      `SELECT mistake_tag, COUNT(*) AS n FROM lesson_answers
       WHERE student_id = ? AND passed = 0 AND mistake_tag IS NOT NULL AND mistake_tag NOT IN ('empty')
       GROUP BY mistake_tag ORDER BY n DESC LIMIT 4`
    )
    .all(studentId) as SqlRow[];
  if (mistakes.length) {
    lines.push(`Kesalahan yang sering muncul: ${mistakes.map((m) => `${m.mistake_tag} (${m.n}x)`).join(', ')}.`);
  }

  // 4. Jawaban salah terakhir di pertemuan ini
  const wrong = answers.filter((a) => Number(a.passed) === 0 && a.user_answer).slice(-3);
  if (wrong.length) {
    lines.push('Jawaban salah terakhir di pertemuan ini:');
    for (const w of wrong) {
      lines.push(`- soal ${ids.indexOf(String(w.question_id)) + 1}: "${String(w.user_answer).slice(0, 80)}"`);
    }
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Tema belajar per siswa
// ---------------------------------------------------------------------------

const themeKey = (studentId: string) => `theme:${studentId}`;

export function getStudentTheme(studentId: string): ThemeId {
  return parseTheme(getAppState(getDb(), themeKey(studentId), DEFAULT_THEME));
}

/**
 * Tema dipilih per kursus: bebas sebelum menjawab soal pertama, lalu terkunci sampai semua pertemuan lulus.
 * `chosen` false = siswa belum pernah memilih → tampilkan pilihan tema di awal.
 */
export function getThemeStatus(studentId: string) {
  const db = getDb();
  const theme = getStudentTheme(studentId);
  const chosen = getAppState(db, themeKey(studentId), null) != null;
  const started =
    !!db.prepare('SELECT 1 FROM lesson_answers WHERE student_id = ? LIMIT 1').get(studentId) ||
    !!db.prepare('SELECT 1 FROM student_lessons WHERE student_id = ? AND passed = 1 LIMIT 1').get(studentId);
  const total = getCurriculumFromDb(db).length;
  const passed = Number(
    (db.prepare('SELECT COUNT(*) n FROM student_lessons WHERE student_id = ? AND passed = 1').get(studentId) as SqlRow).n
  );
  const finished = total > 0 && passed >= total;
  const locked = started && !finished;
  return {
    theme,
    chosen,
    locked,
    reason: locked ? `Tema terkunci sampai semua ${total} pertemuan selesai (${passed}/${total})` : '',
  };
}

function themesInUse(): ThemeId[] {
  const rows = getDb().prepare("SELECT value FROM app_state WHERE key LIKE 'theme:%'").all() as SqlRow[];
  const used = new Set<ThemeId>([DEFAULT_THEME]);
  for (const r of rows) used.add(parseTheme(parseJsonSafe(r.value, DEFAULT_THEME)));
  return [...used];
}

/**
 * Ganti tema. Pertemuan yang belum dimulai (belum lulus & belum ada jawaban) melepas set lamanya,
 * jadi saat dibuka mendapat set tema baru. Pertemuan yang sedang dikerjakan tetap, supaya progres tidak hilang.
 */
export function setStudentTheme(studentId: string, theme: ThemeId): { released: number[] } {
  const status = getThemeStatus(studentId);
  if (status.locked && theme !== status.theme) throw new Error(status.reason);
  const db = getDb();
  setAppState(db, themeKey(studentId), theme);
  const rows = db
    .prepare(
      `SELECT sl.lesson_id, sl.set_id FROM student_lessons sl
       WHERE sl.student_id = ? AND sl.passed = 0 AND sl.set_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM lesson_answers la JOIN set_questions sq ON sq.id = la.question_id
           WHERE la.student_id = sl.student_id AND sq.set_id = sl.set_id
         )`
    )
    .all(studentId) as SqlRow[];
  for (const r of rows) {
    db.prepare('UPDATE student_lessons SET set_id = NULL WHERE student_id = ? AND lesson_id = ?').run(studentId, r.lesson_id);
  }
  triggerStockFill();
  return { released: rows.map((r) => Number(r.lesson_id)) };
}

/** Siapkan 1 set tema untuk pertemuan berikutnya supaya siswa tidak mendapat soal cadangan programmer. */
export async function prepareThemeSet(lessonId: number, theme: ThemeId): Promise<void> {
  const db = getDb();
  const has = db
    .prepare("SELECT 1 FROM question_sets WHERE lesson_id = ? AND source = 'ai' AND assigned_to IS NULL AND theme = ?")
    .get(lessonId, theme);
  if (has) return;
  const lesson = getCurriculumFromDb(db).find((l) => l.id === lessonId);
  if (!lesson) return;
  insertSet(db, lessonId, 'ai', await generateQuestionSet(lesson, theme), null, theme);
}
