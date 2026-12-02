// 清空 __legacy__ 旧数据（保留共享词典缓存 word_info）
// 必须在服务停止时运行：sql.js 整库加载/整库写回，并发会互相覆盖
// 用法: node scripts/clear-legacy-data.mjs --db data/word_app.db [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const getArg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const dbPath = path.resolve(getArg('--db', path.join(__dirname, '..', 'data', 'word_app.db')));
const dryRun = args.includes('--dry-run');

if (!fs.existsSync(dbPath)) {
  console.error('数据库不存在:', dbPath);
  process.exit(1);
}

const SQL = await initSqlJs({
  locateFile: (file) => path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', file),
});

const countAll = (db) => {
  const stmt = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM wordbook WHERE owner = '__legacy__') AS wordbook,
      (SELECT COUNT(*) FROM study_record WHERE owner = '__legacy__') AS study,
      (SELECT COUNT(*) FROM recognition_record WHERE owner = '__legacy__') AS recognition,
      (SELECT COUNT(*) FROM word_recognition) AS word_recognition,
      (SELECT COUNT(*) FROM word_info) AS word_info
  `);
  const row = stmt.step() ? stmt.getAsObject() : {};
  stmt.free();
  return row;
};

const db = new SQL.Database(fs.readFileSync(dbPath));
console.log('清空前:', countAll(db));

if (dryRun) {
  console.log('dry-run：未修改数据库');
  db.close();
  process.exit(0);
}

const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const backupPath = `${dbPath}.bak-before-clear-${ts}`;
fs.copyFileSync(dbPath, backupPath);
console.log('已备份:', backupPath);

db.run('BEGIN');
db.run("DELETE FROM word_recognition WHERE record_id IN (SELECT id FROM recognition_record WHERE owner = '__legacy__')");
db.run("DELETE FROM word_recognition WHERE record_id NOT IN (SELECT id FROM recognition_record)");
db.run("DELETE FROM wordbook WHERE owner = '__legacy__'");
db.run("DELETE FROM study_record WHERE owner = '__legacy__'");
db.run("DELETE FROM recognition_record WHERE owner = '__legacy__'");
db.run('COMMIT');

fs.writeFileSync(dbPath, Buffer.from(db.export()));
db.close();

const verify = new SQL.Database(fs.readFileSync(dbPath));
console.log('清空后:', countAll(verify));
verify.close();
console.log('完成');
