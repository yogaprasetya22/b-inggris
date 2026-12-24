import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { diffSentence, ISSUE_LABEL } from '@/utils/sentenceDiff';

/**
 * Tunjukkan letak kesalahan: kalimat murid dengan kata salah dicoret merah dan perbaikan hijau,
 * lalu daftar kesalahan bernomor (salah ketik, kata kurang, urutan, dst).
 */
export function CorrectionDiff({ answer, correction, className }: { answer: string; correction: string; className?: string }) {
  const diff = useMemo(() => diffSentence(answer, correction), [answer, correction]);
  if (!answer.trim() || !correction.trim() || diff.issues.length === 0) return null;

  return (
    <div className={cn('rounded-xl border bg-card px-3.5 py-3', className)}>
      <p className="text-xs font-medium text-muted-foreground">
        Letak kesalahan · {diff.issues.length} perbaikan{diff.minorOnly ? ', hanya huruf besar atau tanda baca' : ''}
      </p>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 font-mono text-[15px] leading-7">
        {diff.parts.map((p, i) => {
          if (p.kind === 'same') return <span key={i}>{p.text}</span>;
          if (p.kind === 'replace')
            return (
              <span key={i} className="inline-flex items-baseline gap-1">
                <del className="text-rose-600 decoration-2">{p.from}</del>
                <ins className="rounded bg-emerald-50 px-1 font-semibold text-emerald-700 no-underline">{p.to}</ins>
              </span>
            );
          if (p.kind === 'missing')
            return (
              <ins key={i} className="rounded bg-emerald-50 px-1 font-semibold text-emerald-700 no-underline">
                {p.to}
              </ins>
            );
          return (
            <del key={i} className="text-rose-600 decoration-2">
              {p.from}
            </del>
          );
        })}
      </p>
      <ol className="mt-3 space-y-1.5 text-sm">
        {diff.issues.map((it, i) => (
          <li key={i} className="flex items-baseline gap-2">
            <span className="w-4 shrink-0 text-right font-mono text-xs text-muted-foreground tabular-nums">{i + 1}</span>
            <span className="shrink-0 rounded border px-1.5 text-xs text-muted-foreground">{ISSUE_LABEL[it.kind]}</span>
            <span>{it.text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
