/**
 * 版本推送（Electron 主进程）。
 *
 * 版本清单放公开的 Gitee 仓库（raw latest.json），安装包放阿里云 OSS。
 * 这里负责：启动检查、下载、SHA256 校验、安装、跳过/静音/强制更新、
 * 设置持久化和 IPC。纯逻辑在 electron/update-core.mjs，方便 Node 测试。
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { app, BrowserWindow, ipcMain, shell } from "electron";

import * as core from "./update-core.mjs";

/** 公开更新仓库里的清单。改仓库名就改这一行（或用 ASYWL_UPDATE_MANIFEST 覆盖） */
const DEFAULT_MANIFEST_URL = "https://gitee.com/LikQ0317/asy-wl-update/raw/main/latest.json";
const REPO_URL = "https://gitee.com/LikQ0317/the-word";
const UPDATES_REPO_URL = "https://gitee.com/LikQ0317/asy-wl-update";

let initialized = false;
let settings = {
  autoDownload: false,
  silentUpdate: false,
  skippedVersion: "",
  mutedVersion: "",
  /** 当前版本对应的安装包 SHA-256，用于识别「同版本号重新打包」 */
  managedPackage: null,
};
let settingsFile = "";
let downloadAbort = null;
let startupTimer = null;
let quitInstallLaunched = false;
/** 当前清单里的安装包信息（不放进要广播的 state，避免把内部字段发给界面） */
let currentSetup = null;

const state = {
  status: "idle", // idle | checking | up-to-date | available | downloading | downloaded | installing | error
  currentVersion: "",
  latestVersion: null,
  releasedAt: "",
  force: false,
  notes: [],
  history: [],
  size: null,
  progress: 0,
  error: null,
  suppressed: false,
  prompt: false,
  origin: "startup",
  autoDownload: false,
  /** 静默自动更新：自动下载，退出应用时自动安装 */
  silentUpdate: false,
  downloadUrl: null,
  manifestUrl: DEFAULT_MANIFEST_URL,
};

function dataDir() {
  return app.getPath("userData");
}

function manifestUrl() {
  return String(process.env.ASYWL_UPDATE_MANIFEST || DEFAULT_MANIFEST_URL).trim();
}

function allowHttp() {
  return process.env.ASYWL_UPDATE_ALLOW_HTTP === "1";
}

function updatesDisabled() {
  return process.env.ASYWL_DISABLE_UPDATE_CHECK === "1" || process.platform !== "win32";
}

function normalizeManagedPackage(raw) {
  if (!raw || typeof raw !== "object") return null;
  const version = String(raw.version || "").trim();
  const sha256 = String(raw.sha256 || "").trim().toLowerCase();
  if (!version || !/^[a-f0-9]{64}$/.test(sha256)) return null;
  return { version, sha256 };
}

function loadSettings() {
  settingsFile = path.join(dataDir(), "update-settings.json");
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile, "utf-8"));
    settings = {
      autoDownload: Boolean(raw?.autoDownload),
      // 默认先询问；旧配置没有该字段时也视为关闭
      silentUpdate: Boolean(raw?.silentUpdate),
      skippedVersion: String(raw?.skippedVersion || ""),
      mutedVersion: String(raw?.mutedVersion || ""),
      managedPackage: normalizeManagedPackage(raw?.managedPackage),
    };
  } catch {
    settings = {
      autoDownload: false,
      silentUpdate: false,
      skippedVersion: "",
      mutedVersion: "",
      managedPackage: null,
    };
  }
}

