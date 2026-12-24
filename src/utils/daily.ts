/**
 * Latihan hari ini (target harian) + analisis kelemahan dari jawaban salah.
 */
import { runAiJsonPrompt, runInteractiveJson } from './aiTutor.ts';
import { getAppState, getDb, setAppState } from './db.ts';
import { DEFAULT_THEME, THEMES, type ThemeId } from './themes.ts';

type SqlRow = Record<string, any>;

export const DAILY_GOALS = { review: 5, free: 2, fresh: 1 } as const;

const day = (now = new Date()) => now.toISOString().slice(0, 10); // sama dengan review_days (UTC)

let ready = false;
function db() {
  const d = getDb();
  if (!ready) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS free_writes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id TEXT NOT NULL,
        at TEXT NOT NULL,
        task TEXT NOT NULL,
        sentence TEXT NOT NULL,
        verdict TEXT NOT NULL,
        corrected TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_free_writes_student ON free_writes(student_id, at);
    `);
    ready = true;
  }
  return d;
}

export function recordFreeWrite(
  studentId: string,
  r: { task: string; sentence: string; verdict: string; corrected: string }
) {
  db()
    .prepare('INSERT INTO free_writes (student_id, at, task, sentence, verdict, corrected) VALUES (?, ?, ?, ?, ?, ?)')
    .run(studentId, new Date().toISOString(), r.task, r.sentence, r.verdict, r.corrected);
}

export function getDailyPlan(studentId: string) {
  const d = db();
  const today = day();
  const count = (sql: string) => Number((d.prepare(sql).get(studentId, `${today}%`) as SqlRow)?.n || 0);
  const review = Number(
    (d.prepare('SELECT done FROM review_days WHERE student_id = ? AND day = ?').get(studentId, today) as SqlRow)?.done || 0
  );
  const free = count('SELECT COUNT(*) n FROM free_writes WHERE student_id = ? AND at LIKE ?');
  const fresh = count('SELECT COUNT(DISTINCT question_id) n FROM answer_history WHERE student_id = ? AND timestamp LIKE ?');
  const steps = [
    { id: 'review', tab: 'review', label: 'Ulang soal yang pernah salah', done: review, goal: DAILY_GOALS.review },
    { id: 'free', tab: 'free', label: 'Tulis kalimat di Bebas', done: free, goal: DAILY_GOALS.free },
    { id: 'fresh', tab: 'quiz', label: 'Jawab soal baru di Latihan', done: fresh, goal: DAILY_GOALS.fresh },
  ];
  return { day: today, steps, complete: steps.every((s) => s.done >= s.goal) };
}

export interface Weakness {
  title: string;
  detail: string;
  wrong: string;
  right: string;
  practice: string;
}

/** Kelemahan dari jawaban salah terbaru. Cache per hari; refresh = paksa analisis ulang. */
export async function getWeaknesses(studentId: string, refresh = false) {
  const d = db();
  const key = `weak:${studentId}`;
  const cached = getAppState<{ day: string; items: Weakness[]; basedOn: number } | null>(d, key, null);
  if (cached && !refresh && cached.day === day()) return cached;

  const quiz = d
    .prepare(
      `SELECT prompt, user_answer FROM answer_history WHERE student_id = ? AND passed = 0
       ORDER BY timestamp DESC LIMIT 30`
    )
    .all(studentId) as SqlRow[];
  const free = d
    .prepare(
      `SELECT sentence, corrected FROM free_writes WHERE student_id = ? AND verdict != 'benar'
       ORDER BY at DESC LIMIT 15`
    )
    .all(studentId) as SqlRow[];
  const basedOn = quiz.length + free.length;
  if (basedOn < 3) return { day: day(), items: [] as Weakness[], basedOn };

  const lines = [
    ...quiz.map((r) => `- Soal: ${String(r.prompt).slice(0, 160)} | Jawaban siswa: ${String(r.user_answer).slice(0, 160)}`),
    ...free.map((r) => `- Kalimat bebas: ${r.sentence} | Seharusnya: ${r.corrected}`),
  ].join('\n');
  const prompt = [
    'Kamu tutor bahasa Inggris untuk pemula Indonesia. Berikut jawaban SALAH terbaru seorang siswa:',
    lines,
    'Temukan maksimal 3 POLA kesalahan yang paling sering (mis. lupa artikel a/an, tense lampau, urutan kata, to be).',
    'Abaikan typo tunggal. Tulis dalam bahasa Indonesia santai dan singkat.',
    'Balas HANYA JSON: {"items":[{"title":"nama pola, maks 6 kata","detail":"1-2 kalimat aturan yang perlu diingat","wrong":"contoh kalimat salah dari jawaban siswa","right":"versi benarnya","practice":"tugas menulis 1 kalimat untuk melatih pola ini, dalam bahasa Indonesia"}]}',
  ].join('\n');
  const data = await runInteractiveJson(prompt, 'weakness');
  const items: Weakness[] = Array.isArray(data?.items)
    ? data!.items
        .filter((w: any) => w && w.title)
        .slice(0, 3)
        .map((w: any) => ({
          title: String(w.title),
          detail: String(w.detail || ''),
          wrong: String(w.wrong || ''),
          right: String(w.right || ''),
          practice: String(w.practice || ''),
        }))
    : [];
  if (!items.length) throw new Error('AI belum bisa menganalisis, coba lagi');
  const value = { day: day(), items, basedOn };
  setAppState(d, key, value);
  return value;
}

export interface PhraseGroup {
  label: string;
  items: Array<{ en: string; id: string }>;
}

/** Bank potongan kalimat siap pakai untuk satu tugas menulis. Cache permanen per teks tugas. */
const phraseKey = (task: string, rule: string, theme: ThemeId) =>
  `phrases:${theme === DEFAULT_THEME ? '' : `${theme}:`}${task}|${String(rule || '').slice(0, 200)}`;

/** Tab Latihan mengirim prompt utuh, tab Bebas tanpa awalan "Latihan bebas:" → satu kunci cache untuk keduanya */
const normalizeTask = (task: string) => String(task || '').trim().replace(/^latihan bebas:\s*/i, '').slice(0, 300);

export function hasPhraseBank(task: string, rule: string, theme: ThemeId = DEFAULT_THEME): boolean {
  return getAppState(db(), phraseKey(normalizeTask(task), rule, theme), null) != null;
}

/**
 * `background` = dibuat sebelum dibutuhkan (stok soal / backfill): pakai worker pembuat soal,
 * supaya worker tutor tetap bebas untuk siswa yang sedang menunggu.
 */
export async function getPhraseBank(
  task: string,
  rule: string,
  theme: ThemeId = DEFAULT_THEME,
  background = false
): Promise<PhraseGroup[]> {
  const t = normalizeTask(task);
  if (!t) throw new Error('Tugas kosong');
  const d = db();
  const key = phraseKey(t, rule, theme);
  const cached = getAppState<PhraseGroup[] | null>(d, key, null);
  if (cached?.length) return cached;

  const prompt = [
    'Kamu tutor bahasa Inggris untuk pemula Indonesia yang BELUM hafal kosakata.',
    `Pakai kosakata dari tema: ${THEMES[theme].world}.`,
    `Tugas menulis siswa: ${t}`,
    rule ? `Aturan: ${rule}` : '',
    'Buat bank POTONGAN KALIMAT siap pakai (chunk 2-6 kata, grammar benar, kata sederhana, tense sesuai tugas).',
    'Kelompokkan sesuai bagian kalimat yang dibutuhkan tugas (mis. "Masalah" dan "Yang kamu lakukan", atau "Salam" dan "Nama").',
    'Kalau tugas memakai kata sambung (but/and/because), buat kelompok "Penyambung" berisi kata sambung itu + artinya.',
    '2-3 kelompok, masing-masing 5-7 potongan. Potongan dari kelompok berbeda harus bisa langsung digabung jadi kalimat benar.',
    'Balas HANYA JSON: {"groups":[{"label":"nama kelompok (Indonesia)","items":[{"en":"potongan Inggris","id":"arti"}]}]}',
  ]
    .filter(Boolean)
    .join('\n');
  const data = background ? await runAiJsonPrompt(prompt, 90000) : await runInteractiveJson(prompt, 'phrase-bank');
  const groups: PhraseGroup[] = Array.isArray(data?.groups)
    ? data!.groups
        .filter((g: any) => g && Array.isArray(g.items))
        .slice(0, 4)
        .map((g: any) => ({
          label: String(g.label || ''),
          items: g.items.filter((i: any) => i && i.en).slice(0, 8).map((i: any) => ({ en: String(i.en), id: String(i.id || '') })),
        }))
        .filter((g: PhraseGroup) => g.items.length)
    : [];
  if (!groups.length) throw new Error('AI belum memberi bank kata, coba lagi');
  setAppState(d, key, groups);
  return groups;
}
