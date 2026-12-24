import { appendPhrase, PhraseBank } from '@/components/PhraseBank';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Loader2, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Composer } from '@/components/ui/composer';
import { AiTutorPanel } from '@/components/AiTutorPanel';
import { QuizFeedback } from '@/components/QuizFeedback';
import type { AiMode } from '@/hooks/useDevEnglishStore.ts';
import { cn } from '@/lib/utils';
import type {
  AiContextStyle,
  AiResponseFormat,
  AiThreadMessage,
  GradeResult,
  Lesson,
  LessonProgress,
  ProgressState,
  Question,
  RealCaseExample,
  UiConfigBundle,
} from '@/types/dev-english.ts';

interface QuizTabProps {
  nextLessonId: number | null;
  aiGrading: Record<string, 'pending' | 'done' | 'error'>;
  onRequestNewSet: (lessonId: number) => Promise<void>;
  lesson: Lesson;
  questions: Question[];
  question: Question;
  questionIndex: number;
  lessonProgress?: LessonProgress;
  progress: ProgressState;
  speechRate: number;
  selectedMcq: string;
  legoSelectedIndices: number[];
  typingText: string;
  lastFeedback: GradeResult | null;
  currentUserAnswer: string;
  aiMode: AiMode;
  aiExampleCount: string;
  aiResponseFormat: AiResponseFormat;
  aiContextStyle: AiContextStyle;
  aiQuestionText: string;
  aiSentenceText: string;
  aiLoading: boolean;
  aiPending?: { text: string; mode: string; images: string[] } | null;
  onCancelAi?: () => void;
  aiExamplesLoading: boolean;
  aiExampleAskTarget: string;
  aiExampleDrafts: Record<string, string>;
  aiError: string;
  uiConfig: UiConfigBundle;
  onSelectQuestionIndex: (idx: number) => void;
  onSelectMcq: (opt: string) => void;
  onToggleLegoWord: (bankIdx: number) => void;
  onRemoveLegoOrder: (orderIdx: number) => void;
  onClearLego: () => void;
  onSetTypingText: (val: string) => void;
  onCheckAnswer: () => void;
  onNextLesson: () => void;
  onOpenReport: () => void;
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
  }) => void;
  onGenerateMoreExamples: () => void;
  onAskAboutExample: (item: RealCaseExample) => void;
  onSetExampleDraft: (key: string, val: string) => void;
  onUseVerbTemplate: (usage: string) => void;
  onDeleteAiTurn: (msg: AiThreadMessage, msgIdx: number) => void;
  /** Contekan Cepat untuk layar penuh Tutor Pribadi */
  cheatSheet?: React.ReactNode;
}

