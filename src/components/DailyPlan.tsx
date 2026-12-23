import { useEffect, useState } from 'react';
import { Check, ChevronRight, Loader2, RefreshCw, Target, TrendingDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Step {
  id: string;
  tab: string;
  label: string;
  done: number;
  goal: number;
}
interface Weakness {
  title: string;
  detail: string;
  wrong: string;
  right: string;
  practice: string;
}

export const FREE_TOPIC_KEY = 'dev-english-free-topic';

/** Target harian: Ulang → Bebas → Soal baru. Klik langkah = pindah ke tab-nya. */
export function DailyPlan({ refreshKey, onOpenTab }: { refreshKey: unknown; onOpenTab: (tab: string) => void }) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/daily')
      .then((r) => r.json())
      .then((d) => alive && d.ok && setSteps(d.steps))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [refreshKey]);
  if (!steps) return null;

  const finished = steps.filter((s) => s.done >= s.goal).length;
  const next = steps.find((s) => s.done < s.goal);
  return (
    <div className="mb-4 rounded-2xl border bg-card p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Target className="size-4 text-primary" /> Latihan hari ini
          <span className="font-normal text-muted-foreground">
            {finished}/{steps.length} {next ? '· ±10 menit' : '· selesai, mantap! 🎉'}
          </span>
        </p>
        {next && (
          <Button size="sm" onClick={() => onOpenTab(next.tab)}>
            {finished ? 'Lanjut' : 'Mulai'} <ChevronRight />
          </Button>
        )}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {steps.map((s, i) => {
          const ok = s.done >= s.goal;
          return (
            <button
              key={s.id}
              onClick={() => onOpenTab(s.tab)}
              className={cn(
                'flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-muted/60',
                ok && 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30',
                s === next && 'border-primary/50'
              )}
            >
              <span
                className={cn(
                  'grid size-5 shrink-0 place-items-center rounded-full border text-[11px] font-semibold',
                  ok && 'border-emerald-500 bg-emerald-500 text-white'
                )}
              >
                {ok ? <Check className="size-3" /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">{s.label}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {Math.min(s.done, s.goal)}/{s.goal}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Pola kesalahan dari jawaban salah, dianalisis AI. */
export function WeaknessCard({ onPractice }: { onPractice: (task: string) => void }) {
  const [state, setState] = useState<{ status: 'loading' | 'done' | 'error'; items: Weakness[]; error?: string }>({
    status: 'loading',
    items: [],
  });

  function load(refresh = false) {
    setState((s) => ({ ...s, status: 'loading' }));
    fetch('/api/weakness', { method: refresh ? 'POST' : 'GET' })
      .then((r) => r.json())
      .then((d) => {
        if (!d.ok) throw new Error(d.error);
        setState({ status: 'done', items: d.items || [] });
      })
      .catch((err) => setState({ status: 'error', items: [], error: err.message || 'Analisis gagal' }));
  }
  useEffect(() => load(), []);

  return (
    <div className="mb-4 rounded-2xl border bg-card p-5 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-semibold">
          <TrendingDown className="size-4 text-rose-500" /> Kelemahanmu sekarang
        </p>
        <Button variant="ghost" size="sm" onClick={() => load(true)} disabled={state.status === 'loading'}>
          {state.status === 'loading' ? <Loader2 className="animate-spin" /> : <RefreshCw />} Analisis ulang
        </Button>
      </div>
      {state.status === 'loading' && <p className="mt-3 text-sm text-muted-foreground">AI sedang membaca jawaban salahmu…</p>}
      {state.status === 'error' && <p className="mt-3 text-sm text-rose-600">{state.error}</p>}
      {state.status === 'done' && !state.items.length && (
        <p className="mt-3 text-sm text-muted-foreground">Belum cukup data. Kerjakan beberapa soal dulu ya.</p>
      )}
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {state.items.map((w, i) => (
          <div key={i} className="flex flex-col rounded-xl border p-4">
            <p className="font-semibold">{w.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{w.detail}</p>
            {w.wrong && (
              <p className="mt-2 text-sm">
                <span className="text-rose-600 line-through">{w.wrong}</span>
                <br />
                <span className="font-medium text-emerald-700 dark:text-emerald-400">{w.right}</span>
              </p>
            )}
            {w.practice && (
              <Button variant="outline" size="sm" className="mt-3 self-start" onClick={() => onPractice(w.practice)}>
                Latih di Bebas <ChevronRight />
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
