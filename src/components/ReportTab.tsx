import { RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { Lesson, ProgressState } from '@/types/dev-english.ts';

interface ReportTabProps {
  lessons: Lesson[];
  progress: ProgressState;
  mistakeLabels: Record<string, string>;
  onSyncDatabase: () => void;
  onOpenTeacherModal: () => void;
}

export function ReportTab({
  lessons,
  progress,
  mistakeLabels,
  onSyncDatabase,
  onOpenTeacherModal,
}: ReportTabProps) {
  const totalQuestions = lessons.reduce((acc, l) => acc + l.questions.length, 0);
  const totalAnswered = lessons.reduce((acc, l) => {
    const lp = progress.lessons?.[l.id];
    return acc + (lp ? Object.keys(lp.answers || {}).length : 0);
  }, 0);
  const totalCorrect = lessons.reduce((acc, l) => acc + (progress.lessons?.[l.id]?.score || 0), 0);
  const completedLessons = lessons.filter((l) => progress.lessons?.[l.id]?.completed).length;

  const mistakeCounts: Record<string, number> = {};
  for (const l of lessons) {
    const answers = progress.lessons?.[l.id]?.answers || {};
    for (const a of Object.values(answers)) {
      if (a.mistakeTag && mistakeLabels[a.mistakeTag]) {
        mistakeCounts[a.mistakeTag] = (mistakeCounts[a.mistakeTag] || 0) + 1;
      }
    }
  }
  const detectedNotes = Object.entries(mistakeCounts);
  const historyRows = (progress.history || []).slice(0, 12);

  const stats = [
    { label: 'Pertemuan Selesai', value: `${completedLessons} / ${lessons.length}` },
    { label: 'Jawaban Benar', value: `${totalCorrect} / ${totalQuestions}` },
    { label: 'Soal Dikerjakan', value: String(totalAnswered) },
    { label: 'Total Poin', value: `${progress.xp || 0} XP` },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label} className="shadow-xs">
            <CardContent className="pt-4">
              <div className="text-xs font-medium text-muted-foreground sm:text-sm">{stat.label}</div>
              <div className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                {stat.value}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Alert className="border-amber-200/80 bg-amber-50/70 text-foreground">
        <AlertTitle className="text-sm font-semibold text-amber-950">Catatan Diagnosis</AlertTitle>
        <AlertDescription className="mt-1 text-sm text-amber-950/90 sm:text-base">
          {detectedNotes.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5">
              {detectedNotes.map(([tag, count]) => (
                <li key={tag}>
                  {mistakeLabels[tag]} ({count} kali)
                </li>
              ))}
            </ul>
          ) : (
            'Belum ada pola kesalahan yang tercatat. Terus kerjakan latihan untuk melihat analisis otomatis.'
          )}
        </AlertDescription>
      </Alert>

      <div className="flex flex-wrap gap-2.5">
        <Button type="button" variant="outline" className="gap-2" onClick={onSyncDatabase}>
          <RefreshCw className="size-4" />
          <span>Sinkronkan Database</span>
        </Button>
        <Button type="button" className="font-semibold" onClick={onOpenTeacherModal}>
          Kirim ke Guru
        </Button>
      </div>

      <Card className="shadow-xs">
        <CardHeader>
          <CardTitle className="text-base font-semibold">Riwayat Terbaru</CardTitle>
        </CardHeader>
        <CardContent>
          {historyRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada jawaban yang tercatat.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {historyRows.map((h, idx) => (
                <div
                  key={`${h.questionId}-${h.timestamp}-${idx}`}
                  className={cn(
                    'flex flex-col gap-1.5 rounded-xl border px-4 py-3',
                    h.passed ? 'border-emerald-200 bg-emerald-50/45' : 'border-rose-200 bg-rose-50/45'
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    <Badge
                      variant={h.passed ? 'default' : 'destructive'}
                      className={cn(h.passed && 'bg-emerald-600 text-white hover:bg-emerald-600')}
                    >
                      {h.passed ? 'Benar' : 'Perlu Cek'}
                    </Badge>
                    <span>{h.prompt}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground sm:text-sm">
                    <span>Jawaban:</span>
                    <code className="rounded bg-card px-1.5 py-0.5 font-mono text-foreground border">
                      {h.userAnswer}
                    </code>
                    <span className="text-xs text-muted-foreground">
                      ({h.lessonTitle?.split(':')[0]})
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
