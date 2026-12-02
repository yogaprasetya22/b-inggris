export type QuestionType = 'mcq' | 'lego' | 'typing' | 'challenge';

export interface Question {
  id: string;
  type: QuestionType;
  caseTitle?: string;
  prompt: string;
  instruction: string;
  template?: string;
  options?: string[];
  words?: string[];
  acceptedAnswers?: string[];
  requiredKeywords?: string[];
  placeholder?: string;
  hint: string;
  explanation?: string;
  deepExplanation?: QuestionDeepExplanation | null;
}

export interface FormulaBlock {
  type: string;
  text: string;
}

export interface FormulaExample {
  en: string;
  id: string;
}

export interface LessonFormula {
  label: string;
  blocks: FormulaBlock[];
  examples: FormulaExample[];
}

export interface CheatSheetGroup {
  group: string;
  color?: string;
  items: FormulaExample[];
}

export interface Lesson {
  id: number;
  week: string;
  title: string;
  subtitle: string;
  storyArc?: string;
  goal: string;
  goldenRule: string;
  formulas: LessonFormula[];
  cheatSheet: CheatSheetGroup[];
  questions: Question[];
  /** Diisi server per siswa */
  locked?: boolean;
  lockedReason?: string;
  passed?: boolean;
  attempt?: number;
  /** Skor terbaik (0-1) dari semua percobaan, supaya XP tidak turun saat latihan ulang */
  bestScore?: number;
  setSource?: 'ai' | 'fallback' | 'legacy';
}

export interface RealCaseExample {
  context: string;
  en: string;
  id: string;
  reason: string;
  source?: string;
}

export interface QuestionDeepExplanation {
  fullSentence: string;
  why: string;
  realCases: RealCaseExample[];
}

export interface AiEvaluationResult {
  mode?: string;
  verdict?: 'BENAR' | 'HAMPIR_BENAR' | 'SALAH' | string;
  passed?: boolean;
  reply?: string;
  correction?: string;
  naturalTip?: string;
  why?: string;
  realCases?: RealCaseExample[];
}

export interface GradeResult {
  passed: boolean;
  isAlmost: boolean;
  status: 'ok' | 'warn' | 'err';
  title: string;
  message: string;
  mistakeTag: string | null;
  fullSentence: string;
  deep: QuestionDeepExplanation | null;
  aiSummaryReply?: string;
  aiCorrection?: string;
  aiNaturalTip?: string;
}

export interface SavedAnswer {
  questionId: string;
  prompt: string;
  type: QuestionType | string;
  userAnswer: string;
  passed: boolean;
  isAlmost: boolean;
  mistakeTag: string | null;
  feedback?: GradeResult | null;
  aiEvaluation?: AiEvaluationResult | null;
  answeredAt: string;
}

export interface LessonProgress {
  answers: Record<string, SavedAnswer>;
  completed: boolean;
  score: number;
}

export interface HistoryEntry {
  lessonId: number;
  lessonTitle: string;
  questionId: string;
  prompt: string;
  userAnswer: string;
  passed: boolean;
  mistakeTag: string | null;
  timestamp: string;
}

export type AiResponseFormat =
  | 'auto'
  | 'real_cases'
  | 'vocab_list'
  | 'comparison'
  | 'common_mistakes'
  | 'mini_dialog'
  | 'practice'
  | 'explanation';

export type AiContextStyle = 'auto' | 'coding' | 'daily';

export interface AiThreadExample {
  en: string;
  /** Format latihan: kunci jawaban untuk bagian ___ (atau kalimat utuh) */
  answer?: string;
  acceptedAnswers?: string[];
  /** blank = isi bagian ___, sentence = tulis kalimat utuh dari kalimat Indonesia */
  kind?: 'mcq' | 'lego' | 'blank' | 'sentence' | 'challenge';
  /** Latihan: penjelasan yang sudah disiapkan AI saat soal dibuat (dipakai tanpa memanggil AI lagi) */
  explainCorrect?: string;
  explainWrong?: string;
  tip?: string;
  /** Pilihan ganda: penjelasan kenapa tiap pilihan salah, per teks pilihan */
  optionNotes?: Record<string, string>;
  /** Latihan pilihan ganda */
  options?: string[];
  /** Latihan susun kata: balok yang sudah diacak */
  words?: string[];
  /** Latihan bebas: kata kunci pola */
  requiredKeywords?: string[];
  /** Perbandingan: penanda peran kata di contoh, mis. "Subject: I · Object: the bug" */
  labels?: string;
  /** Perbandingan: situasi nyata tempat kalimat contoh dipakai */
  realCase?: string;
  hint?: string;
  id?: string;
  usage?: string;
  context?: string;
  reason?: string;
  wrong?: string;
  right?: string;
  speaker?: string;
  aspect?: string;
  left?: string;
}

