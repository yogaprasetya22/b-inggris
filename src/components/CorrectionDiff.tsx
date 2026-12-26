import { useMemo } from 'react';
import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { diffSentence, ISSUE_LABEL, type DiffPart } from '@/utils/sentenceDiff';

const isMinor = (p: DiffPart) => p.kind !== 'same' && (p.issue === 'kapital' || p.issue === 'tanda_baca');
const isPronounI = (p: DiffPart) => p.kind === 'replace' && p.issue === 'kapital' && p.from === 'i' && p.to === 'I';
const PUNCT = /^[.,!?;:)]$/;

/**
 * Letak kesalahan sungguhan (typo, kata salah/kurang/lebih, urutan, bentuk kata) dicoret merah + perbaikan hijau.
 * Huruf besar & tanda baca tidak dihitung salah; "i" -> "I" cukup jadi catatan kecil.
 */
export function CorrectionDiff({
  answer,
  correction,
  onUse,
  className,
}: {
  answer: string;
  correction: string;
  onUse?: (text: string) => void;
  className?: string;
}) {
  const diff = useMemo(() => diffSentence(answer, correction), [answer, correction]);
  const real = diff.issues.filter((i) => i.kind !== 'kapital' && i.kind !== 'tanda_baca');
  const noteI = diff.parts.some(isPronounI);
  if (!answer.trim() || !correction.trim()) return null;
  if (real.length === 0) {
    return noteI ? (
      <p className={cn('text-xs text-muted-foreground', className)}>
        Catatan kecil: kata "I" (saya) selalu ditulis huruf besar, di posisi mana pun
      </p>
    ) : null;
  }

  // Bagian minor ditampilkan seperti tulisan murid apa adanya; tanda baca menempel ke kata sebelumnya
  const shown = diff.parts.flatMap((p): DiffPart[] => {
    if (!isMinor(p)) return [p];
    if (p.kind === 'replace') return [{ kind: 'same', text: p.from }];
    if (p.kind === 'extra') return [{ kind: 'same', text: p.from }];
    return [];
  });
  const text = (p: DiffPart) => (p.kind === 'same' ? p.text : p.kind === 'extra' ? p.from : p.to);

  return (
    <div className={cn('rounded-xl border bg-card px-3.5 py-3', className)}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">Yang perlu dibetulkan · {real.length}</p>
        {onUse && (
          <Button variant="ghost" size="sm" className="-mt-1 -mr-2 h-7" title="Salin versi benar ke kolom" onClick={() => onUse(correction)}>
            <Copy /> Pakai
          </Button>
        )}
      </div>
      <p className="mt-1.5 font-mono text-[15px] leading-8">
        {shown.map((p, i) => {
          const space = i > 0 && !PUNCT.test(text(p)) ? ' ' : '';
          if (p.kind === 'same') return <span key={i}>{space + p.text}</span>;
          const del = (w: string) => <del className="rounded bg-rose-50 px-0.5 text-rose-600 decoration-2">{w}</del>;
          const ins = (w: string) => <ins className="rounded bg-emerald-50 px-1 font-semibold text-emerald-700 no-underline">{w}</ins>;
          return (
            <span key={i}>
              {space}
              {p.kind === 'replace' ? (
                <>
                  {del(p.from)} {ins(p.to)}
                </>
              ) : p.kind === 'missing' ? (
                ins(p.to)
              ) : (
                del(p.from)
              )}
            </span>
          );
        })}
      </p>
      <ol className="mt-2 space-y-1.5 text-sm">
        {real.map((it, i) => (
          <li key={i} className="flex items-baseline gap-2">
            <span className="w-4 shrink-0 text-right font-mono text-xs text-muted-foreground tabular-nums">{i + 1}</span>
            <span className="shrink-0 rounded border px-1.5 text-xs text-muted-foreground">{ISSUE_LABEL[it.kind]}</span>
            <span>{it.text}</span>
          </li>
        ))}
      </ol>
      {noteI && <p className="mt-2 text-xs text-muted-foreground">Catatan kecil: "I" (saya) selalu huruf besar</p>}
    </div>
  );
}

/** Ada kesalahan sungguhan (bukan cuma huruf besar/tanda baca)? */
export function hasRealErrors(answer: string, correction: string): boolean {
  return diffSentence(answer, correction).issues.some((i) => i.kind !== 'kapital' && i.kind !== 'tanda_baca');
}
