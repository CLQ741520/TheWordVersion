// 通过 CDP 驱动 Windows 桌面版（Electron）逐页截图，供答辩 PPT 使用。
// 使用前先启动：npx electron . --remote-debugging-port=9222
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'ppt-assets');
fs.mkdirSync(OUT_DIR, { recursive: true });

const DEBUG_URL = process.env.CDP_URL || 'http://127.0.0.1:9222';

const list = await (await fetch(`${DEBUG_URL}/json/list`)).json();
const page = list.find((item) => item.type === 'page');
if (!page) throw new Error('未找到可调试页面，请先启动 electron --remote-debugging-port=9222');

const base = new URL(page.url).origin;
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(`${msg.method ?? ''} ${JSON.stringify(msg.error)}`));
    else resolve(msg.result);
  }
};

function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

async function waitFor(expression, timeoutMs = 15000, intervalMs = 400) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await evaluate(expression)) return true;
    await sleep(intervalMs);
  }
  return false;
}

async function goto(route, settleMs = 1800) {
  const url = route ? `${base}/${route}` : `${base}/`;
  await send('Page.navigate', { url });
  await sleep(settleMs);
}

async function capture(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  console.log('截图:', name, `${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
}

async function clickText(text) {
  const ok = await evaluate(`(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.innerText.includes(${JSON.stringify(text)}));
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  if (!ok) throw new Error(`未找到按钮：${text}`);
  await sleep(500);
}

await new Promise((resolve) => (ws.onopen = resolve));
await send('Page.enable');
await send('Runtime.enable');
await send('DOM.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 1280,
  height: 800,
  deviceScaleFactor: 2,
  mobile: false,
});
console.log('已连接：', page.url);

// 1. 识别首页
await goto('');
await capture('01-ocr.png');

// 2. 识别结果（上传 TXT 文档，走文档提词，不依赖 OCR 网络）
const sampleFile = path.join(ROOT, 'sample-words.txt');
if (fs.existsSync(sampleFile)) {
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: 'input[type=file]',
  });
  await send('DOM.setFileInputFiles', { nodeId, files: [sampleFile] });
  await sleep(800);
  await clickText('开始识别');
  const ready = await waitFor(
    `document.querySelectorAll('table tbody tr').length > 0 && !document.body.innerText.includes('正在查询释义')`,
    30000
  );
  console.log('识别结果就绪:', ready);
  await sleep(1200);
  await capture('02-ocr-result.png');
} else {
  console.warn('未找到 sample-words.txt，跳过识别结果截图');
}

// 3. 识别历史
await goto('history');
await capture('03-history.png');

// 4. 识别历史导出确认框
await clickText('导出 Excel');
await sleep(600);
await capture('04-history-export.png');
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await sleep(500);

// 5. 生词本
await goto('wordbook');
await capture('05-wordbook.png');

// 6. 复习：错词专项 → 显示释义 → 评分，截「下次复习」反馈
await goto('review?mode=wrong');
await clickText('显示释义');
await sleep(500);
await capture('06-review-reveal.png');
await clickText('认识');
await sleep(1500);
await capture('06-review-feedback.png');

// 7. 测验：拼写题
await goto('quiz');
await clickText('拼写题');
await clickText('开始测验');
await sleep(1800);
await capture('07-quiz-spelling.png');

// 8. 统计
await goto('stats', 2600);
await capture('08-stats.png');

ws.close();
console.log('全部截图完成，输出目录：', OUT_DIR);
