import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  Globe,
  LayoutGrid,
  List,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { SpeakButton } from '@/components/SpeakButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FIELD_CLASS } from '@/components/ui/auto-textarea';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type {
  GrammarRoleType,
  HandbookEntry,
  HandbookLevel,
  Lesson,
  UiConfigBundle,
} from '@/types/dev-english.ts';

interface HandbookDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  handbook: HandbookEntry[];
  lessons: Lesson[];
  uiConfig: UiConfigBundle;
  speechRate: number;
  importLoading: boolean;
  onSelectLesson: (lessonId: number, tab?: string, questionIndex?: number) => void;
  onImportWord: (
    word: string
  ) => Promise<{ entry: HandbookEntry | null; created: boolean; error?: string }>;
  onSyncInternet: (
    limit?: number
  ) => Promise<{ addedCount: number; remainingQueue: number; error?: string }>;
}

interface CurriculumMatch {
  key: string;
  lessonId: number;
  lessonTitle: string;
  kind: 'Rumus' | 'Contekan' | 'Soal';
  questionIndex?: number;
  enText: string;
  idText: string;
}

const PAGE_SIZE = 15;

function scoreHandbookMatch(entry: HandbookEntry, q: string): number {
  const keyword = entry.keyword.toLowerCase();
  const aliases = (entry.aliases || []).map((a) => a.toLowerCase());
  const meaning = entry.meaningId.toLowerCase();

  if (keyword === q || aliases.includes(q)) return 120;
  if (keyword.startsWith(q) || aliases.some((a) => a.startsWith(q))) return 95;
  if (keyword.includes(q) || aliases.some((a) => a.includes(q))) return 75;
  if (meaning.includes(q)) return 60;
  if (entry.quickFormula.toLowerCase().includes(q)) return 50;
  if (entry.simpleExplain.toLowerCase().includes(q) || entry.trapNote.toLowerCase().includes(q)) {
    return 40;
  }

  const inExamples = entry.examples.some(
    (ex) =>
      ex.en.toLowerCase().includes(q) ||
      ex.id.toLowerCase().includes(q) ||
      (ex.context || '').toLowerCase().includes(q)
  );
  if (inExamples) return 30;

  const terms = q.split(/\s+/).filter((t) => t.length >= 2);
  if (terms.length > 1) {
    const bag = `${keyword} ${aliases.join(' ')} ${meaning} ${entry.quickFormula} ${entry.simpleExplain}`.toLowerCase();
    const hits = terms.filter((t) => bag.includes(t)).length;
    if (hits === terms.length) return 24;
    if (hits > 0 && hits >= Math.ceil(terms.length / 2)) return 10 + hits;
  }

  return 0;
}

