import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Download,
  Flame,
  Layers,
  Loader2,
  RefreshCw,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";

import { useLocalStorage } from "@/hooks/useLocalStorage";
import { fetchActivity, fetchServerDate, fetchStats } from "@/services/studyService";
import type { ActivityResponse, StatsResponse } from "@/types/study";
import { exportStatsReportToXlsx } from "@/utils/exportXlsx";
import { canSpeak, speakWord, type Accent } from "@/utils/speech";

interface HeatCell {
  day: number;
  key: string;
  count: number;
}

interface GoalLock {
  date: string;
  goal: number;
}

const GOAL_PRESETS = [20, 30, 50, 100];
const WRONG_LIMITS = [10, 20, 50] as const;
const DOW_LABELS = ["一", "二", "三", "四", "五", "六", "日"];
const TREND_DAYS = 14;
const DONUT_R = 46;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_R;

const ACTION_LABELS: Record<string, string> = {
  add: "收录",
  review_known: "复习 · 认识",
  review_fuzzy: "复习 · 模糊",
  review_forgot: "复习 · 忘记",
  quiz_correct: "测验 · 答对",
  quiz_wrong: "测验 · 答错",
};

const ACTION_DOTS: Record<string, string> = {
  review_known: "green",
  quiz_correct: "green",
  review_fuzzy: "amber",
  review_forgot: "rose",
  quiz_wrong: "rose",
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function heatLevel(count: number): number {
  if (count <= 0) return 0;
  if (count <= 7) return 1;
  if (count <= 15) return 2;
  if (count <= 24) return 3;
  return 4;
}

/** 生成某月日历格（周一开头），无数据日期 count 为 0 */
function monthCells(year: number, month: number, counts: Map<string, number>): (HeatCell | null)[] {
  const first = new Date(year, month - 1, 1);
  const dayCount = new Date(year, month, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const cells: (HeatCell | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= dayCount; day += 1) {
    const key = `${year}-${pad2(month)}-${pad2(day)}`;
    cells.push({ day, key, count: counts.get(key) ?? 0 });
  }
  return cells;
}

function formatActivityTime(value: string): string {
  if (!value) return "";
  const [datePart, timePart = ""] = value.split(" ");
  return timePart ? `${datePart} ${timePart.slice(0, 5)}` : datePart;
}

export default function StatsPage() {
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [activity, setActivity] = useState<ActivityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  // 易错词 Top 档位（10/20/50），本地记忆；非法值回退 10
  const [wrongLimitStored, setWrongLimit] = useLocalStorage<number>("asywl:wrong-limit", 10);
  const wrongLimit = (WRONG_LIMITS as readonly number[]).includes(wrongLimitStored)
    ? wrongLimitStored
    : 10;

  const [dailyGoal, setDailyGoal] = useLocalStorage<number>("theword:daily-goal", 20);
  // 记录每日目标最近一次修改的北京时间日期，用于「每天只能改一次」的锁定
  const [goalLastChange, setGoalLastChange] = useLocalStorage<GoalLock | null>(
    "theword:goal-last-change",
    null
  );
  const [networkDate, setNetworkDate] = useState("");
  const [goalSaving, setGoalSaving] = useState(false);

  const [heatMode, setHeatMode] = useState<"month" | "year">("month");
  const [heatCursor, setHeatCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });

  const [accent] = useLocalStorage<Accent>("asywl:accent", "US");
  const speakable = useMemo(() => canSpeak(), []);

  const load = useCallback(
    async (limit: number, options: { silent?: boolean } = {}) => {
      if (!options.silent) setLoading(true);
      try {
        const [statsResult, activityResult] = await Promise.allSettled([
          fetchStats(limit),
          fetchActivity(730),
        ]);
        if (statsResult.status === "rejected") throw statsResult.reason;
        setStats(statsResult.value);
        if (activityResult.status === "fulfilled") {
          setActivity(activityResult.value);
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "获取学习统计失败");
      } finally {
        if (!options.silent) setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void load(wrongLimit);
    // 只在挂载时加载；切换易错词档位由 changeWrongLimit 静默刷新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 切换易错词 Top 档位：静默重新拉取，避免整页 loading 闪烁 */
  const changeWrongLimit = (limit: number) => {
    if (limit === wrongLimit) return;
    setWrongLimit(limit);
    void load(limit, { silent: true });
  };

  // 进页面时取一次服务器北京时间；失败则保持空值，修改目标时会再次请求并提示
  useEffect(() => {
    let cancelled = false;
    void fetchServerDate()
      .then((date) => {
        if (!cancelled) setNetworkDate(date);
      })
      .catch(() => {
        // 网络异常时不阻塞页面展示
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const goal = Math.max(1, Number(dailyGoal) || 20);
  const goalLocked = networkDate !== "" && goalLastChange?.date === networkDate;

  /** 修改每日目标：必须联网取到北京时间，且同一北京时间日期内只能改一次 */
  const applyGoal = async (value: number) => {
    if (goalSaving) return;
    const nextGoal = Math.round(Number(value));
    if (!Number.isFinite(nextGoal) || nextGoal < 1 || nextGoal > 999) {
      toast.error("请输入 1–999 之间的目标词数");
      return;
    }
    if (nextGoal === goal) {
      toast.info(`当前目标已经是 ${nextGoal} 词`);
      return;
    }
    setGoalSaving(true);
    try {
      let today: string;
      try {
        today = await fetchServerDate();
      } catch {
        toast.error("请先检查网络是否正常！");
        return;
      }
      if (goalLastChange?.date === today) {
        toast.error(`今天已经修改过目标（${goalLastChange.goal} 词），明天再调整吧`);
        return;
      }
      setDailyGoal(nextGoal);
      setGoalLastChange({ date: today, goal: nextGoal });
      setNetworkDate(today);
      toast.success(`每日目标已设为 ${nextGoal} 词`);
    } finally {
      setGoalSaving(false);
    }
  };

  const todayKey = useMemo(() => localDateKey(new Date()), []);

  const countsMap = useMemo(
    () => new Map((activity?.days ?? []).map((day) => [day.date, day.count])),
    [activity]
  );

  // 可翻阅范围：最多两年（activity 覆盖 730 天）到今天所在月份
  const heatRange = useMemo(() => {
    const now = new Date();
    const max = { year: now.getFullYear(), month: now.getMonth() + 1 };
    const firstKey = activity?.days[0]?.date;
    if (!firstKey) return { min: { year: max.year - 1, month: 1 }, max };
    const [year, month] = firstKey.split("-").map(Number);
    return { min: { year, month }, max };
  }, [activity]);

  const monthIndex = (value: { year: number; month: number }) => value.year * 12 + value.month;
  const canPrev = monthIndex(heatCursor) > monthIndex(heatRange.min);
  const canNext = monthIndex(heatCursor) < monthIndex(heatRange.max);

  const shiftMonth = (delta: number) => {
    setHeatCursor(({ year, month }) => {
      const total = year * 12 + (month - 1) + delta;
      return { year: Math.floor(total / 12), month: (total % 12) + 1 };
    });
  };

  const viewCells = useMemo(() => {
    if (!activity) return [] as HeatCell[];
    if (heatMode === "month") {
      return monthCells(heatCursor.year, heatCursor.month, countsMap).filter(
        (cell): cell is HeatCell => cell !== null
      );
    }
    return Array.from({ length: 12 }, (_, index) =>
      monthCells(heatCursor.year, index + 1, countsMap).filter(
        (cell): cell is HeatCell => cell !== null
      )
    ).flat();
  }, [activity, countsMap, heatMode, heatCursor]);

  const viewTotal = viewCells.reduce((sum, cell) => sum + cell.count, 0);
  const viewActive = viewCells.filter((cell) => cell.count > 0).length;

  const trendData = useMemo(
    () =>
      (activity?.days ?? []).slice(-TREND_DAYS).map((day) => ({
        date: day.date,
        review: day.count,
        added: day.added ?? 0,
      })),
    [activity]
  );

  const sparkDays = (activity?.days ?? []).slice(-7);
  const sparkMax = Math.max(1, ...sparkDays.map((day) => day.added ?? 0));
  const streakDays = (activity?.days ?? []).slice(-10);

  const goalProgress = stats
    ? Math.min(100, Math.round((stats.todayStudied / goal) * 100))
    : 0;
  const masteryPercent = stats ? Math.round(stats.masteryRate * 100) : 0;
  const masteredLength = stats ? (stats.masteryRate * DONUT_CIRCUMFERENCE) : 0;
  const learningLength = stats
    ? (stats.wordbookTotal > 0
        ? (stats.learningCount / stats.wordbookTotal) * DONUT_CIRCUMFERENCE
        : 0)
    : 0;

  const handleExport = useCallback(async () => {
    if (!stats || !activity || exporting) return;
    setExporting(true);
    try {
      await exportStatsReportToXlsx(stats, activity, goal);
      toast.success("学习报告已导出");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出学习报告失败");
    } finally {
      setExporting(false);
    }
  }, [stats, activity, goal, exporting]);

  const header = (
    <div className="page-head">
      <div className="page-head-text">
        <div className="eyebrow">
          <span className="eyebrow-dot" />
          学习概览
        </div>
        <h1>学习统计</h1>
        <p>查看词汇增长、学习日历与掌握程度，了解最近的学习节奏。</p>
      </div>
      <div className="page-actions">
        <button
          type="button"
          className="btn ghost"
          data-testid="stats-export"
          disabled={!stats || !activity || exporting}
          onClick={() => void handleExport()}
        >
          {exporting ? (
            <Loader2 className="icon animate-spin" strokeWidth={1.8} />
          ) : (
            <Download className="icon" strokeWidth={1.8} />
          )}
          导出报告
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={loading}
          onClick={() => void load(wrongLimit)}
        >
          <RefreshCw className="icon" strokeWidth={1.8} />
          刷新
        </button>
      </div>
    </div>
  );

  if (loading) {
    return (
      <section className="view active">
        {header}
        <div className="panel" style={{ padding: "56px 20px", textAlign: "center" }}>
          <Loader2
            className="icon animate-spin"
            strokeWidth={1.8}
            style={{ margin: "0 auto 10px", width: 22, height: 22 }}
          />
          <p className="muted-text">正在统计学习数据…</p>
        </div>
      </section>
    );
  }

  if (!stats) {
    return (
      <section className="view active">
        {header}
        <div className="panel" style={{ padding: "48px 20px", textAlign: "center" }}>
          <p className="muted-text">统计数据加载失败，请检查网络后重试。</p>
          <button
            type="button"
            className="btn primary"
            style={{ margin: "14px auto 0" }}
            onClick={() => void load(wrongLimit)}
          >
            重试
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="view active">
      {header}

      <div className="kpi-row">
        <div className="kpi-card highlight">
          <div className="kpi-top">
            <span>总词汇量</span>
            <Layers className="icon" strokeWidth={1.8} />
          </div>
          <strong>{stats.wordbookTotal}</strong>
          <div className="kpi-foot">
            <span className="trend up">+{stats.todayAdded}</span>
            今日新收录
          </div>
          <div className="kpi-spark">
            {sparkDays.map((day) => (
              <span
                key={day.date}
                style={
                  {
                    "--h": `${Math.round(((day.added ?? 0) / sparkMax) * 100)}%`,
                  } as CSSProperties
                }
                title={`${day.date} · 新增收录 ${day.added ?? 0} 个`}
              />
            ))}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <span>已掌握</span>
            <CircleCheck className="icon" strokeWidth={1.8} />
          </div>
          <strong>{stats.masteredCount}</strong>
          <div className="kpi-foot">
            <span className="trend up">{masteryPercent}%</span>
            掌握率
          </div>
          <div className="kpi-bar">
            <span style={{ width: `${masteryPercent}%` }} />
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <span>连续学习</span>
            <Flame className="icon" strokeWidth={1.8} />
          </div>
          <strong>
            {stats.streakDays} <small>天</small>
          </strong>
          <div className="kpi-foot">
            <span className="trend warn">近两年最佳 {activity?.longestStreak ?? 0} 天</span>
          </div>
          <div className="streak-dots">
            {streakDays.map((day) => (
              <i
                key={day.date}
                className={day.count > 0 ? "on" : ""}
                title={`${day.date} · ${day.count > 0 ? "有学习" : "无学习"}`}
              />
            ))}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <span>今日学习</span>
            <Flame className="icon" strokeWidth={1.8} />
          </div>
          <strong>
            {stats.todayStudied} <small>个单词</small>
          </strong>
          <div className="kpi-goal">
            <span>
              今日目标 <strong>{goal}</strong> 个单词
            </span>
            <strong>{goalProgress}%</strong>
          </div>
          <div className="progress-track sm">
            <div className="progress-fill" style={{ width: `${goalProgress}%` }} />
          </div>
          <div className="goal-seg-wrap">
            <span className="muted-text">设定目标</span>
            <div className="segmented sm">
              {GOAL_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={goal === preset ? "active" : ""}
                  disabled={goalLocked || goalSaving}
                  onClick={() => void applyGoal(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
          <p className={`goal-lock-hint${goalLocked ? " locked" : ""}`}>
            {goalLocked
              ? "今日目标已设定，明天可重新调整。"
              : "今日还可调整一次，设定后当天不可再改。"}
          </p>
        </div>
      </div>

      <div className="stats-grid">
        <div className="panel heatmap-panel">
          <div className="panel-head">
            <div>
              <h3>学习日历</h3>
              <p>
                {heatMode === "month"
                  ? `${heatCursor.year} 年 ${heatCursor.month} 月 · 每日复习/测验单词数`
                  : `${heatCursor.year} 年 · 全年复习概览，点击月份查看详情`}
              </p>
            </div>
            <div className="heat-controls">
              <div className="segmented sm">
                <button
                  type="button"
                  className={heatMode === "month" ? "active" : ""}
                  onClick={() => setHeatMode("month")}
                >
                  月
                </button>
                <button
                  type="button"
                  className={heatMode === "year" ? "active" : ""}
                  onClick={() => setHeatMode("year")}
                >
                  年
                </button>
              </div>
              <div className="cal-nav">
                <button
                  type="button"
                  className="icon-btn sm"
                  title="上一页"
                  disabled={!canPrev}
                  onClick={() => (heatMode === "month" ? shiftMonth(-1) : shiftMonth(-12))}
                >
                  <ChevronLeft className="icon" strokeWidth={1.8} />
                </button>
                <strong>
                  {heatMode === "month"
                    ? `${heatCursor.year} 年 ${heatCursor.month} 月`
                    : `${heatCursor.year} 年`}
                </strong>
                <button
                  type="button"
                  className="icon-btn sm"
                  title="下一页"
                  disabled={!canNext}
                  onClick={() => (heatMode === "month" ? shiftMonth(1) : shiftMonth(12))}
                >
                  <ChevronRight className="icon" strokeWidth={1.8} />
                </button>
              </div>
            </div>
          </div>

          <div className="heatmap-calendar">
            {heatMode === "month" ? (
              <div className="cal-grid">
                {DOW_LABELS.map((label) => (
                  <div key={label} className="cal-dow">
                    周{label}
                  </div>
                ))}
                {monthCells(heatCursor.year, heatCursor.month, countsMap).map((cell, index) =>
                  cell ? (
                    <div
                      key={cell.key}
                      className={`cal-cell l${heatLevel(cell.count)}${
                        cell.key === todayKey ? " today" : ""
                      }`}
                      title={`${cell.key} · 复习 ${cell.count} 个单词`}
                    >
                      <span className="d">{cell.day}</span>
                      <span className="n">{cell.count ? `${cell.count} 词` : "—"}</span>
                    </div>
                  ) : (
                    <div key={`empty-${index}`} className="cal-cell empty" />
                  )
                )}
              </div>
            ) : (
              <div className="year-grid">
                {Array.from({ length: 12 }, (_, index) => {
                  const month = index + 1;
                  const cells = monthCells(heatCursor.year, month, countsMap);
                  const monthTotal = cells.reduce((sum, cell) => sum + (cell?.count ?? 0), 0);
                  const openMonth = () => {
                    setHeatCursor({ year: heatCursor.year, month });
                    setHeatMode("month");
                  };
                  return (
                    <div
                      key={month}
                      className="mini-month"
                      role="button"
                      tabIndex={0}
                      title={`点击查看 ${heatCursor.year} 年 ${month} 月`}
                      onClick={openMonth}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openMonth();
                        }
                      }}
                    >
                      <div className="mini-month-head">
                        <span>{month} 月</span>
                        <span>{monthTotal} 词</span>
                      </div>
                      <div className="mini-grid">
                        {cells.map((cell, cellIndex) =>
                          cell ? (
                            <span
                              key={cell.key}
                              className={`mini-cell l${heatLevel(cell.count)}`}
                              title={`${cell.key} · ${cell.count} 个单词`}
                            />
                          ) : (
                            <span key={`empty-${cellIndex}`} className="mini-cell empty" />
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="heat-summary">
            <span>
              <strong>{viewActive}</strong>天有复习记录
            </span>
            <span>
              <strong>{viewTotal.toLocaleString("en-US")}</strong>个单词
            </span>
            <span>
              <strong>{stats.streakDays}</strong>天当前连续
            </span>
            <div className="heat-legend">
              <span>少</span>
              <i className="l0" />
              <i className="l1" />
              <i className="l2" />
              <i className="l3" />
              <i className="l4" />
              <span>多</span>
            </div>
          </div>
        </div>

        <div className="panel mastery-panel">
          <div className="panel-head">
            <div>
              <h3>掌握程度</h3>
              <p>按学习状态分布</p>
            </div>
          </div>
          <div className="donut-wrap">
            <div className="donut">
              <svg viewBox="0 0 120 120">
                <circle className="donut-bg" cx="60" cy="60" r={DONUT_R} />
                {masteredLength > 0 && (
                  <circle
                    className="donut-seg seg-mastered"
                    cx="60"
                    cy="60"
                    r={DONUT_R}
                    strokeDasharray={`${masteredLength} ${DONUT_CIRCUMFERENCE - masteredLength}`}
                  />
                )}
                {learningLength > 0 && (
                  <circle
                    className="donut-seg seg-learning"
                    cx="60"
                    cy="60"
                    r={DONUT_R}
                    strokeDasharray={`${learningLength} ${DONUT_CIRCUMFERENCE - learningLength}`}
                    strokeDashoffset={-masteredLength}
                  />
                )}
              </svg>
              <div className="donut-center">
                <strong>{masteryPercent}%</strong>
                <span>已掌握</span>
              </div>
            </div>
            <div className="donut-legend">
              <div>
                <i className="seg-mastered" />
                <span>已掌握</span>
                <strong>{stats.masteredCount}</strong>
              </div>
              <div>
                <i className="seg-learning" />
                <span>学习中</span>
                <strong>{stats.learningCount}</strong>
              </div>
            </div>
          </div>
        </div>

        <div className="panel trend-panel">
          <div className="panel-head">
            <div>
              <h3>每日学习量</h3>
              <p>最近 {TREND_DAYS} 天 · 复习与新增收录</p>
            </div>
            <div className="chart-legend">
              <span className="lg blue">复习/测验</span>
              <span className="lg cyan">新增收录</span>
            </div>
          </div>
          <div className="chart-wrap">
            <svg
              id="trendChart"
              viewBox="0 0 760 280"
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="每日学习量折线图"
            >
              {(() => {
                const width = 760;
                const height = 280;
                const pad = { left: 48, right: 18, top: 22, bottom: 38 };
                const innerW = width - pad.left - pad.right;
                const innerH = height - pad.top - pad.bottom;
                const rawMax = Math.max(
                  10,
                  ...trendData.map((item) => Math.max(item.review, item.added))
                );
                const yMax = Math.ceil(rawMax / 10) * 10;
                const x = (index: number) =>
                  pad.left + (index / Math.max(1, trendData.length - 1)) * innerW;
                const y = (value: number) => pad.top + innerH - (value / yMax) * innerH;
                const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round(yMax * ratio));
                const linePath = (key: "review" | "added") =>
                  trendData
                    .map(
                      (item, index) =>
                        `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(item[key]).toFixed(1)}`
                    )
                    .join(" ");
                const areaPath = (key: "review" | "added") =>
                  `${linePath(key)} L${x(trendData.length - 1).toFixed(1)},${
                    pad.top + innerH
                  } L${x(0).toFixed(1)},${pad.top + innerH} Z`;

                return (
                  <>
                    <defs>
                      <linearGradient id="trendReviewFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.24" />
                        <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
                      </linearGradient>
                      <linearGradient id="trendAddedFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--primary-2)" stopOpacity="0.2" />
                        <stop offset="100%" stopColor="var(--primary-2)" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <g className="chart-grid">
                      {ticks.map((tick) => (
                        <line
                          key={tick}
                          x1={pad.left}
                          y1={y(tick)}
                          x2={width - pad.right}
                          y2={y(tick)}
                        />
                      ))}
                    </g>
                    <g className="chart-axis">
                      {ticks.map((tick) => (
                        <text
                          key={tick}
                          x={pad.left - 9}
                          y={y(tick) + 3.5}
                          textAnchor="end"
                        >
                          {tick}
                        </text>
                      ))}
                      {trendData.map((item, index) => {
                        if (index % 2 !== 0 && index !== trendData.length - 1) return null;
                        const [, month, day] = item.date.split("-");
                        return (
                          <text
                            key={item.date}
                            x={x(index)}
                            y={height - 14}
                            textAnchor="middle"
                          >
                            {Number(month)}/{Number(day)}
                          </text>
                        );
                      })}
                      <text x={pad.left - 34} y={pad.top - 8} style={{ fontSize: 10 }}>
                        单词数
                      </text>
                    </g>
                    <path d={areaPath("review")} fill="url(#trendReviewFill)" />
                    <path d={areaPath("added")} fill="url(#trendAddedFill)" />
                    <path
                      d={linePath("review")}
                      fill="none"
                      stroke="var(--primary)"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={linePath("added")}
                      fill="none"
                      stroke="var(--primary-2)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {trendData.map((item, index) => (
                      <circle
                        key={`review-${item.date}`}
                        className="chart-point"
                        cx={x(index)}
                        cy={y(item.review)}
                        r="3.1"
                        fill="var(--primary)"
                      >
                        <title>{`${item.date} · 复习/测验 ${item.review} 个单词`}</title>
                      </circle>
                    ))}
                    {trendData.map((item, index) => (
                      <circle
                        key={`added-${item.date}`}
                        className="chart-point"
                        cx={x(index)}
                        cy={y(item.added)}
                        r="3.1"
                        fill="var(--primary-2)"
                      >
                        <title>{`${item.date} · 新增收录 ${item.added} 个单词`}</title>
                      </circle>
                    ))}
                  </>
                );
              })()}
            </svg>
          </div>
        </div>

        <div className="panel wrong-panel">
          <div className="panel-head">
            <div>
              <h3>易错词 Top {wrongLimit}</h3>
              <p>错误次数排行</p>
            </div>
            <div className="wrong-controls">
              <div className="segmented sm" role="group" aria-label="易错词数量">
                {WRONG_LIMITS.map((limit) => (
                  <button
                    key={limit}
                    type="button"
                    className={wrongLimit === limit ? "active" : ""}
                    onClick={() => changeWrongLimit(limit)}
                  >
                    {limit}
                  </button>
                ))}
              </div>
              {/* 专项复习入口常驻（无可复习词时也显示），链接到单词学习的专项复习 tab */}
              <Link className="btn ghost sm" to="/learn?mode=special">
                专项复习
              </Link>
            </div>
          </div>
          <div className="wrong-list scroll-y">
            {stats.topWrongWords.length === 0 ? (
              <div className="wrong-empty">还没有易错词</div>
            ) : (
              stats.topWrongWords.map((item, index) => (
                <div key={item.word} className="wrong-item">
                  <span className="wrong-rank">{index + 1}</span>
                  <div className="wrong-main">
                    <div className="wrong-word">{item.word}</div>
                    <div className="wrong-meaning">{item.translation || "—"}</div>
                  </div>
                  {speakable && (
                    <button
                      type="button"
                      className="wrong-play"
                      title="朗读"
                      onClick={() => speakWord(item.word, accent)}
                    >
                      <Volume2 className="icon" strokeWidth={1.8} />
                    </button>
                  )}
                  <span className="wrong-count">错 {item.wrong_count} 次</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="panel activity-panel">
          <div className="panel-head">
            <div>
              <h3>最近活动</h3>
              <p>你的学习时间线</p>
            </div>
          </div>
          <div className="activity-list scroll-y">
            {stats.recentRecords.length === 0 ? (
              <div className="wrong-empty">暂无学习记录</div>
            ) : (
              stats.recentRecords.map((record, index) => (
                <div key={`${record.created_at}-${index}`} className="activity-item">
                  <span className={`activity-dot ${ACTION_DOTS[record.action] ?? ""}`} />
                  <div className="activity-main">
                    <p>
                      {ACTION_LABELS[record.action] ?? record.action} <strong>{record.word}</strong>
                    </p>
                    <div className="activity-time">{formatActivityTime(record.created_at)}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
