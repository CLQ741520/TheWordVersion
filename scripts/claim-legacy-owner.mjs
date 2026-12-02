// 把迁移后归属 __legacy__ 的旧数据认领给指定设备。
// 必须在服务停止时运行：sql.js 整库加载/整库写回，与服务进程并发会互相覆盖。
//
// 用法：
//   node scripts/claim-legacy-owner.mjs --client-id <uuid> [--db <path>] [--dry-run] [--skip-conflicts]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';

const CLIENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;
const LEGACY_OWNER = '__legacy__';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function fail(message) {
  console.error(`错误：${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run' || arg === '--skip-conflicts') {
      out[arg.slice(2)] = true;
    } else if (arg.startsWith('--')) {
      out[arg.slice(2)] = argv[++i];
    }
  }
  return out;
}

function queryAll(db, sql, params = []) {
  const stmt = db.prepare(sql);
  if (params.length > 0) stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function countByOwner(db, table) {
  return queryAll(db, `SELECT owner, COUNT(*) AS c FROM ${table} GROUP BY owner`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const clientId = String(args['client-id'] ?? '').trim();

  if (!CLIENT_ID_PATTERN.test(clientId) || clientId === LEGACY_OWNER) {
    fail('缺少或非法的 --client-id（8-64 位，字母数字开头，不能是 __legacy__）');
  }

  const dbPath = path.resolve(args.db || path.join(__dirname, '..', 'data', 'word_app.db'));
  if (!fs.existsSync(dbPath)) fail(`数据库不存在：${dbPath}`);

  const SQL = await initSqlJs();
  const db = new SQL.Database(fs.readFileSync(dbPath));

  const version = Number(db.exec('PRAGMA user_version')[0]?.values?.[0]?.[0] ?? 0);
  if (version < 1) {
    fail('数据库尚未迁移（user_version < 1），请先启动一次新版服务端。');
  }

  const conflicts = queryAll(
    db,
    `SELECT l.word FROM wordbook l
     JOIN wordbook t ON t.owner = ? AND t.word = l.word
     WHERE l.owner = ?`,
    [clientId, LEGACY_OWNER]
  ).map((row) => String(row.word));

  const legacyCounts = {};
  for (const table of ['wordbook', 'study_record', 'recognition_record']) {
    legacyCounts[table] =
      queryAll(db, `SELECT COUNT(*) AS c FROM ${table} WHERE owner = ?`, [LEGACY_OWNER])[0]?.c ?? 0;
  }

  console.log(`数据库：${dbPath}`);
  console.log(`目标设备：${clientId}`);
  console.log(`待归属 legacy 数据：`, legacyCounts);
  if (conflicts.length > 0) {
    console.log(`目标设备已有同名单词 ${conflicts.length} 个：${conflicts.join(', ')}`);
  }

  if (args['dry-run']) {
    console.log('dry-run：未写入任何数据。');
    return;
  }

  if (conflicts.length > 0 && !args['skip-conflicts']) {
    console.error('错误：存在同名词冲突，已中止。确认可跳过冲突后加 --skip-conflicts 重试。');
    process.exit(1);
  }

  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const backupPath = `${dbPath}.bak-before-claim-${stamp}`;
  fs.copyFileSync(dbPath, backupPath);
  console.log(`已备份：${backupPath}`);

  db.run('BEGIN');
  try {
    const wordbookSql =
      conflicts.length > 0
        ? 'UPDATE OR IGNORE wordbook SET owner = ? WHERE owner = ?'
        : 'UPDATE wordbook SET owner = ? WHERE owner = ?';
    db.run(wordbookSql, [clientId, LEGACY_OWNER]);
    db.run('UPDATE study_record SET owner = ? WHERE owner = ?', [clientId, LEGACY_OWNER]);
    db.run('UPDATE recognition_record SET owner = ? WHERE owner = ?', [clientId, LEGACY_OWNER]);
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  }

  fs.writeFileSync(dbPath, Buffer.from(db.export()));

  console.log('归属完成，剩余 legacy 数据：');
  for (const table of ['wordbook', 'study_record', 'recognition_record']) {
    const remaining =
      queryAll(db, `SELECT COUNT(*) AS c FROM ${table} WHERE owner = ?`, [LEGACY_OWNER])[0]?.c ?? 0;
    console.log(`  ${table}: ${remaining}`);
  }
  console.log('各表 owner 分布：');
  for (const table of ['wordbook', 'study_record', 'recognition_record']) {
    console.log(`  ${table}:`, countByOwner(db, table));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
