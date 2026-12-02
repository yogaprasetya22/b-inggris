import { useEffect, useState } from 'react';
import { Check, Loader2, RotateCcw, X } from 'lucide-react';
import { SpeakButton } from '@/components/SpeakButton';
import { Button } from '@/components/ui/button';
import { Composer } from '@/components/ui/composer';
import { cn } from '@/lib/utils';
import type { AiThreadExample } from '@/types/dev-english.ts';
import { type PracticeResult, gradeInstantly } from '@/lib/practiceGrade.ts';

/** Soal latihan = punya jenis latihan, kunci, atau kalimat dengan bagian kosong ___ */
export function isPracticeExample(ex: AiThreadExample): boolean {
  return Boolean(ex.kind) || Boolean(ex.answer) || /_{2,}/.test(ex.en);
}

const KIND_LABEL: Record<string, string> = {
  mcq: 'Pilihan ganda',
  lego: 'Susun kata',
  blank: 'Isi titik',
  sentence: 'Tulis kalimat',
  challenge: 'Latihan bebas',
};

/** Jenis yang menampilkan kalimat Indonesia (jawaban Inggrisnya disembunyikan) */
const SHOWS_INDONESIAN = new Set(['sentence', 'lego', 'challenge']);

function loadResults(key: string): Record<number, PracticeResult> {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}');
  } catch {
    return {};
  }
}

