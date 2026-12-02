import { SpeakButton } from '@/components/SpeakButton';
import type { Lesson } from '@/types/dev-english.ts';

interface CheatSheetPanelProps {
  lesson: Lesson;
  speechRate: number;
}

export function CheatSheetPanel({ lesson, speechRate }: CheatSheetPanelProps) {
  return (
    <div className="flex flex-col gap-5">
      {lesson.cheatSheet.map((group) => (
        <div key={group.group} className="flex flex-col gap-2">
          <div className="text-xs font-semibold text-muted-foreground">{group.group}</div>
          <div className="flex flex-col gap-2">
            {group.items.map((item) => (
              <div
                key={`${group.group}-${item.en}`}
                className="flex items-center justify-between gap-2.5 rounded-xl border bg-background px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="font-mono text-sm font-semibold text-foreground">{item.en}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{item.id}</div>
                </div>
                <SpeakButton text={item.en} speechRate={speechRate} className="shrink-0" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
