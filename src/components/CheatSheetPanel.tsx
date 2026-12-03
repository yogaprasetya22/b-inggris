import { useMemo, useState } from 'react';
import { ChevronDown, Loader2, Search, Sparkles, X } from 'lucide-react';
import { SpeakButton } from '@/components/SpeakButton';
import { cn } from '@/lib/utils';
import type { Lesson } from '@/types/dev-english.ts';

interface CheatSheetPanelProps {
  lesson: Lesson;
  speechRate: number;
  /** Semua pertemuan: pencarian juga mencari di contekan pertemuan lain */
  lessons?: Lesson[];
}

interface WordExplanation {
  term: string;
  meaning: string;
  wordType: 'verb' | 'non-verb';
  wordTypeLabel: string;
  usage: string;
  conditions: string[];
  examples: Array<{ en: string; id: string }>;
  trap?: string;
}

type Filter = 'all' | 'verb' | 'non-verb';

interface Item {
  en: string;
  id: string;
  group: string;
  isVerb: boolean;
  lessonId: number;
}

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: 'Semua' },
  { value: 'verb', label: 'Kata kerja' },
  { value: 'non-verb', label: 'Bukan kata kerja' },
];

function itemsOf(lesson: Lesson): Item[] {
  return lesson.cheatSheet.flatMap((g) =>
    g.items.map((it) => ({
      en: it.en,
      id: it.id,
      group: g.group,
      isVerb: g.color === 'verb' || /kata kerja|verb/i.test(g.group),
      lessonId: lesson.id,
    }))
  );
}

/** Penjelasan per kata disimpan di memori halaman (server juga menyimpannya) */
const explainCache = new Map<string, WordExplanation>();

