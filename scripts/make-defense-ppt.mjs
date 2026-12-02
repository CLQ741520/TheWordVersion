// 生成 AsyWL（忆廿）中期答辩 PPT
// 用法：node scripts/make-defense-ppt.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pptxgen from 'pptxgenjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'docs', 'ppt-assets');
const OUT = path.join(ROOT, 'docs', 'AsyWL-中期答辩-2026-11-19.pptx');

const FONT = '微软雅黑';
const GREEN = '059669';
const GREEN_DARK = '064E3B';
const GREEN_LIGHT = 'ECFDF5';
const GREEN_MID = 'A7F3D0';
const INK = '0F172A';
const BODY = '334155';
const MUTED = '64748B';
const LINE = 'E2E8F0';
const SOFT = 'F8FAFC';
const AMBER = 'B45309';
const RED = 'B91C1C';

const pptx = new pptxgen();
// LAYOUT_16x9 在 pptxgenjs 4 里是 10×5.625 in，LAYOUT_WIDE 才是 13.333×7.5 in
pptx.layout = 'LAYOUT_WIDE';
pptx.author = '卢盛兴';
pptx.company = 'AsyWL';
pptx.subject = '实习中期答辩';
pptx.title = 'AsyWL · 忆廿 中期答辩';

const rect = pptx.ShapeType.rect;
const roundRect = pptx.ShapeType.roundRect;

function fillBackground(slide, color) {
  slide.addShape(rect, { x: 0, y: 0, w: 13.333, h: 7.5, fill: { color }, line: { width: 0 } });
}

function addHeader(slide, title, subtitle) {
  slide.addText(title, {
    x: 0.6, y: 0.4, w: 12.1, h: 0.62,
    fontFace: FONT, fontSize: 26, bold: true, color: INK,
  });
  slide.addShape(rect, { x: 0.6, y: 1.06, w: 0.92, h: 0.055, fill: { color: GREEN }, line: { width: 0 } });
  if (subtitle) {
    slide.addText(subtitle, {
      x: 0.6, y: 1.14, w: 12.1, h: 0.36,
      fontFace: FONT, fontSize: 12.5, color: MUTED,
    });
  }
}

function addPageNumber(slide, number) {
  slide.addText(String(number), {
    x: 12.4, y: 7.02, w: 0.55, h: 0.3,
    fontFace: FONT, fontSize: 10, color: '94A3B8', align: 'right',
  });
  slide.addText('AsyWL · 忆廿', {
    x: 0.6, y: 7.02, w: 3, h: 0.3,
    fontFace: FONT, fontSize: 9, color: '94A3B8',
  });
}

function addBullets(slide, items, options = {}) {
  slide.addText(items.map((item) => `•  ${item}`).join('\n'), {
    x: 0.6, y: 1.62, w: 4.55, h: 5.2,
    fontFace: FONT, fontSize: 15, color: BODY,
    lineSpacing: 33, valign: 'top',
    ...options,
  });
}

function addShot(slide, fileName, { x, y, w, caption }) {
  const file = path.join(ASSETS, fileName);
  if (!fs.existsSync(file)) {
    console.warn('缺少截图:', fileName);
    return;
  }
  const h = w / 1.6;
  slide.addShape(rect, {
    x: x - 0.025, y: y - 0.025, w: w + 0.05, h: h + 0.05,
    fill: { color: 'FFFFFF' },
    line: { color: 'CBD5E1', width: 1 },
    shadow: { type: 'outer', color: '94A3B8', blur: 6, offset: 2, angle: 90, opacity: 0.35 },
  });
  slide.addImage({ path: file, x, y, w, h });
  if (caption) {
    slide.addText(caption, {
      x, y: y + h + 0.07, w, h: 0.3,
      fontFace: FONT, fontSize: 10, color: MUTED, align: 'center',
    });
  }
}

function addCard(slide, { x, y, w, h, title, lines, fill = SOFT, titleColor = GREEN }) {
  slide.addShape(roundRect, {
    x, y, w, h, rectRadius: 0.08,
    fill: { color: fill },
    line: { color: LINE, width: 1 },
  });
  slide.addText(title, {
    x: x + 0.28, y: y + 0.2, w: w - 0.56, h: 0.38,
    fontFace: FONT, fontSize: 15.5, bold: true, color: titleColor,
  });
  slide.addText(lines.map((line) => `•  ${line}`).join('\n'), {
    x: x + 0.28, y: y + 0.66, w: w - 0.5, h: h - 0.8,
    fontFace: FONT, fontSize: 12, color: BODY, lineSpacing: 24, valign: 'top',
  });
}

