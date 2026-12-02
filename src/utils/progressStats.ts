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
    totalXp += correctCount * 15 + (lp.completed ? 30 : 0);
  }
  return totalXp;
}
