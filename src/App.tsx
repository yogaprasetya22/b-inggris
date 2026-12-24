import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { DailyPlan, FREE_TOPIC_KEY, WeaknessCard } from '@/components/DailyPlan';
import { ThemeOnboarding } from '@/components/ThemePicker';
import { FreeWriteTab } from '@/components/FreeWriteTab';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { GlobalAiChat } from '@/components/GlobalAiChat';
import { CheatSheetPanel } from '@/components/CheatSheetPanel';
import { HandbookDialog } from '@/components/HandbookDialog';
import { MethodTab } from '@/components/MethodTab';
import { QuizTab } from '@/components/QuizTab';
import { ReportTab } from '@/components/ReportTab';
import { ReviewTab, useReviewDueCount } from '@/components/ReviewTab';
import { SidebarNav } from '@/components/SidebarNav';
import { StudentCodeDialog } from '@/components/StudentCodeDialog';
import { ScrollTopButton } from '@/components/ScrollTopButton';
import { getAccount, getStudentId, takeLoginError } from '@/lib/student.ts';
import { TeacherModal } from '@/components/TeacherModal';
import { TheoryTab } from '@/components/TheoryTab';
import { Topbar } from '@/components/Topbar';
import { useDevEnglishStore } from '@/hooks/useDevEnglishStore.ts';
import { cn } from '@/lib/utils';