async function saveSettings() {
  try {
    await fsp.mkdir(dataDir(), { recursive: true });
    const tmp = `${settingsFile}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(settings, null, 2), "utf-8");
    await fsp.rename(tmp, settingsFile);
  } catch (err) {
    console.error(`[update] 保存更新设置失败：${err.message}`);
  }
}

function broadcast() {
  state.autoDownload = settings.autoDownload;
  state.silentUpdate = settings.silentUpdate;
  state.manifestUrl = manifestUrl();
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    win.webContents.send("asywl:update-status", { ...state });
  }
}

function setState(patch) {
  Object.assign(state, patch);
  broadcast();
  return { ...state };
}

function isSkippedOrMuted(version) {
  return (
    String(version) === String(settings.skippedVersion) ||
    String(version) === String(settings.mutedVersion)
  );
}

function appInfo() {
  let pkg = {};
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), "package.json"), "utf-8"));
  } catch {
    /* 读不到就显示空 */
  }
  return {
    name: "AsyWL",
    identifier: "AsyWL",
    version: app.getVersion(),
    copyright: "Copyright © 2026 卢盛兴",
    author: typeof pkg?.author === "string" ? pkg.author : "卢盛兴",
    electron: process.versions.electron || "",
    chrome: process.versions.chrome || "",
    node: process.versions.node || "",
    platform: `${process.platform} ${process.arch}`,
    dataDir: dataDir(),
    repoUrl: REPO_URL,
    updatesRepoUrl: UPDATES_REPO_URL,
    manifestUrl: manifestUrl(),
    updateSupported: process.platform === "win32",
  };
}

function isHttpUrl(value) {
  try {
    const u = new URL(String(value));
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

// ── 检查 ─────────────────────────────────────────────────

async function check({ manual = false } = {}) {
  if (["checking", "downloading", "installing"].includes(state.status)) {
    return { ...state };
  }

  const origin = manual ? "manual" : "startup";
  setState({
    status: "checking",
    error: null,
    origin,
    prompt: false,
    progress: 0,
  });

  let manifest;
  try {
    const raw = await core.fetchJson(manifestUrl(), {});
    manifest = core.normalizeManifest(raw, { allowHttp: allowHttp() });
  } catch (err) {
    return setState({
      status: "error",
      error: err.message || "检查更新失败",
      origin,
      prompt: false,
    });
  }

  const current = app.getVersion();

  const upToDate = () =>
    setState({
      status: "up-to-date",
      currentVersion: current,
      latestVersion: manifest.version,
      releasedAt: manifest.releasedAt,
      force: false,
      notes: [],
      history: manifest.history,
      size: manifest.setup.size,
      downloadUrl: null,
      suppressed: false,
      origin,
      prompt: false,
      error: null,
    });

  // 可用包：主版本与当天修复版，取大于当前版本的最小一个。
  const candidates = [];
  if (core.isNewer(current, manifest.version)) {
    candidates.push({
      version: manifest.version,
      releasedAt: manifest.releasedAt,
      force: manifest.force,
      notes: manifest.notes,
      setup: manifest.setup,
    });
  }
  if (manifest.repair && core.isNewer(current, manifest.repair.version)) {
    candidates.push({
      version: manifest.repair.version,
      releasedAt: manifest.repair.releasedAt,
      force: manifest.repair.force,
      notes: manifest.repair.notes,
      setup: manifest.repair.setup,
    });
  }
  candidates.sort((a, b) => core.compareVersions(a.version, b.version));
  let target = candidates[0] ?? null;

  // 同版本号重新打包：没有更高版本时，比较安装包 SHA。
  if (!target && current === manifest.version) {
    const known = settings.managedPackage;
    if (!known || known.version !== current) {
      settings.managedPackage = { version: current, sha256: manifest.setup.sha256 };
      await saveSettings();
    } else if (known.sha256 !== manifest.setup.sha256) {
      target = {
        version: manifest.version,
        releasedAt: manifest.releasedAt,
        force: manifest.force,
        notes: manifest.notes,
        setup: manifest.setup,
      };
    }
  }

  if (!target) {
    currentSetup = null;
    return upToDate();
  }

  currentSetup = target.setup;
  settings.managedPackage = { version: target.version, sha256: target.setup.sha256 };
  await saveSettings();

  const suppressed = !target.force && isSkippedOrMuted(target.version);
  const next = setState({
    status: "available",
    currentVersion: current,
    latestVersion: target.version,
    releasedAt: target.releasedAt,
    force: target.force,
    notes: target.notes,
    history: manifest.history,
    size: target.setup.size,
    downloadUrl: target.setup.url,
    suppressed,
    // 启动时提醒；手动检查只在「关于」里显示，不弹启动框。
    // 静默自动更新开启时不打断，强制更新除外。
    prompt: origin === "startup" && (target.force || (!suppressed && !settings.silentUpdate)),
    origin,
    error: null,
  });

  if ((settings.silentUpdate || settings.autoDownload) && !suppressed) {
    // 不 await：让「关于」页立刻看到 available/下载进度
    download().catch(() => {});
  }
  return next;
}

// ── 下载 ─────────────────────────────────────────────────

function downloadedFile(version) {
  return path.join(app.getPath("temp"), "AsyWL-update", `AsyWL-Setup-${version}.exe`);
}

/**
 * 下载完成后是否弹启动提示。
 * 静默自动更新开启时下载完不打扰，等退出应用时静默安装；
 * 强制更新例外，必须让用户立即处理。
 */
function downloadedPrompt() {
  if (settings.silentUpdate && !state.force) return false;
  return state.origin === "startup" ? true : state.prompt;
}

async function download() {
  if (!state.latestVersion || !state.downloadUrl) return check({ manual: true });
  if (state.status === "downloading" || state.status === "installing") {
    return { ...state };
  }
  if (!currentSetup) return check({ manual: true });

  const version = state.latestVersion;
  const dest = downloadedFile(version);
  setState({ status: "downloading", progress: 0, error: null });

  try {
    await fsp.mkdir(path.dirname(dest), { recursive: true });

    // 已经下载过且哈希对得上就直接复用
    if (fs.existsSync(dest)) {
      const existing = await core.sha256File(dest);
      if (existing === currentSetup.sha256) {
        return setState({
          status: "downloaded",
          progress: 1,
          error: null,
          prompt: downloadedPrompt(),
        });
      }
      await fsp.unlink(dest).catch(() => {});
    }

    downloadAbort?.abort();
    downloadAbort = new AbortController();
    let lastAt = 0;

    await core.downloadFile(state.downloadUrl, dest, {
      signal: downloadAbort.signal,
      onProgress: ({ received, total }) => {
        const now = Date.now();
        if (now - lastAt < 250 && received !== total) return;
        lastAt = now;
        const progress = total > 0 ? Math.min(1, received / total) : 0;
        state.progress = progress;
        broadcast();
      },
    });

    const actual = await core.sha256File(dest);
    if (actual !== currentSetup.sha256) {
      await fsp.unlink(dest).catch(() => {});
      throw new Error("安装包校验失败，文件可能不完整，请重试");
    }

    return setState({
      status: "downloaded",
      progress: 1,
      error: null,
      prompt: downloadedPrompt(),
    });
  } catch (err) {
    if (downloadAbort?.signal.aborted) {
      // 跳过/静音/取消已经改过状态了，别把它们又覆盖回 available + 提醒
      if (state.status !== "downloading") return { ...state };
      return setState({
        status: "available",
        progress: 0,
        error: null,
        prompt:
          settings.silentUpdate && !state.force
            ? false
            : state.origin === "startup" && !state.suppressed,
      });
    }
    await fsp.unlink(dest).catch(() => {});
    return setState({
      status: "error",
      progress: 0,
      error: err.message || "下载安装包失败",
      prompt: settings.silentUpdate && !state.force ? false : state.origin === "startup",
    });
  } finally {
    downloadAbort = null;
  }
}

function cancelDownload() {
  downloadAbort?.abort();
}

// ── 安装 ─────────────────────────────────────────────────

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/**
 * 退出应用时的静默安装：对已下载且校验过的新版本用 NSIS 的 /S 参数安装。
 *
 * AsyWL 安装器是 perMachine（RequestExecutionLevel admin），普通权限的
 * child_process.spawn 会直接 EACCES，所以走 PowerShell 的 RunAs 提权。
 * 仍会弹一次 Windows UAC 管理员授权，但不会显示安装向导。
 */
function installOnQuit() {
  if (quitInstallLaunched) return;
  if (!state.latestVersion) return;
  const file = downloadedFile(state.latestVersion);
  const should = core.shouldInstallOnQuit({
    silentUpdate: settings.silentUpdate,
    status: state.status,
    latestVersion: state.latestVersion,
    fileExists: fs.existsSync(file),
  });
  if (!should) return;

  quitInstallLaunched = true;
  try {
    const child = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        `Start-Process -FilePath ${psQuote(file)} -ArgumentList '/S' -Verb RunAs`,
      ],
      { detached: true, stdio: "ignore", windowsHide: true }
    );
    child.unref();
  } catch (err) {
    console.error(`[update] 退出时静默安装失败：${err.message}`);
  }
}

async function install() {
  const version = state.latestVersion;
  if (!version) return { ...state };
  const file = downloadedFile(version);
  if (!fs.existsSync(file)) {
    return setState({ status: "error", error: "安装包不存在，请重新下载", prompt: false });
  }

  setState({ status: "installing", prompt: false });
  try {
    // shell.openPath 走 ShellExecute：perMachine 安装器会自动触发 UAC 并显示安装向导
    const result = await shell.openPath(file);
    if (result) throw new Error(result);
    setTimeout(() => app.quit(), 700);
    return { ...state };
  } catch (err) {
    return setState({
      status: "error",
      error: `启动安装程序失败：${err.message}`,
      prompt: false,
    });
  }
}

// ── 跳过 / 静音 / 稍后 ────────────────────────────────────

async function skip() {
  if (state.force) return { ...state };
  if (state.latestVersion) settings.skippedVersion = state.latestVersion;
  await saveSettings();
  cancelDownload();
  return setState({
    status: "available",
    suppressed: true,
    prompt: false,
    progress: 0,
    error: null,
  });
}

async function mute() {
  if (state.force) return { ...state };
  if (state.latestVersion) settings.mutedVersion = state.latestVersion;
  await saveSettings();
  cancelDownload();
  return setState({
    status: "available",
    suppressed: true,
    prompt: false,
    progress: 0,
    error: null,
  });
}

function remindLater() {
  return setState({ prompt: false });
}

async function setAutoDownload(value) {
  settings.autoDownload = Boolean(value);
  await saveSettings();
  broadcast();
  return { ...settings };
}

async function setSilentUpdate(value) {
  settings.silentUpdate = Boolean(value);
  await saveSettings();
  broadcast();
  if (
    settings.silentUpdate &&
    state.status === "available" &&
    !state.suppressed &&
    state.downloadUrl
  ) {
    download().catch(() => {});
  }
  return { ...settings };
}

function openExternal(url) {
  if (!isHttpUrl(url)) return false;
  shell.openExternal(String(url));
  return true;
}

// ── 初始化 ───────────────────────────────────────────────

function registerIpc() {
  ipcMain.handle("asywl:get-app-info", () => appInfo());
  ipcMain.handle("asywl:update-get-state", () => ({ ...state }));
  ipcMain.handle("asywl:update-get-settings", () => ({ ...settings }));
  ipcMain.handle("asywl:update-check", (_e, opts) => check({ manual: Boolean(opts?.manual) }));
  ipcMain.handle("asywl:update-download", () => download());
  ipcMain.handle("asywl:update-cancel", () => {
    cancelDownload();
    return true;
  });
  ipcMain.handle("asywl:update-install", () => install());
  ipcMain.handle("asywl:update-skip", () => skip());
  ipcMain.handle("asywl:update-mute", () => mute());
  ipcMain.handle("asywl:update-remind-later", () => remindLater());
  ipcMain.handle("asywl:update-set-auto-download", (_e, value) => setAutoDownload(value));
  ipcMain.handle("asywl:update-set-silent-update", (_e, value) => setSilentUpdate(value));
  ipcMain.handle("asywl:open-external", (_e, url) => openExternal(url));
  ipcMain.handle("asywl:quit-app", () => {
    app.quit();
    return true;
  });
}

export function init() {
  if (initialized) return;
  initialized = true;
  loadSettings();
  state.currentVersion = app.getVersion();
  state.autoDownload = settings.autoDownload;
  state.silentUpdate = settings.silentUpdate;
  state.manifestUrl = manifestUrl();
  registerIpc();
  app.on("before-quit", installOnQuit);

  if (!updatesDisabled()) {
    startupTimer = setTimeout(() => {
      check({ manual: false }).catch(() => {});
    }, 4000);
    if (startupTimer.unref) startupTimer.unref();
  }
}

export { check, appInfo };
