import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { fetchQuizHistory, fetchQuizHistoryDetail } from "@/services/studyService";
import type { QuizHistoryDetail, QuizHistoryItem } from "@/types/study";

const PAGE_SIZE = 15;

const TYPE_LABELS: Record<string, string> = {
  en2zh: "英译中",
  zh2en: "中译英",
  spelling: "拼写",
};

function formatTime(value: string): string {
  return value ? value.slice(0, 16) : "";
}

function accuracyOf(item: { answeredCount: number; correctCount: number }): number {
  return item.answeredCount > 0
    ? Math.round((item.correctCount / item.answeredCount) * 100)
    : 0;
}

function modeLabel(mode: QuizHistoryItem["mode"]): string {
  return mode === "spelling" ? "挖空题" : "选择题";
}

export function QuizHistoryPanel() {
  const [items, setItems] = useState<QuizHistoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<QuizHistoryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchQuizHistory(page, PAGE_SIZE)
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
        setLoadError("");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "获取测验历史失败";
        setItems([]);
        setTotal(0);
        setLoadError(message);
        toast.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useEffect(() => {
    if (!loading && page > totalPages) setPage(totalPages);
  }, [loading, page, totalPages]);

  useEffect(() => {
    if (!drawerOpen) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [drawerOpen]);

  const openDetail = useCallback(async (item: QuizHistoryItem) => {
    setDrawerOpen(true);
    setDetail(null);
    setDetailLoading(true);
    try {
      const result = await fetchQuizHistoryDetail(item.id);
      setDetail(result);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "获取测验详情失败");
      setDrawerOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  return (
    <>
      <div className="panel table-panel">
        <div className="toolbar">
          <div className="toolbar-left">
            <span className="muted-text">每次提交测验后自动记录，点开可回看逐题作答。</span>
          </div>
          <div className="toolbar-right">
            <span className="muted-text">
              共 <strong>{total}</strong> 次测验
            </span>
          </div>
        </div>

        <div className="quiz-history-list scroll-y">
          {loading ? (
            <div className="history-empty">
              <Loader2
                className="icon animate-spin"
                strokeWidth={1.8}
                style={{ margin: "0 auto 10px", width: 22, height: 22 }}
              />
              正在加载测验历史…
            </div>
          ) : loadError ? (
            <div className="history-empty">{loadError}</div>
          ) : items.length === 0 ? (
            <div className="history-empty">
              还没有测验记录，完成一次测验后会自动记录在这里。
              <div style={{ marginTop: 12 }}>
                <Link className="btn primary sm" to="/quiz">
                  去测验
                </Link>
              </div>
            </div>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                className="quiz-history-item"
                onClick={() => void openDetail(item)}
              >
                <div className={`quiz-history-badge ${item.mode}`}>
                  {modeLabel(item.mode)}
                </div>
                <div className="quiz-history-main">
                  <div className="quiz-history-title">
                    {modeLabel(item.mode)}测验
                  </div>
                  <div className="quiz-history-sub">
                    <span>{formatTime(item.createdAt)}</span>
                    <span className="sep" />
                    <span>
                      已答 {item.answeredCount} / {item.questionCount} 题
                    </span>
                  </div>
                </div>
                <div className="quiz-history-stat">
                  <strong>{item.correctCount}</strong>
                  <span>答对</span>
                </div>
                <div className="quiz-history-rate">
                  <strong>{accuracyOf(item)}%</strong>
                  <span>正确率</span>
                </div>
                <span className="history-arrow">
                  <ChevronRight className="icon" strokeWidth={1.8} />
                </span>
              </div>
            ))
          )}
        </div>

        {totalPages > 1 && (
          <div className="table-foot">
            <span className="selection-info">
              第 {page} / {totalPages} 页 · 共 {total} 次测验
            </span>
            <div className="pagination">
              <button
                type="button"
                className="btn ghost sm"
                disabled={page <= 1 || loading}
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              >
                <ChevronLeft className="icon" strokeWidth={1.8} />
                上一页
              </button>
              <button
                type="button"
                className="btn ghost sm"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
              >
                下一页
                <ChevronRight className="icon" strokeWidth={1.8} />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className={`drawer-layer${drawerOpen ? " open" : ""}`} aria-hidden={!drawerOpen}>
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />
        <aside className="drawer" role="dialog" aria-label="测验详情">
          <div className="drawer-head">
            <div>
              <div className="eyebrow">测验详情</div>
              <h3>{detail ? `${modeLabel(detail.mode)}测验` : "测验详情"}</h3>
              <p>
                {detail
                  ? `${formatTime(detail.createdAt)} · 已答 ${detail.answeredCount} / ${detail.questionCount} 题 · 正确率 ${accuracyOf(detail)}%`
                  : "正在加载作答明细…"}
              </p>
            </div>
            <button
              type="button"
              className="icon-btn"
              title="关闭"
              onClick={() => setDrawerOpen(false)}
            >
              <X className="icon" strokeWidth={1.8} />
            </button>
          </div>

          <div className="drawer-body quiz-review-body">
            {detailLoading ? (
              <div className="history-empty">
                <Loader2
                  className="icon animate-spin"
                  strokeWidth={1.8}
                  style={{ margin: "0 auto 10px", width: 22, height: 22 }}
                />
                正在加载作答明细…
              </div>
            ) : !detail || detail.items.length === 0 ? (
              <div className="history-empty">这次测验没有作答记录</div>
            ) : (
              detail.items.map((item, index) => (
                <div
                  key={`${item.word}-${index}`}
                  className={`quiz-review-item${item.correct ? "" : " wrong"}`}
                >
                  <div className="quiz-review-head">
                    <span className="quiz-review-index">{index + 1}</span>
                    <strong>{item.word}</strong>
                    {item.phonetic && <span className="phonetic-text">{item.phonetic}</span>}
                    {item.correct ? (
                      <CheckCircle2 className="icon ok" strokeWidth={1.8} />
                    ) : (
                      <XCircle className="icon bad" strokeWidth={1.8} />
                    )}
                  </div>
                  <p>{item.translation || "暂无释义"}</p>
                  <div className="quiz-review-answers">
                    <span className="quiz-answer-label">
                      {TYPE_LABELS[item.type] ?? "题目"}
                    </span>
                    <span>
                      你的答案：
                      <strong className={item.correct ? "" : "wrong-answer"}>
                        {item.userAnswer || "未作答"}
                      </strong>
                    </span>
                    <span>
                      正确答案：<strong>{item.answer}</strong>
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
