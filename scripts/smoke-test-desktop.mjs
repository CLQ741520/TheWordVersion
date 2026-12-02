// 临时冒烟测试：验证打包后的桌面版页面能加载、导航可用
const list = await (await fetch('http://127.0.0.1:9223/json/list')).json();
const page = list.find((item) => item.type === 'page');
const base = new URL(page.url).origin;

const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  }
};
const send = (method, params = {}) => {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

await new Promise((resolve) => (ws.onopen = resolve));
await send('Runtime.enable');
await send('Page.enable');

console.log('首页文本:', (await evaluate(`document.body.innerText.slice(0, 160).replace(/\\s+/g, ' ')`)));

await send('Page.navigate', { url: `${base}/history` });
await sleep(2500);
const buttons = await evaluate(`[...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean).join(' | ')`);
console.log('历史页按钮:', buttons);

await send('Page.navigate', { url: `${base}/wordbook` });
await sleep(2000);
const wb = await evaluate(`document.body.innerText.slice(0, 120).replace(/\\s+/g, ' ')`);
console.log('生词本页文本:', wb);

ws.close();