// ── 1. 封面 ──
{
  const slide = pptx.addSlide();
  fillBackground(slide, GREEN_DARK);
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 8.9, y: -1.35, w: 6.1, h: 6.1,
    fill: { color: GREEN, transparency: 72 }, line: { width: 0 },
  });
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 10.6, y: 4.9, w: 3.6, h: 3.6,
    fill: { color: GREEN_MID, transparency: 85 }, line: { width: 0 },
  });
  // 仓库里的 AsyWL图标.png / build/icon.png 实为人物照片，不适合放进答辩 PPT，用文字徽标代替
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 9.75, y: 1.55, w: 2.45, h: 2.45,
    fill: { color: GREEN, transparency: 100 },
    line: { color: '6EE7B7', width: 1.5 },
  });
  slide.addText('忆廿', {
    x: 9.75, y: 2.28, w: 2.45, h: 0.9,
    fontFace: FONT, fontSize: 34, bold: true, color: 'D1FAE5', align: 'center',
  });
  slide.addText('AsyWL · 忆廿', {
    x: 0.9, y: 1.95, w: 8.2, h: 0.95,
    fontFace: FONT, fontSize: 48, bold: true, color: 'FFFFFF',
  });
  slide.addText('从图片到记忆的单词学习工具', {
    x: 0.92, y: 2.95, w: 8.0, h: 0.5,
    fontFace: FONT, fontSize: 19, color: 'D1FAE5',
  });
  slide.addShape(rect, { x: 0.95, y: 3.62, w: 1.15, h: 0.06, fill: { color: 'F59E0B' }, line: { width: 0 } });
  slide.addText('实习中期答辩', {
    x: 0.92, y: 4.55, w: 6, h: 0.4,
    fontFace: FONT, fontSize: 15, color: '99F6E4',
  });
  slide.addText('卢盛兴   ·   2026-11-19', {
    x: 0.92, y: 5.0, w: 6, h: 0.4,
    fontFace: FONT, fontSize: 14, color: 'A7F3D0',
  });
  slide.addNotes('各位老师好，我是卢盛兴。今天汇报的是我在实习期间参与开发的单词学习应用 AsyWL，中文名忆廿。这次汇报分为应用简介、功能展示、关键实现、后期改进和结语五个部分。');
}

// ── 2. 目录 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '汇报目录', 'CONTENTS');
  const items = [
    ['01', '应用简介', '为什么做、为谁做、解决什么问题'],
    ['02', '主要功能展示', '六个页面与 Windows 桌面版截图'],
    ['03', '关键实现', '识别清洗、音标中译、复习调度'],
    ['04', '后期改进方案', 'v1.1 与 v2.0 规划、当前不足'],
    ['05', '结语', '收获与下一步'],
  ];
  items.forEach(([index, title, desc], i) => {
    const y = 1.7 + i * 1.02;
    slide.addText(index, {
      x: 0.75, y, w: 0.9, h: 0.6,
      fontFace: FONT, fontSize: 26, bold: true, color: GREEN,
    });
    slide.addText(title, {
      x: 1.75, y: y - 0.02, w: 3.6, h: 0.45,
      fontFace: FONT, fontSize: 19, bold: true, color: INK,
    });
    slide.addText(desc, {
      x: 5.4, y: y + 0.02, w: 7.0, h: 0.4,
      fontFace: FONT, fontSize: 13.5, color: MUTED,
    });
    if (i < items.length - 1) {
      slide.addShape(rect, { x: 1.75, y: y + 0.62, w: 11.0, h: 0.008, fill: { color: LINE }, line: { color: LINE, width: 0 } });
    }
  });
  addPageNumber(slide, 2);
  slide.addNotes('汇报分五部分：先介绍应用定位和闭环，再用 Windows 桌面版截图展示六个主要功能，然后讲识别、音标中译和复习调度的实现，最后是改进计划和结语。');
}

// ── 3. 应用简介：为什么做 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '为什么做这款应用', '把分散的生词，变成可以复习的资产');
  addBullets(slide, [
    '生词散落在课本、试卷和阅读材料里，抄写整理费时',
    '逐词查音标、查释义，反复打断学习节奏',
    '背了忘、忘了背，缺少执行得下去的复习计划',
    '学习进度看不见，很难长期坚持',
  ], { y: 1.75, fontSize: 16.5, lineSpacing: 42, w: 7.2 });

  slide.addShape(roundRect, {
    x: 8.35, y: 1.62, w: 4.3, h: 3.2, rectRadius: 0.1,
    fill: { color: GREEN_LIGHT }, line: { color: GREEN_MID, width: 1 },
  });
  slide.addText('目标用户', {
    x: 8.65, y: 1.88, w: 3.7, h: 0.4,
    fontFace: FONT, fontSize: 16, bold: true, color: GREEN_DARK,
  });
  slide.addText(['中学生：课本与试卷词汇', '大学生：四六级、考研阅读', '自学者：日常阅读积累'].map((t) => `•  ${t}`).join('\n'), {
    x: 8.65, y: 2.42, w: 3.7, h: 2.3,
    fontFace: FONT, fontSize: 13, color: BODY, lineSpacing: 30, valign: 'top',
  });
  slide.addText('无需注册 · 数据保存在本机', {
    x: 8.65, y: 4.25, w: 3.7, h: 0.4,
    fontFace: FONT, fontSize: 12, color: GREEN, italics: true,
  });
  slide.addText('一句话：上传一张单词表，剩下的识别、查词、复习计划交给应用。', {
    x: 0.6, y: 5.75, w: 12.1, h: 0.55,
    fontFace: FONT, fontSize: 15.5, bold: true, color: INK,
    fill: { color: 'FFFBEB' }, line: { color: 'FDE68A', width: 1 },
    margin: 10,
  });
  addPageNumber(slide, 3);
  slide.addNotes('做这个应用的起点是自己背单词时的几个麻烦：生词分散、查词打断节奏、复习没有计划、进度看不见。AsyWL 的目标用户是中学生、大学生和自学者，免注册，数据保存在本机。');
}

