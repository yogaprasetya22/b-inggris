/**
 * Ulang Kesalahan (spaced repetition) + Latihan harian.
 * Soal yang pernah salah dijadwalkan ulang: 1 → 3 → 7 → 14 hari. Salah lagi = kembali ke awal.
 */
import type { Question } from '../types/dev-english.ts';
import { askAntigravityTutor } from './aiTutor.ts';
import { getStudentCurriculum } from './learning.ts';
import { findLessonAndQuestionFromDb, getAppState, getDb, setAppState } from './db.ts';

type SqlRow = Record<string, any>;

/** Jarak hari setelah benar di kotak ke-n; lewat kotak terakhir = dikuasai */
export const INTERVAL_DAYS = [1, 3, 7, 14];
const DAILY_SIZE = 10;
const DAY = 86_400_000;

let ready = false;
function db() {
  const d = getDb();
  if (!ready) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS review_items (
        student_id TEXT NOT NULL,
        question_id TEXT NOT NULL,
        lesson_id INTEGER NOT NULL,
        box INTEGER NOT NULL DEFAULT 0,
        due_at TEXT,
        wrong_count INTEGER NOT NULL DEFAULT 1,
        last_answer TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (student_id, question_id)
      );
      CREATE TABLE IF NOT EXISTS review_days (
        student_id TEXT NOT NULL,
        day TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (student_id, day)
      );
    `);
    ready = true;
  }
  return d;
}

const today = (now = new Date()) => now.toISOString().slice(0, 10);

/** Semua jawaban salah di Latihan otomatis masuk antrean (yang sudah ada tidak direset) */
function syncFromAnswers(studentId: string) {
  const now = new Date().toISOString();
  db()
    .prepare(
      `INSERT OR IGNORE INTO review_items (student_id, question_id, lesson_id, box, due_at, wrong_count, last_answer, updated_at)
       SELECT student_id, question_id, lesson_id, 0, ?, 1, user_answer, ?
       FROM lesson_answers WHERE student_id = ? AND passed = 0 AND type != 'challenge' AND user_answer != ''`
    )
    .run(now, now, studentId);
  // Kesalahan lama yang sudah dibetulkan di Latihan tetap perlu diulang supaya menempel
  db()
    .prepare(
      `INSERT OR IGNORE INTO review_items (student_id, question_id, lesson_id, box, due_at, wrong_count, last_answer, updated_at)
       SELECT student_id, question_id, lesson_id, 0, ?, COUNT(*), user_answer, ?
       FROM answer_history WHERE student_id = ? AND passed = 0 AND user_answer != ''
       GROUP BY question_id`
    )
    .run(now, now, studentId);
}

export interface ReviewCard {
  questionId: string;
  lessonId: number;
  lessonTitle: string;
  question: Question;
  /** review = pernah salah; refresh = pengingat soal lama yang sudah benar */
  kind: 'review' | 'refresh' | 'weekly';
  box: number;
  wrongCount: number;
  lastAnswer: string;
}

function toCard(r: SqlRow, kind: ReviewCard['kind']): ReviewCard | null {
  const found = findLessonAndQuestionFromDb({ questionId: r.question_id });
  if (!found) return null;
  return {
    questionId: r.question_id,
    lessonId: found.lesson.id,
    lessonTitle: found.lesson.title,
    question: found.question,
    kind,
    box: Number(r.box || 0),
    wrongCount: Number(r.wrong_count || 0),
    lastAnswer: String(r.last_answer || ''),
  };
}

export function getReviewState(studentId: string) {
  syncFromAnswers(studentId);
  const d = db();
  const now = new Date().toISOString();
  const dueRows = d
    .prepare(
      `SELECT * FROM review_items WHERE student_id = ? AND due_at IS NOT NULL AND due_at <= ?
       ORDER BY box ASC, due_at ASC LIMIT ?`
    )
    .all(studentId, now, DAILY_SIZE) as SqlRow[];
  const due: ReviewCard[] = [];
  for (const r of dueRows) {
    const c = toCard(r, 'review');
    if (c && c.question.type !== 'challenge') due.push(c);
    // Soal sudah tidak ada / soal bebas (dinilai AI): keluarkan dari antrean
    else d.prepare('UPDATE review_items SET due_at = NULL, box = -1 WHERE student_id = ? AND question_id = ?').run(studentId, r.question_id);
  }

  // Isi sisa latihan harian dengan soal lama yang sudah benar, supaya tidak lupa
  const refresh: ReviewCard[] = [];
  const doneToday = Number(
    (d.prepare('SELECT done FROM review_days WHERE student_id = ? AND day = ?').get(studentId, today()) as SqlRow)
      ?.done || 0
  );
  const slots = Math.max(0, DAILY_SIZE - due.length - doneToday);
  if (slots > 0) {
    const rows = d
      .prepare(
        `SELECT question_id, user_answer AS last_answer, 0 AS box, 0 AS wrong_count FROM lesson_answers
         WHERE student_id = ? AND passed = 1 AND type != 'challenge'
           AND question_id NOT IN (SELECT question_id FROM review_items WHERE student_id = ?)
           AND answered_at <= ?
         ORDER BY random() LIMIT ?`
      )
      .all(studentId, studentId, new Date(Date.now() - DAY / 2).toISOString(), slots) as SqlRow[];
    for (const r of rows) {
      const c = toCard(r, 'refresh');
      if (c) refresh.push(c);
    }
  }

  const counts = d
    .prepare(
      `SELECT
         SUM(CASE WHEN due_at IS NOT NULL AND due_at <= ? THEN 1 ELSE 0 END) AS due,
         SUM(CASE WHEN due_at IS NOT NULL THEN 1 ELSE 0 END) AS active,
         SUM(CASE WHEN due_at IS NULL AND box >= 4 THEN 1 ELSE 0 END) AS mastered,
         MIN(CASE WHEN due_at > ? THEN due_at END) AS next_due
       FROM review_items WHERE student_id = ?`
    )
    .get(now, now, studentId) as SqlRow;

  return {
    cards: [...due, ...refresh],
    dueCount: Number(counts?.due || 0),
    activeCount: Number(counts?.active || 0),
    masteredCount: Number(counts?.mastered || 0),
    nextDueAt: (counts?.next_due as string) || null,
    doneToday,
    streak: getStreak(studentId),
  };
}

function getStreak(studentId: string): number {
  const days = new Set(
    (db().prepare('SELECT day FROM review_days WHERE student_id = ? AND done > 0').all(studentId) as SqlRow[]).map(
      (r) => r.day as string
    )
  );
  let streak = 0;
  const cursor = new Date();
  if (!days.has(today(cursor))) cursor.setTime(cursor.getTime() - DAY); // hari ini belum latihan: streak kemarin masih dihitung
  while (days.has(today(cursor))) {
    streak += 1;
    cursor.setTime(cursor.getTime() - DAY);
  }
  return streak;
}

/** Catat hasil satu kartu. Benar = naik kotak; salah = kembali ke kotak 0 dan muncul lagi sesi ini */
export function recordReview(
  studentId: string,
  { questionId, passed, answer }: { questionId: string; passed: boolean; answer?: string }
) {
  const d = db();
  const now = new Date();
  const row = d
    .prepare('SELECT * FROM review_items WHERE student_id = ? AND question_id = ?')
    .get(studentId, questionId) as SqlRow | undefined;

  d.prepare(
    `INSERT INTO review_days (student_id, day, done) VALUES (?, ?, 1)
     ON CONFLICT(student_id, day) DO UPDATE SET done = done + 1`
  ).run(studentId, today(now));

  if (!row) {
    if (passed) return { box: null, dueAt: null, mastered: false };
    const found = findLessonAndQuestionFromDb({ questionId });
    if (!found) return { box: null, dueAt: null, mastered: false };
    d.prepare(
      `INSERT INTO review_items (student_id, question_id, lesson_id, box, due_at, wrong_count, last_answer, updated_at)
       VALUES (?, ?, ?, 0, ?, 1, ?, ?)`
    ).run(studentId, questionId, found.lesson.id, now.toISOString(), answer || '', now.toISOString());
    return { box: 0, dueAt: now.toISOString(), mastered: false };
  }

  if (!passed) {
    d.prepare(
      `UPDATE review_items SET box = 0, due_at = ?, wrong_count = wrong_count + 1, last_answer = ?, updated_at = ?
       WHERE student_id = ? AND question_id = ?`
    ).run(now.toISOString(), answer || '', now.toISOString(), studentId, questionId);
    return { box: 0, dueAt: now.toISOString(), mastered: false };
  }

  const box = Number(row.box || 0);
  const mastered = box >= INTERVAL_DAYS.length - 1;
  const dueAt = mastered ? null : new Date(now.getTime() + INTERVAL_DAYS[box] * DAY).toISOString();
  d.prepare(
    `UPDATE review_items SET box = ?, due_at = ?, last_answer = ?, updated_at = ? WHERE student_id = ? AND question_id = ?`
  ).run(box + 1, dueAt, answer || '', now.toISOString(), studentId, questionId);
  return { box: box + 1, dueAt, mastered, days: mastered ? null : INTERVAL_DAYS[box] };
}

const KIND_LABEL: Record<string, string> = {
  mcq: 'pilihan ganda',
  lego: 'susun kata',
  typing: 'isi titik / ketik',
};

/** 3 soal serupa (jenis sama) untuk melatih kesalahan ini; disimpan supaya kali berikutnya instan */
export async function similarPractice(lessonId: number, questionId: string, userAnswer = '') {
  const found = findLessonAndQuestionFromDb({ lessonId, questionId });
  if (!found) throw new Error('Soal tidak ditemukan');
  const key = `similar:${questionId}`;
  const cached = getAppState<any[] | null>(getDb(), key, null);
  if (cached?.length) return cached;
  const kind = KIND_LABEL[found.question.type] || 'campur';
  const result = await askAntigravityTutor({
    lessonId: found.lesson.id,
    questionId,
    mode: 'qa',
    userQuestion: `buatkan 3 soal ${kind} yang serupa dengan soal ini, pola yang sama tapi kalimat berbeda${
      userAnswer ? `. Tadi saya salah menjawab "${userAnswer}", latih bagian itu` : ''
    }`,
  });
  const examples = (result as any)?.examples || [];
  if (examples.length) setAppState(getDb(), key, examples);
  return examples;
}

const WEEKLY_SIZE = 12;

/** Minggu yang semua pertemuannya sudah terbuka & lulus → bisa diulang. */
export function listWeeks(studentId: string) {
  const weeks = new Map<string, { week: string; lessons: Array<{ id: number; title: string }>; ready: boolean }>();
  for (const l of getStudentCurriculum(studentId)) {
    const w = weeks.get(l.week) || { week: l.week, lessons: [], ready: true };
    w.lessons.push({ id: l.id, title: l.title.split(':')[0] });
    if (l.locked || !l.passed) w.ready = false;
    weeks.set(l.week, w);
  }
  return [...weeks.values()].filter((w) => w.ready);
}

/** Campuran acak soal semua pertemuan di minggu itu (benar maupun salah), tanpa soal bebas. */
export function weeklyCards(studentId: string, week: string): ReviewCard[] {
  const lessons = getStudentCurriculum(studentId).filter((l) => l.week === week && !l.locked);
  if (!lessons.length) throw new Error('Minggu ini belum terbuka');
  const pools = lessons.map((l) =>
    (l.questions || [])
      .filter((q: Question) => q.type !== 'challenge')
      .map((q: Question) => ({ lesson: l, q, r: Math.random() }))
      .sort((a, b) => a.r - b.r)
  );
  // Bagi rata antar pertemuan, lalu acak urutannya
  const picked: typeof pools[number] = [];
  for (let i = 0; picked.length < WEEKLY_SIZE && pools.some((p) => p.length > i); i++) {
    for (const p of pools) if (p[i] && picked.length < WEEKLY_SIZE) picked.push(p[i]);
  }
  return picked
    .sort(() => Math.random() - 0.5)
    .map(({ lesson, q }) => ({
      questionId: q.id,
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      question: q,
      kind: 'weekly' as const,
      box: 0,
      wrongCount: 0,
      lastAnswer: '',
    }));
}
