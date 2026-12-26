import { CorrectionDiff } from '@/components/CorrectionDiff';
import { useState } from 'react';
import { Loader2, SendHorizontal } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Composer } from '@/components/ui/composer';
import { SpeakButton } from '@/components/SpeakButton';
import { WrongAnswerExplain } from '@/components/WrongAnswerExplain';
import { OptionsExplain } from '@/components/OptionsExplain';
import { cn } from '@/lib/utils';
import type {
  GradeResult,
  LessonProgress,
  ProgressState,
  Question,
  RealCaseExample,
} from '@/types/dev-english.ts';
import { renderMarkdownToHtml } from '@/utils/dom.ts';

const STATUS_CARD_STYLES: Record<string, string> = {
  ok: 'border-emerald-200 bg-emerald-50/50',
  warn: 'border-amber-200 bg-amber-50/50',
  err: 'border-rose-200 bg-rose-50/50',
};

const STATUS_TITLE_STYLES: Record<string, string> = {
  ok: 'text-emerald-900',
  warn: 'text-amber-900',
  err: 'text-rose-900',
};

function MarkdownHtml({ raw, className = '' }: { raw?: string; className?: string }) {
  if (!raw) return null;
  return (
    <div
      className={cn('text-sm leading-relaxed sm:text-base', className)}
      dangerouslySetInnerHTML={{ __html: renderMarkdownToHtml(raw) }}
    />
  );
}

interface QuizFeedbackProps {
  question: Question;
  lessonProgress?: LessonProgress;
  feedback: GradeResult | null;
  currentUserAnswer: string;
  progress: ProgressState;
  speechRate: number;
  aiLoading: boolean;
  aiExamplesLoading: boolean;
  aiExampleAskTarget: string;
  aiExampleDrafts: Record<string, string>;
  onSetExampleDraft: (key: string, val: string) => void;
  onGenerateMoreExamples: () => void;
  onAskAboutExample: (item: RealCaseExample) => void;
  /** Teruskan pertanyaan lanjutan tentang jawaban ini ke Tutor Pribadi */
  onAskTutor?: (text: string) => void;
  lessonId: number;
}

function FollowUpToTutor({ disabled, onAsk }: { disabled: boolean; onAsk: (text: string) => void }) {
  const [text, setText] = useState('');
  const send = () => {
    const t = text.trim();
    if (!t || disabled) return;
    onAsk(t);
    setText('');
  };
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card p-3 sm:p-4">
      <label htmlFor="followup-tutor" className="text-xs font-medium text-muted-foreground">
        Masih bingung? Tanya lanjut ke tutor
      </label>
      <Composer
        id="followup-tutor"
        value={text}
        disabled={disabled}
        loading={disabled}
        onValueChange={setText}
        onSubmit={send}
        onKeyDown={(e) => e.stopPropagation()} // jangan memicu shortcut soal
        submitLabel="Kirim ke tutor"
        placeholder="Misal: kenapa bukan pakai are?"
      />
      <p className="text-xs text-muted-foreground">Jawabanmu dan hasil penilaian ikut dikirim sebagai konteks</p>
    </div>
  );
}

