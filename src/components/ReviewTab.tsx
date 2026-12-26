import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CalendarClock, Check, Flame, Loader2, Repeat, RotateCcw, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PracticeExercises } from '@/components/PracticeExercises';
import { WrongAnswerExplain } from '@/components/WrongAnswerExplain';
import { cn } from '@/lib/utils';
import type { AiThreadExample, GradeResult, Question } from '@/types/dev-english.ts';
import { gradeAnswer } from '@/utils/grader.ts';
import { useScrollToResult } from '@/hooks/useScrollToResult';
import { getStudentId } from '@/lib/student';
import { usePersistentState } from '@/lib/urlState';

interface ReviewCard {
  questionId: string;
  lessonId: number;
  lessonTitle: string;
  question: Question;
  kind: 'review' | 'refresh' | 'weekly';
  box: number;
  wrongCount: number;
  lastAnswer: string;
}

interface ReviewState {
  cards: ReviewCard[];
  dueCount: number;
  activeCount: number;
  masteredCount: number;
  nextDueAt: string | null;
  doneToday: number;
  streak: number;
  weeks?: Array<{ week: string; lessons: Array<{ id: number; title: string }> }>;
}

const INTERVAL_DAYS = [1, 3, 7, 14];

function whenLabel(iso: string | null) {
  if (!iso) return '';
  const diff = new Date(iso).getTime() - Date.now();
  const hours = Math.round(diff / 3_600_000);
  if (hours < 1) return 'sebentar lagi';
  if (hours < 24) return `${hours} jam lagi`;
  return `${Math.round(hours / 24)} hari lagi`;
}

/** Jumlah soal yang jatuh tempo, untuk lencana di tab */
export function useReviewDueCount(refreshKey: unknown) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    fetch('/api/review')
      .then((r) => r.json())
      .then((d) => alive && d.ok && setCount(d.cards?.length || 0))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [refreshKey]);
  return count;
}

