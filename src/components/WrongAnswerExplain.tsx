import { useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { SpeakButton } from '@/components/SpeakButton';

interface Side {
  text: string;
  usage: string;
  examples: Array<{ en: string; id: string }>;
}
interface WrongAnswerExplanation {
  whyWrong: string;
  yourAnswer: Side;
  correctAnswer: Side;
  fixedSentence: string;
  tip: string;
}

const cache = new Map<string, WrongAnswerExplanation>();

function SideCard({ side, kind, speechRate }: { side: Side; kind: 'wrong' | 'right'; speechRate: number }) {
  const wrong = kind === 'wrong';
  return (
    <div
      className={
        wrong
          ? 'flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50/50 p-3 dark:border-rose-900 dark:bg-rose-950/20'
          : 'flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/20'
      }
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {wrong ? <X className="size-3.5 text-rose-600" /> : <Check className="size-3.5 text-emerald-600" />}
        {wrong ? 'Jawabanmu' : 'Jawaban benar'}
        <code className="rounded bg-background px-1.5 py-0.5 font-mono text-[13px] font-semibold text-foreground">
          {side.text}
        </code>
      </div>
      {side.usage && (
        <p className="text-sm leading-relaxed">
          <span className="font-medium">{wrong ? `"${side.text}" dipakai kalau: ` : 'Dipakai kalau: '}</span>
          {side.usage}
        </p>
      )}
      {side.examples.map((ex) => (
        <div key={ex.en} className="flex items-start justify-between gap-2 rounded-lg bg-background px-2.5 py-2">
          <div className="min-w-0">
            <div className="font-mono text-[13px] font-semibold">{ex.en}</div>
            {ex.id && <div className="text-xs text-muted-foreground">{ex.id}</div>}
          </div>
          <SpeakButton text={ex.en} speechRate={speechRate} className="shrink-0" />
        </div>
      ))}
    </div>
  );
}

/** Saat jawaban salah: kenapa salah, kapan jawabanmu sebenarnya dipakai, dan kapan jawaban benar dipakai */
export function WrongAnswerExplain({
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
  const key = `${questionId}::${userAnswer.trim().toLowerCase()}`;
  const [data, setData] = useState<WrongAnswerExplanation | undefined>(() => cache.get(key));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!userAnswer.trim()) return;
    const cached = cache.get(key);
    if (cached) {
      setData(cached);
      return;
    }
    let active = true;
    setData(undefined);
    setLoading(true);
    setError('');
    fetch('/api/wrong-explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lessonId, questionId, userAnswer }),
    })
      .then((r) => r.json())
      .then((json) => {
        if (!active) return;
        if (!json.ok) throw new Error(json.error || 'Gagal memuat penjelasan');
        cache.set(key, json.explanation);
        setData(json.explanation);
      })
      .catch((err) => active && setError((err as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [key, lessonId, questionId, userAnswer]);

  if (!userAnswer.trim()) return null;

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="text-sm font-semibold text-foreground sm:text-base">Kenapa jawabanmu salah</div>
      {loading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> AI sedang membandingkan jawabanmu dengan jawaban benar
        </div>
      )}
      {error && <p className="text-sm text-muted-foreground">{error}</p>}
      {data && (
        <>
          <p className="text-sm leading-relaxed text-foreground">{data.whyWrong}</p>
          <div className="grid gap-3 md:grid-cols-2">
            <SideCard side={data.yourAnswer} kind="wrong" speechRate={speechRate} />
            <SideCard side={data.correctAnswer} kind="right" speechRate={speechRate} />
          </div>
          {data.fixedSentence && (
            <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
              <div className="min-w-0 text-sm">
                <span className="text-xs text-muted-foreground">Kalimat yang benar: </span>
                <span className="font-mono font-semibold">{data.fixedSentence}</span>
              </div>
              <SpeakButton text={data.fixedSentence} speechRate={speechRate} className="shrink-0" />
            </div>
          )}
          {data.tip && (
            <p className="rounded-lg bg-primary/5 px-3 py-2 text-sm">
              <span className="font-medium">Cara membedakan: </span>
              {data.tip}
            </p>
          )}
        </>
      )}
    </div>
  );
}
