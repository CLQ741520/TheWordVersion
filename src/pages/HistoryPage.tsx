import {
  ChevronLeft,
  ChevronRight,
  FileDown,
  History,
  Loader2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { ExportDialog } from "@/components/common/ExportDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  deleteRecognitionRecord,
  fetchRecognitionDetail,
  fetchRecognitionRecords,
  fetchRecognitionWords,
} from "@/services/recognitionService";
import { addWordsToWordbook } from "@/services/wordbookService";
import type { RecognitionDetail, RecognitionListItem } from "@/types/recognition";
import { exportRecognitionToXlsx } from "@/utils/exportXlsx";
import { isNativeApp } from "@/utils/saveFile";

const PAGE_SIZE = 15;

function formatSize(bytes: number): string {
  if (!bytes) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function HistoryPage() {
  const [items, setItems] = useState<RecognitionListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<RecognitionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [adding, setAdding] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<RecognitionListItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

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
    fetchRecognitionRecords({ q: debouncedQ, page, pageSize: PAGE_SIZE })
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
  }, [debouncedQ, page, refreshKey]);

  const openDetail = async (item: RecognitionListItem) => {
    setDetailOpen(true);
    setDetail(null);
    setDetailLoading(true);
    try {
      setDetail(await fetchRecognitionDetail(item.id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "获取识别详情失败");
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleAddAll = async () => {
    if (!detail) return;
    const pending = detail.words.filter((word) => !word.inWordbook);
    if (pending.length === 0) {
      toast.info("这些单词都已在生词本中");
      return;
    }
    setAdding(true);
    try {
      const result = await addWordsToWordbook(
        pending.map((item) => ({ word: item.word })),
        "ocr"
      );
      toast.success(
        result.added > 0 ? `已收录 ${result.added} 个单词` : "这些单词都已在生词本中"
      );
      setDetail(await fetchRecognitionDetail(detail.id));
      setRefreshKey((key) => key + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "收录失败");
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteRecognitionRecord(deleteTarget.id);
      toast.success("已删除识别记录");
      setDeleteTarget(null);
      // 删掉当前页最后一条时回退一页，否则原地刷新
      if (items.length === 1 && page > 1) {
        setPage((prev) => prev - 1);
      } else {
        setRefreshKey((key) => key + 1);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除识别记录失败");
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const all = await fetchRecognitionWords({ q: debouncedQ });
      if (all.length === 0) {
        toast.error("没有可导出的识别单词");
        setExportOpen(false);
        return;
      }
      await exportRecognitionToXlsx(all);
      toast.success(
        isNativeApp()
          ? `已生成 ${all.length} 个单词，请在系统面板中选择保存位置`
          : `已导出 ${all.length} 个识别单词`
      );
      setExportOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出识别历史失败");
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-6 flex flex-col items-center gap-3 text-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">识别历史</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            共 {total} 条记录<span className="hidden sm:inline">，可回看每次识别出的单词</span>
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => setExportOpen(true)}
            disabled={total === 0 || loading || exporting}
          >
            <FileDown className="mr-2 h-4 w-4" />
            导出 Excel
          </Button>
          <Button asChild variant="outline">
            <Link to="/">
              <Plus className="mr-2 h-4 w-4" />
              去识别图片
            </Link>
          </Button>
        </div>
      </header>

      <Card>
        <CardContent className="p-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="按文件名搜索…"
              className="pl-9"
            />
          </div>

          {loadError && (
            <div className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {loadError}
            </div>
          )}

          <div className="mt-4 hidden overflow-x-auto rounded-md border lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="whitespace-nowrap">文件</TableHead>
                  <TableHead className="whitespace-nowrap">大小</TableHead>
                  <TableHead className="whitespace-nowrap">单词数</TableHead>
                  <TableHead className="whitespace-nowrap">状态</TableHead>
                  <TableHead className="whitespace-nowrap">识别时间</TableHead>
                  <TableHead className="w-44">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium whitespace-nowrap">
                      {item.image_name || "-"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatSize(item.image_size)}
                    </TableCell>
                    <TableCell>{item.word_count}</TableCell>
                    <TableCell>
                      <Badge variant={item.status === "success" ? "success" : "destructive"}>
                        {item.status === "success" ? "成功" : "失败"}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {item.created_at}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-center gap-1">
                        <Button variant="outline" size="sm" onClick={() => void openDetail(item)}>
                          查看单词
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleteTarget(item)}
                          aria-label={`删除 ${item.image_name || "识别记录"}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="mt-4 space-y-2 lg:hidden">
            {items.map((item) => (
              <div key={item.id} className="rounded-md border p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 break-all text-sm font-medium">
                    {item.image_name || "-"}
                  </p>
                  <Badge variant={item.status === "success" ? "success" : "destructive"}>
                    {item.status === "success" ? "成功" : "失败"}
                  </Badge>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>{formatSize(item.image_size)}</span>
                  <span>{item.word_count} 个单词</span>
                  <span>{item.created_at}</span>
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    onClick={() => void openDetail(item)}
                  >
                    查看单词
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setDeleteTarget(item)}
                    aria-label={`删除 ${item.image_name || "识别记录"}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {loading && (
            <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              加载中…
            </div>
          )}

          {!loading && items.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <History className="h-10 w-10 text-muted-foreground" />
              <p className="mt-4 text-sm text-muted-foreground">
                {debouncedQ ? "没有符合条件的识别记录" : "还没有识别记录，去识别一些图片或文档吧"}
              </p>
              {!debouncedQ && (
                <Button asChild variant="outline" className="mt-4">
                  <Link to="/">去识别单词</Link>
                </Button>
              )}
            </div>
          )}

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
              <span>
                第 {page} / {totalPages} 页
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="mr-1 h-4 w-4" />
                  上一页
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  下一页
                  <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{detail?.imageName || "识别详情"}</DialogTitle>
            <DialogDescription>
              {detail
                ? `${detail.createdAt} · 共 ${detail.words.length} 个单词`
                : "正在加载识别结果…"}
            </DialogDescription>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              加载中…
            </div>
          ) : detail && detail.words.length > 0 ? (
            <div className="max-h-[55vh] overflow-y-auto">
              <div className="flex flex-wrap gap-2">
                {detail.words.map((item) => (
                  <span
                    key={item.word}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-sm",
                      item.inWordbook
                        ? "bg-secondary text-muted-foreground"
                        : "bg-emerald-50 text-emerald-700"
                    )}
                    title={item.inWordbook ? "已在生词本中" : "尚未收录"}
                  >
                    {item.word}
                    {item.inWordbook && <span className="ml-1 text-xs">已收录</span>}
                  </span>
                ))}
              </div>
              <p className="mt-4 text-xs text-muted-foreground">
                绿色为尚未收录的单词，可一键加入生词本。
              </p>
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              这条记录没有识别到单词
            </p>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>
              关闭
            </Button>
            <Button
              onClick={() => void handleAddAll()}
              disabled={adding || detailLoading || !detail || detail.words.every((w) => w.inWordbook)}
            >
              {adding && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              全部加入生词本
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="导出识别单词"
        description={
          <>
            将导出{debouncedQ ? `搜索「${debouncedQ}」匹配的` : "全部"}识别记录中识别到的单词，
            每个单词附带音标、中译，以及来源文件与识别时间。
          </>
        }
        busy={exporting}
        onConfirm={() => void handleExport()}
      />

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除识别记录</DialogTitle>
            <DialogDescription>
              确定要删除「{deleteTarget?.image_name || "未命名文件"}」这条识别记录吗？删除后无法恢复，已收录到生词本的单词不受影响。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              取消
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              确定删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