export function CheatSheetPanel({ lesson, speechRate, lessons = [] }: CheatSheetPanelProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [, force] = useState(0);

  const q = query.trim().toLowerCase();

  const items = useMemo(() => {
    const pool = q
      ? (lessons.length ? lessons : [lesson]).flatMap(itemsOf)
      : itemsOf(lesson);
    const seen = new Set<string>();
    return pool.filter((it) => {
      if (filter === 'verb' && !it.isVerb) return false;
      if (filter === 'non-verb' && it.isVerb) return false;
      if (q && !`${it.en} ${it.id}`.toLowerCase().includes(q)) return false;
      const key = it.en.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [lesson, lessons, q, filter]);

  async function explain(term: string) {
    const key = term.toLowerCase();
    if (openKey === key) {
      setOpenKey(null);
      return;
    }
    setOpenKey(key);
    if (explainCache.has(key)) return;
    setLoading(key);
    setErrors((e) => ({ ...e, [key]: '' }));
    try {
      const res = await fetch('/api/word-explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ term, lessonTitle: lesson.title }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Gagal menjelaskan');
      explainCache.set(key, data.explanation);
      force((n) => n + 1);
    } catch (err) {
      setErrors((e) => ({ ...e, [key]: (err as Error).message }));
    } finally {
      setLoading((l) => (l === key ? null : l));
    }
  }

  const exactMatch = items.some((it) => it.en.toLowerCase() === q);

  return (
    <div className="flex flex-col gap-3">
      {/* Pencarian */}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation(); // jangan memicu shortcut soal
            if (e.key === 'Enter' && query.trim()) explain(query.trim());
          }}
          placeholder="Cari kata, misal: although, karena"
          aria-label="Cari kata bahasa Inggris"
          className="h-9 w-full rounded-lg border bg-background pr-8 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/15"
        />
        {query && (
          <button
            type="button"
            aria-label="Hapus pencarian"
            onClick={() => setQuery('')}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {/* Filter jenis kata */}
      <div className="flex gap-1 rounded-lg bg-muted/60 p-0.5" role="group" aria-label="Jenis kata">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => setFilter(f.value)}
            className={cn(
              'flex-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors',
              filter === f.value ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {q && !exactMatch && (
        <button
          type="button"
          onClick={() => explain(query.trim())}
          className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-left text-sm hover:bg-muted/60"
        >
          <Sparkles className="size-4 shrink-0 text-muted-foreground" />
          <span>
            Jelaskan <span className="font-mono font-medium">"{query.trim()}"</span> dengan AI
          </span>
        </button>
      )}
      {q && !exactMatch && openKey === q && (
        <ExplanationBox
          explanation={explainCache.get(q)}
          loading={loading === q}
          error={errors[q]}
          speechRate={speechRate}
        />
      )}

      {items.length === 0 && !q && (
        <p className="px-1 text-xs text-muted-foreground">Tidak ada kata untuk filter ini di pertemuan ini</p>
      )}

      <div className="flex flex-col gap-2">
        {items.map((item) => {
          const key = item.en.toLowerCase();
          const open = openKey === key;
          return (
            <div key={`${item.lessonId}-${item.en}`} className="rounded-xl border bg-background">
              <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => explain(item.en)}
                  aria-expanded={open}
                  className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  title="Kapan & kenapa dipakai"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-sm font-semibold text-foreground">{item.en}</span>
                      <span
                        className={cn(
                          'rounded px-1 text-[10px] font-medium',
                          item.isVerb ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                        )}
                      >
                        {item.isVerb ? 'kerja' : 'non-kerja'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {item.id}
                      {q && item.lessonId !== lesson.id ? ` · Pertemuan ${item.lessonId}` : ''}
                    </div>
                  </div>
                  <ChevronDown
                    className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
                  />
                </button>
                <SpeakButton text={item.en} speechRate={speechRate} className="shrink-0" />
              </div>
              {open && (
                <div className="border-t px-3 py-3">
                  <ExplanationBox
                    explanation={explainCache.get(key)}
                    loading={loading === key}
                    error={errors[key]}
                    speechRate={speechRate}
                    bare
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ExplanationBox({
  explanation,
  loading,
  error,
  speechRate,
  bare = false,
}: {
  explanation?: WordExplanation;
  loading: boolean;
  error?: string;
  speechRate: number;
  bare?: boolean;
}) {
  const wrap = bare ? 'flex flex-col gap-2.5 text-sm' : 'flex flex-col gap-2.5 rounded-xl border bg-background p-3 text-sm';
  if (loading) {
    return (
      <div className={cn(wrap, 'flex-row items-center text-muted-foreground')}>
        <Loader2 className="size-4 animate-spin" /> AI sedang menjelaskan
      </div>
    );
  }
  if (error) return <p className="text-xs text-destructive">{error}</p>;
  if (!explanation) return null;
  return (
    <div className={wrap}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-mono font-semibold">{explanation.term}</span>
        <span className="text-muted-foreground">= {explanation.meaning}</span>
        <span
          className={cn(
            'rounded px-1.5 text-[11px] font-medium',
            explanation.wordType === 'verb' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
          )}
        >
          {explanation.wordTypeLabel}
        </span>
      </div>
      {explanation.usage && (
        <div>
          <div className="text-xs font-medium text-muted-foreground">Kapan & kenapa dipakai</div>
          <p className="leading-relaxed">{explanation.usage}</p>
        </div>
      )}
      {explanation.conditions.length > 0 && (
        <div>
          <div className="text-xs font-medium text-muted-foreground">Kondisi pemakaian</div>
          <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
            {explanation.conditions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {explanation.examples.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="text-xs font-medium text-muted-foreground">Contoh</div>
          {explanation.examples.map((ex) => (
            <div key={ex.en} className="flex items-start justify-between gap-2 rounded-lg bg-muted/40 px-2.5 py-2">
              <div className="min-w-0">
                <div className="font-mono text-[13px]">{ex.en}</div>
                {ex.id && <div className="text-xs text-muted-foreground">{ex.id}</div>}
              </div>
              <SpeakButton text={ex.en} speechRate={speechRate} className="shrink-0" />
            </div>
          ))}
        </div>
      )}
      {explanation.trap && (
        <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
          <span className="font-medium">Sering salah: </span>
          {explanation.trap}
        </p>
      )}
    </div>
  );
}
