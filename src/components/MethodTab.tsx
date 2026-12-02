import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { MethodCardItem } from '@/types/dev-english.ts';

interface MethodTabProps {
  methodCards: MethodCardItem[];
  routineTitle: string;
  routineSteps: string[];
}

export function MethodTab({ methodCards, routineTitle, routineSteps }: MethodTabProps) {
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h3 className="text-lg font-semibold tracking-tight sm:text-xl">
          Metode Belajar Efektif untuk Pemula
        </h3>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground sm:text-base">
          Belajar dari konteks nyata, hafalkan blok frasa siap pakai, latih ingatan aktif lewat studi kasus, dan tirukan langsung pengucapan suaranya.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {methodCards.map((card) => (
          <Card key={card.id} className="flex flex-col justify-between border-slate-200/80 shadow-xs">
            <CardHeader>
              <Badge variant="outline" className="w-fit text-xs font-semibold">
                {card.tag}
              </Badge>
              <CardTitle className="mt-2 text-base font-semibold sm:text-lg">{card.title}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">{card.desc}</p>
              <div className="rounded-lg border bg-muted/40 px-3.5 py-2.5 text-sm leading-relaxed text-foreground">
                <strong>Praktek di App:</strong> {card.action}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {routineSteps.length > 0 && (
        <Alert className="border-blue-200 bg-blue-50/70 text-foreground dark:border-blue-900 dark:bg-blue-950/20">
          <AlertTitle className="text-sm font-semibold text-blue-950 dark:text-blue-100">
            {routineTitle}
          </AlertTitle>
          <AlertDescription className="mt-1.5 space-y-1 text-sm leading-relaxed text-slate-700 sm:text-base dark:text-slate-300">
            {routineSteps.map((step, i) => (
              <p key={i}>
                {i + 1}. {step}
              </p>
            ))}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