// ── 4. 应用简介：学习闭环 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '一个完整的学习闭环', '识别 → 收录 → 复习 → 测验 → 统计 → 错词回流');
  const blocks = [
    { x: 0.7, y: 1.6, no: '①', name: '单词识别', desc: '图片 / 文档批量提词' },
    { x: 4.75, y: 1.6, no: '②', name: '识别历史', desc: '可回溯、可补收录' },
    { x: 8.8, y: 1.6, no: '③', name: '生词本', desc: '管理、编辑、导出' },
    { x: 8.8, y: 3.62, no: '④', name: '复习', desc: '三档自评 + SM-2' },
    { x: 4.75, y: 3.62, no: '⑤', name: '测验', desc: '选择 / 拼写，错题回流' },
    { x: 0.7, y: 3.62, no: '⑥', name: '学习统计', desc: '热力图、目标、错词' },
  ];
  for (const b of blocks) {
    slide.addShape(roundRect, {
      x: b.x, y: b.y, w: 3.35, h: 1.3, rectRadius: 0.1,
      fill: { color: GREEN_LIGHT }, line: { color: GREEN_MID, width: 1 },
    });
    slide.addText(b.no, {
      x: b.x + 0.2, y: b.y + 0.16, w: 0.6, h: 0.4,
      fontFace: FONT, fontSize: 18, bold: true, color: GREEN,
    });
    slide.addText(b.name, {
      x: b.x + 0.78, y: b.y + 0.14, w: 2.4, h: 0.4,
      fontFace: FONT, fontSize: 16, bold: true, color: INK,
    });
    slide.addText(b.desc, {
      x: b.x + 0.78, y: b.y + 0.58, w: 2.4, h: 0.45,
      fontFace: FONT, fontSize: 10.5, color: MUTED,
    });
  }
  const arrow = (x, y, w, h, type) => slide.addShape(type, {
    x, y, w, h, fill: { color: '34D399' }, line: { width: 0 },
  });
  arrow(4.15, 2.12, 0.5, 0.24, pptx.ShapeType.rightArrow);
  arrow(8.2, 2.12, 0.5, 0.24, pptx.ShapeType.rightArrow);
  arrow(10.35, 3.02, 0.24, 0.5, pptx.ShapeType.downArrow);
  arrow(8.2, 4.14, 0.5, 0.24, pptx.ShapeType.leftArrow);
  arrow(4.15, 4.14, 0.5, 0.24, pptx.ShapeType.leftArrow);
  slide.addText('测验答错的词自动进入错词队列，统计页可一键发起专项复习', {
    x: 0.7, y: 5.28, w: 11.9, h: 0.4,
    fontFace: FONT, fontSize: 12.5, color: MUTED, align: 'center',
  });
  slide.addText('识别到的单词不再是「一次性结果」，而是进入生词本、复习队列和学习记录的数据资产。', {
    x: 0.7, y: 5.88, w: 11.9, h: 0.55,
    fontFace: FONT, fontSize: 15, bold: true, color: GREEN_DARK, align: 'center',
  });
  addPageNumber(slide, 4);
  slide.addNotes('六个页面不是并列的功能，而是一条闭环：识别出的词进入生词本，复习和测验产生学习记录，统计把记录变成热力图、目标完成度和错词榜，错词又能回到复习。');
}

