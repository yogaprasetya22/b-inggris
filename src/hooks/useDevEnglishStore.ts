import type { ThemeStatus } from '@/components/ThemePicker';
import { parseTheme, type ThemeId } from '@/utils/themes';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiContextStyle,
  AiEvaluationResult,
  AiResponseFormat,
  AiThreadMessage,
  GradeResult,
  HandbookEntry,
  Lesson,
  LessonProgress,
  MethodCardItem,
  ProgressState,
  Question,
  RealCaseExample,
  UiConfigBundle,
} from '@/types/dev-english.ts';
import { gradeAnswer } from '@/utils/grader.ts';
import { calculateLessonsStats } from '@/utils/progressStats.ts';

import { getStudentId } from '@/lib/student';
import { getUrlParam, setUrlParams } from '@/lib/urlState';

const STORAGE_KEY = 'dev-english-sd-progress-v1';
const NAV_STORAGE_KEY = 'dev-english-sd-nav-v1';
const CURRICULUM_STORAGE_KEY = 'dev-english-curriculum-v3';
const HANDBOOK_STORAGE_KEY = 'dev-english-handbook-v3';
const METHODS_STORAGE_KEY = 'dev-english-methods-v1';
const UICONFIG_STORAGE_KEY = 'dev-english-uiconfig-v1';
const VALID_TABS = new Set(['theory', 'quiz', 'review', 'free', 'method', 'report']);

const EMPTY_UI_CONFIG: UiConfigBundle = {
  appTitle: 'DevEnglish',
  appSubtitle: '',
  routineTitle: '',
  routineSteps: [],
  handbookQuickChips: [],
  handbookLevels: ['Semua'],
  aiQuickChips: [],
  aiFormatLabels: {
    real_cases: 'Case Nyata',
    vocab_list: 'Kata & Arti',
    comparison: 'Perbandingan',
    common_mistakes: 'Salah vs Benar',
    mini_dialog: 'Dialog Singkat',
    practice: 'Latihan Soal',
    explanation: 'Penjelasan',
  },
  aiFormatOptions: [],
  aiContextOptions: [],
  aiExampleCounts: [],
  questionTypeLabels: {},
  mistakeLabels: {},
  internetWordQueue: [],
};

function loadCachedArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as T[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCachedJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function loadCachedUiConfig(): UiConfigBundle {
  try {
    const raw = localStorage.getItem(UICONFIG_STORAGE_KEY);
    if (!raw) return EMPTY_UI_CONFIG;
    const parsed = JSON.parse(raw) as Partial<UiConfigBundle>;
    return { ...EMPTY_UI_CONFIG, ...parsed };
  } catch {
    return EMPTY_UI_CONFIG;
  }
}

interface SavedNavState {
  lessonId: number;
  activeTab: string;
  questionIndex: number;
}

function loadSavedNav(curriculum: Lesson[]): SavedNavState | null {
  try {
    // URL menang (reload / link dibagikan), lalu posisi terakhir di browser ini
    const fromUrl = getUrlParam('p');
    const raw = localStorage.getItem(NAV_STORAGE_KEY);
    const parsed: Partial<SavedNavState> =
      fromUrl !== null
        ? { lessonId: Number(fromUrl), activeTab: getUrlParam('tab') || undefined, questionIndex: Number(getUrlParam('q') || 1) - 1 }
        : raw
          ? JSON.parse(raw)
          : null;
    if (!parsed) return null;
    const lesson = curriculum.find((l) => l.id === Number(parsed.lessonId));
    if (!lesson) return null;
    const tab = parsed.activeTab && VALID_TABS.has(parsed.activeTab) ? parsed.activeTab : 'theory';
    const maxIdx = Math.max(0, (lesson.questions?.length || 1) - 1);
    const qIdx = Math.max(0, Math.min(Number(parsed.questionIndex || 0), maxIdx));
    return { lessonId: lesson.id, activeTab: tab, questionIndex: qIdx };
  } catch {
    return null;
  }
}

function saveNavState(nav: SavedNavState): void {
  try {
    localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(nav));
    // Ganti pertemuan/tab = entri riwayat baru (tombol Back kembali ke sini); ganti soal cukup diganti di tempat
    const moved = getUrlParam('p') !== null && (getUrlParam('p') !== String(nav.lessonId) || getUrlParam('tab') !== nav.activeTab);
    setUrlParams({ p: nav.lessonId, tab: nav.activeTab, q: nav.questionIndex + 1 }, { push: moved });
  } catch {
    // Ignore storage quota errors
  }
}

const EMPTY_PROGRESS: ProgressState = {
  lessons: {},
  history: [],
  xp: 0,
  updatedAt: null,
  aiThreads: {},
  customExamples: {},
  exampleQa: {},
};

export type AiMode = 'qa' | 'check_sentence';

function saveLocalProgress(progress: ProgressState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}

function mergeLessonsProgress(
  serverLessons: Record<string, LessonProgress> = {},
  localLessons: Record<string, LessonProgress> = {}
) {
  const merged = JSON.parse(JSON.stringify(serverLessons || {})) as Record<string, LessonProgress>;
  let hasLocalNewer = false;

  for (const [lid, localLp] of Object.entries(localLessons || {})) {
    if (!merged[lid]) merged[lid] = { answers: {}, completed: false, score: 0 };
    if (!merged[lid].answers) merged[lid].answers = {};
    for (const [qid, localAns] of Object.entries(localLp?.answers || {})) {
      const serverAns = merged[lid].answers[qid];
      if (!serverAns) {
        merged[lid].answers[qid] = localAns;
        hasLocalNewer = true;
      } else {
        const localTime = Date.parse(localAns.answeredAt || '') || 0;
        const serverTime = Date.parse(serverAns.answeredAt || '') || 0;
        if (localTime > serverTime) {
          merged[lid].answers[qid] = {
            ...localAns,
            aiEvaluation: localAns.aiEvaluation || serverAns.aiEvaluation || null,
          };
          hasLocalNewer = true;
        }
      }
    }
  }
  return { merged, hasLocalNewer };
}