export function QuizFeedback({
  question,
  lessonProgress,
  feedback,
  currentUserAnswer,
  progress,
  speechRate,
  aiLoading,
  aiExamplesLoading,
  aiExampleAskTarget,
  aiExampleDrafts,
  onSetExampleDraft,
  onGenerateMoreExamples,
  onAskAboutExample,
  onAskTutor,
  lessonId,
}: QuizFeedbackProps) {
  if (!feedback) return null;

  const speakTarget =
    feedback.fullSentence ||
    (question.type === 'challenge' ? currentUserAnswer : question.acceptedAnswers?.[0] || '');

  const storedCustomCases = progress.customExamples?.[question.id] || [];
  const baseCases =
    question.type === 'challenge' && storedCustomCases.length > 0
      ? storedCustomCases
      : feedback.deep?.realCases || [];

  const seenCases = new Set<string>();
  const renderedCases: RealCaseExample[] = [];
  for (const item of [...baseCases, ...storedCustomCases]) {
    if (!item?.en) continue;
    const key = item.en.trim().toLowerCase();
    if (seenCases.has(key)) continue;
    seenCases.add(key);
    renderedCases.push(item);
  }

  const aiWhyOverride = lessonProgress?.answers?.[question.id]?.aiEvaluation?.why;
  const displayWhy = aiWhyOverride || feedback.deep?.why || '';
  const exampleQaMap = progress.exampleQa?.[question.id] || {};

  return (
    <Card className={cn('mt-5 border', STATUS_CARD_STYLES[feedback.status] || 'border-border')}>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-2">
        <CardTitle className={cn('text-base font-semibold sm:text-lg', STATUS_TITLE_STYLES[feedback.status])}>
          {feedback.title}
        </CardTitle>
        <SpeakButton text={speakTarget} speechRate={speechRate} />
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {aiLoading && question.type === 'challenge' && (
          <div className="flex items-center gap-2 rounded-lg border bg-card px-3.5 py-2.5 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            <span>Antigravity AI sedang memeriksa kalimatmu dan membuatkan contoh kasus nyata...</span>
          </div>
        )}

        {feedback.aiSummaryReply ? (
          <div className="flex flex-col gap-2 text-foreground">
            <MarkdownHtml raw={feedback.aiSummaryReply} />
            {feedback.aiCorrection && <CorrectionDiff answer={currentUserAnswer} correction={feedback.aiCorrection} />}
            {feedback.aiCorrection && (
              <div className="text-sm sm:text-base">
                <strong>Kalimat yang disarankan:</strong>{' '}
                <code className="rounded border bg-card px-2 py-0.5 font-mono font-semibold">
                  {feedback.aiCorrection}
                </code>
              </div>
            )}
            {feedback.aiNaturalTip && (
              <div className="text-sm text-muted-foreground">
                <strong>Case Nyata:</strong>
                <MarkdownHtml raw={feedback.aiNaturalTip} className="mt-0.5 text-sm text-muted-foreground" />
              </div>
            )}
          </div>
        ) : (
          <div
            className="text-sm leading-relaxed text-foreground sm:text-base"
            dangerouslySetInnerHTML={{ __html: feedback.message }}
          />
        )}

        {feedback.fullSentence && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3.5 py-2.5">
            <span className="text-xs font-semibold text-muted-foreground">
              Kalimat Utuh:
            </span>
            <code className="font-mono text-sm font-semibold text-foreground sm:text-base">
              {feedback.fullSentence}
            </code>
          </div>
        )}

        {!feedback.passed &&
          question.type !== 'challenge' &&
          question.type !== 'mcq' &&
          (question.acceptedAnswers?.length ?? 0) > 0 &&
          (lessonProgress?.answers?.[question.id]?.userAnswer || currentUserAnswer) && (
            <WrongAnswerExplain
              lessonId={lessonId}
              questionId={question.id}
              userAnswer={lessonProgress?.answers?.[question.id]?.userAnswer || currentUserAnswer}
              speechRate={speechRate}
            />
          )}

        {question.type === 'mcq' && (question.options?.length ?? 0) > 1 && (question.acceptedAnswers?.length ?? 0) > 0 && (
          <OptionsExplain
            lessonId={lessonId}
            questionId={question.id}
            userAnswer={lessonProgress?.answers?.[question.id]?.userAnswer || currentUserAnswer}
            speechRate={speechRate}
          />
        )}

        {(feedback.deep || renderedCases.length > 0) && (
          <div className="flex flex-col gap-4 pt-1">
            {displayWhy && (
              <div className="rounded-xl border bg-card p-4">
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="text-sm font-semibold text-foreground sm:text-base">
                    Kenapa jawabannya begini?
                  </span>
                  {aiWhyOverride && (
                    <Badge variant="secondary" className="font-mono text-[11px]">
                      AI
                    </Badge>
                  )}
                </div>
                <MarkdownHtml raw={displayWhy} className="leading-relaxed text-foreground/90" />
              </div>
            )}

            {onAskTutor && (
              <FollowUpToTutor
                disabled={aiLoading}
                onAsk={(text) =>
                  onAskTutor(
                    `Tentang jawabanku "${currentUserAnswer}" yang dinilai ${feedback.title}: ${text}`
                  )
                }
              />
            )}

            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-foreground sm:text-base">
                  Contoh Penggunaan di Case Nyata
                </h4>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={aiExamplesLoading}
                  onClick={onGenerateMoreExamples}
                  className="gap-1.5"
                >
                  {aiExamplesLoading && <Loader2 className="size-3.5 animate-spin" />}
                  <span>
                    {aiExamplesLoading ? 'AI membuat contoh...' : '+ Buatkan Contoh Lainnya (AI)'}
                  </span>
                </Button>
              </div>

              <div className="flex flex-col gap-3">
                {renderedCases.map((item) => {
                  const qaList = exampleQaMap[item.en] || [];
                  const isAskingThis = aiExampleAskTarget === item.en;
                  const draftVal = aiExampleDrafts[item.en] || '';

                  return (
                    <div key={item.en} className="flex flex-col gap-2.5 rounded-xl border bg-card p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-xs font-semibold">
                            {item.context}
                          </Badge>
                          {item.source === 'ai' && (
                            <Badge variant="secondary" className="font-mono text-[11px]">
                              AI
                            </Badge>
                          )}
                        </div>
                        <SpeakButton text={item.en} speechRate={speechRate} />
                      </div>

                      <div>
                        <div className="font-mono text-base font-semibold text-foreground">{item.en}</div>
                        <div className="mt-0.5 text-sm text-muted-foreground sm:text-base">{item.id}</div>
                      </div>

                      <MarkdownHtml raw={item.reason} className="text-sm text-muted-foreground" />

                      {qaList.length > 0 && (
                        <div className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3">
                          {qaList.map((qa, qaIdx) => {
                            const minis =
                              Array.isArray(qa.miniExamples) && qa.miniExamples.length > 0
                                ? qa.miniExamples
                                : qa.miniExampleEn
                                ? [{ en: qa.miniExampleEn, id: qa.miniExampleId || '' }]
                                : [];

                            return (
                              <div
                                key={`${qa.userQuestion}-${qaIdx}`}
                                className="flex flex-col gap-1.5 border-b pb-2 last:border-b-0 last:pb-0"
                              >
                                <div className="text-sm">
                                  <strong>Tanya:</strong> {qa.userQuestion}
                                </div>
                                <div className="text-sm text-foreground">
                                  <strong>AI:</strong>
                                  <MarkdownHtml raw={qa.aiReply} className="mt-0.5 text-sm" />
                                </div>
                                {minis.map((m, mIdx) => (
                                  <div
                                    key={`${m.en}-${mIdx}`}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-2.5 py-1.5 text-sm"
                                  >
                                    <div>
                                      <code className="font-mono font-semibold">{m.en}</code>
                                      {m.id && <span className="text-muted-foreground"> — {m.id}</span>}
                                    </div>
                                    <SpeakButton text={m.en} speechRate={speechRate} />
                                  </div>
                                ))}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <Composer
                        value={draftVal}
                        disabled={isAskingThis}
                        loading={isAskingThis}
                        placeholder='Tanya contoh ini, misal: kenapa pakai "with"?'
                        onValueChange={(v) => onSetExampleDraft(item.en, v)}
                        onSubmit={() => onAskAboutExample(item)}
                        onKeyDown={(e) => e.stopPropagation()}
                        submitLabel="Tanya contoh ini"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
