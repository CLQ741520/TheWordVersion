export type WordbookStatus = "learning" | "mastered";

export interface WordbookItem {
  id: number;
  word: string;
  phonetic: string;
  /** 英式音标；与美式音标不同时前端才显示发音切换 */
  phonetic_uk?: string;
  phonetic_us?: string;
  translation: string;
  source: string;
  status: WordbookStatus;
  repetitions: number;
  ease: number;
  interval_days: number;
  due_at: string | null;
  last_review_at: string | null;
  review_count: number;
  correct_count: number;
  wrong_count: number;
  created_at: string;
  updated_at: string;
}

export interface WordbookListResponse {
  items: WordbookItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AddWordbookResult {
  success: boolean;
  added: number;
  skipped: number;
  items: WordbookItem[];
}

export type ReviewQueueMode = "due" | "wrong" | "practice";

export interface ReviewQueueResponse {
  items: WordbookItem[];
  dueCount: number;
  totalCount: number;
  mode?: ReviewQueueMode;
}

export type ReviewQuality = 0 | 1 | 2;

export interface ReviewNextState {
  repetitions: number;
  ease: number;
  interval_days: number;
  due_at: string;
  status: WordbookStatus;
}

export type QuizType = "en2zh" | "zh2en" | "spelling";

export interface QuizQuestion {
  id: number;
  word: string;
  phonetic: string;
  translation: string;
  type: QuizType;
  prompt: string;
  answer: string;
  options: string[];
  hint?: string;
}

export interface QuizResponse {
  questions: QuizQuestion[];
  message?: string;
}

export type QuizMode = "choice" | "spelling";

/** 测验历史列表项（一次测验的汇总） */
export interface QuizHistoryItem {
  id: number;
  mode: QuizMode;
  questionCount: number;
  answeredCount: number;
  correctCount: number;
  createdAt: string;
}

/** 测验历史明细中的一道题 */
export interface QuizHistoryAnswer {
  word: string;
  phonetic: string;
  translation: string;
  type: QuizType;
  answer: string;
  userAnswer: string;
  correct: boolean;
}

/** 测验历史详情（汇总 + 逐题作答） */
export interface QuizHistoryDetail extends QuizHistoryItem {
  items: QuizHistoryAnswer[];
}

export interface QuizHistoryResponse {
  items: QuizHistoryItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface StudyRecord {
  word: string;
  action: string;
  quality: number | null;
  created_at: string;
}

export interface TopWrongWord {
  word: string;
  phonetic: string;
  translation: string;
  wrong_count: number;
}

export interface ActivityDay {
  date: string;
  count: number;
  /** 当天新增收录的单词数（旧接口可能不返回） */
  added?: number;
}

export interface ActivityResponse {
  days: ActivityDay[];
  total: number;
  activeDays: number;
  maxCount: number;
  longestStreak: number;
}

export interface StatsResponse {
  wordbookTotal: number;
  masteredCount: number;
  learningCount: number;
  dueCount: number;
  todayStudied: number;
  todayAdded: number;
  totalAdded: number;
  practiceTotal: number;
  accuracy: number;
  masteryRate: number;
  streakDays: number;
  last14Days: { date: string; count: number }[];
  topWrongWords: TopWrongWord[];
  recentRecords: StudyRecord[];
}
