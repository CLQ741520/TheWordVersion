import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import axios from 'axios';
import WebSocket from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import initSqlJs from 'sql.js';
import fs from 'fs';
import XLSX from 'xlsx-js-style';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { fsrs, createEmptyCard, Rating, State, type Card } from 'ts-fsrs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;
// 桌面版通过 HOST=127.0.0.1 限制为仅本机访问；服务器部署默认监听所有网卡
const HOST = process.env.HOST || '0.0.0.0';

app.use(cors());

// ── 设备标识中间件 ──
// 用户数据接口必须携带合法的 X-Client-Id；无状态/共享接口豁免。
const CLIENT_ID_EXEMPT = new Set([
  '/api/health',
  '/api/time',
  '/api/words',
  '/api/ocr',
  '/api/extract-text',
  '/api/_debug/styles',
]);

app.use((req, res, next) => {
  if (!req.path.startsWith('/api/')) return next();
  if (req.method === 'OPTIONS') return next();

  const pathname = req.path.replace(/\/+$/, '') || '/';
  if (CLIENT_ID_EXEMPT.has(pathname)) return next();

  const raw = req.get(CLIENT_ID_HEADER);
  if (typeof raw !== 'string' || !CLIENT_ID_PATTERN.test(raw)) {
    return res.status(400).json({
      error: '缺少或非法的设备标识（X-Client-Id）',
      code: 'CLIENT_ID_REQUIRED',
    });
  }
  res.locals.clientId = raw;
  next();
});

// 按路由限制请求体：OCR 单张图片 base64 约 4–6MB，文档最大 30MB（base64 约 40MB），
// 其余业务接口 1MB 足够。避免小请求也按 50MB 申请内存，降低低内存服务器的 OOM 风险。
app.use('/api/ocr', express.json({ limit: '6mb' }));
app.use('/api/pronunciation', express.json({ limit: '3mb' }));
app.use('/api/extract-text', express.json({ limit: '45mb' }));
app.use(express.json({ limit: '1mb' }));

// ── 移动端样式自检上报（仅调试用） ──
// 页面带 ?debug-styles=1 访问时，会把关键元素的实测样式 POST 到这里，
// 追加写入数据库同目录的 debug-styles.ndjson（最多保留 200 条），供排查移动端设计。
app.post('/api/_debug/styles', (req, res) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || !Array.isArray(body.nodes)) {
      return res.status(400).json({ ok: false, error: 'invalid payload' });
    }
    const dir = path.dirname(DB_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'debug-styles.ndjson');
    const line = JSON.stringify({ receivedAt: new Date().toISOString(), ...body });
    fs.appendFileSync(file, `${line}\n`);
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    if (lines.length > 200) {
      fs.writeFileSync(file, `${lines.slice(-200).join('\n')}\n`);
    }
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ ok: false, error: String(error) });
  }
});

/** 取当前请求的设备标识（中间件已校验） */
function clientIdOf(res: express.Response): string {
  return String(res.locals.clientId ?? '');
}

/** 常见不规则复数（单数 → 复数） */
const IRREGULAR_PLURALS: Record<string, string> = {
  child: 'children',
  man: 'men',
  woman: 'women',
  person: 'people',
  mouse: 'mice',
  goose: 'geese',
  foot: 'feet',
  tooth: 'teeth',
  ox: 'oxen',
  die: 'dice',
  louse: 'lice',
  analysis: 'analyses',
  crisis: 'crises',
  phenomenon: 'phenomena',
  criterion: 'criteria',
  bacterium: 'bacteria',
  medium: 'media',
  datum: 'data',
  index: 'indices',
  matrix: 'matrices',
  appendix: 'appendices',
  vertex: 'vertices',
};

/** a、b 是否为同一单词的屈折形式（主要是单复数），大小写不敏感 */
function isInflectionPair(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x === y) return true;
  const [base, inflected] = x.length <= y.length ? [x, y] : [y, x];
  if (IRREGULAR_PLURALS[base] === inflected) return true;
  if (inflected === `${base}s` || inflected === `${base}es`) return true;
  if (/[^aeiou]y$/.test(base) && inflected === `${base.slice(0, -1)}ies`) return true;
  if (base.endsWith('fe') && inflected === `${base.slice(0, -2)}ves`) return true;
  if (base.endsWith('f') && inflected === `${base.slice(0, -1)}ves`) return true;
  return false;
}

/**
 * 词组中是否出现同一词的单复数形式（OCR 排版造成，不应作为词组）。
 * 相邻词含重复；非相邻词只查严格单复数，避免误伤 as soon as possible。
 */
function hasInflectionPair(phrase: string): boolean {
  const tokens = phrase.toLowerCase().split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length - 1; i += 1) {
    if (isInflectionPair(tokens[i], tokens[i + 1])) return true;
  }
  for (let i = 0; i < tokens.length; i += 1) {
    for (let j = i + 2; j < tokens.length; j += 1) {
      const x = tokens[i].toLowerCase();
      const y = tokens[j].toLowerCase();
      if (x !== y && isInflectionPair(x, y)) return true;
    }
  }
  return false;
}

/** OCR 里的词性/人称标注，不是真实单词，含这些词的词组都是排版噪音 */
const LABEL_TOKENS = new Set(['pl', 'sb', 'sth']);

/** 词组是否为 OCR 噪音：单复数拼在一起（apple apples / apple pl. apples），或混入 pl./sb./sth. 标注 */
function isNoisePhrase(word: string): boolean {
  if (hasInflectionPair(word)) return true;
  return word
    .toLowerCase()
    .split(/\s+/)
    .some((token) => LABEL_TOKENS.has(token.replace(/\.$/, '')));
}

// ── 教材音标规范 ──
// 注意：这些常量必须在 initDatabase() 执行前完成初始化（migratePhoneticNotation 会用到），
// 因此放在文件靠前的位置，不能挪到 normalizePhonetic 附近。

/**
 * 教材印刷版常用的音标写法。外部词典（Free Dictionary API 等）使用严格 IPA 符号，
 * 教材则用更直观的字母，显示出来会像「倒置的 r」等，统一在这里转换：
 * ɹ/ɻ→r、ɾ→t、ɡ→g、ɛ→e、ɚ→ər、ɝ→ɜːr；并去掉音节分隔点与组合附加符号。
 */
const TEXTBOOK_IPA_REPLACEMENTS: [RegExp, string][] = [
  [/[ɹɻ]/g, 'r'],
  [/ɾ/g, 't'],
  [/ɡ/g, 'g'],
  [/ɛ/g, 'e'],
  [/ɚ/g, 'ər'],
  [/ɝ/g, 'ɜːr'],
  [/ɨ/g, 'ɪ'],
  [/ɐ/g, 'ʌ'],
  [/ɘ/g, 'ə'],
  [/ɵ/g, 'ʊ'],
  // 美式转写常把 street 开头的 /st/ 标成 /ʃt/，教材统一写作 /st/
  [/ʃt/g, 'st'],
  [/ʔ/g, ''],
  [/\./g, ''],
  [/‿/g, ''],
  // 组合附加符号（t͡ʃ、t̬、n̩、ɒ̃、ɪ̈ 等），教材印刷不标（U+0300–U+036F）
  [/[̀-ͯ]/g, ''],
];

/**
 * 数据源对少量词的音标有误或与教材写法差异较大，按教材写法修正（键为小写单词）。
 * crayon 被 FreeDict 标成法语鼻化元音 /ˈkɹeɪ.ɒ̃/，family、good 的美式音标也存在异常。
 */
const TEXTBOOK_PHONETIC_OVERRIDES: Record<
  string,
  { phonetic?: string; phoneticUK?: string; phoneticUS?: string }
> = {
  crayon: { phonetic: '/ˈkreɪən/', phoneticUK: '/ˈkreɪən/', phoneticUS: '/ˈkreɪən/' },
  family: { phonetic: '/ˈfæməli/', phoneticUK: '/ˈfæməli/', phoneticUS: '/ˈfæməli/' },
  children: {
    phonetic: '/ˈtʃɪldrən/',
    phoneticUK: '/ˈtʃɪldrən/',
    phoneticUS: '/ˈtʃɪldrən/',
  },
  // FreeDict 把 good 的英式音标标成 /ɡʊ(d)/，删括号后会丢掉词尾 d
  good: { phonetic: '/gʊd/', phoneticUK: '/gʊd/', phoneticUS: '/gʊd/' },
  // 以下词条的缓存曾被数据源错挂了别的词的音标（如 Smithsonian / elevate），按教材写法修正
  badminton: {
    phonetic: '/ˈbædmɪntən/',
    phoneticUK: '/ˈbædmɪntən/',
    phoneticUS: '/ˈbædmɪntən/',
  },
  favourite: { phonetic: '/ˈfeɪvərɪt/', phoneticUK: '/ˈfeɪvərɪt/', phoneticUS: '/ˈfeɪvərɪt/' },
  lights: { phonetic: '/laɪts/', phoneticUK: '/laɪts/', phoneticUS: '/laɪts/' },
  national: { phonetic: '/ˈnæʃnəl/', phoneticUK: '/ˈnæʃnəl/', phoneticUS: '/ˈnæʃnəl/' },
  scarves: { phonetic: '/skɑːvz/', phoneticUK: '/skɑːvz/', phoneticUS: '/skɑːvz/' },
  "children's": {
    phonetic: '/ˈtʃɪldrənz/',
    phoneticUK: '/ˈtʃɪldrənz/',
    phoneticUS: '/ˈtʃɪldrənz/',
  },
  oficer: { phonetic: '/ˈɒfɪsə/', phoneticUK: '/ˈɒfɪsə/', phoneticUS: '/ˈɑfɪsər/' },
  mary: { phonetic: '/ˈmeəri/', phoneticUK: '/ˈmeəri/', phoneticUS: '/ˈmeri/' },
  "all year": { phonetic: '/ɔːl jɪə/' },
  "all year round": { phonetic: '/ɔːl jɪə raʊnd/' },
  "bike wheel": { phonetic: '/baɪk wiːl/' },
  "the way": { phonetic: '/ðə weɪ/' },
  "wheel four": { phonetic: '/wiːl fɔː/' },
  hee: { phonetic: '/hiː/' },
  "foot feet": { phonetic: '/fʊt fiːt/' },
  "swam swim": { phonetic: '/swæm swɪm/' },
  "tooth teeth": { phonetic: '/tuːθ tiːθ/' },
  "child children": { phonetic: '/tʃaɪld ˈtʃɪldrən/' },
  "teacher's day": { phonetic: '/ˈtiːtʃəz deɪ/' },
  "children's day": { phonetic: '/ˈtʃɪldrənz deɪ/' },
  "national day": { phonetic: '/ˈnæʃnəl deɪ/' },
  "pencil box": { phonetic: '/ˈpensl bɒks/' },
  "planting day": { phonetic: '/ˈplɑːntɪŋ deɪ/' },
  "tree planting": { phonetic: '/triː ˈplɑːntɪŋ/' },
  "tree planting day": { phonetic: '/triː ˈplɑːntɪŋ deɪ/' },
  "factory worker": { phonetic: '/ˈfæktri ˈwɜːkə/' },
  "office worker": { phonetic: '/ˈɒfɪs ˈwɜːkə/' },
  "police oficer": { phonetic: '/pəˈliːs ˈɒfɪsə/' },
  "police officer": { phonetic: '/pəˈliːs ˈɒfɪsə/' },
};

/**
 * 数据源曾把近似词/推荐词条的音标挂到别的词上（如 Smithsonian、elevate、petrified）。
 * 只有当查询的确实是括号中的原词时才保留，否则视为错挂音标并清空。
 */
const MISATTRIBUTED_PHONETIC_PATTERNS: { pattern: RegExp; owner: string }[] = [
  { pattern: /smɪðəˈriːnz/, owner: 'smithsonian' },
  { pattern: /ˈelɪveɪt/, owner: 'elevate' },
  { pattern: /ˈpetrəfaɪd/, owner: 'petrified' },
  { pattern: /fɪkstɡɪə/, owner: 'fixed gear bike' },
  { pattern: /mɪlki\s*ˈweɪ/, owner: 'milky way' },
  { pattern: /fɔːwiːl\s*ˈdraɪv/, owner: 'four-wheel drive' },
  { pattern: /heɪl\s*ˈmeəri/, owner: 'hail mary' },
  { pattern: /hiːhɔː/, owner: 'hee-haw' },
  { pattern: /tiːtʃəz\s*ˈpet/, owner: "teacher's pet" },
];

function isMisattributedPhonetic(word: string, value: string): boolean {
  if (!value) return false;
  const plain = value.replace(/[\/\[\]]/g, '');
  const key = word.trim().toLowerCase().replace(/\s+/g, ' ');
  return MISATTRIBUTED_PHONETIC_PATTERNS.some(
    (item) => item.pattern.test(plain) && key !== item.owner
  );
}

// ── SQLite 初始化 ──
// 可通过环境变量 SQLITE_DB_PATH 自定义数据库路径（如持久化卷挂载路径）
const DB_PATH = process.env.SQLITE_DB_PATH || path.resolve(__dirname, '../data/word_app.db');
let db: any = null;

// ── 设备级数据隔离 ──
// 客户端通过 X-Client-Id 头声明设备身份，用户数据表的 owner 列按它分区。
// 旧数据统一归属 __legacy__；部署时可用 LEGACY_OWNER_TARGET 指定归属设备。
const SCHEMA_VERSION = 1;
const LEGACY_OWNER = '__legacy__';
const CLIENT_ID_HEADER = 'X-Client-Id';
const CLIENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;

