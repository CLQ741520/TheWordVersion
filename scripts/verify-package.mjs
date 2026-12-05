// 打包产物校验：检查 asar 内容、关键资源、安装包与版本号。
// 在 electron-builder 完成之后运行。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as asar from '@electron/asar';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RELEASE = path.join(ROOT, 'release');
const UNPACKED = path.join(RELEASE, 'win-unpacked');
const ASAR = path.join(UNPACKED, 'resources', 'app.asar');
const MIN_INSTALLER_BYTES = 100 * 1024 * 1024;

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const isPublic =
  process.argv.includes('--public') || process.env.ASYWL_PUBLIC_BUILD === '1';

const failures = [];
const pass = (msg) => console.log(`  ✓ ${msg}`);
const fail = (msg) => {
  failures.push(msg);
  console.error(`  ✗ ${msg}`);
};

const archivePath = (entry) => entry.replace(/^\//, '').split('/').join(path.sep);

console.log(`\n[1/4] 检查 app.asar（版本 ${version}）`);
let files = [];
if (!fs.existsSync(ASAR)) {
  fail(`app.asar 不存在：${path.relative(ROOT, ASAR)}`);
} else {
  pass('app.asar 存在');
  files = asar.listPackage(ASAR).map((entry) => entry.replace(/\\/g, '/'));
  for (const required of [
    '/electron/main.mjs',
    '/electron/preload.cjs',
    '/electron/updater.mjs',
    '/electron/update-core.mjs',
    '/electron-dist/server.mjs',
    '/dist/index.html',
  ]) {
    if (files.includes(required)) pass(`包含 ${required}`);
    else fail(`缺少 ${required}`);
  }

  const embeddedPkg = JSON.parse(asar.extractFile(ASAR, 'package.json').toString('utf8'));
  if (embeddedPkg.version === version) pass(`asar 内版本号一致：${embeddedPkg.version}`);
  else fail(`asar 内版本号不一致：${embeddedPkg.version}（期望 ${version}）`);

  const mainJs = files.filter((entry) => /^\/dist\/assets\/index-.*\.js$/.test(entry));
  if (mainJs.length === 0) {
    fail('asar 内未找到前端主包 dist/assets/index-*.js');
  } else {
    const code = asar.extractFile(ASAR, archivePath(mainJs[0])).toString('utf8');
    if (code.includes('8.134.124.64')) fail('asar 内前端包含远端 API 地址 8.134.124.64');
    else pass('asar 内前端使用本地 API（无远端地址）');
    if (code.includes('__APP_VERSION__')) fail('asar 内前端存在未替换的 __APP_VERSION__');
    else pass('asar 内版本号已注入');
  }
}

console.log('\n[2/4] 检查解包资源');
const envFile = path.join(UNPACKED, 'resources', 'env', '.env');
const checks = [
  ['SQLite wasm', path.join(UNPACKED, 'resources', 'app.asar.unpacked', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')],
  ['主程序 AsyWL.exe', path.join(UNPACKED, 'AsyWL.exe')],
];
for (const [label, file] of checks) {
  if (fs.existsSync(file)) pass(`${label} 存在`);
  else fail(`${label} 缺失：${path.relative(ROOT, file)}`);
}

if (isPublic) {
  if (fs.existsSync(envFile)) {
    fail(`公开构建携带了 resources/env/.env（可能泄露密钥）：${path.relative(ROOT, envFile)}`);
  } else {
    pass('公开构建未携带 .env（OCR / 数据库密钥不会泄露）');
  }
} else if (fs.existsSync(envFile)) {
  pass('运行环境配置 resources/env/.env 存在（本地构建）');
} else {
  fail(`运行环境配置 resources/env/.env 缺失：${path.relative(ROOT, envFile)}`);
}

console.log('\n[3/4] 检查安装包');
const installer = path.join(RELEASE, `AsyWL-Setup-${version}.exe`);
const portable = path.join(RELEASE, `AsyWL-Portable-${version}.exe`);
if (!fs.existsSync(installer)) {
  fail(`安装包不存在：${path.relative(ROOT, installer)}`);
} else {
  const size = fs.statSync(installer).size;
  if (size > MIN_INSTALLER_BYTES) pass(`安装包存在，大小 ${(size / 1024 / 1024).toFixed(1)} MB`);
  else fail(`安装包过小：${(size / 1024 / 1024).toFixed(1)} MB`);

  try {
    const output = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `(Get-Item -LiteralPath '${installer}').VersionInfo.FileVersion`,
      ],
      { encoding: 'utf8' }
    ).trim();
    if (output.startsWith(version)) pass(`安装包文件版本：${output}`);
    else fail(`安装包文件版本不匹配：${output || '(空)'}（期望 ${version}）`);
  } catch (error) {
    fail(`读取安装包文件版本失败：${error instanceof Error ? error.message : String(error)}`);
  }
}

if (fs.existsSync(portable)) {
  fail(`检测到本版本 Portable 产物：${path.relative(ROOT, portable)}（已声明不再构建免安装版）`);
} else {
  pass('未生成 Portable 免安装版');
}

console.log('\n[4/4] 检查 win-unpacked 未残留 Android 前端');
if (files.length > 0) {
  const htmlEntry = asar.extractFile(ASAR, 'dist/index.html').toString('utf8');
  if (htmlEntry.includes('8.134.124.64')) fail('asar 内 index.html 含远端地址');
  else pass('asar 内 index.html 干净');
}

console.log('');
if (failures.length > 0) {
  console.error(`产物校验失败：${failures.length} 项`);
  process.exit(1);
}
console.log('产物校验通过。');