export function PracticeExercises({
  examples,
  storageKey,
  lessonId,
  questionId,
  speechRate,
}: {
  examples: AiThreadExample[];
  /** Unik per pesan tutor supaya jawaban tidak tertukar */
  storageKey: string;
  lessonId: number;
  questionId: string;
  speechRate: number;
}) {
  const key = `practice:${storageKey}`;
  const [results, setResults] = useState<Record<number, PracticeResult>>(() => loadResults(key));
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [checking, setChecking] = useState<Record<number, boolean>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  /** Susun kata: urutan indeks balok yang sudah dipilih per soal */
  const [legoOrder, setLegoOrder] = useState<Record<number, number[]>>({});

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(results));
    } catch {
      // Storage penuh / diblokir: hasil tetap tampil selama halaman terbuka
    }
  }, [key, results]);

  async function check(idx: number, override?: string) {
    const ex = examples[idx];
    const answer = (override ?? drafts[idx] ?? '').trim();
    if (!answer || checking[idx]) return;
    const instant = gradeInstantly(ex, answer);
    if (instant) {
      setResults((res) => ({ ...res, [idx]: instant }));
      return;
    }
    setChecking((c) => ({ ...c, [idx]: true }));
    setErrors((e) => ({ ...e, [idx]: '' }));
    try {
      const res = await fetch('/api/practice-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lessonId,
          questionId,
          exercise: {
            en: ex.en,
            id: ex.id,
            answer: ex.answer,
            acceptedAnswers: ex.acceptedAnswers,
            context: ex.context,
            kind: ex.kind,
            options: ex.options,
            requiredKeywords: ex.requiredKeywords,
          },
          userAnswer: answer,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Gagal memeriksa');
      setResults((r) => ({ ...r, [idx]: { answer, ...data, source: 'ai' } }));
    } catch (err) {
      setErrors((e) => ({ ...e, [idx]: (err as Error).message }));
    } finally {
      setChecking((c) => ({ ...c, [idx]: false }));
    }
  }

  function retry(idx: number) {
    setResults((r) => {
      const next = { ...r };
      delete next[idx];
      return next;
    });
    setDrafts((d) => ({ ...d, [idx]: '' }));
    setLegoOrder((o) => ({ ...o, [idx]: [] }));
  }

  const doneCount = Object.keys(results).length;
  const kinds = new Set(examples.map((ex) => ex.kind || 'blank'));
  const instruction =
    kinds.size > 1
      ? 'Kerjakan tiap soal sesuai jenisnya'
      : kinds.has('mcq')
      ? 'Pilih jawaban yang tepat'
      : kinds.has('lego')
      ? 'Ketuk balok kata berurutan lalu periksa'
      : kinds.has('sentence')
      ? 'Tulis kalimatnya dalam bahasa Inggris lalu tekan Enter'
      : kinds.has('challenge')
      ? 'Tulis kalimatmu sendiri lalu tekan Enter'
      : 'Isi bagian ___ lalu tekan Enter';
  const correctCount = Object.values(results).filter((r) => r.correct).length;

  return (
    <div className="flex flex-col gap-3 pt-1">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {instruction}
        </span>
        <span className="font-mono tabular-nums">
          {correctCount}/{examples.length} benar
          {doneCount === examples.length && correctCount === examples.length ? ' · sudah paham' : ''}
        </span>
      </div>

      {examples.map((ex, idx) => {
        const result = results[idx];
        const kind = ex.kind || 'blank';
        const isSentence = SHOWS_INDONESIAN.has(kind);
        const order = legoOrder[idx] || [];
        const sentence = isSentence
          ? result?.correctAnswer || ex.en
          : result
          ? ex.en.replace(/_{2,}/, result.correctAnswer || result.answer)
          : ex.en;
        return (
          <div
            key={`${ex.en}-${idx}`}
            className={cn(
              'flex flex-col gap-3 rounded-xl border bg-card px-4 py-3',
              result && (result.correct ? 'border-emerald-300 dark:border-emerald-800' : 'border-rose-300 dark:border-rose-800')
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="mb-1 text-xs text-muted-foreground">
                  Latihan {idx + 1} · {KIND_LABEL[kind] || 'Latihan'}
                  {ex.context ? ` · ${ex.context}` : ''}
                </div>
                {isSentence ? (
                  // Jawaban acuan disembunyikan: yang terlihat hanya kalimat Indonesia
                  <div className="text-sm font-medium text-foreground sm:text-base">{ex.id}</div>
                ) : (
                  <>
                    <div className="font-mono text-sm font-medium text-foreground sm:text-base">{ex.en}</div>
                    {ex.id && <div className="mt-0.5 text-sm text-muted-foreground">{ex.id}</div>}
                  </>
                )}
              </div>
              {result && <SpeakButton text={sentence} speechRate={speechRate} className="shrink-0" />}
            </div>

            {!result ? (
              <div className="flex flex-col gap-1.5">
                {kind === 'mcq' && ex.options?.length ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {ex.options.map((opt, oIdx) => (
                      <Button
                        key={opt}
                        type="button"
                        variant="outline"
                        disabled={checking[idx]}
                        onClick={() => check(idx, opt)}
                        className="h-auto justify-start gap-3 px-3 py-2.5 text-left font-mono text-sm whitespace-normal"
                      >
                        <span className="font-sans text-xs text-muted-foreground">{String.fromCharCode(65 + oIdx)}</span>
                        <span>{opt}</span>
                      </Button>
                    ))}
                  </div>
                ) : kind === 'lego' && ex.words?.length ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex min-h-12 flex-wrap items-center gap-1.5 rounded-xl border border-dashed bg-muted/40 p-2">
                      {order.length === 0 ? (
                        <span className="px-1 text-sm text-muted-foreground">Kalimatmu muncul di sini</span>
                      ) : (
                        order.map((wIdx, pos) => (
                          <Button
                            key={`${wIdx}-${pos}`}
                            type="button"
                            size="sm"
                            title="Ketuk untuk mengembalikan"
                            onClick={() => setLegoOrder((o) => ({ ...o, [idx]: order.filter((_, p) => p !== pos) }))}
                            className="h-8 px-2.5 font-mono text-sm"
                          >
                            {ex.words![wIdx]}
                          </Button>
                        ))
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ex.words.map((w, wIdx) => (
                        <Button
                          key={`${w}-${wIdx}`}
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={order.includes(wIdx)}
                          onClick={() => setLegoOrder((o) => ({ ...o, [idx]: [...order, wIdx] }))}
                          className="h-8 px-2.5 font-mono text-sm disabled:opacity-30"
                        >
                          {w}
                        </Button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={order.length === 0 || checking[idx]}
                        onClick={() => check(idx, order.map((w) => ex.words![w]).join(' '))}
                        className="gap-1.5"
                      >
                        {checking[idx] && <Loader2 className="size-4 animate-spin" />}
                        <span>Periksa</span>
                      </Button>
                      {order.length > 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setLegoOrder((o) => ({ ...o, [idx]: [] }))}
                          className="gap-1.5"
                        >
                          <RotateCcw className="size-4" />
                          <span>Reset</span>
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  <Composer
                    value={drafts[idx] ?? ''}
                    onValueChange={(v) => setDrafts((d) => ({ ...d, [idx]: v }))}
                    onSubmit={() => check(idx)}
                    onKeyDown={(e) => e.stopPropagation()}
                    loading={checking[idx]}
                    submitLabel="Periksa"
                    placeholder={
                      kind === 'challenge'
                        ? 'Tulis kalimatmu sendiri dalam bahasa Inggris'
                        : kind === 'sentence'
                        ? 'Tulis kalimat bahasa Inggrisnya'
                        : 'Jawabanmu'
                    }
                    aria-label={`Jawaban latihan ${idx + 1}`}
                  />
                )}
                {checking[idx] && kind === 'mcq' && (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Memeriksa
                  </p>
                )}
                {kind === 'challenge' && ex.requiredKeywords?.length ? (
                  <p className="text-xs text-muted-foreground">
                    Pakai salah satu: <span className="font-mono">{ex.requiredKeywords.join(', ')}</span>
                  </p>
                ) : null}
                {ex.hint && <p className="text-xs text-muted-foreground">Petunjuk: {ex.hint}</p>}
                {errors[idx] && <p className="text-xs text-destructive">{errors[idx]}</p>}
              </div>
            ) : (
              <div className="flex flex-col gap-2 border-t pt-3 text-sm">
                <div className="flex items-center gap-2 font-medium">
                  {result.correct ? (
                    <Check className="size-4 text-emerald-600" />
                  ) : (
                    <X className="size-4 text-rose-600" />
                  )}
                  <span>
                    {result.correct ? 'Benar' : 'Belum tepat'}
                    {result.source === 'ai' && (
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">· dinilai AI</span>
                    )}
                    {!isSentence && (
                      <>
                        : jawabanmu <code className="font-mono">{result.answer}</code>
                        {!result.correct && result.correctAnswer && (
                          <>
                            , yang benar <code className="font-mono">{result.correctAnswer}</code>
                          </>
                        )}
                      </>
                    )}
                  </span>
                </div>
                {isSentence && (
                  <div className="flex flex-col gap-1 rounded-lg bg-muted/40 px-3 py-2 font-mono text-sm">
                    <div>
                      <span className="font-sans text-xs text-muted-foreground">Kalimatmu: </span>
                      {result.answer}
                    </div>
                    {result.correctAnswer && result.correctAnswer.trim() !== result.answer.trim() && (
                      <div>
                        <span className="font-sans text-xs text-muted-foreground">
                          {result.correct ? 'Lebih rapi: ' : 'Perbaikan: '}
                        </span>
                        {result.correctAnswer}
                      </div>
                    )}
                    {ex.answer && ex.answer !== result.correctAnswer && (
                      <div>
                        <span className="font-sans text-xs text-muted-foreground">Contoh lain: </span>
                        {ex.answer}
                      </div>
                    )}
                  </div>
                )}
                <p className="leading-relaxed text-foreground">{result.explanation}</p>
                {result.tip && <p className="text-muted-foreground">Cara ingat: {result.tip}</p>}
                {!result.correct && (
                  <Button type="button" variant="ghost" size="sm" className="w-fit gap-1.5" onClick={() => retry(idx)}>
                    <RotateCcw className="size-4" />
                    <span>Coba lagi</span>
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
