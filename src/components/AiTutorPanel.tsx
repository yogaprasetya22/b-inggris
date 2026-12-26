import { CorrectionDiff } from '@/components/CorrectionDiff';
import { useEffect, useRef, useState } from 'react';
import {
  SendHorizontal,
  CheckIcon,
  CopyIcon,
  Loader2,
  PencilIcon,
  PlusIcon,
  Trash2,
  X,
  SparklesIcon,
  Maximize2,
  Minimize2,
  ArrowDown,
  BookOpenText,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from '@/components/ui/message';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Composer } from '@/components/ui/composer';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SpeakButton } from '@/components/SpeakButton';
import { PracticeExercises, isPracticeExample } from '@/components/PracticeExercises';
import type { AiMode } from '@/hooks/useDevEnglishStore.ts';
import { cn } from '@/lib/utils';
import { imagesFromClipboard } from '@/lib/imagePaste.ts';
import type {
  AiContextStyle,
  AiResponseFormat,
  AiThreadExample,
  AiThreadMessage,
  Lesson,
  Question,
  UiConfigBundle,
} from '@/types/dev-english.ts';
import { renderMarkdownToHtml } from '@/utils/dom.ts';

function VerdictBadge({ verdict }: { verdict?: string }) {
  if (verdict === 'BENAR') {
    return <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">BENAR</Badge>;
  }
  if (verdict === 'HAMPIR_BENAR') {
    return <Badge className="bg-amber-500 text-amber-950 hover:bg-amber-500">HAMPIR BENAR</Badge>;
  }
  return <Badge variant="destructive">SALAH</Badge>;
}

function UserCopyButton({ onCopy }: { onCopy: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Salin pesan"
          onClick={() => {
            onCopy();
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{copied ? 'Tersalin' : 'Salin'}</TooltipContent>
    </Tooltip>
  );
}

function CopyReplyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Salin jawaban"
          onClick={handleCopy}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{copied ? 'Tersalin' : 'Salin jawaban'}</TooltipContent>
    </Tooltip>
  );
}

function inferMessageFormat(msg: AiThreadMessage, examples: AiThreadExample[]): Exclude<AiResponseFormat, 'auto'> {
  if (msg.responseFormat) return msg.responseFormat;
  if (msg.meta?.responseFormat) return msg.meta.responseFormat;
  if (examples.some((ex) => ex.wrong)) return 'common_mistakes';
  if (examples.some((ex) => ex.left && ex.aspect)) return 'comparison';
  if (examples.some((ex) => ex.speaker)) return 'mini_dialog';
  if (examples.some((ex) => ex.usage)) return 'vocab_list';
  if (examples.some((ex) => ex.context || ex.reason)) return 'real_cases';
  return 'explanation';
}

