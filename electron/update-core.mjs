/**
 * 版本推送的纯 Node 核心：版本比较、更新清单校验、HTTP 下载。
 *
 * 不依赖 Electron，方便 scripts/test-update.mjs 直接跑。Electron 主进程的
 * electron/updater.mjs 负责状态机、设置和 IPC。
 *
 * 更新清单（公开 Gitee 仓库的 latest.json）大致长这样：
 * {
 *   "version": "1.3.0",
 *   "releasedAt": "2026-12-04",
 *   "force": false,
 *   "notes": [{ "type": "new", "text": "新增..." }],
 *   "history": [{ "version": "1.3.0", "date": "...", "notes": [...] }],
 *   "setup": { "url": "https://.../AsyWL-Setup.exe", "size": 123, "sha256": "..." }
 * }
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import https from "node:https";
import crypto from "node:crypto";

const MAX_REDIRECTS = 8;
const DEFAULT_TIMEOUT = 30_000;

// ── 版本号 ───────────────────────────────────────────────

/**
 * 语义化一点的版本比较。1.3.0 > 1.2.9；1.3.0-beta < 1.3.0。
 * 不是完整 semver，够判断更新即可。
 */
export function compareVersions(a, b) {
  const parse = (v) => {
    const str = String(v || "")
      .trim()
      .replace(/^v/i, "");
    const [core, pre = ""] = str.split("-", 2);
    const nums = core.split(".").map((n) => {
      const x = Number.parseInt(n, 10);
      return Number.isFinite(x) ? x : 0;
    });
    while (nums.length < 4) nums.push(0);
    return { nums: nums.slice(0, 4), pre };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 4; i++) {
    if (x.nums[i] !== y.nums[i]) return x.nums[i] > y.nums[i] ? 1 : -1;
  }
  // 有预发布后缀的比正式版小
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre > y.pre ? 1 : -1;
}

export function isNewer(current, latest) {
  return compareVersions(latest, current) > 0;
}

// ── 清单校验 ─────────────────────────────────────────────

const NOTE_TYPES = new Set(["new", "update", "fix", "other"]);

function cleanNotes(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (!item) continue;
    const text = String(item.text || item.note || "").trim();
    if (!text) continue;
    const type = NOTE_TYPES.has(item.type) ? item.type : "update";
    out.push({ type, text: text.slice(0, 2000) });
  }
  return out;
}

function cleanHistory(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (!item) continue;
    const version = String(item.version || "").trim();
    if (!version) continue;
    out.push({
      version,
      date: String(item.date || item.releasedAt || "").trim(),
      force: Boolean(item.force),
      notes: cleanNotes(item.notes),
    });
  }
  return out.slice(0, 50);
}

function isHttpUrl(value, allowHttp) {
  try {
    const url = new URL(String(value));
    if (url.protocol === "https:") return true;
    return Boolean(allowHttp) && url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * @param {object} raw 从 latest.json 读到的对象
 * @param {{allowHttp?: boolean}} [opts]
 */
export function normalizeManifest(raw, opts = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("更新清单不是合法对象");
  }
  const version = String(raw.version || "")
    .trim()
    .replace(/^v/i, "");
  if (!/^\d+\.\d+\.\d+(?:\.\d+)?(?:[-+].*)?$/.test(version)) {
    throw new Error("更新清单里的版本号不合法");
  }

  const normalizeSetup = (rawSetup) => {
    const setup = rawSetup && typeof rawSetup === "object" ? rawSetup : {};
    const url = String(setup.url || "").trim();
    if (!isHttpUrl(url, opts.allowHttp)) {
      throw new Error("更新清单里的安装包地址不合法（只允许 HTTPS）");
    }

    const sha256 = String(setup.sha256 || "")
      .trim()
      .toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(sha256)) {
      throw new Error("更新清单缺少合法的 SHA256");
    }

    const size = Number(setup.size);
    if (Number.isFinite(size) && size < 0) throw new Error("安装包大小不合法");
    return {
      url,
      size: Number.isFinite(size) ? size : null,
      sha256,
    };
  };

  let repair = null;
  if (raw.repair && typeof raw.repair === "object") {
    const repairVersion = String(raw.repair.version || "")
      .trim()
      .replace(/^v/i, "");
    if (!/^\d+\.\d+\.\d+(?:\.\d+)?(?:[-+].*)?$/.test(repairVersion)) {
      throw new Error("修复版版本号不合法");
    }
    if (compareVersions(repairVersion, version) <= 0) {
      throw new Error("修复版版本号必须大于主版本");
    }
    repair = {
      version: repairVersion,
      releasedAt: String(raw.repair.releasedAt || "").trim(),
      force: Boolean(raw.repair.force),
      notes: cleanNotes(raw.repair.notes),
      setup: normalizeSetup(raw.repair.setup),
    };
  }

  return {
    version,
    releasedAt: String(raw.releasedAt || raw.date || "").trim(),
    force: Boolean(raw.force),
    notes: cleanNotes(raw.notes),
    history: cleanHistory(raw.history),
    setup: normalizeSetup(raw.setup),
    repair,
  };
}

