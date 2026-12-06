import { useState } from 'react';
import { BookOpenText, Check, ChevronDown, Loader2, X } from 'lucide-react';
import { SpeakButton } from '@/components/SpeakButton';
import { Button } from '@/components/ui/button';
import type { Lesson, LessonFormula } from '@/types/dev-english.ts';

interface FormulaExplanation {
  summary: string;
  steps: string[];
  blocks: Array<{ part: string; meaning: string }>;
  whenToUse: string[];
  whenNotToUse: string[];
  mistakes: Array<{ wrong: string; right: string; why: string }>;
  examples: Array<{ context: string; en: string; id: string }>;
  tip: string;
}

/** Disimpan selama halaman terbuka; server juga menyimpannya untuk semua siswa */
const cache = new Map<string, FormulaExplanation>();

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      {children}
    </div>
  );
}

/** Tombol "Penjelasan detail" + isi penjelasan rumus dari AI */
export function FormulaDetail({ lesson, formula, speechRate }: { lesson: Lesson; formula: LessonFormula; speechRate: number }) {
  const key = `${lesson.id}::${formula.label}`;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<FormulaExplanation | undefined>(() => cache.get(key));

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next || data || loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/formula-explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lessonId: lesson.id, lessonTitle: lesson.title, goldenRule: lesson.goldenRule, formula }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Gagal memuat penjelasan');
      cache.set(key, json.explanation);
      setData(json.explanation);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={toggle}
        aria-expanded={open}
        className="w-fit gap-1.5"
      >
        <BookOpenText className="size-4" />
        <span>{open ? 'Tutup penjelasan' : 'Penjelasan detail'}</span>
        <ChevronDown className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </Button>

      {open && (
        <div className="flex flex-col gap-4 rounded-xl border bg-background p-4 text-sm leading-relaxed">
          {loading && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> AI sedang menyiapkan penjelasan (sekali saja, berikutnya langsung muncul)
            </div>
          )}
          {error && (
            <div className="flex items-center gap-3 text-destructive">
              <span>{error}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => { setOpen(false); setTimeout(toggle, 0); }}>
                Coba lagi
              </Button>
            </div>
          )}
          {data && (
            <>
              <p className="text-[15px] text-foreground">{data.summary}</p>

              {data.steps.length > 0 && (
                <Section title="Cara menyusunnya">
                  <ol className="list-decimal space-y-1 pl-5">
                    {data.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </Section>
              )}

              {data.blocks.length > 0 && (
                <Section title="Arti tiap balok">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {data.blocks.map((b) => (
                      <div key={b.part} className="rounded-lg border bg-muted/30 px-3 py-2">
                        <div className="font-mono text-[13px] font-semibold">{b.part}</div>
                        <div className="text-muted-foreground">{b.meaning}</div>
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                {data.whenToUse.length > 0 && (
                  <Section title="Dipakai saat">
                    <ul className="space-y-1">
                      {data.whenToUse.map((w) => (
                        <li key={w} className="flex gap-2">
                          <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                          <span>{w}</span>
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}
                {data.whenNotToUse.length > 0 && (
                  <Section title="Bukan pakai rumus ini">
                    <ul className="space-y-1">
                      {data.whenNotToUse.map((w) => (
                        <li key={w} className="flex gap-2">
                          <X className="mt-0.5 size-4 shrink-0 text-rose-600" />
                          <span>{w}</span>
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}
              </div>

              {data.mistakes.length > 0 && (
                <Section title="Kesalahan umum">
                  <div className="flex flex-col gap-2">
                    {data.mistakes.map((m) => (
                      <div key={m.wrong} className="rounded-lg border px-3 py-2">
                        <div className="font-mono text-[13px] text-rose-700 line-through decoration-rose-400 dark:text-rose-400">
                          {m.wrong}
                        </div>
                        <div className="font-mono text-[13px] text-emerald-700 dark:text-emerald-400">{m.right}</div>
                        {m.why && <div className="mt-0.5 text-muted-foreground">{m.why}</div>}
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              {data.examples.length > 0 && (
                <Section title="Contoh lain di situasi nyata">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {data.examples.map((ex) => (
                      <div key={ex.en} className="flex items-start justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
                        <div className="min-w-0">
                          {ex.context && <div className="text-xs text-muted-foreground">{ex.context}</div>}
                          <div className="font-mono text-[13px] font-semibold">{ex.en}</div>
                          {ex.id && <div className="text-muted-foreground">{ex.id}</div>}
                        </div>
                        <SpeakButton text={ex.en} speechRate={speechRate} className="shrink-0" />
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              {data.tip && (
                <p className="rounded-lg bg-primary/5 px-3 py-2 text-foreground">
                  <span className="font-medium">Cara ingat: </span>
                  {data.tip}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
