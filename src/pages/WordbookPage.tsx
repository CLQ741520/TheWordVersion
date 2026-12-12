import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CircleCheck,
  Clock,
  Download,
  FileDown,
  FileSpreadsheet,
  GraduationCap,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";

import { ExportDialog } from "@/components/common/ExportDialog";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { formatDueLabel as formatDue } from "@/lib/date";
import { fetchStats } from "@/services/studyService";
import {
  addWordsToWordbook,
  deleteWordbookItem,
  deleteWordbookItems,
  fetchAllWordbookWords,
  fetchWordbook,
  updateWordbookItem,
} from "@/services/wordbookService";
import type { StatsResponse, WordbookItem, WordbookStatus } from "@/types/study";
import { exportClozeToXlsx, exportWordbookToXlsx } from "@/utils/exportXlsx";
import { isNativeApp } from "@/utils/saveFile";
import { canSpeak, speakWord, type Accent } from "@/utils/speech";

const PAGE_SIZES = [10, 20, 50];

type StatusFilter = WordbookStatus | "";

function paginationItems(total: number, current: number): (number | "dots")[] {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const wanted = new Set([1, total, current, current - 1, current + 1]);
  const sorted = [...wanted].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const result: (number | "dots")[] = [];
  sorted.forEach((value, index) => {
    if (index > 0 && value - sorted[index - 1] > 1) result.push("dots");
    result.push(value);
  });
  return result;
}

function accuracyOf(item: WordbookItem): number | null {
  const attempts = item.correct_count + item.wrong_count;
  if (attempts <= 0) return null;
  return Math.round((item.correct_count / attempts) * 100);
}

