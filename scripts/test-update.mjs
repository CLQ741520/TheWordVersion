// 版本推送核心自检 —— 不连网、不花钱。
// 用法：node scripts/test-update.mjs
//
// 覆盖版本比较、更新清单校验、跳过/静音逻辑、HTTP 重定向下载和 SHA256。
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";

import * as core from "../electron/update-core.mjs";

let pass = 0;
let fail = 0;

function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${extra ? `\n      ${extra}` : ""}`);
  }
}

function makeManifest(over = {}) {
  return {
    version: "1.3.0",
    releasedAt: "2026-12-04",
    force: false,
    notes: [
      { type: "new", text: "新增版本推送" },
      { type: "update", text: "升级关于页" },
      { type: "fix", text: "修复某个 bug" },
    ],
    history: [
      { version: "1.3.0", date: "2026-12-04", notes: [{ type: "new", text: "新增版本推送" }] },
    ],
    setup: {
      url: "https://example.com/AsyWL-Setup.exe",
      size: 123,
      sha256: "a".repeat(64),
    },
    ...over,
  };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "asywl-update-test-"));

  console.log("版本比较");
  check("1.3.0 > 1.2.9", core.compareVersions("1.3.0", "1.2.9") === 1);
  check("1.2.0 < 1.3.0", core.compareVersions("1.2.0", "1.3.0") === -1);
  check("相等", core.compareVersions("1.3.0", "1.3.0") === 0);
  check("正式版 > 预发布", core.compareVersions("1.3.0", "1.3.0-beta") === 1);
  check("isNewer", core.isNewer("1.2.1", "1.3.0") === true);
  check("同版本不算新", core.isNewer("1.3.0", "1.3.0") === false);

  console.log("\n清单校验");
  const m = core.normalizeManifest(makeManifest());
  check("版本保留", m.version === "1.3.0");
  check("SHA256 保留", m.setup.sha256 === "a".repeat(64));
  check("修复项被 featureNotes 过滤", core.featureNotes(m.notes).length === 2);
  check(
    "只显示新增/更新",
    core.featureNotes(m.notes).every((n) => n.type === "new" || n.type === "update")
  );
  check("历史保留", m.history.length === 1);

  const bads = [
    ["坏版本号", { version: "abc" }],
    ["坏地址", { setup: { url: "ftp://x", sha256: "a".repeat(64) } }],
    ["坏 SHA", { setup: { url: "https://x/y", sha256: "123" } }],
  ];
  for (const [label, over] of bads) {
    let threw = false;
    try {
      core.normalizeManifest(makeManifest(over));
    } catch {
      threw = true;
    }
    check(`拒绝${label}`, threw);
  }
  let httpThrew = false;
  try {
    core.normalizeManifest(
      makeManifest({ setup: { url: "http://127.0.0.1/x", sha256: "a".repeat(64) } })
    );
  } catch {
    httpThrew = true;
  }
  check("默认拒绝 HTTP", httpThrew);
  check(
    "测试环境可放行 HTTP",
    core.normalizeManifest(
      makeManifest({ setup: { url: "http://127.0.0.1/x", sha256: "a".repeat(64) } }),
      { allowHttp: true }
    ).setup.url === "http://127.0.0.1/x"
  );

  console.log("\n跳过 / 静音");
  const manifest = m;
  check("正常版本会提醒", core.isSuppressed(manifest, {}) === false);
  check("跳过此版本后不提醒", core.isSuppressed(manifest, { skippedVersion: "1.3.0" }) === true);
  check("静音此版本后不提醒", core.isSuppressed(manifest, { mutedVersion: "1.3.0" }) === true);
  check(
    "手动检查仍然展示",
    core.isSuppressed(manifest, { skippedVersion: "1.3.0" }, { manual: true }) === false
  );
  check(
    "新的版本压过旧的跳过记录",
    core.isSuppressed({ ...manifest, version: "1.3.1" }, { skippedVersion: "1.3.0" }) === false
  );
  check(
    "强制更新无视跳过",
    core.isSuppressed({ ...manifest, force: true }, { skippedVersion: "1.3.0" }) === false
  );

  console.log("\n静默自动更新");
  check(
    "开启且已下载 → 退出时安装",
    core.shouldInstallOnQuit({
      silentUpdate: true,
      status: "downloaded",
      latestVersion: "1.4.0",
      fileExists: true,
    }) === true
  );
  check(
    "关闭 → 不安装",
    core.shouldInstallOnQuit({
      silentUpdate: false,
      status: "downloaded",
      latestVersion: "1.4.0",
      fileExists: true,
    }) === false
  );
  check(
    "还没下载完 → 不安装",
    core.shouldInstallOnQuit({
      silentUpdate: true,
      status: "downloading",
      latestVersion: "1.4.0",
      fileExists: true,
    }) === false
  );
  check(
    "安装包文件不在 → 不安装",
    core.shouldInstallOnQuit({
      silentUpdate: true,
      status: "downloaded",
      latestVersion: "1.4.0",
      fileExists: false,
    }) === false
  );
  check(
    "没有版本号 → 不安装",
    core.shouldInstallOnQuit({
      silentUpdate: true,
      status: "downloaded",
      latestVersion: null,
      fileExists: true,
    }) === false
  );

  console.log("\nHTTP 下载");
  const payload = crypto.randomBytes(256 * 1024);
  const sha = crypto.createHash("sha256").update(payload).digest("hex");
  const server = http.createServer((req, res) => {
    if (req.url === "/latest.json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(makeManifest()));
      return;
    }
    if (req.url === "/redirect-manifest") {
      res.writeHead(302, { location: "/latest.json" });
      res.end();
      return;
    }
    if (req.url === "/redirect-file") {
      res.writeHead(302, { location: "/file" });
      res.end();
      return;
    }
    if (req.url === "/file") {
      res.writeHead(200, { "content-length": payload.length });
      res.end(payload);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const json = await core.fetchJson(`${base}/redirect-manifest`);
    check("fetchJson 跟随重定向", json.version === "1.3.0");

    const dest = path.join(tmp, "update.exe");
    let last = { received: 0, total: 0 };
    await core.downloadFile(`${base}/redirect-file`, dest, {
      onProgress: (p) => {
        last = p;
      },
    });
    check("文件已下载", fs.existsSync(dest));
    check("大小正确", fs.statSync(dest).size === payload.length);
    check("进度有上报", last.received === payload.length && last.total === payload.length);
    check("SHA256 正确", (await core.sha256File(dest)) === sha);
    check("没有留下 .part", !fs.existsSync(`${dest}.part`));

    let missingThrew = false;
    try {
      await core.fetchJson(`${base}/nope`);
    } catch {
      missingThrew = true;
    }
    check("404 抛错", missingThrew);
  } finally {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  console.log(`\n${pass} 项通过，${fail} 项失败`);
  if (fail > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