export function App() {
  const store = useDevEnglishStore();
  const [mobileLessonsOpen, setMobileLessonsOpen] = useState(false);
  const [mobileCheatOpen, setMobileCheatOpen] = useState(false);
  const [teacherModalOpen, setTeacherModalOpen] = useState(false);
  const [loginError] = useState(() => takeLoginError());
  const [studentCodeOpen, setStudentCodeOpen] = useState(() => Boolean(loginError));
  const [handbookOpen, setHandbookOpen] = useState(false);

  const reviewDue = useReviewDueCount(`${store.activeTab}:${store.progress.history?.length || 0}`);

  const completedCount = store.LESSONS.filter(
    (l) => store.progress.lessons?.[l.id]?.completed
  ).length;

  if (!store.currentLesson) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-slate-50 px-4 text-foreground">
        <Card className="w-full max-w-md border-slate-200 p-6 text-center shadow-xs">
          <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-blue-700 font-mono text-sm font-semibold text-white">
            DE
          </div>
          <h1 className="mt-3 text-lg font-semibold tracking-tight">
            {store.UI_CONFIG.appTitle || 'DevEnglish'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Memuat kurikulum, 170+ rumus Buku Saku, dan progres dari database SQLite...
          </p>
        </Card>
      </div>
    );
  }

  const currentLessonProgress = store.progress.lessons?.[store.currentLesson.id] || {
    answers: {},
    completed: false,
    score: 0,
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-slate-50/70 text-foreground">
      <Topbar
        appTitle={store.UI_CONFIG.appTitle}
        appSubtitle={store.UI_CONFIG.appSubtitle}
        completedCount={completedCount}
        totalLessons={store.LESSONS.length}
        xp={store.progress.xp || 0}
        speechRate={store.speechRate}
        focusMode={store.focusMode}
        onToggleSpeechRate={store.toggleSpeechRate}
        onToggleFocusMode={store.toggleFocusMode}
        onOpenHandbook={() => setHandbookOpen(true)}
        onOpenMobileLessons={() => setMobileLessonsOpen(true)}
        onOpenMobileCheatSheet={() => setMobileCheatOpen(true)}
        onOpenTeacherModal={() => setTeacherModalOpen(true)}
        studentCode={getStudentId()}
        accountName={getAccount()?.name || ''}
        onOpenStudentCode={() => setStudentCodeOpen(true)}
        themeStatus={store.themeStatus}
        onChangeTheme={store.changeTheme}
      />

      <StudentCodeDialog open={studentCodeOpen} onOpenChange={setStudentCodeOpen} loginError={loginError} />
      <ScrollTopButton />
      {store.themeStatus && <ThemeOnboarding status={store.themeStatus} onChange={store.changeTheme} />}
      <GlobalAiChat lessonTitle={store.currentLesson.title} speechRate={store.speechRate} />

      <div className="flex w-full flex-1 items-start gap-4 px-4 py-4 sm:px-6 sm:py-5">
        {!store.focusMode && (
          <aside className="sticky top-[77px] hidden w-72 shrink-0 lg:block">
            <Card className="p-0">
              <div className="border-b px-4 py-3">
                <h2 className="text-sm font-semibold">Kurikulum</h2>
                <p className="text-xs text-muted-foreground">Kerjakan berurutan dari Pertemuan 0</p>
              </div>
              <ScrollArea className="h-[calc(100vh-155px)] px-3 py-3">
                <SidebarNav
                  lessons={store.LESSONS}
                  progressLessons={store.progress.lessons}
                  currentLessonId={store.currentLessonId}
                  onSelectLesson={(id) => store.selectLesson(id)}
                />
              </ScrollArea>
            </Card>
          </aside>
        )}

        <main className="min-w-0 flex-1 pb-24 lg:pb-0">
          <div className="mb-4 rounded-2xl border bg-card p-5 shadow-xs sm:p-6">
            <div className="text-xs font-semibold text-primary">
              {store.currentLesson.week}
            </div>
            <h2 className="mt-1.5 max-w-[68ch] text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {store.currentLesson.title}
            </h2>
            <p className="mt-1 max-w-[68ch] text-sm leading-relaxed text-muted-foreground sm:text-base">
              {store.currentLesson.subtitle}
            </p>
          </div>

          <DailyPlan refreshKey={`${store.activeTab}:${reviewDue}`} onOpenTab={store.setActiveTab} />

          <Tabs value={store.activeTab} onValueChange={store.setActiveTab} className="w-full">
            <TabsList className="mb-4 flex h-11 group-data-horizontal/tabs:h-11 w-full items-center justify-start gap-1 overflow-x-auto rounded-xl border bg-card p-1 shadow-xs [scrollbar-width:none] sm:w-fit [&::-webkit-scrollbar]:hidden">
              <TabsTrigger value="theory" className="h-full flex-none shrink-0 px-2 py-0 text-sm font-medium sm:px-4">
                Materi
              </TabsTrigger>
              <TabsTrigger value="quiz" className="h-full flex-none shrink-0 px-2 py-0 text-sm font-medium sm:px-4">
                Latihan
              </TabsTrigger>
              <TabsTrigger value="review" className="h-full flex-none shrink-0 gap-1.5 px-2 py-0 text-sm font-medium sm:px-4">
                Ulang
                {reviewDue > 0 && (
                  <span className="rounded-full bg-amber-500 px-1.5 text-[11px] leading-4 font-semibold text-white tabular-nums">
                    {reviewDue}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger value="free" className="h-full flex-none shrink-0 px-2 py-0 text-sm font-medium sm:px-4">
                Bebas
              </TabsTrigger>
              <TabsTrigger value="method" className="h-full flex-none shrink-0 px-2 py-0 text-sm font-medium sm:px-4">
                <span className="sm:hidden">Metode</span>
                <span className="hidden sm:inline">Metode Belajar</span>
              </TabsTrigger>
              <TabsTrigger value="report" className="h-full flex-none shrink-0 px-2 py-0 text-sm font-medium sm:px-4">
                Rapor
              </TabsTrigger>
            </TabsList>

            <TabsContent value="theory">
              <TheoryTab
                lesson={store.currentLesson}
                speechRate={store.speechRate}
                onStartQuiz={() => store.setActiveTab('quiz')}
              />
            </TabsContent>

            <TabsContent value="review">
              {store.activeTab === 'review' && <ReviewTab speechRate={store.speechRate} />}
            </TabsContent>

            <TabsContent value="free">
              {store.activeTab === 'free' && (
                <FreeWriteTab lessons={store.LESSONS} currentLessonId={store.currentLesson.id} />
              )}
            </TabsContent>

            <TabsContent value="quiz">
              {/* Soal belum ada (kurikulum masih dimuat / cache lama): jangan render QuizTab */}
              {!store.currentQuestion ? (
                <div className="rounded-xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
                  Memuat soal pertemuan ini
                </div>
              ) : (
              <QuizTab
                cheatSheet={
                  <CheatSheetPanel lesson={store.currentLesson} speechRate={store.speechRate} lessons={store.LESSONS} />
                }
                aiGrading={store.aiGrading}
                onRequestNewSet={store.requestNewSet}
                nextLessonId={store.LESSONS[store.LESSONS.findIndex((l) => l.id === store.currentLesson.id) + 1]?.id ?? null}
                lesson={store.currentLesson}
                questions={store.currentLesson.questions}
                question={store.currentQuestion}
                questionIndex={store.currentQuestionIndex}
                lessonProgress={currentLessonProgress}
                progress={store.progress}
                speechRate={store.speechRate}
                selectedMcq={store.selectedMcq}
                legoSelectedIndices={store.legoSelectedIndices}
                typingText={store.typingText}
                lastFeedback={store.lastFeedback}
                currentUserAnswer={store.currentUserAnswer}
                aiMode={store.aiMode}
                aiExampleCount={store.aiExampleCount}
                aiResponseFormat={store.aiResponseFormat}
                aiContextStyle={store.aiContextStyle}
                aiQuestionText={store.aiQuestionText}
                aiSentenceText={store.aiSentenceText}
                aiLoading={store.aiLoading}
                aiPending={store.aiPending}
                onCancelAi={store.cancelAi}
                aiExamplesLoading={store.aiExamplesLoading}
                aiExampleAskTarget={store.aiExampleAskTarget}
                aiExampleDrafts={store.aiExampleDrafts}
                aiError={store.aiError}
                onSelectQuestionIndex={store.selectQuestionIndex}
                onSelectMcq={store.setSelectedMcq}
                onToggleLegoWord={store.toggleLegoWord}
                onRemoveLegoOrder={store.removeLegoOrder}
                onClearLego={store.clearLego}
                onSetTypingText={store.setTypingText}
                onCheckAnswer={store.submitCurrentQuestion}
                onNextLesson={() => {
                  const idx = store.LESSONS.findIndex((l) => l.id === store.currentLesson.id);
                  const next = store.LESSONS[idx + 1];
                  if (next) store.selectLesson(next.id, 'theory');
                }}
                onOpenReport={() => store.setActiveTab('report')}
                onSetAiMode={(mode) => {
                  store.setAiMode(mode);
                  store.setAiError('');
                }}
                onSetAiExampleCount={store.setAiExampleCount}
                onSetAiResponseFormat={store.setAiResponseFormat}
                onSetAiContextStyle={store.setAiContextStyle}
                onSetAiQuestionText={store.setAiQuestionText}
                onSetAiSentenceText={store.setAiSentenceText}
                onSubmitAi={store.submitAiTutor}
                onGenerateMoreExamples={store.generateMoreExamples}
                onAskAboutExample={store.askAboutExample}
                onSetExampleDraft={store.setExampleDraft}
                onUseVerbTemplate={store.useVerbTemplate}
                onDeleteAiTurn={store.deleteAiTurn}
                uiConfig={store.UI_CONFIG}
              />
              )}
            </TabsContent>

            <TabsContent value="method">
              <MethodTab
                methodCards={store.METHOD_CARDS}
                routineTitle={store.UI_CONFIG.routineTitle}
                routineSteps={store.UI_CONFIG.routineSteps}
              />
            </TabsContent>

            <TabsContent value="report">
              {store.activeTab === 'report' && (
                <WeaknessCard
                  onPractice={(task) => {
                    localStorage.setItem(FREE_TOPIC_KEY, task);
                    store.setActiveTab('free');
                  }}
                />
              )}
              <ReportTab
                lessons={store.LESSONS}
                progress={store.progress}
                mistakeLabels={store.UI_CONFIG.mistakeLabels}
                onSyncDatabase={store.syncProgressToServer}
                onOpenTeacherModal={() => setTeacherModalOpen(true)}
              />
            </TabsContent>
          </Tabs>
        </main>

        {!store.focusMode && (
          <aside className={cn('sticky top-[77px] hidden w-80 shrink-0 xl:block')}>
            <Card className="p-0">
              <div className="border-b px-4 py-3">
                <h2 className="text-sm font-semibold">Contekan Cepat</h2>
                <p className="text-xs text-muted-foreground">Ketuk kata untuk tahu kapan &amp; kenapa dipakai</p>
              </div>
              <ScrollArea className="h-[calc(100vh-155px)] px-4 py-3">
                <CheatSheetPanel lesson={store.currentLesson} speechRate={store.speechRate} lessons={store.LESSONS} />
              </ScrollArea>
            </Card>
          </aside>
        )}
      </div>

      <Sheet open={mobileLessonsOpen} onOpenChange={setMobileLessonsOpen}>
        <SheetContent side="left" className="w-[320px] p-0">
          <SheetHeader className="border-b px-4 py-3">
            <SheetTitle>Kurikulum</SheetTitle>
            <SheetDescription>Kerjakan berurutan dari Pertemuan 0</SheetDescription>
          </SheetHeader>
          <ScrollArea className="h-[calc(100vh-88px)] px-3 py-3">
            <SidebarNav
              lessons={store.LESSONS}
              progressLessons={store.progress.lessons}
              currentLessonId={store.currentLessonId}
              onSelectLesson={(id) => {
                store.selectLesson(id);
                setMobileLessonsOpen(false);
              }}
            />
          </ScrollArea>
        </SheetContent>
      </Sheet>

      <Sheet open={mobileCheatOpen} onOpenChange={setMobileCheatOpen}>
        <SheetContent side="right" className="w-[320px] p-0">
          <SheetHeader className="border-b px-4 py-3">
            <SheetTitle>Contekan Cepat</SheetTitle>
            <SheetDescription>Ketuk kata untuk tahu kapan &amp; kenapa dipakai</SheetDescription>
          </SheetHeader>
          <ScrollArea className="h-[calc(100vh-88px)] px-4 py-3">
            <CheatSheetPanel lesson={store.currentLesson} speechRate={store.speechRate} lessons={store.LESSONS} />
          </ScrollArea>
        </SheetContent>
      </Sheet>

      <TeacherModal
        open={teacherModalOpen}
        onOpenChange={setTeacherModalOpen}
        lessons={store.LESSONS}
        progress={store.progress}
        syncStatus={store.syncStatus}
        onResync={store.syncProgressToServer}
      />

      <HandbookDialog
        open={handbookOpen}
        onOpenChange={setHandbookOpen}
        handbook={store.HANDBOOK}
        lessons={store.LESSONS}
        uiConfig={store.UI_CONFIG}
        speechRate={store.speechRate}
        importLoading={store.handbookImportLoading}
        onSelectLesson={(lessonId, tab = 'theory', questionIndex = 0) => {
          store.selectLesson(lessonId, tab, questionIndex);
          setHandbookOpen(false);
        }}
        onImportWord={store.importHandbookWord}
        onSyncInternet={store.syncHandbookFromInternet}
      />
    </div>
  );
}

export default App;