async function initDatabase() {
  // 显式定位 sql.js 的 wasm：避免打包后依赖默认 __dirname 解析失败导致整个服务起不来
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const wasmCandidates = [
    path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    ...(resourcesPath
      ? [path.join(resourcesPath, 'app.asar.unpacked', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')]
      : []),
  ];
  const wasmPath = wasmCandidates.find((file) => fs.existsSync(file));
  if (!wasmPath) {
    throw new Error(`找不到 sql.js wasm 文件，已尝试：${wasmCandidates.join(' | ')}`);
  }
  const SQL = await initSqlJs({ locateFile: () => wasmPath });

  // 确保 data 目录存在
  const dataDir = path.dirname(DB_PATH);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  // 如果已有数据库文件，加载它；旧库升级前需要备份
  const existedOnDisk = fs.existsSync(DB_PATH);
  if (existedOnDisk) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  // 建表（IF NOT EXISTS）
  db.run(`
    CREATE TABLE IF NOT EXISTS word_info (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      word TEXT NOT NULL UNIQUE,
      phonetic TEXT DEFAULT '',
      phonetic_uk TEXT DEFAULT '',
      phonetic_us TEXT DEFAULT '',
      translation TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime'))
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS recognition_record (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner TEXT NOT NULL DEFAULT '__legacy__',
      image_name TEXT NOT NULL,
      image_size INTEGER DEFAULT 0,
      recognized_words TEXT,
      status TEXT DEFAULT 'success',
      error_message TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS word_recognition (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      record_id INTEGER NOT NULL,
      word TEXT NOT NULL,
      FOREIGN KEY (record_id) REFERENCES recognition_record(id) ON DELETE CASCADE
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS wordbook (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner TEXT NOT NULL DEFAULT '__legacy__',
      word TEXT NOT NULL,
      phonetic TEXT DEFAULT '',
      phonetic_uk TEXT DEFAULT '',
      phonetic_us TEXT DEFAULT '',
      translation TEXT DEFAULT '',
      source TEXT DEFAULT 'manual',
      status TEXT DEFAULT 'learning',
      repetitions INTEGER DEFAULT 0,
      ease REAL DEFAULT 2.5,
      interval_days INTEGER DEFAULT 0,
      due_at TEXT DEFAULT (datetime('now', 'localtime')),
      last_review_at TEXT,
      review_count INTEGER DEFAULT 0,
      correct_count INTEGER DEFAULT 0,
      wrong_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime')),
      UNIQUE(owner, word)
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS study_record (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner TEXT NOT NULL DEFAULT '__legacy__',
      word TEXT NOT NULL,
      action TEXT NOT NULL,
      quality INTEGER,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS quiz_record (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner TEXT NOT NULL DEFAULT '__legacy__',
      mode TEXT NOT NULL DEFAULT 'choice',
      question_count INTEGER NOT NULL DEFAULT 0,
      answered_count INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    )
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS quiz_record_item (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      record_id INTEGER NOT NULL,
      word TEXT NOT NULL,
      phonetic TEXT DEFAULT '',
      translation TEXT DEFAULT '',
      type TEXT DEFAULT '',
      answer TEXT DEFAULT '',
      user_answer TEXT DEFAULT '',
      correct INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (record_id) REFERENCES quiz_record(id) ON DELETE CASCADE
    )
  `);
  // 旧库升级：加 owner 列、重建 wordbook 唯一约束；新库只补版本号
  migrateOwnerSchema(existedOnDisk);
  ensureIndexes();
  ensurePhoneticColumns();
  ensureFsrsColumns();
  migratePhoneticNotation();

  saveDatabase();
  console.log(`SQLite 数据库已就绪: ${DB_PATH}`);
}

/** 将数据库写回磁盘 */
function saveDatabase() {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
  }
}

/** 查询辅助：执行 SELECT 返回对象数组 */
function dbQueryAll(sql: string, params: any[] = []): any[] {
  const stmt = db.prepare(sql);
  if (params.length > 0) stmt.bind(params);
  const rows: any[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

/**
 * 执行辅助：INSERT / UPDATE / DELETE
 * 注意：saveDatabase() 内部调用 db.export() 会把 last_insert_rowid 重置为 0，
 * 所以必须在落盘前读取自增 ID 并返回。
 */
function dbRun(sql: string, params: any[] = []): number {
  db.run(sql, params);
  const lastInsertId = Number(db.exec('SELECT last_insert_rowid()')[0]?.values[0][0] ?? 0);
  saveDatabase();
  return lastInsertId;
}

/** 批量写入：事务内执行，结束后只落盘一次 */
function dbRunBatch(statements: { sql: string; params: any[] }[]) {
  if (statements.length === 0) return;
  db.run('BEGIN');
  try {
    for (const stmt of statements) db.run(stmt.sql, stmt.params);
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  }
  saveDatabase();
}

// ── 数据库迁移：为既有库补充 owner 列 ──

function readUserVersion(): number {
  const result = db.exec('PRAGMA user_version');
  return Number(result[0]?.values?.[0]?.[0] ?? 0);
}

function tableHasColumn(table: string, column: string): boolean {
  return dbQueryAll(`PRAGMA table_info(${table})`).some((row: any) => String(row.name) === column);
}

/** wordbook 的唯一约束是否为 (owner, word) */
function hasOwnerWordUnique(): boolean {
  const indexes = dbQueryAll('PRAGMA index_list(wordbook)');
  return indexes.some((idx: any) => {
    if (Number(idx.unique) !== 1) return false;
    const cols = dbQueryAll(`PRAGMA index_info(${idx.name})`).map((c: any) => String(c.name));
    return cols.length === 2 && cols[0] === 'owner' && cols[1] === 'word';
  });
}

function legacyOwnerTarget(): string {
  const raw = process.env.LEGACY_OWNER_TARGET;
  if (typeof raw === 'string' && CLIENT_ID_PATTERN.test(raw)) return raw;
  if (raw) console.warn(`LEGACY_OWNER_TARGET 非法，已忽略：${raw}`);
  return LEGACY_OWNER;
}

function migrateOwnerSchema(existedOnDisk: boolean) {
  if (readUserVersion() >= SCHEMA_VERSION) return;

  const target = legacyOwnerTarget();

  // 旧库升级前先备份；新库没有可备份的数据
  if (existedOnDisk) {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp =
      `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
      `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const backupPath = `${DB_PATH}.bak-before-owner-${stamp}`;
    fs.copyFileSync(DB_PATH, backupPath);
    console.log(`迁移前已备份数据库: ${backupPath}`);
  }

  const statements: { sql: string; params: any[] }[] = [];

  // wordbook 需要把 UNIQUE(word) 改成 UNIQUE(owner, word)，只能重建表
  if (!tableHasColumn('wordbook', 'owner') || !hasOwnerWordUnique()) {
    statements.push({ sql: 'DROP TABLE IF EXISTS wordbook_owner_migrate', params: [] });
    statements.push({
      sql: `CREATE TABLE wordbook_owner_migrate (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              owner TEXT NOT NULL DEFAULT '__legacy__',
              word TEXT NOT NULL,
              phonetic TEXT DEFAULT '',
              translation TEXT DEFAULT '',
              source TEXT DEFAULT 'manual',
              status TEXT DEFAULT 'learning',
              repetitions INTEGER DEFAULT 0,
              ease REAL DEFAULT 2.5,
              interval_days INTEGER DEFAULT 0,
              due_at TEXT DEFAULT (datetime('now', 'localtime')),
              last_review_at TEXT,
              review_count INTEGER DEFAULT 0,
              correct_count INTEGER DEFAULT 0,
              wrong_count INTEGER DEFAULT 0,
              created_at TEXT DEFAULT (datetime('now', 'localtime')),
              updated_at TEXT DEFAULT (datetime('now', 'localtime')),
              UNIQUE(owner, word)
            )`,
      params: [],
    });
    statements.push({
      sql: `INSERT INTO wordbook_owner_migrate
              (id, owner, word, phonetic, translation, source, status, repetitions, ease,
               interval_days, due_at, last_review_at, review_count, correct_count, wrong_count,
               created_at, updated_at)
            SELECT id, ?, word, phonetic, translation, source, status, repetitions, ease,
                   interval_days, due_at, last_review_at, review_count, correct_count, wrong_count,
                   created_at, updated_at
            FROM wordbook`,
      params: [target],
    });
    statements.push({ sql: 'DROP TABLE wordbook', params: [] });
    statements.push({ sql: 'ALTER TABLE wordbook_owner_migrate RENAME TO wordbook', params: [] });
  }

  if (!tableHasColumn('study_record', 'owner')) {
    statements.push({
      sql: `ALTER TABLE study_record ADD COLUMN owner TEXT NOT NULL DEFAULT '${LEGACY_OWNER}'`,
      params: [],
    });
  }
  if (!tableHasColumn('recognition_record', 'owner')) {
    statements.push({
      sql: `ALTER TABLE recognition_record ADD COLUMN owner TEXT NOT NULL DEFAULT '${LEGACY_OWNER}'`,
      params: [],
    });
  }

  if (target !== LEGACY_OWNER) {
    statements.push({
      sql: 'UPDATE study_record SET owner = ? WHERE owner = ?',
      params: [target, LEGACY_OWNER],
    });
    statements.push({
      sql: 'UPDATE recognition_record SET owner = ? WHERE owner = ?',
      params: [target, LEGACY_OWNER],
    });
  }

  statements.push({ sql: `PRAGMA user_version = ${SCHEMA_VERSION}`, params: [] });

  dbRunBatch(statements);
  console.log(`数据库已迁移到 schema v${SCHEMA_VERSION}（旧数据归属: ${target}）`);
}

/** 旧库补英美音标列（幂等；新建的表已自带这两列） */
/** 旧库升级：补充 FSRS 调度所需字段（稳定性、难度、状态、遗忘次数） */
function ensureFsrsColumns() {
  const cols = new Set(dbQueryAll('PRAGMA table_info(wordbook)').map((row: any) => row.name));
  const add = (name: string, ddl: string) => {
    if (!cols.has(name)) db.run(`ALTER TABLE wordbook ADD COLUMN ${ddl}`);
  };
  add('stability', 'stability REAL DEFAULT 0');
  add('difficulty', 'difficulty REAL DEFAULT 0');
  add('fsrs_state', 'fsrs_state INTEGER DEFAULT 0');
  add('lapses', 'lapses INTEGER DEFAULT 0');

  // 旧数据迁移：已有复习记录的词用原间隔近似初始化 FSRS 状态，
  // 避免升级后所有单词都按新卡从头开始。
  db.run(`
    UPDATE wordbook SET
      stability = CASE WHEN interval_days > 0 THEN interval_days ELSE 1 END,
      difficulty = 5,
      fsrs_state = 2,
      lapses = wrong_count
    WHERE stability = 0 AND repetitions > 0
  `);
}

function ensurePhoneticColumns() {
  const statements: { sql: string; params: any[] }[] = [];
  for (const table of ['word_info', 'wordbook']) {
    for (const column of ['phonetic_uk', 'phonetic_us']) {
      if (!tableHasColumn(table, column)) {
        statements.push({
          sql: `ALTER TABLE ${table} ADD COLUMN ${column} TEXT DEFAULT ''`,
          params: [],
        });
      }
    }
  }
  if (statements.length > 0) dbRunBatch(statements);
}

function ensureIndexes() {
  dbRunBatch(
    [
      'CREATE INDEX IF NOT EXISTS idx_wordbook_owner_due ON wordbook(owner, due_at)',
      'CREATE INDEX IF NOT EXISTS idx_wordbook_owner_created ON wordbook(owner, created_at DESC)',
      'CREATE INDEX IF NOT EXISTS idx_study_record_owner_created ON study_record(owner, created_at)',
      'CREATE INDEX IF NOT EXISTS idx_recognition_owner_id ON recognition_record(owner, id DESC)',
      'CREATE INDEX IF NOT EXISTS idx_word_recognition_record_id ON word_recognition(record_id)',
      'CREATE INDEX IF NOT EXISTS idx_quiz_record_owner_created ON quiz_record(owner, created_at DESC)',
      'CREATE INDEX IF NOT EXISTS idx_quiz_record_item_record ON quiz_record_item(record_id)',
    ].map((sql) => ({ sql, params: [] as any[] }))
  );
}

/** 本地时间格式，与 SQLite datetime('now','localtime') 保持一致 */
function formatLocalDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

function formatLocalDateOnly(date: Date): string {
  return formatLocalDateTime(date).slice(0, 10);
}

/** 限制并发地执行异步任务，避免一次性打爆第三方接口 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

type ReviewQuality = 0 | 1 | 2; // 0=忘记 1=模糊 2=认识

interface ReviewState {
  repetitions: number;
  interval_days: number;
  due_at: string;
  status: 'learning' | 'mastered';
  stability: number;
  difficulty: number;
  fsrs_state: number;
  lapses: number;
}

// FSRS 调度器：开启间隔模糊（fuzz）避免同一批单词总在同一天到期；
// 关闭短时学习步骤，复习结果直接按天安排下次时间。
const fsrsScheduler = fsrs({ enable_fuzz: true, enable_short_term: false });

function parseLocalDateTime(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(String(value).replace(' ', 'T'));
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** 从数据库行还原 FSRS 记忆卡片；没有历史记录时视为新卡 */
function buildReviewCard(row: any): Card {
  const now = new Date();
  const stability = Number(row.stability) || 0;
  if (stability <= 0) return createEmptyCard(now);

  const lastReview = parseLocalDateTime(row.last_review_at);
  const elapsedDays = lastReview
    ? Math.max(0, Math.floor((now.getTime() - lastReview.getTime()) / 86_400_000))
    : 0;

  return {
    due: parseLocalDateTime(row.due_at) ?? now,
    stability,
    difficulty: Number(row.difficulty) || 0,
    elapsed_days: elapsedDays,
    scheduled_days: Number(row.interval_days) || 0,
    learning_steps: 0,
    reps: Number(row.repetitions) || 0,
    lapses: Number(row.lapses) || 0,
    state: (Number(row.fsrs_state) || State.New) as State,
    last_review: lastReview,
  };
}

/** FSRS 间隔重复调度：三档评价映射为 Again / Hard / Good */
function scheduleNextReview(row: any, quality: ReviewQuality): ReviewState {
  const now = new Date();
  const card = buildReviewCard(row);
  const rating = quality === 2 ? Rating.Good : quality === 1 ? Rating.Hard : Rating.Again;
  const nextCard = fsrsScheduler.repeat(card, now)[rating].card;
  const intervalDays = Math.max(1, Math.round(nextCard.scheduled_days || 0));
  const due = new Date(now);
  due.setDate(due.getDate() + intervalDays);

  return {
    repetitions: nextCard.reps,
    interval_days: intervalDays,
    due_at: formatLocalDateTime(due),
    status: intervalDays >= 21 ? 'mastered' : 'learning',
    stability: nextCard.stability,
    difficulty: nextCard.difficulty,
    fsrs_state: nextCard.state,
    lapses: nextCard.lapses,
  };
}

/** 从可选来源中补齐单词的音标与中译（优先复用 word_info 缓存） */
async function resolveWordInfo(
  word: string
): Promise<{ phonetic: string; phoneticUK: string; phoneticUS: string; translation: string }> {
  // 缓存键保留大小写：China（中国）与 china（瓷器）释义不同，不能共用缓存
  const cacheKey = word.trim();
  const cached = dbQueryAll(
    'SELECT phonetic, phonetic_uk, phonetic_us, translation FROM word_info WHERE word = ?',
    [cacheKey]
  )[0];
  const cachedPhonetic = cached?.phonetic ?? '';
  const cachedTranslation = cached?.translation ?? '';

  // 缓存音标必须合法且已规范化（排除带 "(r)" 的旧数据）
  const cachedPhoneticUsable =
    !!cachedPhonetic &&
    isValidPhonetic(cachedPhonetic) &&
    normalizePhonetic(cachedPhonetic) === cachedPhonetic;
  const cachedTranslationUsable = !!cachedTranslation && hasChinese(cachedTranslation);

  const usableAccent = (value: unknown) => {
    const raw = String(value ?? '');
    return raw && isValidPhonetic(raw) && normalizePhonetic(raw) === raw ? raw : '';
  };
  const cachedUK = usableAccent(cached?.phonetic_uk);
  const cachedUS = usableAccent(cached?.phonetic_us);

  if (cachedPhoneticUsable && cachedTranslationUsable) {
    return {
      ...applyTextbookOverride(cacheKey, cachedPhonetic, cachedUK, cachedUS),
      translation: simplifyTranslation(cachedTranslation) || cachedTranslation,
    };
  }

  const info = await getWordInfo(cacheKey);
  const phonetic =
    (cachedPhoneticUsable ? cachedPhonetic : info.phonetic) ||
    normalizePhonetic(cachedPhonetic) ||
    '';
  const phoneticUK = cachedUK || info.phoneticUK || '';
  const phoneticUS = cachedUS || info.phoneticUS || '';
  const translation =
    (cachedTranslationUsable
      ? simplifyTranslation(cachedTranslation) || cachedTranslation
      : info.translation) ||
    simplifyTranslation(cachedTranslation) ||
    cachedTranslation ||
    '';

  // 回写词典缓存（存规范化后的值），避免下次收录同一单词时重复请求第三方接口
  const final = applyTextbookOverride(cacheKey, phonetic, phoneticUK, phoneticUS);
  if (final.phonetic || translation) {
    dbRun(
      `INSERT INTO word_info (word, phonetic, phonetic_uk, phonetic_us, translation)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(word) DO UPDATE SET
         phonetic = excluded.phonetic,
         phonetic_uk = CASE WHEN excluded.phonetic_uk != '' THEN excluded.phonetic_uk ELSE word_info.phonetic_uk END,
         phonetic_us = CASE WHEN excluded.phonetic_us != '' THEN excluded.phonetic_us ELSE word_info.phonetic_us END,
         translation = excluded.translation,
         updated_at = datetime('now', 'localtime')`,
      [cacheKey, final.phonetic, final.phoneticUK, final.phoneticUS, translation]
    );
  }

  return { ...final, translation };
}

function parsePositiveInt(value: unknown, fallback: number, max: number): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

// ── 共享 OCR 代理 ──
// 公开安装包不携带百度密钥：本地没有 VITE_OCR_* 时，把识别请求转发到
// 开发者部署的共享服务；服务端持有密钥，客户端只发图片，拿不到 Key。
const OCR_PROXY_FALLBACK_URL = 'http://8.134.124.64:3001/api/ocr';
const OCR_DAILY_LIMIT_PER_CLIENT = parsePositiveInt(process.env.OCR_DAILY_LIMIT_PER_CLIENT, 100, 100000);
const OCR_DAILY_LIMIT_PER_IP = parsePositiveInt(process.env.OCR_DAILY_LIMIT_PER_IP, 300, 100000);
const OCR_DAILY_LIMIT_GLOBAL = parsePositiveInt(process.env.OCR_DAILY_LIMIT_GLOBAL, 800, 100000);

function hasLocalOcrKeys(): boolean {
  const apiKey = process.env.VITE_OCR_API_KEY;
  const secretKey = process.env.VITE_OCR_SECRET_KEY;
  return Boolean(
    apiKey &&
      secretKey &&
      apiKey !== 'your_baidu_ocr_api_key' &&
      secretKey !== 'your_baidu_ocr_secret_key'
  );
}

function ocrProxyUrl(): string {
  const configured = String(process.env.OCR_PROXY_URL || '').trim();
  if (configured) return configured;
  return hasLocalOcrKeys() ? '' : OCR_PROXY_FALLBACK_URL;
}

function beijingDateKey(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

const ocrQuota = {
  date: '',
  total: 0,
  byClient: new Map<string, number>(),
  byIp: new Map<string, number>(),
};

function reserveOcrQuota(clientId: string, ip: string): { ok: boolean; reason?: 'client' | 'ip' | 'global' } {
  const today = beijingDateKey();
  if (ocrQuota.date !== today) {
    ocrQuota.date = today;
    ocrQuota.total = 0;
    ocrQuota.byClient.clear();
    ocrQuota.byIp.clear();
  }
  const usedByClient = ocrQuota.byClient.get(clientId) || 0;
  if (usedByClient >= OCR_DAILY_LIMIT_PER_CLIENT) return { ok: false, reason: 'client' };
  const usedByIp = ocrQuota.byIp.get(ip) || 0;
  if (usedByIp >= OCR_DAILY_LIMIT_PER_IP) return { ok: false, reason: 'ip' };
  if (ocrQuota.total >= OCR_DAILY_LIMIT_GLOBAL) return { ok: false, reason: 'global' };
  ocrQuota.byClient.set(clientId, usedByClient + 1);
  ocrQuota.byIp.set(ip, usedByIp + 1);
  ocrQuota.total += 1;
  return { ok: true };
}

function requestIp(req: express.Request): string {
  return String(req.ip || req.socket.remoteAddress || 'unknown');
}

/**
 * 本地没有百度密钥时，把 OCR 请求转发到共享服务。
 * X-OCR-Proxy 防止服务端自己没配密钥时形成回环。
 */
async function proxyOcrRequest(
  req: express.Request,
  res: express.Response,
  imageBase64: string,
  clientId: string,
  startedAt: number
): Promise<void> {
  const target = ocrProxyUrl();
  if (!target || req.get('X-OCR-Proxy') === '1') {
    res.status(503).json({ error: 'OCR 服务未配置，请联系管理员', code: 'OCR_NOT_CONFIGURED' });
    return;
  }

  const forwardClientId = CLIENT_ID_PATTERN.test(clientId) ? clientId : 'ocrproxy00000000';
  try {
    const upstream = await axios.post(
      target,
      { imageBase64 },
      {
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Id': forwardClientId,
          'X-OCR-Proxy': '1',
        },
        timeout: 45000,
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        validateStatus: () => true,
      }
    );
    console.log(
      `[OCR] 代理 status=${upstream.status} client=${clientId} elapsed=${Date.now() - startedAt}ms`
    );
    res.status(upstream.status).json(upstream.data);
  } catch (error) {
    console.error(`[OCR] 代理失败 client=${clientId} elapsed=${Date.now() - startedAt}ms`, error);
    res.status(502).json({ error: 'OCR 服务暂时不可用，请稍后重试', code: 'OCR_PROXY_FAILED' });
  }
}

// 初始化数据库
await initDatabase();

let cachedAccessToken: string | null = null;
let tokenExpireTime: number = 0;

async function getBaiduAccessToken(): Promise<string> {
  const apiKey = process.env.VITE_OCR_API_KEY;
  const secretKey = process.env.VITE_OCR_SECRET_KEY;

  if (!apiKey || apiKey === 'your_baidu_ocr_api_key') {
    throw new Error('OCR 服务未配置：请在服务器 .env 中设置 VITE_OCR_API_KEY');
  }

  if (!secretKey || secretKey === 'your_baidu_ocr_secret_key') {
    throw new Error('OCR 服务未配置：请在服务器 .env 中设置 VITE_OCR_SECRET_KEY');
  }

  if (cachedAccessToken && Date.now() < tokenExpireTime) {
    return cachedAccessToken;
  }

  const response = await axios.post(
    'https://aip.baidubce.com/oauth/2.0/token',
    new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: apiKey,
      client_secret: secretKey,
    }),
    {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    }
  );

  const data = response.data;
  if (data.access_token) {
    cachedAccessToken = data.access_token;
    tokenExpireTime = Date.now() + (data.expires_in - 60) * 1000;
    return cachedAccessToken;
  }

  throw new Error('获取百度访问令牌失败');
}

app.post('/api/ocr', async (req, res) => {
  const startedAt = Date.now();
  const clientId = String(req.get('X-Client-Id') ?? '-');
  try {
    const { imageBase64 } = req.body ?? {};

    if (typeof imageBase64 !== 'string' || !imageBase64) {
      console.warn(`[OCR] 缺少图片数据 client=${clientId}`);
      return res.status(400).json({ error: '缺少图片数据' });
    }

    const sizeBytes = Buffer.byteLength(imageBase64, 'utf8');
    if (sizeBytes > 4 * 1024 * 1024) {
      console.warn(`[OCR] 图片超限 client=${clientId} base64_bytes=${sizeBytes} limit=4194304`);
      return res.status(400).json({
        error: `图片过大（Base64 约 ${(sizeBytes / 1024 / 1024).toFixed(1)}MB，百度限制 4MB），请压缩或降低分辨率后重试`,
        code: 'IMAGE_TOO_LARGE',
      });
    }

    // 本机没有百度密钥（公开安装包）：转发到共享 OCR 服务
    if (!hasLocalOcrKeys()) {
      await proxyOcrRequest(req, res, imageBase64, clientId, startedAt);
      return;
    }

    // 服务端共享 OCR 加每日限额，避免公开接口被刷爆百度额度；
    // 桌面版本机（HOST=127.0.0.1）用自己的密钥，不受共享限额影响。
    if (process.env.HOST !== '127.0.0.1') {
      const quota = reserveOcrQuota(clientId, requestIp(req));
      if (!quota.ok) {
        console.warn(`[OCR] 超出每日限额 reason=${quota.reason} client=${clientId} ip=${requestIp(req)}`);
        return res.status(429).json({
          error: '今日 OCR 识别次数已用完，请明天再试',
          code: 'OCR_RATE_LIMITED',
        });
      }
    }

    const accessToken = await getBaiduAccessToken();

    const response = await axios.post(
      'https://aip.baidubce.com/rest/2.0/ocr/v1/accurate_basic',
      new URLSearchParams({
        image: imageBase64,
        language_type: 'CHN_ENG',
      }),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        params: {
          access_token: accessToken,
        },
        timeout: 30000,
      }
    );

    const data = response.data;

    if (data.error_code) {
      console.warn(
        `[OCR] 百度返回错误 client=${clientId} base64_bytes=${sizeBytes} error_code=${data.error_code} error_msg=${data.error_msg} elapsed=${Date.now() - startedAt}ms`
      );
      return res.status(400).json({
        error: `OCR 识别出错（${data.error_code}）：${data.error_msg}`,
        code: `BAIDU_${data.error_code}`,
      });
    }

    console.log(
      `[OCR] 成功 client=${clientId} base64_bytes=${sizeBytes} words=${data.words_result_num ?? 0} elapsed=${Date.now() - startedAt}ms`
    );
    res.json(data);
  } catch (error) {
    console.error(`[OCR] 调用失败 client=${clientId} elapsed=${Date.now() - startedAt}ms`, error);
    const message = error instanceof Error ? error.message : 'OCR识别失败';
    res.status(500).json({ error: message });
  }
});

