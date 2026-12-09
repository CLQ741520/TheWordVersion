#!/usr/bin/env node
/**
 * 把 package.json 的版本同步到 Android 构建配置。
 *
 * 版本号支持三段或四段：
 *   1.3.6      -> versionCode 10306（历史版本保持原规则）
 *   1.3.6.1    -> versionCode 1030601（当天修复版：base * 100 + 修复序号）
 *   1.3.7      -> versionCode 1030700（新一天的主版本，避免小于 1.3.6.1）
 *   1.4.0      -> versionCode 1040000
 *
 * 用法：
 *   node scripts/sync-android-version.mjs            # 写入 build.gradle
 *   node scripts/sync-android-version.mjs --check    # 只校验，不一致时退出码 1
 *   node scripts/sync-android-version.mjs --allow-downgrade  # 调试用，允许 versionCode 回退
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const pkgPath = path.join(root, "package.json");
const gradlePath = path.join(root, "android", "app", "build.gradle");
const args = new Set(process.argv.slice(2));

function fail(message) {
  console.error(`[android-version] ${message}`);
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
const version = String(pkg.version ?? "");
const parsed = /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?$/.exec(version);
if (!parsed) {
  fail(`package.json version 必须是 x.y.z 或 x.y.z.n 形式，当前为 "${version}"`);
}
const major = Number(parsed[1]);
const minor = Number(parsed[2]);
const patch = Number(parsed[3]);
const repair = parsed[4] === undefined ? null : Number(parsed[4]);
if (minor >= 100 || patch >= 100 || (repair !== null && repair >= 100)) {
  fail(`minor / patch / 修复序号必须小于 100（当前 ${version}），否则 versionCode 会冲突`);
}
const base = major * 10000 + minor * 100 + patch;
// 1.3.6 是旧规则下已发布的最后一个主版本；从 1.3.7 起主版本也带两位修复位，
// 保证 1.3.7（1030700）大于同一天的 1.3.6.1（1030601）。
const versionCode =
  repair !== null ? base * 100 + repair : base >= 10307 ? base * 100 : base;

let gradle = fs.readFileSync(gradlePath, "utf8");
const codeMatch = /versionCode\s+(\d+)/.exec(gradle);
const nameMatch = /versionName\s+"([^"]+)"/.exec(gradle);
if (!codeMatch || !nameMatch) {
  fail("没有在 android/app/build.gradle 的 defaultConfig 中找到 versionCode / versionName");
}

const currentCode = Number(codeMatch[1]);
const currentName = nameMatch[1];

if (versionCode < currentCode && !args.has("--allow-downgrade")) {
  fail(
    `versionCode 会从 ${currentCode} 回退到 ${versionCode}（${currentName} -> ${version}）。` +
      " Android 不允许降级覆盖安装；确需回退请加 --allow-downgrade。"
  );
}

if (args.has("--check")) {
  if (currentCode !== versionCode || currentName !== version) {
    fail(`build.gradle 版本与 package.json 不一致：当前 ${currentCode} / ${currentName}，期望 ${versionCode} / ${version}`);
  }
  console.log(`[android-version] 一致：${version} (${versionCode})`);
  process.exit(0);
}

gradle = gradle
  .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
  .replace(/versionName\s+"[^"]+"/, `versionName "${version}"`);
fs.writeFileSync(gradlePath, gradle, "utf8");

console.log(
  `[android-version] ${currentName} (${currentCode}) -> ${version} (${versionCode})`
);
