import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SpeakButton } from '@/components/SpeakButton';
import { FormulaDetail } from '@/components/FormulaDetail';
import { cn } from '@/lib/utils';
import type { Lesson } from '@/types/dev-english.ts';

const BLOCK_STYLES: Record<string, string> = {
  subject: 'border-blue-200 bg-blue-50 text-blue-900',
  bridge: 'border-amber-200 bg-amber-50 text-amber-900',
  verb: 'border-violet-200 bg-violet-50 text-violet-900',
  extra: 'border-emerald-200 bg-emerald-50 text-emerald-900',
};

interface TheoryTabProps {
  lesson: Lesson;
  speechRate: number;
  onStartQuiz: () => void;
}

export function TheoryTab({ lesson, speechRate, onStartQuiz }: TheoryTabProps) {
  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-xl border bg-card px-6 py-5">
        <span className="text-xs font-medium text-muted-foreground">
          Aturan inti
        </span>
        <p className="mt-2 max-w-[72ch] text-base leading-relaxed font-medium text-foreground sm:text-lg">
          {lesson.goldenRule}
        </p>
      </div>

      {lesson.formulas.map((formula) => (
        <Card key={formula.label} className="shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold sm:text-lg">{formula.label}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/40 p-3.5">
              {formula.blocks.map((block, idx) => (
                <div key={`${block.text}-${idx}`} className="flex items-center gap-2">
                  {idx > 0 && (
                    <span className="font-mono text-sm font-semibold text-muted-foreground">+</span>
                  )}
                  <span
                    className={cn(
                      'rounded-lg border px-3 py-1.5 font-mono text-sm font-semibold',
                      BLOCK_STYLES[block.type] || 'border-border bg-card text-foreground'
                    )}
                  >
                    {block.text}
                  </span>
                </div>
              ))}
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {formula.examples.map((ex) => (
                <div
                  key={ex.en}
                  className="flex items-center justify-between gap-3 rounded-xl border bg-background px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-semibold text-foreground sm:text-base">
                      {ex.en}
                    </div>
                    <div className="mt-0.5 text-sm text-muted-foreground">{ex.id}</div>
                  </div>
                  <SpeakButton text={ex.en} speechRate={speechRate} className="shrink-0" />
                </div>
              ))}
            </div>

            <FormulaDetail lesson={lesson} formula={formula} speechRate={speechRate} />
          </CardContent>
        </Card>
      ))}

      <div className="flex justify-end pt-1">
        <Button type="button" size="lg" className="gap-2 font-semibold" onClick={onStartQuiz}>
          <span>Mulai Latihan Pertemuan {lesson.id}</span>
          <ArrowRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}