// ── 文档文本提取（Excel / Word / PDF），用于从文本类文件中提取单词 ──
app.post('/api/extract-text', async (req, res) => {
  try {
    const { fileName, fileBase64 } = req.body ?? {};
    if (typeof fileName !== 'string' || typeof fileBase64 !== 'string' || !fileBase64) {
      return res.status(400).json({ error: '缺少文件数据' });
    }

    const buffer = Buffer.from(fileBase64, 'base64');
    if (buffer.length === 0) return res.status(400).json({ error: '文件内容为空' });
    if (buffer.length > 30 * 1024 * 1024) {
      return res.status(400).json({ error: '文件超过 30MB，请拆分后再上传' });
    }

    const ext = path.extname(fileName).toLowerCase();
    let text = '';

    if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const lines: string[] = [];
      for (const sheetName of workbook.SheetNames) {
        const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
          header: 1,
          raw: false,
        }) as unknown as unknown[][];
        for (const row of rows) {
          const values = row
            .map((cell) => (cell == null ? '' : String(cell).trim()))
            .filter((cell) => cell !== '');
          if (values.length > 0) lines.push(values.join(' '));
        }
      }
      text = lines.join('\n');
    } else if (ext === '.docx') {
      const result = await mammoth.extractRawText({ buffer });
      text = result.value;
    } else if (ext === '.pdf') {
      const parser = new PDFParse({ data: buffer });
      try {
        const result = await parser.getText();
        text = result.text;
      } finally {
        await parser.destroy();
      }
    } else if (ext === '.txt' || ext === '.md') {
      text = buffer.toString('utf8');
    } else {
      return res.status(400).json({
        error: '仅支持 Excel（.xlsx/.xls/.csv）、Word（.docx）、PDF（.pdf）和文本文件',
      });
    }

    text = text.trim();
    if (!text) {
      return res
        .status(422)
        .json({ error: '没有从文件中提取到文本，扫描版 PDF 请改用图片识别' });
    }

    res.json({ fileName, text });
  } catch (error) {
    console.error('Extract text error:', error);
    const message = error instanceof Error ? error.message : '文件解析失败';
    res.status(500).json({ error: `文件解析失败：${message}` });
  }
});

// ── 通用请求配置 ──
const REQUEST_TIMEOUT = 12000;
const MAX_RETRIES = 1;

/** 带重试的 HTTP GET（指数退避） */
async function fetchWithRetry(url: string, options: any = {}, retries = MAX_RETRIES): Promise<any> {
  const opts = { timeout: REQUEST_TIMEOUT, ...options };
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      if (attempt > 0) {
        await new Promise(r => setTimeout(r, 300 * Math.pow(2, attempt - 1)));
      }
      return await axios.get(url, opts);
    } catch (err: any) {
      lastErr = err;
      if (err.response?.status === 404 || err.response?.status === 400) throw err;
    }
  }
  throw lastErr ?? new Error('max retries exceeded');
}

// ── 音标工具函数 ──

/**
 * IPA 合法字符集。
 * 除常见音标外，额外允许 ɹ/ɾ/ɻ（r 的变体）、成音节辅音 l̩/n̩（组合变音符 U+0300-U+036F）、
 * ʰ/ʲ 等附加符号，避免合法音标被误判丢弃。
 */
const IPA_CHARS =
  /^[a-zA-Zɑæɒɔəɛɜɪʊʌɐɘɵɤɯɰʉɨʏɚɝɞɡŋʃʒðθɹɾɻɭɲɳɴʂʐɕʑçʝɣʁʕʔɦʋɱɶʎʍɥʜʢʡʤʧʰʷʲˠˤⁿˡˌˈː.\-‑‿'()\[\]\/\s̀-ͯ]+$/;

const VOWEL_OR_LETTER = /[a-zA-Zɑæɒɔəɛɜɪʊʌɐɘɵɤɯɰʉɨʏɚɝ]/;

function toTextbookPhonetic(value: string): string {
  let result = value;
  for (const [pattern, replacement] of TEXTBOOK_IPA_REPLACEMENTS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

/** 按单词应用教材写法修正，缺省字段保留原值 */
function applyTextbookOverride(
  word: string,
  phonetic: string,
  phoneticUK: string,
  phoneticUS: string
): { phonetic: string; phoneticUK: string; phoneticUS: string } {
  const key = word.trim().toLowerCase().replace(/\s+/g, ' ');
  const override = TEXTBOOK_PHONETIC_OVERRIDES[key];
  const clean = (value: string) => (isMisattributedPhonetic(word, value) ? '' : value);
  if (!override) {
    return {
      phonetic: clean(phonetic),
      phoneticUK: clean(phoneticUK),
      phoneticUS: clean(phoneticUS),
    };
  }
  return {
    phonetic: override.phonetic ?? clean(phonetic),
    phoneticUK: override.phoneticUK ?? clean(phoneticUK),
    phoneticUS: override.phoneticUS ?? clean(phoneticUS),
  };
}

/**
 * 把历史库里的音标统一为教材印刷写法。
 * 早期数据来自 Free Dictionary API，含 ɹ/ɡ/ɛ/ɚ 及音节分隔点，读缓存时既影响显示，
 * 也会让「已规范化」校验失败、反复请求第三方；启动时一次性清洗。
 */
function migratePhoneticNotation() {
  let changed = 0;
  for (const table of ['word_info', 'wordbook']) {
    const rows = dbQueryAll(
      `SELECT id, word, phonetic, phonetic_uk, phonetic_us FROM ${table}`
    ) as any[];
    for (const row of rows) {
      const raw = {
        phonetic: String(row.phonetic ?? ''),
        phoneticUK: String(row.phonetic_uk ?? ''),
        phoneticUS: String(row.phonetic_us ?? ''),
      };
      // 残缺/非法音标保留原样，避免迁移把数据清空
      const cleaned = {
        phonetic: raw.phonetic ? normalizePhonetic(raw.phonetic) || raw.phonetic : '',
        phoneticUK: raw.phoneticUK
          ? normalizePhonetic(raw.phoneticUK) || raw.phoneticUK
          : '',
        phoneticUS: raw.phoneticUS
          ? normalizePhonetic(raw.phoneticUS) || raw.phoneticUS
          : '',
      };
      const next = applyTextbookOverride(
        String(row.word ?? ''),
        cleaned.phonetic,
        cleaned.phoneticUK,
        cleaned.phoneticUS
      );
      if (
        next.phonetic !== raw.phonetic ||
        next.phoneticUK !== raw.phoneticUK ||
        next.phoneticUS !== raw.phoneticUS
      ) {
        dbRun(
          `UPDATE ${table} SET phonetic = ?, phonetic_uk = ?, phonetic_us = ? WHERE id = ?`,
          [next.phonetic, next.phoneticUK, next.phoneticUS, row.id]
        );
        changed += 1;
      }
    }
  }
  if (changed > 0) {
    console.log(`[PhoneticMigration] 已把 ${changed} 条音标统一为教材写法`);
  }
}

/** 清洗音标格式：去掉可省略音括号，统一为教材写法，并用 / / 包裹 */
function normalizePhonetic(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  // ə(r) 这类括号表示可省略音，对中小学生显示时直接去掉
  cleaned = cleaned.replace(/[（(][^）)]*[）)]/g, '');
  // 去掉首尾的方括号或斜杠，再统一加 /
  cleaned = cleaned.replace(/^[\[\/]+|[\]\/]+$/g, '').trim();
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  cleaned = toTextbookPhonetic(cleaned);
  // FreeDict 偶尔返回 "-mɪnt" 这种残缺音标，不能当成完整音标
  if (!cleaned || cleaned.startsWith('-') || cleaned.endsWith('-')) return '';
  return `/${cleaned}/`;
}

/** 校验音标是否合法 IPA */
function isValidPhonetic(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const stripped = raw.replace(/^[\[\/]+|[\]\/]+$/g, '').trim();
  if (stripped.length < 2) return false;
  // 音标里不应出现汉字、数字或全角标点
  if (/[一-龥0-9]/.test(stripped)) return false;
  // 至少要有一个元音/字母，排除纯符号噪声
  if (!VOWEL_OR_LETTER.test(stripped)) return false;
  // 残缺音标（如 FreeDict 的 "-mɪnt"）视为无效，触发其他数据源补全
  if (stripped.startsWith('-') || stripped.endsWith('-')) return false;
  return IPA_CHARS.test(stripped);
}

// ── 音标数据源 ──

/** 归一化词条拼写，用于确认数据源返回的确实是查询词，避免错词音标 */
function normalizeWordKey(value: unknown): string {
  return String(value || '').toLowerCase().replace(/[^a-z]/g, '');
}

/** 音标源统一返回结构：phonetic 为展示兜底，uk/us 用于区分英美发音 */
interface PhoneticCandidates {
  phonetic: string;
  phoneticUK: string;
  phoneticUS: string;
  source: string;
}

const EMPTY_PHONETIC: PhoneticCandidates = { phonetic: '', phoneticUK: '', phoneticUS: '', source: '' };

/**
 * 从 Free Dictionary API 获取音标（优先英式）
 */
async function fetchPhoneticFromFreeDict(word: string): Promise<PhoneticCandidates> {
  try {
    const response = await fetchWithRetry(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`
    );
    const data = response.data;
    if (!Array.isArray(data) || data.length === 0) return { ...EMPTY_PHONETIC };

    const entry = data[0];
    // 返回词条必须与查询词一致，否则可能是近似词/词形变化，音标不可信
    if (normalizeWordKey(entry?.word) !== normalizeWordKey(word)) {
      return { ...EMPTY_PHONETIC };
    }

    const phonetics: any[] = Array.isArray(entry.phonetics) ? entry.phonetics : [];
    const pickByAudio = (marker: string) =>
      normalizePhonetic(
        phonetics.find(
          (p: any) => p?.text && typeof p.audio === 'string' && p.audio.includes(marker)
        )?.text || ''
      );
    const phoneticUK = pickByAudio('-uk');
    const phoneticUS = pickByAudio('-us');
    const anyPhonetic = normalizePhonetic(
      (typeof entry.phonetic === 'string' && entry.phonetic) ||
        (phonetics.find((p: any) => p?.text)?.text as string) ||
        ''
    );

    const phonetic = phoneticUK || anyPhonetic;
    if (!phonetic && !phoneticUK && !phoneticUS) return { ...EMPTY_PHONETIC };
    return { phonetic, phoneticUK, phoneticUS, source: phoneticUK ? 'FreeDict(UK)' : 'FreeDict' };
  } catch {
    return { ...EMPTY_PHONETIC };
  }
}

// 有道 trs 深度遍历（同之前）
function extractTrsTexts(trs: any[]): string[] {
  const results: string[] = [];
  const seen = new Set<string>();

  function walk(node: any) {
    if (!node || results.length >= 5) return;
    if (typeof node === 'string' && /[\u4e00-\u9fa5]/.test(node)) {
      const clean = node.replace(/\s+/g, ' ').trim();
      if (clean && !seen.has(clean)) { seen.add(clean); results.push(clean); }
      return;
    }
    if (Array.isArray(node)) { for (const item of node) walk(item); }
    else if (typeof node === 'object') {
      if (node.l) walk(node.l);
      if (node.i) walk(node.i);
      if (node.tr) walk(node.tr);
    }
  }
  walk(trs);
  return results.slice(0, 5);
}

/**
 * 从有道词典获取音标和中译
 */
async function fetchFromYoudao(
  word: string
): Promise<PhoneticCandidates & { translation: string }> {
  try {
    const response = await fetchWithRetry('https://dict.youdao.com/jsonapi', {
      params: { jsonversion: 2, client: 'mobile', q: word },
    });
    const data = response.data;
    let phonetic = '';
    let phoneticUK = '';
    let phoneticUS = '';
    let translation = '';

    // 音标：有道实际把音标放在 ec.word[0].ukphone / usphone，symbol.ph_en 多数情况为空
    const ecWord = data.ec?.word?.[0];
    // 有道会为近似拼写返回纠正后的词条；词条与查询词不一致时不采用其音标，
    // 避免把别的单词的读音挂到当前词上。
    const returnPhrase = ecWord?.['return-phrase'];
    const phraseText =
      typeof returnPhrase === 'string'
        ? returnPhrase
        : String(returnPhrase?.l?.i ?? '');
    if (phraseText && normalizeWordKey(phraseText) !== normalizeWordKey(word)) {
      return { ...EMPTY_PHONETIC, translation: '' };
    }
    if (ecWord?.ukphone) phoneticUK = normalizePhonetic(ecWord.ukphone);
    if (ecWord?.usphone) phoneticUS = normalizePhonetic(ecWord.usphone);
    phonetic = phoneticUK || phoneticUS;

    // 兼容旧版返回结构
    if (!phonetic && data.symbol) {
      if (data.symbol.ph_en) {
        phoneticUK = normalizePhonetic(data.symbol.ph_en);
        phonetic = phoneticUK;
      } else if (data.symbol.ph_am) {
        phoneticUS = normalizePhonetic(data.symbol.ph_am);
        phonetic = phoneticUS;
      }
    }

    // 中译
    if (ecWord?.trs) {
      const texts = extractTrsTexts(ecWord.trs);
      if (texts.length > 0) translation = texts.join('；');
    }
    if (!translation && data.fanyi?.tran) {
      const t = data.fanyi.tran;
      if (typeof t === 'string' && /[\u4e00-\u9fa5]/.test(t)) translation = t;
    }

    return { phonetic, phoneticUK, phoneticUS, translation, source: phonetic ? 'Youdao' : '' };
  } catch {
    return { ...EMPTY_PHONETIC, translation: '' };
  }
}

/**
 * 从剑桥词典获取音标（HTML 爬取）
 */
async function fetchPhoneticFromCambridge(word: string): Promise<PhoneticCandidates> {
  try {
    // 多词词组在剑桥使用连字符路径：in-front-of
    const slug = encodeURIComponent(word).replace(/%20/g, '-');
    const response = await fetchWithRetry(
      `https://dictionary.cambridge.org/dictionary/english/${slug}`,
      { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } }
    );
    let html = typeof response.data === 'string' ? response.data : '';
    if (!html) return { ...EMPTY_PHONETIC };

    // 页面底部 “Word of the Day / 推荐词条” 区块同样带 ipa，但属于别的词条。
    // 曾经因此把当日推荐词（如 amplify）的音标错误返回给 “in front of” 等词组。
    const wotdIndex = html.search(/Word of the Day/);
    if (wotdIndex > 0) html = html.slice(0, wotdIndex);

    // 只解析 h1 之后的词条正文，并确认 h1 包含查询词，防止跳转到近似词条
    const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
    if (!h1Match || h1Match.index === undefined) return { ...EMPTY_PHONETIC };
    const h1Text = h1Match[1].replace(/<[^>]+>/g, ' ');
    if (!normalizeWordKey(h1Text).includes(normalizeWordKey(word))) {
      return { ...EMPTY_PHONETIC };
    }
    const entryHtml = html.slice(h1Match.index);

    // 英式音标 class: ipa dipa lpr-2 lpl-1, 美式: ipa dipa lpr-1 lpl-1
    const ukMatch = entryHtml.match(/<span class="[^"]*ipa[^"]*lpr-2[^"]*">([^<]+)<\/span>/);
    const usMatch = entryHtml.match(/<span class="[^"]*ipa[^"]*lpr-1[^"]*">([^<]+)<\/span>/);
    const anyMatch = entryHtml.match(/<span class="[^"]*ipa[^"]*">([^<]+)<\/span>/);
    // 剑桥用 “·” 分词音节，替换为点号以通过音标字符校验
    const clean = (value?: string) => (value ? normalizePhonetic(value.replace(/·/g, '.')) : '');
    const phoneticUK = clean(ukMatch?.[1]);
    const phoneticUS = clean(usMatch?.[1]);
    const phonetic = phoneticUK || phoneticUS || clean(anyMatch?.[1]);
    if (!phonetic && !phoneticUK && !phoneticUS) return { ...EMPTY_PHONETIC };
    return { phonetic, phoneticUK, phoneticUS, source: 'Cambridge' };
  } catch {
    return { ...EMPTY_PHONETIC };
  }
}

// ── 音标获取：并行竞速 + 英式优先 ──

/**
 * 并行请求 FreeDict / 有道 / 剑桥，取第一个合法结果。
 * 英式音标优先，非英式也接受但降级标记。
 */
async function fetchPhoneticParallel(word: string): Promise<PhoneticCandidates> {
  // 并行启动三个源
  const freeDictP = fetchPhoneticFromFreeDict(word);
  const youdaoP = fetchFromYoudao(word);
  const cambridgeP = fetchPhoneticFromCambridge(word);

  // 按可靠性排序收集
  const results = await Promise.allSettled([freeDictP, youdaoP, cambridgeP]);
  const valid: PhoneticCandidates[] = [];

  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    const value = r.value;
    const cleaned: PhoneticCandidates = {
      phonetic: value.phonetic && isValidPhonetic(value.phonetic) ? value.phonetic : '',
      phoneticUK: value.phoneticUK && isValidPhonetic(value.phoneticUK) ? value.phoneticUK : '',
      phoneticUS: value.phoneticUS && isValidPhonetic(value.phoneticUS) ? value.phoneticUS : '',
      source: value.source,
    };
    if (cleaned.phonetic || cleaned.phoneticUK || cleaned.phoneticUS) valid.push(cleaned);
  }

  if (valid.length === 0) return { ...EMPTY_PHONETIC };

  // 优先选英式来源；剑桥依赖页面抓取，结构易变，仅作为最后兜底
  const ukPreferred = valid.find((v) => v.source.includes('UK'));
  const chosen = ukPreferred ?? valid.find((v) => v.source !== 'Cambridge') ?? valid[0];
  // 英美音标各取第一个合法值（valid 已按 FreeDict → 有道 → 剑桥排序）
  const pick = (field: 'phoneticUK' | 'phoneticUS') =>
    valid.map((v) => v[field]).find((value) => Boolean(value)) || '';

  return {
    phonetic: chosen.phonetic || pick('phoneticUK') || pick('phoneticUS'),
    phoneticUK: pick('phoneticUK'),
    phoneticUS: pick('phoneticUS'),
    source: chosen.source,
  };
}

