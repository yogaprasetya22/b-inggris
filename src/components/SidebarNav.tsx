import { CheckCircle2, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Lesson, LessonProgress } from '@/types/dev-english.ts';

interface SidebarNavProps {
  lessons: Lesson[];
  progressLessons: Record<string, LessonProgress>;
  currentLessonId: number;
  onSelectLesson: (id: number) => void;
}

export function SidebarNav({
  lessons,
  progressLessons,
  currentLessonId,
  onSelectLesson,
}: SidebarNavProps) {
  const groups = new Map<string, Lesson[]>();
  for (const lesson of lessons) {
    const list = groups.get(lesson.week) || [];
    list.push(lesson);
    groups.set(lesson.week, list);
  }

  return (
    <div className="flex flex-col gap-6">
      {Array.from(groups.entries()).map(([week, items]) => (
        <div key={week} className="flex flex-col gap-0.5">
          <div className="px-3 pb-2 text-xs font-semibold text-muted-foreground">{week}</div>
          {items.map((lesson) => {
            const lp = progressLessons?.[lesson.id];
            const score = lp?.score || 0;
            const total = lesson.questions.length;
            const isDone = Boolean(lp?.completed);
            const isActive = lesson.id === currentLessonId;
            const isLocked = Boolean(lesson.locked);
            const [headTitle, ...restTitle] = lesson.title.split(':');
            const subTitle = restTitle.join(':').trim() || lesson.subtitle;

            return (
              <button
                key={lesson.id}
                type="button"
                onClick={() => !isLocked && onSelectLesson(lesson.id)}
                disabled={isLocked}
                aria-disabled={isLocked}
                title={isLocked ? lesson.lockedReason : undefined}
                className={cn(
                  'group relative flex w-full items-start justify-between gap-2.5 rounded-lg px-3 py-2 text-left transition-colors',
                  isLocked
                    ? 'cursor-not-allowed opacity-50'
                    : isActive
                    ? 'bg-muted text-foreground'
                    : 'hover:bg-muted/60'
                )}
              >
                <div className="min-w-0">
                  <div
                    className={cn(
                      'text-sm leading-snug font-medium text-foreground'
                    )}
                  >
                    {headTitle}
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {isLocked ? lesson.lockedReason : subTitle}
                  </div>
                </div>
                <span
                  className={cn(
                    'mt-0.5 inline-flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums',
                    isDone || lesson.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'
                  )}
                >
                  {isLocked ? (
                    <Lock className="size-3.5" aria-label="Terkunci" />
                  ) : (
                    <>
                      {(isDone || lesson.passed) && <CheckCircle2 className="size-3" />}
                      <span>{isDone || lesson.passed ? 'Selesai' : `${score}/${total}`}</span>
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
