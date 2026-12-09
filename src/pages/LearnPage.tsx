import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  BookOpen,
  Check,
  Eye,
  Flame,
  Loader2,
  Play,
  RotateCcw,
  Timer,
  Trophy,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";

import { useLocalStorage } from "@/hooks/useLocalStorage";
import { formatDueLabel } from "@/lib/date";
import { fetchReviewQueue, fetchStats, submitReview } from "@/services/studyService";
import type {
  ReviewNextState,
  ReviewQuality,
  ReviewQueueMode,
  WordbookItem,
} from "@/types/study";
import { isTouchOrNative } from "@/utils/platform";
import { canSpeak, speakWord, type Accent } from "@/utils/speech";

interface Tally {
  known: number;
  fuzzy: number;
  forgot: number;
}

const EMPTY_TALLY: Tally = { known: 0, fuzzy: 0, forgot: 0 };

const QUALITY_OPTIONS: {
  quality: ReviewQuality;
  label: string;
  className: string;
  key: string;
}[] = [
  { quality: 0, label: "忘记", className: "again", key: "1" },
  { quality: 1, label: "模糊", className: "hard", key: "2" },
  { quality: 2, label: "认识", className: "easy", key: "3" },
];

type LearnTab = "learn" | "special";

const TAB_LABELS: Record<LearnTab, string> = {
  learn: "生词本学习",
  special: "专项复习",
};

const TAB_TEXT: Record<
  LearnTab,
  {
    eyebrow: string;
    description: string;
    progressLabel: string;
    emptyEyebrow: string;
    emptyTitle: string;
    doneTitle: string;
    doneDescription: (count: number, accuracy: string) => string;
    answeredLabel: string;
  }
> = {
  learn: {
    eyebrow: "间隔重复",
    description: "学习到期单词：点击卡片查看释义，根据记忆程度评分，系统会自动安排下一次复习。",
    progressLabel: "今日学习进度",
    emptyEyebrow: "今日完成",
    emptyTitle: "暂无到期单词",
    doneTitle: "本轮学习完成",
    doneDescription: (count, accuracy) =>
      `你学习了 ${count} 个单词，认识率 ${accuracy}。`,
    answeredLabel: "已学习",
  },
  special: {
    eyebrow: "错词强化",
    description: "针对测验答错的单词进行强化复习，评分后系统会重新安排复习时间。",
    progressLabel: "专项复习进度",
    emptyEyebrow: "错词强化",
    emptyTitle: "暂无错词",
    doneTitle: "本轮专项复习完成",
    doneDescription: (count, accuracy) =>
      `你复习了 ${count} 个错词，认识率 ${accuracy}。`,
    answeredLabel: "已复习",
  },
};