// ── 音标懒补 ──

/** 正在后台补查英美音标的单词，避免同一请求重复触发 */
const accentEnrichPending = new Set<string>();

/**
 * 旧缓存只有一条 phonetic 时，后台补查英/美音标并回写。
 * 不阻塞当前请求；最多 3 个并发，失败下次访问再试。
 */
function enrichAccentsInBackground(word: string) {
  // 缓存键保留大小写，与查询/回写保持一致
  const key = word.trim();
  if (!key || key.includes(' ')) return;
  if (accentEnrichPending.has(key) || accentEnrichPending.size >= 3) return;
  accentEnrichPending.add(key);
  void fetchPhoneticParallel(key)
    .then((result) => {
      const final = applyTextbookOverride(key, result.phonetic, result.phoneticUK, result.phoneticUS);
      if (!final.phoneticUK && !final.phoneticUS) return;
      dbRun(
        `UPDATE word_info SET
           phonetic_uk = CASE WHEN ? != '' THEN ? ELSE phonetic_uk END,
           phonetic_us = CASE WHEN ? != '' THEN ? ELSE phonetic_us END,
           updated_at = datetime('now', 'localtime')
         WHERE word = ?`,
        [final.phoneticUK, final.phoneticUK, final.phoneticUS, final.phoneticUS, key]
      );
    })
    .catch(() => {
      // 后台补查失败不影响正常请求
    })
    .finally(() => accentEnrichPending.delete(key));
}

/**
 * 启动后分批补齐旧缓存缺失的英美音标（2 路并发，失败跳过，不影响正常请求）。
 * 老版本只缓存了一条 phonetic，导致生词本里已有单词无法显示发音切换。
 */
async function backfillMissingAccents() {
  const rows = dbQueryAll(
    `SELECT word FROM word_info
     WHERE phonetic != '' AND word NOT LIKE '% %'
       AND COALESCE(phonetic_uk, '') = '' AND COALESCE(phonetic_us, '') = ''`
  );
  const queue = rows.map((row: any) => String(row.word));
  if (queue.length === 0) return;
  console.log(`[AccentBackfill] 开始补齐 ${queue.length} 个旧词条的英美音标`);

  const worker = async () => {
    while (queue.length > 0) {
      const word = queue.shift();
      if (!word) break;
      if (accentEnrichPending.has(word)) continue;
      accentEnrichPending.add(word);
      try {
        const result = await fetchPhoneticParallel(word);
        const final = applyTextbookOverride(word, result.phonetic, result.phoneticUK, result.phoneticUS);
        if (final.phoneticUK || final.phoneticUS) {
          dbRun(
            `UPDATE word_info SET
               phonetic_uk = CASE WHEN ? != '' THEN ? ELSE phonetic_uk END,
               phonetic_us = CASE WHEN ? != '' THEN ? ELSE phonetic_us END,
               updated_at = datetime('now', 'localtime')
             WHERE word = ?`,
            [final.phoneticUK, final.phoneticUK, final.phoneticUS, final.phoneticUS, word]
          );
        }
      } catch {
        // 单个词失败不影响后续
      } finally {
        accentEnrichPending.delete(word);
      }
    }
  };

  await Promise.all([worker(), worker()]);
  console.log('[AccentBackfill] 完成');
}

// ── 中译 ──

async function translateWithBaidu(word: string): Promise<string> {
  try {
    const accessToken = await getBaiduAccessToken();
    const response = await axios.post(
      'https://aip.baidubce.com/rpc/2.0/mt/texttrans/v1',
      { q: word, from: 'en', to: 'zh' },
      { params: { access_token: accessToken }, timeout: REQUEST_TIMEOUT }
    );
    const data = response.data;
    if (data?.result?.trans_result?.length > 0) {
      return data.result.trans_result[0].dst || '';
    }
    return '';
  } catch {
    return '';
  }
}

function hasChinese(text: string): boolean {
  return /[\u4e00-\u9fa5\u3000-\u303F\uFF00-\uFFEF\u3400-\u4DBF]/.test(text);
}

/**
 * 把词典返回的长释义压缩成适合中小学生的 1~2 个核心义项。
 * 例：ability 的 "n. 能力，能够；才能，技能，本领" → "能力；才能"
 */
function simplifyTranslation(raw: string): string {
  if (!raw) return "";
  let text = raw.trim();

  // 去掉词性前缀（n. / v. / adj. 等，可能连续出现）
  text = text.replace(/^(?:(?:n|v|vt|vi|adj|adv|prep|pron|conj|num|art|int|aux|abbr)\.\s*)+/i, "");
  // 去掉括号补充说明，如（某事）、(尤指)
  text = text.replace(/[（(][^）)]*[）)]/g, "");

  const senses: string[] = [];
  const hasHan = (value: string) => /[一-龥]/.test(value);
  const isExplanatory = (value: string) =>
    /^(指|表示|意思是|用于|形容|例如|即)/.test(value) || [...value].length > 12;

  const pushSense = (value: string) => {
    const sense = value
      .split(/[：:]/)[0]
      .trim()
      .replace(/^[.\s]+|[.\s]+$/g, "");
    if (!sense || !hasHan(sense) || isExplanatory(sense) || senses.includes(sense)) return;
    senses.push(sense);
  };

  const groups = text.split(/[；;]/).map((item) => item.trim()).filter(Boolean);

  if (groups.length <= 1) {
    // 只有一组时（如 "回想，记得，记起…"），取前两个小义项
    for (const part of (groups[0] ?? "").split(/[，,、]/)) {
      pushSense(part);
      if (senses.length >= 2) break;
    }
  } else {
    // 多个大义项时，每个大义项只取第一个核心词
    for (const group of groups) {
      pushSense(group.split(/[，,、]/)[0]);
      if (senses.length >= 2) break;
    }
  }

  if (senses.length === 0) {
    const fallback = text.split(/[；;，,、：:]/)[0].trim();
    return fallback && hasHan(fallback) ? [...fallback].slice(0, 16).join("") : "";
  }

  return senses.join("；");
}

/** 获取中译：百度 → 有道，并统一压缩为适合中小学生的释义 */
async function fetchTranslation(word: string): Promise<string> {
  // 含大写的词（China/March/Polish）大小写会改变词义，机器翻译不区分，
  // 优先用区分大小写的词典释义
  const youdaoFirst = word !== word.toLowerCase() ? await fetchFromYoudao(word) : null;
  if (youdaoFirst?.translation && hasChinese(youdaoFirst.translation)) {
    return (
      simplifyTranslation(youdaoFirst.translation) ||
      [...youdaoFirst.translation].slice(0, 20).join("")
    );
  }

  const baiduTrans = await translateWithBaidu(word);
  if (baiduTrans && hasChinese(baiduTrans)) {
    return simplifyTranslation(baiduTrans) || [...baiduTrans].slice(0, 20).join("");
  }

  const youdaoResult = youdaoFirst ?? (await fetchFromYoudao(word));
  if (youdaoResult.translation && hasChinese(youdaoResult.translation)) {
    return (
      simplifyTranslation(youdaoResult.translation) ||
      [...youdaoResult.translation].slice(0, 20).join("")
    );
  }

  return '';
}