function findCurriculumMatches(lessons: Lesson[], q: string): CurriculumMatch[] {
  if (q.length < 2) return [];
  const matches: CurriculumMatch[] = [];
  const seen = new Set<string>();

  for (const lesson of lessons) {
    for (const f of lesson.formulas || []) {
      const patternText = f.blocks.map((b) => b.text).join(' + ');
      const exText = f.examples.map((ex) => `${ex.en} (${ex.id})`).join(' • ');
      const hay = `${f.label} ${patternText} ${exText}`.toLowerCase();
      if (hay.includes(q)) {
        const key = `f-${lesson.id}-${f.label}`;
        if (!seen.has(key)) {
          seen.add(key);
          matches.push({
            key,
            lessonId: lesson.id,
            lessonTitle: lesson.title,
            kind: 'Rumus',
            enText: f.examples[0]?.en || patternText,
            idText: `${f.label}: ${patternText}`,
          });
        }
      }
    }

    for (const group of lesson.cheatSheet || []) {
      for (const item of group.items || []) {
        const hay = `${group.group} ${item.en} ${item.id}`.toLowerCase();
        if (hay.includes(q)) {
          const key = `c-${lesson.id}-${item.en}`;
          if (!seen.has(key)) {
            seen.add(key);
            matches.push({
              key,
              lessonId: lesson.id,
              lessonTitle: lesson.title,
              kind: 'Contekan',
              enText: item.en,
              idText: `${group.group}: ${item.id}`,
            });
          }
        }
      }
    }

    lesson.questions.forEach((question, idx) => {
      const answerPreview = question.acceptedAnswers?.[0] || question.prompt;
      const hay = `${question.caseTitle || ''} ${question.prompt} ${answerPreview} ${question.hint}`.toLowerCase();
      if (hay.includes(q)) {
        const key = `q-${lesson.id}-${question.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          matches.push({
            key,
            lessonId: lesson.id,
            lessonTitle: lesson.title,
            kind: 'Soal',
            questionIndex: idx,
            enText: answerPreview,
            idText: question.prompt,
          });
        }
      }
    });

    if (matches.length >= 6) break;
  }

  return matches.slice(0, 6);
}

function FormulaVisual({ formula }: { formula: string }) {
  const variants = formula
    .split(/\s*\|\s*/)
    .map((v) => v.trim())
    .filter(Boolean);

  return (
    <div className="flex flex-col gap-1.5">
      {variants.map((variant, vIdx) => {
        const parts = variant.split(/(\[[^\]]+\])/g).filter(Boolean);
        return (
          <div key={vIdx} className="flex flex-wrap items-center gap-1.5 font-mono text-xs sm:text-sm">
            {parts.map((part, pIdx) => {
              if (part.startsWith('[') && part.endsWith(']')) {
                return (
                  <span
                    key={pIdx}
                    className="rounded-md border border-dashed border-blue-400/70 bg-white px-2 py-0.5 font-sans text-xs font-semibold text-slate-900 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {part.slice(1, -1)}
                  </span>
                );
              }
              return (
                <span key={pIdx} className="font-semibold text-blue-700 dark:text-blue-400">
                  {part}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

function levelBadgeTone(level?: HandbookLevel): string {
  if (level === 'Menengah') {
    return 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200';
  }
  if (level === 'Coding Praktis') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200';
  }
  return 'border-slate-200 bg-slate-100 text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200';
}

const ROLE_CHIP_STYLES: Record<GrammarRoleType, string> = {
  subject: 'border-blue-200 bg-blue-50 text-blue-900',
  verb: 'border-violet-200 bg-violet-50 text-violet-900',
  object: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  bridge: 'border-amber-200 bg-amber-50 text-amber-900',
  adjective: 'border-teal-200 bg-teal-50 text-teal-900',
  article: 'border-slate-200 bg-slate-100 text-slate-800',
  prep: 'border-sky-200 bg-sky-50 text-sky-900',
  connector: 'border-indigo-200 bg-indigo-50 text-indigo-900',
  extra: 'border-stone-200 bg-stone-100 text-stone-800',
};

function HandbookCard({
  entry,
  speechRate,
  onSelectLesson,
  onQuickSearch,
}: {
  entry: HandbookEntry;
  speechRate: number;
  onSelectLesson: (lessonId: number, tab?: string, questionIndex?: number) => void;
  onQuickSearch: (term: string) => void;
}) {
  const slotGuides = entry.breakdown?.slotGuides || [];
  const sentenceTokens = entry.breakdown?.sentenceTokens || [];

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-card p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-primary px-3 py-1 font-mono text-base font-semibold text-primary-foreground">
            {entry.keyword}
          </span>
          {entry.phonetic && (
            <span className="font-mono text-xs text-muted-foreground">{entry.phonetic}</span>
          )}
          <span className="text-base font-semibold text-foreground">= {entry.meaningId}</span>
          {entry.level && (
            <Badge variant="outline" className={`text-[11px] ${levelBadgeTone(entry.level)}`}>
              {entry.level}
            </Badge>
          )}
          <Badge variant="secondary" className="text-[11px]">
            {entry.category}
          </Badge>
          {entry.source === 'internet' && (
            <Badge
              variant="outline"
              className="gap-1 border-emerald-200 bg-emerald-50 text-[11px] text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300"
            >
              <Globe className="size-3" />
              <span>Internet</span>
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <SpeakButton
            text={entry.keyword}
            audioUrl={entry.audioUrl}
            label="Ucapkan"
            speechRate={speechRate}
            className="h-7 px-2 text-xs"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1 text-xs"
            onClick={() => onSelectLesson(entry.lessonId, 'theory')}
          >
            <span>Pertemuan {entry.lessonId}</span>
            <ArrowUpRight className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="rounded-xl border bg-muted/30 px-4 py-3">
        <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-xs font-semibold text-foreground">Pola</span>
          <span className="text-xs text-muted-foreground">isi kotak putus-putus dengan katamu</span>
        </div>
        <FormulaVisual formula={entry.quickFormula} />
      </div>

      <p className="text-sm leading-relaxed text-foreground sm:text-[15px]">{entry.simpleExplain}</p>

      {slotGuides.length > 0 && (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              Bagian kalimat
            </span>
            <span className="text-[11px] text-muted-foreground">Klik label untuk detail</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {slotGuides.map((guide) => (
              <div
                key={guide.slot}
                className="flex flex-col gap-1.5 rounded-lg border bg-card px-3 py-2.5 text-xs transition-shadow hover:shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onQuickSearch(guide.roleTitle)}
                    title={`Cari panduan lengkap ${guide.roleTitle}`}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-80 ${
                      ROLE_CHIP_STYLES[guide.roleType] || ROLE_CHIP_STYLES.extra
                    }`}
                  >
                    {guide.slot}
                  </button>
                </div>
                <p className="leading-relaxed text-muted-foreground">{guide.meaning}</p>
                <div className="font-mono text-[11px] text-foreground">
                  <span className="font-sans font-semibold text-muted-foreground">Contoh isi: </span>
                  {guide.examplesText}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950 sm:text-sm dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div>
          <span className="font-semibold">Sering salah: </span>
          {entry.trapNote}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-xs font-semibold text-muted-foreground">
          Contoh kalimat ({entry.examples.length})
        </div>
        <div className="grid gap-2.5">
          {entry.examples.map((ex, idx) => {
            const tokens = sentenceTokens[idx] || [];
            return (
              <div
                key={`${entry.id}-ex-${idx}`}
                className="flex flex-col gap-2 rounded-xl border bg-background px-3.5 py-2.5"
              >
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    {ex.context && (
                      <div className="mb-0.5 text-[11px] font-medium text-muted-foreground">
                        {ex.context}
                      </div>
                    )}
                    <div className="font-mono text-sm font-semibold text-foreground">{ex.en}</div>
                    <div className="text-xs text-muted-foreground">{ex.id}</div>
                  </div>
                  <SpeakButton
                    text={ex.en}
                    speechRate={speechRate}
                    className="shrink-0 self-start sm:self-center"
                  />
                </div>

                {tokens.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 border-t pt-2">
                    {tokens.map((tok, tIdx) => (
                      <div
                        key={`${tok.word}-${tIdx}`}
                        title={tok.note}
                        className={`flex flex-col rounded-md border px-2 py-1 text-left ${
                          ROLE_CHIP_STYLES[tok.roleType] || ROLE_CHIP_STYLES.extra
                        }`}
                      >
                        <span className="font-mono text-xs leading-tight font-semibold">{tok.word}</span>
                        <span className="text-[10px] leading-tight opacity-85">{tok.role}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function HandbookDialog({
  open,
  onOpenChange,
  handbook,
  lessons,
  uiConfig,
  speechRate,
  importLoading,
  onSelectLesson,
  onImportWord,
  onSyncInternet,
}: HandbookDialogProps) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [selectedLevel, setSelectedLevel] = useState<'Semua' | HandbookLevel>('Semua');
  const [selectedCategory, setSelectedCategory] = useState('Semua');
  const [viewMode, setViewMode] = useState<'cards' | 'compact'>('cards');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setVisibleCount(PAGE_SIZE);
    setExpandedId(null);
    setStatusNotice(null);
  }, [open]);

  useEffect(() => {
    setVisibleCount(viewMode === 'compact' ? 40 : PAGE_SIZE);
    setExpandedId(null);
  }, [deferredQuery, selectedLevel, selectedCategory, viewMode]);

  const categories = useMemo(
    () => ['Semua', ...Array.from(new Set(handbook.map((entry) => entry.category)))],
    [handbook]
  );

  const normalizedQuery = deferredQuery.trim().toLowerCase();

  const filteredEntries = useMemo(() => {
    const byFilters = handbook.filter((entry) => {
      if (selectedLevel !== 'Semua' && (entry.level || 'Dasar') !== selectedLevel) {
        return false;
      }
      if (selectedCategory !== 'Semua' && entry.category !== selectedCategory) {
        return false;
      }
      return true;
    });

    if (!normalizedQuery) return byFilters;

    return byFilters
      .map((entry) => ({ entry, score: scoreHandbookMatch(entry, normalizedQuery) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.entry);
  }, [handbook, selectedLevel, selectedCategory, normalizedQuery]);

  const visibleEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount]
  );

  const remainingCount = Math.max(0, filteredEntries.length - visibleEntries.length);

  const curriculumMatches = useMemo(
    () => findCurriculumMatches(lessons, normalizedQuery),
    [lessons, normalizedQuery]
  );

  const hasExactMatch = useMemo(
    () =>
      Boolean(normalizedQuery) &&
      handbook.some(
        (e) =>
          e.keyword.toLowerCase() === normalizedQuery ||
          e.aliases.some((a) => a.toLowerCase() === normalizedQuery)
      ),
    [handbook, normalizedQuery]
  );

  async function handleFetchWordFromInternet() {
    if (!query.trim()) return;
    setStatusNotice(null);
    const res = await onImportWord(query.trim());
    if (res.entry) {
      setSelectedLevel('Semua');
      setSelectedCategory('Semua');
      setQuery(res.entry.keyword);
      setStatusNotice({
        type: 'success',
        text: res.created
          ? `"${res.entry.keyword}" (${res.entry.meaningId}) ditambahkan.`
          : `"${res.entry.keyword}" sudah ada di Buku Saku.`,
      });
    } else {
      setStatusNotice({
        type: 'error',
        text: res.error || 'Kata ini tidak ada di kamus.',
      });
    }
  }

  async function handleSyncBatch() {
    setStatusNotice(null);
    const res = await onSyncInternet(15);
    if (res.error) {
      setStatusNotice({ type: 'error', text: res.error });
    } else if (res.addedCount > 0) {
      setSelectedLevel('Semua');
      setSelectedCategory('Semua');
      setQuery('');
      setStatusNotice({
        type: 'success',
        text: `${res.addedCount} kata baru ditambahkan.`,
      });
    } else {
      setStatusNotice({
        type: 'success',
        text: 'Semua kata populer sudah ada.',
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!flex h-[100dvh] max-h-[100dvh] w-full max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[88vh] sm:max-h-[88vh] sm:max-w-4xl sm:rounded-xl">
        <DialogHeader className="shrink-0 border-b px-4 pt-4 pb-3 text-left sm:px-6">
          <div className="flex items-center justify-between gap-2 pr-8">
            <div className="flex items-center gap-2.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle className="text-base font-semibold sm:text-lg">
                    Buku Saku & Panduan Cepat
                  </DialogTitle>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {handbook.length} rumus
                  </Badge>
                </div>
                <DialogDescription className="hidden text-xs sm:block">
                  Cari pakai bahasa Indonesia atau Inggris. Kata yang belum ada bisa diambil dari kamus online.
                </DialogDescription>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1 rounded-lg border bg-muted/40 p-0.5">
              <Button
                type="button"
                variant={viewMode === 'cards' ? 'default' : 'ghost'}
                size="sm"
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={() => setViewMode('cards')}
                aria-label="Tampilan kartu"
              >
                <LayoutGrid className="size-3.5" />
                <span className="hidden sm:inline">Kartu</span>
              </Button>
              <Button
                type="button"
                variant={viewMode === 'compact' ? 'default' : 'ghost'}
                size="sm"
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={() => setViewMode('compact')}
                aria-label="Tampilan daftar cepat"
              >
                <List className="size-3.5" />
                <span className="hidden sm:inline">Daftar Cepat</span>
              </Button>
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-2">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && query.trim() && filteredEntries.length === 0) {
                      handleFetchWordFromInternet();
                    }
                  }}
                  placeholder="Ketik kata, misal: want, karena, bisa"
                  className={`${FIELD_CLASS} h-9 pr-20 pl-9`}
                />
                {query && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="absolute top-1/2 right-1.5 h-7 -translate-y-1/2 gap-1 px-2 text-xs text-muted-foreground"
                    onClick={() => setQuery('')}
                  >
                    <X className="size-3.5" />
                    <span>Reset</span>
                  </Button>
                )}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={importLoading}
                onClick={
                  query.trim() && !hasExactMatch ? handleFetchWordFromInternet : handleSyncBatch
                }
                className="h-9 shrink-0 gap-1.5 px-3 text-xs"
                aria-label={query.trim() && !hasExactMatch ? `Cari "${query.trim()}" di kamus` : 'Tambah 15 kata baru'}
              >
                {importLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Globe className="size-4 sm:hidden" />}
                <span className="hidden sm:inline">
                  {query.trim() && !hasExactMatch
                    ? `Cari "${query.trim()}" di kamus`
                    : 'Tambah 15 kata baru'}
                </span>
              </Button>
            </div>

            {uiConfig.handbookQuickChips.length > 0 && (
              <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                  Cepat:
                </span>
                {uiConfig.handbookQuickChips.map((chip) => {
                  const isActive = query.trim().toLowerCase() === chip.toLowerCase();
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        setSelectedLevel('Semua');
                        setSelectedCategory('Semua');
                        setQuery(isActive ? '' : chip);
                      }}
                      className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors ${
                        isActive
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'bg-muted/50 text-foreground hover:bg-muted'
                      }`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="no-scrollbar -mx-4 flex w-[calc(100%+2rem)] items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:w-auto sm:flex-wrap sm:px-0">
                {uiConfig.handbookLevels.map((lvl) => {
                  const active = selectedLevel === lvl;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setSelectedLevel(lvl)}
                      className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'border-foreground bg-foreground text-background'
                          : 'bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      {lvl === 'Semua' ? 'Semua Level' : lvl}
                    </button>
                  );
                })}

                <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                  <SelectTrigger className="h-7 w-[170px] shrink-0 text-xs">
                    <SelectValue placeholder="Pilih Kategori" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {categories.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {cat === 'Semua' ? 'Semua Kategori' : cat}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <span className="text-[11px] text-muted-foreground">
                Menampilkan {visibleEntries.length} dari {filteredEntries.length} rumus
              </span>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          <div className="flex flex-col gap-3 pb-3">
            {statusNotice && (
              <Alert
                variant={statusNotice.type === 'error' ? 'destructive' : 'default'}
                className={
                  statusNotice.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : ''
                }
              >
                <AlertDescription className="text-xs sm:text-sm">
                  {statusNotice.text}
                </AlertDescription>
              </Alert>
            )}

            {query.trim().length >= 2 && !hasExactMatch && filteredEntries.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed px-3.5 py-2.5 text-xs">
                <span className="text-muted-foreground">
                  Belum ada kartu khusus untuk <strong>"{query.trim()}"</strong>.
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={importLoading}
                  onClick={handleFetchWordFromInternet}
                  className="h-7 text-xs"
                >
                  <span>Ambil dari kamus</span>
                </Button>
              </div>
            )}

            {filteredEntries.length === 0 && curriculumMatches.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed bg-muted/20 px-6 py-10 text-center">
                <p className="text-sm font-semibold text-foreground">
                  "{query}" belum ada di Buku Saku.
                </p>
                <p className="max-w-md text-xs text-muted-foreground">
                  Ambil arti, pengucapan, dan polanya dari kamus online. Hasilnya tersimpan untuk dipakai lagi.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {query.trim().length >= 2 && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={importLoading}
                      onClick={handleFetchWordFromInternet}
                      className="gap-1.5"
                    >
                      {importLoading && <Loader2 className="size-3.5 animate-spin" />}
                      <span>Ambil "{query.trim()}" dari kamus</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      setSelectedLevel('Semua');
                      setSelectedCategory('Semua');
                    }}
                  >
                    Tampilkan semua
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {viewMode === 'compact' ? (
                  <div className="flex flex-col divide-y rounded-2xl border bg-card">
                    {visibleEntries.map((entry) => {
                      const isExpanded = expandedId === entry.id;
                      const firstExample = entry.examples[0];
                      return (
                        <div key={entry.id} className="flex flex-col">
                          <div
                            className="flex cursor-pointer flex-col justify-between gap-2 px-4 py-3 transition-colors hover:bg-muted/40 sm:flex-row sm:items-center"
                            onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded bg-blue-50 px-2 py-0.5 font-mono text-xs font-semibold text-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
                                  {entry.keyword}
                                </span>
                                <span className="text-xs font-semibold text-foreground sm:text-sm">
                                  {entry.meaningId}
                                </span>
                                {entry.level && (
                                  <span className="text-[11px] text-muted-foreground">
                                    • {entry.level}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 font-mono text-xs text-muted-foreground">
                                {entry.quickFormula}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {firstExample && (
                                <SpeakButton text={firstExample.en} speechRate={speechRate} />
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 gap-1 px-2 text-xs"
                              >
                                <span>{isExpanded ? 'Tutup' : 'Detail'}</span>
                                <ChevronDown
                                  className={`size-3.5 transition-transform ${
                                    isExpanded ? 'rotate-180' : ''
                                  }`}
                                />
                              </Button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="border-t bg-muted/20 p-3 sm:p-4">
                              <HandbookCard
                                entry={entry}
                                speechRate={speechRate}
                                onSelectLesson={onSelectLesson}
                                onQuickSearch={(term) => {
                                  setSelectedLevel('Semua');
                                  setSelectedCategory('Semua');
                                  setQuery(term);
                                }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  visibleEntries.map((entry) => (
                    <HandbookCard
                      key={entry.id}
                      entry={entry}
                      speechRate={speechRate}
                      onSelectLesson={onSelectLesson}
                      onQuickSearch={(term) => {
                        setSelectedLevel('Semua');
                        setSelectedCategory('Semua');
                        setQuery(term);
                      }}
                    />
                  ))
                )}

                {remainingCount > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setVisibleCount((c) => c + (viewMode === 'compact' ? 40 : PAGE_SIZE))
                      }
                    >
                      Tampilkan {Math.min(remainingCount, viewMode === 'compact' ? 40 : PAGE_SIZE)}{' '}
                      lagi (sisa {remainingCount})
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setVisibleCount(filteredEntries.length)}
                    >
                      Tampilkan Semua ({filteredEntries.length})
                    </Button>
                  </div>
                )}

                {curriculumMatches.length > 0 && (
                  <div className="mt-2 flex flex-col gap-2.5 rounded-2xl border bg-muted/30 p-4">
                    <div className="text-xs font-semibold text-muted-foreground">
                      Juga muncul di materi & soal ({curriculumMatches.length})
                    </div>
                    <div className="grid gap-2">
                      {curriculumMatches.map((item) => (
                        <div
                          key={item.key}
                          className="flex flex-col justify-between gap-2 rounded-xl border bg-card px-3.5 py-2.5 sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex flex-wrap items-center gap-1.5">
                              <Badge variant="outline" className="text-[10px]">
                                {item.kind}
                              </Badge>
                              <span className="text-[11px] text-muted-foreground">
                                Pertemuan {item.lessonId}
                              </span>
                            </div>
                            <div className="font-mono text-xs font-semibold text-foreground sm:text-sm">
                              {item.enText}
                            </div>
                            <div className="text-xs text-muted-foreground">{item.idText}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <SpeakButton text={item.enText} speechRate={speechRate} />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 gap-1 text-xs"
                              onClick={() =>
                                onSelectLesson(
                                  item.lessonId,
                                  item.kind === 'Soal' ? 'quiz' : 'theory',
                                  item.questionIndex
                                )
                              }
                            >
                              <span>Buka</span>
                              <ArrowUpRight className="size-3.5" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