export function ReviewTab({ speechRate, onChanged }: { speechRate: number; onChanged?: () => void }) {
  const [state, setState] = useState<ReviewState | null>(null);
  // Sesi yang sedang berjalan disimpan di browser: reload melanjutkan dari soal yang sama
  const me = getStudentId();
  const [queue, setQueue] = usePersistentState<ReviewCard[]>(`review-queue:${me}`, []);
  const [started, setStarted] = usePersistentState(`review-started:${me}`, false);
  const [answer, setAnswer] = useState('');
  const [lego, setLego] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<GradeResult | null>(null);
  const feedbackRef = useScrollToResult(feedback);
  const [lastResult, setLastResult] = useState<{ days?: number | null; mastered?: boolean } | null>(null);
  const [stats, setStats] = usePersistentState(`review-stats:${me}`, { right: 0, wrong: 0 });
  const [error, setError] = useState('');
  const [retrying, setRetrying] = useState(false);
  // Ulangan mingguan: nama minggu yang sedang diulang + hasil percobaan pertama per soal
  const [weekly, setWeekly] = usePersistentState<string | null>(`review-weekly:${me}`, null);
  const [firstTry, setFirstTry] = usePersistentState<Record<string, { lesson: string; passed: boolean }>>(`review-first:${me}`, {});
  const [similar, setSimilar] = useState<{ status: 'idle' | 'loading' | 'done' | 'error'; examples: AiThreadExample[]; error?: string }>({
    status: 'idle',
    examples: [],
  });

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch('/api/review');
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Gagal memuat');
      setState(data);
      // Sesi yang belum selesai dilanjutkan, bukan diganti antrean baru
      setQueue((cur) => (localStorage.getItem(`review-started:${me}`) === 'true' && cur.length ? cur : data.cards));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [me, setQueue]);

  useEffect(() => {
    void load();
  }, [load]);

  async function startWeekly(week: string) {
    setError('');
    try {
      const res = await fetch('/api/review/weekly', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week }),
      });
      const data = await res.json();
      if (!data.ok || !data.cards?.length) throw new Error(data.error || 'Belum ada soal untuk minggu ini');
      setState((s) => (s ? { ...s, cards: data.cards } : s));
      setQueue(data.cards);
      setWeekly(week);
      setFirstTry({});
      setStats({ right: 0, wrong: 0 });
      setStarted(true);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const card = queue[0];
  const q = card?.question;
  const userAnswer = q?.type === 'lego' ? lego.map((i) => q.words?.[i] || '').join(' ') : answer;

  function check() {
    if (!card || !q || !userAnswer.trim() || feedback) return;
    const result = gradeAnswer(q, userAnswer);
    setFeedback(result);
    // Coba lagi: yang salah tidak dicatat dua kali, tapi kalau sudah benar → keluar dari "perlu diulang"
    if (retrying && !result.passed) return;
    if (!retrying && !firstTry[card.questionId]) {
      const lesson = card.lessonTitle.split(':')[0];
      setFirstTry((f) => ({ ...f, [card.questionId]: { lesson, passed: result.passed } }));
    }
    if (!retrying) setStats((s) => (result.passed ? { ...s, right: s.right + 1 } : { ...s, wrong: s.wrong + 1 }));
    fetch('/api/review/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: card.questionId, passed: result.passed, answer: userAnswer }),
    })
      .then((r) => r.json())
      .then((d) => setLastResult(d.result || null))
      .catch(() => {});
  }

  function next() {
    if (!card) return;
    setQueue((qs) => {
      const rest = qs.slice(1);
      // Salah → muncul lagi di akhir sesi ini
      return feedback && !feedback.passed ? [...rest, { ...card, kind: 'review', box: 0 }] : rest;
    });
    setAnswer('');
    setLego([]);
    setFeedback(null);
    setLastResult(null);
    setRetrying(false);
    setSimilar({ status: 'idle', examples: [] });
    onChanged?.();
  }

  function retry() {
    setAnswer('');
    setLego([]);
    setFeedback(null);
    setRetrying(true);
  }

  async function loadSimilar(wrongAnswer: string) {
    if (!card) return;
    setSimilar({ status: 'loading', examples: [] });
    try {
      const res = await fetch('/api/review/similar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lessonId: card.lessonId, questionId: card.questionId, userAnswer: wrongAnswer }),
      });
      const data = await res.json();
      if (!data.ok || !data.examples?.length) throw new Error(data.error || 'AI belum memberi soal, coba lagi');
      setSimilar({ status: 'done', examples: data.examples });
    } catch (err) {
      setSimilar({ status: 'error', examples: [], error: (err as Error).message });
    }
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!started || e.key !== 'Enter' || e.shiftKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      // Enter di kolom latihan serupa / tombol milik komponen lain jangan memindah soal
      if (feedback && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON')) return;
      if (feedback) {
        e.preventDefault();
        next();
      } else if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        check();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error) {
    return (
      <div className="rounded-xl border bg-card p-6 text-sm">
        <p className="text-destructive">{error}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={load}>
          Coba lagi
        </Button>
      </div>
    );
  }
  if (!state) {
    return (
      <div className="flex items-center gap-2 rounded-xl border bg-card p-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Memuat jadwal ulang
      </div>
    );
  }

  const total = state.cards.length;
  const reviewCount = state.cards.filter((c) => c.kind === 'review').length;

  // Ringkasan sebelum mulai / setelah selesai
  if (!started || !card) {
    const finished = started && !card;
    return (
      <div className="flex flex-col gap-4">
        <div className="rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
          <h3 className="text-lg font-semibold tracking-tight">
            {finished && weekly ? `Ulangan ${weekly.split('•')[0].trim()} selesai` : finished ? 'Ulang kesalahan selesai' : 'Ulang kesalahan'}
          </h3>
          <p className="mt-1 max-w-[60ch] text-sm text-muted-foreground">
            {finished && weekly
              ? `Benar ${stats.right}, salah ${stats.wrong}. Yang salah sudah masuk daftar Ulang supaya diulang besok.`
              : finished
              ? `Benar ${stats.right}, salah ${stats.wrong}. Soal yang benar dijadwalkan muncul lagi beberapa hari lagi supaya tidak lupa.`
              : total > 0
                ? `${reviewCount} soal yang pernah kamu jawab salah${total > reviewCount ? ` dan ${total - reviewCount} soal lama sebagai pengingat` : ''}. Sekitar ${Math.max(2, Math.round(total * 0.4))} menit.`
                : 'Belum ada soal untuk diulang. Soal yang kamu jawab salah di Latihan otomatis masuk ke sini.'}
          </p>

          {finished && weekly && <WeeklyBreakdown firstTry={firstTry} />}

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat icon={<Flame className="size-4" />} label="Hari berturut-turut" value={state.streak} />
            <Stat icon={<RotateCcw className="size-4" />} label="Perlu diulang" value={state.activeCount} />
            <Stat icon={<Check className="size-4" />} label="Sudah dikuasai" value={state.masteredCount} />
            <Stat
              icon={<CalendarClock className="size-4" />}
              label="Jadwal berikutnya"
              value={state.nextDueAt ? whenLabel(state.nextDueAt) : '-'}
            />
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            {!finished && total > 0 && (
              <Button onClick={() => setStarted(true)}>
                Mulai <ArrowRight className="size-4" />
              </Button>
            )}
            {finished && (
              <Button
                variant="outline"
                onClick={async () => {
                  setStarted(false);
                  setWeekly(null);
                  setStats({ right: 0, wrong: 0 });
                  await load();
                }}
              >
                Cek soal lagi
              </Button>
            )}
          </div>
        </div>

        {!!state.weeks?.length && (
          <div className="rounded-2xl border bg-card p-5 shadow-xs">
            <h3 className="font-semibold">Ulangan mingguan</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {WEEKLY_HINT}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {state.weeks.map((w) => (
                <button
                  key={w.week}
                  onClick={() => startWeekly(w.week)}
                  className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/60"
                >
                  <span className="min-w-0">
                    <span className="block font-medium">{w.week}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {w.lessons.map((l) => l.title).join(', ')}
                    </span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          <div className="font-medium text-foreground">Cara kerjanya</div>
          <p className="mt-1 leading-relaxed">
            Jawaban salah di Latihan masuk ke sini. Kalau benar saat diulang, soal muncul lagi setelah{' '}
            {INTERVAL_DAYS.join(' → ')} hari. Setelah benar 4 kali berturut-turut, soal dianggap dikuasai. Kalau salah
            lagi, jadwalnya mulai dari awal.
          </p>
        </div>
      </div>
    );
  }

  const done = total - queue.length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${Math.min(100, (done / Math.max(1, total)) * 100)}%` }}
          />
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {queue.length} tersisa
        </span>
      </div>

      <div className="rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Pertemuan {card.lessonId}</span>
          <span>·</span>
          <span className={cn('font-medium', card.kind === 'review' ? 'text-amber-700' : 'text-primary')}>
            {card.kind === 'review'
              ? card.wrongCount > 1
                ? `Pernah salah ${card.wrongCount}×`
                : 'Pernah salah'
              : card.kind === 'weekly'
                ? 'Ulangan mingguan'
                : 'Pengingat'}
          </span>
          {card.kind === 'review' && card.lastAnswer && (
            <>
              <span>·</span>
              <span>
                jawabanmu dulu: <span className="font-mono line-through">{card.lastAnswer}</span>
              </span>
            </>
          )}
        </div>

        <h3 className="mt-2 text-base font-semibold leading-relaxed sm:text-lg">{q.prompt}</h3>
        {q.instruction && <p className="mt-1 text-sm text-muted-foreground">{q.instruction}</p>}
        {q.template && <p className="mt-3 rounded-lg bg-muted/50 px-3 py-2 font-mono text-sm">{q.template}</p>}

        <div className="mt-4">
          {q.type === 'mcq' && (
            <div className="grid gap-2 sm:grid-cols-2">
              {(q.options || []).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={!!feedback}
                  onClick={() => setAnswer(opt)}
                  className={cn(
                    'rounded-xl border px-3 py-2.5 text-left font-mono text-sm transition-colors',
                    answer === opt ? 'border-primary bg-primary/5' : 'hover:bg-muted/60'
                  )}
                >
                  {opt}
                </button>
              ))}
            </div>
          )}

          {q.type === 'lego' && (
            <div className="flex flex-col gap-3">
              <div className="flex min-h-12 flex-wrap gap-1.5 rounded-xl border border-dashed p-2">
                {lego.length === 0 && <span className="px-1 py-1 text-sm text-muted-foreground">Ketuk kata di bawah</span>}
                {lego.map((idx, pos) => (
                  <button
                    key={`${idx}-${pos}`}
                    type="button"
                    disabled={!!feedback}
                    onClick={() => setLego((l) => l.filter((_, p) => p !== pos))}
                    className="rounded-lg bg-primary px-2.5 py-1 font-mono text-sm text-primary-foreground"
                  >
                    {q.words?.[idx]}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(q.words || []).map((w, idx) => (
                  <button
                    key={`${w}-${idx}`}
                    type="button"
                    disabled={!!feedback || lego.includes(idx)}
                    onClick={() => setLego((l) => [...l, idx])}
                    className="rounded-lg border px-2.5 py-1 font-mono text-sm hover:bg-muted/60 disabled:opacity-30"
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>
          )}

          {q.type === 'typing' && (
            <input
              autoFocus
              value={answer}
              disabled={!!feedback}
              onChange={(e) => setAnswer(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !feedback) {
                  e.preventDefault();
                  e.stopPropagation();
                  check();
                }
              }}
              placeholder={q.placeholder || 'Ketik jawabanmu'}
              className="h-11 w-full rounded-xl border bg-background px-3 font-mono text-base outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/15 sm:text-sm"
            />
          )}
        </div>

        {!feedback && (
          <div className="mt-4 flex justify-end">
            <Button onClick={check} disabled={!userAnswer.trim()}>
              Periksa
            </Button>
          </div>
        )}
      </div>

      <div ref={feedbackRef} className="scroll-mt-32" />
      {feedback && (
        <div
          className={cn(
            'rounded-2xl border p-5 sm:p-6',
            feedback.passed
              ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/20'
              : 'border-red-200 bg-red-50/50 dark:border-red-900 dark:bg-red-950/20'
          )}
        >
          <div className="flex items-center gap-2 font-semibold">
            {feedback.passed ? <Check className="size-4 text-emerald-700" /> : <X className="size-4 text-red-700" />}
            {feedback.passed ? 'Benar' : 'Belum tepat'}
          </div>
          <p className="mt-1 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: feedback.message }} />
          {feedback.passed && lastResult && (
            <p className="mt-2 text-sm text-muted-foreground">
              {lastResult.mastered
                ? 'Soal ini sudah kamu kuasai.'
                : lastResult.days
                  ? `Muncul lagi ${lastResult.days} hari lagi.`
                  : 'Bagus, ingatanmu masih kuat.'}
            </p>
          )}
          {retrying && feedback.passed && (
            <p className="mt-2 text-sm text-muted-foreground">Mantap, sekarang sudah benar. Soal ini tetap diulang nanti supaya menempel.</p>
          )}
          {!feedback.passed && (
            <>
              <p className="mt-2 text-sm text-muted-foreground">Soal ini muncul lagi di akhir sesi.</p>
              <div className="mt-4">
                <WrongAnswerExplain
                  lessonId={card.lessonId}
                  questionId={card.questionId}
                  userAnswer={userAnswer}
                  speechRate={speechRate}
                />
              </div>
            </>
          )}
          {similar.status !== 'idle' && (
            <div className="mt-4 rounded-xl border bg-card p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="size-4 text-muted-foreground" /> Latihan serupa
              </div>
              {similar.status === 'loading' && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> AI sedang membuat 3 soal serupa
                </p>
              )}
              {similar.status === 'error' && <p className="text-sm text-destructive">{similar.error}</p>}
              {similar.status === 'done' && (
                <PracticeExercises
                  examples={similar.examples}
                  storageKey={`review-${card.questionId}`}
                  lessonId={card.lessonId}
                  questionId={card.questionId}
                  speechRate={speechRate}
                />
              )}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            {!feedback.passed && (
              <Button variant="outline" onClick={retry}>
                <Repeat className="size-4" /> Coba lagi
              </Button>
            )}
            {(similar.status === 'idle' || similar.status === 'error') && (
              <Button variant="outline" onClick={() => loadSimilar(feedback.passed ? '' : userAnswer)}>
                <Sparkles className="size-4" /> Latihan serupa
              </Button>
            )}
            <Button onClick={next}>
              {queue.length > 1 || !feedback.passed ? 'Berikutnya' : 'Selesai'} <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | string }) {
  return (
    <div className="rounded-xl border bg-background px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

const WEEKLY_HINT =
  '12 soal acak dari semua pertemuan di minggu yang sudah selesai, termasuk yang dulu benar. Yang salah otomatis masuk daftar Ulang.';

function WeeklyBreakdown({ firstTry }: { firstTry: Record<string, { lesson: string; passed: boolean }> }) {
  const byLesson = new Map<string, { right: number; total: number }>();
  for (const r of Object.values(firstTry)) {
    const b = byLesson.get(r.lesson) || { right: 0, total: 0 };
    b.total += 1;
    if (r.passed) b.right += 1;
    byLesson.set(r.lesson, b);
  }
  return (
    <div className="mt-4 grid gap-2 sm:grid-cols-2">
      {[...byLesson.entries()].map(([lesson, b]) => {
        const pct = b.right / b.total;
        return (
          <div key={lesson} className="rounded-lg border px-3 py-2 text-sm">
            <div className="flex justify-between">
              <span className="font-medium">{lesson}</span>
              <span className="tabular-nums">
                {b.right}/{b.total}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn('h-full rounded-full', pct >= 0.8 ? 'bg-emerald-500' : pct >= 0.5 ? 'bg-amber-500' : 'bg-rose-500')}
                style={{ width: `${pct * 100}%` }}
              />
            </div>
            {pct < 0.8 && <p className="mt-1 text-xs text-muted-foreground">Mulai lupa, buka lagi Materi pertemuan ini</p>}
          </div>
        );
      })}
    </div>
  );
}
