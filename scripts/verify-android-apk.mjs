#!/usr/bin/env node
/**
 * 校验 Android APK：
 *  - 签名证书必须是固定证书（CE:60:8D:...:3F 的 sha256）
 *  - 包名、versionName、versionCode 与 package.json 一致
 *  - 必须声明 REQUEST_INSTALL_PACKAGES
 *
 * 用法：node scripts/verify-android-apk.mjs [apk路径]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const EXPECTED_CERT = "ce608d85a02b9810d4846afa5dd2d9554a6219b0b5254d10b049c68e6c25313f";
const EXPECTED_PACKAGE = "com.lushengxing.asywl";

function fail(message) {
  console.error(`[verify-apk] ${message}`);
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const expectVersionIndex = process.argv.indexOf("--expect-version");
const expectVersion =
  expectVersionIndex >= 0 && process.argv[expectVersionIndex + 1]
    ? String(process.argv[expectVersionIndex + 1])
    : String(pkg.version);
const parsed = /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?$/.exec(expectVersion);
if (!parsed) fail(`期望版本号无效：${expectVersion}`);
const baseCode = Number(parsed[1]) * 10000 + Number(parsed[2]) * 100 + Number(parsed[3]);
const repair = parsed[4] === undefined ? null : Number(parsed[4]);
const expectedCode =
  repair !== null ? baseCode * 100 + repair : baseCode >= 10307 ? baseCode * 100 : baseCode;

const apk = path.resolve(
  process.argv[2] || path.join(root, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk")
);
if (!fs.existsSync(apk)) fail(`APK 不存在：${apk}`);

const sdk =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk");
const buildToolsRoot = path.join(sdk, "build-tools");
if (!fs.existsSync(buildToolsRoot)) fail(`找不到 Android build-tools：${buildToolsRoot}`);
const versions = fs
  .readdirSync(buildToolsRoot)
  .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
  .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
if (!versions.length) fail("build-tools 目录为空");
const buildTools = path.join(buildToolsRoot, versions[0]);
const apksigner = path.join(buildTools, "apksigner.bat");
const aapt2 = path.join(buildTools, "aapt2.exe");

function run(command, args) {
  return execFileSync("cmd.exe", ["/c", command, ...args], {
    encoding: "utf8",
    windowsHide: true,
  });
}

const certOut = run(apksigner, ["verify", "--print-certs", apk]);
const certMatch = /SHA-256 digest:\s*([0-9a-f:]+)/i.exec(certOut);
if (!certMatch) fail("无法从 apksigner 输出中读取证书 SHA-256");
const cert = certMatch[1].replace(/:/g, "").toLowerCase();
if (cert !== EXPECTED_CERT) {
  fail(`签名证书不匹配！\n  实际：${cert}\n  期望：${EXPECTED_CERT}\n  绝不能用新密钥重新打包。`);
}

const badging = run(aapt2, ["dump", "badging", apk]);
const pkgMatch = /package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/.exec(badging);
if (!pkgMatch) fail("无法从 aapt2 输出中读取包信息");
const [, packageName, versionCode, versionName] = pkgMatch;
if (packageName !== EXPECTED_PACKAGE) fail(`包名不匹配：${packageName}`);
if (Number(versionCode) !== expectedCode) {
  fail(`versionCode 不匹配：APK 为 ${versionCode}，期望 ${expectedCode}`);
}
if (versionName !== expectVersion) {
  fail(`versionName 不匹配：APK 为 ${versionName}，期望 ${expectVersion}`);
}

const permissions = run(aapt2, ["dump", "permissions", apk]);
if (!permissions.includes("android.permission.REQUEST_INSTALL_PACKAGES")) {
  fail("APK 缺少 REQUEST_INSTALL_PACKAGES 权限");
}

console.log("[verify-apk] 通过");
console.log(`  文件：${apk}`);
console.log(`  包名：${packageName}`);
console.log(`  版本：${versionName} (${versionCode})`);
console.log(`  签名：${cert}`);
