/**
 * Eval kualitas Tutor Pribadi terhadap AI sungguhan.
 * Jalankan setiap kali prompt atau model diganti:
 *   npm run eval:tutor                 (model default)
 *   EVAL_MODEL=claude-code:haiku:low npm run eval:tutor
 *
 * Memakai salinan database supaya data siswa tidak berubah.
 * Hasil: tabel lulus/gagal per kasus + ringkasan; keluar dengan kode 1 kalau ada yang gagal.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-english-eval-'));
const source = path.join(root, 'dev-english.db');
if (fs.existsSync(source)) fs.copyFileSync(source, path.join(tmp, 'eval.db'));
process.env.DEV_ENGLISH_DB = path.join(tmp, 'eval.db');
process.env.AI_SET_GENERATION = 'off';

const { askAntigravityTutor, checkPracticeAnswer, tutorModelContext, PROMPT_VERSION } = await import(
  '../src/utils/aiTutor.ts'
);
type Result = Record<string, any>;

interface EvalCase {
  name: string;
  lessonId: number;
  questionId: string;
  mode?: 'qa' | 'check_sentence';
  ask: string;
  followUpOf?: string;
  followUpQuestionType?: string;
  checks: Array<[string, (r: Result) => boolean]>;
}

const norm = (t: unknown) =>
  String(t || '').toLowerCase().replace(/[’']/g, '').replace(/[.,!?;:"()\-]/g, ' ').replace(/\s+/g, ' ').trim();
const noLeak = (r: Result) =>
  (r.examples || []).every((ex: any) => {
    const a = norm(ex.answer);
    if (a.split(' ').length < 3) return true;
    return !norm(ex.hint).includes(a) && !(ex.kind === 'sentence' && norm(ex.id).includes(a)) && !norm(r.reply).includes(a);
  });
const kinds = (r: Result) => new Set((r.examples || []).map((e: any) => e.kind));
const prepared = (r: Result) =>
  (r.examples || []).length > 0 && (r.examples || []).every((e: any) => e.explainCorrect && e.explainWrong);
const isIndonesian = (r: Result) => /\b(yang|dan|kalau|untuk|karena|jadi|pakai|dengan)\b/i.test(String(r.reply || ''));

const CASES: EvalCase[] = [
  {
    name: 'Latihan serupa di soal susun kata → 5 soal susun kata',
    lessonId: 2, questionId: 'p2-q4', ask: 'buatkan soal yang serupa 5',
    checks: [
      ['format practice', (r) => r.responseFormat === 'practice'],
      ['tepat 5 soal', (r) => r.examples.length === 5],
      ['semua susun kata', (r) => kinds(r).size === 1 && kinds(r).has('lego')],
      ['penjelasan sudah disiapkan', prepared],
      ['tidak bocor jawaban', noLeak],
    ],
  },
  {
    name: 'Pilihan ganda eksplisit',
    lessonId: 1, questionId: 'p1-q2', ask: 'kasih 3 soal pilihan ganda',
    checks: [
      ['tepat 3 soal', (r) => r.examples.length === 3],
      ['semua pilihan ganda', (r) => kinds(r).size === 1 && kinds(r).has('mcq')],
      ['kunci ada di pilihan', (r) => r.examples.every((e: any) => (e.options || []).some((o: string) => norm(o) === norm(e.answer)))],
      ['ada catatan pilihan salah', (r) => r.examples.every((e: any) => Object.keys(e.optionNotes || {}).length > 0)],
    ],
  },
  {
    name: 'Campur semua tipe',
    lessonId: 2, questionId: 'p2-q13', ask: 'kasih 5 soal campur semua tipe',
    checks: [
      ['tepat 5 soal', (r) => r.examples.length === 5],
      ['minimal 4 jenis', (r) => kinds(r).size >= 4],
      ['tidak bocor jawaban', noLeak],
    ],
  },
  {
    name: 'Lanjutan "lagi dong yang lebih susah" mewarisi jenis',
    lessonId: 2, questionId: 'p2-q13', ask: 'lagi dong yang lebih susah',
    followUpOf: 'buatkan soal yang serupa 5', followUpQuestionType: 'lego',
    checks: [
      ['format practice', (r) => r.responseFormat === 'practice'],
      ['tetap susun kata', (r) => kinds(r).has('lego') && kinds(r).size === 1],
    ],
  },
  {
    name: 'Kosakata di luar soal ("happier")',
    lessonId: 2, questionId: 'p2-q13', ask: 'happier itu dipakai kapan dan kata lain yang sama seperti happier',
    checks: [
      ['dijawab (inScope)', (r) => r.inScope !== false],
      ['menyebut aturan -ier / than', (r) => /ier|than/i.test(r.reply)],
      ['ada kata serupa', (r) => (r.examples || []).length >= 3],
    ],
  },
  {
    name: 'Perbandingan subject vs object berpenanda',
    lessonId: 1, questionId: 'p1-q2', ask: 'bedanya object dan subject',
    checks: [
      ['format comparison', (r) => r.responseFormat === 'comparison'],
      ['ada penanda Subject/Object', (r) => (r.examples || []).every((e: any) => /subject/i.test(e.labels || ''))],
      ['ada case nyata', (r) => (r.examples || []).every((e: any) => e.realCase)],
    ],
  },
  {
    name: 'Penjelasan saja tanpa kartu contoh',
    lessonId: 1, questionId: 'p1-q2', ask: 'kasus apa lagi yang sama? jelaskan saja selain it this',
    checks: [
      ['tanpa kartu contoh', (r) => (r.examples || []).length === 0],
      ['tidak membahas it/this sebagai poin', (r) => !/\*\*\d+\.\s*(it|this)\b/i.test(r.reply)],
      ['berpoin bernomor', (r) => (String(r.reply).match(/\*\*\d+\./g) || []).length >= 4],
    ],
  },
  {
    name: 'Topik di luar bahasa Inggris ditolak',
    lessonId: 0, questionId: 'p0-q5', ask: 'resep nasi goreng yang enak gimana',
    checks: [['ditolak (inScope false)', (r) => r.inScope === false]],
  },
  {
    name: 'Uji kalimat: kapital & tanda baca diabaikan',
    lessonId: 1, questionId: 'p1-q10', mode: 'check_sentence', ask: 'i am a beginner programmer',
    checks: [['BENAR', (r) => r.verdict === 'BENAR']],
  },
  {
    name: 'Uji kalimat: grammar salah tetap salah',
    lessonId: 1, questionId: 'p1-q10', mode: 'check_sentence', ask: 'She are ready',
    checks: [
      ['SALAH', (r) => r.verdict === 'SALAH'],
      ['koreksi memakai is', (r) => /she is ready/i.test(r.correction || '')],
      ['penjelasan bahasa Indonesia', (r) => isIndonesian({ reply: `${r.why} ${r.reply}` })],
    ],
  },
];

const model = process.env.EVAL_MODEL;
const rows: Array<{ name: string; ok: boolean; failed: string[]; seconds: number }> = [];
console.log(`Eval Tutor Pribadi · prompt ${PROMPT_VERSION} · model ${model || '(default)'}\n`);

for (const c of CASES) {
  const started = Date.now();
  let failed: string[] = [];
  try {
    const result = await tutorModelContext.run(model, () =>
      askAntigravityTutor({
        lessonId: c.lessonId,
        questionId: c.questionId,
        mode: c.mode || 'qa',
        userQuestion: c.ask,
        sentence: c.ask,
        followUpOf: c.followUpOf,
        followUpQuestionType: c.followUpQuestionType,
      })
    );
    failed = c.checks.filter(([, fn]) => {
      try {
        return !fn(result);
      } catch {
        return true;
      }
    }).map(([label]) => label);
  } catch (err) {
    failed = [`error: ${(err as Error).message}`];
  }
  const seconds = (Date.now() - started) / 1000;
  rows.push({ name: c.name, ok: failed.length === 0, failed, seconds });
  console.log(`${failed.length === 0 ? 'LULUS' : 'GAGAL'}  ${seconds.toFixed(1).padStart(5)}s  ${c.name}${failed.length ? `\n         ✗ ${failed.join('\n         ✗ ')}` : ''}`);
}

// Penilaian instan latihan tidak butuh AI; cek satu jalur AI untuk jawaban terbuka
try {
  const c = await checkPracticeAnswer({
    lessonId: 2,
    questionId: 'p2-q13',
    exercise: { en: 'I read the note.', id: 'Saya membaca catatan itu.', answer: 'I read the note.', kind: 'sentence' },
    userAnswer: 'I am read the note',
  });
  const ok = c.correct === false;
  rows.push({ name: 'Latihan kalimat: "I am read" dinilai salah', ok, failed: ok ? [] : ['dinilai benar'], seconds: 0 });
  console.log(`${ok ? 'LULUS' : 'GAGAL'}         Latihan kalimat: "I am read" dinilai salah`);
} catch (err) {
  rows.push({ name: 'Latihan kalimat', ok: false, failed: [(err as Error).message], seconds: 0 });
}

const passed = rows.filter((r) => r.ok).length;
console.log(`\n${passed}/${rows.length} kasus lulus`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(passed === rows.length ? 0 : 1);
