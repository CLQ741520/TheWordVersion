import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import {
  deleteQuizHistory,
  fetchQuizHistory,
  fetchQuizHistoryDetail,
} from "@/services/studyService";
import type { QuizHistoryDetail, QuizHistoryItem, QuizMode } from "@/types/study";
import { exportQuizHistoryToXlsx } from "@/utils/exportXlsx";
import { isNativeApp } from "@/utils/saveFile";

const PAGE_SIZE = 15;

const TYPE_LABELS: Record<string, string> = {
  en2zh: "英译中",
  zh2en: "中译英",
  spelling: "拼写",
};

type ModeFilter = "all" | QuizMode;

const MODE_OPTIONS: { value: ModeFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "choice", label: "选择题" },
  { value: "spelling", label: "挖空题" },
];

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
  const [mode, setMode] = useState<ModeFilter>("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);

  const [deleteTargets, setDeleteTargets] = useState<number[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detail, setDetail] = useState<QuizHistoryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchQuizHistory(page, PAGE_SIZE, mode === "all" ? undefined : mode)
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
  }, [page, mode, refreshKey]);

  // 切换筛选或页码时清空当前页选择，避免误删不可见的记录
  useEffect(() => {
    setSelected(new Set());
  }, [mode, page]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useEffect(() => {
    if (!loading && page > totalPages) setPage(totalPages);
  }, [loading, page, totalPages]);

  const allSelected = items.length > 0 && items.every((item) => selected.has(item.id));
  const someSelected = items.some((item) => selected.has(item.id));

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected && !allSelected;
    }
  }, [someSelected, allSelected]);

  useEffect(() => {
    if (!drawerOpen && !deleteTargets) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (deleteTargets) {
        if (!deleting) setDeleteTargets(null);
      } else {
        setDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [drawerOpen, deleteTargets, deleting]);

  const changeMode = (next: ModeFilter) => {
    if (next === mode) return;
    setMode(next);
    setPage(1);
    setSelected(new Set());
  };

  const toggleSelect = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelected(allSelected ? new Set() : new Set(items.map((item) => item.id)));
  };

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

  const handleDeleteSelected = async () => {
    if (!deleteTargets || deleting) return;
    setDeleting(true);
    try {
      const result = await deleteQuizHistory(deleteTargets);
      toast.success(`已删除 ${result.deleted} 条测验记录`);
      setDeleteTargets(null);
      setSelected(new Set());
      setRefreshKey((key) => key + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除测验记录失败");
    } finally {
      setDeleting(false);
    }
  };

  const exportSelected = async () => {
    if (selected.size === 0 || exporting) return;
    setExporting(true);
    try {
      const details = await Promise.all(
        [...selected].map((id) => fetchQuizHistoryDetail(id))
      );
      const questionTotal = details.reduce((sum, item) => sum + item.items.length, 0);
      if (questionTotal === 0) {
        toast.error("选中的记录里没有可导出的作答");
        return;
      }
      await exportQuizHistoryToXlsx(details);
      toast.success(
        isNativeApp()
          ? `已生成 ${questionTotal} 道题，请在系统面板中选择保存位置`
          : `已导出 ${details.length} 次测验、${questionTotal} 道题`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出测验历史失败");
    } finally {
      setExporting(false);
    }
  };

  const emptyText =
    mode === "all"
      ? "还没有测验记录，完成一次测验后会自动记录在这里。"
      : `还没有${modeLabel(mode)}的测验记录。`;

  return (
    <>
      <div className="panel table-panel">
        <div className="toolbar quiz-toolbar">
          <div className="toolbar-left">
            <div className="chips quiz-filter" role="group" aria-label="按题型筛选">
              {MODE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`chip${mode === option.value ? " active" : ""}`}
                  aria-pressed={mode === option.value}
                  onClick={() => changeMode(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <span className="muted-text quiz-toolbar-hint">
              点开记录可回看逐题作答。
            </span>
          </div>
          <div className="toolbar-right">
            <label className="check-line">
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allSelected}
                disabled={items.length === 0 || loading}
                onChange={toggleSelectAll}
              />
              <span>全选</span>
            </label>
            <span className="muted-text">
              已选 <strong>{selected.size}</strong> / 共 <strong>{total}</strong> 次
            </span>
            <div className="quiz-toolbar-actions">
              <button
                type="button"
                className="btn ghost sm"
                disabled={selected.size === 0 || exporting}
                onClick={() => void exportSelected()}
              >
                {exporting ? (
                  <Loader2 className="icon animate-spin" strokeWidth={1.8} />
                ) : (
                  <Download className="icon" strokeWidth={1.8} />
                )}
                导出{selected.size > 0 ? `（${selected.size}）` : ""}
              </button>
              <button
                type="button"
                className="btn danger sm"
                disabled={selected.size === 0 || deleting}
                onClick={() => setDeleteTargets([...selected])}
              >
                <Trash2 className="icon" strokeWidth={1.8} />
                删除选中
              </button>
            </div>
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
              {emptyText}
              {mode === "all" && (
                <div style={{ marginTop: 12 }}>
                  <Link className="btn primary sm" to="/quiz">
                    去测验
                  </Link>
                </div>
              )}
            </div>
          ) : (
            items.map((item) => {
              const isSelected = selected.has(item.id);
              return (
                <div
                  key={item.id}
                  className={`quiz-history-item${isSelected ? " selected" : ""}`}
                  onClick={() => void openDetail(item)}
                >
                  <label className="history-check quiz-check" title="选择这次测验">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onClick={(event) => event.stopPropagation()}
                      onChange={() => toggleSelect(item.id)}
                    />
                  </label>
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
                  <div className="quiz-history-answered">
                    <strong>
                      {item.answeredCount}/{item.questionCount}
                    </strong>
                    <span>已答</span>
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
              );
            })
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

      {deleteTargets && (
        <div className="modal-layer open" role="dialog" aria-modal="true">
          <div
            className="modal-backdrop"
            onClick={() => !deleting && setDeleteTargets(null)}
          />
          <div className="modal">
            <div className="modal-head">
              <h3>删除测验记录</h3>
              <button
                type="button"
                className="icon-btn"
                title="关闭"
                disabled={deleting}
                onClick={() => setDeleteTargets(null)}
              >
                <X className="icon" strokeWidth={1.8} />
              </button>
            </div>
            <div className="modal-body">
              确定要删除选中的 {deleteTargets.length} 条测验记录吗？删除后无法恢复；单词本身与学习进度不受影响。
            </div>
            <div className="modal-foot">
              <button
                type="button"
                className="btn ghost"
                disabled={deleting}
                onClick={() => setDeleteTargets(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={deleting}
                onClick={() => void handleDeleteSelected()}
              >
                {deleting && <Loader2 className="icon animate-spin" strokeWidth={1.8} />}
                确定删除
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