export function buildAiEvaluationFeedback(
  baseFeedback: GradeResult,
  aiEval: AiEvaluationResult | null | undefined,
  userSentence: string
): GradeResult {
  if (!aiEval) return baseFeedback;
  const statusMap: Record<string, 'ok' | 'warn' | 'err'> = {
    BENAR: 'ok',
    HAMPIR_BENAR: 'warn',
    SALAH: 'err',
  };
  const titleMap: Record<string, string> = {
    BENAR: 'Benar (Dinilai Antigravity AI)',
    HAMPIR_BENAR: 'Hampir Benar (Dinilai Antigravity AI)',
    SALAH: 'Perlu Perbaikan (Dinilai Antigravity AI)',
  };
  const verdict = aiEval.verdict || '';

  return {
    ...baseFeedback,
    passed: Boolean(aiEval.passed),
    isAlmost: verdict === 'HAMPIR_BENAR',
    status: statusMap[verdict] || 'warn',
    title: titleMap[verdict] || 'Hasil Penilaian Antigravity AI',
    aiSummaryReply: aiEval.reply || '',
    aiCorrection: aiEval.correction || '',
    aiNaturalTip: aiEval.naturalTip || '',
    fullSentence: aiEval.correction || userSentence || baseFeedback?.fullSentence || '',
    deep:
      aiEval.why || (Array.isArray(aiEval.realCases) && aiEval.realCases.length > 0)
        ? {
            fullSentence: aiEval.correction || userSentence || baseFeedback?.fullSentence || '',
            why: aiEval.why || baseFeedback?.deep?.why || '',
            realCases:
              Array.isArray(aiEval.realCases) && aiEval.realCases.length > 0
                ? aiEval.realCases
                : baseFeedback?.deep?.realCases || [],
          }
        : baseFeedback?.deep || null,
  };
}

// Draf jawaban Latihan yang belum diperiksa: disimpan per soal supaya reload tidak menghapusnya
const draftKey = (qid: string) => `quiz-draft:${getStudentId()}:${qid}`;
function readDraft(qid: string): string {
  try {
    return localStorage.getItem(draftKey(qid)) || '';
  } catch {
    return '';
  }
}
function writeDraft(qid: string, text: string): void {
  try {
    if (text) localStorage.setItem(draftKey(qid), text);
    else localStorage.removeItem(draftKey(qid));
  } catch {
    // kuota penuh
  }
}

function hydrateQuestionState(lesson: Lesson, qIndex: number, progress: ProgressState) {
  const q = lesson.questions?.[qIndex];
  const lp = progress.lessons?.[lesson.id];
  const existing = q ? lp?.answers?.[q.id] : null;

  const selectedMcq = existing?.userAnswer || '';
  const typingText = existing?.userAnswer || (q ? readDraft(q.id) : '');
  const legoSelectedIndices: number[] = [];

  if (q && q.type === 'lego' && existing?.userAnswer && q.words) {
    const words = existing.userAnswer.split(' ');
    const used = new Set<number>();
    for (const w of words) {
      const idx = q.words.findIndex((item, i) => !used.has(i) && item.toLowerCase() === w.toLowerCase());
      if (idx !== -1) {
        used.add(idx);
        legoSelectedIndices.push(idx);
      }
    }
  }

  const computed =
    q && existing?.userAnswer ? gradeAnswer(q, existing.userAnswer, lesson) : existing?.feedback || null;
  const lastFeedback =
    q?.type === 'challenge' && existing?.aiEvaluation && computed
      ? buildAiEvaluationFeedback(computed, existing.aiEvaluation, existing.userAnswer)
      : computed;

  return {
    selectedMcq,
    typingText,
    legoSelectedIndices,
    aiSentenceText: q?.type === 'challenge' && existing?.userAnswer ? existing.userAnswer : '',
    lastFeedback,
  };
}