// ── 5. 技术栈 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '技术栈与开发工具', '同一个 React 前端，同一套业务 API');
  addCard(slide, {
    x: 0.6, y: 1.6, w: 5.95, h: 2.05, title: '前端',
    lines: ['React 18 + TypeScript', 'Vite 构建', 'Tailwind CSS + shadcn/ui 组件'],
  });
  addCard(slide, {
    x: 6.78, y: 1.6, w: 5.95, h: 2.05, title: '后端',
    lines: ['Express + sql.js（SQLite，整库落盘）', 'tsx 直接运行 TypeScript', '19 个 REST 业务接口'],
  });
  addCard(slide, {
    x: 0.6, y: 3.92, w: 5.95, h: 2.05, title: '桌面与移动',
    lines: ['Electron + electron-builder（Windows / macOS）', 'Capacitor 8 打包 Android', '桌面端内置服务，可离线使用'],
  });
  addCard(slide, {
    x: 6.78, y: 3.92, w: 5.95, h: 2.05, title: '外部能力',
    lines: ['百度 OCR（中英混合识别）', '百度翻译 + 有道兜底', '有道 / 剑桥 / FreeDict 多源音标'],
  });
  slide.addText('开发工具：VS Code · Git · SQLite · Android SDK · Windows 打包链', {
    x: 0.6, y: 6.1, w: 12.1, h: 0.4,
    fontFace: FONT, fontSize: 13, color: MUTED, align: 'center',
  });
  addPageNumber(slide, 5);
  slide.addNotes('前端 React 18 加 TypeScript，Vite 构建；后端 Express 加 sql.js，数据库是单文件 SQLite；桌面用 Electron 封装，Android 用 Capacitor 复用同一套前端。外部能力包括百度 OCR、百度翻译和多源词典。');
}

// ── 6. 系统架构 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '一套代码，三种运行形态', '同一个前端与 API，按场景选择部署方式');
  const cards = [
    {
      x: 0.6, title: 'Windows / macOS 桌面版',
      lines: ['Electron 启动内置 Express', '127.0.0.1 随机端口 + 单实例锁', '数据存本机 SQLite，离线可用'],
    },
    {
      x: 4.72, title: 'Web 版',
      lines: ['Express 部署在服务器', '浏览器直接访问', '服务器上的 SQLite 单文件'],
    },
    {
      x: 8.84, title: 'Android',
      lines: ['Capacitor 打包同一前端', '通过 API 访问已部署服务', '导出走系统分享面板'],
    },
  ];
  cards.forEach((c) => {
    slide.addShape(roundRect, {
      x: c.x, y: 1.68, w: 3.9, h: 3.3, rectRadius: 0.1,
      fill: { color: 'FFFFFF' }, line: { color: LINE, width: 1 },
    });
    slide.addShape(rect, {
      x: c.x, y: 1.68, w: 3.9, h: 0.12,
      fill: { color: GREEN }, line: { color: GREEN, width: 0 },
    });
    slide.addText(c.title, {
      x: c.x + 0.25, y: 2.05, w: 3.4, h: 0.8,
      fontFace: FONT, fontSize: 14.5, bold: true, color: INK,
    });
    slide.addText(c.lines.map((t) => `•  ${t}`).join('\n'), {
      x: c.x + 0.25, y: 2.9, w: 3.4, h: 1.9,
      fontFace: FONT, fontSize: 11.5, color: BODY, lineSpacing: 30, valign: 'top',
    });
  });
  slide.addShape(roundRect, {
    x: 0.6, y: 5.4, w: 12.14, h: 0.75, rectRadius: 0.08,
    fill: { color: GREEN_LIGHT }, line: { color: GREEN_MID, width: 1 },
  });
  slide.addText('共享：React 页面与组件 · Express 19 个业务 API · 5 张数据表', {
    x: 0.85, y: 5.55, w: 11.6, h: 0.4,
    fontFace: FONT, fontSize: 13.5, color: GREEN_DARK, align: 'center',
  });
  addPageNumber(slide, 6);
  slide.addNotes('桌面版是最完整的形态：Electron 启动内置服务，数据完全在本机；Web 版把同一个 Express 部署到服务器；Android 用 Capacitor 打包前端，通过 API 访问服务端。三者共享同一套页面和接口。');
}

