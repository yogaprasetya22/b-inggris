import type { GradeResult, Lesson, Question } from '../types/dev-english.ts';
import { buildFullSentence, getQuestionDeepExplanation } from './explanations.ts';

interface BaseEvalResult {
  passed: boolean;
  isAlmost: boolean;
  status: 'ok' | 'warn' | 'err';
  title: string;
  message: string;
  mistakeTag: string | null;
}

function normalizeText(text: unknown): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[.,!?;:"'()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripArticles(text: unknown): string {
  return normalizeText(text)
    .split(' ')
    .filter((w) => w !== 'a' && w !== 'an' && w !== 'the')
    .join(' ');
}

function formatPrimaryTarget(question: Question): string {
  if (!question.acceptedAnswers || question.acceptedAnswers.length === 0) return '';
  const raw = question.acceptedAnswers[0];
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function detectWordDiffHint(userNorm: string, targetNorm: string): string {
  const userWords = userNorm.split(' ').filter(Boolean);
  const targetWords = targetNorm.split(' ').filter(Boolean);

  const matched = targetWords.filter((w) => userWords.includes(w));
  const missing = targetWords.filter((w) => !userWords.includes(w));

  if (matched.length === 0) {
    return `Jawaban yang diharapkan: <strong>"${targetNorm}"</strong>.`;
  }

  const missingPart =
    missing.length > 0
      ? `Kata yang perlu ditambahkan/diperbaiki: <strong>${missing.join(', ')}</strong>.`
      : 'Semua kata sudah ada, cek ulang urutannya.';

  return `Kata yang sudah benar: <strong>${matched.join(', ')}</strong>. ${missingPart}`;
}

export function gradeAnswer(
  question: Question,
  userRawAnswer: string,
  lesson: Lesson | null = null
): GradeResult {
  const result = evaluateAnswer(question, userRawAnswer);
  if (result.mistakeTag === 'empty') {
    return {
      ...result,
      fullSentence: '',
      deep: null,
    };
  }

  return {
    ...result,
    fullSentence: buildFullSentence(question, userRawAnswer),
    deep: getQuestionDeepExplanation(question, lesson),
  };
}

function evaluateAnswer(question: Question, userRawAnswer: string): BaseEvalResult {
  const userNorm = normalizeText(userRawAnswer);
  const targetDisplay = formatPrimaryTarget(question);

  if (!userNorm) {
    return {
      passed: false,
      isAlmost: false,
      status: 'err',
      title: 'Jawaban Kosong',
      message: 'Pilih atau ketik jawaban terlebih dahulu.',
      mistakeTag: 'empty',
    };
  }

  if (question.type === 'challenge') {
    const words = userNorm.split(' ').filter(Boolean);
    if (words.length < 3) {
      return {
        passed: false,
        isAlmost: false,
        status: 'err',
        title: 'Terlalu Pendek',
        message: `Tulis minimal 3 kata. Petunjuk: ${question.hint}`,
        mistakeTag: 'too-short',
      };
    }

    const keywords = question.requiredKeywords || [];
    const usedKeyword = keywords.some((kw) => userNorm.includes(normalizeText(kw)));

    if (!usedKeyword && keywords.length > 0) {
      return {
        passed: false,
        isAlmost: true,
        status: 'warn',
        title: 'Belum Memakai Pola Pertemuan Ini',
        message: `Masukkan salah satu kata kunci (${keywords.slice(0, 5).join(', ')}) sesuai pola latihan.`,
        mistakeTag: 'missing-pattern',
      };
    }

    return {
      passed: true,
      isAlmost: false,
      status: 'ok',
      title: 'Tersimpan',
      message: `${question.explanation || ''} Kalimat: "${userRawAnswer.trim()}"`.trim(),
      mistakeTag: null,
    };
  }

  if (question.type === 'mcq') {
    const isExact = (question.acceptedAnswers || []).some(
      (ans) => normalizeText(ans) === userNorm
    );
    if (isExact) {
      return {
        passed: true,
        isAlmost: false,
        status: 'ok',
        title: 'Benar',
        message: question.explanation || '',
        mistakeTag: null,
      };
    }
    return {
      passed: false,
      isAlmost: false,
      status: 'err',
      title: 'Kurang Tepat',
      message: question.hint,
      mistakeTag: 'mcq-wrong',
    };
  }

  const accepted = question.acceptedAnswers || [];
  const exactMatch = accepted.some((ans) => normalizeText(ans) === userNorm);

  if (exactMatch) {
    return {
      passed: true,
      isAlmost: false,
      status: 'ok',
      title: 'Benar',
      message: question.explanation || '',
      mistakeTag: null,
    };
  }

  const userNoArt = stripArticles(userNorm);
  const articleMatch = accepted.some((ans) => stripArticles(ans) === userNoArt);
  if (articleMatch && userNoArt.length > 0) {
    return {
      passed: true,
      isAlmost: true,
      status: 'warn',
      title: 'Benar (Catatan Kecil)',
      message: `Struktur kalimat sudah benar. Tambahkan kata sandang <strong>a / an / the</strong> agar lebih natural: <strong>"${targetDisplay}"</strong>.`,
      mistakeTag: 'missing-article',
    };
  }

  const primaryNorm = normalizeText(accepted[0] || '');
  const userWords = userNorm.split(' ').filter(Boolean);
  const targetWords = primaryNorm.split(' ').filter(Boolean);

  const bridges = ['am', 'is', 'are'];
  const targetBridge = targetWords.find((w) => bridges.includes(w));
  const userHasBridge = userWords.some((w) => bridges.includes(w));

  if (targetBridge && !userHasBridge) {
    return {
      passed: false,
      isAlmost: false,
      status: 'err',
      title: 'Kurang Kata Bantu (am/is/are)',
      message: `Kalimat tanpa kata kerja aksi wajib memakai jembatan <strong>"${targetBridge}"</strong>: <strong>"${targetDisplay}"</strong>.`,
      mistakeTag: 'missing-bridge',
    };
  }

  const actionVerbs = ['learn', 'use', 'make', 'have', 'need', 'want', 'see', 'open', 'save', 'fix', 'get', 'click'];
  const userHasAction = userWords.some((w) => actionVerbs.includes(w));
  const targetHasBridge = targetWords.some((w) => bridges.includes(w));

  if (userHasBridge && userHasAction && !targetHasBridge) {
    return {
      passed: false,
      isAlmost: false,
      status: 'err',
      title: 'Dobel Kata Bantu & Kata Kerja',
      message: `Karena sudah ada kata kerja aksi, jangan pakai <strong>am / is / are</strong>. Yang benar: <strong>"${targetDisplay}"</strong>.`,
      mistakeTag: 'double-bridge-verb',
    };
  }

  const reversedPairs: [string, string][] = [
    ['laptop my', 'My laptop'],
    ['code this', 'This code'],
    ['app this', 'This app'],
    ['app that', 'That app'],
    ['file this', 'This file'],
    ['website this', 'This website'],
  ];
  for (const [wrongPair, rightPair] of reversedPairs) {
    if (userNorm.includes(wrongPair)) {
      return {
        passed: false,
        isAlmost: false,
        status: 'err',
        title: 'Urutan Kata Terbalik',
        message: `Letakkan <strong>My / This / That</strong> di depan bendanya (<strong>"${rightPair}"</strong>). Jawaban lengkap: <strong>"${targetDisplay}"</strong>.`,
        mistakeTag: 'reversed-modifier',
      };
    }
  }

  const diffHint = detectWordDiffHint(userNorm, primaryNorm);
  return {
    passed: false,
    isAlmost: false,
    status: 'err',
    title: 'Belum Tepat',
    message: `${diffHint}<br>${question.hint}`,
    mistakeTag: 'word-mismatch',
  };
}
