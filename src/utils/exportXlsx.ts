import * as XLSX from "xlsx-js-style";
import type { WordInfo } from "@/services/wordInfoService";
import type { RecognitionWordItem } from "@/types/recognition";
import type {
  ActivityResponse,
  QuizHistoryDetail,
  StatsResponse,
  WordbookItem,
} from "@/types/study";
import { saveWorkbook } from "@/utils/saveFile";

export async function exportWordInfoToXlsx(words: WordInfo[]): Promise<void> {
  if (words.length === 0) return;

  const header = ["单词", "音标", "中译"];
  
  const data = words.map((item) => [
    item.word || "",
    item.phonetic || "",
    item.translation || "",
  ]);

  const worksheet = XLSX.utils.aoa_to_sheet([header, ...data]);

  const headerCellStyle = {
    font: {
      name: "SimSun",
      sz: 20,
      bold: true,
    },
    alignment: {
      horizontal: "center",
      vertical: "center",
    },
    fill: {
      fgColor: { rgb: "E0E0E0" },
    },
    border: {
      top: { style: "thin" },
      bottom: { style: "thin" },
      left: { style: "thin" },
      right: { style: "thin" },
    },
  };

  const dataCellStyle = {
    font: {
      name: "Times New Roman",
      sz: 20,
    },
    alignment: {
      horizontal: "center",
      vertical: "center",
      wrapText: true,
    },
    border: {
      top: { style: "thin" },
      bottom: { style: "thin" },
      left: { style: "thin" },
      right: { style: "thin" },
    },
  };

  const chineseCellStyle = {
    font: {
      name: "SimSun",
      sz: 20,
    },
    alignment: {
      horizontal: "center",
      vertical: "center",
      wrapText: true,
    },
    border: {
      top: { style: "thin" },
      bottom: { style: "thin" },
      left: { style: "thin" },
      right: { style: "thin" },
    },
  };

  const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1:C1");
  
  for (let row = range.s.r; row <= range.e.r; row++) {
    for (let col = range.s.c; col <= range.e.c; col++) {
      const cellAddress = XLSX.utils.encode_cell({ r: row, c: col });
      const cellValue = worksheet[cellAddress]?.v || "";
      
      if (row === 0) {
        worksheet[cellAddress].s = headerCellStyle;
      } else {
        if (col === 1) {
          // \u97f3\u6807\u5217\u56fa\u5b9a Times New Roman\uff0c\u4e0d\u53c2\u4e0e\u4e2d\u6587\u5224\u65ad
          worksheet[cellAddress].s = dataCellStyle;
        } else if (col === 2 && /[\u4e00-\u9fa5]/.test(cellValue.toString())) {
          worksheet[cellAddress].s = chineseCellStyle;
        } else {
          worksheet[cellAddress].s = dataCellStyle;
        }
      }
    }
  }

  // 字号 20 的单元格按字号比例放大列宽，保证内容完整显示
  const columnWidths = autoColumnWidths(header, data, 20);
  worksheet["!cols"] = columnWidths.map((wch) => ({ wch }));

  const rowHeights: number[] = [];
  for (let row = range.s.r; row <= range.e.r; row++) {
    let maxHeight = 30;
    for (let col = range.s.c; col <= range.e.c; col++) {
      const cellAddress = XLSX.utils.encode_cell({ r: row, c: col });
      const cellValue = worksheet[cellAddress]?.v || "";
      const cellWidth = columnWidths[col] || 10;
      const lines = Math.ceil((calculateWidth(cellValue) * (20 / 11)) / cellWidth);
      const height = lines * 28 + 4;
      if (height > maxHeight) {
        maxHeight = height;
      }
    }
    rowHeights.push(maxHeight);
  }
  worksheet["!rows"] = rowHeights.map((h) => ({ hpx: h }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "单词识别结果");

  await saveWorkbook(workbook, `单词识别结果_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/** 导出完整生词本（含复习进度） */
export async function exportWordbookToXlsx(items: WordbookItem[]): Promise<void> {
  if (items.length === 0) return;

  const header = ["单词", "音标", "中译", "学习状态", "复习次数", "答对", "答错"];
  const data = items.map((item) => [
    item.word || "",
    item.phonetic || "",
    item.translation || "",
    item.status === "mastered" ? "已掌握" : "学习中",
    String(item.review_count ?? 0),
    String(item.correct_count ?? 0),
    String(item.wrong_count ?? 0),
  ]);

  const worksheet = XLSX.utils.aoa_to_sheet([header, ...data]);
  const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1:G1");

  const border = {
    top: { style: "thin" },
    bottom: { style: "thin" },
    left: { style: "thin" },
    right: { style: "thin" },
  } as const;

  for (let row = range.s.r; row <= range.e.r; row++) {
    for (let col = range.s.c; col <= range.e.c; col++) {
      const address = XLSX.utils.encode_cell({ r: row, c: col });
      const cell = worksheet[address];
      if (!cell) continue;
      if (row === 0) {
        cell.s = {
          font: { name: "SimSun", sz: 14, bold: true },
          alignment: { horizontal: "center", vertical: "center" },
          fill: { fgColor: { rgb: "E0E0E0" } },
          border,
        };
      } else {
        // 音标列（col 1）显式使用 Times New Roman
        const isPhonetic = col === 1;
        const isChinese = !isPhonetic && (col === 0 || col === 2);
        cell.s = {
          font: { name: isChinese ? "SimSun" : "Times New Roman", sz: 14 },
          alignment: { horizontal: "center", vertical: "center", wrapText: true },
          border,
        };
      }
    }
  }

  const widths = autoColumnWidths(header, data, 14);
  worksheet["!cols"] = widths.map((wch) => ({ wch }));
  const rows: number[] = [];
  for (let row = range.s.r; row <= range.e.r; row++) {
    let maxHeight = 24;
    for (let col = range.s.c; col <= range.e.c; col++) {
      const address = XLSX.utils.encode_cell({ r: row, c: col });
      const value = worksheet[address]?.v ?? "";
      const lines = Math.ceil((calculateWidth(value) * (14 / 11)) / (widths[col] || 10));
      maxHeight = Math.max(maxHeight, lines * 20 + 4);
    }
    rows.push(maxHeight);
  }
  worksheet["!rows"] = rows.map((h) => ({ hpx: h }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "我的生词本");
  await saveWorkbook(workbook, `生词本_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/** 导出识别历史中的单词明细（单词 + 音标 + 中译） */
export async function exportRecognitionToXlsx(items: RecognitionWordItem[]): Promise<void> {
  if (items.length === 0) return;

  const header = ["单词", "音标", "中译"];
  const data = items.map((item) => [
    item.word || "",
    item.phonetic || "",
    item.translation || "",
  ]);

  const worksheet = XLSX.utils.aoa_to_sheet([header, ...data]);
  const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1:C1");

  const border = {
    top: { style: "thin" },
    bottom: { style: "thin" },
    left: { style: "thin" },
    right: { style: "thin" },
  } as const;

  for (let row = range.s.r; row <= range.e.r; row++) {
    for (let col = range.s.c; col <= range.e.c; col++) {
      const address = XLSX.utils.encode_cell({ r: row, c: col });
      const cell = worksheet[address];
      if (!cell) continue;
      if (row === 0) {
        cell.s = {
          font: { name: "SimSun", sz: 14, bold: true },
          alignment: { horizontal: "center", vertical: "center" },
          fill: { fgColor: { rgb: "E0E0E0" } },
          border,
        };
      } else {
        // 单词、音标用 Times New Roman；中译用宋体
        cell.s = {
          font: { name: col === 0 || col === 1 ? "Times New Roman" : "SimSun", sz: 14 },
          alignment: { horizontal: "center", vertical: "center", wrapText: true },
          border,
        };
      }
    }
  }

  const widths = autoColumnWidths(header, data, 14);
  worksheet["!cols"] = widths.map((wch) => ({ wch }));
  const heights: number[] = [];
  for (let row = range.s.r; row <= range.e.r; row++) {
    let maxHeight = 24;
    for (let col = range.s.c; col <= range.e.c; col++) {
      const address = XLSX.utils.encode_cell({ r: row, c: col });
      const value = worksheet[address]?.v ?? "";
      const lines = Math.ceil((calculateWidth(value) * (14 / 11)) / (widths[col] || 10));
      maxHeight = Math.max(maxHeight, lines * 20 + 4);
    }
    heights.push(maxHeight);
  }
  worksheet["!rows"] = heights.map((h) => ({ hpx: h }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "识别单词");
  await saveWorkbook(workbook, `识别单词_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/** 导出选中的测验历史：每条记录展开为逐题作答明细 */
export async function exportQuizHistoryToXlsx(records: QuizHistoryDetail[]): Promise<void> {
  if (records.length === 0) return;

  const typeLabels: Record<string, string> = {
    en2zh: "英译中",
    zh2en: "中译英",
    spelling: "拼写",
  };
  const header = [
    "测验时间",
    "测验题型",
    "题号",
    "单词",
    "音标",
    "中译",
    "题目类型",
    "你的答案",
    "正确答案",
    "结果",
  ];
  const data: (string | number)[][] = [];
  for (const record of records) {
    record.items.forEach((item, index) => {
      data.push([
        record.createdAt || "",
        record.mode === "spelling" ? "挖空题" : "选择题",
        index + 1,
        item.word || "",
        item.phonetic || "",
        item.translation || "",
        typeLabels[item.type] ?? item.type,
        item.userAnswer || "未作答",
        item.answer || "",
        item.correct ? "正确" : "错误",
      ]);
    });
  }
  if (data.length === 0) return;

  const worksheet = XLSX.utils.aoa_to_sheet([header, ...data]);
  const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1:J1");

  const border = {
    top: { style: "thin" },
    bottom: { style: "thin" },
    left: { style: "thin" },
    right: { style: "thin" },
  } as const;
  // 单词、音标、正确答案使用 Times New Roman，其余中文列用宋体
  const latinCols = [3, 4, 8];

  for (let row = range.s.r; row <= range.e.r; row++) {
    for (let col = range.s.c; col <= range.e.c; col++) {
      const address = XLSX.utils.encode_cell({ r: row, c: col });
      const cell = worksheet[address];
      if (!cell) continue;
      if (row === 0) {
        cell.s = {
          font: { name: "SimSun", sz: 14, bold: true },
          alignment: { horizontal: "center", vertical: "center" },
          fill: { fgColor: { rgb: "E0E0E0" } },
          border,
        };
      } else {
        cell.s = {
          font: { name: latinCols.includes(col) ? "Times New Roman" : "SimSun", sz: 14 },
          alignment: { horizontal: "center", vertical: "center", wrapText: true },
          border,
        };
      }
    }
  }

  const widths = autoColumnWidths(header, data, 14);
  worksheet["!cols"] = widths.map((wch) => ({ wch }));
  const heights: number[] = [];
  for (let row = range.s.r; row <= range.e.r; row++) {
    let maxHeight = 24;
    for (let col = range.s.c; col <= range.e.c; col++) {
      const address = XLSX.utils.encode_cell({ r: row, c: col });
      const value = worksheet[address]?.v ?? "";
      const lines = Math.ceil((calculateWidth(value) * (14 / 11)) / (widths[col] || 10));
      maxHeight = Math.max(maxHeight, lines * 20 + 4);
    }
    heights.push(maxHeight);
  }
  worksheet["!rows"] = heights.map((h) => ({ hpx: h }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "测验历史");
  await saveWorkbook(workbook, `测验历史_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/** 把单词挖空：保留每个字母序列的首字母，其余替换为下划线 */
export function maskWord(word: string): string {
  return String(word || "").replace(/[A-Za-z]+/g, (part) => {
    if (part.length <= 1) return part;
    return part[0] + "_".repeat(part.length - 1);
  });
}

/** 导出挖空练习：一个 sheet 给学生练习，一个 sheet 放答案 */
export async function exportClozeToXlsx(items: WordbookItem[]): Promise<void> {
  if (items.length === 0) return;

  const border = {
    top: { style: "thin" },
    bottom: { style: "thin" },
    left: { style: "thin" },
    right: { style: "thin" },
  } as const;

  const buildSheet = (
    header: string[],
    data: (string | number)[][],
    chineseCols: number[]
  ) => {
    const worksheet = XLSX.utils.aoa_to_sheet([header, ...data]);
    const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1");
    const lastCol = header.length - 1;

    for (let row = range.s.r; row <= range.e.r; row++) {
      for (let col = 0; col <= lastCol; col++) {
        const address = XLSX.utils.encode_cell({ r: row, c: col });
        const cell = worksheet[address];
        if (!cell) continue;
        if (row === 0) {
          cell.s = {
            font: { name: "SimSun", sz: 14, bold: true },
            alignment: { horizontal: "center", vertical: "center" },
            fill: { fgColor: { rgb: "E0E0E0" } },
            border,
          };
        } else {
          cell.s = {
            font: {
              name: chineseCols.includes(col) ? "SimSun" : "Times New Roman",
              sz: 14,
            },
            alignment: { horizontal: "center", vertical: "center", wrapText: true },
            border,
          };
        }
      }
    }

    const widths = autoColumnWidths(header, data, 14);
    worksheet["!cols"] = widths.map((wch) => ({ wch }));
    const heights: number[] = [];
    for (let row = range.s.r; row <= range.e.r; row++) {
      let maxHeight = 24;
      for (let col = 0; col <= lastCol; col++) {
        const address = XLSX.utils.encode_cell({ r: row, c: col });
        const value = worksheet[address]?.v ?? "";
        const lines = Math.ceil((calculateWidth(value) * (14 / 11)) / (widths[col] || 10));
        maxHeight = Math.max(maxHeight, lines * 20 + 4);
      }
      heights.push(maxHeight);
    }
    worksheet["!rows"] = heights.map((h) => ({ hpx: h }));
    return worksheet;
  };

  const practiceHeader = ["序号", "音标", "中译", "挖空单词"];
  const practiceData = items.map((item, index) => [
    index + 1,
    item.phonetic || "",
    item.translation || "",
    maskWord(item.word),
  ]);

  const answerHeader = ["序号", "单词", "音标", "中译"];
  const answerData = items.map((item, index) => [
    index + 1,
    item.word || "",
    item.phonetic || "",
    item.translation || "",
  ]);

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    buildSheet(practiceHeader, practiceData, [2]),
    "挖空练习"
  );
  XLSX.utils.book_append_sheet(
    workbook,
    buildSheet(answerHeader, answerData, [3]),
    "答案"
  );
  await saveWorkbook(workbook, `挖空练习_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/** 导出学习统计报告：概览、每日学习、易错词、最近活动 */
export async function exportStatsReportToXlsx(
  stats: StatsResponse,
  activity: ActivityResponse,
  dailyGoal: number
): Promise<void> {
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const summaryRows: (string | number)[][] = [
    ["总词汇量", stats.wordbookTotal],
    ["已掌握", stats.masteredCount],
    ["学习中", stats.learningCount],
    ["待复习", stats.dueCount],
    ["掌握率", percent(stats.masteryRate)],
    ["今日学习", stats.todayStudied],
    ["今日目标", dailyGoal],
    ["今日新收录", stats.todayAdded],
    ["累计收录", stats.totalAdded],
    ["累计练习", stats.practiceTotal],
    ["答题正确率", percent(stats.accuracy)],
    ["当前连续学习（天）", stats.streakDays],
    ["近两年最佳连续（天）", activity.longestStreak],
    ["统计范围开始", activity.days[0]?.date ?? ""],
    ["统计范围结束", activity.days[activity.days.length - 1]?.date ?? ""],
  ];
  const dailyRows = activity.days.map((day) => [day.date, day.count, day.added ?? 0]);
  const wrongRows = stats.topWrongWords.map((item) => [
    item.word,
    item.phonetic,
    item.translation,
    item.wrong_count,
  ]);
  const recentRows = stats.recentRecords.map((record) => [
    record.word,
    record.action,
    record.quality ?? "",
    record.created_at,
  ]);

  const border = {
    top: { style: "thin" },
    bottom: { style: "thin" },
    left: { style: "thin" },
    right: { style: "thin" },
  } as const;

  const buildSheet = (
    header: string[],
    data: (string | number)[][],
    chineseCols: number[]
  ) => {
    const worksheet = XLSX.utils.aoa_to_sheet([header, ...data]);
    const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1");
    for (let row = range.s.r; row <= range.e.r; row++) {
      for (let col = range.s.c; col <= range.e.c; col++) {
        const address = XLSX.utils.encode_cell({ r: row, c: col });
        const cell = worksheet[address];
        if (!cell) continue;
        if (row === 0) {
          cell.s = {
            font: { name: "SimSun", sz: 14, bold: true },
            alignment: { horizontal: "center", vertical: "center" },
            fill: { fgColor: { rgb: "E0E0E0" } },
            border,
          };
        } else {
          cell.s = {
            font: {
              name: chineseCols.includes(col) ? "SimSun" : "Times New Roman",
              sz: 14,
            },
            alignment: { horizontal: "center", vertical: "center", wrapText: true },
            border,
          };
        }
      }
    }
    const widths = autoColumnWidths(header, data, 14);
    worksheet["!cols"] = widths.map((wch) => ({ wch }));
    const heights: number[] = [];
    for (let row = range.s.r; row <= range.e.r; row++) {
      let maxHeight = 24;
      for (let col = range.s.c; col <= range.e.c; col++) {
        const address = XLSX.utils.encode_cell({ r: row, c: col });
        const value = worksheet[address]?.v ?? "";
        const lines = Math.ceil((calculateWidth(value) * (14 / 11)) / (widths[col] || 10));
        maxHeight = Math.max(maxHeight, lines * 20 + 4);
      }
      heights.push(maxHeight);
    }
    worksheet["!rows"] = heights.map((h) => ({ hpx: h }));
    return worksheet;
  };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    buildSheet(["指标", "数值"], summaryRows, [0, 1]),
    "学习概览"
  );
  XLSX.utils.book_append_sheet(
    workbook,
    buildSheet(["日期", "复习/测验单词数", "新增收录数"], dailyRows, []),
    "每日学习"
  );
  XLSX.utils.book_append_sheet(
    workbook,
    buildSheet(["单词", "音标", "中译", "错误次数"], wrongRows, [2]),
    "易错词"
  );
  XLSX.utils.book_append_sheet(
    workbook,
    buildSheet(["单词", "动作", "评分", "时间"], recentRows, []),
    "最近活动"
  );

  await saveWorkbook(workbook, `学习报告_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/** 估算文本显示宽度：中文字符按 2 列计算，其余按 1 列 */
function displayWidth(value: string | number): number {
  const str = String(value);
  let width = 0;
  for (let i = 0; i < str.length; i++) {
    const charCode = str.charCodeAt(i);
    if (charCode >= 0x4e00 && charCode <= 0x9fa5) {
      width += 2;
    } else {
      width += 1;
    }
  }
  return width;
}

/**
 * 自动列宽：按表头与内容的显示宽度取每列最大值，字号大于 11 时按比例放大，
 * 留 2 列内边距，并限制在 [10, 60] 之间，避免空列过窄、超长内容列过宽。
 */
function autoColumnWidths(
  header: string[],
  data: (string | number)[][],
  fontSize = 11
): number[] {
  const fontScale = fontSize / 11;
  return header.map((title, col) => {
    let maxWidth = displayWidth(title);
    for (const row of data) {
      maxWidth = Math.max(maxWidth, displayWidth(row[col] ?? ""));
    }
    return Math.min(Math.max(Math.round(maxWidth * fontScale) + 2, 10), 60);
  });
}

function calculateWidth(value: string | number): number {
  return displayWidth(value);
}