// ── 7. 功能地图 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '六大功能，覆盖完整学习链路', '每个页面都对应一个真实的学习动作');
  const items = [
    ['① 单词识别', '图片 / 文档批量提取\n自动补音标、中译'],
    ['② 识别历史', '回看每次识别，可补收录\n导出单词 + 音标 + 中译'],
    ['③ 生词本', '搜索、筛选、编辑\n导出 Excel 与挖空题'],
    ['④ 复习', '三档自评，按到期日复习\n显示下次间隔天数'],
    ['⑤ 测验', '英译中 / 中译英 / 拼写\n错题回流、专项复习'],
    ['⑥ 统计', '热力图、连续天数、目标\n掌握率、高频错词榜'],
  ];
  items.forEach(([title, desc], i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 0.6 + col * 4.06;
    const y = 1.58 + row * 1.95;
    slide.addShape(roundRect, {
      x, y, w: 3.86, h: 1.72, rectRadius: 0.08,
      fill: { color: SOFT }, line: { color: LINE, width: 1 },
    });
    slide.addText(title, {
      x: x + 0.24, y: y + 0.2, w: 3.4, h: 0.4,
      fontFace: FONT, fontSize: 15, bold: true, color: GREEN,
    });
    slide.addText(desc, {
      x: x + 0.24, y: y + 0.72, w: 3.35, h: 0.8,
      fontFace: FONT, fontSize: 11.5, color: BODY, lineSpacing: 22, valign: 'top',
    });
  });
  slide.addText('5 张数据表   ·   19 个业务 API   ·   后端 1897 行   ·   6 个页面 2786 行', {
    x: 0.6, y: 5.75, w: 12.1, h: 0.45,
    fontFace: FONT, fontSize: 14, bold: true, color: INK, align: 'center',
  });
  slide.addText('统计数据来自当前工作区代码，可在现场复核', {
    x: 0.6, y: 6.22, w: 12.1, h: 0.35,
    fontFace: FONT, fontSize: 10.5, color: MUTED, align: 'center',
  });
  addPageNumber(slide, 7);
  slide.addNotes('这是六个页面的功能地图。下面按顺序展示每个页面的实际截图，全部来自 Windows 桌面版。');
}

// ── 8. 识别 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '功能展示 ① 单词识别', '图片与文档批量识别，自动补齐音标和中译');
  addBullets(slide, [
    '图片走百度 OCR，文档支持 4 种格式',
    '一次上传多个文件，结果汇总成表',
    '过滤虚词、同词去重，生成 2–3 词词组',
    '图片自带的释义优先采用',
    '勾选后一键收录，自动标记状态',
  ], { fontSize: 13, lineSpacing: 34, w: 4.6 });
  addShot(slide, '02-ocr-result.png', {
    x: 5.35, y: 1.5, w: 7.35, caption: 'Windows 桌面版 · 识别结果（单词 / 音标 / 中译 / 生词本状态）',
  });
  addPageNumber(slide, 8);
  slide.addNotes('识别页支持图片和四种文档。图片走百度 OCR，文档在后端提取文本。识别后统一清洗，生成单词、音标、中译表格，并标记哪些已经收录。这里用 10 个词的 TXT 演示，图片 OCR 的流程完全相同。');
}

// ── 9. 识别历史 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '功能展示 ② 识别历史', '每次识别都可回溯，也能变成 Excel 带走');
  addBullets(slide, [
    '按文件名搜索、分页查看记录',
    '详情回看单词，一键补收录',
    '删除记录不影响已收录单词',
    '导出 Excel：单词、音标、中译、来源',
    '本次新增导出能力，口径与页面一致',
  ], { fontSize: 13, lineSpacing: 34, w: 4.6 });
  addShot(slide, '04-history-export.png', {
    x: 5.3, y: 1.5, w: 7.4, caption: 'Windows 桌面版 · 导出识别单词确认框',
  });
  addPageNumber(slide, 9);
  slide.addNotes('识别历史解决的是数据可回溯：识别结果不会因为关掉页面就丢失，可以回看、补收录，也可以导出成 Excel。导出内容是识别到的单词明细，附带音标和中译，不只是记录列表。');
}

// ── 10. 生词本 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '功能展示 ③ 生词本', '单词数据可维护、可迁移');
  addBullets(slide, [
    '按单词或释义搜索，按状态筛选',
    '编辑音标、中译与掌握状态',
    '可手动重置复习进度',
    '批量删除，操作前二次确认',
    '导出 Excel 与挖空题（含答案）',
  ], { fontSize: 13, lineSpacing: 34, w: 4.6 });
  addShot(slide, '05-wordbook.png', {
    x: 5.35, y: 1.5, w: 7.35, caption: 'Windows 桌面版 · 生词本（含复习次数、正确率、下次复习时间）',
  });
  addPageNumber(slide, 10);
  slide.addNotes('生词本不只是列表：每一行都有复习次数、答对答错和下次复习时间。可以编辑释义、重置进度，也能导出成 Excel 或者挖空题，方便纸质练习。');
}

// ── 11. 复习 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '功能展示 ④ 复习', '三档自评，让记忆间隔可见');
  addBullets(slide, [
    '只复习到期单词，避免无效重复',
    '三档自评：忘记 / 模糊 / 认识（键盘 1 / 2 / 3）',
    '评分后立即显示下次复习时间与间隔天数',
    '认识：1 天 → 3 天 → 按 ease 放大',
    '错词专项复习：只复习测验答错的词',
  ], { fontSize: 13, lineSpacing: 34, w: 4.6 });
  addShot(slide, '06-review-feedback.png', {
    x: 5.35, y: 1.5, w: 7.35, caption: 'Windows 桌面版 · 评分后显示「下次复习：05-29 · 间隔 192 天」',
  });
  addPageNumber(slide, 11);
  slide.addNotes('复习页只取到期的词。翻卡后选择忘记、模糊或认识，评分会立即写回下次复习时间，并在顶部显示间隔天数。这个反馈让算法结果对用户是可见的，而不是黑盒。截图里的 192 天来自演示数据中一个已复习多次的词，间隔按 ease 放大，ease 上限是 3.0。');
}