const wordDictionary: Record<string, { phonetic: string; translation: string }> = {
  'ability': { phonetic: '/əˈbɪləti/', translation: '能力；才干' },
  'across': { phonetic: '/əˈkrɒs/', translation: '穿过；横跨；在对面' },
  'am': { phonetic: '/æm/', translation: '是；我' },
  'are': { phonetic: '/ɑː(r)/', translation: '是；在' },
  'be': { phonetic: '/biː/', translation: '是；成为' },
  'best': { phonetic: '/best/', translation: '最好的；最佳' },
  'because': { phonetic: '/bɪˈkɒz/', translation: '因为' },
  'because of': { phonetic: '/bɪˈkɒz ɒv/', translation: '因为；由于' },
  'book': { phonetic: '/bʊk/', translation: '书；书籍；预订' },
  'cancer': { phonetic: '/ˈkænsə(r)/', translation: '癌症；癌' },
  'close': { phonetic: '/kləʊz/', translation: '关闭；接近；亲密的' },
  'come': { phonetic: '/kʌm/', translation: '来；来到' },
  'day': { phonetic: '/deɪ/', translation: '天；日子；白天' },
  'dear': { phonetic: '/dɪə(r)/', translation: '亲爱的；昂贵的' },
  'do': { phonetic: '/duː/', translation: '做；干；行动' },
  'down': { phonetic: '/daʊn/', translation: '向下；在下面' },
  'dish': { phonetic: '/dɪʃ/', translation: '盘子；碟子；菜肴' },
  'each': { phonetic: '/iːtʃ/', translation: '每个；各自' },
  'early': { phonetic: '/ˈɜːli/', translation: '早的；提早' },
  'everyone': { phonetic: '/ˈevriwʌn/', translation: '每个人；人人' },
  'everybody': { phonetic: '/ˈevribɒdi/', translation: '每个人；人人' },
  'fail': { phonetic: '/feɪl/', translation: '失败；不及格' },
  'far': { phonetic: '/fɑː(r)/', translation: '远的；遥远的' },
  'feed': { phonetic: '/fiːd/', translation: '喂养；饲养；饲料' },
  'floor': { phonetic: '/flɔː(r)/', translation: '地板；楼层' },
  'friend': { phonetic: '/frend/', translation: '朋友' },
  'from': { phonetic: '/frɒm/', translation: '从；来自' },
  'good': { phonetic: '/ɡʊd/', translation: '好的；良好的' },
  'goodbye': { phonetic: '/ˌɡʊdˈbaɪ/', translation: '再见' },
  'give': { phonetic: '/ɡɪv/', translation: '给；给予；赠送' },
  'give up': { phonetic: '/ɡɪv ʌp/', translation: '放弃；认输' },
  'great': { phonetic: '/ɡreɪt/', translation: '伟大的；极好的' },
  'hard': { phonetic: '/hɑːd/', translation: '硬的；困难的；努力地' },
  'happy': { phonetic: '/ˈhæpi/', translation: '快乐的；幸福的' },
  'have': { phonetic: '/hæv/', translation: '有；拥有' },
  'hello': { phonetic: '/həˈləʊ/', translation: '你好；喂' },
  'help': { phonetic: '/help/', translation: '帮助；援助' },
  'hi': { phonetic: '/haɪ/', translation: '嗨；你好' },
  'high': { phonetic: '/haɪ/', translation: '高的；高度' },
  'hope': { phonetic: '/həʊp/', translation: '希望；期望' },
  'ill': { phonetic: '/ɪl/', translation: '生病的；坏的' },
  'in': { phonetic: '/ɪn/', translation: '在...里面；进入' },
  'is': { phonetic: '/ɪz/', translation: '是' },
  'jump': { phonetic: '/dʒʌmp/', translation: '跳；跳跃' },
  'keep': { phonetic: '/kiːp/', translation: '保持；保留；继续' },
  'kind': { phonetic: '/kaɪnd/', translation: '和蔼的；种类' },
  'know': { phonetic: '/nəʊ/', translation: '知道；了解' },
  'let': { phonetic: '/let/', translation: '让；允许' },
  'lose': { phonetic: '/luːz/', translation: '失去；丢失；输' },
  'love': { phonetic: '/lʌv/', translation: '爱；热爱' },
  'make': { phonetic: '/meɪk/', translation: '做；制造；使' },
  'me': { phonetic: '/miː/', translation: '我（宾格）' },
  'money': { phonetic: '/ˈmʌni/', translation: '钱；货币' },
  'month': { phonetic: '/mʌnθ/', translation: '月；月份' },
  'more': { phonetic: '/mɔː(r)/', translation: '更多的；更多' },
  'much': { phonetic: '/mʌtʃ/', translation: '许多；大量' },
  'never': { phonetic: '/ˈnevə(r)/', translation: '从不；永不' },
  'nice': { phonetic: '/naɪs/', translation: '美好的；友好的' },
  'not': { phonetic: '/nɒt/', translation: '不；没有' },
  'now': { phonetic: '/naʊ/', translation: '现在；此刻' },
  'of': { phonetic: '/ɒv/', translation: '属于；关于' },
  'on': { phonetic: '/ɒn/', translation: '在...上面；关于' },
  'one': { phonetic: '/wʌn/', translation: '一；一个' },
  'or': { phonetic: '/ɔː(r)/', translation: '或者；还是' },
  'our': { phonetic: '/ˈaʊə(r)/', translation: '我们的' },
  'out': { phonetic: '/aʊt/', translation: '向外；出去' },
  'over': { phonetic: '/ˈəʊvə(r)/', translation: '在...上面；超过' },
  'ping-pong': { phonetic: '/ˈpɪŋ pɒŋ/', translation: '乒乓球' },
  'player': { phonetic: '/ˈpleɪə(r)/', translation: '运动员；选手；播放器' },
  'play': { phonetic: '/pleɪ/', translation: '玩；演奏；扮演' },
  'please': { phonetic: '/pliːz/', translation: '请；使高兴' },
  'really': { phonetic: '/ˈriːəli/', translation: '真正地；确实' },
  'remember': { phonetic: '/rɪˈmembə(r)/', translation: '记住；回忆' },
  'rubbish': { phonetic: '/ˈrʌbɪʃ/', translation: '垃圾；废话' },
  'run': { phonetic: '/rʌn/', translation: '跑；跑步；运行' },
  'say': { phonetic: '/seɪ/', translation: '说；讲' },
  'see': { phonetic: '/siː/', translation: '看见；看到' },
  'she': { phonetic: '/ʃiː/', translation: '她' },
  'so': { phonetic: '/səʊ/', translation: '如此；所以' },
  'sport': { phonetic: '/spɔːt/', translation: '运动；体育' },
  'star': { phonetic: '/stɑː(r)/', translation: '星星；明星' },
  'sweep': { phonetic: '/swiːp/', translation: '扫；打扫' },
  'take': { phonetic: '/teɪk/', translation: '拿；取；花费' },
  'thank': { phonetic: '/θæŋk/', translation: '感谢；谢谢' },
  'that': { phonetic: '/ðæt/', translation: '那；那个' },
  'the': { phonetic: '/ðə/', translation: '这；那' },
  'then': { phonetic: '/ðen/', translation: '然后；那时' },
  'there': { phonetic: '/ðeə(r)/', translation: '那里；在那里' },
  'they': { phonetic: '/ðeɪ/', translation: '他们；她们；它们' },
  'think': { phonetic: '/θɪŋk/', translation: '思考；认为' },
  'this': { phonetic: '/ðɪs/', translation: '这；这个' },
  'time': { phonetic: '/taɪm/', translation: '时间；时刻' },
  'to': { phonetic: '/tuː/', translation: '到；向；去' },
  'too': { phonetic: '/tuː/', translation: '也；太；很' },
  'try': { phonetic: '/traɪ/', translation: '尝试；努力' },
  'try your best': { phonetic: '/traɪ jɔː(r) best/', translation: '尽你最大努力' },
  'unit': { phonetic: '/ˈjuːnɪt/', translation: '单位；单元' },
  'up': { phonetic: '/ʌp/', translation: '向上；朝上' },
  'us': { phonetic: '/ʌs/', translation: '我们（宾格）' },
  'very': { phonetic: '/ˈveri/', translation: '非常；很' },
  'volleyball': { phonetic: '/ˈvɒlibɔːl/', translation: '排球' },
  'wash': { phonetic: '/wɒʃ/', translation: '洗；洗涤' },
  'we': { phonetic: '/wiː/', translation: '我们' },
  'well': { phonetic: '/wel/', translation: '好；很好；井' },
  'what': { phonetic: '/wɒt/', translation: '什么' },
  'when': { phonetic: '/wen/', translation: '什么时候；当...时' },
  'where': { phonetic: '/weə(r)/', translation: '哪里；在哪里' },
  'who': { phonetic: '/huː/', translation: '谁' },
  'why': { phonetic: '/waɪ/', translation: '为什么' },
  'with': { phonetic: '/wɪð/', translation: '和；与；带有' },
  'year': { phonetic: '/jɪə(r)/', translation: '年；年份' },
  'you': { phonetic: '/juː/', translation: '你；你们' },
  'your': { phonetic: '/jɔː(r)/', translation: '你的；你们的' },
  'stand': { phonetic: '/stænd/', translation: '站立；站着' },
  'stand up': { phonetic: '/stænd ʌp/', translation: '站起来；起立' },
  'sit': { phonetic: '/sɪt/', translation: '坐；坐下' },
  'sit down': { phonetic: '/sɪt daʊn/', translation: '坐下' },
  "let's": { phonetic: '/lets/', translation: '让我们' },
  'let us': { phonetic: '/let ʌs/', translation: '让我们' },
  'look': { phonetic: '/lʊk/', translation: '看；瞧' },
  'look at': { phonetic: '/lʊk æt/', translation: '看；查看' },
  'look for': { phonetic: '/lʊk fɔː(r)/', translation: '寻找；查找' },
  'put': { phonetic: '/pʊt/', translation: '放；放置' },
  'put on': { phonetic: '/pʊt ɒn/', translation: '穿上；戴上' },
  'put down': { phonetic: '/pʊt daʊn/', translation: '放下；记下' },
  'get': { phonetic: '/ɡet/', translation: '得到；获取' },
  'get up': { phonetic: '/ɡet ʌp/', translation: '起床；站起来' },
  'get down': { phonetic: '/ɡet daʊn/', translation: '下来；落下' },
  'go': { phonetic: '/ɡəʊ/', translation: '去；走' },
  'go to': { phonetic: '/ɡəʊ tuː/', translation: '去；前往' },
  'go away': { phonetic: '/ɡəʊ əˈweɪ/', translation: '走开；离开' },
  'come in': { phonetic: '/kʌm ɪn/', translation: '进来；进入' },
  'come on': { phonetic: '/kʌm ɒn/', translation: '来吧；加油' },
  'come out': { phonetic: '/kʌm aʊt/', translation: '出来；出版' },
  'take off': { phonetic: '/teɪk ɒf/', translation: '脱下；起飞' },
  'take care': { phonetic: '/teɪk keə(r)/', translation: '小心；保重' },
  'take care of': { phonetic: '/teɪk keə(r) ɒv/', translation: '照顾；照料' },
  'give back': { phonetic: '/ɡɪv bæk/', translation: '归还；送回' },
  'turn on': { phonetic: '/tɜːn ɒn/', translation: '打开；开启' },
  'turn off': { phonetic: '/tɜːn ɒf/', translation: '关闭；关掉' },
  'turn up': { phonetic: '/tɜːn ʌp/', translation: '调高；出现' },
  'turn down': { phonetic: '/tɜːn daʊn/', translation: '调低；拒绝' },
  'pick up': { phonetic: '/pɪk ʌp/', translation: '捡起；接载' },
  'put away': { phonetic: '/pʊt əˈweɪ/', translation: '收好；放好' },
  'wash up': { phonetic: '/wɒʃ ʌp/', translation: '洗碗；洗脸' },
  'clean up': { phonetic: '/kliːn ʌp/', translation: '打扫；清理' },
  'write down': { phonetic: '/raɪt daʊn/', translation: '写下；记下' },
  'listen to': { phonetic: '/ˈlɪsn tuː/', translation: '听；倾听' },
  'talk about': { phonetic: '/tɔːk əˈbaʊt/', translation: '谈论；讨论' },
  'think about': { phonetic: '/θɪŋk əˈbaʊt/', translation: '思考；考虑' },
  'speak to': { phonetic: '/spiːk tuː/', translation: '和...说话' },
  'wait for': { phonetic: '/weɪt fɔː(r)/', translation: '等待；等候' },
  'call on': { phonetic: '/kɔːl ɒn/', translation: '拜访；号召' },
  'work on': { phonetic: '/wɜːk ɒn/', translation: '从事；致力于' },
  'carry on': { phonetic: '/ˈkæri ɒn/', translation: '继续；进行' },
  'look forward to': { phonetic: '/lʊk ˈfɔːwəd tuː/', translation: '期待；盼望' },
  'pay attention to': { phonetic: '/peɪ əˈtenʃn tuː/', translation: '注意；留意' },
  'make sure': { phonetic: '/meɪk ʃʊə(r)/', translation: '确保；保证' },
  'make sense': { phonetic: '/meɪk sens/', translation: '有意义；讲得通' },
  'keep on': { phonetic: '/kiːp ɒn/', translation: '继续；持续' },
  'keep up': { phonetic: '/kiːp ʌp/', translation: '保持；跟上' },
  'catch up': { phonetic: '/kætʃ ʌp/', translation: '赶上；追上' },
  'run away': { phonetic: '/rʌn əˈweɪ/', translation: '逃跑；跑开' },
};

async function getWordInfo(
  word: string
): Promise<{ phonetic: string; phoneticUK: string; phoneticUS: string; translation: string }> {
  const lowerWord = word.toLowerCase();

  // 单复数被拼成的假词组（apple apples / apple pl. apples）不应进入词典缓存
  if (isNoisePhrase(lowerWord)) {
    return { phonetic: '', phoneticUK: '', phoneticUS: '', translation: '' };
  }

  // 1. 硬编码词典（最快路径）：只存单条音标，无法区分英美。
  // 词典键全为小写，只有全小写词才可命中，避免把 china（瓷器）当成 China（中国）。
  const dictEntry = word === lowerWord ? wordDictionary[lowerWord] : undefined;
  if (dictEntry) {
    // 硬编码词表里大量英式 "(r)" 写法，统一按 normalize 规则清洗
    const dictPhonetic = normalizePhonetic(dictEntry.phonetic) || dictEntry.phonetic;
    const dictOverride = applyTextbookOverride(lowerWord, dictPhonetic, '', '');
    return {
      phonetic: dictOverride.phonetic,
      phoneticUK: dictOverride.phoneticUK,
      phoneticUS: dictOverride.phoneticUS,
      translation: simplifyTranslation(dictEntry.translation) || dictEntry.translation,
    };
  }

  const isPhrase = word.includes(' ');
  let phonetic = '';
  let phoneticUK = '';
  let phoneticUS = '';
  let translation = '';

  // 2. 并行获取音标和翻译（音标三源竞速，翻译双源兜底）
  const [phoneticResult, translationResult] = await Promise.all([
    fetchPhoneticParallel(word).catch(() => ({ ...EMPTY_PHONETIC })),
    fetchTranslation(word).catch(() => ''),
  ]);

  phonetic = phoneticResult.phonetic;
  phoneticUK = phoneticResult.phoneticUK;
  phoneticUS = phoneticResult.phoneticUS;
  translation = translationResult;

  // 3. 音标校验：如果返回的音标不合法，清空
  if (phonetic && !isValidPhonetic(phonetic)) {
    console.warn(`[PhoneticValidation] "${word}" got invalid phonetic: "${phonetic}", discarding`);
    phonetic = '';
  }
  if (phoneticUK && !isValidPhonetic(phoneticUK)) phoneticUK = '';
  if (phoneticUS && !isValidPhonetic(phoneticUS)) phoneticUS = '';

  // 4. 词组处理：如果没有音标，逐词拼接（英美音标也按组成词拼接）
  if (!phonetic && isPhrase) {
    const words = word.split(/\s+/);

    type Part = { any: string; uk: string; us: string };
    // 组成词同样先统一为教材写法，再拼成词组音标
    const strip = (value: string) => normalizePhonetic(value).replace(/[\/\[\]]/g, '').trim();

    // 对每个组成词并行查音标
    const wordPromises = words.map(async (w): Promise<Part> => {
      const lowerW = w.toLowerCase();
      // 硬编码词典只有小写词条；音标本身不分大小写含义，借用无妨
      if (wordDictionary[lowerW]) {
        const clean = strip(wordDictionary[lowerW].phonetic);
        return { any: clean, uk: '', us: '' };
      }
      // 其次查 word_info 缓存，避免对同一组成词反复请求网络
      // 优先精确匹配原词形，兼容旧缓存（全小写）时再回退小写键
      const cached =
        dbQueryAll(
          'SELECT phonetic, phonetic_uk, phonetic_us FROM word_info WHERE word = ?',
          [w]
        )[0] ||
        (w !== lowerW
          ? dbQueryAll(
              'SELECT phonetic, phonetic_uk, phonetic_us FROM word_info WHERE word = ?',
              [lowerW]
            )[0]
          : undefined);
      if (cached?.phonetic && isValidPhonetic(cached.phonetic)) {
        return {
          any: strip(cached.phonetic),
          uk: cached.phonetic_uk && isValidPhonetic(cached.phonetic_uk) ? strip(cached.phonetic_uk) : '',
          us: cached.phonetic_us && isValidPhonetic(cached.phonetic_us) ? strip(cached.phonetic_us) : '',
        };
      }
      const result = await fetchPhoneticParallel(w);
      return {
        any: result.phonetic ? strip(result.phonetic) : '',
        uk: result.phoneticUK ? strip(result.phoneticUK) : '',
        us: result.phoneticUS ? strip(result.phoneticUS) : '',
      };
    });

    const parts = await Promise.all(wordPromises);
    const anyParts = parts.map((p) => p.any).filter(Boolean);
    if (anyParts.length > 0) {
      phonetic = `/${anyParts.join(' ')}/`;
      // 所有组成词都有对应口音音标时才拼接，避免缺词导致音标不完整
      if (parts.every((p) => p.uk)) phoneticUK = `/${parts.map((p) => p.uk).join(' ')}/`;
      if (parts.every((p) => p.us)) phoneticUS = `/${parts.map((p) => p.us).join(' ')}/`;
    }
  }

  // 5. 词组翻译后备：用组成词中第一个已知词的解释（词库全小写，大写词不借用）
  if (!translation && isPhrase) {
    for (const w of word.split(/\s+/)) {
      const dict = w === w.toLowerCase() ? wordDictionary[w] : undefined;
      if (dict) {
        translation = dict.translation;
        break;
      }
    }
  }

  // 6. 最终校验：确保返回的是干净数据
  if (phonetic && !isValidPhonetic(phonetic)) {
    console.warn(`[PhoneticValidation:FINAL] "${word}" phonetic invalid: "${phonetic}"`);
    phonetic = '';
  }
  if (phoneticUK && !isValidPhonetic(phoneticUK)) phoneticUK = '';
  if (phoneticUS && !isValidPhonetic(phoneticUS)) phoneticUS = '';

  // 7. 少量数据源错误词按教材写法修正
  return {
    ...applyTextbookOverride(word, phonetic, phoneticUK, phoneticUS),
    translation,
  };
}

