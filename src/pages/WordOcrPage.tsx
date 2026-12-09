import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDropzone, type FileRejection } from "react-dropzone";
import { useNavigate } from "react-router-dom";
import {
  BookOpen,
  Check,
  FileDown,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  Plus,
  ScanLine,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { ExportDialog } from "@/components/common/ExportDialog";
import {
  fetchRecognitionDetail,
  fetchRecognitionRecords,
} from "@/services/recognitionService";
import { fetchStats, saveRecognitionRecord } from "@/services/studyService";
import { extractTextFromFile, recognizeImage } from "@/services/ocrService";
import {
  addWordsToWordbook,
  fetchWordbookWords,
} from "@/services/wordbookService";
import { fetchWordInfo, type WordInfo } from "@/services/wordInfoService";
import type { RecognitionListItem } from "@/types/recognition";
import { extractEnglishWords, type ExtractedWord } from "@/utils/extractWords";
import { exportWordInfoToXlsx } from "@/utils/exportXlsx";
import { fileToBase64, isImageFile, validateUploadFile } from "@/utils/fileToBase64";
import { isTouchOrNative } from "@/utils/platform";
import { isNativeApp } from "@/utils/saveFile";

interface PreviewFile {
  id: string;
  file: File;
  preview: string;
  /** 图片走联网 OCR，文档走文本提取 */
  kind: "image" | "document";
}

interface MiniStats {
  todayAdded: number | null;
  dueCount: number | null;
  wordbookTotal: number | null;
}

function formatFileSize(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return "0 B";
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function formatWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const WordOcrPage: React.FC = () => {
  const navigate = useNavigate();

  const [files, setFiles] = useState<PreviewFile[]>([]);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [results, setResults] = useState<WordInfo[]>([]);
  const [sourceName, setSourceName] = useState("");
  const [existingWords, setExistingWords] = useState<Set<string>>(new Set());
  const [selectedWords, setSelectedWords] = useState<Set<string>>(new Set());
  const [isAdding, setIsAdding] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [recentRecords, setRecentRecords] = useState<RecognitionListItem[]>([]);
  const [recentLoadingId, setRecentLoadingId] = useState<number | null>(null);
  const [miniStats, setMiniStats] = useState<MiniStats>({
    todayAdded: null,
    dueCount: null,
    wordbookTotal: null,
  });

  const filesRef = useRef(files);
  filesRef.current = files;

  useEffect(
    () => () => {
      filesRef.current.forEach((item) => {
        if (item.preview) URL.revokeObjectURL(item.preview);
      });
    },
    []
  );

  // 「识别结果」高度跟随左侧「最近识别」面板，使两栏底部齐平
  const ocrMainRef = useRef<HTMLDivElement>(null);
  const ocrSideRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const main = ocrMainRef.current;
    const side = ocrSideRef.current;
    if (!main || !side) return;
    const syncSideHeight = () => {
      // 窄屏为上下排列，高度继续交给 CSS 媒体查询控制
      if (window.matchMedia("(max-width: 1080px)").matches) {
        side.style.height = "";
        return;
      }
      side.style.height = `${main.offsetHeight}px`;
    };
    const observer = new ResizeObserver(syncSideHeight);
    observer.observe(main);
    window.addEventListener("resize", syncSideHeight);
    syncSideHeight();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncSideHeight);
      side.style.height = "";
    };
  }, []);

  const loadRecent = useCallback(() => {
    fetchRecognitionRecords({ pageSize: 3 })
      .then((response) => setRecentRecords(response.items))
      .catch(() => setRecentRecords([]));
  }, []);

  const loadMiniStats = useCallback(() => {
    fetchStats()
      .then((stats) =>
        setMiniStats({
          todayAdded: stats.todayAdded,
          dueCount: stats.dueCount,
          wordbookTotal: stats.wordbookTotal,
        })
      )
      .catch(() =>
        setMiniStats({ todayAdded: null, dueCount: null, wordbookTotal: null })
      );
  }, []);

  useEffect(() => {
    fetchWordbookWords()
      .then((words) => setExistingWords(new Set(words)))
      .catch(() => {
        // 生词本标记失败不影响识别主流程
      });
    loadRecent();
    loadMiniStats();
  }, [loadRecent, loadMiniStats]);

  const acceptFiles = useCallback((acceptedFiles: File[]) => {
    const newFiles: PreviewFile[] = [];
    for (const file of acceptedFiles) {
      const validation = validateUploadFile(file);
      if (!validation.valid) {
        toast.error(validation.message);
        continue;
      }
      const image = isImageFile(file);
      newFiles.push({
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        preview: image ? URL.createObjectURL(file) : "",
        kind: image ? "image" : "document",
      });
    }
    if (newFiles.length > 0) {
      setFiles((prev) => [...prev, ...newFiles]);
    }
  }, []);

  const onDropRejected = useCallback((fileRejections: FileRejection[]) => {
    for (const rejection of fileRejections) {
      const errors = rejection.errors.map((e) => e.message).join("；");
      toast.error(`文件「${rejection.file.name}」被拒绝：${errors}`);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop: acceptFiles,
    onDropRejected,
    accept: {
      "image/*": [".jpeg", ".jpg", ".png", ".bmp", ".webp"],
      "application/pdf": [".pdf"],
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
      "application/vnd.ms-excel": [".xls", ".csv"],
      "text/plain": [".txt"],
    },
    multiple: true,
  });

  // Ctrl + V 直接粘贴剪贴板中的截图
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      const pasted: File[] = [];
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        if (!item.type.startsWith("image/")) continue;
        const file = item.getAsFile();
        if (file) pasted.push(file);
      }
      if (pasted.length > 0) {
        event.preventDefault();
        acceptFiles(pasted);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [acceptFiles]);

  const removeFile = useCallback((id: string) => {
    setFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target && target.preview) URL.revokeObjectURL(target.preview);
      return prev.filter((f) => f.id !== id);
    });
  }, []);

  const handleRecognize = useCallback(async () => {
    if (files.length === 0) {
      toast.error("请先上传至少一张图片或一个文档");
      return;
    }

    setIsRecognizing(true);
    setResults([]);
    setSourceName(files.length === 1 ? files[0].file.name : `${files.length} 个文件`);
    const toastId = toast.loading("正在识别文件中的单词，请稍候…");

    const allWords: ExtractedWord[] = [];
    const perImageResults: { imageName: string; imageSize: number; words: string[] }[] = [];
    let failedCount = 0;

    try {
      for (const item of files) {
        try {
          let words: ExtractedWord[];
          if (item.kind === "image") {
            // 图片统一走联网 OCR（百度 accurate_basic）
            const base64 = await fileToBase64(item.file);
            const ocrResult = await recognizeImage(base64);
            words = extractEnglishWords(ocrResult.words_result.map((w) => w.words));
          } else {
            // Excel / Word / PDF 由后端提取文本后提词
            words = extractEnglishWords([await extractTextFromFile(item.file)]);
          }
          allWords.push(...words);
          perImageResults.push({
            imageName: item.file.name,
            imageSize: item.file.size,
            words: words.map((word) => word.text),
          });
        } catch (itemErr) {
          failedCount++;
          const itemMessage = itemErr instanceof Error ? itemErr.message : "未知错误";
          toast.error(`文件「${item.file.name}」识别失败：${itemMessage}`);
        }
      }

      if (allWords.length === 0) {
        if (failedCount > 0) {
          toast.error("所有文件均识别失败，请检查文件内容或网络后重试", { id: toastId });
        } else {
          toast.success("文件中未识别到任何英文单词，请确认文件包含英语内容", { id: toastId });
        }
        return;
      }

      if (failedCount > 0) {
        toast.warning(`${failedCount} 个文件识别失败，已跳过`, { id: toastId });
      } else {
        toast.loading(`已识别 ${allWords.length} 个单词和词组，正在查询释义…`, { id: toastId });
      }

      const wordTexts = allWords.map((w) => w.text);
      const wordInfos = await fetchWordInfo(wordTexts);

      // 图片里本来就有中译时优先使用图片中的释义，避免被词典翻译覆盖
      const originalMeanings = new Map<string, string>();
      for (const word of allWords) {
        if (!word.translation) continue;
        const key = word.text;
        if (!originalMeanings.has(key)) originalMeanings.set(key, word.translation);
      }
      const mergedInfos = wordInfos.map((info) => {
        const original = originalMeanings.get(info.word);
        return original ? { ...info, translation: original } : info;
      });

      setResults(mergedInfos);
      setSelectedWords(
        new Set(
          mergedInfos
            .filter((info) => !existingWords.has(info.word))
            .map((info) => info.word)
        )
      );
      toast.success(`成功识别并查询 ${wordInfos.length} 个单词和词组`, { id: toastId });

      // 识别记录写入数据库，供后续统计与历史追溯
      void Promise.allSettled(
        perImageResults.map((record) =>
          saveRecognitionRecord({ ...record, status: "success" })
        )
      ).then(() => {
        loadRecent();
        loadMiniStats();
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "识别过程出现未知错误";
      toast.error(message, { id: toastId });
    } finally {
      setIsRecognizing(false);
    }
  }, [files, existingWords, loadRecent, loadMiniStats]);

  const openRecentRecord = useCallback(
    async (record: RecognitionListItem) => {
      if (record.status !== "success") {
        toast.info("该记录识别失败，没有可查看的单词");
        return;
      }
      setRecentLoadingId(record.id);
      try {
        const detail = await fetchRecognitionDetail(record.id);
        if (detail.words.length === 0) {
          toast.info("该记录中没有识别到单词");
          return;
        }
        const infos = await fetchWordInfo(detail.words.map((item) => item.word));
        const merged = new Map<string, WordInfo>();
        for (const info of infos) merged.set(info.word, info);
        const words = detail.words.map((item) => {
          const info = merged.get(item.word);
          return {
            word: item.word,
            phonetic: info?.phonetic ?? "",
            phoneticUK: info?.phoneticUK ?? "",
            phoneticUS: info?.phoneticUS ?? "",
            translation: info?.translation ?? "",
          } as WordInfo;
        });

        setExistingWords((prev) => {
          const next = new Set(prev);
          for (const item of detail.words) {
            if (item.inWordbook) next.add(item.word);
          }
          return next;
        });
        setResults(words);
        setSourceName(detail.imageName || `记录 #${detail.id}`);
        setSelectedWords(
          new Set(
            words
              .filter((item) => !existingWords.has(item.word))
              .map((item) => item.word)
          )
        );
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "加载识别记录失败");
      } finally {
        setRecentLoadingId(null);
      }
    },
    [existingWords]
  );

  const selectableWords = useMemo(
    () =>
      results
        .filter((item) => !existingWords.has(item.word))
        .map((item) => item.word),
    [results, existingWords]
  );

  const allSelectableSelected =
    selectableWords.length > 0 && selectableWords.every((word) => selectedWords.has(word));

  const toggleSelectAll = useCallback(
    (checked: boolean) => {
      setSelectedWords(checked ? new Set(selectableWords) : new Set());
    },
    [selectableWords]
  );

  const toggleSelectWord = useCallback((word: string, checked: boolean) => {
    setSelectedWords((prev) => {
      const next = new Set(prev);
      if (checked) next.add(word);
      else next.delete(word);
      return next;
    });
  }, []);

  const addItems = useCallback(
    async (items: WordInfo[]) => {
      if (items.length === 0) {
        toast.error("没有需要收录的单词");
        return;
      }
      setIsAdding(true);
      try {
        const result = await addWordsToWordbook(
          items.map((item) => ({
            word: item.word,
            phonetic: item.phonetic,
            phoneticUK: item.phoneticUK,
            phoneticUS: item.phoneticUS,
            translation: item.translation,
          })),
          "ocr"
        );
        if (result.added > 0) {
          toast.success(`已收录 ${result.added} 个单词到生词本`);
        }
        if (result.skipped > 0) {
          toast.info(`有 ${result.skipped} 个单词已在生词本中`);
        }
        setExistingWords((prev) => {
          const next = new Set(prev);
          for (const item of items) next.add(item.word);
          return next;
        });
        setSelectedWords((prev) => {
          const next = new Set(prev);
          for (const item of items) next.delete(item.word);
          return next;
        });
        loadMiniStats();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "收录到生词本失败");
      } finally {
        setIsAdding(false);
      }
    },
    [loadMiniStats]
  );

  const handleAddSelected = useCallback(() => {
    const selectedItems = results.filter((item) => selectedWords.has(item.word));
    void addItems(selectedItems);
  }, [results, selectedWords, addItems]);

  const handleAddAll = useCallback(() => {
    const items = results.filter((item) => !existingWords.has(item.word));
    void addItems(items);
  }, [results, existingWords, addItems]);

  const handleExport = useCallback(async () => {
    if (results.length === 0) {
      toast.error("暂无可导出的识别结果");
      setExportOpen(false);
      return;
    }
    setExporting(true);
    try {
      await exportWordInfoToXlsx(results);
      toast.success(
        isNativeApp()
          ? `已生成 ${results.length} 个单词，请在系统面板中选择保存位置`
          : `已导出 ${results.length} 个单词`
      );
      setExportOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "导出表格失败");
    } finally {
      setExporting(false);
    }
  }, [results]);

  const hasResults = results.length > 0;
  const existingCount = results.length - selectableWords.length;

  const statusText = isRecognizing
    ? "正在识别，请稍候…"
    : sourceName
      ? `来自「${sourceName}」，可勾选后入库`
      : "等待上传图片";

  return (
    <section className="view active">
      <div className="page-head ocr-head">
        <div className="page-head-text ocr-head-text">
          <div className="ocr-head-title">
            <div className="eyebrow">
              <span className="eyebrow-dot" />
              扫描 · 提取 · 入库
            </div>
            <h1>单词识别</h1>
          </div>
          <p>
            <span className="ocr-desc-full">
              上传照片、截图或粘贴剪贴板内容，自动提取单词并生成可复习的卡片。
            </span>
            <span className="ocr-desc-short">上传照片或截图，自动识别单词</span>
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn ghost" onClick={() => navigate("/history")}>
            <History className="icon" strokeWidth={1.8} />
            历史记录
          </button>
          <button
            type="button"
            className="btn ghost"
            disabled={!hasResults || isRecognizing || exporting}
            onClick={() => setExportOpen(true)}
          >
            <FileDown className="icon" strokeWidth={1.8} />
            导出表格
          </button>
          <button type="button" className="btn primary" onClick={() => open()}>
            <ImageIcon className="icon" strokeWidth={1.8} />
            上传图片
          </button>
        </div>
      </div>

      <div className="mini-stats">
        <div className="mini-stat">
          <div className="mini-icon blue">
            <ScanLine className="icon" strokeWidth={1.8} />
          </div>
          <div>
            <span>今日新增</span>
            <strong>
              {miniStats.todayAdded ?? "—"} <small>个单词</small>
            </strong>
          </div>
        </div>
        <div
          className="mini-stat clickable"
          role="button"
          tabIndex={0}
          title="开始学习"
          onClick={() => navigate("/learn")}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              navigate("/learn");
            }
          }}
        >
          <div className="mini-icon amber">
            <Sparkles className="icon" strokeWidth={1.8} />
          </div>
          <div>
            <span>待复习</span>
            <strong>
              {miniStats.dueCount ?? "—"} <small>个单词</small>
            </strong>
          </div>
        </div>
        <div
          className="mini-stat clickable"
          role="button"
          tabIndex={0}
          title="打开生词本"
          onClick={() => navigate("/wordbook")}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              navigate("/wordbook");
            }
          }}
        >
          <div className="mini-icon teal">
            <BookOpen className="icon" strokeWidth={1.8} />
          </div>
          <div>
            <span>生词本</span>
            <strong>
              {miniStats.wordbookTotal ?? "—"} <small>个单词</small>
            </strong>
          </div>
        </div>
      </div>

      <div className="ocr-grid">
        <div className="ocr-main" ref={ocrMainRef}>
          <div
            {...getRootProps()}
            className={`dropzone${isDragActive ? " dragover" : ""}${isRecognizing ? " scanning" : ""}`}
            tabIndex={0}
            role="button"
            aria-label="上传图片或文档"
          >
            <input {...getInputProps()} />
            <div className="drop-glow" />
            <div className="drop-grid" />
            <div className="drop-icon-wrap">
              <div className="drop-icon">
                {isRecognizing ? (
                  <Loader2 className="icon" strokeWidth={1.8} />
                ) : (
                  <ImageIcon className="icon" strokeWidth={1.8} />
                )}
              </div>
              {!isRecognizing && <span className="drop-pulse" />}
            </div>
            <h3>
              {isRecognizing
                ? "正在识别文件…"
                : isTouchOrNative()
                  ? "点击选择图片或文档"
                  : "拖拽图片或文档到这里"}
            </h3>
            <p>图片单张 ≤ 3MB；文档单个 ≤ 30MB</p>
            <div className="drop-formats">
              <span className="fmt-chip">JPG</span>
              <span className="fmt-chip">PNG</span>
              <span className="fmt-chip">BMP</span>
              <span className="fmt-chip">WebP</span>
              <span className="fmt-sep" />
              <span className="fmt-chip doc">Word</span>
              <span className="fmt-chip doc">Excel</span>
              <span className="fmt-chip doc">PDF</span>
              <span className="fmt-chip doc">TXT</span>
            </div>
            <div className="drop-actions">
              <button
                type="button"
                className="btn ghost"
                onClick={(event) => {
                  event.stopPropagation();
                  open();
                }}
              >
                选择文件
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={isRecognizing || files.length === 0}
                onClick={(event) => {
                  event.stopPropagation();
                  void handleRecognize();
                }}
              >
                {isRecognizing ? (
                  <Loader2 className="icon animate-spin" strokeWidth={1.8} />
                ) : (
                  <ScanLine className="icon" strokeWidth={1.8} />
                )}
                {isRecognizing
                  ? "识别中…"
                  : `开始识别${files.length > 0 ? `（${files.length}）` : ""}`}
              </button>
            </div>
            {!isTouchOrNative() && (
              <div className="drop-hint">
                <kbd>Ctrl</kbd> + <kbd>V</kbd> 可直接粘贴截图
              </div>
            )}
          </div>

          {files.length > 0 && (
            <div className="selected-files">
              {files.map((item) => (
                <div className="file-chip" key={item.id}>
                  {item.preview ? (
                    <img src={item.preview} alt={item.file.name} />
                  ) : (
                    <span className="file-icon">
                      <FileText className="icon" strokeWidth={1.8} />
                    </span>
                  )}
                  <span title={item.file.name}>{item.file.name}</span>
                  <small>{formatFileSize(item.file.size)}</small>
                  <button
                    type="button"
                    title="移除文件"
                    aria-label={`移除 ${item.file.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      removeFile(item.id);
                    }}
                  >
                    <X className="icon" strokeWidth={2} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="panel recent-panel">
            <div className="panel-head">
              <div>
                <h3>最近识别</h3>
                <p>
                  <span className="recent-desc-full">点击任意一条记录，查看并挑选其中的单词</span>
                  <span className="recent-desc-short">点击记录挑选单词</span>
                </p>
              </div>
              <button type="button" className="text-btn" onClick={() => navigate("/history")}>
                查看全部
              </button>
            </div>
            {recentRecords.length === 0 ? (
              <p className="recent-empty">还没有识别记录，上传第一张图片开始吧。</p>
            ) : (
              <div className="recent-grid">
                {recentRecords.map((record) => (
                  <div
                    key={record.id}
                    className="recent-item"
                    role="button"
                    tabIndex={0}
                    onClick={() => void openRecentRecord(record)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        void openRecentRecord(record);
                      }
                    }}
                  >
                    <div className="recent-thumb">
                      {recentLoadingId === record.id ? (
                        <Loader2 className="icon animate-spin" strokeWidth={1.8} />
                      ) : (
                        <FileText className="icon" strokeWidth={1.8} />
                      )}
                      <span className="thumb-count">{record.word_count} 词</span>
                    </div>
                    <div className="recent-name" title={record.image_name}>
                      {record.image_name}
                    </div>
                    <div className="recent-meta">
                      <span>{formatWhen(record.created_at)}</span>
                      <span>{record.status === "success" ? "已识别" : "识别失败"}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <aside className="panel ocr-side" ref={ocrSideRef}>
          <div className="panel-head">
            <div>
              <h3>识别结果</h3>
              <p>{statusText}</p>
            </div>
            <span className="badge">{results.length} 个单词</span>
          </div>

          {!hasResults ? (
            <div className="ocr-empty">
              <div className="empty-illustration">
                <ScanLine className="icon" strokeWidth={1.8} />
              </div>
              <h4>{isRecognizing ? "正在识别…" : "还没有识别结果"}</h4>
              <p>
                <span className="ocr-empty-desc-full">
                  上传图片 / 文档，或点击左侧的最近识别记录，单词会显示在这里。
                </span>
                <span className="ocr-empty-desc-short">
                  上传图片/文档，或点开上方最近识别记录，单词会显示在这里。
                </span>
              </p>
              {!isRecognizing && (
                <div className="empty-tips">
                  <span>自动去重</span>
                  <span>智能释义</span>
                  <span>勾选入库</span>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="ocr-select-bar">
                <label className="check-line">
                  <input
                    type="checkbox"
                    checked={allSelectableSelected}
                    disabled={selectableWords.length === 0}
                    onChange={(event) => toggleSelectAll(event.target.checked)}
                  />
                  <span>全选</span>
                </label>
                <span className="muted-text">
                  已选 <strong>{selectedWords.size}</strong> / {selectableWords.length} 个
                </span>
              </div>

              <div className="ocr-results scroll-y">
                {results.map((item, index) => {
                  const isExisting = existingWords.has(item.word);
                  const isSelected = selectedWords.has(item.word);
                  return (
                    <label
                      key={`${item.word}-${index}`}
                      className={`result-item${isSelected || isExisting ? " selected" : ""}`}
                    >
                      <input
                        type="checkbox"
                        className="result-check"
                        checked={isExisting || isSelected}
                        disabled={isExisting || isAdding}
                        onChange={(event) => toggleSelectWord(item.word, event.target.checked)}
                        aria-label={`选择 ${item.word}`}
                      />
                      <div className="result-main">
                        <div className="result-word">{item.word}</div>
                        <div className="result-phonetic">{item.phonetic || "—"}</div>
                        <div className="result-meaning">{item.translation || "暂无释义"}</div>
                      </div>
                      <button
                        type="button"
                        className={`result-add${isExisting ? " added" : ""}`}
                        disabled={isExisting || isAdding}
                        title={isExisting ? "已在生词本" : "加入生词本"}
                        onClick={(event) => {
                          event.preventDefault();
                          void addItems([item]);
                        }}
                      >
                        {isExisting ? (
                          <Check className="icon" strokeWidth={2} />
                        ) : (
                          <Plus className="icon" strokeWidth={2} />
                        )}
                      </button>
                    </label>
                  );
                })}
              </div>

              <div className="ocr-foot">
                <div className="ocr-foot-meta">
                  <span className="truncate" title={sourceName}>
                    {sourceName || "识别结果"}
                  </span>
                  <span>
                    已收录 {existingCount} / {results.length}
                  </span>
                </div>
                <div className="ocr-foot-actions">
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={isAdding || selectedWords.size === 0}
                    onClick={handleAddSelected}
                  >
                    {isAdding ? (
                      <Loader2 className="icon animate-spin" strokeWidth={1.8} />
                    ) : (
                      <Check className="icon" strokeWidth={1.8} />
                    )}
                    加入选中（{selectedWords.size}）
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={isAdding || selectableWords.length === 0}
                    onClick={handleAddAll}
                  >
                    <Plus className="icon" strokeWidth={1.8} />
                    全部加入
                  </button>
                </div>
              </div>
            </>
          )}
        </aside>
      </div>

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="导出单词表格"
        description={
          <>将导出当前识别结果中的 {results.length} 个单词，包含单词、音标与中译。</>
        }
        busy={exporting}
        onConfirm={() => void handleExport()}
      />
    </section>
  );
};

export default WordOcrPage;
