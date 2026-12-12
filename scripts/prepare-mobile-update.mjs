#!/usr/bin/env node
/**
 * 生成 Android 独立更新清单（release/mobile-latest.json），并准备 release 目录下的 APK。
 *
 * 只生成文件与打印发布命令，不执行 git 提交。
 * 发布顺序：先把 APK 提交到 Gitee 清单仓库，再推送 mobile-latest.json。
 * 注意：阿里云 OSS 默认域名（*.aliyuncs.com）禁止公网分发 .apk，因此 APK 改由 Gitee raw 托管。
 *
 * 用法：
 *   node scripts/prepare-mobile-update.mjs              # 使用 debug 构建产物
 *   node scripts/prepare-mobile-update.mjs --apk <路径>
 *   node scripts/prepare-mobile-update.mjs --force      # 本次为强制更新
 */
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const releaseDir = path.join(root, "release");
const APK_BASE = "https://gitee.com/LikQ0317/asy-wl-update/raw/main";

function fail(message) {
  console.error(`[mobile-release] ${message}`);
  process.exit(1);
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    fs.createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex")))
      .on("error", reject);
  });
}

const args = process.argv.slice(2);
const force = args.includes("--force");
const apkArgIndex = args.indexOf("--apk");
const apkArg = apkArgIndex >= 0 ? args[apkArgIndex + 1] : null;
const repairArgIndex = args.indexOf("--repair-version");
const repairVersion =
  repairArgIndex >= 0 ? String(args[repairArgIndex + 1] || "").trim() : "";

function versionCodeOf(value) {
  const parsed = /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?$/.exec(value);
  if (!parsed) return 0;
  const base = Number(parsed[1]) * 10000 + Number(parsed[2]) * 100 + Number(parsed[3]);
  return parsed[4] === undefined
    ? base >= 10307
      ? base * 100
      : base
    : base * 100 + Number(parsed[4]);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = String(pkg.version);
const versionCode = versionCodeOf(version);
if (!versionCode) fail(`package.json version 无效：${version}`);

let source = apkArg
  ? path.resolve(root, apkArg)
  : path.join(root, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk");
if (!fs.existsSync(source)) {
  const fallback = path.join(releaseDir, `AsyWL-Android-${version}.apk`);
  if (fs.existsSync(fallback)) source = fallback;
}
if (!fs.existsSync(source)) fail(`找不到 APK：${source}`);

// 先校验签名与版本，避免发布错误包。
execFileSync(process.execPath, [path.join(__dirname, "verify-android-apk.mjs"), source], {
  stdio: "inherit",
});

fs.mkdirSync(releaseDir, { recursive: true });
const target = path.join(releaseDir, `AsyWL-Android-${version}.apk`);
if (path.resolve(source) !== path.resolve(target)) {
  fs.copyFileSync(source, target);
}

const size = fs.statSync(target).size;
const sha256 = await sha256File(target);

const notesFile = path.join(__dirname, "mobile-update-notes.json");
let entry = { date: new Date().toISOString().slice(0, 10), notes: [] };
if (fs.existsSync(notesFile)) {
  const all = JSON.parse(fs.readFileSync(notesFile, "utf8"));
  if (all[version]) entry = all[version];
}
if (!Array.isArray(entry.notes) || entry.notes.length === 0) {
  console.warn(`[mobile-release] 警告：mobile-update-notes.json 中没有 ${version} 的更新说明`);
  entry.notes = [];
}

const manifestPath = path.join(releaseDir, "mobile-latest.json");
let history = [];
if (fs.existsSync(manifestPath)) {
  try {
    const previous = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (Array.isArray(previous.history)) history = previous.history;
  } catch {
    // 旧清单损坏时忽略，重新生成。
  }
}
history = history.filter(
  (item) =>
    item.versionCode !== versionCode &&
    /^\d+\.\d+\.\d+$/.test(String(item.versionName ?? ""))
);
history.unshift({
  versionCode,
  versionName: version,
  date: entry.date,
  force,
  notes: entry.notes,
});

// 当天的修复包：功能与主包一致，仅版本号更高，供已装主版本的用户覆盖安装。
let repair = null;
if (repairVersion) {
  const repairCode = versionCodeOf(repairVersion);
  if (!repairCode || repairCode <= versionCode) {
    fail(`修复版版本号无效或不大于主版本：${repairVersion}`);
  }
  const repairFile = path.join(releaseDir, `AsyWL-Android-${repairVersion}.apk`);
  if (!fs.existsSync(repairFile)) fail(`找不到修复版 APK：${repairFile}`);
  execFileSync(
    process.execPath,
    [
      path.join(__dirname, "verify-android-apk.mjs"),
      repairFile,
      "--expect-version",
      repairVersion,
    ],
    { stdio: "inherit" }
  );
  const repairSize = fs.statSync(repairFile).size;
  const repairSha = await sha256File(repairFile);
  let repairEntry = entry;
  if (fs.existsSync(notesFile)) {
    const all = JSON.parse(fs.readFileSync(notesFile, "utf8"));
    if (all[repairVersion]) repairEntry = all[repairVersion];
  }
  repair = {
    versionCode: repairCode,
    versionName: repairVersion,
    releasedAt: repairEntry.date || entry.date,
    force,
    notes:
      Array.isArray(repairEntry.notes) && repairEntry.notes.length > 0
        ? repairEntry.notes
        : entry.notes,
    apk: {
      url: `${APK_BASE}/AsyWL-Android-${repairVersion}.apk`,
      size: repairSize,
      sha256: repairSha,
    },
  };
}

const manifest = {
  versionCode,
  versionName: version,
  releasedAt: entry.date,
  force,
  notes: entry.notes,
  history,
  apk: {
    url: `${APK_BASE}/AsyWL-Android-${version}.apk`,
    size,
    sha256,
  },
  ...(repair ? { repair } : {}),
};
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log("");
console.log(`[mobile-release] 已生成 ${path.relative(root, target)}`);
console.log(`[mobile-release] 已生成 ${path.relative(root, manifestPath)}`);
console.log(`  版本：${version} (${versionCode})${force ? " · 强制更新" : ""}`);
console.log(`  大小：${(size / 1024 / 1024).toFixed(2)} MB`);
console.log(`  SHA256：${sha256}`);
console.log("");
console.log("下一步（需要手动执行，先提交 APK，再推送清单）：");
console.log(`  1. 把 APK 与清单复制到 Gitee 清单仓库：`);
console.log(`     cp "${path.relative(root, target)}" "D:/Test/Person/asy-wl-update/AsyWL-Android-${version}.apk"`);
console.log(`     cp "release/mobile-latest.json" "D:/Test/Person/asy-wl-update/mobile-latest.json"`);
console.log(`  2. cd D:/Test/Person/asy-wl-update`);
console.log(`     git add AsyWL-Android-${version}.apk mobile-latest.json && git commit -m "移动端更新 v${version}" && git push`);
console.log("     （顺序不能反：APK 必须先可下载，清单最后生效）");