app.get('/api/words', async (req, res) => {
  try {
    const rawWords = (req.query.words as string)?.split(',') || [];
    const words = rawWords.map((word) => word.trim()).filter(Boolean);
    if (words.length === 0) {
      return res.json([]);
    }

    const MAX_WORDS = 300;
    if (words.length > MAX_WORDS) {
      return res.status(400).json({
        error: `一次最多查询 ${MAX_WORDS} 个单词，请分批识别`,
        code: 'TOO_MANY_WORDS',
      });
    }

    // 去重但保留首次出现顺序：OCR 结果常有重复词，避免重复查询外部词典。
    const uniqueWords = Array.from(new Set(words));

    type WordInfoResult = {
      word: string;
      phonetic: string;
      phoneticUK: string;
      phoneticUS: string;
      translation: string;
    };

    // 1. 批量读取缓存，避免逐词一次 SQL
    type CacheRow = {
      word: string;
      phonetic: string;
      phonetic_uk: string;
      phonetic_us: string;
      translation: string;
    };
    const cacheRows = new Map<string, CacheRow>();
    const CHUNK = 400;
    for (let i = 0; i < uniqueWords.length; i += CHUNK) {
      const chunk = uniqueWords.slice(i, i + CHUNK);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = dbQueryAll(
        `SELECT word, phonetic, phonetic_uk, phonetic_us, translation FROM word_info WHERE word IN (${placeholders})`,
        chunk
      );
      for (const row of rows) {
        cacheRows.set(String(row.word), row as CacheRow);
      }
    }

    const resolved = new Map<string, WordInfoResult>();

    // 2. 缓存有效的词直接整理；缺失或脏数据收集起来并发查询
    const missing: string[] = [];
    for (const word of uniqueWords) {
      const dbResult = cacheRows.get(word);

      let phonetic = dbResult?.phonetic || '';
      let phoneticUK = dbResult?.phonetic_uk || '';
      let phoneticUS = dbResult?.phonetic_us || '';
      let translation = dbResult?.translation || '';

      // 数据库音标也需要校验：如果存了脏数据（含 "(r)" 等），触发重新查询
      const dbPhoneticValid =
        phonetic && isValidPhonetic(phonetic) && normalizePhonetic(phonetic) === phonetic;
      const dbTranslationValid = translation && hasChinese(translation);

      // 缓存音标可用但缺少英美音标：后台补查一次，不阻塞本次请求
      if (dbPhoneticValid && (!phoneticUK || !phoneticUS)) {
        enrichAccentsInBackground(word);
      }

      if (!dbPhoneticValid || !dbTranslationValid) {
        missing.push(word);
        continue;
      }

      phoneticUK = normalizePhonetic(phoneticUK) || '';
      phoneticUS = normalizePhonetic(phoneticUS) || '';
      // 旧缓存里是完整词典释义，返回前统一压缩，保证老数据立即变短
      const final = applyTextbookOverride(
        word,
        normalizePhonetic(phonetic) || phonetic,
        phoneticUK,
        phoneticUS
      );
      resolved.set(word, {
        word,
        ...final,
        translation: simplifyTranslation(translation) || translation,
      });
    }

    // 3. 未命中的词用有限并发查询（原实现串行，词多时会等几十秒）
    const CONCURRENCY = 5;
    let cursor = 0;
    const workerCount = Math.min(CONCURRENCY, missing.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = cursor++;
        if (index >= missing.length) return;
        const word = missing[index];
        try {
          // 单个词最多等 7 秒：外部词典源故障时不要拖住整批识别结果。
          const info = await Promise.race([
            getWordInfo(word),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 7000)),
          ]);
          if (!info) {
            resolved.set(word, {
              word,
              phonetic: '',
              phoneticUK: '',
              phoneticUS: '',
              translation: '',
            });
            continue;
          }
          const phonetic = info.phonetic;
          let phoneticUK = info.phoneticUK;
          let phoneticUS = info.phoneticUS;
          const translation = info.translation;

          // 回写数据库
          if (phonetic || translation) {
            dbRun(
              `INSERT INTO word_info (word, phonetic, phonetic_uk, phonetic_us, translation)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(word) DO UPDATE SET
                 phonetic = excluded.phonetic,
                 phonetic_uk = CASE WHEN excluded.phonetic_uk != '' THEN excluded.phonetic_uk ELSE word_info.phonetic_uk END,
                 phonetic_us = CASE WHEN excluded.phonetic_us != '' THEN excluded.phonetic_us ELSE word_info.phonetic_us END,
                 translation = excluded.translation,
                 updated_at = datetime('now', 'localtime')`,
              [word, phonetic, phoneticUK, phoneticUS, translation]
            );
          }

          // 英美音标入库前统一清洗/校验
          phoneticUK = normalizePhonetic(phoneticUK) || '';
          phoneticUS = normalizePhonetic(phoneticUS) || '';
          const final = applyTextbookOverride(
            word,
            normalizePhonetic(phonetic) || phonetic,
            phoneticUK,
            phoneticUS
          );
          resolved.set(word, {
            word,
            ...final,
            translation: simplifyTranslation(translation) || translation,
          });
        } catch (error) {
          console.warn(`[words] query failed: ${word}`, error);
          resolved.set(word, {
            word,
            phonetic: '',
            phoneticUK: '',
            phoneticUS: '',
            translation: '',
          });
        }
      }
    });
    await Promise.all(workers);

    // 4. 按原始输入顺序返回，重复词复用同一结果
    res.json(
      words.map(
        (word) =>
          resolved.get(word) ?? {
            word,
            phonetic: '',
            phoneticUK: '',
            phoneticUS: '',
            translation: '',
          }
      )
    );
  } catch (error) {
    console.error('Error fetching words:', error);
    res.status(500).json({ error: 'Failed to fetch words' });
  }
});

app.post('/api/words', async (req, res) => {
  try {
    const wordInfos = req.body as {
      word: string;
      phonetic: string;
      phoneticUK?: string;
      phoneticUS?: string;
      translation: string;
    }[];

    for (const wordInfo of wordInfos) {
      const key = String(wordInfo.word ?? '').trim();
      if (!key) continue;
      const rawPhonetic = String(wordInfo.phonetic ?? '');
      const rawPhoneticUK = String(wordInfo.phoneticUK ?? '');
      const rawPhoneticUS = String(wordInfo.phoneticUS ?? '');
      const final = applyTextbookOverride(
        key,
        normalizePhonetic(rawPhonetic) || rawPhonetic,
        normalizePhonetic(rawPhoneticUK) || '',
        normalizePhonetic(rawPhoneticUS) || ''
      );
      dbRun(
        `INSERT INTO word_info (word, phonetic, phonetic_uk, phonetic_us, translation)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(word) DO UPDATE SET
           phonetic = excluded.phonetic,
           phonetic_uk = CASE WHEN excluded.phonetic_uk != '' THEN excluded.phonetic_uk ELSE word_info.phonetic_uk END,
           phonetic_us = CASE WHEN excluded.phonetic_us != '' THEN excluded.phonetic_us ELSE word_info.phonetic_us END,
           translation = excluded.translation,
           updated_at = datetime('now', 'localtime')`,
        [
          // 保留大小写：China 与 china 是不同词条
          key,
          final.phonetic,
          final.phoneticUK,
          final.phoneticUS,
          wordInfo.translation,
        ]
      );
    }

    res.json({ success: true, count: wordInfos.length });
  } catch (error) {
    console.error('Error saving words:', error);
    res.status(500).json({ error: 'Failed to save words' });
  }
});

app.post('/api/recognition', async (req, res) => {
  try {
    const { imageName, imageSize, status, errorMessage } = req.body;
    // 清洗：去掉单复数被拼在一起的假词组（apple apples），单数/复数本身各自保留
    const words = (Array.isArray(req.body?.words) ? req.body.words : [])
      .map((word: unknown) => String(word).trim())
      .filter((word: string) => word && !isNoisePhrase(word));

    const cid = clientIdOf(res);
    const recordId = dbRun(
      'INSERT INTO recognition_record (owner, image_name, image_size, recognized_words, status, error_message) VALUES (?, ?, ?, ?, ?, ?)',
      [
        cid,
        imageName || '',
        imageSize || 0,
        JSON.stringify(words),
        status || 'success',
        errorMessage || '',
      ]
    );

    if (words.length > 0) {
      dbRunBatch(
        words.map((word: string) => ({
          sql: 'INSERT INTO word_recognition (record_id, word) VALUES (?, ?)',
          params: [recordId, word],
        }))
      );
    }

    res.json({ success: true, recordId });
  } catch (error) {
    console.error('Error saving recognition:', error);
    res.status(500).json({ error: 'Failed to save recognition' });
  }
});

// ── 识别历史 ──

// 识别历史的搜索与时间范围条件（列表和导出共用）
function recognitionWhere(req: express.Request, cid: string): { where: string; params: string[] } {
  const q = String(req.query.q ?? '').trim();
  const range = String(req.query.range ?? 'all');
  const conditions = ['r.owner = ?'];
  const params: string[] = [cid];
  if (q) {
    conditions.push('r.image_name LIKE ?');
    params.push(`%${q}%`);
  }
  if (range === 'today') {
    conditions.push("date(r.created_at) = date('now', 'localtime')");
  } else if (range === 'week') {
    conditions.push("date(r.created_at) >= date('now', 'localtime', '-6 days')");
  } else if (range === 'month') {
    conditions.push("date(r.created_at) >= date('now', 'localtime', '-29 days')");
  }
  return { where: `WHERE ${conditions.join(' AND ')}`, params };
}

app.get('/api/recognition', (req, res) => {
  try {
    const page = parsePositiveInt(req.query.page, 1, 10000);
    const pageSize = parsePositiveInt(req.query.pageSize, 20, 100);
    const cid = clientIdOf(res);
    const { where: whereClause, params: filterParams } = recognitionWhere(req, cid);

    const total =
      dbQueryAll(`SELECT COUNT(*) AS c FROM recognition_record r ${whereClause}`, filterParams)[0]
        ?.c ?? 0;

    const items = dbQueryAll(
      `SELECT r.id, r.image_name, r.image_size, r.status, r.error_message, r.created_at,
              (SELECT COUNT(*) FROM word_recognition wr WHERE wr.record_id = r.id) AS word_count
       FROM recognition_record r
       ${whereClause}
       ORDER BY r.id DESC
       LIMIT ? OFFSET ?`,
      [...filterParams, pageSize, (page - 1) * pageSize]
    );

    res.json({ items, total, page, pageSize });
  } catch (error) {
    console.error('Error fetching recognition records:', error);
    res.status(500).json({ error: '获取识别历史失败' });
  }
});

// 识别历史单词明细（导出 Excel 用：单词 + 音标 + 中译）
app.get('/api/recognition/words', (req, res) => {
  try {
    const cid = clientIdOf(res);
    const { where: whereClause, params: filterParams } = recognitionWhere(req, cid);

    const records = dbQueryAll(
      `SELECT r.id, r.image_name, r.created_at, r.recognized_words
       FROM recognition_record r
       ${whereClause}
       ORDER BY r.id DESC`,
      filterParams
    );

    const wordsByRecord = new Map<number, string[]>();
    const wordRows = dbQueryAll(
      `SELECT wr.record_id, wr.word
       FROM word_recognition wr
       JOIN recognition_record r ON r.id = wr.record_id
       ${whereClause}
       ORDER BY wr.id`,
      filterParams
    );
    for (const row of wordRows) {
      const recordId = Number(row.record_id);
      const list = wordsByRecord.get(recordId) ?? [];
      list.push(String(row.word));
      wordsByRecord.set(recordId, list);
    }

    // 缓存键保留大小写；缺缓存时留空，不触发联网查词
    const infoMap = new Map<string, { phonetic: string; translation: string }>();
    for (const row of dbQueryAll('SELECT word, phonetic, translation FROM word_info')) {
      infoMap.set(String(row.word), {
        phonetic: row.phonetic || '',
        translation: row.translation || '',
      });
    }

    const items: {
      recordId: number;
      imageName: string;
      createdAt: string;
      word: string;
      phonetic: string;
      translation: string;
    }[] = [];

    for (const record of records) {
      let words = wordsByRecord.get(Number(record.id)) ?? [];
      // 旧记录可能只有 recognized_words JSON
      if (words.length === 0) {
        try {
          const parsed = JSON.parse(record.recognized_words || '[]');
          if (Array.isArray(parsed)) {
            words = parsed.filter((word: unknown): word is string => typeof word === 'string');
          }
        } catch {
          words = [];
        }
      }

      // 旧记录里可能存有单复数拼成的假词组，读取时不再返回
      for (const word of words.filter((item) => !isNoisePhrase(item))) {
        // 按原词形精确匹配，China 与 china 不互相借用释义
        const info = infoMap.get(word);
        const translation = info?.translation || '';
        items.push({
          recordId: Number(record.id),
          imageName: String(record.image_name || ''),
          createdAt: String(record.created_at || ''),
          word,
          phonetic: normalizePhonetic(info?.phonetic || '') || info?.phonetic || '',
          translation: simplifyTranslation(translation) || translation,
        });
      }
    }

    res.json({ items, total: items.length });
  } catch (error) {
    console.error('Error fetching recognition words:', error);
    res.status(500).json({ error: '获取识别单词失败' });
  }
});

app.get('/api/recognition/:id', (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: '无效的 ID' });

    const cid = clientIdOf(res);
    const record = dbQueryAll(
      'SELECT * FROM recognition_record WHERE id = ? AND owner = ?',
      [id, cid]
    )[0];
    if (!record) return res.status(404).json({ error: '识别记录不存在' });

    let words: string[] = dbQueryAll(
      'SELECT word FROM word_recognition WHERE record_id = ? ORDER BY id',
      [id]
    ).map((row: any) => String(row.word));

    if (words.length === 0) {
      try {
        const parsed = JSON.parse(record.recognized_words || '[]');
        if (Array.isArray(parsed)) {
          words = parsed.filter((word: any) => typeof word === 'string');
        }
      } catch {
        words = [];
      }
    }

    // 旧记录里可能存有单复数拼成的假词组，读取时不再返回
    words = words.filter((word) => !isNoisePhrase(word));

    const inWordbook = new Set<string>(
      words.length > 0
        ? dbQueryAll(
            `SELECT word FROM wordbook WHERE owner = ? AND word IN (${words.map(() => '?').join(',')})`,
            [cid, ...words]
          ).map((row: any) => String(row.word))
        : []
    );

    res.json({
      id: record.id,
      imageName: record.image_name,
      imageSize: record.image_size,
      status: record.status,
      errorMessage: record.error_message,
      createdAt: record.created_at,
      words: words.map((word) => ({ word, inWordbook: inWordbook.has(word) })),
    });
  } catch (error) {
    console.error('Error fetching recognition detail:', error);
    res.status(500).json({ error: '获取识别详情失败' });
  }
});

// 重命名识别记录。名称只改识别记录本身，历史列表、最近识别、导出都读取该字段，
// 因此一次修改即可全局同步。
app.patch('/api/recognition/:id', (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: '无效的 ID' });

    const name = String(req.body?.name ?? '').trim();
    if (!name) return res.status(400).json({ error: '名称不能为空' });
    if (name.length > 100) return res.status(400).json({ error: '名称不能超过 100 个字符' });

    const cid = clientIdOf(res);
    const record = dbQueryAll(
      'SELECT id FROM recognition_record WHERE id = ? AND owner = ?',
      [id, cid]
    )[0];
    if (!record) return res.status(404).json({ error: '识别记录不存在' });

    dbRun('UPDATE recognition_record SET image_name = ? WHERE id = ? AND owner = ?', [
      name,
      id,
      cid,
    ]);

    res.json({ success: true, id, imageName: name });
  } catch (error) {
    console.error('Error renaming recognition record:', error);
    res.status(500).json({ error: '重命名识别记录失败' });
  }
});

app.delete('/api/recognition/:id', (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: '无效的 ID' });

    const cid = clientIdOf(res);
    const record = dbQueryAll(
      'SELECT id FROM recognition_record WHERE id = ? AND owner = ?',
      [id, cid]
    )[0];
    if (!record) return res.status(404).json({ error: '识别记录不存在' });

    // 记录与关联单词一起删除，避免留下孤儿数据
    dbRunBatch([
      { sql: 'DELETE FROM word_recognition WHERE record_id = ?', params: [id] },
      { sql: 'DELETE FROM recognition_record WHERE id = ? AND owner = ?', params: [id, cid] },
    ]);

    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting recognition record:', error);
    res.status(500).json({ error: '删除识别记录失败' });
  }
});

// ── 生词本 ──

/** 生词本全部单词（用于识别结果标记「已收录」） */
app.get('/api/wordbook/words', (_req, res) => {
  try {
    const rows = dbQueryAll('SELECT word FROM wordbook WHERE owner = ?', [clientIdOf(res)]);
    res.json(rows.map((r: any) => r.word));
  } catch (error) {
    console.error('Error listing wordbook words:', error);
    res.status(500).json({ error: '获取生词本单词失败' });
  }
});

