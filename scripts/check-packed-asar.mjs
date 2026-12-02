// 校验打包产物：asar 内的版本号与前端是否包含最新功能
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as asar from '@electron/asar';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const asarPath = path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar');

if (!fs.existsSync(asarPath)) {
  console.error('未找到 app.asar:', asarPath);
  process.exit(1);
}

const files = asar.listPackage(asarPath).map((f) => f.replace(/\\/g, '/'));
const archivePath = (p) => p.replace(/^\//, '').split('/').join(path.sep);
const assets = files.filter((f) => /^\/dist\/assets\/.*\.js$/.test(f));
console.log('asar 大小:', (fs.statSync(asarPath).size / 1024 / 1024).toFixed(1), 'MB');
console.log('前端资源:', assets.join(', ') || '（无）');

const pkg = JSON.parse(asar.extractFile(asarPath, 'package.json').toString('utf8'));
console.log('asar 内 package.json version:', pkg.version);
console.log('main:', pkg.main);

const serverEntry = files.find((f) => f.includes('electron-dist/server'));
console.log('内置服务:', serverEntry);
if (serverEntry) {
  const serverCode = asar.extractFile(asarPath, archivePath(serverEntry)).toString('utf8');
  console.log('服务端含 /recognition/words 路由:', serverCode.includes('/recognition/words'));
  console.log('服务端含设备隔离:', serverCode.includes('X-Client-Id') && serverCode.includes('owner'));
}

const mainJs = assets.find((f) => /^\/dist\/assets\/index-.*\.js$/.test(f));
if (mainJs) {
  const code = asar.extractFile(asarPath, archivePath(mainJs)).toString('utf8');
  for (const kw of ['导出识别单词', '导出 Excel', '识别单词', 'asywl:client-id', 'X-Client-Id']) {
    console.log(`前端含「${kw}」:`, code.includes(kw));
  }
}
