import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useLocalStorage } from "@/hooks/useLocalStorage";
import {
  deleteRecognitionRecord,
  fetchRecognitionDetail,
  fetchRecognitionRecords,
  fetchRecognitionWords,
  type RecognitionRange,
} from "@/services/recognitionService";
import { addWordsToWordbook } from "@/services/wordbookService";
import { fetchWordInfo } from "@/services/wordInfoService";
import type { RecognitionDetail, RecognitionListItem } from "@/types/recognition";
import { exportRecognitionToXlsx } from "@/utils/exportXlsx";
import { isNativeApp } from "@/utils/saveFile";
import { canSpeak, speakWord, type Accent } from "@/utils/speech";

const PAGE_SIZE = 15;

const RANGE_OPTIONS: { value: "all" | RecognitionRange; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "today", label: "今天" },
  { value: "week", label: "近 7 天" },
  { value: "month", label: "近 30 天" },
];

interface WordMeaning {
  phonetic: string;
  translation: string;
}

function formatSize(bytes: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatTime(value: string): string {
  return value ? value.slice(0, 16) : "";
}

export default function HistoryPage() {
  const [items, setItems] = useState<RecognitionListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [range, setRange] = useState<"all" | RecognitionRange>("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<RecognitionListItem | null>(null);
  const [detail, setDetail] = useState<RecognitionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailSelected, setDetailSelected] = useState<Set<string>>(new Set());
  const [detailInfos, setDetailInfos] = useState<Map<string, WordMeaning>>(new Map());
  const [adding, setAdding] = useState(false);

  const [deleteTargets, setDeleteTargets] = useState<number[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [accent] = useLocalStorage<Accent>("asywl:accent", "US");
  const speakable = useMemo(() => canSpeak(), []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchRecognitionRecords({
      q: debouncedQ,
      range: range === "all" ? undefined : range,
      page,
      pageSize: PAGE_SIZE,
    })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
        setLoadError("");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "获取识别历史失败";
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
  }, [debouncedQ, range, page, refreshKey]);

  // 切换搜索条件或页码时清空当前页选择
  useEffect(() => {
    setSelected(new Set());
  }, [debouncedQ, range, page]);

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
    if (!drawerOpen) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (deleteTargets) {
        setDeleteTargets(null);
      } else {
        setDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [drawerOpen, deleteTargets]);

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

  const openDetail = useCallback(async (item: RecognitionListItem) => {
    setDrawerOpen(true);
    setDetailItem(item);
    setDetail(null);
    setDetailLoading(true);
    setDetailSelected(new Set());
    setDetailInfos(new Map());
    try {
      const result = await fetchRecognitionDetail(item.id);
      setDetail(result);
      setDetailSelected(new Set(result.words.filter((word) => !word.inWordbook).map((word) => word.word)));
      const infos = await fetchWordInfo(result.words.map((word) => word.word));
      const map = new Map<string, WordMeaning>();
      for (const info of infos) {
        map.set(info.word.toLowerCase(), {
          phonetic: info.phonetic,
          translation: info.translation,
        });
      }
      setDetailInfos(map);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "获取识别详情失败");
      setDrawerOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const toggleDetailWord = (word: string) => {
    setDetailSelected((prev) => {
      const next = new Set(prev);
      if (next.has(word)) next.delete(word);
      else next.add(word);
      return next;
    });
  };

  const allDetailSelected =
    (detail?.words.length ?? 0) > 0 && detailSelected.size === detail?.words.length;

  const toggleDetailAll = () => {
    if (!detail) return;
    setDetailSelected(
      allDetailSelected ? new Set() : new Set(detail.words.map((word) => word.word))
    );
  };

  const addSelectedWords = async () => {
    if (!detail || detailSelected.size === 0 || adding) return;
    setAdding(true);
    try {
      const words = [...detailSelected];
      const result = await addWordsToWordbook(
        words.map((word) => ({ word })),
        "ocr"
      );
      if (result.added > 0) {
        toast.success(`已收录 ${result.added} 个单词`);
      } else {
        toast.info("所选单词都已在生词本中");
      }
      const refreshed = await fetchRecognitionDetail(detail.id);
      setDetail(refreshed);
      setDetailSelected(new Set());
      setRefreshKey((key) => key + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "收录失败");
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTargets || deleting) return;
    setDeleting(true);
    let failed = 0;
    try {
      for (const id of deleteTargets) {
        try {
          await deleteRecognitionRecord(id);
        } catch {
          failed += 1;
        }
      }
      if (failed === 0) {
        toast.success(`已删除 ${deleteTargets.length} 条识别记录`);
      } else {
        toast.error(`有 ${failed} 条记录删除失败，请重试`);
      }
      setDeleteTargets(null);
      setDrawerOpen(false);
      setSelected(new Set());
      setRefreshKey((key) => key + 1);
    } finally {
      setDeleting(false);
    }
  };

  const exportSelected = async () => {
    if (selected.size === 0 || exporting) return;
    setExporting(true);
    try {
      const all = await fetchRecognitionWords({
        q: debouncedQ,
        range: range === "all" ? undefined : range,
      });
      const filtered = all.filter((item) => selected.has(item.recordId));
      if (filtered.length === 0) {
        toast.error("选中的记录里没有可导出的单词");
        return;
      }
      await exportRecognitionToXlsx(filtered);
      toast.success(
        isNativeApp()
          ? `已生成 ${filtered.length} 个单词，请在系统面板中选择保存位置`
          : `已导出 ${filtered.length} 个识别单词`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出识别历史失败");
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="view active">
      <div className="page-head">
        <div className="page-head-text">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            全部记录
          </div>
          <h1>识别历史</h1>
          <p>勾选记录可批量删除或导出；点开单条记录可挑选其中的单词入库。</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn ghost"
            disabled={selected.size === 0 || exporting}
            onClick={() => void exportSelected()}
          >
            {exporting ? (
              <Loader2 className="icon animate-spin" strokeWidth={1.8} />
            ) : (
              <Download className="icon" strokeWidth={1.8} />
            )}
            导出选中{selected.size > 0 ? `（${selected.size}）` : ""}
          </button>
          <Link className="btn primary" to="/">
            <Upload className="icon" strokeWidth={1.8} />
            新建识别
          </Link>
        </div>
      </div>

      <div className="panel table-panel">
        <div className="toolbar">
          <div className="toolbar-left">
            <div className="searchbox compact">
              <Search className="icon" strokeWidth={1.8} />
              <input
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder="搜索文件名…"
                aria-label="搜索识别历史文件名"
              />
            </div>
            <div className="chips">
              {RANGE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`chip${range === option.value ? " active" : ""}`}
                  onClick={() => {
                    setRange(option.value);
                    setPage(1);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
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
              已选 <strong>{selected.size}</strong> / 共 <strong>{total}</strong> 条
            </span>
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

        <div className="history-list scroll-y">
          {loading ? (
            <div className="history-empty">
              <Loader2
                className="icon animate-spin"
                strokeWidth={1.8}
                style={{ margin: "0 auto 10px", width: 22, height: 22 }}
              />
              正在加载识别历史…
            </div>
          ) : loadError ? (
            <div className="history-empty">{loadError}</div>
          ) : items.length === 0 ? (
            <div className="history-empty">
              {debouncedQ || range !== "all"
                ? "没有符合条件的识别记录"
                : "还没有识别记录，去识别一些图片或文档吧"}
            </div>
          ) : (
            items.map((item) => {
              const isSelected = selected.has(item.id);
              return (
                <div
                  key={item.id}
                  className={`history-item${isSelected ? " selected" : ""}`}
                  onClick={() => void openDetail(item)}
                >
                  <label className="history-check" title="选择这条记录">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onClick={(event) => event.stopPropagation()}
                      onChange={() => toggleSelect(item.id)}
                    />
                  </label>
                  <div className="history-thumb">
                    <FileText className="icon" strokeWidth={1.8} />
                    <span className="thumb-count">{item.word_count} 词</span>
                  </div>
                  <div className="history-info">
                    <div className="history-name" title={item.image_name}>
                      {item.image_name || "未命名文件"}
                    </div>
                    <div className="history-sub">
                      <span>{formatTime(item.created_at)}</span>
                      <span className="sep" />
                      <span>{item.word_count} 个单词</span>
                      {item.image_size > 0 && (
                        <>
                          <span className="sep" />
                          <span>{formatSize(item.image_size)}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="history-words">
                    <strong>{item.word_count}</strong> 词
                  </div>
                  <div className="history-status">
                    <span className={`status-pill ${item.status === "success" ? "mastered" : "failed"}`}>
                      {item.status === "success" ? "识别成功" : "识别失败"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-btn history-open"
                    title="查看详情"
                    onClick={(event) => {
                      event.stopPropagation();
                      void openDetail(item);
                    }}
                  >
                    <ChevronRight className="icon" strokeWidth={1.8} />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {totalPages > 1 && (
          <div className="table-foot">
            <span className="selection-info">
              第 {page} / {totalPages} 页 · 共 {total} 条记录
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
        <aside className="drawer" role="dialog" aria-label="识别详情">
          <div className="drawer-head">
            <div>
              <div className="eyebrow">识别详情</div>
              <h3>{detail?.imageName || detailItem?.image_name || "识别详情"}</h3>
              <p>
                {detail
                  ? `${formatTime(detail.createdAt)} · 识别出 ${detail.words.length} 个单词`
                  : "正在加载识别结果…"}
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

          <div className="drawer-select-bar">
            <label className="check-line">
              <input
                type="checkbox"
                checked={allDetailSelected}
                disabled={detailLoading || !detail || detail.words.length === 0}
                onChange={toggleDetailAll}
              />
              <span>全选</span>
            </label>
            <span className="muted-text">
              已选 <strong>{detailSelected.size}</strong> 个
            </span>
          </div>

          <div className="drawer-body">
            {detailLoading ? (
              <div className="history-empty">
                <Loader2
                  className="icon animate-spin"
                  strokeWidth={1.8}
                  style={{ margin: "0 auto 10px", width: 22, height: 22 }}
                />
                正在加载识别结果…
              </div>
            ) : !detail || detail.words.length === 0 ? (
              <div className="history-empty">这条记录没有识别到单词</div>
            ) : (
              detail.words.map((item) => {
                const info = detailInfos.get(item.word.toLowerCase());
                return (
                  <div
                    key={item.word}
                    className={`drawer-word${item.inWordbook ? " added" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={detailSelected.has(item.word)}
                      onChange={() => toggleDetailWord(item.word)}
                      aria-label={`选择 ${item.word}`}
                    />
                    <div className="drawer-word-main">
                      <strong>{item.word}</strong>
                      {info?.phonetic && <span>{info.phonetic}</span>}
                      <p>{info?.translation || "暂无释义，收录后可在生词本补充"}</p>
                    </div>
                    {speakable && (
                      <button
                        type="button"
                        className="sound-btn sm drawer-play"
                        title="朗读"
                        onClick={() => speakWord(item.word, accent)}
                      >
                        <Volume2 className="icon" strokeWidth={1.8} />
                      </button>
                    )}
                    <span className="check" title={item.inWordbook ? "已在生词本" : "未收录"}>
                      {item.inWordbook ? (
                        <Check className="icon" strokeWidth={2} />
                      ) : (
                        <Plus className="icon" strokeWidth={2} />
                      )}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <div className="drawer-foot">
            <button
              type="button"
              className="btn danger"
              disabled={!detail || deleting}
              onClick={() => {
                if (detail) setDeleteTargets([detail.id]);
              }}
            >
              <Trash2 className="icon" strokeWidth={1.8} />
              删除记录
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={detailSelected.size === 0 || adding || detailLoading}
              onClick={() => void addSelectedWords()}
            >
              {adding && <Loader2 className="icon animate-spin" strokeWidth={1.8} />}
              加入所选（{detailSelected.size}）
            </button>
          </div>
        </aside>
      </div>

      {deleteTargets && (
        <div className="modal-layer open" role="dialog" aria-modal="true">
          <div className="modal-backdrop" onClick={() => !deleting && setDeleteTargets(null)} />
          <div className="modal">
            <div className="modal-head">
              <h3>删除识别记录</h3>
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
              确定要删除选中的 {deleteTargets.length} 条识别记录吗？删除后无法恢复，已收录到生词本的单词不受影响。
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
                onClick={() => void handleDelete()}
              >
                {deleting && <Loader2 className="icon animate-spin" strokeWidth={1.8} />}
                确定删除
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
