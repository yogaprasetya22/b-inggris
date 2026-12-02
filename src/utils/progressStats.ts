import type { Lesson, LessonProgress } from '../types/dev-english.ts';

export function calculateLessonsStats(
  lessonsObj: Record<string, Partial<LessonProgress>> = {},
  curriculum: Lesson[] = []
): number {
  let totalXp = 0;
  for (const lesson of curriculum) {
    const lp = lessonsObj[lesson.id];
    if (!lp) continue;
    const answers = lp.answers || {};
    const correctCount = lesson.questions.filter((q) => answers[q.id]?.passed).length;
    lp.score = correctCount;
    lp.completed = lesson.questions.length > 0 && correctCount === lesson.questions.length;
    // Latihan ulang dengan set baru: XP memakai skor terbaik, bukan hanya set yang sedang aktif
    const bestCorrect = Math.round((lesson.bestScore || 0) * lesson.questions.length);
    const xpCorrect = Math.max(correctCount, bestCorrect);
    const xpCompleted = lp.completed || (lesson.bestScore || 0) >= 1;
    totalXp += xpCorrect * 15 + (xpCompleted ? 30 : 0);
  }
  return totalXp;
}