function AdaptiveExamplesBlock({
  msg,
  examples,
  speechRate,
  onUseTemplate,
  lessonId,
  questionId,
}: {
  msg: AiThreadMessage;
  examples: AiThreadExample[];
  speechRate: number;
  onUseTemplate: (text: string) => void;
  lessonId: number;
  questionId: string;
}) {
  if (examples.length === 0) return null;
  const format = inferMessageFormat(msg, examples);

  // Soal latihan (atau kalimat dengan ___) bisa langsung dijawab & dinilai
  if (format === 'practice' || examples.every(isPracticeExample)) {
    return (
      <PracticeExercises
        examples={examples}
        storageKey={`${questionId}:${msg.createdAt || msg.text.slice(0, 40)}`}
        lessonId={lessonId}
        questionId={questionId}
        speechRate={speechRate}
      />
    );
  }

  if (format === 'comparison') {
    const leftTitle = msg.meta?.leftTitle || 'Opsi A';
    const rightTitle = msg.meta?.rightTitle || 'Opsi B';
    return (
      <div className="overflow-hidden rounded-lg border border-slate-200/80 bg-white sm:rounded-xl">
        <div className="hidden border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs font-semibold text-slate-950 sm:grid sm:grid-cols-[140px_1fr_1fr] sm:gap-3">
          <span>Aspek</span>
          <span className={CMP_LEFT}>{leftTitle}</span>
          <span className={CMP_RIGHT}>{rightTitle}</span>
        </div>
        <div className="divide-y divide-slate-100">
          {examples.map((ex, idx) => (
            <div key={`cmp-${idx}-${ex.en}`} className="flex flex-col gap-2 px-3 py-3 sm:px-3.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[140px_1fr_1fr] sm:gap-3">
                <div className="text-xs font-semibold text-slate-900/75 sm:text-sm">
                  {ex.aspect || ex.context || `Poin ${idx + 1}`}
                </div>
                <div className="text-sm text-foreground">
                  <span className={cn('mr-1 text-xs font-semibold sm:hidden', CMP_LEFT)}>{leftTitle}:</span>
                  {ex.left || '-'}
                </div>
                <div className="text-sm text-foreground">
                  <span className={cn('mr-1 text-xs font-semibold sm:hidden', CMP_RIGHT)}>{rightTitle}:</span>
                  {ex.right || '-'}
                </div>
              </div>
              {ex.en && (
                <div className="flex flex-col gap-1 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1 leading-relaxed">
                      <span className="font-mono text-sm font-semibold text-foreground">
                        <MarkedSentence text={ex.en} labels={ex.labels} />
                      </span>
                      {ex.id && <span className="ml-2 text-sm text-muted-foreground">— {ex.id}</span>}
                    </div>
                    <SpeakButton text={ex.en} speechRate={speechRate} label="" className="size-8 shrink-0 p-0" />
                  </div>
                  {ex.realCase && (
                    <div className="text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">Case nyata: </span>
                      {ex.realCase}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (format === 'common_mistakes') {
    return (
      <div className="flex flex-col gap-2.5 pt-0.5">
        {examples.map((ex, idx) => (
          <div key={`err-${idx}-${ex.en}`} className="flex flex-col gap-2 rounded-xl border bg-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant="outline" className="text-xs font-semibold">
                {ex.context || `Kesalahan ${idx + 1}`}
              </Badge>
              <SpeakButton text={ex.right || ex.en} speechRate={speechRate} />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-rose-200 bg-rose-50/60 px-3 py-2">
                <div className="text-[11px] font-semibold text-rose-700">Salah</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-rose-950 line-through">
                  {ex.wrong || '-'}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2">
                <div className="text-[11px] font-semibold text-emerald-700">Benar</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-950">
                  {ex.right || ex.en}
                </div>
                {ex.id && <div className="mt-0.5 text-xs text-emerald-900/80">{ex.id}</div>}
              </div>
            </div>
            {ex.reason && <p className="text-sm leading-relaxed text-muted-foreground">{ex.reason}</p>}
          </div>
        ))}
      </div>
    );
  }

  if (format === 'mini_dialog') {
    return (
      <div className="flex flex-col gap-2 rounded-xl border bg-muted/20 p-3.5">
        {examples.map((ex, idx) => (
          <div
            key={`dlg-${idx}-${ex.en}`}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-3.5 py-2.5"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="text-xs font-semibold">
                  {ex.speaker || `Pembicara ${idx + 1}`}
                </Badge>
                {ex.context && (
                  <span className="text-xs text-muted-foreground">{ex.context}</span>
                )}
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-foreground sm:text-base">{ex.en}</div>
              {ex.id && <div className="text-sm text-muted-foreground">{ex.id}</div>}
            </div>
            <SpeakButton text={ex.en} speechRate={speechRate} className="shrink-0" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 pt-0.5">
      {examples.map((ex, exIdx) => (
        <div
          key={`${ex.en}-${exIdx}`}
          className="flex flex-col gap-2 rounded-xl border border-slate-200/90 bg-white px-3.5 py-3 shadow-2xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {ex.context && (
                <Badge
                  variant="outline"
                  className="mb-1.5 border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
                >
                  {ex.context}
                </Badge>
              )}
              <div className="font-mono text-sm font-semibold text-slate-900 sm:text-base">{ex.en}</div>
              {ex.id && <div className="mt-0.5 text-sm text-slate-600">{ex.id}</div>}
              {ex.usage && (
                <div className="mt-1 text-xs text-slate-600 sm:text-sm">
                  Contoh:{' '}
                  <code className="rounded bg-slate-50 px-1.5 py-0.5 font-mono text-slate-900">
                    {ex.usage}
                  </code>
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {(ex.usage || format === 'real_cases') && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                  onClick={() => onUseTemplate(ex.usage || ex.en)}
                >
                  Pakai
                </Button>
              )}
              <SpeakButton text={ex.en} speechRate={speechRate} />
            </div>
          </div>

          {ex.reason && (
            <div className="-mx-3.5 -mb-3 rounded-b-xl border-t border-slate-100/80 bg-slate-50/35 px-3.5 py-2 text-sm leading-relaxed text-slate-700">
              <strong className="text-xs text-slate-900/75">
                Kapan dipakai:{' '}
              </strong>
              {ex.reason}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

interface AiTutorPanelProps {
  lesson: Lesson;
  question: Question;
  questionIndex: number;
  thread: AiThreadMessage[];
  aiMode: AiMode;
  aiExampleCount: string;
  aiResponseFormat: AiResponseFormat;
  aiContextStyle: AiContextStyle;
  aiQuestionText: string;
  aiSentenceText: string;
  aiLoading: boolean;
  /** Pertanyaan yang sedang diproses AI (ditampilkan sebagai bubble) */
  aiPending?: { text: string; mode: string; images: string[] } | null;
  onCancelAi?: () => void;
  aiError: string;
  speechRate: number;
  uiConfig: UiConfigBundle;
  onSetAiMode: (mode: AiMode) => void;
  onSetAiExampleCount: (val: string) => void;
  onSetAiResponseFormat: (val: AiResponseFormat) => void;
  onSetAiContextStyle: (val: AiContextStyle) => void;
  onSetAiQuestionText: (val: string) => void;
  onSetAiSentenceText: (val: string) => void;
  onSubmitAi: (params: {
    mode: AiMode;
    text: string;
    responseFormatOverride?: AiResponseFormat;
    contextStyleOverride?: AiContextStyle;
    exampleCountOverride?: number | null;
    images?: string[];
  }) => void | Promise<void>;
  onUseVerbTemplate: (usage: string) => void;
  onDeleteTurn: (msg: AiThreadMessage, msgIdx: number) => void;
  /** Contekan Cepat, ditampilkan di kanan saat layar penuh */
  cheatSheet?: React.ReactNode;
}

export function AiTutorPanel({
  lesson,
  question,
  questionIndex,
  thread,
  aiMode,
  aiExampleCount,
  aiResponseFormat,
  aiContextStyle,
  aiQuestionText,
  aiSentenceText,
  aiLoading,
  aiPending,
  onCancelAi,
  aiError,
  speechRate,
  uiConfig,
  onSetAiMode,
  onSetAiExampleCount,
  onSetAiResponseFormat,
  onSetAiContextStyle,
  onSetAiQuestionText,
  onSetAiSentenceText,
  onSubmitAi,
  onUseVerbTemplate,
  onDeleteTurn,
  cheatSheet,
}: AiTutorPanelProps) {
  const streamRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const isCheckMode = aiMode === 'check_sentence';
  const currentDraft = isCheckMode ? aiSentenceText : aiQuestionText;

  // Desktop: chat punya kotak scroll sendiri → gulir ke pesan terbaru.
  // HP: chat ikut scroll halaman (satu scroll saja), jadi jangan menarik halaman.
  const [fullscreen, setFullscreen] = useState(false);
  /** Layar penuh: tombol ↓ muncul kalau sudah scroll jauh dari pesan terbaru */
  const [showScrollDown, setShowScrollDown] = useState(false);
  /** Layar penuh ala Gemini: chip & petunjuk hanya tampil saat berada di paling bawah chat */
  const [atBottom, setAtBottom] = useState(true);
  const compact = fullscreen && !atBottom;
  /** HP: di layar penuh, contekan ditampilkan bergantian dengan chat */
  const [showCheatMobile, setShowCheatMobile] = useState(false);
  /** Desktop: panel contekan di kanan bisa ditutup seperti panel samping aplikasi chat */
  const [cheatOpenDesktop, setCheatOpenDesktop] = useState(true);

  // Layar penuh: kunci scroll halaman di belakang, Esc untuk keluar
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [fullscreen]);

  useEffect(() => {
    const el = streamRef.current;
    if (el && getComputedStyle(el).overflowY === 'auto') {
      el.scrollTop = el.scrollHeight;
    }
    setShowScrollDown(false);
    setAtBottom(true);
  }, [thread.length, aiLoading, question.id, fullscreen]);

  const [attachments, setAttachments] = useState<string[]>([]);
  const [pasteError, setPasteError] = useState('');

  async function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const hasImage = Array.from(e.clipboardData?.items || []).some((i) => i.type.startsWith('image/'));
    if (!hasImage) return; // teks biasa: biarkan browser menempel seperti biasa
    e.preventDefault();
    setPasteError('');
    try {
      const imgs = await imagesFromClipboard(e);
      setAttachments((prev) => [...prev, ...imgs].slice(0, 3));
      if (attachments.length + imgs.length > 3) setPasteError('Maksimal 3 gambar per pesan');
    } catch (err) {
      setPasteError((err as Error).message);
    }
  }

  async function handleSend() {
    if (aiLoading || (!currentDraft.trim() && attachments.length === 0)) return;
    const images = attachments;
    setAttachments([]);
    await onSubmitAi({ mode: aiMode, text: currentDraft, images });
  }

  function handleCopyUserMessage(msg: AiThreadMessage) {
    void navigator.clipboard.writeText(msg.text).catch(() => {});
  }

  function handleEditUserMessage(msg: AiThreadMessage, msgIdx: number) {
    const targetMode: AiMode = msg.mode === 'check_sentence' ? 'check_sentence' : 'qa';
    onSetAiMode(targetMode);
    if (targetMode === 'check_sentence') {
      onSetAiSentenceText(msg.text);
    } else {
      onSetAiQuestionText(msg.text);
    }
    onDeleteTurn(msg, msgIdx);
    textareaRef.current?.focus();
  }

  function handleUseTemplateAndFocus(text: string) {
    onUseVerbTemplate(text);
    textareaRef.current?.focus();
  }

  return (
    <Card
      id="tutor-panel"
      className={cn(
        'gap-0 border-border bg-card py-0',
        fullscreen
          ? 'fixed inset-0 z-50 m-0 h-[100dvh] rounded-none ring-0'
          : 'mt-6 scroll-mt-4 -mx-4 rounded-none border-y shadow-xs ring-0 sm:mx-0 sm:rounded-xl sm:border-y-0 sm:ring-1'
      )}
      role={fullscreen ? 'dialog' : undefined}
      aria-modal={fullscreen || undefined}
      aria-label={fullscreen ? 'Tutor Pribadi layar penuh' : undefined}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-2 border-b px-4',
          fullscreen ? 'h-12 shrink-0 bg-card' : 'bg-muted/40 py-2.5'
        )}
      >
        <div className="flex items-center gap-2">
          <span className="flex size-5 items-center justify-center rounded-md bg-primary font-mono text-[10px] font-semibold text-primary-foreground">
            AI
          </span>
          <span className="text-xs font-semibold text-foreground sm:text-sm">Tutor Pribadi</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            Pertemuan {lesson.id}, Soal {questionIndex + 1}
          </span>
          {fullscreen && cheatSheet && (
            <>
              <Button
                type="button"
                variant={showCheatMobile ? 'secondary' : 'ghost'}
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs lg:hidden"
                onClick={() => setShowCheatMobile((v) => !v)}
                aria-pressed={showCheatMobile}
              >
                <BookOpenText className="size-4" />
                {showCheatMobile ? 'Chat' : 'Contekan'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="hidden lg:inline-flex"
                onClick={() => setCheatOpenDesktop((v) => !v)}
                aria-pressed={cheatOpenDesktop}
                aria-label={cheatOpenDesktop ? 'Tutup Contekan Cepat' : 'Buka Contekan Cepat'}
                title={cheatOpenDesktop ? 'Tutup Contekan Cepat' : 'Buka Contekan Cepat'}
              >
                {cheatOpenDesktop ? <PanelRightClose /> : <PanelRightOpen />}
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              setFullscreen((f) => !f);
              setShowCheatMobile(false);
            }}
            aria-label={fullscreen ? 'Keluar dari layar penuh' : 'Layar penuh'}
            title={fullscreen ? 'Keluar dari layar penuh (Esc)' : 'Layar penuh'}
          >
            {fullscreen ? <Minimize2 /> : <Maximize2 />}
          </Button>
        </div>
      </div>

      <div className={cn(fullscreen && 'flex min-h-0 flex-1')}>
      <CardContent
        className={cn(
          'flex flex-col',
          // Layar penuh ala aplikasi chat: satu area scroll, kolom tanya mengambang di bawah
          fullscreen ? 'relative min-h-0 min-w-0 w-full flex-1 gap-0 p-0' : 'gap-3.5 p-4',
          fullscreen && showCheatMobile && 'max-lg:hidden'
        )}
      >
        {thread.length === 0 && !aiLoading ? (
          fullscreen ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="text-2xl font-medium text-foreground sm:text-3xl">
                Mau belajar apa di Soal {questionIndex + 1}?
              </div>
              <div className="mt-2 max-w-md text-sm text-muted-foreground">
                Tanya pola kalimat, minta soal latihan, atau uji 1 kalimat buatanmu
              </div>
            </div>
          ) : (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-muted/20 px-4 py-6 text-center sm:min-h-[180px] sm:py-8">
            <div className="text-sm font-medium text-foreground sm:text-base">
              Tanya apa saja tentang soal ini atau uji 1 kalimat
            </div>
            <div className="mt-1 text-xs text-muted-foreground sm:text-sm">
              Jawaban fokus ke Soal {questionIndex + 1} dan tersimpan otomatis ke database.
            </div>
          </div>
          )
        ) : (
          // Layar penuh: area chat punya scroll sendiri; tombol ↓ menempel di bawahnya
          <div className={cn(fullscreen ? 'relative flex min-h-0 flex-1 flex-col' : 'contents')}>
          <div
            ref={streamRef}
            onScroll={(e) => {
              if (!fullscreen) return;
              const el = e.currentTarget;
              const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
              setShowScrollDown(dist > 160);
              // Ambang berbeda (histeresis) supaya status tidak bolak-balik di perbatasan
              setAtBottom((prev) => (prev ? dist <= 96 : dist <= 24));
            }}
            className={cn(
              'overflow-x-hidden',
              fullscreen
                ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain'
                : 'sm:min-h-[340px] sm:max-h-[82vh] sm:overflow-y-auto sm:rounded-xl sm:border sm:bg-background sm:p-5'
            )}
          >
            <MessageGroup className={cn('gap-5', fullscreen && 'mx-auto w-full max-w-5xl px-4 pt-6 pb-60 sm:px-6')}>
              {thread.map((msg, idx) => {
                if (msg.role === 'user') {
                  return (
                    <Message key={`u-${idx}`} align="end">
                      <MessageContent className="gap-1">
                        <Bubble align="end" variant="tinted">
                          <BubbleContent className="border-primary/20 bg-accent px-4 py-2.5 text-sm text-foreground sm:text-base">
                            {msg.mode === 'check_sentence' && (
                              <Badge variant="secondary" className="mb-1.5 block w-fit text-[11px]">
                                Uji Kalimat
                              </Badge>
                            )}
                            {msg.images && msg.images.length > 0 && (
                              <div className="mb-2 flex flex-wrap justify-end gap-2">
                                {msg.images.map((src, i) => (
                                  <a key={i} href={src} target="_blank" rel="noreferrer">
                                    <img
                                      src={src}
                                      alt={`Gambar ${i + 1} dari pesanmu`}
                                      className="max-h-48 max-w-full rounded-lg border object-contain"
                                    />
                                  </a>
                                ))}
                              </div>
                            )}
                            <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>
                          </BubbleContent>
                        </Bubble>
                        <MessageFooter className="justify-end gap-0.5 px-0">
                          <UserCopyButton onCopy={() => handleCopyUserMessage(msg)} />
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Hapus pesan ini beserta jawabannya"
                                disabled={aiLoading}
                                onClick={() => {
                                  if (window.confirm('Hapus pesan ini beserta jawaban tutornya?')) onDeleteTurn(msg, idx);
                                }}
                              >
                                <Trash2 />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Hapus</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Edit dan hapus pesan ini"
                                disabled={aiLoading}
                                onClick={() => handleEditUserMessage(msg, idx)}
                              >
                                <PencilIcon />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Edit (pesan lama dihapus)</TooltipContent>
                          </Tooltip>
                        </MessageFooter>
                      </MessageContent>
                    </Message>
                  );
                }

                if (msg.evaluation) {
                  const evalCopyText = [
                    msg.evaluation.reply || '',
                    msg.evaluation.correction ? `Perbaikan: ${msg.evaluation.correction}` : '',
                    msg.evaluation.naturalTip ? `Case Nyata: ${msg.evaluation.naturalTip}` : '',
                  ]
                    .filter(Boolean)
                    .join('\n');

                  return (
                    <Message key={`a-${idx}`}>
                      <MessageContent className="gap-2.5">
                        <MessageHeader className="gap-2 px-0">
                          <span className="font-mono text-xs font-semibold text-foreground">
                            Antigravity AI
                          </span>
                          <VerdictBadge verdict={msg.evaluation.verdict || 'SALAH'} />
                        </MessageHeader>

                        <div
                          className="text-sm leading-relaxed text-foreground sm:text-base"
                          dangerouslySetInnerHTML={{ __html: renderMarkdownToHtml(msg.evaluation.reply) }}
                        />

                        {msg.evaluation.correction && thread[idx - 1]?.role === 'user' && (
                          <CorrectionDiff answer={thread[idx - 1].text} correction={msg.evaluation.correction} />
                        )}
                        {msg.evaluation.correction && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5">
                            <div className="text-sm sm:text-base">
                              <strong>Perbaikan:</strong>{' '}
                              <code className="font-mono font-semibold text-foreground">
                                {msg.evaluation.correction}
                              </code>
                            </div>
                            <SpeakButton text={msg.evaluation.correction} speechRate={speechRate} />
                          </div>
                        )}

                        {msg.evaluation.naturalTip && (
                          <div className="text-sm text-muted-foreground">
                            <strong>Case Nyata:</strong>
                            <div
                              className="mt-0.5"
                              dangerouslySetInnerHTML={{
                                __html: renderMarkdownToHtml(msg.evaluation.naturalTip),
                              }}
                            />
                          </div>
                        )}

                        <MessageFooter className="px-0">
                          <CopyReplyButton text={evalCopyText} />
                        </MessageFooter>
                      </MessageContent>
                    </Message>
                  );
                }

                const msgExamples =
                  Array.isArray(msg.examples) && msg.examples.length > 0
                    ? msg.examples
                    : msg.exampleEn
                    ? [{ en: msg.exampleEn, id: msg.exampleId || '' }]
                    : [];

                const inferredFormat = inferMessageFormat(msg, msgExamples);
                const qaCopyText = [
                  msg.text,
                  ...msgExamples.map((ex) =>
                    [ex.context ? `[${ex.context}]` : '', ex.en, ex.id ? `— ${ex.id}` : '', ex.reason || '']
                      .filter(Boolean)
                      .join(' ')
                  ),
                ]
                  .filter(Boolean)
                  .join('\n');

                return (
                  <Message key={`a-${idx}`}>
                    <MessageContent className="gap-2.5">
                      <MessageHeader className="gap-2 px-0">
                        <span className="text-xs font-semibold text-foreground">
                          Tutor AI
                        </span>
                        {inferredFormat !== 'explanation' && (
                          <Badge variant="outline" className="text-[11px] font-semibold">
                            {uiConfig.aiFormatLabels?.[inferredFormat] || inferredFormat}
                          </Badge>
                        )}
                      </MessageHeader>

                      <div
                        className="text-sm leading-relaxed text-foreground sm:text-base"
                        dangerouslySetInnerHTML={{ __html: renderMarkdownToHtml(msg.text) }}
                      />

                      <AdaptiveExamplesBlock
                        msg={msg}
                        examples={msgExamples}
                        speechRate={speechRate}
                        onUseTemplate={handleUseTemplateAndFocus}
                        lessonId={lesson.id}
                        questionId={question.id}
                      />

                      <MessageFooter className="flex-wrap gap-1 px-0 pt-1">
                        <CopyReplyButton text={qaCopyText} />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={aiLoading}
                          className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() =>
                            onSubmitAi({
                              mode: 'qa',
                              text: 'Berikan 3 contoh lain yang berbeda dari contoh sebelumnya beserta situasi nyatanya.',
                              responseFormatOverride:
                                inferredFormat === 'vocab_list' ? 'vocab_list' : 'real_cases',
                              exampleCountOverride: 3,
                            })
                          }
                        >
                          <PlusIcon className="size-3.5" />
                          <span>Tambah contoh</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={aiLoading}
                          className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                          onClick={() =>
                            onSubmitAi({
                              mode: 'qa',
                              text: 'Jelaskan ulang poin di atas dengan bahasa yang jauh lebih sederhana untuk pemula.',
                              responseFormatOverride: 'explanation',
                              exampleCountOverride: 2,
                            })
                          }
                        >
                          <SparklesIcon className="size-3.5" />
                          <span>Lebih sederhana</span>
                        </Button>
                        {msgExamples[0] && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={aiLoading}
                            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                            onClick={() =>
                              handleUseTemplateAndFocus(msgExamples[0].usage || msgExamples[0].en)
                            }
                          >
                            Praktikkan di Uji Kalimat
                          </Button>
                        )}
                      </MessageFooter>
                    </MessageContent>
                  </Message>
                );
              })}

              {aiLoading && aiPending && (
                <Message align="end">
                  <MessageContent className="gap-1">
                    <Bubble align="end" variant="tinted">
                      <BubbleContent className="border-primary/20 bg-accent px-4 py-2.5 text-sm text-foreground sm:text-base">
                        {aiPending.mode === 'check_sentence' && (
                          <Badge variant="secondary" className="mb-1.5 block w-fit text-[11px]">
                            Uji Kalimat
                          </Badge>
                        )}
                        {aiPending.images.length > 0 && (
                          <div className="mb-2 flex flex-wrap justify-end gap-2">
                            {aiPending.images.map((src, i) => (
                              <img key={i} src={src} alt={`Gambar ${i + 1}`} className="max-h-48 rounded-lg border object-contain" />
                            ))}
                          </div>
                        )}
                        <div className="whitespace-pre-wrap leading-relaxed">{aiPending.text}</div>
                      </BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
              )}

              {aiLoading && (
                <Message>
                  <MessageContent className="gap-1.5">
                    <MessageHeader className="px-0">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        Antigravity AI
                      </span>
                    </MessageHeader>
                    <Bubble variant="muted">
                      <BubbleContent className="flex items-center gap-2 px-3.5 py-2 text-sm text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" />
                        <span>Antigravity AI sedang berpikir...</span>
                        {onCancelAi && (
                          <button
                            type="button"
                            onClick={onCancelAi}
                            className="ml-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-foreground underline-offset-2 hover:underline"
                          >
                            Batalkan
                          </button>
                        )}
                      </BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
              )}
            </MessageGroup>
          </div>
          {fullscreen && showScrollDown && (
            <button
              type="button"
              onClick={() => streamRef.current?.scrollTo({ top: streamRef.current.scrollHeight, behavior: 'smooth' })}
              aria-label="Ke pesan terbaru"
              title="Ke pesan terbaru"
              className="absolute bottom-28 left-1/2 z-20 flex size-9 -translate-x-1/2 items-center justify-center rounded-full border bg-card text-foreground shadow-md transition-colors hover:bg-muted"
            >
              <ArrowDown className="size-4" />
            </button>
          )}
          </div>
        )}

        {aiError && (
          <Alert variant="destructive" className={cn(fullscreen && 'mx-auto mb-2 w-[calc(100%-2rem)] max-w-5xl')}>
            <AlertDescription>{aiError}</AlertDescription>
          </Alert>
        )}

        <div
          className={cn(
            'flex flex-col gap-2.5',
            // Layar penuh: bilah bawah MENGAMBANG di atas chat, jadi muncul/hilangnya chip
            // tidak mengubah tinggi area chat (penyebab layar bergetar)
            fullscreen &&
              'absolute inset-x-0 bottom-0 z-10 mx-auto w-full max-w-5xl bg-gradient-to-t from-card from-70% to-transparent px-4 pt-6 pb-3 sm:px-6 sm:pb-4'
          )}
        >
          {/* Chip: disembunyikan saat scroll ke atas di layar penuh, supaya isi chat terlihat jelas */}
          {compact ? null : !isCheckMode ? (
            <div
              className={cn(
                'no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4',
                // Layar penuh: satu baris yang bisa digeser, seperti saran di aplikasi chat
                // Selalu satu baris yang bisa digeser (HP, desktop, dan layar penuh)
                'sm:mx-0 sm:px-0'
              )}
            >
              {uiConfig.aiQuickChips.map((chip) => (
                <Button
                  key={chip.label}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={aiLoading}
                  className="h-auto shrink-0 rounded-full bg-background px-3 py-1.5 text-xs whitespace-nowrap text-foreground hover:bg-muted sm:text-sm"
                  onClick={() =>
                    onSubmitAi({
                      mode: 'qa',
                      text: chip.prompt,
                      responseFormatOverride: chip.format,
                    })
                  }
                >
                  {chip.label}
                </Button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Tulis <strong>1 kalimat Bahasa Inggris</strong> mengikuti pola soal ini. Tutor AI akan menilai{' '}
              <strong>BENAR / SALAH</strong> dan memberi koreksinya.
            </p>
          )}

          <Composer
            ref={textareaRef}
            onPaste={handlePaste}
            disabled={aiLoading}
            loading={aiLoading}
            onCancel={onCancelAi}
            allowEmpty={attachments.length > 0}
            value={currentDraft}
            placeholder={
              isCheckMode
                ? 'Tulis 1 kalimat buatanmu, misal: We are ready to learn'
                : `Tanya apa saja tentang Soal ${questionIndex + 1}`
            }
            onValueChange={(v) => (isCheckMode ? onSetAiSentenceText(v) : onSetAiQuestionText(v))}
            onSubmit={handleSend}
            submitLabel={isCheckMode ? 'Cek benar/salah' : 'Kirim pertanyaan'}
            top={
              <>
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((src, i) => (
                    <div key={i} className="relative">
                      <img src={src} alt={`Lampiran ${i + 1}`} className="h-16 w-auto rounded-md border object-cover" />
                      <button
                        type="button"
                        aria-label={`Hapus lampiran ${i + 1}`}
                        onClick={() => setAttachments((prev) => prev.filter((_, j) => j !== i))}
                        className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-xs hover:text-foreground"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
                {pasteError && <p className="text-xs text-destructive">{pasteError}</p>}
              </>
            }
            tools={
              <>
                <div className="inline-flex shrink-0 rounded-full bg-muted/60 p-0.5" role="group" aria-label="Mode Tutor AI">
                  <button
                    type="button"
                    onClick={() => onSetAiMode('qa')}
                    className={cn(
                      'rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors',
                      !isCheckMode ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Tanya
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetAiMode('check_sentence')}
                    className={cn(
                      'rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors',
                      isCheckMode ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    Uji kalimat
                  </button>
                </div>
                {!isCheckMode && (
                  <>
                    <Select
                      value={aiResponseFormat}
                      onValueChange={(val) => onSetAiResponseFormat(val as AiResponseFormat)}
                    >
                      <SelectTrigger className="h-7 shrink-0 rounded-full border-0 bg-muted/60 px-2.5 text-xs shadow-none">
                        <SelectValue placeholder="Format" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {uiConfig.aiFormatOptions.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>

                    <Select
                      value={aiContextStyle}
                      onValueChange={(val) => onSetAiContextStyle(val as AiContextStyle)}
                    >
                      <SelectTrigger className="h-7 shrink-0 rounded-full border-0 bg-muted/60 px-2.5 text-xs shadow-none">
                        <SelectValue placeholder="Konteks" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {uiConfig.aiContextOptions.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>

                    <Select value={aiExampleCount} onValueChange={onSetAiExampleCount}>
                      <SelectTrigger className="h-7 shrink-0 rounded-full border-0 bg-muted/60 px-2.5 text-xs shadow-none">
                        <SelectValue placeholder="Jumlah Contoh" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {uiConfig.aiExampleCounts.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </>
                )}

              </>
            }
          />
          {!compact && (
            <p className="hidden text-xs text-muted-foreground sm:block">
              Enter kirim · Shift+Enter baris baru · Ctrl+V tempel gambar
            </p>
          )}
        </div>
      </CardContent>
      {fullscreen && cheatSheet && (
        <aside
          aria-label="Contekan Cepat"
          className={cn(
            'min-h-0 shrink-0 overflow-y-auto overscroll-contain border-l bg-muted/30 p-4',
            // Desktop: selalu di kanan. HP: menggantikan chat saat tombol Contekan aktif
            showCheatMobile ? 'w-full lg:w-80' : 'hidden w-80',
            !showCheatMobile && cheatOpenDesktop && 'lg:block',
            showCheatMobile && !cheatOpenDesktop && 'lg:hidden'
          )}
        >
          <div className="mb-3">
            <div className="text-sm font-semibold">Contekan Cepat</div>
            <div className="text-xs text-muted-foreground">Ketuk kata untuk tahu kapan &amp; kenapa dipakai</div>
          </div>
          {cheatSheet}
        </aside>
      )}
      </div>
    </Card>
  );
}

const CMP_LEFT = 'text-sky-700';
const CMP_RIGHT = 'text-amber-700';

/** "Subject: I · Object: the bug" -> frasa kiri & kanan (abaikan "tidak ada"). */
function parseCmpLabels(labels?: string): [string[], string[]] {
  const sides = (labels || '').split('·').map((part) => {
    const i = part.lastIndexOf(':');
    const phrase = (i >= 0 ? part.slice(i + 1) : '').trim().replace(/^["']|["']$/g, '');
    return phrase && !/^tidak ada|^-$/i.test(phrase) ? [phrase] : [];
  });
  return [sides[0] || [], sides[1] || []];
}

/** Kalimat contoh dengan kata kunci diwarnai sesuai kolom perbandingan. */
function MarkedSentence({ text, labels }: { text: string; labels?: string }) {
  const [left, right] = parseCmpLabels(labels);
  const marks = [...left.map((p) => ({ p, cls: CMP_LEFT })), ...right.map((p) => ({ p, cls: CMP_RIGHT }))]
    .map((m) => ({ ...m, at: text.toLowerCase().indexOf(m.p.toLowerCase()) }))
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at);
  const out: React.ReactNode[] = [];
  let pos = 0;
  for (const m of marks) {
    if (m.at < pos) continue;
    out.push(text.slice(pos, m.at));
    out.push(
      <mark key={m.at} className={cn('rounded bg-transparent underline decoration-2 underline-offset-4', m.cls)}>
        {text.slice(m.at, m.at + m.p.length)}
      </mark>,
    );
    pos = m.at + m.p.length;
  }
  out.push(text.slice(pos));
  return <>{out}</>;
}