/**
 * 这个版本是否应该提醒。
 * force 永远提醒；用户跳过/静音过的版本不再提醒（手动检查时由调用方决定是否展示）。
 */
export function isSuppressed(manifest, settings, { manual = false } = {}) {
  if (manifest.force) return false;
  const skipped = String(settings?.skippedVersion || "");
  const muted = String(settings?.mutedVersion || "");
  if (manifest.version !== skipped && manifest.version !== muted) return false;
  // 手动检查时仍然把信息给用户看，只是提示他之前跳过了
  return manual ? false : true;
}

/** 只保留「新增/更新」两类 —— 更新日志不展示修复项 */
export function featureNotes(notes) {
  return (notes || []).filter((n) => n.type === "new" || n.type === "update");
}

// ── HTTP ────────────────────────────────────────────────

function requestOptions(url, extraHeaders = {}) {
  const u = new URL(url);
  const isGitee = u.hostname === "gitee.com" || u.hostname.endsWith(".gitee.com");
  return {
    protocol: u.protocol,
    hostname: u.hostname,
    port: u.port || (u.protocol === "https:" ? 443 : 80),
    path: `${u.pathname}${u.search}`,
    headers: {
      "user-agent": "AsyWL-Updater/1.0",
      accept: "*/*",
      // Gitee 的 raw / 附件走 CDN 时对 Referer 比较敏感
      ...(isGitee ? { referer: "https://gitee.com/" } : {}),
      ...extraHeaders,
    },
  };
}

function openStream(url, { timeout = DEFAULT_TIMEOUT, signal, headers } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("已取消"));
    const u = new URL(url);
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.get(requestOptions(url, headers), (res) => resolve({ res, req }));
    req.setTimeout(timeout, () => req.destroy(new Error("连接超时")));
    req.on("error", reject);
    const onAbort = () => req.destroy(new Error("已取消"));
    signal?.addEventListener("abort", onAbort, { once: true });
    req.on("close", () => signal?.removeEventListener("abort", onAbort));
  });
}

/** GET 一个 JSON，自动跟随重定向 */
export async function fetchJson(url, opts = {}) {
  let current = url;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const { res, req } = await openStream(current, opts);
    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      req.destroy();
      current = new URL(res.headers.location, current).toString();
      continue;
    }
    if (status !== 200) {
      res.resume();
      req.destroy();
      throw new Error(`更新服务器返回 HTTP ${status}`);
    }
    let raw = "";
    for await (const chunk of res) raw += chunk;
    try {
      return JSON.parse(raw);
    } catch {
      throw new Error("更新清单不是合法 JSON");
    }
  }
  throw new Error("更新服务器重定向次数过多");
}

/** 下载文件到 dest，自动跟随重定向；先写 .part，成功后再改名 */
export async function downloadFile(url, dest, { onProgress, signal, headers } = {}) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  let current = url;

  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const { res, req } = await openStream(current, { signal, headers });
    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      req.destroy();
      current = new URL(res.headers.location, current).toString();
      continue;
    }
    if (status !== 200) {
      res.resume();
      req.destroy();
      throw new Error(`下载安装包失败：HTTP ${status}`);
    }

    const total = Number(res.headers["content-length"]) || 0;
    let received = 0;
    const out = fs.createWriteStream(part);
    const finished = new Promise((resolve, reject) => {
      out.on("error", reject);
      out.on("finish", resolve);
    });
    try {
      for await (const chunk of res) {
        if (signal?.aborted) throw new Error("已取消");
        received += chunk.length;
        if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
        onProgress?.({ received, total });
      }
      out.end();
      await finished;
    } catch (err) {
      out.destroy();
      await fsp.unlink(part).catch(() => {});
      throw err;
    }
    req.destroy();
    await fsp.rename(part, dest);
    return { size: received, total };
  }
  throw new Error("下载重定向次数过多");
}

export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(file);
    stream.on("data", (d) => hash.update(d));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/**
 * 退出应用时是否应该静默安装（纯逻辑，方便测试）。
 * 必须同时满足：静默更新开启、安装包已下载完成、版本号有效、文件还在。
 */
export function shouldInstallOnQuit({ silentUpdate, status, latestVersion, fileExists }) {
  return (
    Boolean(silentUpdate) &&
    status === "downloaded" &&
    Boolean(latestVersion) &&
    Boolean(fileExists)
  );
}
