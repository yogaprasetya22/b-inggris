import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { calculateLessonsStats } from './progressStats.ts';
import { computeQuestionDeepExplanation } from './explanations.ts';
import { LESSONS as SEED_LESSONS } from '../data/lessons.ts';
import { SEED_HANDBOOK_ENTRIES } from '../data/handbook.ts';
import { SEED_METHOD_CARDS, SEED_UI_CONFIG } from '../data/uiSeedConfig.ts';
import { buildHandbookBreakdown } from './grammarBreakdown.ts';
import type {
  AiEvaluationResult,
  AiResponseFormat,
  AiThreadMessage,
  AiThreadMeta,
  ExampleQaEntry,
  ExampleQaMini,
  HandbookBreakdown,
  HandbookEntry,
  HandbookExample,
  HandbookLevel,
  Lesson,
  LessonProgress,
  MethodCardItem,
  ProgressState,
  Question,
  QuestionType,
  RealCaseExample,
  UiConfigBundle,
} from '../types/dev-english.ts';

type SqlRow = Record<string, any>;

function resolveProjectRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i += 1) {
    const pkg = path.join(dir, 'package.json');
    if (fs.existsSync(pkg) && !dir.includes(`${path.sep}node_modules`)) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

const PROJECT_ROOT = resolveProjectRoot();
// DEV_ENGLISH_DB dipakai tes supaya tidak menulis ke database asli
const DB_PATH = process.env.DEV_ENGLISH_DB || path.join(PROJECT_ROOT, 'dev-english.db');
const LEGACY_JSON_PATH = path.join(PROJECT_ROOT, 'progress-siswa.json');

let dbInstance: DatabaseSync | null = null;

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lesson_answers (
      question_id TEXT PRIMARY KEY,
      lesson_id INTEGER NOT NULL,
      prompt TEXT NOT NULL,
      type TEXT NOT NULL,
      user_answer TEXT NOT NULL,
      passed INTEGER NOT NULL DEFAULT 0,
      is_almost INTEGER NOT NULL DEFAULT 0,
      mistake_tag TEXT,
      feedback_json TEXT,
      ai_evaluation_json TEXT,
      answered_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS answer_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lesson_id INTEGER NOT NULL,
      lesson_title TEXT NOT NULL,
      question_id TEXT NOT NULL,
      prompt TEXT NOT NULL,
      user_answer TEXT NOT NULL,
      passed INTEGER NOT NULL DEFAULT 0,
      mistake_tag TEXT,
      timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_threads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id TEXT NOT NULL,
      role TEXT NOT NULL,
      mode TEXT NOT NULL,
      text TEXT NOT NULL,
      sentence TEXT,
      example_en TEXT,
      example_id TEXT,
      examples_json TEXT,
      evaluation_json TEXT,
      response_format TEXT,
      meta_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_ai_threads_qid ON ai_threads(question_id, id);

    CREATE TABLE IF NOT EXISTS question_examples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id TEXT NOT NULL,
      context TEXT NOT NULL,
      en TEXT NOT NULL,
      id_translation TEXT NOT NULL,
      reason TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'ai',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_question_examples_qid ON question_examples(question_id, id);

    CREATE TABLE IF NOT EXISTS example_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id TEXT NOT NULL,
      example_en TEXT NOT NULL,
      user_question TEXT NOT NULL,
      ai_reply TEXT NOT NULL,
      mini_example_en TEXT,
      mini_example_id TEXT,
      mini_examples_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_example_questions_lookup ON example_questions(question_id, example_en, id);

    CREATE TABLE IF NOT EXISTS lessons (
      id INTEGER PRIMARY KEY,
      sort_order INTEGER NOT NULL,
      week TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      story_arc TEXT,
      goal TEXT NOT NULL,
      golden_rule TEXT NOT NULL,
      formulas_json TEXT NOT NULL,
      cheat_sheet_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      lesson_id INTEGER NOT NULL,
      sort_order INTEGER NOT NULL,
      type TEXT NOT NULL,
      case_title TEXT,
      prompt TEXT NOT NULL,
      instruction TEXT NOT NULL,
      template TEXT,
      options_json TEXT,
      words_json TEXT,
      accepted_answers_json TEXT,
      required_keywords_json TEXT,
      placeholder TEXT,
      hint TEXT NOT NULL,
      explanation TEXT,
      deep_explanation_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_questions_lesson ON questions(lesson_id, sort_order, id);

    CREATE TABLE IF NOT EXISTS handbook_entries (
      id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL,
      keyword TEXT NOT NULL,
      aliases_json TEXT NOT NULL,
      meaning_id TEXT NOT NULL,
      category TEXT NOT NULL,
      level TEXT,
      source TEXT DEFAULT 'curated',
      phonetic TEXT,
      audio_url TEXT,
      part_of_speech TEXT,
      quick_formula TEXT NOT NULL,
      simple_explain TEXT NOT NULL,
      trap_note TEXT NOT NULL,
      examples_json TEXT NOT NULL,
      breakdown_json TEXT,
      lesson_id INTEGER NOT NULL,
      created_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_handbook_sort ON handbook_entries(sort_order, id);

    CREATE TABLE IF NOT EXISTS method_cards (
      id TEXT PRIMARY KEY,
      sort_order INTEGER NOT NULL,
      tag TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      action_text TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ui_configs (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );

    -- Stok set soal per pertemuan. assigned_to NULL = masih di stok
    CREATE TABLE IF NOT EXISTS question_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lesson_id INTEGER NOT NULL,
      source TEXT NOT NULL,
      assigned_to TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_question_sets_stock ON question_sets(lesson_id, source, assigned_to);

    CREATE TABLE IF NOT EXISTS set_questions (
      id TEXT PRIMARY KEY,
      set_id INTEGER NOT NULL,
      lesson_id INTEGER NOT NULL,
      sort_order INTEGER NOT NULL,
      question_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_set_questions_set ON set_questions(set_id, sort_order);

    CREATE TABLE IF NOT EXISTS student_lessons (
      student_id TEXT NOT NULL,
      lesson_id INTEGER NOT NULL,
      set_id INTEGER,
      attempt INTEGER NOT NULL DEFAULT 1,
      passed INTEGER NOT NULL DEFAULT 0,
      best_score REAL NOT NULL DEFAULT 0,
      unlocked_at TEXT NOT NULL,
      passed_at TEXT,
      PRIMARY KEY (student_id, lesson_id)
    );

    -- Log setiap panggilan AI: untuk melacak jawaban aneh & membandingkan versi prompt / model
    CREATE TABLE IF NOT EXISTS ai_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      purpose TEXT NOT NULL,
      model TEXT,
      prompt_version TEXT,
      duration_ms INTEGER,
      prompt_chars INTEGER,
      ok INTEGER NOT NULL,
      error TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_ai_calls_at ON ai_calls(at);

    CREATE TABLE IF NOT EXISTS lesson_materials (
      lesson_id INTEGER PRIMARY KEY,
      material_json TEXT NOT NULL,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  for (const table of ['lesson_answers', 'answer_history']) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes('student_id')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN student_id TEXT NOT NULL DEFAULT 'legacy'`);
    }
  }

  const setCols = db.prepare('PRAGMA table_info(question_sets)').all().map((c) => c.name);
  if (!setCols.includes('theme')) {
    db.exec("ALTER TABLE question_sets ADD COLUMN theme TEXT NOT NULL DEFAULT 'programmer'");
  }

  const threadCols = db.prepare('PRAGMA table_info(ai_threads)').all().map((c) => c.name);
  if (!threadCols.includes('examples_json')) {
    db.exec('ALTER TABLE ai_threads ADD COLUMN examples_json TEXT');
  }
  if (!threadCols.includes('response_format')) {
    db.exec('ALTER TABLE ai_threads ADD COLUMN response_format TEXT');
  }
  if (!threadCols.includes('meta_json')) {
    db.exec('ALTER TABLE ai_threads ADD COLUMN meta_json TEXT');
  }
  if (!threadCols.includes('images_json')) {
    db.exec('ALTER TABLE ai_threads ADD COLUMN images_json TEXT');
  }
  const exQaCols = db.prepare('PRAGMA table_info(example_questions)').all().map((c) => c.name);
  if (!exQaCols.includes('mini_examples_json')) {
    db.exec('ALTER TABLE example_questions ADD COLUMN mini_examples_json TEXT');
  }
  const questionCols = db.prepare('PRAGMA table_info(questions)').all().map((c) => c.name);
  if (!questionCols.includes('deep_explanation_json')) {
    db.exec('ALTER TABLE questions ADD COLUMN deep_explanation_json TEXT');
  }
  const handbookCols = db.prepare('PRAGMA table_info(handbook_entries)').all().map((c) => c.name);
  if (!handbookCols.includes('level')) {
    db.exec('ALTER TABLE handbook_entries ADD COLUMN level TEXT');
  }
  if (!handbookCols.includes('source')) {
    db.exec("ALTER TABLE handbook_entries ADD COLUMN source TEXT DEFAULT 'curated'");
  }
  if (!handbookCols.includes('phonetic')) {
    db.exec('ALTER TABLE handbook_entries ADD COLUMN phonetic TEXT');
  }
  if (!handbookCols.includes('audio_url')) {
    db.exec('ALTER TABLE handbook_entries ADD COLUMN audio_url TEXT');
  }
  if (!handbookCols.includes('part_of_speech')) {
    db.exec('ALTER TABLE handbook_entries ADD COLUMN part_of_speech TEXT');
  }
  if (!handbookCols.includes('created_at')) {
    db.exec('ALTER TABLE handbook_entries ADD COLUMN created_at TEXT');
  }
  if (!handbookCols.includes('breakdown_json')) {
    db.exec('ALTER TABLE handbook_entries ADD COLUMN breakdown_json TEXT');
  }
}

export function getAppState<T = any>(db: DatabaseSync, key: string, fallback: T = null as T): T {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as SqlRow | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(String(row.value)) as T;
  } catch {
    return fallback;
  }
}

export function setAppState(db: DatabaseSync, key: string, value: unknown): string {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO app_state (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, JSON.stringify(value), now);
  return now;
}

function migrateLegacyJsonIfEmpty(db: DatabaseSync): void {
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM lesson_answers').get() as SqlRow | undefined;
  const stateCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM app_state').get() as SqlRow | undefined;
  if ((countRow?.cnt || 0) > 0 || (stateCountRow?.cnt || 0) > 0) return;
  if (!fs.existsSync(LEGACY_JSON_PATH)) return;

  try {
    const raw = fs.readFileSync(LEGACY_JSON_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    saveSubmittedProgressInternal(db, parsed, 'legacy');
    if (parsed.activeContext) {
      setAppState(db, 'activeContext', parsed.activeContext);
    }
    if (parsed.aiThreads && typeof parsed.aiThreads === 'object') {
      for (const [qid, msgs] of Object.entries(parsed.aiThreads)) {
        if (!Array.isArray(msgs)) continue;
        for (const msg of msgs) {
          appendAiThreadInternal(db, qid, [msg]);
        }
      }
    }
  } catch {
    // Ignore malformed legacy JSON
  }
}

export function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

function seedCurriculumIfEmpty(db: DatabaseSync): void {
  const alreadySeeded = getAppState<boolean>(db, 'curriculumSeededV1', false);
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM lessons').get() as SqlRow | undefined;
  const qCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM questions').get() as SqlRow | undefined;
  const expectedQuestions = SEED_LESSONS.reduce((n, l) => n + l.questions.length, 0);
  if (
    alreadySeeded &&
    (countRow?.cnt || 0) >= SEED_LESSONS.length &&
    (qCountRow?.cnt || 0) >= expectedQuestions
  ) {
    return;
  }
  // INSERT OR IGNORE: pertemuan/soal lama (dan progresnya) tetap, yang baru ditambahkan

  const insertLesson = db.prepare(
    `INSERT OR IGNORE INTO lessons (
      id, sort_order, week, title, subtitle, story_arc, goal, golden_rule, formulas_json, cheat_sheet_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertQuestion = db.prepare(
    `INSERT OR IGNORE INTO questions (
      id, lesson_id, sort_order, type, case_title, prompt, instruction, template,
      options_json, words_json, accepted_answers_json, required_keywords_json,
      placeholder, hint, explanation, deep_explanation_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  db.exec('BEGIN');
  try {
    SEED_LESSONS.forEach((lesson, lIdx) => {
      insertLesson.run(
        lesson.id,
        lIdx + 1,
        lesson.week,
        lesson.title,
        lesson.subtitle,
        lesson.storyArc || null,
        lesson.goal,
        lesson.goldenRule,
        JSON.stringify(lesson.formulas || []),
        JSON.stringify(lesson.cheatSheet || [])
      );

      lesson.questions.forEach((q, qIdx) => {
        const deep = computeQuestionDeepExplanation(q, lesson);
        insertQuestion.run(
          q.id,
          lesson.id,
          qIdx + 1,
          q.type,
          q.caseTitle || null,
          q.prompt,
          q.instruction,
          q.template || null,
          q.options ? JSON.stringify(q.options) : null,
          q.words ? JSON.stringify(q.words) : null,
          q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
          q.requiredKeywords ? JSON.stringify(q.requiredKeywords) : null,
          q.placeholder || null,
          q.hint,
          q.explanation || null,
          deep ? JSON.stringify(deep) : null
        );
      });
    });
    // Samakan urutan tampil dengan urutan seed (Pertemuan 0 paling atas)
    const updateOrder = db.prepare('UPDATE lessons SET sort_order = ? WHERE id = ?');
    SEED_LESSONS.forEach((lesson, lIdx) => updateOrder.run(lIdx + 1, lesson.id));
    setAppState(db, 'curriculumSeededV1', true);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function migrateDeepExplanationsV2(db: DatabaseSync): void {
  const migrated = getAppState<boolean>(db, 'curriculumDeepSeededV2', false);
  const missingRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM questions WHERE deep_explanation_json IS NULL')
    .get() as SqlRow | undefined;
  if (migrated && (missingRow?.cnt || 0) === 0) return;

  const lessonRows = db.prepare('SELECT * FROM lessons ORDER BY sort_order ASC, id ASC').all() as SqlRow[];
  const lessonMap = new Map<number, Lesson>();
  for (const row of lessonRows) {
    lessonMap.set(Number(row.id), {
      id: Number(row.id),
      week: String(row.week),
      title: String(row.title),
      subtitle: String(row.subtitle),
      storyArc: row.story_arc ? String(row.story_arc) : undefined,
      goal: String(row.goal),
      goldenRule: String(row.golden_rule),
      formulas: parseJsonSafe(row.formulas_json, []),
      cheatSheet: parseJsonSafe(row.cheat_sheet_json, []),
      questions: [],
    });
  }

  const questionRows = db.prepare('SELECT * FROM questions ORDER BY lesson_id ASC, sort_order ASC').all() as SqlRow[];
  const updateStmt = db.prepare('UPDATE questions SET deep_explanation_json = ? WHERE id = ?');

  db.exec('BEGIN');
  try {
    for (const r of questionRows) {
      if (migrated && r.deep_explanation_json) continue;
      const q = mapQuestionRow(r);
      const lesson = lessonMap.get(Number(r.lesson_id)) || null;
      const deep = computeQuestionDeepExplanation(q, lesson);
      updateStmt.run(deep ? JSON.stringify(deep) : null, String(r.id));
    }
    setAppState(db, 'curriculumDeepSeededV2', true);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function migrateHandbookV6Safe(db: DatabaseSync): void {
  const seededCount = Number(getAppState<number>(db, 'handbookSeededV8Safe', 0));
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM handbook_entries WHERE source IS NULL OR source = 'curated'")
    .get() as SqlRow | undefined;
  const curatedCount = Number(row?.cnt || 0);
  if (seededCount === SEED_HANDBOOK_ENTRIES.length && curatedCount === SEED_HANDBOOK_ENTRIES.length) {
    return;
  }

  const upsert = db.prepare(`
    INSERT INTO handbook_entries (
      id, sort_order, keyword, aliases_json, meaning_id, category, level, source,
      quick_formula, simple_explain, trap_note, examples_json, breakdown_json, lesson_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'curated', ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sort_order = excluded.sort_order,
      keyword = excluded.keyword,
      aliases_json = excluded.aliases_json,
      meaning_id = excluded.meaning_id,
      category = excluded.category,
      level = excluded.level,
      source = 'curated',
      quick_formula = excluded.quick_formula,
      simple_explain = excluded.simple_explain,
      trap_note = excluded.trap_note,
      examples_json = excluded.examples_json,
      breakdown_json = excluded.breakdown_json,
      lesson_id = excluded.lesson_id
  `);

  const now = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    // Only refresh curated entries so entries imported from internet APIs are preserved.
    db.exec("DELETE FROM handbook_entries WHERE source IS NULL OR source = 'curated'");
    SEED_HANDBOOK_ENTRIES.forEach((entry, index) => {
      const breakdown = entry.breakdown || buildHandbookBreakdown(entry);
      upsert.run(
        entry.id,
        index,
        entry.keyword,
        JSON.stringify(entry.aliases || []),
        entry.meaningId,
        entry.category,
        entry.level || 'Dasar',
        entry.quickFormula,
        entry.simpleExplain,
        entry.trapNote,
        JSON.stringify(entry.examples || []),
        JSON.stringify(breakdown),
        entry.lessonId,
        now
      );
    });
    setAppState(db, 'handbookSeededV8Safe', SEED_HANDBOOK_ENTRIES.length);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function migrateHandbookBreakdownsV8(db: DatabaseSync): void {
  if (getAppState<boolean>(db, 'handbookBreakdownsSeededV8', false)) return;

  const rows = db.prepare('SELECT * FROM handbook_entries').all() as SqlRow[];
  const update = db.prepare('UPDATE handbook_entries SET breakdown_json = ? WHERE id = ?');

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const r of rows) {
      const entry: HandbookEntry = {
        id: String(r.id),
        keyword: String(r.keyword),
        aliases: parseJsonSafe<string[]>(r.aliases_json, []),
        meaningId: String(r.meaning_id),
        category: String(r.category),
        level: (r.level ? String(r.level) : 'Dasar') as HandbookLevel,
        source: (r.source === 'internet' ? 'internet' : 'curated') as 'curated' | 'internet',
        partOfSpeech: r.part_of_speech ? String(r.part_of_speech) : undefined,
        quickFormula: String(r.quick_formula),
        simpleExplain: String(r.simple_explain),
        trapNote: String(r.trap_note),
        examples: parseJsonSafe<HandbookExample[]>(r.examples_json, []),
        lessonId: Number(r.lesson_id || 1),
      };
      update.run(JSON.stringify(buildHandbookBreakdown(entry)), entry.id);
    }
    setAppState(db, 'handbookBreakdownsSeededV8', true);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function migrateMethodAndUiConfigV6(db: DatabaseSync): void {
  if (getAppState<boolean>(db, 'methodAndUiConfigSeededV8', false)) return;

  const now = new Date().toISOString();
  const upsertMethod = db.prepare(`
    INSERT INTO method_cards (id, sort_order, tag, title, description, action_text)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sort_order = excluded.sort_order,
      tag = excluded.tag,
      title = excluded.title,
      description = excluded.description,
      action_text = excluded.action_text
  `);
  const upsertUi = db.prepare(`
    INSERT INTO ui_configs (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = excluded.updated_at
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    SEED_METHOD_CARDS.forEach((card, index) => {
      upsertMethod.run(card.id, index, card.tag, card.title, card.desc, card.action);
    });
    upsertUi.run('main', JSON.stringify(SEED_UI_CONFIG), now);
    setAppState(db, 'methodAndUiConfigSeededV8', true);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function migrateRemoveSchoolLabelsV5(db: DatabaseSync): void {
  if (getAppState<boolean>(db, 'schoolLabelsRemovedV5', false)) return;

  const lessonById = new Map(SEED_LESSONS.map((l) => [l.id, l]));
  const updateLessonWeek = db.prepare('UPDATE lessons SET week = ? WHERE id = ?');
  const updateQuestionDeep = db.prepare(
    'UPDATE questions SET deep_explanation_json = ? WHERE id = ?'
  );

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const lesson of SEED_LESSONS) {
      updateLessonWeek.run(lesson.week, lesson.id);
    }

    const qRows = db.prepare('SELECT * FROM questions').all() as SqlRow[];
    for (const row of qRows) {
      const lesson = lessonById.get(Number(row.lesson_id));
      if (!lesson) continue;
      const mapped = mapQuestionRow(row);
      const deep = computeQuestionDeepExplanation(mapped, lesson);
      updateQuestionDeep.run(JSON.stringify(deep), String(row.id));
    }

    setAppState(db, 'schoolLabelsRemovedV5', true);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Teks soal yang diperbarui di data (bukan struktur): samakan isi DB tanpa menyentuh jawaban siswa */
function migrateQuestionTextsV10(db: DatabaseSync): void {
  if (getAppState<boolean>(db, 'questionTextsV10', false)) return;
  const update = db.prepare('UPDATE questions SET explanation = ?, hint = ? WHERE id = ?');
  for (const lesson of SEED_LESSONS) {
    for (const q of lesson.questions) {
      if (q.id === 'p12-q10') update.run(q.explanation || null, q.hint, q.id);
    }
  }
  setAppState(db, 'questionTextsV10', true);
}

export function logAiCall(entry: {
  purpose: string;
  model?: string;
  promptVersion: string;
  durationMs: number;
  promptChars: number;
  ok: boolean;
  error?: string;
}): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO ai_calls (at, purpose, model, prompt_version, duration_ms, prompt_chars, ok, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      new Date().toISOString(),
      entry.purpose,
      entry.model || null,
      entry.promptVersion,
      Math.round(entry.durationMs),
      entry.promptChars,
      entry.ok ? 1 : 0,
      entry.error ? entry.error.slice(0, 300) : null
    );
    // Simpan 5000 log terakhir saja
    db.exec('DELETE FROM ai_calls WHERE id <= (SELECT MAX(id) - 5000 FROM ai_calls)');
  } catch {
    // Log tidak boleh menggagalkan jawaban
  }
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = new DatabaseSync(DB_PATH);
    initSchema(dbInstance);
    seedCurriculumIfEmpty(dbInstance);
    migrateDeepExplanationsV2(dbInstance);
    migrateRemoveSchoolLabelsV5(dbInstance);
    migrateHandbookV6Safe(dbInstance);
    migrateHandbookBreakdownsV8(dbInstance);
    migrateMethodAndUiConfigV6(dbInstance);
    migrateLegacyJsonIfEmpty(dbInstance);
    migrateQuestionTextsV10(dbInstance);
  }
  return dbInstance;
}

export function getHandbookFromDb(existingDb?: DatabaseSync): HandbookEntry[] {
  const db = existingDb || getDb();
  const rows = db
    .prepare('SELECT * FROM handbook_entries ORDER BY sort_order ASC, id ASC')
    .all() as SqlRow[];
  return rows.map((r) => ({
    id: String(r.id),
    keyword: String(r.keyword),
    aliases: parseJsonSafe<string[]>(r.aliases_json, []),
    meaningId: String(r.meaning_id),
    category: String(r.category),
    level: (r.level ? String(r.level) : 'Dasar') as HandbookLevel,
    source: (r.source === 'internet' ? 'internet' : 'curated') as 'curated' | 'internet',
    phonetic: r.phonetic ? String(r.phonetic) : undefined,
    audioUrl: r.audio_url ? String(r.audio_url) : undefined,
    partOfSpeech: r.part_of_speech ? String(r.part_of_speech) : undefined,
    quickFormula: String(r.quick_formula),
    simpleExplain: String(r.simple_explain),
    trapNote: String(r.trap_note),
    examples: parseJsonSafe<HandbookExample[]>(r.examples_json, []),
    breakdown: r.breakdown_json
      ? parseJsonSafe<HandbookBreakdown | undefined>(r.breakdown_json, undefined)
      : undefined,
    lessonId: Number(r.lesson_id || 1),
  }));
}

export function upsertHandbookEntry(entry: HandbookEntry): HandbookEntry {
  const db = getDb();
  const now = new Date().toISOString();
  const maxRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM handbook_entries')
    .get() as SqlRow | undefined;
  const nextOrder = Number(maxRow?.max_order || 0) + 1;
  const breakdown = entry.breakdown || buildHandbookBreakdown(entry);
  entry.breakdown = breakdown;

  db.prepare(`
    INSERT INTO handbook_entries (
      id, sort_order, keyword, aliases_json, meaning_id, category, level, source,
      phonetic, audio_url, part_of_speech,
      quick_formula, simple_explain, trap_note, examples_json, breakdown_json, lesson_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      keyword = excluded.keyword,
      aliases_json = excluded.aliases_json,
      meaning_id = excluded.meaning_id,
      category = excluded.category,
      level = excluded.level,
      source = excluded.source,
      phonetic = excluded.phonetic,
      audio_url = excluded.audio_url,
      part_of_speech = excluded.part_of_speech,
      quick_formula = excluded.quick_formula,
      simple_explain = excluded.simple_explain,
      trap_note = excluded.trap_note,
      examples_json = excluded.examples_json,
      breakdown_json = excluded.breakdown_json,
      lesson_id = excluded.lesson_id
  `).run(
    entry.id,
    nextOrder,
    entry.keyword,
    JSON.stringify(entry.aliases || []),
    entry.meaningId,
    entry.category,
    entry.level || 'Dasar',
    entry.source || 'internet',
    entry.phonetic || null,
    entry.audioUrl || null,
    entry.partOfSpeech || null,
    entry.quickFormula,
    entry.simpleExplain,
    entry.trapNote,
    JSON.stringify(entry.examples || []),
    JSON.stringify(breakdown),
    entry.lessonId || 2,
    now
  );

  return entry;
}

export function getMethodCardsFromDb(existingDb?: DatabaseSync): MethodCardItem[] {
  const db = existingDb || getDb();
  const rows = db
    .prepare('SELECT * FROM method_cards ORDER BY sort_order ASC, id ASC')
    .all() as SqlRow[];
  return rows.map((r) => ({
    id: String(r.id),
    tag: String(r.tag),
    title: String(r.title),
    desc: String(r.description),
    action: String(r.action_text),
  }));
}

export function getUiConfigFromDb(existingDb?: DatabaseSync): UiConfigBundle {
  const db = existingDb || getDb();
  const row = db
    .prepare("SELECT value_json FROM ui_configs WHERE key = 'main'")
    .get() as SqlRow | undefined;
  const parsed = row ? parseJsonSafe<Partial<UiConfigBundle>>(row.value_json, {}) : {};
  const merged = { ...SEED_UI_CONFIG, ...parsed } as UiConfigBundle;
  // Config tersimpan di DB dibuat sebelum format "practice" ada: tambahkan yang belum ada
  const anyMerged = merged as any;
  const seed = SEED_UI_CONFIG as any;
  anyMerged.aiFormatLabels = { ...seed.aiFormatLabels, ...(anyMerged.aiFormatLabels || {}) };
  for (const key of ['aiFormatOptions', 'aiQuickChips'] as const) {
    const list = Array.isArray(anyMerged[key]) ? [...anyMerged[key]] : [];
    for (const item of seed[key] || []) {
      // Chip dibedakan dari label (beberapa chip bisa punya format yang sama)
      const idOf = (x: any) => (key === 'aiQuickChips' ? x.label : x.value);
      const id = idOf(item);
      if (!list.some((x: any) => idOf(x) === id)) {
        key === 'aiQuickChips' ? list.unshift(item) : list.push(item);
      }
    }
    anyMerged[key] = list;
  }
  return merged;
}

export function mapQuestionRow(r: SqlRow): Question {
  return {
    id: String(r.id),
    type: String(r.type) as QuestionType,
    caseTitle: r.case_title ? String(r.case_title) : undefined,
    prompt: String(r.prompt),
    instruction: String(r.instruction),
    template: r.template ? String(r.template) : undefined,
    options: r.options_json ? parseJsonSafe<string[] | undefined>(r.options_json, undefined) : undefined,
    words: r.words_json ? parseJsonSafe<string[] | undefined>(r.words_json, undefined) : undefined,
    acceptedAnswers: r.accepted_answers_json
      ? parseJsonSafe<string[] | undefined>(r.accepted_answers_json, undefined)
      : undefined,
    requiredKeywords: r.required_keywords_json
      ? parseJsonSafe<string[] | undefined>(r.required_keywords_json, undefined)
      : undefined,
    placeholder: r.placeholder ? String(r.placeholder) : undefined,
    hint: String(r.hint),
    explanation: r.explanation ? String(r.explanation) : undefined,
    deepExplanation: r.deep_explanation_json
      ? parseJsonSafe(r.deep_explanation_json, null)
      : undefined,
  };
}

export function getCurriculumFromDb(existingDb?: DatabaseSync): Lesson[] {
  const db = existingDb || getDb();
  const lessonRows = db
    .prepare('SELECT * FROM lessons ORDER BY sort_order ASC, id ASC')
    .all() as SqlRow[];
  const questionRows = db
    .prepare('SELECT * FROM questions ORDER BY lesson_id ASC, sort_order ASC, id ASC')
    .all() as SqlRow[];

  const questionsByLesson = new Map<number, Question[]>();
  for (const r of questionRows) {
    const lid = Number(r.lesson_id);
    const arr = questionsByLesson.get(lid) || [];
    arr.push(mapQuestionRow(r));
    questionsByLesson.set(lid, arr);
  }

  return lessonRows.map((row) => ({
    id: Number(row.id),
    week: String(row.week),
    title: String(row.title),
    subtitle: String(row.subtitle),
    storyArc: row.story_arc ? String(row.story_arc) : undefined,
    goal: String(row.goal),
    goldenRule: String(row.golden_rule),
    formulas: parseJsonSafe(row.formulas_json, []),
    cheatSheet: parseJsonSafe(row.cheat_sheet_json, []),
    questions: questionsByLesson.get(Number(row.id)) || [],
  }));
}

type StudentCurriculumResolver = (studentId: string) => Lesson[];
let studentCurriculumResolver: StudentCurriculumResolver | null = null;

/** learning.ts mendaftarkan cara membangun kurikulum per siswa (soal hasil AI) */
export function setStudentCurriculumResolver(fn: StudentCurriculumResolver): void {
  studentCurriculumResolver = fn;
}

function curriculumFor(db: DatabaseSync, studentId: string): Lesson[] {
  return studentCurriculumResolver ? studentCurriculumResolver(studentId) : getCurriculumFromDb(db);
}

/** Soal dari set AI/cadangan disimpan terpisah dari soal statis */
function findSetQuestion(db: DatabaseSync, questionId: string): { lessonId: number; question: Question } | null {
  const row = db
    .prepare('SELECT lesson_id, question_json FROM set_questions WHERE id = ?')
    .get(questionId) as SqlRow | undefined;
  if (!row) return null;
  const question = parseJsonSafe<Question | null>(row.question_json, null);
  return question ? { lessonId: Number(row.lesson_id), question } : null;
}

export function findLessonAndQuestionFromDb({
  lessonId,
  questionId,
  questionNumber,
}: {
  lessonId?: number | string | null;
  questionId?: string | null;
  questionNumber?: number | string | null;
} = {}): { lesson: Lesson; question: Question } | null {
  const curriculum = getCurriculumFromDb();
  if (questionId) {
    const fromSet = findSetQuestion(getDb(), String(questionId));
    if (fromSet) {
      const lesson = curriculum.find((l) => l.id === fromSet.lessonId);
      if (lesson) return { lesson, question: fromSet.question };
    }
  }
  if (lessonId != null && questionId) {
    const lesson = curriculum.find((l) => l.id === Number(lessonId));
    const question = lesson?.questions.find((q) => q.id === String(questionId));
    return lesson && question ? { lesson, question } : null;
  }
  if (questionId) {
    for (const lesson of curriculum) {
      const question = lesson.questions.find((q) => q.id === String(questionId));
      if (question) return { lesson, question };
    }
    return null;
  }
  if (lessonId != null) {
    const lesson = curriculum.find((l) => l.id === Number(lessonId));
    if (!lesson) return null;
    const idx = Math.max(0, Number(questionNumber || 1) - 1);
    const question = lesson.questions[idx];
    return question ? { lesson, question } : null;
  }
  return null;
}

function recalculateAndSaveXp(db: DatabaseSync, studentId: string): { xp: number; updatedAt: string } {
  const rows = db
    .prepare('SELECT question_id, lesson_id, passed FROM lesson_answers WHERE student_id = ?')
    .all(studentId) as SqlRow[];
  const byLesson: Record<string, { answers: Record<string, { passed: boolean }> }> = {};
  for (const row of rows) {
    if (!byLesson[row.lesson_id]) byLesson[row.lesson_id] = { answers: {} };
    byLesson[row.lesson_id].answers[row.question_id] = { passed: Boolean(row.passed) };
  }

  const totalXp = calculateLessonsStats(
    byLesson as unknown as Record<string, Partial<LessonProgress>>,
    curriculumFor(db, studentId)
  );
  const now = setAppState(db, `xp:${studentId}`, totalXp);
  setAppState(db, `updatedAt:${studentId}`, now);
  return { xp: totalXp, updatedAt: now };
}

function saveSubmittedProgressInternal(
  db: DatabaseSync,
  incoming: Record<string, any>,
  studentId: string
): { xp: number; updatedAt: string } {
  const lessonsObj = (incoming?.lessons || {}) as Record<string, Partial<LessonProgress>>;
  const insertAnswer = db.prepare(
    `INSERT INTO lesson_answers (
      question_id, lesson_id, prompt, type, user_answer, passed, is_almost,
      mistake_tag, feedback_json, ai_evaluation_json, answered_at, student_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(question_id) DO UPDATE SET
      lesson_id = excluded.lesson_id,
      prompt = excluded.prompt,
      type = excluded.type,
      user_answer = excluded.user_answer,
      passed = excluded.passed,
      is_almost = excluded.is_almost,
      mistake_tag = excluded.mistake_tag,
      feedback_json = excluded.feedback_json,
      ai_evaluation_json = COALESCE(excluded.ai_evaluation_json, lesson_answers.ai_evaluation_json),
      answered_at = excluded.answered_at`
  );

  for (const [lessonIdStr, lp] of Object.entries(lessonsObj)) {
    const lessonId = Number(lessonIdStr);
    const answers = lp?.answers || {};
    for (const [qid, ans] of Object.entries(answers)) {
      if (!ans) continue;
      insertAnswer.run(
        qid,
        lessonId,
        String(ans.prompt || ''),
        String(ans.type || 'mcq'),
        String(ans.userAnswer || ''),
        ans.passed ? 1 : 0,
        ans.isAlmost ? 1 : 0,
        ans.mistakeTag || null,
        ans.feedback ? JSON.stringify(ans.feedback) : null,
        ans.aiEvaluation ? JSON.stringify(ans.aiEvaluation) : null,
        String(ans.answeredAt || new Date().toISOString()),
        studentId
      );
    }
  }

  if (Array.isArray(incoming?.history) && incoming.history.length > 0) {
    db.prepare('DELETE FROM answer_history WHERE student_id = ?').run(studentId);
    const insertHist = db.prepare(
      `INSERT INTO answer_history (
        lesson_id, lesson_title, question_id, prompt, user_answer, passed, mistake_tag, timestamp, student_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const h of incoming.history.slice(0, 60)) {
      insertHist.run(
        Number(h.lessonId || 1),
        String(h.lessonTitle || ''),
        String(h.questionId || ''),
        String(h.prompt || ''),
        String(h.userAnswer || ''),
        h.passed ? 1 : 0,
        h.mistakeTag || null,
        String(h.timestamp || new Date().toISOString()),
        studentId
      );
    }
  }

  return recalculateAndSaveXp(db, studentId);
}

function appendAiThreadInternal(db: DatabaseSync, questionId: string, messages: Array<Record<string, any>>): void {
  const stmt = db.prepare(
    `INSERT INTO ai_threads (
      question_id, role, mode, text, sentence, example_en, example_id, examples_json, evaluation_json, response_format, meta_json, created_at, images_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const msg of messages) {
    const examplesArr = Array.isArray(msg.examples) && msg.examples.length > 0
      ? msg.examples
      : msg.exampleEn
      ? [{ en: String(msg.exampleEn), id: String(msg.exampleId || '') }]
      : [];
    stmt.run(
      questionId,
      String(msg.role || 'user'),
      String(msg.mode || 'qa'),
      String(msg.text || ''),
      msg.sentence ? String(msg.sentence) : null,
      msg.exampleEn ? String(msg.exampleEn) : examplesArr[0]?.en || null,
      msg.exampleId ? String(msg.exampleId) : examplesArr[0]?.id || null,
      examplesArr.length > 0 ? JSON.stringify(examplesArr) : null,
      msg.evaluation ? JSON.stringify(msg.evaluation) : null,
      msg.responseFormat ? String(msg.responseFormat) : null,
      msg.meta ? JSON.stringify(msg.meta) : null,
      String(msg.createdAt || new Date().toISOString()),
      Array.isArray(msg.images) && msg.images.length ? JSON.stringify(msg.images) : null
    );
  }
}

function parseThreadExamples(row: SqlRow): Array<{ en: string; id: string; usage?: string }> {
  if (row.examples_json) {
    try {
      const parsed = JSON.parse(String(row.examples_json));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fallback below
    }
  }
  if (row.example_en) {
    return [{ en: String(row.example_en), id: String(row.example_id || '') }];
  }
  return [];
}

function mapThreadRow(row: SqlRow): AiThreadMessage {
  const examples = parseThreadExamples(row);
  let meta: AiThreadMeta | null = null;
  if (row.meta_json) {
    try {
      meta = JSON.parse(String(row.meta_json)) as AiThreadMeta;
    } catch {
      meta = null;
    }
  }
  return {
    id: row.id != null ? Number(row.id) : undefined,
    role: row.role,
    mode: row.mode,
    text: row.text,
    responseFormat: (row.response_format || meta?.responseFormat || undefined) as
      | Exclude<AiResponseFormat, 'auto'>
      | undefined,
    meta,
    images: row.images_json ? parseJsonSafe<string[]>(row.images_json, []) : undefined,
    exampleEn: row.example_en || examples[0]?.en || '',
    exampleId: row.example_id || examples[0]?.id || '',
    examples,
    evaluation: row.evaluation_json ? JSON.parse(String(row.evaluation_json)) : null,
    createdAt: row.created_at,
  };
}

function mapExampleQaRow(row: SqlRow): ExampleQaEntry & { id: number } {
  const miniExamples = parseMiniExamples(row);
  return {
    id: row.id,
    userQuestion: row.user_question,
    aiReply: row.ai_reply,
    miniExampleEn: row.mini_example_en || miniExamples[0]?.en || '',
    miniExampleId: row.mini_example_id || miniExamples[0]?.id || '',
    miniExamples,
    createdAt: row.created_at,
  };
}

export function getAiThread(questionId: string, limit = 24): AiThreadMessage[] {
  const db = getDb();
  const rows = (
    db
      .prepare(
        `SELECT id, role, mode, text, sentence, example_en, example_id, examples_json, evaluation_json, response_format, meta_json, created_at, images_json
         FROM ai_threads
         WHERE question_id = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(String(questionId), limit) as SqlRow[]
  ).reverse();

  return rows.map(mapThreadRow);
}

export function appendAiThread(questionId: string, messages: Array<Record<string, any>>): AiThreadMessage[] {
  const db = getDb();
  appendAiThreadInternal(db, String(questionId), messages);
  return getAiThread(questionId);
}

export function deleteAiThreadTurn(
  questionId: string,
  messageId?: number | null,
  createdAt?: string | null
): AiThreadMessage[] {
  const db = getDb();
  const qid = String(questionId);
  const rows = db
    .prepare('SELECT id, role, created_at FROM ai_threads WHERE question_id = ? ORDER BY id ASC')
    .all(qid) as SqlRow[];

  const targetIdx = rows.findIndex((r) =>
    messageId != null
      ? Number(r.id) === Number(messageId)
      : Boolean(createdAt) && String(r.created_at) === String(createdAt) && r.role === 'user'
  );

  if (targetIdx !== -1) {
    const idsToDelete = [Number(rows[targetIdx].id)];
    const nextRow = rows[targetIdx + 1];
    if (nextRow && nextRow.role === 'ai') {
      idsToDelete.push(Number(nextRow.id));
    }
    const delStmt = db.prepare('DELETE FROM ai_threads WHERE id = ? AND question_id = ?');
    for (const delId of idsToDelete) {
      delStmt.run(delId, qid);
    }
  }

  return getAiThread(qid);
}

export function getQuestionExamples(questionId: string): Array<RealCaseExample & { idNum: number; createdAt: string }> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, context, en, id_translation, reason, source, created_at
       FROM question_examples
       WHERE question_id = ?
       ORDER BY id ASC`
    )
    .all(String(questionId)) as SqlRow[];

  return rows.map((r) => ({
    idNum: r.id,
    context: r.context,
    en: r.en,
    id: r.id_translation,
    reason: r.reason,
    source: r.source,
    createdAt: r.created_at,
  }));
}

export function addQuestionExamples(
  questionId: string,
  examples: RealCaseExample[],
  source = 'ai',
  replaceAi = false
): Array<RealCaseExample & { idNum: number; createdAt: string }> {
  const db = getDb();
  const qid = String(questionId);
  if (replaceAi) {
    db.prepare('DELETE FROM question_examples WHERE question_id = ? AND source = ?').run(qid, source);
  }

  const existing = getQuestionExamples(qid);
  const seen = new Set(existing.map((e) => e.en.trim().toLowerCase()));
  const insert = db.prepare(
    `INSERT INTO question_examples (question_id, context, en, id_translation, reason, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  const now = new Date().toISOString();
  for (const ex of examples || []) {
    const en = String(ex.en || '').trim();
    if (!en) continue;
    const key = en.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    insert.run(
      qid,
      String(ex.context || 'Case Nyata'),
      en,
      String(ex.id || ''),
      String(ex.reason || ''),
      source,
      now
    );
  }

  return getQuestionExamples(qid);
}

function parseMiniExamples(row: SqlRow): ExampleQaMini[] {
  if (row.mini_examples_json) {
    try {
      const parsed = JSON.parse(String(row.mini_examples_json));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fallback
    }
  }
  if (row.mini_example_en) {
    return [{ en: String(row.mini_example_en), id: String(row.mini_example_id || '') }];
  }
  return [];
}

export function getExampleQa(questionId: string): Record<string, ExampleQaEntry[]> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, example_en, user_question, ai_reply, mini_example_en, mini_example_id, mini_examples_json, created_at
       FROM example_questions
       WHERE question_id = ?
       ORDER BY id ASC`
    )
    .all(String(questionId)) as SqlRow[];

  const map: Record<string, ExampleQaEntry[]> = {};
  for (const r of rows) {
    if (!map[r.example_en]) map[r.example_en] = [];
    map[r.example_en].push(mapExampleQaRow(r));
  }
  return map;
}

export function addExampleQa({
  questionId,
  exampleEn,
  userQuestion,
  aiReply,
  miniExampleEn = '',
  miniExampleId = '',
  miniExamples = [],
}: {
  questionId: string;
  exampleEn: string;
  userQuestion: string;
  aiReply: string;
  miniExampleEn?: string;
  miniExampleId?: string;
  miniExamples?: ExampleQaMini[];
}): Record<string, ExampleQaEntry[]> {
  const db = getDb();
  const now = new Date().toISOString();
  const arr =
    Array.isArray(miniExamples) && miniExamples.length > 0
      ? miniExamples
      : miniExampleEn
      ? [{ en: String(miniExampleEn), id: String(miniExampleId || '') }]
      : [];
  db.prepare(
    `INSERT INTO example_questions (
      question_id, example_en, user_question, ai_reply, mini_example_en, mini_example_id, mini_examples_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    String(questionId),
    String(exampleEn),
    String(userQuestion),
    String(aiReply),
    String(miniExampleEn || arr[0]?.en || ''),
    String(miniExampleId || arr[0]?.id || ''),
    arr.length > 0 ? JSON.stringify(arr) : null,
    now
  );
  return getExampleQa(questionId);
}

export function saveAiEvaluationForQuestion(
  lessonId: number,
  question: Question,
  userSentence: string,
  aiEval: AiEvaluationResult,
  studentId = 'legacy'
): { xp: number; updatedAt: string } {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO lesson_answers (
      question_id, lesson_id, prompt, type, user_answer, passed, is_almost,
      mistake_tag, feedback_json, ai_evaluation_json, answered_at, student_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(question_id) DO UPDATE SET
      user_answer = excluded.user_answer,
      passed = excluded.passed,
      is_almost = excluded.is_almost,
      mistake_tag = excluded.mistake_tag,
      ai_evaluation_json = excluded.ai_evaluation_json,
      answered_at = excluded.answered_at`
  ).run(
    question.id,
    Number(lessonId),
    String(question.prompt || ''),
    String(question.type || 'challenge'),
    String(userSentence),
    aiEval.passed ? 1 : 0,
    aiEval.verdict === 'HAMPIR_BENAR' ? 1 : 0,
    aiEval.passed ? null : 'ai-grammar-check',
    null,
    JSON.stringify(aiEval),
    now,
    studentId
  );

  return recalculateAndSaveXp(db, studentId);
}

export function saveSubmittedProgress(
  incoming: Record<string, any>,
  studentId = 'legacy'
): { savedAt: string; xp: number } {
  const db = getDb();
  const meta = saveSubmittedProgressInternal(db, incoming, studentId);
  if (incoming?.activeContext) {
    setAppState(db, `activeContext:${studentId}`, incoming.activeContext);
  }
  return { savedAt: meta.updatedAt, xp: meta.xp };
}

export function setActiveContext(ctx: Record<string, any>, studentId = 'legacy'): {
  savedAt: string;
  activeContext: {
    lessonId: number;
    questionId: string;
    activeTab: string;
    currentAnswer: string;
    updatedAt: string;
  };
} {
  const db = getDb();
  const prev = getAppState<Record<string, any> | null>(db, `activeContext:${studentId}`, null);
  const payload = {
    lessonId: Number(ctx.lessonId ?? prev?.lessonId ?? 1),
    questionId: String(ctx.questionId || prev?.questionId || ''),
    activeTab: String(ctx.activeTab || prev?.activeTab || 'theory'),
    currentAnswer: String(ctx.currentAnswer ?? ''),
    updatedAt: new Date().toISOString(),
  };
  const savedAt = setAppState(db, `activeContext:${studentId}`, payload);
  return { savedAt, activeContext: payload };
}

export function getFullProgress(studentId = 'legacy'): ProgressState & {
  activeContext: Record<string, any> | null;
  curriculum: Lesson[];
  handbook: HandbookEntry[];
  methodCards: MethodCardItem[];
  uiConfig: UiConfigBundle;
} {
  const db = getDb();
  const answerRows = db
    .prepare('SELECT * FROM lesson_answers WHERE student_id = ?')
    .all(studentId) as SqlRow[];
  const lessons: Record<string, LessonProgress> = {};

  for (const r of answerRows) {
    if (!lessons[r.lesson_id]) {
      lessons[r.lesson_id] = { answers: {}, completed: false, score: 0 };
    }
    lessons[r.lesson_id].answers[r.question_id] = {
      questionId: r.question_id,
      prompt: r.prompt,
      type: r.type,
      userAnswer: r.user_answer,
      passed: Boolean(r.passed),
      isAlmost: Boolean(r.is_almost),
      mistakeTag: r.mistake_tag || null,
      feedback: r.feedback_json ? JSON.parse(r.feedback_json) : null,
      aiEvaluation: r.ai_evaluation_json ? JSON.parse(r.ai_evaluation_json) : null,
      answeredAt: r.answered_at,
    };
  }

  const curriculum = curriculumFor(db, studentId);
  // Riwayat AI & contoh hanya untuk soal milik siswa ini (ID soal unik per set)
  const ownQuestionIds = new Set(curriculum.flatMap((l) => l.questions.map((q) => q.id)));
  const handbook = getHandbookFromDb(db);
  const methodCards = getMethodCardsFromDb(db);
  const uiConfig = getUiConfigFromDb(db);
  const totalXp = calculateLessonsStats(lessons, curriculum);

  const historyRows = db
    .prepare('SELECT * FROM answer_history WHERE student_id = ? ORDER BY id ASC LIMIT 60')
    .all(studentId) as SqlRow[];
  const history = historyRows.map((h) => ({
    lessonId: h.lesson_id,
    lessonTitle: h.lesson_title,
    questionId: h.question_id,
    prompt: h.prompt,
    userAnswer: h.user_answer,
    passed: Boolean(h.passed),
    mistakeTag: h.mistake_tag || null,
    timestamp: h.timestamp,
  }));

  const threadRows = db.prepare('SELECT * FROM ai_threads ORDER BY id ASC').all() as SqlRow[];
  const aiThreads: Record<string, AiThreadMessage[]> = {};
  for (const t of threadRows) {
    if (!ownQuestionIds.has(t.question_id)) continue;
    if (!aiThreads[t.question_id]) aiThreads[t.question_id] = [];
    aiThreads[t.question_id].push(mapThreadRow(t));
  }
  for (const qid of Object.keys(aiThreads)) {
    aiThreads[qid] = aiThreads[qid].slice(-24);
  }

  const exampleRows = db.prepare('SELECT * FROM question_examples ORDER BY id ASC').all() as SqlRow[];
  const customExamples: Record<string, Array<RealCaseExample & { createdAt: string }>> = {};
  for (const e of exampleRows) {
    if (!ownQuestionIds.has(e.question_id)) continue;
    if (!customExamples[e.question_id]) customExamples[e.question_id] = [];
    customExamples[e.question_id].push({
      context: e.context,
      en: e.en,
      id: e.id_translation,
      reason: e.reason,
      source: e.source,
      createdAt: e.created_at,
    });
  }

  const exQaRows = db.prepare('SELECT * FROM example_questions ORDER BY id ASC').all() as SqlRow[];
  const exampleQa: Record<string, Record<string, ExampleQaEntry[]>> = {};
  for (const q of exQaRows) {
    if (!ownQuestionIds.has(q.question_id)) continue;
    if (!exampleQa[q.question_id]) exampleQa[q.question_id] = {};
    if (!exampleQa[q.question_id][q.example_en]) exampleQa[q.question_id][q.example_en] = [];
    exampleQa[q.question_id][q.example_en].push(mapExampleQaRow(q));
  }

  return {
    curriculum,
    handbook,
    methodCards,
    uiConfig,
    lessons,
    history,
    xp: totalXp,
    updatedAt: getAppState(db, `updatedAt:${studentId}`, null),
    activeContext: getAppState(db, `activeContext:${studentId}`, null),
    aiThreads,
    customExamples,
    exampleQa,
  };
}