export default function LearnPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // 兼容旧参数 mode=wrong（原复习页错词模式）
  const tab: LearnTab =
    searchParams.get("mode") === "special" || searchParams.get("mode") === "wrong"
      ? "special"
      : "learn";
  const queueMode: ReviewQueueMode = tab === "special" ? "wrong" : "due";
  const copy = TAB_TEXT[tab];

  const [loading, setLoading] = useState(true);
  // 接口通常几百毫秒内返回；加载提示延迟出现，避免快速加载时文字一闪而过
  const [showLoading, setShowLoading] = useState(false);
  const [queue, setQueue] = useState<WordbookItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [tally, setTally] = useState<Tally>(EMPTY_TALLY);
  const [streak, setStreak] = useState(0);
  const [lastFeedback, setLastFeedback] = useState<ReviewNextState | null>(null);
  const [streakDays, setStreakDays] = useState<number | null>(null);

  const [globalAccent] = useLocalStorage<Accent>("asywl:accent", "US");
  const [accent, setAccent] = useState<Accent>(globalAccent);
  const speakable = useMemo(() => canSpeak(), []);

  const switchTab = (next: LearnTab) => {
    if (next === tab) return;
    // 保留 URL 上的其他参数（如桌面版注入的 asywl-client-id）
    const params = new URLSearchParams(searchParams);
    params.delete("mode");
    if (next === "special") params.set("mode", "special");
    setSearchParams(params, { replace: true });
  };

  const load = useCallback(
    async (practice = false) => {
      setLoading(true);
      try {
        // practice：从生词本随机取一组，不受「到期时间」限制，用于「开始新一轮」。
        const result = await fetchReviewQueue(50, practice ? "practice" : queueMode);
        setQueue(result.items);
        setTotalCount(result.totalCount);
        setIndex(0);
        setRevealed(false);
        setTally(EMPTY_TALLY);
        setStreak(0);
        setLastFeedback(null);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "获取学习队列失败");
      } finally {
        setLoading(false);
      }
    },
    [queueMode]
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!loading) {
      setShowLoading(false);
      return;
    }
    const timer = window.setTimeout(() => setShowLoading(true), 400);
    return () => window.clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    fetchStats()
      .then((stats) => setStreakDays(stats.streakDays))
      .catch(() => setStreakDays(null));
  }, []);

  const finished = index >= queue.length;
  const current = finished ? null : queue[index];
  const phoneticUK = current?.phonetic_uk || "";
  const phoneticUS = current?.phonetic_us || "";
  // 只有英美音标都存在且不同时才值得提供切换
  const hasAccentChoice = Boolean(phoneticUK && phoneticUS && phoneticUK !== phoneticUS);
  const shownPhonetic = hasAccentChoice
    ? accent === "UK"
      ? phoneticUK
      : phoneticUS
    : current?.phonetic ?? "";
  const answered = tally.known + tally.fuzzy + tally.forgot;
  const sessionAcc = answered > 0 ? Math.round((tally.known / answered) * 100) : null;
  const progress = queue.length > 0 ? (Math.min(index, queue.length) / queue.length) * 100 : 0;

  const verdict = useMemo(() => {
    if (!lastFeedback) return "";
    return `${lastFeedback.interval_days} 天后`;
  }, [lastFeedback]);

  const handleQuality = useCallback(
    async (quality: ReviewQuality) => {
      if (!current || submitting) return;
      setSubmitting(true);
      try {
        const next = await submitReview(current.id, quality);
        setLastFeedback(next);
        setTally((prev) => ({
          known: prev.known + (quality === 2 ? 1 : 0),
          fuzzy: prev.fuzzy + (quality === 1 ? 1 : 0),
          forgot: prev.forgot + (quality === 0 ? 1 : 0),
        }));
        setStreak((prev) => (quality === 2 ? prev + 1 : 0));
        setIndex((value) => value + 1);
        setRevealed(false);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "提交复习结果失败");
      } finally {
        setSubmitting(false);
      }
    },
    [current, submitting]
  );

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!current || submitting) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("button,input,textarea,select,a")) return;
      if (event.code === "Space") {
        event.preventDefault();
        if (!revealed) setRevealed(true);
        return;
      }
      if (revealed && (event.key === "1" || event.key === "2" || event.key === "3")) {
        void handleQuality((Number(event.key) - 1) as ReviewQuality);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [current, revealed, submitting, handleQuality]);

  const speak = () => {
    if (!current) return;
    if (!speakable) {
      toast.info("当前环境不支持语音朗读");
      return;
    }
    speakWord(current.word, accent);
  };

  const tabsBar = (
    <div className="history-tabs segmented" role="tablist" aria-label="单词学习模式">
      {(Object.keys(TAB_LABELS) as LearnTab[]).map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={tab === value}
          className={tab === value ? "active" : ""}
          onClick={() => switchTab(value)}
        >
          {TAB_LABELS[value]}
        </button>
      ))}
    </div>
  );

  const pageHead = (
    <div className="page-head">
      <div className="page-head-text">
        <div className="eyebrow">
          <span className="eyebrow-dot" />
          {copy.eyebrow}
        </div>
        <h1>单词学习</h1>
        <p>{copy.description}</p>
      </div>
      {!loading && queue.length > 0 && (
        <div className="page-actions">
          <button type="button" className="btn ghost" onClick={() => void load()}>
            <RotateCcw className="icon" strokeWidth={1.8} />
            重新排序
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => void load(tab === "learn")}
          >
            <Play className="icon" strokeWidth={1.8} />
            开始新一轮
          </button>
        </div>
      )}
    </div>
  );

  if (loading) {
    return (
      <section className="view active">
        {pageHead}
        {tabsBar}
        <div className="review-layout">
          <div className="review-stage">
            <div className="review-progress-head">
              <span>{copy.progressLabel}</span>
              <strong>— / —</strong>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: "0%" }} />
            </div>
            <div className="flashcard-wrap">
              <div className="flash-skeleton" aria-busy="true">
                {showLoading && (
                  <div className="flash-skeleton-hint">
                    <Loader2 className="icon animate-spin" strokeWidth={1.8} />
                    正在加载学习队列…
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (queue.length === 0) {
    const emptyDesc =
      tab === "special"
        ? "先去做一组测验，答错的单词会自动进入这里。"
        : totalCount === 0
          ? "生词本还是空的，先去识别页面收录一些单词吧。"
          : "所有单词都在计划中，等下次到期后再来学习即可。";
    const goRecognize = totalCount === 0 && tab === "learn";
    return (
      <section className="view active">
        {pageHead}
        {tabsBar}
        <div className="review-complete">
          <div className="complete-card">
            <div className="complete-icon">
              <Check className="icon" strokeWidth={2} />
            </div>
            <div className="eyebrow">
              <span className="eyebrow-dot" />
              {copy.emptyEyebrow}
            </div>
            <h2>{copy.emptyTitle}</h2>
            <p>{emptyDesc}</p>
            <div className="complete-actions">
              <button type="button" className="btn ghost" onClick={() => navigate("/wordbook")}>
                <BookOpen className="icon" strokeWidth={1.8} />
                查看生词本
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => navigate(goRecognize ? "/" : "/quiz")}
              >
                {goRecognize ? "去识别单词" : "去测验"}
              </button>
              {!goRecognize && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void load(tab === "learn")}
                >
                  {tab === "learn" ? "随机练习一组" : "重新检查错词"}
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (finished || !current) {
    const acc = answered > 0 ? `${Math.round((tally.known / answered) * 100)}%` : "—";
    return (
      <section className="view active">
        {pageHead}
        {tabsBar}
        <div className="review-complete">
          <div className="complete-card">
            <div className="complete-icon">
              <Trophy className="icon" strokeWidth={1.8} />
            </div>
            <div className="eyebrow">本轮完成</div>
            <h2>{copy.doneTitle}</h2>
            <p>{copy.doneDescription(queue.length, acc)}</p>
            <div className="complete-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => void load(tab === "learn")}
              >
                <RotateCcw className="icon" strokeWidth={1.8} />
                再来一轮
              </button>
              <button type="button" className="btn ghost" onClick={() => navigate("/quiz")}>
                去做测验
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const due = formatDueLabel(current.due_at);

  return (
    <section className="view active">
      {pageHead}
      {tabsBar}

      <div className="review-layout">
        <div className="review-stage">
          <div className="review-progress-head">
            <span>{copy.progressLabel}</span>
            <strong>
              {Math.min(index, queue.length)} / {queue.length}
            </strong>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progress}%` }} />
          </div>

          <div className="flashcard-wrap">
            <div
              className={`flashcard${revealed ? " flipped" : ""}`}
              tabIndex={0}
              role="button"
              aria-label={revealed ? "再次点击返回单词正面" : "点击卡片查看释义"}
              onClick={() => setRevealed((value) => !value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  setRevealed((value) => !value);
                }
              }}
            >
              <div className="flash-face flash-front">
                <div className="flash-tag">
                  {tab === "special"
                    ? due.overdue
                      ? "错词 · 需要强化"
                      : "错词复习"
                    : due.overdue
                      ? "已到期 · 需要学习"
                      : "计划学习"}
                </div>
                <div className="flash-word">{current.word}</div>
                <div className="phonetic-row">
                  {shownPhonetic && (
                    <span className="phonetic-text">{shownPhonetic}</span>
                  )}
                  {hasAccentChoice && (
                    <div className="accent-toggle" onClick={(event) => event.stopPropagation()}>
                      {(["US", "UK"] as Accent[]).map((value) => (
                        <button
                          key={value}
                          type="button"
                          className={accent === value ? "active" : ""}
                          onClick={() => setAccent(value)}
                        >
                          {value}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className="sound-btn sm"
                    title="朗读单词"
                    disabled={!speakable}
                    onClick={(event) => {
                      event.stopPropagation();
                      speak();
                    }}
                  >
                    <Volume2 className="icon" strokeWidth={1.8} />
                  </button>
                </div>
                <div className="flash-divider" />
                <div className="flash-reveal-hint">
                  <Eye className="icon" strokeWidth={1.8} />
                  点击卡片查看释义
                </div>
                <div className="flash-meta">
                  <span>
                    <BookOpen className="icon" strokeWidth={1.8} />
                    来源 · {current.source === "ocr" ? "识别收录" : "手动添加"}
                  </span>
                  <span>
                    <Timer className="icon" strokeWidth={1.8} />
                    第 {current.review_count + 1} 次复习
                  </span>
                </div>
              </div>
              <div className="flash-face flash-back">
                <div className="flash-tag">释义</div>
                <div className="flash-word small">{current.word}</div>
                <div className="flash-meaning">{current.translation || "暂无释义"}</div>
                <div className="flash-back-hint">再次点击返回正面</div>
              </div>
            </div>
          </div>

          <div className="rating-row three">
            {QUALITY_OPTIONS.map((option) => (
              <button
                key={option.quality}
                type="button"
                className={`rating-btn ${option.className}`}
                disabled={!revealed || submitting}
                onClick={() => void handleQuality(option.quality)}
              >
                <span className="rating-emoji">
                  {option.quality === 0 ? "😵" : option.quality === 1 ? "😕" : "🙂"}
                </span>
                <span>
                  <strong>{option.label}</strong>
                  <small>{revealed ? "点击提交" : "先查看释义"}</small>
                </span>
                <kbd>{option.key}</kbd>
              </button>
            ))}
          </div>
          <div className="review-tip">
            {isTouchOrNative() ? (
              "点按下方选项提交评分"
            ) : (
              <>
                提示：按键 <kbd>空格</kbd> 翻转卡片，<kbd>1</kbd>–<kbd>3</kbd> 快速评分
              </>
            )}
            {lastFeedback && (
              <span>
                {" "}
                · 上次「{lastFeedback.status === "mastered" ? "已掌握" : "学习中"}」，{verdict}
              </span>
            )}
          </div>
        </div>

        <aside className="review-side">
          <div className="panel">
            <div className="panel-head">
              <h3>本轮统计</h3>
              <span className="badge soft">进行中</span>
            </div>
            <div className="session-stats">
              <div className="session-stat">
                <span>{copy.answeredLabel}</span>
                <strong>{Math.min(index, queue.length)}</strong>
              </div>
              <div className="session-stat">
                <span>认识率</span>
                <strong>{sessionAcc === null ? "—" : `${sessionAcc}%`}</strong>
              </div>
              <div className="session-stat">
                <span>连续认识</span>
                <strong>{streak}</strong>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h3>队列</h3>
              <span className="badge">{queue.length} 个</span>
            </div>
            <div className="queue-list">
              {queue.map((item, itemIndex) => (
                <div
                  key={item.id}
                  className={`queue-item${itemIndex < index ? " done" : ""}${
                    itemIndex === index ? " current" : ""
                  }`}
                >
                  <span className="q-index">{itemIndex + 1}</span>
                  <span className="q-word">{item.word}</span>
                  <span className="q-due">
                    {itemIndex < index ? "已完成" : formatDueLabel(item.due_at).text}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="panel tip-panel">
            <div className="tip-icon">
              <Flame className="icon" strokeWidth={1.8} />
            </div>
            <div>
              <strong>
                {streakDays === null
                  ? "坚持每日学习"
                  : streakDays > 0
                    ? `连续学习 ${streakDays} 天`
                    : "今天开始学习"}
              </strong>
              <p>
                {streakDays === null
                  ? "每天完成到期学习，间隔重复会帮你把单词记得更牢。"
                  : streakDays > 0
                    ? "保持节奏，连续天数会记录在统计页。"
                    : "完成今天的学习，连续学习天数就从今天开始计算。"}
              </p>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
