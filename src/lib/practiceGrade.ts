import type { AiThreadExample } from '../types/dev-english.ts';

export interface PracticeResult {
  answer: string;
  correct: boolean;
  correctAnswer: string;
  explanation: string;
  tip: string;
  /** instant = dari penjelasan yang sudah disiapkan; ai = dinilai AI saat itu */
  source?: 'instant' | 'ai';
}

/** Sama dengan server: abaikan kapital, tanda baca, dan apostrof ("im" = "I'm") */
export function norm(t: unknown): string {
  return String(t || '')
    .toLowerCase()
    .replace(/[\u2019']/g, '')
    .replace(/[.,!?;:"()\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Nilai jawaban langsung di browser memakai kunci & penjelasan yang disiapkan saat soal dibuat.
 * null = perlu AI (jawaban terbuka yang berbeda dari kunci, atau soal lama tanpa penjelasan).
 */
export function gradeInstantly(ex: AiThreadExample, answer: string): PracticeResult | null {
  const kind = ex.kind || 'blank';
  const prepared = Boolean(ex.explainCorrect || ex.explainWrong);
  const keys = [ex.answer, ...(ex.acceptedAnswers || [])].map(norm).filter(Boolean);
  if (kind === 'blank' && ex.en) {
    // Boleh isi bagian kosong saja atau kalimat utuh
    for (const k of [...keys]) keys.push(norm(ex.en.replace(/_{2,}/, k)));
  }
  const user = norm(answer);
  const matched = keys.length > 0 && keys.includes(user);

  if (matched && prepared) {
    return {
      answer,
      correct: true,
      correctAnswer: ex.answer || answer,
      explanation: ex.explainCorrect || 'Jawabanmu sesuai kunci.',
      tip: ex.tip || '',
      source: 'instant',
    };
  }
  // Soal tertutup (pilihan/susun/isi titik): beda dari kunci = salah, tidak perlu AI
  const closed = kind === 'mcq' || kind === 'lego' || kind === 'blank';
  if (!matched && closed && prepared && keys.length > 0) {
    const note = ex.optionNotes?.[answer] || ex.optionNotes?.[answer.trim()];
    return {
      answer,
      correct: false,
      correctAnswer: ex.answer || '',
      explanation: [note, ex.explainWrong].filter(Boolean).join(' ') || 'Jawabanmu belum sesuai kunci.',
      tip: ex.tip || '',
      source: 'instant',
    };
  }
  return null;
}