app.get('/api/wordbook', (req, res) => {
  try {
    const page = parsePositiveInt(req.query.page, 1, 100000);
    const pageSize = parsePositiveInt(req.query.pageSize, 20, 200);
    const q = String(req.query.q ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const random = req.query.random === '1' || req.query.random === 'true';
    const exclude = String(req.query.exclude ?? '')
      .split(',')
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isFinite(value))
      .slice(0, 300);

    const where: string[] = ['owner = ?'];
    const params: any[] = [clientIdOf(res)];
    if (q) {
      where.push('(word LIKE ? OR translation LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
    if (status === 'learning' || status === 'mastered') {
      where.push('status = ?');
      params.push(status);
    }
    if (exclude.length > 0) {
      where.push(`id NOT IN (${exclude.map(() => '?').join(',')})`);
      params.push(...exclude);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = random ? 'ORDER BY RANDOM()' : 'ORDER BY created_at DESC, id DESC';

    const totalRow = dbQueryAll(`SELECT COUNT(*) AS total FROM wordbook ${whereSql}`, params)[0];
    const items = dbQueryAll(
      `SELECT * FROM wordbook ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize]
    );

    // 旧生词本条目没有英美音标：优先借用 word_info 缓存，缺失时后台补查
    if (items.length > 0 && items.some((item) => !item.phonetic_uk || !item.phonetic_us)) {
      const wordList = [...new Set(items.map((item) => String(item.word)))];
      const accentRows = dbQueryAll(
        `SELECT word, phonetic_uk, phonetic_us FROM word_info WHERE word IN (${wordList
          .map(() => '?')
          .join(',')})`,
        wordList
      );
      const accentMap = new Map(accentRows.map((row: any) => [row.word, row]));
      for (const item of items) {
        const extra = accentMap.get(item.word);
        if (!item.phonetic_uk && extra?.phonetic_uk) item.phonetic_uk = extra.phonetic_uk;
        if (!item.phonetic_us && extra?.phonetic_us) item.phonetic_us = extra.phonetic_us;
        if (!item.phonetic_uk || !item.phonetic_us) enrichAccentsInBackground(item.word);
      }
    }

    // 历史数据可能存了 "(r)" 音标或长释义，返回时统一清洗为教材写法
    const cleanedItems = items.map((item: any) => {
      const final = applyTextbookOverride(
        String(item.word ?? ''),
        normalizePhonetic(item.phonetic) || item.phonetic,
        normalizePhonetic(item.phonetic_uk) || '',
        normalizePhonetic(item.phonetic_us) || ''
      );
      return {
        ...item,
        phonetic: final.phonetic,
        phonetic_uk: final.phoneticUK,
        phonetic_us: final.phoneticUS,
        translation: simplifyTranslation(item.translation) || item.translation,
      };
    });

    res.json({ items: cleanedItems, total: totalRow?.total ?? 0, page, pageSize });
  } catch (error) {
    console.error('Error listing wordbook:', error);
    res.status(500).json({ error: '获取生词本失败' });
  }
});

app.post('/api/wordbook', async (req, res) => {
  try {
    const payload = req.body;
    const rawItems: any[] = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.words)
        ? payload.words
        : payload?.word
          ? [payload]
          : [];

    const defaultSource = typeof payload?.source === 'string' ? payload.source : 'manual';
    const normalized: {
      word: string;
      phonetic: string;
      phoneticUK: string;
      phoneticUS: string;
      translation: string;
      source: string;
    }[] = [];
    const seen = new Set<string>();

    for (const raw of rawItems) {
      const item = typeof raw === 'string' ? { word: raw } : raw;
      const word = String(item?.word ?? '').trim();
      if (!word || word.length > 100) continue;
      // 生词本保留大小写：China（中国）与 china（瓷器）可分别收录
      const key = word;
      // 单复数被拼成的假词组（apple apples）不允许收录
      if (isNoisePhrase(key)) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      const rawPhonetic = String(item?.phonetic ?? '').trim();
      const rawPhoneticUK = String(item?.phoneticUK ?? item?.phonetic_uk ?? '').trim();
      const rawPhoneticUS = String(item?.phoneticUS ?? item?.phonetic_us ?? '').trim();
      const rawTranslation = String(item?.translation ?? '').trim();
      normalized.push({
        word: key,
        phonetic: normalizePhonetic(rawPhonetic) || rawPhonetic,
        phoneticUK: normalizePhonetic(rawPhoneticUK) || '',
        phoneticUS: normalizePhonetic(rawPhoneticUS) || '',
        translation: simplifyTranslation(rawTranslation) || rawTranslation,
        source: String(item?.source ?? defaultSource).slice(0, 20),
      });
    }

    if (normalized.length === 0) {
      return res.status(400).json({ error: '没有可收录的单词' });
    }

    const cid = clientIdOf(res);
    const existingRows = normalized.length > 0
      ? dbQueryAll(
          `SELECT word FROM wordbook WHERE owner = ? AND word IN (${normalized.map(() => '?').join(',')})`,
          [cid, ...normalized.map((n) => n.word)]
        )
      : [];
    const existing = new Set(existingRows.map((r: any) => r.word));

    const toAdd = normalized.filter((n) => !existing.has(n.word));

    const resolved = await mapLimit(toAdd, 5, async (item) => {
      if (item.phonetic && item.translation && item.phoneticUK && item.phoneticUS) return item;
      const info = await resolveWordInfo(item.word);
      return {
        ...item,
        phonetic: item.phonetic || info.phonetic,
        phoneticUK: item.phoneticUK || info.phoneticUK,
        phoneticUS: item.phoneticUS || info.phoneticUS,
        translation: item.translation || info.translation,
      };
    });

    const statements: { sql: string; params: any[] }[] = [];
    for (const item of resolved) {
      statements.push({
        sql: `INSERT INTO wordbook (owner, word, phonetic, phonetic_uk, phonetic_us, translation, source, due_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
              ON CONFLICT(owner, word) DO NOTHING`,
        params: [
          cid,
          item.word,
          item.phonetic,
          item.phoneticUK,
          item.phoneticUS,
          item.translation,
          item.source,
        ],
      });
      statements.push({
        sql: `INSERT INTO study_record (owner, word, action) VALUES (?, ?, 'add')`,
        params: [cid, item.word],
      });
    }
    dbRunBatch(statements);

    const addedWords = resolved.map((r) => r.word);
    const items = addedWords.length > 0
      ? dbQueryAll(
          `SELECT * FROM wordbook WHERE owner = ? AND word IN (${addedWords.map(() => '?').join(',')})`,
          [cid, ...addedWords]
        )
      : [];

    res.json({
      success: true,
      added: items.length,
      skipped: normalized.length - toAdd.length,
      items,
    });
  } catch (error) {
    console.error('Error adding to wordbook:', error);
    res.status(500).json({ error: '收录到生词本失败' });
  }
});

app.patch('/api/wordbook/:id', async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: '无效的 ID' });

    const cid = clientIdOf(res);
    const row = dbQueryAll('SELECT * FROM wordbook WHERE id = ? AND owner = ?', [id, cid])[0];
    if (!row) return res.status(404).json({ error: '单词不存在' });

    const sets: string[] = [];
    const params: any[] = [];

    const originalWord = String(row.word ?? '');
    const originalPhonetic = String(row.phonetic ?? '');
    const originalTranslation = String(row.translation ?? '');
    let nextWord = originalWord;
    let wordChanged = false;

    if (typeof req.body?.word === 'string') {
      // 生词本保留大小写原形；单词为空、过长或单复数拼接的假词组不允许保存
      nextWord = req.body.word.trim();
      if (!nextWord || nextWord.length > 100) {
        return res.status(400).json({ error: '单词不能为空且不超过 100 个字符' });
      }
      if (isNoisePhrase(nextWord)) {
        return res.status(400).json({ error: '该内容不是有效单词或词组' });
      }
      if (nextWord !== originalWord) {
        const conflict = dbQueryAll(
          'SELECT id FROM wordbook WHERE owner = ? AND word = ? AND id != ?',
          [cid, nextWord, id]
        )[0];
        if (conflict) {
          return res.status(409).json({ error: '生词本中已存在该单词' });
        }
        wordChanged = true;
        sets.push('word = ?');
        params.push(nextWord);
      }
    }

    // 单词被修改后，自动重新查询音标和中译；客户端原样回传的旧值不采用
    let autoInfo: Awaited<ReturnType<typeof resolveWordInfo>> | null = null;
    if (wordChanged) {
      autoInfo = await resolveWordInfo(nextWord);
    }

    if (typeof req.body?.phonetic === 'string') {
      const rawPhonetic = req.body.phonetic.trim();
      if (wordChanged && rawPhonetic === originalPhonetic) {
        sets.push('phonetic = ?', 'phonetic_uk = ?', 'phonetic_us = ?');
        params.push(autoInfo!.phonetic, autoInfo!.phoneticUK, autoInfo!.phoneticUS);
      } else {
        const final = applyTextbookOverride(
          nextWord,
          normalizePhonetic(rawPhonetic) || rawPhonetic,
          '',
          ''
        );
        // 手动改过音标后，旧的英/美音标不再对应当前文本，清空以免切换显示错位
        if (final.phonetic !== originalPhonetic) {
          sets.push("phonetic_uk = ''", "phonetic_us = ''");
        }
        sets.push('phonetic = ?');
        params.push(final.phonetic);
      }
    } else if (wordChanged && autoInfo) {
      sets.push('phonetic = ?', 'phonetic_uk = ?', 'phonetic_us = ?');
      params.push(autoInfo.phonetic, autoInfo.phoneticUK, autoInfo.phoneticUS);
    }

    if (typeof req.body?.translation === 'string') {
      const rawTranslation = req.body.translation.trim();
      sets.push('translation = ?');
      params.push(wordChanged && rawTranslation === originalTranslation
        ? autoInfo!.translation
        : rawTranslation);
    } else if (wordChanged && autoInfo) {
      sets.push('translation = ?');
      params.push(autoInfo.translation);
    }

    const resetProgress = req.body?.resetProgress === true;
    if (resetProgress) {
      sets.push('repetitions = 0', 'interval_days = 0');
      sets.push('stability = 0', 'difficulty = 0', 'fsrs_state = 0', 'lapses = 0');
      sets.push("due_at = datetime('now', 'localtime')");
      sets.push('last_review_at = NULL');
      sets.push("status = 'learning'");
    }
    // 学习状态不允许手动修改：仅由复习评分与测验结果自动维护
    if (sets.length === 0) {
      return res.status(400).json({ error: '没有可更新的字段' });
    }

    sets.push("updated_at = datetime('now', 'localtime')");
    dbRun(`UPDATE wordbook SET ${sets.join(', ')} WHERE id = ? AND owner = ?`, [
      ...params,
      id,
      cid,
    ]);
    const updated = dbQueryAll('SELECT * FROM wordbook WHERE id = ? AND owner = ?', [id, cid])[0];
    res.json({ success: true, item: updated });
  } catch (error) {
    console.error('Error updating wordbook item:', error);
    res.status(500).json({ error: '更新单词失败' });
  }
});

app.delete('/api/wordbook/:id', (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: '无效的 ID' });
    const cid = clientIdOf(res);
    const existing = dbQueryAll('SELECT id FROM wordbook WHERE id = ? AND owner = ?', [id, cid])[0];
    if (!existing) return res.status(404).json({ error: '单词不存在' });

    dbRun('DELETE FROM wordbook WHERE id = ? AND owner = ?', [id, cid]);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting wordbook item:', error);
    res.status(500).json({ error: '删除单词失败' });
  }
});

app.post('/api/wordbook/batch-delete', (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.map((v: any) => Number.parseInt(String(v), 10)).filter(Number.isFinite)
      : [];
    if (ids.length === 0) return res.status(400).json({ error: '缺少要删除的 ID' });

    const cid = clientIdOf(res);
    const owned = dbQueryAll(
      `SELECT id FROM wordbook WHERE owner = ? AND id IN (${ids.map(() => '?').join(',')})`,
      [cid, ...ids]
    );
    dbRun(`DELETE FROM wordbook WHERE owner = ? AND id IN (${ids.map(() => '?').join(',')})`, [
      cid,
      ...ids,
    ]);
    res.json({ success: true, deleted: owned.length });
  } catch (error) {
    console.error('Error batch deleting wordbook items:', error);
    res.status(500).json({ error: '批量删除失败' });
  }
});

// ── 复习（间隔重复） ──

app.get('/api/review/queue', (req, res) => {
  try {
    const cid = clientIdOf(res);
    const limit = parsePositiveInt(req.query.limit, 20, 100);
    const rawMode = String(req.query.mode ?? '');
    const mode = rawMode === 'wrong' ? 'wrong' : rawMode === 'practice' ? 'practice' : 'due';
    const where =
      mode === 'wrong'
        ? 'wrong_count > 0'
        : mode === 'practice'
          ? '1 = 1'
          : "due_at IS NULL OR due_at <= datetime('now', 'localtime')";
    const orderBy =
      mode === 'wrong'
        ? 'wrong_count DESC, updated_at DESC, id ASC'
        : mode === 'practice'
          ? 'RANDOM()'
          : 'due_at ASC, id ASC';

    const items = dbQueryAll(
      `SELECT * FROM wordbook WHERE owner = ? AND (${where}) ORDER BY ${orderBy} LIMIT ?`,
      [cid, limit]
    );
    const dueCount = dbQueryAll(
      `SELECT COUNT(*) AS c FROM wordbook WHERE owner = ? AND (${where})`,
      [cid]
    )[0]?.c ?? 0;
    const totalCount = dbQueryAll('SELECT COUNT(*) AS c FROM wordbook WHERE owner = ?', [cid])[0]
      ?.c ?? 0;
    res.json({ items, dueCount, totalCount, mode });
  } catch (error) {
    console.error('Error fetching review queue:', error);
    res.status(500).json({ error: '获取复习队列失败' });
  }
});

app.post('/api/review/:id', (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const quality = Number(req.body?.quality);
    if (!Number.isFinite(id) || ![0, 1, 2].includes(quality)) {
      return res.status(400).json({ error: '参数无效' });
    }

    const cid = clientIdOf(res);
    const row = dbQueryAll('SELECT * FROM wordbook WHERE id = ? AND owner = ?', [id, cid])[0];
    if (!row) return res.status(404).json({ error: '单词不存在' });

    const next = scheduleNextReview(row, quality as ReviewQuality);
    const actionMap = ['review_forgot', 'review_fuzzy', 'review_known'];
    const isCorrect = quality === 2 ? 1 : 0;

    dbRunBatch([
      {
        sql: `UPDATE wordbook SET
                repetitions = ?, interval_days = ?, due_at = ?, status = ?,
                stability = ?, difficulty = ?, fsrs_state = ?, lapses = ?,
                last_review_at = datetime('now', 'localtime'),
                review_count = review_count + 1,
                correct_count = correct_count + ?,
                wrong_count = wrong_count + ?,
                updated_at = datetime('now', 'localtime')
              WHERE id = ? AND owner = ?`,
        params: [
          next.repetitions,
          next.interval_days,
          next.due_at,
          next.status,
          next.stability,
          next.difficulty,
          next.fsrs_state,
          next.lapses,
          isCorrect,
          isCorrect ? 0 : 1,
          id,
          cid,
        ],
      },
      {
        sql: 'INSERT INTO study_record (owner, word, action, quality) VALUES (?, ?, ?, ?)',
        params: [cid, row.word, actionMap[quality as ReviewQuality], quality],
      },
    ]);

    res.json({ success: true, next });
  } catch (error) {
    console.error('Error submitting review:', error);
    res.status(500).json({ error: '提交复习结果失败' });
  }
});

// ── 测验 ──

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

app.get('/api/quiz', (req, res) => {
  try {
    const limit = parsePositiveInt(req.query.limit, 10, 30);
    const mode = req.query.mode === 'spelling' ? 'spelling' : 'choice';
    const pool = dbQueryAll(
      `SELECT id, word, phonetic, translation FROM wordbook
       WHERE owner = ? AND translation IS NOT NULL AND translation != ''`,
      [clientIdOf(res)]
    );

    if (mode === 'spelling') {
      if (pool.length === 0) {
        return res.json({
          questions: [],
          message: '生词本还没有带释义的单词，先去识别页面收录一些吧',
        });
      }
      const picked = shuffle(pool).slice(0, Math.min(limit, pool.length));
      const questions = picked.map((row: any) => ({
        id: row.id,
        word: row.word,
        phonetic: row.phonetic,
        translation: row.translation,
        type: 'spelling',
        prompt: row.translation,
        answer: row.word,
        options: [],
        hint: String(row.word).replace(/[A-Za-z]+/g, (part: string) => {
          return part[0] + '_'.repeat(Math.max(0, part.length - 1));
        }),
      }));
      return res.json({ questions });
    }

    if (pool.length < 4) {
      return res.json({
        questions: [],
        message: '生词本至少需要 4 个带释义的单词才能开始测验',
      });
    }

    const picked = shuffle(pool).slice(0, Math.min(limit, pool.length));
    const questions = picked.map((row: any) => {
      const type = Math.random() < 0.5 ? 'en2zh' : 'zh2en';
      const prompt = type === 'en2zh' ? row.word : row.translation;
      const answer = type === 'en2zh' ? row.translation : row.word;

      const distractorPool = shuffle(
        pool.filter((p: any) => {
          const value = type === 'en2zh' ? p.translation : p.word;
          return value !== answer;
        })
      );
      const distractors: string[] = [];
      for (const candidate of distractorPool) {
        const value = type === 'en2zh' ? candidate.translation : candidate.word;
        if (!distractors.includes(value)) distractors.push(value);
        if (distractors.length >= 3) break;
      }

      return {
        id: row.id,
        word: row.word,
        phonetic: row.phonetic,
        translation: row.translation,
        type,
        prompt,
        answer,
        options: shuffle([answer, ...distractors]),
      };
    });

    res.json({ questions });
  } catch (error) {
    console.error('Error generating quiz:', error);
    res.status(500).json({ error: '生成测验失败' });
  }
});

// ── 跟读发音评测（讯飞语音评测 ISE） ──

function xfyunIseUrl(): string {
  const host = 'ise-api.xfyun.cn';
  const pathName = '/v2/open-ise';
  const apiKey = process.env.XFYUN_API_KEY;
  const apiSecret = process.env.XFYUN_API_SECRET;
  if (!process.env.XFYUN_APPID || !apiKey || !apiSecret) {
    throw new Error('服务端未配置讯飞语音评测密钥');
  }
  const date = new Date().toUTCString();
  const signatureOrigin = `host: ${host}\ndate: ${date}\nGET ${pathName} HTTP/1.1`;
  const signature = crypto.createHmac('sha256', apiSecret).update(signatureOrigin).digest('base64');
  const authorization = Buffer.from(
    `api_key="${apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`
  ).toString('base64');
  return `wss://${host}${pathName}?authorization=${encodeURIComponent(authorization)}&date=${encodeURIComponent(date)}&host=${host}`;
}

interface PronunciationResult {
  score: number;
  accuracy: number;
  rejected: boolean;
}

function evaluatePronunciation(text: string, pcm: Buffer): Promise<PronunciationResult> {
  const appId = process.env.XFYUN_APPID;
  const url = xfyunIseUrl();
  const category = text.includes(' ') ? 'read_sentence' : 'read_word';

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let settled = false;
    let finalXml = '';
    const timer = setTimeout(() => finish(new Error('语音评测超时，请重试')), 15000);

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // ignore
      }
      if (error) {
        reject(error);
        return;
      }
      const total = Number(/<read_word[^>]*total_score="([\d.]+)"/.exec(finalXml)?.[1] ?? 0);
      const accuracy = Number(/<read_word[^>]*accuracy_score="([\d.]+)"/.exec(finalXml)?.[1] ?? 0);
      resolve({
        score: Math.max(0, Math.min(100, Math.round(total * 20))),
        accuracy: Math.max(0, Math.min(100, Math.round(accuracy * 20))),
        rejected: /is_rejected="true"/.test(finalXml) || total <= 0,
      });
    };

    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          common: { app_id: appId },
          business: {
            sub: 'ise',
            ent: 'en_vip',
            category,
            cmd: 'ssb',
            auf: 'audio/L16;rate=16000',
            aue: 'raw',
            text: `﻿[word]\n${text}`,
            tte: 'utf-8',
            ttp_skip: true,
            rst: 'json',
            rstcd: 'utf8',
            group: 'pupil',
            grade: 'junior',
            extra_ability: 'multi_dimension',
          },
          data: { status: 0, data: '' },
        })
      );

      const chunkSize = 3200;
      const chunks: Buffer[] = [];
      for (let i = 0; i < pcm.length; i += chunkSize) {
        chunks.push(pcm.subarray(i, i + chunkSize));
      }
      chunks.forEach((chunk, index) => {
        const first = index === 0;
        const last = index === chunks.length - 1;
        ws.send(
          JSON.stringify({
            business: { cmd: 'auw', aus: first ? 1 : last ? 4 : 2 },
            data: { status: last ? 2 : 1, data: chunk.toString('base64') },
          })
        );
      });
    });

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed.code !== 0) {
          finish(new Error(parsed.message || `语音评测失败（${parsed.code}）`));
          return;
        }
        if (parsed.data?.data) {
          finalXml = Buffer.from(parsed.data.data, 'base64').toString('utf8');
        }
        if (parsed.data?.status === 2) finish();
      } catch (error) {
        finish(error instanceof Error ? error : new Error('语音评测结果解析失败'));
      }
    });

    ws.on('error', (error) =>
      finish(error instanceof Error ? error : new Error('语音评测连接失败'))
    );
  });
}