export interface AiThreadMeta {
  responseFormat?: Exclude<AiResponseFormat, 'auto'>;
  contextStyle?: AiContextStyle;
  leftTitle?: string;
  rightTitle?: string;
}

export interface AiThreadMessage {
  id?: number;
  role: 'user' | 'ai';
  mode?: string;
  text: string;
  createdAt?: string;
  responseFormat?: Exclude<AiResponseFormat, 'auto'>;
  meta?: AiThreadMeta | null;
  evaluation?: AiEvaluationResult | null;
  examples?: AiThreadExample[];
  exampleEn?: string;
  exampleId?: string;
  /** Gambar yang ditempel siswa (data URL, sudah diperkecil di browser) */
  images?: string[];
}

export interface ExampleQaMini {
  en: string;
  id?: string;
}

export interface ExampleQaEntry {
  userQuestion: string;
  aiReply: string;
  miniExamples?: ExampleQaMini[];
  miniExampleEn?: string;
  miniExampleId?: string;
  createdAt?: string;
}

export interface HandbookExample {
  en: string;
  id: string;
  context?: string;
}

export type HandbookLevel = 'Dasar' | 'Menengah' | 'Coding Praktis';

export type GrammarRoleType =
  | 'subject'
  | 'verb'
  | 'object'
  | 'bridge'
  | 'adjective'
  | 'article'
  | 'prep'
  | 'connector'
  | 'extra';

export interface GrammarSlotGuide {
  slot: string;
  roleTitle: string;
  roleType: GrammarRoleType;
  meaning: string;
  examplesText: string;
}

export interface ExampleWordToken {
  word: string;
  role: string;
  roleType: GrammarRoleType;
  note: string;
}

export interface HandbookBreakdown {
  slotGuides: GrammarSlotGuide[];
  sentenceTokens: ExampleWordToken[][];
}

export interface HandbookEntry {
  id: string;
  keyword: string;
  aliases: string[];
  meaningId: string;
  category: string;
  level?: HandbookLevel;
  source?: 'curated' | 'internet';
  phonetic?: string;
  audioUrl?: string;
  partOfSpeech?: string;
  quickFormula: string;
  simpleExplain: string;
  trapNote: string;
  examples: HandbookExample[];
  breakdown?: HandbookBreakdown;
  lessonId: number;
}

export interface MethodCardItem {
  id: string;
  tag: string;
  title: string;
  desc: string;
  action: string;
}

export interface AiQuickChipConfig {
  label: string;
  prompt: string;
  format?: AiResponseFormat;
}

export interface UiOptionItem {
  value: string;
  label: string;
}

export interface UiConfigBundle {
  appTitle: string;
  appSubtitle: string;
  routineTitle: string;
  routineSteps: string[];
  handbookQuickChips: string[];
  handbookLevels: Array<'Semua' | HandbookLevel>;
  aiQuickChips: AiQuickChipConfig[];
  aiFormatLabels: Record<Exclude<AiResponseFormat, 'auto'>, string>;
  aiFormatOptions: UiOptionItem[];
  aiContextOptions: UiOptionItem[];
  aiExampleCounts: UiOptionItem[];
  questionTypeLabels: Record<string, string>;
  mistakeLabels: Record<string, string>;
  internetWordQueue: string[];
}

export interface ProgressState {
  lessons: Record<string, LessonProgress>;
  history: HistoryEntry[];
  xp: number;
  updatedAt: string | null;
  aiThreads: Record<string, AiThreadMessage[]>;
  customExamples: Record<string, RealCaseExample[]>;
  exampleQa: Record<string, Record<string, ExampleQaEntry[]>>;
}