export default function WordbookPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const [items, setItems] = useState<WordbookItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useLocalStorage<number>("asywl:wordbook-page-size", 10);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("");
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [exportingCloze, setExportingCloze] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportClozeOpen, setExportClozeOpen] = useState(false);

  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [globalAccent] = useLocalStorage<Accent>("asywl:accent", "US");
  const [rowAccents, setRowAccents] = useState<Record<number, Accent>>({});
  const speakable = useMemo(() => canSpeak(), []);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState("");
  const [editing, setEditing] = useState<WordbookItem | null>(null);
  const [form, setForm] = useState({
    word: "",
    phonetic: "",
    translation: "",
    resetProgress: false,
  });
  const [saving, setSaving] = useState(false);

  const safePageSize = PAGE_SIZES.includes(pageSize) ? pageSize : 10;

  // 全局搜索跳转 /wordbook?q=xxx 时同步关键词
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const urlQuery = params.get("q") ?? "";
    if (urlQuery) {
      setQ(urlQuery);
      setPage(1);
    }
  }, [location.search]);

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
    fetchWordbook({ q: debouncedQ, status, page, pageSize: safePageSize })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        toast.error(error instanceof Error ? error.message : "获取生词本失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQ, status, page, safePageSize, refreshKey]);

  useEffect(() => {
    setSelected(new Set());
  }, [debouncedQ, status, page, safePageSize, refreshKey]);

  useEffect(() => {
    fetchStats()
      .then(setStats)
      .catch(() => setStats(null));
  }, [refreshKey]);

  const totalPages = Math.max(1, Math.ceil(total / safePageSize));

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const allSelected = items.length > 0 && items.every((item) => selected.has(item.id));

  const toggleAll = useCallback(
    (checked: boolean) => {
      setSelected(checked ? new Set(items.map((item) => item.id)) : new Set());
    },
    [items]
  );

  const toggleOne = useCallback((id: number, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ word: "", phonetic: "", translation: "", resetProgress: false });
    setDialogOpen(true);
  };

  const openEdit = (item: WordbookItem) => {
    setEditing(item);
    setForm({
      word: item.word,
      phonetic: item.phonetic,
      translation: item.translation,
      resetProgress: false,
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!form.word.trim()) {
      toast.error("请输入单词");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateWordbookItem(editing.id, {
          word: form.word.trim(),
          phonetic: form.phonetic.trim(),
          translation: form.translation.trim(),
          resetProgress: form.resetProgress,
        });
        toast.success(form.resetProgress ? "单词已更新并重置复习进度" : "单词已更新");
      } else {
        const result = await addWordsToWordbook(
          [
            {
              word: form.word.trim(),
              phonetic: form.phonetic.trim(),
              translation: form.translation.trim(),
            },
          ],
          "manual"
        );
        if (result.added > 0) toast.success("已加入生词本");
        else toast.warning("该单词已在生词本中");
      }
      setDialogOpen(false);
      setRefreshKey((key) => key + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: WordbookItem) => {
    if (!window.confirm(`确定从生词本删除「${item.word}」吗？`)) return;
    try {
      await deleteWordbookItem(item.id);
      toast.success("已删除");
      setRefreshKey((key) => key + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    }
  };

  const handleBatchDelete = async () => {
    if (selected.size === 0) return;
    if (!window.confirm(`确定删除选中的 ${selected.size} 个单词吗？`)) return;
    try {
      await deleteWordbookItems([...selected]);
      toast.success(`已删除 ${selected.size} 个单词`);
      setSelected(new Set());
      setRefreshKey((key) => key + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "批量删除失败");
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const all = await fetchAllWordbookWords({ q: debouncedQ, status });
      if (all.length === 0) {
        toast.error("没有可导出的单词");
        setExportOpen(false);
        return;
      }
      await exportWordbookToXlsx(all);
      toast.success(
        isNativeApp()
          ? `已生成 ${all.length} 个单词，请在系统面板中选择保存位置`
          : `已导出 ${all.length} 个单词`
      );
      setExportOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出失败");
    } finally {
      setExporting(false);
    }
  };

  const handleExportCloze = async () => {
    setExportingCloze(true);
    try {
      const all = await fetchAllWordbookWords({ q: debouncedQ, status });
      if (all.length === 0) {
        toast.error("没有可导出的单词");
        setExportClozeOpen(false);
        return;
      }
      await exportClozeToXlsx(all);
      toast.success(
        isNativeApp()
          ? `已生成 ${all.length} 个单词的挖空练习，请在系统面板中选择保存位置`
          : `已生成 ${all.length} 个单词的挖空练习`
      );
      setExportClozeOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出挖空题失败");
    } finally {
      setExportingCloze(false);
    }
  };

  const handleExportSelected = async () => {
    const chosen = items.filter((item) => selected.has(item.id));
    if (chosen.length === 0) return;
    try {
      await exportWordbookToXlsx(chosen);
      toast.success(`已导出所选 ${chosen.length} 个单词`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出所选失败");
    }
  };

  const openJump = () => {
    setJumpValue(String(page));
    setJumpOpen(true);
  };

  const submitJump = () => {
    const target = Number.parseInt(jumpValue, 10);
    if (!Number.isFinite(target) || target < 1 || target > totalPages) {
      toast.error(`页码需要在 1 到 ${totalPages} 之间`);
      return;
    }
    setPage(target);
    setJumpOpen(false);
  };

  const accentOf = (item: WordbookItem): Accent => rowAccents[item.id] ?? globalAccent;

  const speak = (item: WordbookItem) => {
    if (!speakable) {
      toast.info("当前环境不支持语音朗读");
      return;
    }
    speakWord(item.word, accentOf(item));
  };

  const kpi = {
    total: stats?.wordbookTotal ?? total,
    learning: stats?.learningCount ?? null,
    mastered: stats?.masteredCount ?? null,
    due: stats?.dueCount ?? null,
  };

  const ratio = (value: number | null) => {
    if (value === null || kpi.total <= 0) return "—";
    return `${Math.round((value / kpi.total) * 100)}% 占词库`;
  };

  const pageItems = paginationItems(totalPages, page);
  const visibleStart = total === 0 ? 0 : (page - 1) * safePageSize + 1;
  const visibleEnd = Math.min(total, page * safePageSize);

  return (
    <section className="view active">
      <div className="page-head">
        <div className="page-head-text">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            你的词库
          </div>
          <h1>生词本</h1>
          <p>管理所有收录的单词，按掌握程度筛选，并安排下一次复习。</p>
        </div>
        <div className="page-actions page-actions-grid">
          <button type="button" className="btn ghost" onClick={() => navigate("/learn")}>
            <Sparkles className="icon" strokeWidth={1.8} />
            去学习
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => setExportClozeOpen(true)}
            disabled={exportingCloze || total === 0}
          >
            <FileSpreadsheet className="icon" strokeWidth={1.8} />
            导出挖空
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => setExportOpen(true)}
            disabled={exporting || total === 0}
          >
            <Download className="icon" strokeWidth={1.8} />
            导出
          </button>
          <button type="button" className="btn primary" onClick={openCreate}>
            <Plus className="icon" strokeWidth={1.8} />
            添加单词
          </button>
        </div>
      </div>

      <div className="kpi-row compact">
        <div className="kpi-card highlight">
          <div className="kpi-top">
            <span>全部单词</span>
            <Layers className="icon" strokeWidth={1.8} />
          </div>
          <strong>{kpi.total}</strong>
          <div className="kpi-foot">当前词库总量</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-top">
            <span>学习中</span>
            <GraduationCap className="icon" strokeWidth={1.8} />
          </div>
          <strong>{kpi.learning ?? "—"}</strong>
          <div className="kpi-foot">{ratio(kpi.learning)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-top">
            <span>已掌握</span>
            <CircleCheck className="icon" strokeWidth={1.8} />
          </div>
          <strong>{kpi.mastered ?? "—"}</strong>
          <div className="kpi-foot">{ratio(kpi.mastered)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-top">
            <span>今日待复习</span>
            <Clock className="icon" strokeWidth={1.8} />
          </div>
          <strong>{kpi.due ?? "—"}</strong>
          <div className="kpi-foot">{kpi.due && kpi.due > 0 ? "已到复习时间" : "暂无到期单词"}</div>
        </div>
      </div>

      <div className="panel table-panel">
        <div className="toolbar">
          <div className="toolbar-left">
            <div className="searchbox compact">
              <Search className="icon" strokeWidth={1.8} />
              <input
                type="text"
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder="搜索单词或释义…"
                autoComplete="off"
                aria-label="搜索生词本"
              />
            </div>
            <div className="chips">
              {[
                { value: "", label: "全部" },
                { value: "learning", label: "学习中" },
                { value: "mastered", label: "已掌握" },
              ].map((option) => (
                <button
                  key={option.label}
                  type="button"
                  className={`chip${status === option.value ? " active" : ""}`}
                  onClick={() => {
                    setStatus(option.value as StatusFilter);
                    setPage(1);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div className="toolbar-right">
            <div className="page-size-group">
              <span className="muted-text">每页</span>
              <div className="segmented sm">
                {PAGE_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    className={safePageSize === size ? "active" : ""}
                    onClick={() => {
                      setPageSize(size);
                      setPage(1);
                    }}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              className="btn ghost sm bulk-select-all"
              onClick={() => toggleAll(!allSelected)}
              disabled={loading || items.length === 0}
            >
              {allSelected ? "取消全选" : "全选当前页"}
            </button>
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => setExportOpen(true)}
              disabled={exporting || total === 0}
            >
              <FileDown className="icon" strokeWidth={1.8} />
              导出
            </button>
          </div>
        </div>

        <div className="table-wrap scroll-y">
          <table className="word-table">
            <thead>
              <tr>
                <th className="check-col">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(event) => toggleAll(event.target.checked)}
                    aria-label="全选当前页"
                  />
                </th>
                <th>单词</th>
                <th>释义</th>
                <th>状态</th>
                <th>正确率</th>
                <th>下次复习</th>
                <th className="action-col" />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const due = formatDue(item.due_at);
                const accuracy = accuracyOf(item);
                const accent = accentOf(item);
                const phoneticUK = item.phonetic_uk || "";
                const phoneticUS = item.phonetic_us || "";
                // 只有英美音标都存在且不同时才值得提供切换
                const hasAccentChoice = Boolean(
                  phoneticUK && phoneticUS && phoneticUK !== phoneticUS
                );
                const shownPhonetic = hasAccentChoice
                  ? accent === "UK"
                    ? phoneticUK
                    : phoneticUS
                  : item.phonetic;
                return (
                  <tr key={item.id}>
                    <td className="check-col">
                      <input
                        type="checkbox"
                        checked={selected.has(item.id)}
                        onChange={(event) => toggleOne(item.id, event.target.checked)}
                        aria-label={`选择 ${item.word}`}
                      />
                    </td>
                    <td className="word-col">
                      <div className="word-cell">
                        <strong>{item.word}</strong>
                        <div className="phonetic-row tight">
                          {shownPhonetic && <span className="phonetic-text">{shownPhonetic}</span>}
                          {hasAccentChoice && (
                            <div className="accent-toggle" aria-label="选择发音口音">
                              {(["US", "UK"] as Accent[]).map((value) => (
                                <button
                                  key={value}
                                  type="button"
                                  className={accent === value ? "active" : ""}
                                  onClick={() =>
                                    setRowAccents((prev) => ({ ...prev, [item.id]: value }))
                                  }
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
                            onClick={() => speak(item)}
                          >
                            <Volume2 className="icon" strokeWidth={1.8} />
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="meaning-cell">{item.translation || "—"}</td>
                    <td className="status-col">
                      <span className={`status-pill ${item.status}`}>
                        {item.status === "mastered" ? "已掌握" : "学习中"}
                      </span>
                    </td>
                    <td className="accuracy-col">
                      <div className="mastery-cell">
                        <div className="mastery-bar">
                          <span style={{ width: `${accuracy ?? 0}%` }} />
                        </div>
                        <em>{accuracy === null ? "—" : `${accuracy}%`}</em>
                      </div>
                    </td>
                    <td className={`due-cell${due.overdue ? " overdue" : ""}`}>{due.text}</td>
                    <td className="action-col">
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="编辑"
                          onClick={() => openEdit(item)}
                        >
                          <Pencil className="icon" strokeWidth={1.8} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="删除"
                          onClick={() => void handleDelete(item)}
                        >
                          <Trash2 className="icon" strokeWidth={1.8} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {loading && (
                <tr className="table-status-row">
                  <td colSpan={7} className="table-empty">
                    <Loader2 className="icon animate-spin" strokeWidth={1.8} />
                    正在加载…
                  </td>
                </tr>
              )}
              {!loading && items.length === 0 && (
                <tr className="table-status-row">
                  <td colSpan={7} className="table-empty">
                    <BookOpen className="icon" strokeWidth={1.8} />
                    {debouncedQ || status
                      ? "没有符合条件的单词"
                      : "生词本还是空的，去识别页面收录单词吧"}
                    {!debouncedQ && !status && (
                      <button type="button" className="btn ghost sm" onClick={() => navigate("/")}>
                        去识别单词
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="table-foot">
          <div className="selection-info">
            {selected.size > 0
              ? `已选择 ${selected.size} 项`
              : total > 0
                ? `显示 ${visibleStart} - ${visibleEnd} 条`
                : "暂无单词"}
          </div>
          <div className="pagination">
            <span className="page-total">
              共 <strong>{total}</strong> 条
            </span>
            <button
              type="button"
              className="page-btn"
              title="上一页"
              disabled={page <= 1 || loading}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              <ArrowLeft className="icon" strokeWidth={1.8} />
            </button>
            <div className="page-numbers">
              {pageItems.map((entry, index) =>
                entry === "dots" ? (
                  <span className="page-dots" key={`dots-${index}`}>
                    …
                  </span>
                ) : (
                  <button
                    key={entry}
                    type="button"
                    className={`page-btn${entry === page ? " active" : ""}`}
                    onClick={() => setPage(entry)}
                  >
                    {entry}
                  </button>
                )
              )}
            </div>
            <button
              type="button"
              className="page-btn"
              title="下一页"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
            >
              <ArrowRight className="icon" strokeWidth={1.8} />
            </button>
            <button
              type="button"
              className="page-btn jump-btn"
              title="跳转到指定页"
              disabled={totalPages <= 1 || loading}
              onClick={openJump}
            >
              跳页
            </button>
          </div>
        </div>
      </div>

      {selected.size > 0 && (
        <div className="bulk-bar show">
          <span>
            已选择 <strong>{selected.size}</strong> 个单词
          </span>
          <div className="bulk-actions">
            <button type="button" className="btn ghost sm" onClick={() => void handleExportSelected()}>
              <Download className="icon" strokeWidth={1.8} />
              导出所选
            </button>
            <button
              type="button"
              className="btn danger sm"
              onClick={() => void handleBatchDelete()}
            >
              <Trash2 className="icon" strokeWidth={1.8} />
              删除
            </button>
          </div>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "编辑单词" : "新增单词"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "修改单词后，音标和中译会自动重新查询；也可以手动填写覆盖。学习状态由学习情况自动维护，也可重置复习进度。"
                : "手动添加单词，音标和释义留空时会自动联网查询；新单词默认处于学习中。"}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="word-input" className="text-sm font-medium">
                单词 / 词组
              </label>
              <Input
                id="word-input"
                value={form.word}
                onChange={(event) => setForm((prev) => ({ ...prev, word: event.target.value }))}
                placeholder="例如：apple"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="phonetic-input" className="text-sm font-medium">
                音标（可选）
              </label>
              <Input
                id="phonetic-input"
                value={form.phonetic}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, phonetic: event.target.value }))
                }
                placeholder="例如：/ˈæpl/"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="translation-input" className="text-sm font-medium">
                中译（可选）
              </label>
              <Textarea
                id="translation-input"
                value={form.translation}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, translation: event.target.value }))
                }
                placeholder="例如：苹果"
                rows={3}
              />
            </div>
            {editing && (
              <>
                <div className="space-y-1.5">
                  <span className="text-sm font-medium">学习状态</span>
                  <div
                    id="status-readonly"
                    className="flex h-9 w-full items-center rounded-md border border-input bg-muted/50 px-3 text-sm text-muted-foreground"
                  >
                    {editing.status === "mastered" ? "已掌握" : "学习中"}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    学习状态由学习情况自动更新：复习连续认识 3 次后标记为已掌握；忘记或测验答错会自动回到学习中。
                  </p>
                </div>
                <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
                  <Checkbox
                    checked={form.resetProgress}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({ ...prev, resetProgress: checked === true }))
                    }
                    aria-label="重置复习进度"
                  />
                  <span>
                    重置复习进度
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      清空间隔重复记录并标记为学习中，该单词会重新进入复习队列。
                    </span>
                  </span>
                </label>
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              取消
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={jumpOpen} onOpenChange={setJumpOpen}>
        <DialogContent className="wordbook-jump-dialog">
          <DialogHeader>
            <DialogTitle>跳转到指定页</DialogTitle>
            <DialogDescription>
              当前第 {page} 页，共 {totalPages} 页。请输入 1–{totalPages} 之间的页码。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor="jump-page-input" className="text-sm font-medium">
              页码
            </label>
            <Input
              id="jump-page-input"
              className="wordbook-jump-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={totalPages}
              value={jumpValue}
              onChange={(event) => setJumpValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  submitJump();
                }
              }}
              placeholder={`1 - ${totalPages}`}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setJumpOpen(false)}>
              取消
            </Button>
            <Button onClick={submitJump}>跳转</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="导出 Excel"
        description={
          <>
            将导出{debouncedQ || status ? "当前筛选结果的" : "全部"} {total}{" "}
            个单词，包含音标、中译与复习进度。
          </>
        }
        busy={exporting}
        onConfirm={() => void handleExport()}
      />

      <ExportDialog
        open={exportClozeOpen}
        onOpenChange={setExportClozeOpen}
        title="导出挖空题"
        description={
          <>
            将生成{debouncedQ || status ? "当前筛选结果的" : "全部"} {total}{" "}
            个单词的挖空练习，包含「挖空练习」和「答案」两个工作表。
          </>
        }
        confirmText="生成挖空题"
        busy={exportingCloze}
        onConfirm={() => void handleExportCloze()}
      />
    </section>
  );
}
