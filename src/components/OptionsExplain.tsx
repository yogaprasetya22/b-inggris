import { useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { SpeakButton } from '@/components/SpeakButton';
import { cn } from '@/lib/utils';

interface OptionExplanation {
  text: string;
  correct: boolean;
  why: string;
  example: string;
}

const cache = new Map<string, OptionExplanation[]>();

/** Soal pilihan ganda: kenapa jawaban benar cocok dan kenapa tiap pilihan lain salah */
export function OptionsExplain({
  lessonId,
  questionId,
  userAnswer,
  speechRate,
}: {
  lessonId: number;
  questionId: string;
  userAnswer: string;
  speechRate: number;
}) {
  const key = `${lessonId}::${questionId}`;
  const [data, setData] = useState<OptionExplanation[] | undefined>(() => cache.get(key));
  const [error, setError] = useState('');

  useEffect(() => {
    const cached = cache.get(key);
    if (cached) return setData(cached);
    let active = true;
    setData(undefined);
    setError('');
    fetch('/api/options-explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lessonId, questionId }),
    })
      .then((r) => r.json())
      .then((json) => {
        if (!json.ok) throw new Error(json.error || 'Gagal memuat penjelasan');
        cache.set(key, json.options);
        if (active) setData(json.options);
      })
      .catch((err) => active && setError((err as Error).message));
    return () => {
      active = false;
    };
  }, [key, lessonId, questionId]);

  const picked = userAnswer.trim().toLowerCase();
  const sorted = data && [...data].sort((a, b) => Number(b.correct) - Number(a.correct));

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="text-sm font-semibold text-foreground sm:text-base">Kenapa pilihan lain salah</div>
      {!data && !error && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> AI sedang membandingkan semua pilihan
        </div>
      )}
      {error && <p className="text-sm text-muted-foreground">{error}</p>}
      {sorted?.map((o) => (
        <div
          key={o.text}
          className={cn(
            'flex flex-col gap-1.5 rounded-lg border p-3',
            o.correct
              ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20'
              : 'border-rose-200 bg-rose-50/40 dark:border-rose-900 dark:bg-rose-950/20'
          )}
        >
          <div className="flex items-center gap-1.5 text-sm">
            {o.correct ? <Check className="size-4 text-emerald-600" /> : <X className="size-4 text-rose-600" />}
            <code className="rounded bg-background px-1.5 py-0.5 font-mono font-semibold">{o.text}</code>
            <span className="text-xs text-muted-foreground">
              {o.correct ? 'benar' : 'salah'}
              {o.text.trim().toLowerCase() === picked && ' · pilihanmu'}
            </span>
          </div>
          <p className="text-sm leading-relaxed">{o.why}</p>
          {o.example && (
            <div className="flex items-start justify-between gap-2 rounded-md bg-background px-2.5 py-2">
              <div className="min-w-0 text-[13px]">
                <span className="text-xs text-muted-foreground">Contoh yang benar pakai "{o.text}": </span>
                <span className="font-mono font-semibold">{o.example}</span>
              </div>
              <SpeakButton text={o.example} label="" speechRate={speechRate} className="shrink-0" />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