// ── 12. 测验 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '功能展示 ⑤ 测验', '从「认得出」到「写得出」');
  addBullets(slide, [
    '选择题：英译中 / 中译英混排',
    '拼写题：看中文写英文，支持提示与放弃',
    '每次随机抽取最多 10 题',
    '支持键盘作答，兼容中文输入法',
    '错题自动回流复习队列，可一键专项复习',
  ], { fontSize: 13, lineSpacing: 34, w: 4.6 });
  addShot(slide, '07-quiz-spelling.png', {
    x: 5.35, y: 1.5, w: 7.35, caption: 'Windows 桌面版 · 拼写题（看中文写英文，可请求提示）',
  });
  addPageNumber(slide, 12);
  slide.addNotes('测验有选择题和拼写题。拼写题的难度更高，要求从中文回想英文；输入法回车不会误提交。答错的词会进入错词队列，和复习页、统计页打通。');
}

// ── 13. 统计 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '功能展示 ⑥ 学习统计', '把学习记录变成可见的进度');
  addBullets(slide, [
    '年度 / 月度热力图，活跃天数与最长连续',
    '每日目标 10 / 20 / 30 / 50，或自定义 1–999',
    '同一北京日期只能修改一次，由服务器时间判定',
    '掌握率、答题正确率、高频错词 Top 10',
    '错词榜可一键发起专项复习',
  ], { fontSize: 13, lineSpacing: 34, w: 4.6 });
  addShot(slide, '08-stats.png', {
    x: 5.3, y: 1.5, w: 7.4, caption: 'Windows 桌面版 · 学习统计（演示数据）',
  });
  addPageNumber(slide, 13);
  slide.addNotes('统计页把学习记录聚合成六个指标卡、热力图和错词榜。需要说明：热力图和部分学习记录是本地演示数据，统计口径和接口是真实实现的。每日目标每天只能改一次，按联网获取的北京时间判断。');
}

// ── 14. 关键实现 ① ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '关键实现 ① 识别、清洗与查词', '从一段 OCR 文本，到一条可复习的单词记录');
  const steps = [
    ['1', 'OCR / 文档解析', '百度高精度 OCR（中英混合）；Excel / Word / PDF / TXT 后端提取文本'],
    ['2', '清洗与去重', '去掉音标与非字母字符；过滤停用词；按小写去重'],
    ['3', '词组生成', '相邻 2–3 个有效词组合成词组；中文行绑定为上一行英文的释义'],
    ['4', '音标获取', 'FreeDict / 有道 / 剑桥三源并行竞速，英式优先，再做 IPA 合法性校验'],
    ['5', '中译与缓存', '百度翻译 → 有道兜底；压缩为 1–2 个义项；写入 word_info 永久缓存'],
  ];
  steps.forEach(([no, title, desc], i) => {
    const y = 1.62 + i * 0.98;
    slide.addShape(pptx.ShapeType.ellipse, {
      x: 0.65, y: y + 0.04, w: 0.5, h: 0.5,
      fill: { color: GREEN }, line: { width: 0 },
    });
    slide.addText(no, {
      x: 0.65, y: y + 0.08, w: 0.5, h: 0.4,
      fontFace: FONT, fontSize: 13, bold: true, color: 'FFFFFF', align: 'center',
    });
    slide.addText(title, {
      x: 1.32, y: y - 0.02, w: 2.55, h: 0.4,
      fontFace: FONT, fontSize: 14, bold: true, color: INK,
    });
    slide.addText(desc, {
      x: 3.95, y: y - 0.02, w: 8.75, h: 0.62,
      fontFace: FONT, fontSize: 11.5, color: BODY, lineSpacing: 20,
    });
    if (i < steps.length - 1) {
      slide.addShape(rect, { x: 0.65, y: y + 0.86, w: 12.0, h: 0.008, fill: { color: LINE }, line: { color: LINE, width: 0 } });
    }
  });
  slide.addText('识别结果不直接进入复习：先补齐音标与中译、再去重和人工勾选，保证生词本里的数据可用。', {
    x: 0.65, y: 6.55, w: 12.05, h: 0.4,
    fontFace: FONT, fontSize: 11.5, color: GREEN_DARK, align: 'center',
  });
  addPageNumber(slide, 14);
  slide.addNotes('识别链路分五步：OCR 或文档解析拿到文本，清洗掉音标和符号、过滤虚词并去重，再组合词组；音标从三个源并行取，英式优先；中译先用百度、失败再用有道，最后写入缓存。');
}

