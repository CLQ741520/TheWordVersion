// 桌面版构建产物校验。
// 目标：在 electron-builder 打包前发现“把 Android/远端配置打进 Windows 安装包”这类问题。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const REMOTE_API_MARKERS = ['8.134.124.64'];

const failures = [];
const pass = (msg) => console.log(`  ✓ ${msg}`);
const fail = (msg) => {
  failures.push(msg);
  console.error(`  ✗ ${msg}`);
};

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

console.log('\n[1/4] 检查前端产物 dist/');
if (!fs.existsSync(DIST)) {
  fail('dist/ 不存在，请先执行 npm run build');
} else {
  const indexHtml = path.join(DIST, 'index.html');
  if (fs.existsSync(indexHtml)) pass('dist/index.html 存在');
  else fail('dist/index.html 缺失');

  const textFiles = walk(DIST).filter((file) =>
    ['.js', '.mjs', '.css', '.html', '.json', '.txt'].includes(path.extname(file).toLowerCase())
  );
  const leaks = [];
  const unreplaced = [];
  for (const file of textFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    for (const marker of REMOTE_API_MARKERS) {
      if (content.includes(marker)) leaks.push(`${rel} 含远端地址 ${marker}`);
    }
    if (content.includes('VITE_API_BASE')) unreplaced.push(`${rel} 含未替换的 VITE_API_BASE`);
    if (content.includes('__APP_VERSION__')) unreplaced.push(`${rel} 含未替换的 __APP_VERSION__`);
  }
  if (leaks.length === 0) pass('dist/ 不含远端 API 地址');
  else leaks.forEach(fail);
  if (unreplaced.length === 0) pass('dist/ 无未替换的构建变量');
  else unreplaced.forEach(fail);
}

console.log('\n[2/4] 检查内置服务端 electron-dist/server.mjs');
const serverBundle = path.join(ROOT, 'electron-dist', 'server.mjs');
if (!fs.existsSync(serverBundle)) {
  fail('electron-dist/server.mjs 不存在，请先执行 npm run electron:build-server');
} else {
  const code = fs.readFileSync(serverBundle, 'utf8');
  pass('electron-dist/server.mjs 存在');
  if (code.includes('X-Client-Id')) pass('服务端包含设备隔离（X-Client-Id）');
  else fail('服务端缺少设备隔离逻辑（X-Client-Id）');
  if (code.includes('/api/health')) pass('服务端包含 /api/health');
  else fail('服务端缺少 /api/health');
}

console.log('\n[3/4] 检查 electron-builder 配置');
const builderYml = path.join(ROOT, 'electron-builder.yml');
if (!fs.existsSync(builderYml)) {
  fail('electron-builder.yml 不存在');
} else {
  const config = fs.readFileSync(builderYml, 'utf8');
  if (/^\s*portable\s*:/m.test(config) || /-\s*target:\s*portable\b/.test(config)) {
    fail('electron-builder.yml 仍包含 portable 目标（已声明只构建 NSIS 安装版）');
  } else {
    pass('未配置 portable 目标');
  }
  if (/^\s*perMachine:\s*true\s*$/m.test(config)) pass('NSIS perMachine: true（为所有用户安装）');
  else fail('NSIS 未启用 perMachine: true');
  if (/^\s*include:\s*build\/installer\.nsh\s*$/m.test(config)) pass('NSIS 使用自定义 build/installer.nsh');
  else fail('NSIS 未引用 build/installer.nsh');
}

console.log('\n[4/4] 检查安装器脚本');
const installerNsh = path.join(ROOT, 'build', 'installer.nsh');
if (!fs.existsSync(installerNsh)) {
  fail('build/installer.nsh 不存在');
} else {
  const nsh = fs.readFileSync(installerNsh, 'utf8');
  pass('build/installer.nsh 存在');
  if (nsh.includes('customCheckAppRunning')) pass('定义了 customCheckAppRunning 宏');
  else fail('installer.nsh 缺少 customCheckAppRunning 宏');
  if (nsh.includes('taskkill /F /T')) pass('包含强制结束进程逻辑');
  else fail('installer.nsh 缺少 taskkill /F /T 逻辑');
}

console.log('');
if (failures.length > 0) {
  console.error(`构建校验失败：${failures.length} 项`);
  process.exit(1);
}
console.log('构建校验通过。');
