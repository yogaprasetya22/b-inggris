import type { Question, QuestionType } from '../types/dev-english.ts';

/** Komposisi set soal hasil AI per pertemuan (urut dari mudah ke sulit) */
export const SET_COMPOSITION: Record<QuestionType, number> = {
  mcq: 8,
  lego: 7,
  typing: 7,
  challenge: 3,
} as Record<QuestionType, number>;

export const SET_SIZE = Object.values(SET_COMPOSITION).reduce((a, b) => a + b, 0);

/** Sama dengan normalisasi grader: huruf kecil, tanda baca jadi spasi */
export function normalizeAnswer(text: unknown): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[.,!?;:"'()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const wordsOf = (text: unknown) => normalizeAnswer(text).split(' ').filter(Boolean);

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/**
 * Ubah objek mentah dari AI ke bentuk Question yang aman dipakai UI.
 * Mengembalikan null kalau tipe soal tidak dikenal.
 */
export function coerceQuestion(raw: Record<string, any>, id: string): Question | null {
  const type = String(raw?.type || '').trim() as QuestionType;
  if (!(type in SET_COMPOSITION)) return null;
  const strList = (v: unknown) =>
    Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : undefined;

  return {
    id,
    type,
    caseTitle: isNonEmptyString(raw.caseTitle) ? raw.caseTitle.trim() : undefined,
    prompt: String(raw.prompt || '').trim(),
    instruction: String(raw.instruction || '').trim(),
    template: isNonEmptyString(raw.template) ? raw.template.trim() : undefined,
    options: type === 'mcq' ? strList(raw.options) : undefined,
    words: type === 'lego' ? strList(raw.words) : undefined,
    acceptedAnswers: type === 'challenge' ? undefined : strList(raw.acceptedAnswers),
    requiredKeywords: type === 'challenge' ? strList(raw.requiredKeywords)?.map((k) => k.toLowerCase()) : undefined,
    placeholder: type === 'challenge' && isNonEmptyString(raw.placeholder) ? raw.placeholder.trim() : undefined,
    hint: String(raw.hint || '').trim(),
    explanation: isNonEmptyString(raw.explanation) ? raw.explanation.trim() : undefined,
  };
}

/** Kesalahan per soal; array kosong berarti soal layak tampil */
export function validateQuestion(q: Question): string[] {
  const errs: string[] = [];
  const tag = `${q.id} (${q.type})`;
  if (!q.prompt) errs.push(`${tag}: prompt kosong`);
  if (!q.instruction) errs.push(`${tag}: instruction kosong`);
  if (!q.hint) errs.push(`${tag}: hint kosong`);

  const answer = q.acceptedAnswers?.[0];

  if (q.type === 'mcq') {
    const opts = q.options || [];
    if (opts.length < 3) errs.push(`${tag}: minimal 3 pilihan`);
    if (new Set(opts.map(normalizeAnswer)).size !== opts.length) errs.push(`${tag}: pilihan ganda kembar`);
    if (!answer || !opts.includes(answer)) errs.push(`${tag}: kunci jawaban tidak ada di pilihan`);
    if (!q.template || !q.template.includes('___')) errs.push(`${tag}: template wajib berisi ___`);
  }

  if (q.type === 'lego') {
    if (!answer) {
      errs.push(`${tag}: kunci jawaban kosong`);
    } else {
      const bank = (q.words || []).map(normalizeAnswer).flatMap((w) => w.split(' ')).sort();
      const target = wordsOf(answer).sort();
      if (bank.join(' ') !== target.join(' ')) {
        errs.push(`${tag}: balok kata tidak persis membentuk jawaban`);
      }
      if ((q.words || []).length < 3) errs.push(`${tag}: minimal 3 balok kata`);
    }
  }

  if (q.type === 'typing') {
    if (!answer) errs.push(`${tag}: kunci jawaban kosong`);
  }

  if (q.type === 'challenge') {
    if (!q.requiredKeywords || q.requiredKeywords.length === 0) {
      errs.push(`${tag}: requiredKeywords kosong`);
    }
  }

  // Jawaban tidak boleh bocor di teks yang terlihat sebelum menjawab
  if (answer && (q.type === 'typing' || q.type === 'lego')) {
    const target = normalizeAnswer(answer);
    for (const [field, text] of [
      ['instruction', q.instruction],
      ['prompt', q.prompt],
    ] as const) {
      if (target.split(' ').length >= 3 && normalizeAnswer(text).includes(target)) {
        errs.push(`${tag}: jawaban bocor di ${field}`);
      }
    }
  }

  return errs;
}

/** Validasi satu set utuh: komposisi + tiap soal + tidak ada prompt kembar */
export function validateQuestionSet(questions: Question[]): string[] {
  const errs: string[] = [];
  if (questions.length !== SET_SIZE) errs.push(`jumlah soal ${questions.length}, harus ${SET_SIZE}`);
  for (const [type, need] of Object.entries(SET_COMPOSITION)) {
    const got = questions.filter((q) => q.type === type).length;
    if (got !== need) errs.push(`tipe ${type}: ${got}, harus ${need}`);
  }
  const prompts = questions.map((q) => normalizeAnswer(q.prompt));
  if (new Set(prompts).size !== prompts.length) errs.push('ada prompt soal yang kembar');
  for (const q of questions) errs.push(...validateQuestion(q));
  return errs;
}