// ── 15. 关键实现 ② ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '关键实现 ② 复习调度与目标锁定', '算法参数可解释，行为可预期');
  // 与 server/server.ts:199-228 的 scheduleNextReview 保持一致，仅补中文注释
  const code = [
    '// server/server.ts · scheduleNextReview()',
    'let repetitions = Number(row.repetitions) || 0;',
    'let ease = Number(row.ease) || 2.5;',
    'let intervalDays = Number(row.interval_days) || 0;',
    'if (quality === 2) {                  // 认识',
    '  repetitions += 1;',
    '  if (repetitions === 1) intervalDays = 1;',
    '  else if (repetitions === 2) intervalDays = 3;',
    '  else intervalDays = Math.max(1, Math.round((intervalDays || 1) * ease));',
    '  ease = Math.min(3.0, ease + 0.1);',
    '} else if (quality === 1) {           // 模糊',
    '  intervalDays = Math.max(1, Math.round((intervalDays || 1) * 0.6));',
    '} else {                              // 忘记',
    '  repetitions = 0;',
    '  intervalDays = 1;',
    '  ease = Math.max(1.3, ease - 0.2);',
    '}',
    "// status: repetitions >= 3 ? 'mastered' : 'learning'",
  ].join('\n');
  slide.addShape(roundRect, {
    x: 0.55, y: 1.55, w: 6.55, h: 3.8, rectRadius: 0.06,
    fill: { color: '0F172A' }, line: { width: 0 },
  });
  slide.addText(code, {
    x: 0.72, y: 1.66, w: 6.2, h: 3.62,
    fontFace: 'Consolas', fontSize: 9, color: 'E2E8F0', lineSpacing: 14, valign: 'top',
  });

  const rules = [
    ['认识', '间隔 1 → 3 → ×ease，ease +0.1（≤3.0）'],
    ['模糊', '间隔 ×0.6，不改变 ease'],
    ['忘记', '重置为 1 天，ease −0.2（≥1.3）'],
    ['已掌握', '连续认识 3 次后自动标记'],
  ];
  rules.forEach(([label, desc], i) => {
    const y = 1.58 + i * 0.9;
    slide.addShape(roundRect, {
      x: 7.35, y, w: 5.37, h: 0.76, rectRadius: 0.06,
      fill: { color: i === 2 ? 'FEF2F2' : SOFT },
      line: { color: i === 2 ? 'FECACA' : LINE, width: 1 },
    });
    slide.addText(label, {
      x: 7.55, y: y + 0.16, w: 1.05, h: 0.4,
      fontFace: FONT, fontSize: 13, bold: true, color: i === 2 ? RED : GREEN_DARK,
    });
    slide.addText(desc, {
      x: 8.62, y: y + 0.16, w: 3.95, h: 0.4,
      fontFace: FONT, fontSize: 10.5, color: BODY,
    });
  });

  slide.addShape(roundRect, {
    x: 0.6, y: 5.52, w: 12.14, h: 1.3, rectRadius: 0.08,
    fill: { color: GREEN_LIGHT }, line: { color: GREEN_MID, width: 1 },
  });
  slide.addText('每日目标与数据归属', {
    x: 0.85, y: 5.6, w: 4, h: 0.36,
    fontFace: FONT, fontSize: 13, bold: true, color: GREEN_DARK,
  });
  slide.addText([
    '•  每日目标按联网北京时间判定，同一天只能修改一次，避免反复调整目标',
    '•  当前为单用户本地数据；多用户方案已规划：users / sessions 表 + 业务表 user_id 隔离',
  ].join('\n'), {
    x: 0.85, y: 5.99, w: 11.6, h: 0.78,
    fontFace: FONT, fontSize: 10.5, color: BODY, lineSpacing: 19, valign: 'top',
  });
  addPageNumber(slide, 15);
  slide.addNotes('复习调度是三档简化 SM-2：认识按 1 天、3 天、再乘 ease 增长，模糊乘 0.6，忘记重置。参数都有上下限，连续认识三次自动标记已掌握。每日目标用服务器北京时间锁定，一天只能改一次。当前是单用户，多用户需要加用户表和数据隔离。');
}

