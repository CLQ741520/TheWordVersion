// AsyWL（AsyWordLearning）· 忆廿 — Electron 主进程
// 启动内置的 Express 服务（前端静态文件 + API），再用窗口加载本地地址。
import { app, BrowserWindow, Menu, dialog, shell, session } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import crypto from 'node:crypto';

import * as updater from './updater.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;

app.setName('AsyWL');

// 测试/隔离环境：可用 ASYWL_USER_DATA_DIR 或 --asywl-user-data-dir 指定数据目录。
// 必须在 requestSingleInstanceLock 与任何 getPath('userData') 之前设置。
const userDataOverride =
  process.env.ASYWL_USER_DATA_DIR || app.commandLine.getSwitchValue('asywl-user-data-dir');
if (userDataOverride) {
  const resolved = path.resolve(userDataOverride);
  fs.mkdirSync(resolved, { recursive: true });
  app.setPath('userData', resolved);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let serverPort = 0;
let desktopClientId = '';
let quitting = false;

/**
 * 持久化桌面设备 ID。
 * Electron 每次启动端口不同，localStorage 按 origin（含端口）隔离，不能依赖它。
 */
function readClientId(file) {
  try {
    const value = fs.readFileSync(file, 'utf8').trim();
    if (CLIENT_ID_PATTERN.test(value)) return value;
  } catch {
    // 文件不存在或不可读
  }
  return '';
}

function getOrCreateDesktopClientId(userData) {
  const file = path.join(userData, 'client-id');
  const backup = `${file}.bak`;

  // 主文件损坏时回退备份，避免"换新设备 ID → 旧数据看不见"
  const primary = readClientId(file);
  const id = primary || readClientId(backup) || crypto.randomUUID();

  // 主文件缺失或损坏时重建（原子写：先写临时文件再改名，避免崩溃留下半截文件）
  if (primary !== id) {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, id, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  try {
    fs.writeFileSync(backup, id, { mode: 0o600 });
  } catch {
    // 备份失败不影响主文件
  }
  return id;
}

/** 让系统分配一个空闲端口，避免与本地其他服务冲突 */
function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** 解析 .env 文本并注入 process.env（不覆盖已有的值） */
function loadEnvFile(file) {
  const content = fs.readFileSync(file, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([\w.-]+)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

/**
 * 环境变量查找顺序：
 * 1. 用户数据目录下的 .env（推荐：首次运行后可自行填写百度 OCR 密钥）
 * 2. 安装包资源目录 resources/env/.env（构建时本地存在则一并带上）
 * 3. 开发环境项目根目录的 .env
 */
function findEnvFile() {
  const candidates = [path.join(app.getPath('userData'), '.env')];
  if (app.isPackaged) {
    candidates.push(path.join(process.resourcesPath, 'env', '.env'));
  } else {
    candidates.push(path.join(__dirname, '..', '.env'));
  }
  return candidates.find((file) => fs.existsSync(file)) ?? null;
}

function waitForHealth(port, attempts = 80) {
  return new Promise((resolve, reject) => {
    let remaining = attempts;
    const tick = () => {
      const req = http.get(
        { host: '127.0.0.1', port, path: '/api/health', timeout: 1000 },
        (res) => {
          res.resume();
          if (res.statusCode === 200) resolve();
          else retry();
        }
      );
      req.on('timeout', () => req.destroy());
      req.on('error', retry);
    };
    const retry = () => {
      remaining -= 1;
      if (remaining <= 0) {
        reject(new Error('内置服务启动超时'));
      } else {
        setTimeout(tick, 250);
      }
    };
    tick();
  });
}

async function startServer() {
  const userData = app.getPath('userData');
  const dataDir = path.join(userData, 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const envFile = findEnvFile();
  if (envFile) loadEnvFile(envFile);

  // 设备 ID 必须在导入服务端之前准备好：旧库迁移时据此归属旧数据
  desktopClientId = getOrCreateDesktopClientId(userData);
  process.env.LEGACY_OWNER_TARGET = desktopClientId;

  const port = await findFreePort();
  serverPort = port;
  process.env.PORT = String(port);
  process.env.HOST = '127.0.0.1';
  process.env.NODE_ENV = 'production';
  process.env.SQLITE_DB_PATH = path.join(dataDir, 'word_app.db');
  // 供内置服务的 /api/health 回报版本号（浏览器模式也在用）
  process.env.APP_VERSION = app.getVersion();

  // electron-dist/server.mjs 由 scripts/build-electron-server.mjs 生成
  const serverFile = path.join(__dirname, '..', 'electron-dist', 'server.mjs');
  if (!fs.existsSync(serverFile)) {
    throw new Error('缺少 electron-dist/server.mjs，请先运行 npm run electron:build-server');
  }
  await import(pathToFileURL(serverFile).href);
  await waitForHealth(port);
}

function createWindow() {
  // 开发模式使用源码目录图标；打包后窗口图标由可执行文件本身提供
  const devIcon = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'AsyWL · 忆廿',
    autoHideMenuBar: true,
    show: false,
    backgroundColor: '#ffffff',
    ...(fs.existsSync(devIcon) ? { icon: devIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // 外部链接交给系统浏览器，不在应用内开新窗口
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1')) return { action: 'allow' };
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadURL(
    `http://127.0.0.1:${serverPort}/?asywl-client-id=${encodeURIComponent(desktopClientId)}`
  );
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);

  // 跟读录音：显式允许页面使用麦克风（media 权限）。
  // Windows 上还需用户在「设置 → 隐私和安全性 → 麦克风」中允许桌面应用访问麦克风。
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'media');
  });
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => permission === 'media');

  try {
    await startServer();

    // 兜底：即使渲染层 localStorage 写入失败或 URL 参数丢失，
    // 所有发往本次内置服务的请求也会携带正确的设备 ID。
    session.defaultSession.webRequest.onBeforeSendHeaders(
      { urls: [`http://127.0.0.1:${serverPort}/*`] },
      (details, callback) => {
        const headers = details.requestHeaders || {};
        headers['X-Client-Id'] = desktopClientId;
        callback({ requestHeaders: headers });
      }
    );

    // 注册版本推送 IPC / 启动检查（必须在窗口加载前完成）
    updater.init();

    createWindow();
  } catch (error) {
    const detail = error instanceof Error ? error.stack || error.message : String(error);
    const logFile = path.join(app.getPath('userData'), 'asywl-main.log');
    try {
      fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${detail}\n`);
    } catch {
      // 日志写入失败不影响提示
    }
    dialog.showErrorBox(
      'AsyWL 启动失败',
      `${error instanceof Error ? error.message : String(error)}\n\n日志：${logFile}\n请将日志反馈给开发者。`
    );
    app.quit();
    return;
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  quitting = true;
});
