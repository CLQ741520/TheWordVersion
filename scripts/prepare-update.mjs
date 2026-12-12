// 生成版本推送清单 latest.json（安装包放阿里云 OSS，清单放公开 Gitee 仓库）。
//
// 用法：
//   node scripts/prepare-update.mjs
//   node scripts/prepare-update.mjs --url https://<bucket>.<region>.aliyuncs.com/AsyWL-Setup.exe
//   node scripts/prepare-update.mjs --force        # 标记强制更新
//   node scripts/prepare-update.mjs --setup path\to\AsyWL-Setup.exe
//
// 它只生成 release/latest.json，不上传任何东西：
//   1. 把安装包上传到 OSS（URL 就是 --url）
//   2. 把 release/latest.json 放到公开的 Gitee 更新仓库根目录
//   3. git add latest.json && git commit && git push
//
// 更新日志只取 update-notes.json 里的「新增/更新」条目；修复项不进清单。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import * as core from "../electron/update-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DEFAULT_URL = "https://asywl-update.oss-cn-guangzhou.aliyuncs.com/AsyWL-Setup.exe";

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const value = process.argv[i + 1];
  return value && !value.startsWith("--") ? value : fallback;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf-8"));
  const version = String(pkg.version || "");
  const url = arg("url", DEFAULT_URL);

  const notesFile = path.join(ROOT, "update-notes.json");
  const notesMap = JSON.parse(fs.readFileSync(notesFile, "utf-8"));
  const current = notesMap[version];
  if (!current || !Array.isArray(current.notes)) {
    console.error(`update-notes.json 里没有 ${version} 的更新日志`);
    process.exitCode = 1;
    return;
  }

  let setupFile = arg("setup");
  if (!setupFile) {
    const candidates = [
      path.join(ROOT, "release", `AsyWL-Setup-${version}.exe`),
      path.join(ROOT, "release", `AsyWL${version}`, "AsyWL-Setup.exe"),
      path.join(ROOT, "release", "AsyWL-Setup.exe"),
      path.join(ROOT, "latest", "AsyWL-Setup.exe"),
    ];
    setupFile = candidates.find((file) => fs.existsSync(file)) || "";
  }
  if (!setupFile || !fs.existsSync(setupFile)) {
    console.error("找不到 AsyWL-Setup-<version>.exe，请先 npm run dist:win，或用 --setup 指定");
    process.exitCode = 1;
    return;
  }

  // 安全闸：公开更新源上的安装包不能携带项目根目录的 .env（OCR / 数据库密钥）
  const unpackedEnv = path.join(ROOT, "release", "win-unpacked", "resources", "env", ".env");
  if (fs.existsSync(unpackedEnv) && !hasFlag("allow-env")) {
    console.error(
      "检测到 release/win-unpacked 携带 resources/env/.env，可能把 OCR / 数据库密钥发布到公开更新源。\n" +
        "请改用 `npm run dist:win:public` 重新打包后再生成清单；\n" +
        "确认要发布带密钥的安装包时加 --allow-env。"
    );
    process.exitCode = 1;
    return;
  }

  const size = fs.statSync(setupFile).size;
  const sha256 = sha256File(setupFile);

  // 更新日志只保留主版本（三段）；当天修复版（x.y.z.n）不进入历史日志。
  const versions = Object.keys(notesMap)
    .filter((v) => notesMap[v] && Array.isArray(notesMap[v].notes))
    .filter((v) => /^\d+\.\d+\.\d+$/.test(v))
    .sort((a, b) => core.compareVersions(b, a));

  const history = versions.map((v) => ({
    version: v,
    date: String(notesMap[v].date || ""),
    force: v === version ? hasFlag("force") : false,
    notes: notesMap[v].notes,
  }));

  // 当天的修复包（可选）：功能与主包一致，仅版本号更高，供已装主版本的用户覆盖安装。
  let repair = null;
  const repairSetupArg = arg("repair-setup", "");
  const repairVersion = arg("repair-version", "");
  if (repairSetupArg || repairVersion) {
    if (!repairSetupArg || !repairVersion) {
      console.error("--repair-setup 与 --repair-version 必须同时提供");
      process.exitCode = 1;
      return;
    }
    const repairFile = path.resolve(repairSetupArg);
    if (!fs.existsSync(repairFile)) {
      console.error(`找不到修复版安装包：${repairFile}`);
      process.exitCode = 1;
      return;
    }
    const repairSize = fs.statSync(repairFile).size;
    const repairSha = sha256File(repairFile);
    const repairUrl = arg(
      "repair-url",
      url.replace(/\/[^/]+$/, `/${path.basename(repairFile)}`)
    );
    const repairEntry = notesMap[repairVersion] || current;
    repair = {
      version: repairVersion,
      releasedAt: String(repairEntry.date || current.date || ""),
      force: hasFlag("force"),
      notes: Array.isArray(repairEntry.notes) ? repairEntry.notes : current.notes,
      setup: {
        url: repairUrl,
        size: repairSize,
        sha256: repairSha,
      },
    };
  }

  const manifest = {
    version,
    releasedAt: String(current.date || ""),
    force: hasFlag("force"),
    notes: current.notes,
    history,
    setup: {
      url,
      size,
      sha256,
    },
    ...(repair ? { repair } : {}),
  };

  // 提前按 App 的规则校验一遍，避免生成一个客户端不认的清单
  core.normalizeManifest(manifest, { allowHttp: hasFlag("allow-http") });

  const out = path.resolve(arg("out", path.join(ROOT, "release", "latest.json")));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`, "utf-8");

  console.log(`版本：${version}${manifest.force ? "（强制更新）" : ""}`);
  console.log(`安装包：${setupFile}`);
  console.log(`大小：${(size / 1024 / 1024).toFixed(1)} MB`);
  console.log(`SHA256：${sha256}`);
  console.log(`安装包地址：${url}`);
  console.log(`清单：${out}`);
  console.log("\n下一步：");
  console.log("1. 把安装包上传到 OSS，确认 --url 能在浏览器匿名下载");
  console.log("   ossutil cp <安装包> oss://asywl-update/AsyWL-Setup.exe -f");
  console.log("2. 把 latest.json 放到公开 Gitee 更新仓库 LikQ0317/asy-wl-update 的 main 根目录");
  console.log(`3. git add latest.json && git commit -m "更新 v${version}" && git push`);
  console.log("4. 打开 App → 设置 → 关于 AsyWL → 检查更新");
}

main();