export function QuizTab({
  nextLessonId,
  aiGrading,
  onRequestNewSet,
  lesson,
  questions,
  question,
  questionIndex,
  lessonProgress,
  progress,
  speechRate,
  selectedMcq,
  legoSelectedIndices,
  typingText,
  lastFeedback,
  currentUserAnswer,
  aiMode,
  aiExampleCount,
  aiResponseFormat,
  aiContextStyle,
  aiQuestionText,
  aiSentenceText,
  aiLoading,
  aiPending,
  onCancelAi,
  aiExamplesLoading,
  aiExampleAskTarget,
  aiExampleDrafts,
  aiError,
  uiConfig,
  onSelectQuestionIndex,
  onSelectMcq,
  onToggleLegoWord,
  onRemoveLegoOrder,
  onClearLego,
  onSetTypingText,
  onCheckAnswer,
  onNextLesson,
  onOpenReport,
  onSetAiMode,
  onSetAiExampleCount,
  onSetAiResponseFormat,
  onSetAiContextStyle,
  onSetAiQuestionText,
  onSetAiSentenceText,
  onSubmitAi,
  onGenerateMoreExamples,
  onAskAboutExample,
  onSetExampleDraft,
  onUseVerbTemplate,
  onDeleteAiTurn,
  cheatSheet,
}: QuizTabProps) {
  const isLast = questionIndex === questions.length - 1;
  const hasNextLesson = nextLessonId != null;
  const thread = progress.aiThreads?.[question.id] || [];

  const answeredCount = questions.filter((q) => lessonProgress?.answers?.[q.id]).length;
  const correctCount = questions.filter((q) => lessonProgress?.answers?.[q.id]?.passed).length;
  const gradingCount = questions.filter((q) => aiGrading[q.id] === 'pending').length;
  const allAnswered = questions.length > 0 && answeredCount === questions.length;
  const scorePct = questions.length ? Math.round((correctCount / questions.length) * 100) : 0;
  const lessonPassed = Boolean(lesson.passed) || (allAnswered && gradingCount === 0 && scorePct >= PASS_PERCENT);
  const firstWrongIdx = questions.findIndex((q) => lessonProgress?.answers?.[q.id] && !lessonProgress.answers[q.id].passed);
  const [newSetLoading, setNewSetLoading] = useState(false);
  const [submitCount, setSubmitCount] = useState(0);
  const feedbackRef = useRef<HTMLDivElement>(null);
  // Setelah kirim, gulir ke hasil penilaian
  useEffect(() => {
    if (!submitCount) return;
    const t = setTimeout(() => feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    return () => clearTimeout(t);
  }, [submitCount]);
  const [newSetError, setNewSetError] = useState('');

  const answerInputRef = useRef<HTMLTextAreaElement>(null);
  /** Kolom tersembunyi untuk membuka keyboard HP selama ketukan jari (lihat focusForQuestion) */
  const keyboardPrimerRef = useRef<HTMLInputElement>(null);

  /**
   * HP (terutama iPhone) hanya membuka keyboard kalau fokus terjadi langsung di dalam ketukan.
   * Jadi saat pindah ke soal ketik, fokus dipasang SEKARANG: ke kolom jawaban kalau sudah ada,
   * atau ke kolom tersembunyi, lalu efek di bawah memindahkannya ke kolom jawaban soal baru.
   */
  const focusForQuestion = (target: Question | undefined) => {
    if (!target || (target.type !== 'typing' && target.type !== 'challenge')) return;
    (answerInputRef.current || keyboardPrimerRef.current)?.focus({ preventScroll: true });
  };

  const goNext = () => {
    if (!isLast) {
      focusForQuestion(questions[questionIndex + 1]);
      onSelectQuestionIndex(questionIndex + 1);
    } else if (hasNextLesson) onNextLesson();
    else onOpenReport();
  };
  const goPrev = () => {
    if (questionIndex > 0) {
      focusForQuestion(questions[questionIndex - 1]);
      onSelectQuestionIndex(questionIndex - 1);
    }
  };

  const isTypingQuestion = question.type === 'typing' || question.type === 'challenge';

  // Fokus otomatis ke kolom jawaban tiap pindah soal ketik
  useEffect(() => {
    if (isTypingQuestion) answerInputRef.current?.focus();
  }, [question.id, isTypingQuestion]);

  // Latest handlers in a ref so the key listener is registered once
  // Sudah diperiksa dan jawaban belum diubah → Enter berikutnya berarti "lanjut"
  const savedAnswer = lessonProgress?.answers?.[question.id];
  const checkedAndUnchanged = Boolean(savedAnswer) && savedAnswer?.userAnswer === currentUserAnswer;
  const keyState = { goNext, goPrev, onCheckAnswer, onClearLego, onRemoveLegoOrder, onToggleLegoWord, onSelectMcq, question, legoSelectedIndices, checkedAndUnchanged };
  const keyActions = useRef(keyState);
  keyActions.current = keyState;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.altKey || e.metaKey) return;
      const a = keyActions.current;
      const t = e.target as HTMLElement | null;
      const editing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (document.querySelector('[role="dialog"]')) return;

      if (e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        a.onCheckAnswer();
        return;
      }
      if (editing) {
        // Esc keluar dari kolom jawaban supaya ← → bisa dipakai lagi
        if (e.key === 'Escape' && t === answerInputRef.current) {
          e.preventDefault();
          t.blur();
        }
        return;
      }
      if (e.ctrlKey) return;

      if ((e.key === '/' || e.key.toLowerCase() === 'i') && answerInputRef.current) {
        e.preventDefault();
        answerInputRef.current.focus();
        return;
      }

      if (e.key === 'Enter' && !(t && t.tagName === 'BUTTON')) {
        e.preventDefault();
        // Enter periksa → Enter lagi lanjut. Soal ketik yang belum dijawab: Enter masuk ke kolom.
        if (a.checkedAndUnchanged) a.goNext();
        else if (answerInputRef.current) answerInputRef.current.focus();
        else a.onCheckAnswer();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        a.goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        a.goPrev();
      } else if (a.question.type === 'lego' && (e.key === 'Escape' || e.key.toLowerCase() === 'r')) {
        e.preventDefault();
        a.onClearLego();
      } else if (a.question.type === 'lego' && e.key === 'Backspace' && a.legoSelectedIndices.length) {
        e.preventDefault();
        a.onRemoveLegoOrder(a.legoSelectedIndices.length - 1);
      } else if (/^[1-9]$/.test(e.key)) {
        const i = Number(e.key) - 1;
        if (a.question.type === 'lego') {
          if (a.question.words?.[i] !== undefined && !a.legoSelectedIndices.includes(i)) a.onToggleLegoWord(i);
        } else if (a.question.type === 'mcq') {
          const opt = a.question.options?.[i];
          if (opt) a.onSelectMcq(opt);
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <input
        ref={keyboardPrimerRef}
        type="text"
        aria-hidden="true"
        tabIndex={-1}
        autoComplete="off"
        className="pointer-events-none fixed top-0 left-0 size-px opacity-0"
      />
      {lesson.storyArc && (
        <div className="rounded-xl border border-primary/20 bg-accent/60 px-4 py-2.5 text-sm text-foreground">
          <span className="font-semibold text-primary">Konteks cerita:</span> {lesson.storyArc}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm sm:text-base">
          <strong>
            Soal {questionIndex + 1} dari {questions.length}
          </strong>
          <Badge variant="secondary" className="font-mono text-xs">
            Skor {lessonProgress?.score || 0}/{questions.length}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {questions.map((item, idx) => {
            const saved = lessonProgress?.answers?.[item.id];
            const isCurrent = idx === questionIndex;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectQuestionIndex(idx)}
                className={cn(
                  'flex size-7 items-center justify-center rounded-lg border font-mono text-xs font-semibold transition-[color,background-color,border-color,box-shadow] sm:size-8',
                  isCurrent && 'ring-2 ring-primary ring-offset-1',
                  saved
                    ? saved.passed
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-rose-500 bg-rose-50 text-rose-800'
                    : 'border-border bg-card text-foreground hover:bg-muted'
                )}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>

      {allAnswered && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-5 py-4">
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">
              {gradingCount > 0
                ? `AI masih menilai ${gradingCount} jawaban`
                : lessonPassed
                ? nextLessonId != null
                  ? `Lulus. Pertemuan ${nextLessonId} sudah terbuka`
                  : 'Lulus. Semua pertemuan selesai'
                : `Belum lulus, butuh minimal ${PASS_PERCENT}%`}
            </div>
            <div className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
              {correctCount}/{questions.length} benar · {scorePct}%
              {lesson.attempt && lesson.attempt > 1 ? ` · percobaan ${lesson.attempt}` : ''}
            </div>
            {newSetLoading && (
              <div className="mt-1 text-xs text-muted-foreground">
                Biasanya 20–40 detik. Soal lama dan nilainya tetap tersimpan di rapor
              </div>
            )}
            {newSetError && <div className="mt-1 text-xs text-destructive">{newSetError}</div>}
          </div>
          <div className="flex flex-wrap gap-2">
            {!lessonPassed && gradingCount === 0 && firstWrongIdx >= 0 && (
              <Button type="button" variant="outline" onClick={() => onSelectQuestionIndex(firstWrongIdx)}>
                Ulangi yang salah
              </Button>
            )}
            {gradingCount === 0 && (
              <Button
                type="button"
                variant={lessonPassed ? 'outline' : 'ghost'}
                disabled={newSetLoading}
                title="AI membuat soal baru yang berbeda untuk pertemuan ini"
                onClick={async () => {
                  setNewSetLoading(true);
                  setNewSetError('');
                  try {
                    await onRequestNewSet(lesson.id);
                  } catch (err) {
                    setNewSetError((err as Error).message);
                  } finally {
                    setNewSetLoading(false);
                  }
                }}
              >
                {newSetLoading ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}
                <span>{newSetLoading ? 'AI sedang membuat soal baru…' : 'Latihan ulang dengan soal baru'}</span>
              </Button>
            )}
            {lessonPassed && nextLessonId != null && (
              <Button type="button" onClick={onNextLesson} className="gap-2">
                <span>Lanjut ke Pertemuan {nextLessonId}</span>
                <ArrowRight className="size-4" />
              </Button>
            )}
          </div>
        </div>
      )}

      <Card className="shadow-none -mx-4 rounded-none ring-0 border-y sm:mx-0 sm:rounded-xl sm:border-y-0 sm:ring-1">
        <CardContent className="flex flex-col gap-6 pt-6">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                {uiConfig.questionTypeLabels?.[question.type] || question.type}
              </span>
              {question.caseTitle && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{question.caseTitle}</span>
                </>
              )}
            </div>
            <h3 className="text-lg leading-snug font-semibold text-foreground sm:text-xl">
              {question.prompt}
            </h3>
            <p className="text-sm text-muted-foreground">{hideAnswerInInstruction(question)}</p>
          </div>

          <details className="group rounded-lg border px-4 py-3 text-sm">
            <summary className="cursor-pointer list-none text-muted-foreground transition-colors select-none hover:text-foreground">
              <span className="group-open:hidden">Lihat petunjuk</span>
              <span className="hidden group-open:inline">Petunjuk</span>
            </summary>
            <p className="mt-2 text-foreground">{question.hint}</p>
          </details>

          {question.type === 'mcq' && (
            <div className="flex flex-col gap-3">
              <p className="font-mono text-base font-semibold text-foreground sm:text-lg">
                {question.template}
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {(question.options || []).map((opt, optIdx) => (
                  <Button
                    key={opt}
                    type="button"
                    variant={selectedMcq === opt ? 'default' : 'outline'}
                    onClick={() => onSelectMcq(opt)}
                    className={cn(
                      'h-auto justify-start gap-3 px-4 py-3 text-left font-mono text-base font-medium whitespace-normal',
                      selectedMcq === opt
                        ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90'
                        : 'border-border bg-card hover:bg-muted'
                    )}
                  >
                    {optIdx < 9 && <Kbd className="opacity-70">{optIdx + 1}</Kbd>}
                    <span>{opt}</span>
                  </Button>
                ))}
              </div>
            </div>
          )}

          {question.type === 'lego' && (
            <div className="flex flex-col gap-3">
              <div className="flex min-h-16 flex-wrap items-center gap-2 rounded-xl border border-dashed border-foreground/20 bg-muted/40 p-3">
                {legoSelectedIndices.length === 0 ? (
                  <span className="px-1 text-sm text-muted-foreground">
                    Kalimatmu muncul di sini
                  </span>
                ) : (
                  legoSelectedIndices.map((idx, orderIdx) => (
                    <Button
                      key={`placed-${orderIdx}-${idx}`}
                      type="button"
                      size="sm"
                      onClick={() => onRemoveLegoOrder(orderIdx)}
                      title="Klik untuk mengembalikan"
                      className="h-10 px-4 font-mono text-sm font-medium sm:text-base"
                    >
                      {question.words?.[idx]}
                    </Button>
                  ))
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {(question.words || []).map((word, idx) => {
                  const used = legoSelectedIndices.includes(idx);
                  return (
                    <Button
                      key={`bank-${idx}-${word}`}
                      type="button"
                      variant="outline"
                      disabled={used}
                      onClick={() => onToggleLegoWord(idx)}
                      className="h-10 gap-2 px-3 font-mono text-sm font-medium hover:bg-muted disabled:opacity-30 sm:text-base"
                    >
                      {idx < 9 && <Kbd>{idx + 1}</Kbd>}
                      <span>{word}</span>
                    </Button>
                  );
                })}
              </div>
            </div>
          )}

          {(question.type === 'typing' || question.type === 'challenge') && (
            <div className="flex flex-col gap-2.5">
              {question.template && (
                <p className="font-mono text-base font-semibold text-foreground sm:text-lg">
                  {question.template}
                </p>
              )}
              <div className="flex flex-col gap-2">
                <label htmlFor="answer-field" className="text-xs font-medium text-muted-foreground">
                  Jawabanmu
                </label>
                <Composer
                  ref={answerInputRef}
                  id="answer-field"
                  value={typingText}
                  onValueChange={onSetTypingText}
                  placeholder="Ketik jawaban dalam bahasa Inggris"
                  submitLabel="Periksa jawaban"
                  loading={aiGrading[question.id] === 'pending' || aiLoading}
                  onSubmit={() => {
                    setSubmitCount((n) => n + 1);
                    onCheckAnswer();
                    // Keluar dari kolom supaya ← → / Enter langsung bisa dipakai pindah soal
                    answerInputRef.current?.blur();
                  }}
                />
                {question.type === 'challenge' && (
                  <PhraseBank
                    task={question.prompt}
                    rule={question.instruction}
                    collapseKey={submitCount}
                    onPick={(piece) => onSetTypingText(appendPhrase(typingText, piece))}
                  />
                )}
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  <Kbd>Enter</Kbd> periksa · <Kbd>Enter</Kbd> lagi lanjut · <Kbd>←</Kbd> <Kbd>→</Kbd> pindah soal · <Kbd>/</Kbd> ubah jawaban
                </span>
              </div>
            </div>
          )}

          {/* HP: satu baris  ←  [Periksa]  →  ; desktop: kiri & kanan seperti biasa */}
          <div className="flex items-center justify-between gap-2 border-t pt-4 sm:gap-3">
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={questionIndex === 0}
                onClick={goPrev}
                className="gap-2 px-3"
                title="Soal sebelumnya (←)"
                aria-label="Soal sebelumnya"
              >
                <ArrowLeft className="size-4" />
                <span className="hidden sm:inline">Sebelumnya</span>
                <Kbd className="hidden sm:inline-flex">←</Kbd>
              </Button>

              {question.type === 'lego' && (
                <Button type="button" variant="ghost" onClick={onClearLego} className="gap-2 px-3" title="Kosongkan susunan (R atau Esc)" aria-label="Reset susunan">
                  <RotateCcw className="size-4" />
                  <span className="hidden sm:inline">Reset</span>
                  <Kbd className="hidden sm:inline-flex">R</Kbd>
                </Button>
              )}
            </div>

            <div className="flex min-w-0 flex-1 justify-end gap-2">
              {question.type !== 'typing' && question.type !== 'challenge' && (
                <Button
                  type="button"
                  onClick={onCheckAnswer}
                  className="min-w-0 flex-1 gap-2 px-4 sm:flex-none"
                  title="Periksa jawaban (Enter)"
                >
                  <span>Periksa jawaban</span>
                  <Kbd variant="onPrimary" className="hidden sm:inline-flex">Enter</Kbd>
                </Button>
              )}

              <Button type="button" variant="outline" onClick={goNext} className="shrink-0 gap-2 px-3" title="Lanjut (→, atau Enter setelah diperiksa)" aria-label="Lanjut">
                <span className="hidden sm:inline">
                  {!isLast ? 'Berikutnya' : hasNextLesson ? `Pertemuan ${nextLessonId}` : 'Lihat rapor'}
                </span>
                <ArrowRight className="size-4" />
                <Kbd className="hidden sm:inline-flex">→</Kbd>
              </Button>
            </div>
          </div>

          {aiGrading[question.id] === 'pending' && (
            <div className="flex items-center gap-2 rounded-lg border px-4 py-3 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              <span>Jawabanmu tidak sama persis dengan kunci, AI sedang menilai. Kamu boleh lanjut dulu</span>
            </div>
          )}
          {aiGrading[question.id] === 'error' && (
            <div className="rounded-lg border px-4 py-3 text-sm text-muted-foreground">
              AI gagal menilai, jawaban dinilai dari kunci saja
            </div>
          )}

          <div ref={feedbackRef} className="scroll-mt-32" />
          <QuizFeedback
            lessonId={lesson.id}
            question={question}
            lessonProgress={lessonProgress}
            feedback={lastFeedback}
            currentUserAnswer={currentUserAnswer}
            progress={progress}
            speechRate={speechRate}
            aiLoading={aiLoading}
            aiExamplesLoading={aiExamplesLoading}
            aiExampleAskTarget={aiExampleAskTarget}
            aiExampleDrafts={aiExampleDrafts}
            onSetExampleDraft={onSetExampleDraft}
            onGenerateMoreExamples={onGenerateMoreExamples}
            onAskAboutExample={onAskAboutExample}
            onAskTutor={(text) => {
              void onSubmitAi({ mode: 'qa', text });
              // Tampilkan jawaban tutor
              document.getElementById('tutor-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        </CardContent>
      </Card>

      <AiTutorPanel
        cheatSheet={cheatSheet}
        lesson={lesson}
        question={question}
        questionIndex={questionIndex}
        thread={thread}
        aiMode={aiMode}
        aiExampleCount={aiExampleCount}
        aiResponseFormat={aiResponseFormat}
        aiContextStyle={aiContextStyle}
        aiQuestionText={aiQuestionText}
        aiSentenceText={aiSentenceText}
        aiPending={aiPending}
        onCancelAi={onCancelAi}
        aiLoading={aiLoading}
        aiError={aiError}
        speechRate={speechRate}
        uiConfig={uiConfig}
        onSetAiMode={onSetAiMode}
        onSetAiExampleCount={onSetAiExampleCount}
        onSetAiResponseFormat={onSetAiResponseFormat}
        onSetAiContextStyle={onSetAiContextStyle}
        onSetAiQuestionText={onSetAiQuestionText}
        onSetAiSentenceText={onSetAiSentenceText}
        onSubmitAi={onSubmitAi}
        onUseVerbTemplate={onUseVerbTemplate}
        onDeleteTurn={onDeleteAiTurn}
      />
    </div>
  );
}

function Kbd({
  children,
  className,
  variant = 'default',
}: {
  children: React.ReactNode;
  className?: string;
  variant?: 'default' | 'onPrimary';
}) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded border px-1 font-mono text-[11px] leading-none font-medium',
        variant === 'onPrimary'
          ? 'border-primary-foreground/30 text-primary-foreground/80'
          : 'border-border bg-muted text-muted-foreground',
        className
      )}
    >
      {children}
    </kbd>
  );
}

/** Sama dengan PASS_RATIO di server (src/utils/learning.ts) */
const PASS_PERCENT = 70;

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/**
 * Banyak instruksi berbentuk "Tulis: <jawaban>" atau "Gunakan kata: a, b, c".
 * Kalau bagian setelah ":" ternyata (hampir) seluruh jawaban, potong supaya
 * jawabannya tidak terlihat sebelum siswa mencoba.
 */
function hideAnswerInInstruction(question: Question): string {
  const text = question.instruction || '';
  const colon = text.indexOf(':');
  if (colon === -1) return text;
  const head = text.slice(0, colon).trim();
  const tail = wordsOf(text.slice(colon + 1));
  if (tail.length < 2) return text;

  const leaks = (question.acceptedAnswers || []).some((ans) => {
    const answer = wordsOf(ans);
    if (answer.length === 0) return false;
    const answerSet = new Set(answer);
    const inAnswer = tail.filter((w) => answerSet.has(w)).length;
    return inAnswer / tail.length >= 0.8 && inAnswer / answer.length >= 0.6;
  });
  if (!leaks) return text;

  if (/^(tulis|gunakan (kata|pola))$/i.test(head)) return 'Tulis kalimatnya dalam bahasa Inggris';
  return head;
}