export function useDevEnglishStore() {
  const [curriculum, setCurriculum] = useState<Lesson[]>(() =>
    loadCachedArray<Lesson>(CURRICULUM_STORAGE_KEY)
  );
  const curriculumRef = useRef<Lesson[]>(curriculum);
  curriculumRef.current = curriculum;
  const [handbook, setHandbook] = useState<HandbookEntry[]>(() =>
    loadCachedArray<HandbookEntry>(HANDBOOK_STORAGE_KEY)
  );
  const [methodCards, setMethodCards] = useState<MethodCardItem[]>(() =>
    loadCachedArray<MethodCardItem>(METHODS_STORAGE_KEY)
  );
  const [uiConfig, setUiConfig] = useState<UiConfigBundle>(() => loadCachedUiConfig());
  const [handbookImportLoading, setHandbookImportLoading] = useState(false);

  const initialNav = useMemo(() => loadSavedNav(curriculum), []);
  const [currentLessonId, setCurrentLessonId] = useState(initialNav?.lessonId ?? 1);
  const [activeTab, setActiveTabState] = useState(initialNav?.activeTab ?? 'theory');
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(initialNav?.questionIndex ?? 0);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [focusMode, setFocusMode] = useState(false);

  const [selectedMcq, setSelectedMcq] = useState('');
  const [legoSelectedIndices, setLegoSelectedIndices] = useState<number[]>([]);
  const [typingText, setTypingText] = useState('');
  const [lastFeedback, setLastFeedback] = useState<GradeResult | null>(null);

  const [aiMode, setAiMode] = useState<AiMode>('qa');
  const [aiExampleCount, setAiExampleCount] = useState('auto');
  const [aiResponseFormat, setAiResponseFormat] = useState<AiResponseFormat>('auto');
  const [aiContextStyle, setAiContextStyle] = useState<AiContextStyle>('auto');
  const [aiQuestionText, setAiQuestionText] = useState('');
  const [aiSentenceText, setAiSentenceText] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiPending, setAiPending] = useState<{ text: string; mode: AiMode; images: string[] } | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const cancelAi = useCallback(() => aiAbortRef.current?.abort(), []);
  const [aiExamplesLoading, setAiExamplesLoading] = useState(false);
  const [aiExampleAskTarget, setAiExampleAskTarget] = useState('');
  const [aiExampleDrafts, setAiExampleDrafts] = useState<Record<string, string>>({});
  const [aiError, setAiError] = useState('');

  const [syncStatus, setSyncStatus] = useState('Menghubungkan ke database SQLite...');
  const [progress, setProgress] = useState<ProgressState>(EMPTY_PROGRESS);
  const progressRef = useRef<ProgressState>(progress);
  progressRef.current = progress;

  const currentLesson = useMemo(
    () => curriculum.find((l) => l.id === currentLessonId) || curriculum[0],
    [curriculum, currentLessonId]
  );

  const currentQuestion = useMemo(
    () => currentLesson?.questions?.[currentQuestionIndex] || currentLesson?.questions?.[0],
    [currentLesson, currentQuestionIndex]
  );

  const getUserAnswer = useCallback(
    (q: Question | undefined = currentQuestion): string => {
      if (!q) return '';
      if (q.type === 'mcq') return selectedMcq;
      if (q.type === 'lego') return legoSelectedIndices.map((idx) => q.words?.[idx] || '').join(' ');
      return typingText;
    },
    [currentQuestion, selectedMcq, legoSelectedIndices, typingText]
  );

  /** Kurikulum dari server berubah (pertemuan baru terbuka / set baru) */
  const applyServerCurriculum = useCallback((next: Lesson[] | undefined) => {
    if (!Array.isArray(next) || next.length === 0) return;
    curriculumRef.current = next;
    setCurriculum(next);
    saveCachedJson(CURRICULUM_STORAGE_KEY, next);
  }, []);

  const syncProgressToServer = useCallback(async (
    nextProgress?: ProgressState,
    evaluateLessonId?: number
  ): Promise<boolean> => {
    const payload: ProgressState & { evaluateLessonId?: number } = {
      ...(nextProgress || progressRef.current),
      updatedAt: new Date().toISOString(),
      evaluateLessonId,
    };
    saveLocalProgress(payload);
    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = (await res.json()) as { savedAt: string; curriculum?: Lesson[] };
      applyServerCurriculum(data.curriculum);
      setSyncStatus(
        `Tersimpan ke SQLite dev-english.db (${new Date(data.savedAt).toLocaleTimeString('id-ID')})`
      );
      return true;
    } catch {
      setSyncStatus('Tersimpan di browser (localStorage).');
      return false;
    }
  }, [applyServerCurriculum]);

  const syncActiveContext = useCallback(
    async (lesson: Lesson, question: Question | undefined, answerText: string, tab: string) => {
      if (!lesson || !question) return;
      try {
        await fetch('/api/active-context', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lessonId: lesson.id,
            questionId: question.id,
            activeTab: tab,
            currentAnswer: answerText,
          }),
        });
      } catch {
        // Ignore offline errors
      }
    },
    []
  );

  const applyHydration = useCallback(
    (
      lessonId: number,
      qIdx: number,
      sourceProgress: ProgressState,
      tab: string,
      { syncServer = true, sourceCurriculum }: { syncServer?: boolean; sourceCurriculum?: Lesson[] } = {}
    ) => {
      const list = sourceCurriculum || curriculumRef.current;
      const lesson = list.find((l) => l.id === lessonId) || list[0];
      if (!lesson) return;
      const safeIdx = Math.max(0, Math.min(qIdx, (lesson.questions?.length || 1) - 1));
      const hydrated = hydrateQuestionState(lesson, safeIdx, sourceProgress);
      setSelectedMcq(hydrated.selectedMcq);
      setTypingText(hydrated.typingText);
      setLegoSelectedIndices(hydrated.legoSelectedIndices);
      setAiSentenceText(hydrated.aiSentenceText);
      setAiQuestionText('');
      setAiError('');
      setLastFeedback(hydrated.lastFeedback);

      saveNavState({ lessonId: lesson.id, activeTab: tab, questionIndex: safeIdx });
      if (syncServer) {
        const q = lesson.questions?.[safeIdx];
        const existingAns = q
          ? sourceProgress.lessons?.[lesson.id]?.answers?.[q.id]?.userAnswer || ''
          : '';
        syncActiveContext(lesson, q, existingAns, tab);
      }
    },
    [syncActiveContext]
  );

  useEffect(() => {
    let active = true;
    async function init() {
      let localData: Partial<ProgressState> | null = null;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) localData = JSON.parse(raw) as Partial<ProgressState>;
      } catch {
        localData = null;
      }

      let nextProgress: ProgressState = { ...EMPTY_PROGRESS };
      let syncMsg = 'Mode lokal browser';
      let serverActiveContext: {
        lessonId?: number;
        questionId?: string;
        activeTab?: string;
      } | null = null;

      let activeCurriculum = curriculumRef.current;
      let activeHandbook = handbook;
      let activeMethodCards = methodCards;
      let activeUiConfig = uiConfig;
      try {
        const res = await fetch('/api/progress');
        if (res.ok) {
          const serverData = (await res.json()) as Partial<ProgressState> & {
            curriculum?: Lesson[];
            handbook?: HandbookEntry[];
            methodCards?: MethodCardItem[];
            uiConfig?: UiConfigBundle;
            activeContext?: { lessonId?: number; questionId?: string; activeTab?: string } | null;
          };
          if (Array.isArray(serverData?.curriculum) && serverData.curriculum.length > 0) {
            activeCurriculum = serverData.curriculum;
            curriculumRef.current = activeCurriculum;
            saveCachedJson(CURRICULUM_STORAGE_KEY, activeCurriculum);
          }
          if (Array.isArray(serverData?.handbook) && serverData.handbook.length > 0) {
            activeHandbook = serverData.handbook;
            saveCachedJson(HANDBOOK_STORAGE_KEY, activeHandbook);
          }
          if (Array.isArray(serverData?.methodCards) && serverData.methodCards.length > 0) {
            activeMethodCards = serverData.methodCards;
            saveCachedJson(METHODS_STORAGE_KEY, activeMethodCards);
          }
          if (serverData?.uiConfig) {
            activeUiConfig = serverData.uiConfig;
            saveCachedJson(UICONFIG_STORAGE_KEY, activeUiConfig);
          }
          serverActiveContext = serverData?.activeContext || null;
          const { merged, hasLocalNewer } = mergeLessonsProgress(
            serverData?.lessons || {},
            localData?.lessons || {}
          );
          const mergedHistory =
            Array.isArray(serverData?.history) &&
            serverData.history.length >= (localData?.history?.length || 0)
              ? serverData.history
              : Array.isArray(localData?.history)
              ? localData.history
              : [];

          nextProgress = {
            lessons: merged,
            history: mergedHistory,
            xp: serverData?.xp || localData?.xp || 0,
            updatedAt: serverData?.updatedAt || localData?.updatedAt || null,
            aiThreads: serverData?.aiThreads || localData?.aiThreads || {},
            customExamples: serverData?.customExamples || localData?.customExamples || {},
            exampleQa: serverData?.exampleQa || localData?.exampleQa || {},
          };
          syncMsg = 'Terhubung ke SQLite dev-english.db';
          if (hasLocalNewer) {
            nextProgress.xp = calculateLessonsStats(nextProgress.lessons, activeCurriculum);
            await syncProgressToServer(nextProgress);
          }
        } else if (localData) {
          nextProgress = { ...EMPTY_PROGRESS, ...localData };
        }
      } catch {
        if (localData) {
          nextProgress = { ...EMPTY_PROGRESS, ...localData };
        }
      }

      nextProgress.xp = calculateLessonsStats(nextProgress.lessons, activeCurriculum);
      if (!active) return;

      setCurriculum(activeCurriculum);
      setHandbook(activeHandbook);
      setMethodCards(activeMethodCards);
      setUiConfig(activeUiConfig);
      const localNav = loadSavedNav(activeCurriculum);
      let targetLessonId = localNav?.lessonId ?? activeCurriculum[0]?.id ?? 1;
      let targetQIdx = localNav?.questionIndex ?? 0;
      let targetTab = localNav?.activeTab ?? 'theory';

      if (!localNav && serverActiveContext?.lessonId != null) {
        const serverLesson = activeCurriculum.find((l) => l.id === Number(serverActiveContext?.lessonId));
        if (serverLesson) {
          targetLessonId = serverLesson.id;
          const foundIdx = serverActiveContext.questionId
            ? serverLesson.questions.findIndex((q) => q.id === serverActiveContext?.questionId)
            : -1;
          targetQIdx = foundIdx >= 0 ? foundIdx : 0;
          if (serverActiveContext.activeTab && VALID_TABS.has(serverActiveContext.activeTab)) {
            targetTab = serverActiveContext.activeTab;
          }
        }
      }

      const targetLesson = activeCurriculum.find((l) => l.id === targetLessonId);
      if (!targetLesson || targetLesson.locked) {
        const open = activeCurriculum.filter((l) => !l.locked);
        targetLessonId = (open.find((l) => !l.passed) || open[open.length - 1] || activeCurriculum[0])?.id ?? 0;
        targetQIdx = 0;
      }

      setCurrentLessonId(targetLessonId);
      setCurrentQuestionIndex(targetQIdx);
      setActiveTabState(targetTab);
      setProgress(nextProgress);
      setSyncStatus(syncMsg);
      applyHydration(targetLessonId, targetQIdx, nextProgress, targetTab, {
        syncServer: false,
        sourceCurriculum: activeCurriculum,
      });
    }

    init();
    return () => {
      active = false;
    };
  }, [applyHydration, syncProgressToServer]);

  const setActiveTab = useCallback(
    (nextTab: string) => {
      const safeTab = VALID_TABS.has(nextTab) ? nextTab : 'theory';
      setActiveTabState(safeTab);
      saveNavState({
        lessonId: currentLesson.id,
        activeTab: safeTab,
        questionIndex: currentQuestionIndex,
      });
      syncActiveContext(currentLesson, currentQuestion, getUserAnswer(currentQuestion), safeTab);
    },
    [currentLesson, currentQuestion, currentQuestionIndex, getUserAnswer, syncActiveContext]
  );

  const selectLesson = useCallback(
    (lessonId: number, tab: string | null = null, qIdx = 0) => {
      const nextTab = tab && VALID_TABS.has(tab) ? tab : activeTab;
      const lesson = curriculumRef.current.find((l) => l.id === lessonId) || curriculumRef.current[0];
      if (lesson?.locked) return;
      const safeIdx = Math.max(0, Math.min(qIdx, (lesson?.questions?.length || 1) - 1));
      setCurrentLessonId(lessonId);
      setCurrentQuestionIndex(safeIdx);
      if (tab) setActiveTabState(nextTab);
      applyHydration(lessonId, safeIdx, progressRef.current, nextTab);
    },
    [activeTab, applyHydration]
  );

  // Tombol Back/Forward browser: ikuti posisi di URL
  useEffect(() => {
    function onPop() {
      const p = getUrlParam('p');
      if (p === null) return;
      selectLesson(Number(p), getUrlParam('tab') || 'theory', Number(getUrlParam('q') || 1) - 1);
    }
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [selectLesson]);

  const selectQuestionIndex = useCallback(
    (qIdx: number) => {
      setCurrentQuestionIndex(qIdx);
      applyHydration(currentLessonId, qIdx, progressRef.current, activeTab);
    },
    [activeTab, currentLessonId, applyHydration]
  );

  const submitAiTutor = useCallback(
    async ({
      mode,
      text,
      fromChallengeSubmit = false,
      baseProgress = null,
      baseFeedback = null,
      responseFormatOverride,
      contextStyleOverride,
      exampleCountOverride,
      images = [],
    }: {
      mode: AiMode;
      text: string;
      images?: string[];
      fromChallengeSubmit?: boolean;
      baseProgress?: ProgressState | null;
      baseFeedback?: GradeResult | null;
      responseFormatOverride?: AiResponseFormat;
      contextStyleOverride?: AiContextStyle;
      exampleCountOverride?: number | null;
    }) => {
      // Hanya gambar tanpa teks: tetap boleh, AI diminta membahas gambarnya
      const cleanText =
        String(text || '').trim() || (images.length ? 'Jelaskan isi gambar ini dan hubungkan dengan soal ini.' : '');
      if (!cleanText) {
        setAiError(
          mode === 'check_sentence'
            ? 'Tulis 1 kalimat Bahasa Inggris terlebih dahulu.'
            : 'Tulis pertanyaan terlebih dahulu.'
        );
        return;
      }

      const lesson = currentLesson;
      const q = currentQuestion;
      if (!lesson || !q) return;

      setAiLoading(true);
      setAiError('');
      // Tampilkan pertanyaan langsung di chat selagi AI berpikir
      setAiPending({ text: cleanText, mode, images });
      // Kolom langsung kosong seperti aplikasi chat (dikembalikan kalau batal/gagal)
      if (!fromChallengeSubmit) {
        if (mode === 'check_sentence') setAiSentenceText('');
        else setAiQuestionText('');
      }
      aiAbortRef.current?.abort();
      const controller = new AbortController();
      aiAbortRef.current = controller;

      try {
        const res = await fetch('/api/ai-ask', {
          signal: controller.signal,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lessonId: lesson.id,
            questionId: q.id,
            mode,
            userQuestion: cleanText,
            sentence: cleanText,
            currentAnswer: getUserAnswer(q),
            exampleCount:
              exampleCountOverride !== undefined
                ? exampleCountOverride
                : aiExampleCount === 'auto'
                ? null
                : Number(aiExampleCount),
            responseFormat: responseFormatOverride ?? aiResponseFormat,
            contextStyle: contextStyleOverride ?? aiContextStyle,
            images,
          }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          error?: string;
          result: AiEvaluationResult;
          thread?: ProgressState['aiThreads'][string];
          customExamples?: RealCaseExample[];
        };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }

        const prev = baseProgress || progressRef.current;
        const nextLessons = structuredClone(prev.lessons || {});
        const nextHistory = [...(prev.history || [])];

        if (mode === 'check_sentence' && q.type === 'challenge') {
          if (!nextLessons[lesson.id]) {
            nextLessons[lesson.id] = { answers: {}, completed: false, score: 0 };
          }
          if (nextLessons[lesson.id].answers?.[q.id]) {
            nextLessons[lesson.id].answers[q.id].passed = Boolean(data.result.passed);
            nextLessons[lesson.id].answers[q.id].isAlmost = data.result.verdict === 'HAMPIR_BENAR';
            nextLessons[lesson.id].answers[q.id].aiEvaluation = data.result;
          }
          if (nextHistory[0]?.questionId === q.id) {
            nextHistory[0] = { ...nextHistory[0], passed: Boolean(data.result.passed) };
          }
          const updatedFb = buildAiEvaluationFeedback(
            baseFeedback || gradeAnswer(q, cleanText, lesson),
            data.result,
            cleanText
          );
          setLastFeedback(updatedFb);
        }

        const nextXp = calculateLessonsStats(nextLessons, curriculumRef.current);
        const nextProgress: ProgressState = {
          ...prev,
          lessons: nextLessons,
          history: nextHistory,
          xp: nextXp,
          aiThreads: { ...(prev.aiThreads || {}), [q.id]: data.thread || [] },
          customExamples: Array.isArray(data.customExamples)
            ? { ...(prev.customExamples || {}), [q.id]: data.customExamples }
            : prev.customExamples || {},
        };

        setProgress(nextProgress);
        saveLocalProgress(nextProgress);

        if (mode === 'qa') {
          setAiQuestionText('');
        } else if (!fromChallengeSubmit) {
          setAiSentenceText('');
        }
      } catch (err) {
        if (controller.signal.aborted) {
          // Dibatalkan siswa: kembalikan teksnya ke kolom supaya bisa diubah/dikirim ulang
          if (mode === 'check_sentence') setAiSentenceText(cleanText);
          else setAiQuestionText(cleanText);
        } else {
          setAiError(err instanceof Error ? err.message : 'Gagal menghubungi Antigravity AI.');
          if (!fromChallengeSubmit) {
            if (mode === 'check_sentence') setAiSentenceText(cleanText);
            else setAiQuestionText(cleanText);
          }
        }
      } finally {
        if (aiAbortRef.current === controller) {
          aiAbortRef.current = null;
          setAiLoading(false);
          setAiPending(null);
        }
      }
    },
    [aiContextStyle, aiExampleCount, aiResponseFormat, currentLesson, currentQuestion, getUserAnswer]
  );

  const submitCurrentQuestion = useCallback(async () => {
    const lesson = currentLesson;
    const q = currentQuestion;
    if (!lesson || !q) return;

    const userAnswer = getUserAnswer(q);
    const result = gradeAnswer(q, userAnswer, lesson);
    setLastFeedback(result);

    const prev = progressRef.current;
    const nextLessons = structuredClone(prev.lessons || {});
    if (!nextLessons[lesson.id]) {
      nextLessons[lesson.id] = { answers: {}, completed: false, score: 0 };
    }
    if (!nextLessons[lesson.id].answers) nextLessons[lesson.id].answers = {};

    nextLessons[lesson.id].answers[q.id] = {
      questionId: q.id,
      prompt: q.prompt,
      type: q.type,
      userAnswer,
      passed: result.passed,
      isAlmost: result.isAlmost,
      mistakeTag: result.mistakeTag,
      feedback: result,
      answeredAt: new Date().toISOString(),
    };

    const nextHistory = [
      {
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        questionId: q.id,
        prompt: q.prompt,
        userAnswer,
        passed: result.passed,
        mistakeTag: result.mistakeTag,
        timestamp: new Date().toISOString(),
      },
      ...(prev.history || []),
    ].slice(0, 60);

    const nextXp = calculateLessonsStats(nextLessons, curriculumRef.current);
    const nextProgress: ProgressState = {
      ...prev,
      lessons: nextLessons,
      history: nextHistory,
      xp: nextXp,
    };

    setProgress(nextProgress);
    const syncPromise = syncProgressToServer(nextProgress, lesson.id);
    syncActiveContext(lesson, q, userAnswer, activeTab);

    // Soal ketik: kalau tidak sama persis dengan kunci, AI yang memutuskan (tanpa menahan siswa)
    if (q.type === 'typing' && !result.passed && result.mistakeTag !== 'empty') {
      void syncPromise.then(() => gradeTypingWithAi(lesson.id, q.id, userAnswer, result));
    }

    if (q.type === 'challenge' && result.mistakeTag !== 'empty') {
      setAiSentenceText(userAnswer);
      await syncPromise;
      await submitAiTutor({
        mode: 'check_sentence',
        text: userAnswer,
        fromChallengeSubmit: true,
        baseProgress: nextProgress,
        baseFeedback: result,
      });
    }
  }, [activeTab, currentLesson, currentQuestion, getUserAnswer, submitAiTutor, syncActiveContext, syncProgressToServer]);

  const [aiGrading, setAiGrading] = useState<Record<string, 'pending' | 'done' | 'error'>>({});

  const gradeTypingWithAi = useCallback(
    async (lessonId: number, questionId: string, userAnswer: string, localResult: GradeResult) => {
      setAiGrading((prev) => ({ ...prev, [questionId]: 'pending' }));
      try {
        const res = await fetch('/api/ai-grade', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lessonId, questionId, userAnswer }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          passed: boolean;
          verdict: string;
          evaluation: Record<string, any>;
          curriculum?: Lesson[];
          error?: string;
        };
        if (!res.ok || !data.ok) throw new Error(data.error || 'HTTP ' + res.status);

        const ev = data.evaluation || {};
        const feedback: GradeResult = {
          ...localResult,
          passed: data.passed,
          isAlmost: data.verdict === 'HAMPIR_BENAR',
          status: data.passed ? 'ok' : 'err',
          title: data.passed
            ? data.verdict === 'HAMPIR_BENAR'
              ? 'Hampir sempurna, dinilai benar oleh AI'
              : 'Benar, dinilai oleh AI'
            : 'Belum tepat menurut AI',
          message: [ev.why, ev.correction ? `Perbaikan: <strong>${ev.correction}</strong>` : '']
            .filter(Boolean)
            .join(' '),
          mistakeTag: data.passed ? null : localResult.mistakeTag,
        };

        const prev = progressRef.current;
        const nextLessons = structuredClone(prev.lessons || {});
        const ans = nextLessons[lessonId]?.answers?.[questionId];
        // Siswa mungkin sudah menjawab ulang; jangan timpa jawaban yang lebih baru
        if (ans && ans.userAnswer === userAnswer) {
          nextLessons[lessonId].answers[questionId] = {
            ...ans,
            passed: data.passed,
            isAlmost: feedback.isAlmost,
            mistakeTag: feedback.mistakeTag,
            feedback,
            aiEvaluation: ev as any,
          };
          const nextProgress = {
            ...prev,
            lessons: nextLessons,
            xp: calculateLessonsStats(nextLessons, curriculumRef.current),
          };
          progressRef.current = nextProgress;
          setProgress(nextProgress);
          saveLocalProgress(nextProgress);
          setLastFeedback((cur) =>
            cur && cur.fullSentence === localResult.fullSentence && cur.message === localResult.message ? feedback : cur
          );
        }
        applyServerCurriculum(data.curriculum);
        setAiGrading((p) => ({ ...p, [questionId]: 'done' }));
      } catch {
        setAiGrading((p) => ({ ...p, [questionId]: 'error' }));
      }
    },
    [applyServerCurriculum]
  );

  // null = belum dimuat (pilihan tema awal belum boleh muncul)
  const [themeStatus, setThemeStatus] = useState<ThemeStatus | null>(null);
  const readThemeStatus = (d: any): ThemeStatus => ({
    theme: parseTheme(d.theme),
    chosen: !!d.chosen,
    locked: !!d.locked,
    reason: String(d.reason || ''),
  });
  useEffect(() => {
    fetch('/api/theme')
      .then((r) => r.json())
      .then((d) => d.ok && setThemeStatus(readThemeStatus(d)))
      .catch(() => {});
  }, [progress.history.length]);

  const changeTheme = useCallback(
    async (next: ThemeId) => {
      const res = await fetch('/api/theme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: next }),
      });
      const data = (await res.json()) as { ok: boolean; curriculum?: Lesson[]; error?: string };
      if (!data.ok) throw new Error(data.error || 'Gagal ganti tema');
      setThemeStatus(readThemeStatus(data));
      applyServerCurriculum(data.curriculum);
      applyHydration(currentLessonId, 0, progressRef.current, activeTab, { sourceCurriculum: data.curriculum });
    },
    [applyHydration, applyServerCurriculum, currentLessonId, activeTab]
  );

  const requestNewSet = useCallback(
    async (lessonId: number) => {
      const res = await fetch('/api/lesson/new-set', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lessonId }),
      });
      const data = (await res.json()) as { ok: boolean; curriculum?: Lesson[]; error?: string };
      if (!data.ok) throw new Error(data.error || 'Gagal mengambil set baru');
      applyServerCurriculum(data.curriculum);
      setCurrentQuestionIndex(0);
      applyHydration(lessonId, 0, progressRef.current, 'quiz', { sourceCurriculum: data.curriculum });
    },
    [applyHydration, applyServerCurriculum]
  );

  const generateMoreExamples = useCallback(async () => {
    if (aiExamplesLoading || !currentLesson || !currentQuestion) return;
    setAiExamplesLoading(true);
    setAiError('');

    try {
      const res = await fetch('/api/ai-ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lessonId: currentLesson.id,
          questionId: currentQuestion.id,
          mode: 'generate_examples',
          currentAnswer: getUserAnswer(currentQuestion),
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        error?: string;
        result?: { why?: string };
        customExamples?: RealCaseExample[];
      };
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);

      const prev = progressRef.current;
      const nextLessons = structuredClone(prev.lessons || {});
      if (data.result?.why && nextLessons[currentLesson.id]?.answers?.[currentQuestion.id]) {
        const ans = nextLessons[currentLesson.id].answers[currentQuestion.id];
        ans.aiEvaluation = { ...(ans.aiEvaluation || {}), why: data.result.why };
        setLastFeedback((prevFb) =>
          prevFb?.deep ? { ...prevFb, deep: { ...prevFb.deep, why: data.result!.why! } } : prevFb
        );
      }

      const nextProgress: ProgressState = {
        ...prev,
        lessons: nextLessons,
        customExamples: {
          ...(prev.customExamples || {}),
          [currentQuestion.id]: data.customExamples || [],
        },
      };
      setProgress(nextProgress);
      saveLocalProgress(nextProgress);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Gagal membuat contoh tambahan dari AI.');
    } finally {
      setAiExamplesLoading(false);
    }
  }, [aiExamplesLoading, currentLesson, currentQuestion, getUserAnswer]);

  const askAboutExample = useCallback(
    async (exampleItem: RealCaseExample) => {
      const exampleEn = String(exampleItem?.en || '').trim();
      const questionText = String(aiExampleDrafts[exampleEn] || '').trim();
      if (!exampleEn || !currentLesson || !currentQuestion) return;
      if (!questionText) {
        setAiError(`Tulis pertanyaan untuk contoh "${exampleEn}" terlebih dahulu.`);
        return;
      }
      if (aiExampleAskTarget) return;

      setAiExampleAskTarget(exampleEn);
      setAiError('');

      try {
        const res = await fetch('/api/ai-ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lessonId: currentLesson.id,
            questionId: currentQuestion.id,
            mode: 'ask_example',
            userQuestion: questionText,
            currentAnswer: getUserAnswer(currentQuestion),
            exampleContext: {
              context: exampleItem.context || '',
              en: exampleEn,
              id: exampleItem.id || '',
              reason: exampleItem.reason || '',
            },
          }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          error?: string;
          exampleQa?: ProgressState['exampleQa'][string];
        };
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);

        const prev = progressRef.current;
        const nextProgress: ProgressState = {
          ...prev,
          exampleQa: {
            ...(prev.exampleQa || {}),
            [currentQuestion.id]: data.exampleQa || {},
          },
        };
        setProgress(nextProgress);
        setAiExampleDrafts((drafts) => ({ ...drafts, [exampleEn]: '' }));
        saveLocalProgress(nextProgress);
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Gagal menjawab pertanyaan tentang contoh kalimat.');
      } finally {
        setAiExampleAskTarget('');
      }
    },
    [aiExampleAskTarget, aiExampleDrafts, currentLesson, currentQuestion, getUserAnswer]
  );

  const toggleLegoWord = useCallback((bankIdx: number) => {
    setLegoSelectedIndices((prev) => [...prev, bankIdx]);
  }, []);

  const removeLegoOrder = useCallback((orderIdx: number) => {
    setLegoSelectedIndices((prev) => prev.filter((_, i) => i !== orderIdx));
  }, []);

  const clearLego = useCallback(() => {
    setLegoSelectedIndices([]);
  }, []);

  const useVerbTemplate = useCallback((usageText: string) => {
    setAiMode('check_sentence');
    setAiSentenceText(usageText);
    setAiError('');
  }, []);

  const deleteAiTurn = useCallback(
    async (msg: AiThreadMessage, msgIdx: number) => {
      const q = currentQuestion;
      if (!q) return;

      const prev = progressRef.current;
      const existingThread = prev.aiThreads?.[q.id] || [];
      const removeCount = existingThread[msgIdx + 1]?.role === 'ai' ? 2 : 1;
      const optimisticThread = existingThread.filter(
        (_, i) => i < msgIdx || i >= msgIdx + removeCount
      );

      const optimisticProgress: ProgressState = {
        ...prev,
        aiThreads: {
          ...(prev.aiThreads || {}),
          [q.id]: optimisticThread,
        },
      };
      setProgress(optimisticProgress);
      saveLocalProgress(optimisticProgress);

      try {
        const res = await fetch('/api/ai-thread-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            questionId: q.id,
            messageId: msg.id ?? null,
            createdAt: msg.createdAt ?? null,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; thread?: AiThreadMessage[] };
        if (res.ok && data.ok && Array.isArray(data.thread)) {
          const synced: ProgressState = {
            ...progressRef.current,
            aiThreads: {
              ...(progressRef.current.aiThreads || {}),
              [q.id]: data.thread,
            },
          };
          setProgress(synced);
          saveLocalProgress(synced);
        }
      } catch {
        // Optimistic delete stays saved in localStorage when offline
      }
    },
    [currentQuestion]
  );

  const importHandbookWord = useCallback(
    async (word: string): Promise<{ entry: HandbookEntry | null; created: boolean; error?: string }> => {
      const clean = String(word || '').trim();
      if (!clean) return { entry: null, created: false, error: 'Masukkan kata terlebih dahulu.' };
      setHandbookImportLoading(true);
      try {
        const res = await fetch('/api/handbook/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ word: clean }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          entry?: HandbookEntry;
          created?: boolean;
          error?: string;
        };
        if (!res.ok || !data?.entry) {
          return {
            entry: null,
            created: false,
            error: data?.error || 'Kata belum ditemukan di kamus internet.',
          };
        }
        const savedEntry = data.entry;
        setHandbook((prev) => {
          const filtered = prev.filter((item) => item.id !== savedEntry.id);
          const next = [savedEntry, ...filtered];
          saveCachedJson(HANDBOOK_STORAGE_KEY, next);
          return next;
        });
        return { entry: savedEntry, created: Boolean(data.created) };
      } catch {
        return { entry: null, created: false, error: 'Koneksi ke server/internet sedang terganggu.' };
      } finally {
        setHandbookImportLoading(false);
      }
    },
    []
  );

  const syncHandbookFromInternet = useCallback(
    async (limit = 12): Promise<{ addedCount: number; remainingQueue: number; error?: string }> => {
      setHandbookImportLoading(true);
      try {
        const res = await fetch('/api/handbook/sync-internet', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ limit }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          added?: HandbookEntry[];
          remainingQueue?: number;
          error?: string;
        };
        if (!res.ok) {
          return {
            addedCount: 0,
            remainingQueue: 0,
            error: data?.error || 'Gagal mengambil kata dari internet.',
          };
        }
        const addedEntries = Array.isArray(data?.added) ? data.added : [];
        if (addedEntries.length > 0) {
          setHandbook((prev) => {
            const existingIds = new Set(addedEntries.map((e) => e.id));
            const next = [...addedEntries, ...prev.filter((e) => !existingIds.has(e.id))];
            saveCachedJson(HANDBOOK_STORAGE_KEY, next);
            return next;
          });
        }
        return {
          addedCount: addedEntries.length,
          remainingQueue: Number(data?.remainingQueue || 0),
        };
      } catch {
        return {
          addedCount: 0,
          remainingQueue: 0,
          error: 'Koneksi internet tidak tersedia saat ini.',
        };
      } finally {
        setHandbookImportLoading(false);
      }
    },
    []
  );

  return {
    LESSONS: curriculum,
    HANDBOOK: handbook,
    METHOD_CARDS: methodCards,
    UI_CONFIG: uiConfig,
    handbookImportLoading,
    currentLessonId,
    currentLesson,
    activeTab,
    setActiveTab,
    currentQuestionIndex,
    currentQuestion,
    speechRate,
    toggleSpeechRate: () => setSpeechRate((r) => (r === 1.0 ? 0.75 : 1.0)),
    focusMode,
    toggleFocusMode: () => setFocusMode((f) => !f),
    progress,
    syncStatus,
    selectedMcq,
    setSelectedMcq,
    legoSelectedIndices,
    toggleLegoWord,
    removeLegoOrder,
    clearLego,
    typingText,
    setTypingText: (text: string) => {
      setTypingText(text);
      if (currentQuestion) writeDraft(currentQuestion.id, text);
    },
    lastFeedback,
    aiMode,
    setAiMode,
    aiExampleCount,
    setAiExampleCount,
    aiResponseFormat,
    setAiResponseFormat,
    aiContextStyle,
    setAiContextStyle,
    aiQuestionText,
    setAiQuestionText,
    aiSentenceText,
    setAiSentenceText,
    aiLoading,
    aiPending,
    cancelAi,
    aiExamplesLoading,
    aiExampleAskTarget,
    aiExampleDrafts,
    setExampleDraft: (key: string, val: string) =>
      setAiExampleDrafts((prev) => ({ ...prev, [key]: val })),
    aiError,
    setAiError,
    selectLesson,
    selectQuestionIndex,
    submitCurrentQuestion,
    submitAiTutor,
    generateMoreExamples,
    askAboutExample,
    useVerbTemplate,
    deleteAiTurn,
    importHandbookWord,
    syncHandbookFromInternet,
    syncProgressToServer: () => syncProgressToServer(progressRef.current),
    aiGrading,
    requestNewSet,
    themeStatus,
    changeTheme,
    currentUserAnswer: getUserAnswer(currentQuestion),
  };
}