// ── 16. 后期改进 ──
{
  const slide = pptx.addSlide();
  addHeader(slide, '后期改进方案', '按闭环缺口 → 体验 → 外部依赖的顺序推进');
  slide.addShape(roundRect, {
    x: 0.6, y: 1.58, w: 5.95, h: 3.9, rectRadius: 0.08,
    fill: { color: 'FFFFFF' }, line: { color: LINE, width: 1 },
  });
  slide.addShape(rect, { x: 0.6, y: 1.58, w: 5.95, h: 0.12, fill: { color: GREEN }, line: { width: 0 } });
  slide.addText('v1.1 · 近期（12 月）', {
    x: 0.85, y: 1.85, w: 5.4, h: 0.4,
    fontFace: FONT, fontSize: 15, bold: true, color: GREEN_DARK,
  });
  slide.addText([
    '•  用户系统与数据隔离',
    '•  Vitest + Supertest + CI',
    '•  学习周报 / 月报',
    '•  词库备份恢复、批量导入',
    '•  OCR 队列、词典缓存与请求日志',
  ].join('\n'), {
    x: 0.85, y: 2.4, w: 5.4, h: 2.9,
    fontFace: FONT, fontSize: 12, color: BODY, lineSpacing: 39, valign: 'top',
  });

  slide.addShape(roundRect, {
    x: 6.79, y: 1.58, w: 5.95, h: 3.9, rectRadius: 0.08,
    fill: { color: 'FFFFFF' }, line: { color: LINE, width: 1 },
  });
  slide.addShape(rect, { x: 6.79, y: 1.58, w: 5.95, h: 0.12, fill: { color: AMBER }, line: { width: 0 } });
  slide.addText('v2.0 · 远期（2027 Q1）', {
    x: 7.04, y: 1.85, w: 5.4, h: 0.4,
    fontFace: FONT, fontSize: 15, bold: true, color: AMBER,
  });
  slide.addText([
    '•  FSRS 自适应调度（灰度替换 SM-2）',
    '•  AI 词汇内容包：例句、词根、近义词',
    '•  多端账号同步',
    '•  听写与语音评测',
    '•  深色模式与主题系统',
  ].join('\n'), {
    x: 7.04, y: 2.4, w: 5.4, h: 2.9,
    fontFace: FONT, fontSize: 12, color: BODY, lineSpacing: 39, valign: 'top',
  });

  slide.addShape(roundRect, {
    x: 0.6, y: 5.75, w: 12.14, h: 1.05, rectRadius: 0.06,
    fill: { color: 'FEF2F2' }, line: { color: 'FECACA', width: 1 },
  });
  slide.addText([
    '当前未完成，如实说明：M3（多用户 + 报表 + 稳定性）与 M4（v1.0 发布）未达成；',
    '暂无自动化测试、登录系统与 AI 能力。下一步先用 v1.1 补齐测试与用户系统。',
  ].join('\n'), {
    x: 0.85, y: 5.9, w: 11.6, h: 0.8,
    fontFace: FONT, fontSize: 11, color: RED, lineSpacing: 20, valign: 'top',
  });
  addPageNumber(slide, 16);
  slide.addNotes('改进按优先级排：v1.1 先补用户系统、测试与 CI，这些是闭环缺口；v2.0 再做 FSRS、AI 内容包和多端同步。当前 M3、M4 没有达成，也没有自动化测试、登录和 AI 能力，这一点我会如实说明。');
}

// ── 17. 结语 ──
{
  const slide = pptx.addSlide();
  fillBackground(slide, GREEN_DARK);
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 9.6, y: 3.6, w: 5.6, h: 5.6,
    fill: { color: GREEN, transparency: 78 }, line: { width: 0 },
  });
  slide.addText('结语', {
    x: 0.9, y: 1.25, w: 6, h: 0.5,
    fontFace: FONT, fontSize: 16, color: '6EE7B7', bold: true,
  });
  slide.addText('从「能跑的页面」\n到「可解释的系统」', {
    x: 0.85, y: 1.85, w: 8.6, h: 1.7,
    fontFace: FONT, fontSize: 36, bold: true, color: 'FFFFFF', lineSpacing: 48,
  });
  slide.addText([
    '•  功能闭环：每个页面都对应真实的学习动作',
    '•  数据可信：算法参数、统计口径、降级策略说得清',
    '•  边界清楚：未完成项如实说明，改进顺序有依据',
  ].join('\n'), {
    x: 0.92, y: 3.95, w: 8.4, h: 1.5,
    fontFace: FONT, fontSize: 13.5, color: 'D1FAE5', lineSpacing: 30, valign: 'top',
  });
  slide.addShape(rect, { x: 0.95, y: 5.65, w: 1.15, h: 0.05, fill: { color: 'F59E0B' }, line: { width: 0 } });
  slide.addText('谢谢聆听 · 请各位老师批评指正', {
    x: 0.92, y: 5.85, w: 8.4, h: 0.5,
    fontFace: FONT, fontSize: 15, color: 'A7F3D0',
  });
  slide.addText('卢盛兴 · 2026-11-19', {
    x: 0.92, y: 6.5, w: 6, h: 0.35,
    fontFace: FONT, fontSize: 11, color: '6EE7B7',
  });
  slide.addNotes('最后用一句话总结：这次实习最大的收获，是把一个能跑的应用讲成一个可解释的系统。功能、算法、数据口径和未完成项都能说清楚。谢谢各位老师。');
}

await pptx.writeFile({ fileName: OUT });
console.log('已生成:', OUT);
