// 列出数据库中所有产生过数据的设备 ID（只读，不写库）
// 用法: node scripts/list-devices.mjs [--db data/word_app.db]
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

if (!fs.existsSync(dbPath)) {
  console.error('数据库不存在:', dbPath);
  process.exit(1);
}

const SQL = await initSqlJs({
  locateFile: (file) => path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', file),
});
const db = new SQL.Database(fs.readFileSync(dbPath));

const stmt = db.prepare(`
  SELECT o.owner AS device_id,
    (SELECT COUNT(*) FROM wordbook w WHERE w.owner = o.owner) AS words,
    (SELECT COUNT(*) FROM study_record s WHERE s.owner = o.owner) AS studies,
    (SELECT COUNT(*) FROM recognition_record r WHERE r.owner = o.owner) AS recognitions,
    (SELECT MAX(t) FROM (
        SELECT MAX(created_at) AS t FROM wordbook WHERE owner = o.owner
        UNION ALL SELECT MAX(created_at) FROM study_record WHERE owner = o.owner
        UNION ALL SELECT MAX(created_at) FROM recognition_record WHERE owner = o.owner
    )) AS last_active
  FROM (
    SELECT owner FROM wordbook
    UNION SELECT owner FROM study_record
    UNION SELECT owner FROM recognition_record
  ) o
  WHERE o.owner <> '__legacy__'
  ORDER BY last_active DESC
`);

const rows = [];
while (stmt.step()) rows.push(stmt.getAsObject());
stmt.free();
db.close();

if (rows.length === 0) {
  console.log('没有找到有数据的设备。');
  process.exit(0);
}

console.log(`有数据的设备总数: ${rows.length}`);
console.table(rows);