app.post('/api/pronunciation', async (req, res) => {
  const startedAt = Date.now();
  const clientId = String(req.get('X-Client-Id') ?? '-');
  try {
    // 桌面公开安装包不携带讯飞密钥：由本地服务转发到线上共享评测服务。
    if (!process.env.XFYUN_APPID) {
      const proxyUrl =
        process.env.PRONUNCIATION_PROXY_URL ||
        'http://8.134.124.64:3001/api/pronunciation';
      try {
        const response = await axios.post(proxyUrl, req.body, {
          headers: {
            'Content-Type': 'application/json',
            'X-Client-Id': clientId,
          },
          timeout: 30_000,
        });
        return res.json(response.data);
      } catch (error) {
        console.error('[Pronunciation] proxy failed', error);
        return res.status(502).json({ error: '语音评测服务暂时不可用，请稍后重试' });
      }
    }

    const text = String(req.body?.text ?? '').trim();
    const pcmBase64 = String(req.body?.pcmBase64 ?? '');
    if (!text || text.length > 100) {
      return res.status(400).json({ error: '评测文本为空或过长' });
    }
    if (!pcmBase64) {
      return res.status(400).json({ error: '缺少录音数据' });
    }
    const pcm = Buffer.from(pcmBase64, 'base64');
    if (pcm.length < 1600 || pcm.length > 16000 * 2 * 20) {
      return res.status(400).json({ error: '录音时长无效（需要 1–20 秒）' });
    }
    const result = await evaluatePronunciation(text, pcm);
    console.log(
      `[Pronunciation] ok client=${clientId} word=${text} score=${result.score} elapsed=${Date.now() - startedAt}ms`
    );
    res.json(result);
  } catch (error) {
    console.error(`[Pronunciation] failed client=${clientId}`, error);
    res.status(502).json({
      error: error instanceof Error ? error.message : '语音评测失败',
    });
  }
});

app.post('/api/quiz/result', (req, res) => {
  try {
    const results = Array.isArray(req.body?.results) ? req.body.results : [];
    if (results.length === 0) return res.status(400).json({ error: '缺少测验结果' });

    const cid = clientIdOf(res);
    const mode = req.body?.mode === 'spelling' ? 'spelling' : 'choice';
    const requestedCount = Number.parseInt(String(req.body?.questionCount ?? ''), 10);
    const questionCount =
      Number.isFinite(requestedCount) && requestedCount > 0 ? requestedCount : results.length;
    const statements: { sql: string; params: any[] }[] = [];
    const quizItems: any[][] = [];

    for (const item of results) {
      const id = Number.parseInt(String(item?.id), 10);
      if (!Number.isFinite(id)) continue;
      const row = dbQueryAll('SELECT * FROM wordbook WHERE id = ? AND owner = ?', [id, cid])[0];
      if (!row) continue;

      const correct = Boolean(item?.correct);
      const type =
        item?.type === 'spelling' ? 'spelling' : item?.type === 'zh2en' ? 'zh2en' : 'en2zh';
      // 正确答案由服务端按题型推导，不信任客户端传入的答案
      const answer = type === 'en2zh' ? String(row.translation || '') : String(row.word || '');
      quizItems.push([
        String(row.word || ''),
        String(row.phonetic || ''),
        String(row.translation || ''),
        type,
        answer,
        String(item?.userAnswer ?? ''),
        correct ? 1 : 0,
      ]);

      statements.push({
        sql: 'INSERT INTO study_record (owner, word, action) VALUES (?, ?, ?)',
        params: [cid, row.word, correct ? 'quiz_correct' : 'quiz_wrong'],
      });

      if (correct) {
        statements.push({
          sql: `UPDATE wordbook SET
                  review_count = review_count + 1,
                  correct_count = correct_count + 1,
                  last_review_at = datetime('now', 'localtime')
                WHERE id = ? AND owner = ?`,
          params: [id, cid],
        });
      } else {
        statements.push({
          sql: `UPDATE wordbook SET
                  review_count = review_count + 1,
                  wrong_count = wrong_count + 1,
                  status = 'learning',
                  due_at = datetime('now', 'localtime'),
                  last_review_at = datetime('now', 'localtime')
                WHERE id = ? AND owner = ?`,
          params: [id, cid],
        });
      }
    }

    if (quizItems.length === 0) return res.json({ success: true });

    // 成绩汇总与逐题明细放在同一事务里，避免只写入一半
    const correctCount = quizItems.filter((item) => item[6] === 1).length;
    db.run('BEGIN');
    try {
      db.run(
        `INSERT INTO quiz_record (owner, mode, question_count, answered_count, correct_count)
         VALUES (?, ?, ?, ?, ?)`,
        [cid, mode, Math.max(questionCount, quizItems.length), quizItems.length, correctCount]
      );
      const quizId = Number(db.exec('SELECT last_insert_rowid()')[0]?.values[0][0] ?? 0);
      for (const item of quizItems) {
        db.run(
          `INSERT INTO quiz_record_item
             (record_id, word, phonetic, translation, type, answer, user_answer, correct)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [quizId, ...item]
        );
      }
      for (const statement of statements) {
        db.run(statement.sql, statement.params);
      }
      db.run('COMMIT');
    } catch (error) {
      db.run('ROLLBACK');
      throw error;
    }
    saveDatabase();

    res.json({ success: true });
  } catch (error) {
    console.error('Error saving quiz result:', error);
    res.status(500).json({ error: '保存测验结果失败' });
  }
});

// ── 测验历史 ──

app.get('/api/quiz/history', (req, res) => {
  try {
    const cid = clientIdOf(res);
    const page = parsePositiveInt(req.query.page, 1, 10000);
    const pageSize = parsePositiveInt(req.query.pageSize, 20, 100);
    // 可选按题型筛选：choice 选择题 / spelling 挖空题；其他值视为全部
    const modeFilter =
      req.query.mode === 'spelling' ? 'spelling' : req.query.mode === 'choice' ? 'choice' : '';
    const where = modeFilter ? 'owner = ? AND mode = ?' : 'owner = ?';
    const whereParams = modeFilter ? [cid, modeFilter] : [cid];

    const total = dbQueryAll(`SELECT COUNT(*) AS c FROM quiz_record WHERE ${where}`, whereParams)[0]
      ?.c ?? 0;
    const rows = dbQueryAll(
      `SELECT id, mode, question_count, answered_count, correct_count, created_at
       FROM quiz_record
       WHERE ${where}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`,
      [...whereParams, pageSize, (page - 1) * pageSize]
    );

    res.json({
      items: rows.map((row: any) => ({
        id: Number(row.id),
        mode: row.mode === 'spelling' ? 'spelling' : 'choice',
        questionCount: Number(row.question_count) || 0,
        answeredCount: Number(row.answered_count) || 0,
        correctCount: Number(row.correct_count) || 0,
        createdAt: row.created_at,
      })),
      total,
      page,
      pageSize,
    });
  } catch (error) {
    console.error('Error fetching quiz history:', error);
    res.status(500).json({ error: '获取测验历史失败' });
  }
});

app.get('/api/quiz/history/:id', (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: '无效的 ID' });

    const cid = clientIdOf(res);
    const record = dbQueryAll('SELECT * FROM quiz_record WHERE id = ? AND owner = ?', [id, cid])[0];
    if (!record) return res.status(404).json({ error: '测验记录不存在' });

    const items = dbQueryAll(
      `SELECT word, phonetic, translation, type, answer, user_answer, correct
       FROM quiz_record_item
       WHERE record_id = ?
       ORDER BY id`,
      [id]
    );

    res.json({
      id: Number(record.id),
      mode: record.mode === 'spelling' ? 'spelling' : 'choice',
      questionCount: Number(record.question_count) || 0,
      answeredCount: Number(record.answered_count) || 0,
      correctCount: Number(record.correct_count) || 0,
      createdAt: record.created_at,
      items: items.map((row: any) => ({
        word: row.word,
        phonetic: row.phonetic || '',
        translation: row.translation || '',
        type: row.type || '',
        answer: row.answer || '',
        userAnswer: row.user_answer || '',
        correct: Number(row.correct) === 1,
      })),
    });
  } catch (error) {
    console.error('Error fetching quiz history detail:', error);
    res.status(500).json({ error: '获取测验详情失败' });
  }
});

app.delete('/api/quiz/history', (req, res) => {
  try {
    const cid = clientIdOf(res);
    const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const parsedIds = rawIds
      .map((value) => Number.parseInt(String(value), 10))
      .filter((id): id is number => Number.isFinite(id) && id > 0);
    const ids = [...new Set(parsedIds)];
    if (ids.length === 0) return res.status(400).json({ error: '请选择要删除的测验记录' });

    // 只删除属于当前设备的记录；多设备共用服务端时不会误删别人数据
    const placeholders = ids.map(() => '?').join(', ');
    const owned = dbQueryAll(
      `SELECT id FROM quiz_record WHERE owner = ? AND id IN (${placeholders})`,
      [cid, ...ids]
    ).map((row: any) => Number(row.id));
    if (owned.length === 0) return res.status(404).json({ error: '测验记录不存在' });

    // 先删逐题明细再删汇总，避免留下孤儿数据
    dbRunBatch(
      owned.flatMap((id) => [
        { sql: 'DELETE FROM quiz_record_item WHERE record_id = ?', params: [id] },
        { sql: 'DELETE FROM quiz_record WHERE id = ? AND owner = ?', params: [id, cid] },
      ])
    );

    res.json({ success: true, deleted: owned.length });
  } catch (error) {
    console.error('Error deleting quiz history:', error);
    res.status(500).json({ error: '删除测验记录失败' });
  }
});

// ── 学习统计 ──

app.get('/api/stats', (req, res) => {
  try {
    const cid = clientIdOf(res);
    // 易错词数量只接受 10/20/50 三档，其余值回退到 10
    const rawWrongLimit = Number(req.query.limit);
    const wrongLimit = [10, 20, 50].includes(rawWrongLimit) ? rawWrongLimit : 10;
    const wordbookRow = dbQueryAll(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) AS mastered
       FROM wordbook WHERE owner = ?`,
      [cid]
    )[0] ?? { total: 0, mastered: 0 };

    const dueCount = dbQueryAll(
      `SELECT COUNT(*) AS c FROM wordbook
       WHERE owner = ? AND (due_at IS NULL OR due_at <= datetime('now', 'localtime'))`,
      [cid]
    )[0]?.c ?? 0;

    const todayStudied = dbQueryAll(
      `SELECT COUNT(DISTINCT word) AS c FROM study_record
       WHERE owner = ? AND action != 'add' AND date(created_at) = date('now', 'localtime')`,
      [cid]
    )[0]?.c ?? 0;

    const todayAdded = dbQueryAll(
      `SELECT COUNT(*) AS c FROM study_record
       WHERE owner = ? AND action = 'add' AND date(created_at) = date('now', 'localtime')`,
      [cid]
    )[0]?.c ?? 0;

    const practiceRow = dbQueryAll(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN action IN ('review_known', 'quiz_correct') THEN 1 ELSE 0 END) AS correct
       FROM study_record
       WHERE owner = ? AND (action LIKE 'review_%' OR action LIKE 'quiz_%')`,
      [cid]
    )[0] ?? { total: 0, correct: 0 };

    const totalAdded = dbQueryAll(
      `SELECT COUNT(*) AS c FROM study_record WHERE owner = ? AND action = 'add'`,
      [cid]
    )[0]?.c ?? 0;

    const activityRows = dbQueryAll(
      `SELECT date(created_at) AS d, COUNT(DISTINCT word) AS c
       FROM study_record
       WHERE owner = ? AND action != 'add' AND date(created_at) >= date('now', 'localtime', '-13 days')
       GROUP BY d`,
      [cid]
    );
    const activityMap = new Map<string, number>(activityRows.map((r: any) => [r.d, r.c]));

    const last14Days: { date: string; count: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = formatLocalDateOnly(d);
      last14Days.push({ date: key, count: activityMap.get(key) ?? 0 });
    }

    // 连续学习天数：今天没有记录时从昨天开始回看
    const activeDates = new Set<string>(
      dbQueryAll(
        'SELECT DISTINCT date(created_at) AS d FROM study_record WHERE owner = ? AND action != \'add\'',
        [cid]
      ).map((r: any) => r.d)
    );
    let streakDays = 0;
    const cursor = new Date();
    if (!activeDates.has(formatLocalDateOnly(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (activeDates.has(formatLocalDateOnly(cursor))) {
      streakDays++;
      cursor.setDate(cursor.getDate() - 1);
    }

    const topWrongWords = dbQueryAll(
      `SELECT word, phonetic, translation, wrong_count
       FROM wordbook
       WHERE owner = ? AND wrong_count > 0
       ORDER BY wrong_count DESC, updated_at DESC
       LIMIT ?`,
      [cid, wrongLimit]
    );

    const recentRecords = dbQueryAll(
      `SELECT word, action, quality, created_at
       FROM study_record
       WHERE owner = ?
       ORDER BY id DESC
       LIMIT 20`,
      [cid]
    );

    const practiceTotal = Number(practiceRow.total) || 0;
    const practiceCorrect = Number(practiceRow.correct) || 0;
    const wordbookTotal = Number(wordbookRow.total) || 0;
    const masteredCount = Number(wordbookRow.mastered) || 0;

    res.json({
      wordbookTotal,
      masteredCount,
      learningCount: wordbookTotal - masteredCount,
      dueCount,
      todayStudied,
      todayAdded,
      totalAdded,
      practiceTotal,
      accuracy: practiceTotal > 0 ? practiceCorrect / practiceTotal : 0,
      masteryRate: wordbookTotal > 0 ? masteredCount / wordbookTotal : 0,
      streakDays,
      last14Days,
      topWrongWords,
      recentRecords,
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({ error: '获取学习统计失败' });
  }
});

// ── 学习活跃度（热力图） ──

app.get('/api/stats/activity', (req, res) => {
  try {
    const cid = clientIdOf(res);
    const days = parsePositiveInt(req.query.days, 365, 730);
    // count：复习/测验去重单词数；added：当天新增收录数
    const rows = dbQueryAll(
      `SELECT date(created_at) AS d,
              COUNT(DISTINCT CASE WHEN action != 'add' THEN word END) AS c,
              SUM(CASE WHEN action = 'add' THEN 1 ELSE 0 END) AS a
       FROM study_record
       WHERE owner = ?
       GROUP BY d`,
      [cid]
    );
    const counts = new Map<string, number>(
      rows.map((r: any) => [String(r.d), Number(r.c) || 0])
    );
    const addedCounts = new Map<string, number>(
      rows.map((r: any) => [String(r.d), Number(r.a) || 0])
    );

    const result: { date: string; count: number; added: number }[] = [];
    const cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    cursor.setDate(cursor.getDate() - (days - 1));
    for (let i = 0; i < days; i++) {
      const key = formatLocalDateOnly(cursor);
      result.push({
        date: key,
        count: counts.get(key) ?? 0,
        added: addedCounts.get(key) ?? 0,
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    let longestStreak = 0;
    let currentStreak = 0;
    for (const day of result) {
      if (day.count > 0) {
        currentStreak += 1;
        longestStreak = Math.max(longestStreak, currentStreak);
      } else {
        currentStreak = 0;
      }
    }

    res.json({
      days: result,
      total: result.reduce((sum, day) => sum + day.count, 0),
      activeDays: result.filter((day) => day.count > 0).length,
      maxCount: result.reduce((max, day) => Math.max(max, day.count), 0),
      longestStreak,
    });
  } catch (error) {
    console.error('Error fetching activity:', error);
    res.status(500).json({ error: '获取学习活跃度失败' });
  }
});

// ── 服务器时间（北京时间），用于每日目标修改校验 ──
app.get('/api/time', (_req, res) => {
  const now = new Date();
  const beijing = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  res.json({
    iso: now.toISOString(),
    beijingDate: beijing.toISOString().slice(0, 10),
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    // Electron 主进程在启动内置服务前注入；Web/PM2 部署下为空
    version: process.env.APP_VERSION || '',
  });
});

// 生产环境: 托管前端构建产物
if (process.env.NODE_ENV === 'production') {
  const distPath = path.resolve(__dirname, '../dist');
  app.use(express.static(distPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

app.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST}:${PORT} (${process.env.NODE_ENV || 'development'})`);
  if (process.env.ACCENT_BACKFILL !== 'off') {
    // 延迟启动，避开服务启动与首个请求的高峰
    setTimeout(() => {
      void backfillMissingAccents().catch((error) => {
        console.error('[AccentBackfill] 失败:', error);
      });
    }, 5000);
  }
});
