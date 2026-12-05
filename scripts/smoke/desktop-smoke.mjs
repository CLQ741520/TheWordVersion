// Windows 桌面版全量冒烟测试。
//
// 流程：
//   1. 用临时 userData 启动 release/win-unpacked/AsyWL.exe，开启 CDP 调试端口；
//   2. 通过 CDP 逐页导航 8 个页面，收集页面异常、console error、网络失败；
//   3. 通过 Node fetch 验证核心 API（带种子数据，保证复习/测验有内容）；
//   4. 检查录音（getUserMedia）与语音合成（英文语音包）；
//   5. 触发一次统计报告导出，确认下载/Blob 生成；
//   6. 清理进程与临时目录，按失败/警告汇总退出码。
//
// 硬失败：页面异常、本地 API 4xx/5xx、本地资源加载失败、请求打到远端 API、页面打不开。
// 警告：OCR/词典外网失败、无麦克风、无英文语音包（受机器环境限制，不计失败）。
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CdpClient } from './cdp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const EXE = path.join(ROOT, 'release', 'win-unpacked', 'AsyWL.exe');
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const REMOTE_API_MARKER = '8.134.124.64';

const failures = [];
const warnings = [];
const pass = (msg) => console.log(`  ✓ ${msg}`);
const fail = (msg) => {
  failures.push(msg);
  console.error(`  ✗ ${msg}`);
};
const warn = (msg) => {
  warnings.push(msg);
  console.warn(`  ! ${msg}`);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForPageTarget(port, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const page = targets.find(
        (target) =>
          target.type === 'page' &&
          target.webSocketDebuggerUrl &&
          typeof target.url === 'string' &&
          target.url.startsWith('http://127.0.0.1')
      );
      if (page) return page;
    } catch {
      // 调试端口尚未就绪
    }
    await sleep(500);
  }
  throw new Error('等待桌面版调试页面超时');
}

async function waitFor(cdp, expression, timeoutMs = 20000, label = expression) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await cdp.evaluate(expression);
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(300);
  }
  throw new Error(`等待超时：${label}${lastError ? `（最后一次错误：${lastError.message}）` : ''}`);
}

if (!fs.existsSync(EXE)) {
  console.error(`未找到打包程序：${EXE}\n请先执行 npm run dist:win 或 electron-builder --win nsis`);
  process.exit(1);
}

const startTime = Date.now();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asywl-smoke-'));
const debugPort = await getFreePort();

console.log(`\n启动桌面版进行冒烟测试`);
console.log(`  程序：${path.relative(ROOT, EXE)}`);
console.log(`  临时数据目录：${userDataDir}`);
console.log(`  调试端口：${debugPort}\n`);

const child = spawn(EXE, [`--remote-debugging-port=${debugPort}`], {
  env: {
    ...process.env,
    ASYWL_USER_DATA_DIR: userDataDir,
    ELECTRON_ENABLE_LOGGING: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});

let childOutput = '';
child.stdout.on('data', (chunk) => {
  childOutput += chunk.toString();
});
child.stderr.on('data', (chunk) => {
  childOutput += chunk.toString();
});

const pageErrors = [];
const consoleErrors = [];
const loadingFailures = [];
const apiResponses = [];
const requestUrls = new Map();
let origin = null;
let cdp = null;

const cleanup = () => {
  try {
    cdp?.close();
  } catch {
    // ignore
  }
  try {
    execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
};

process.on('exit', cleanup);
process.on('SIGINT', () => {
  cleanup();
  process.exit(130);
});

try {
  const target = await waitForPageTarget(debugPort);
  cdp = await CdpClient.connect(target.webSocketDebuggerUrl);
  origin = new URL(target.url).origin;

  await Promise.all([
    cdp.send('Runtime.enable'),
    cdp.send('Page.enable'),
    cdp.send('Network.enable'),
    cdp.send('Log.enable'),
  ]);

  cdp.on('Runtime.exceptionThrown', (params) => {
    const details = params.exceptionDetails;
    pageErrors.push(details?.exception?.description ?? details?.text ?? '未知页面异常');
  });
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type !== 'error') return;
    consoleErrors.push(
      params.args
        .map((arg) => arg.value ?? arg.description ?? arg.type ?? '')
        .join(' ')
        .trim()
    );
  });
  cdp.on('Network.requestWillBeSent', (params) => {
    requestUrls.set(params.requestId, params.request.url);
  });
  cdp.on('Network.responseReceived', (params) => {
    const url = params.response?.url ?? '';
    if (url.startsWith(origin)) {
      apiResponses.push({ url, status: params.response.status });
    }
  });
  cdp.on('Network.loadingFailed', (params) => {
    if (params.errorText === 'net::ERR_ABORTED') return;
    const url = requestUrls.get(params.requestId) ?? '';
    loadingFailures.push({ url, error: params.errorText });
  });

  console.log('[1/5] 页面导航');
  const pages = [
    { path: '/', title: '单词识别' },
    { path: '/history', title: '历史记录' },
    { path: '/wordbook', title: '生词本' },
    // 旧「复习」路由兼容跳转到「单词学习」
    { path: '/review', title: '单词学习' },
    { path: '/read', title: '单词跟读' },
    { path: '/quiz', title: '测验' },
    { path: '/stats', title: '学习统计' },
    { path: '/settings', title: '设置' },
  ];

  for (const item of pages) {
    try {
      await cdp.send('Page.navigate', { url: `${origin}${item.path}` });
      const heading = await waitFor(
        cdp,
        `document.querySelector('h1')?.innerText ?? ''`,
        25000,
        `${item.path} 的 h1`
      );
      if (String(heading).includes(item.title)) pass(`${item.path} 显示「${heading}」`);
      else fail(`${item.path} 标题异常：${JSON.stringify(heading)}（期望包含「${item.title}」）`);
      const navCount = await cdp.evaluate(
        `document.querySelector('[data-testid="app-nav"]')?.querySelectorAll('a').length ?? 0`
      );
      if (Number(navCount) >= 7) pass(`${item.path} 导航可用（${navCount} 项）`);
      else fail(`${item.path} 导航异常（${navCount} 项，期望 ≥ 7）`);
    } catch (error) {
      fail(`页面 ${item.path} 打开失败：${error.message}`);
    }
  }

  try {
    const settingsText = await cdp.evaluate(`document.body.innerText`);
    if (String(settingsText).includes(`版本 ${APP_VERSION}`)) {
      pass(`设置页显示版本 ${APP_VERSION}`);
    } else {
      fail(`设置页未显示版本 ${APP_VERSION}`);
    }
  } catch (error) {
    fail(`读取设置页版本失败：${error.message}`);
  }

  console.log('\n[2/5] 核心 API');
  const clientId = `smoke-${Date.now().toString(36)}`;
  const seedWords = [
    { word: 'smokealpha', phonetic: '/ˈsməʊk/', translation: '冒烟测试甲', source: 'smoke' },
    { word: 'smokebeta', phonetic: '/ˈsməʊk/', translation: '冒烟测试乙', source: 'smoke' },
    { word: 'smokegamma', phonetic: '/ˈsməʊk/', translation: '冒烟测试丙', source: 'smoke' },
    { word: 'smokedelta', phonetic: '/ˈsməʊk/', translation: '冒烟测试丁', source: 'smoke' },
  ];

  const api = async (method, pathname, body) => {
    const response = await fetch(`${origin}${pathname}`, {
      method,
      headers: {
        'X-Client-Id': clientId,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: response.status, data, text };
  };

  const addResult = await api('POST', '/api/wordbook', { words: seedWords });
  if (addResult.status === 200) pass('POST /api/wordbook 收录 4 个测试词');
  else fail(`POST /api/wordbook 失败：${addResult.status} ${addResult.text.slice(0, 200)}`);

  const checks = [
    {
      name: 'GET /api/health',
      run: () => api('GET', '/api/health'),
      verify: (r) => r.status === 200 && r.data?.status === 'ok',
    },
    {
      name: 'GET /api/time',
      run: () => api('GET', '/api/time'),
      verify: (r) => r.status === 200 && /^\d{4}-\d{2}-\d{2}$/.test(String(r.data?.beijingDate ?? '')),
    },
    {
      name: 'GET /api/wordbook',
      run: () => api('GET', '/api/wordbook'),
      verify: (r) => r.status === 200 && Number(r.data?.total) >= seedWords.length,
    },
    {
      name: 'GET /api/wordbook/words',
      run: () => api('GET', '/api/wordbook/words'),
      verify: (r) =>
        r.status === 200 &&
        Array.isArray(r.data) &&
        seedWords.every((item) => r.data.includes(item.word)),
    },
    {
      name: 'GET /api/review/queue',
      run: () => api('GET', '/api/review/queue'),
      verify: (r) => r.status === 200,
    },
    {
      name: 'GET /api/quiz?mode=choice',
      run: () => api('GET', '/api/quiz?mode=choice'),
      verify: (r) => r.status === 200 && Array.isArray(r.data?.questions) && r.data.questions.length >= 4,
    },
    {
      name: 'GET /api/quiz?mode=spelling',
      run: () => api('GET', '/api/quiz?mode=spelling'),
      verify: (r) => r.status === 200 && Array.isArray(r.data?.questions) && r.data.questions.length >= 4,
    },
    {
      name: 'GET /api/stats',
      run: () => api('GET', '/api/stats'),
      verify: (r) => r.status === 200 && Number(r.data?.wordbookTotal) >= seedWords.length,
    },
    {
      name: 'GET /api/stats/activity',
      run: () => api('GET', '/api/stats/activity'),
      verify: (r) => r.status === 200 && Array.isArray(r.data?.days),
    },
    {
      name: 'GET /api/recognition',
      run: () => api('GET', '/api/recognition'),
      verify: (r) => r.status === 200 && Array.isArray(r.data?.items),
    },
    {
      name: 'POST /api/extract-text (.txt)',
      run: () =>
        api('POST', '/api/extract-text', {
          fileName: 'smoke.txt',
          fileBase64: Buffer.from('smoke apple 冒烟苹果\nsmoke banana 冒烟香蕉', 'utf8').toString('base64'),
        }),
      verify: (r) => r.status === 200 && String(r.data?.text ?? '').includes('smoke apple'),
    },
    {
      name: 'GET /api/words?words=smokealpha',
      run: () => api('GET', '/api/words?words=smokealpha'),
      verify: (r) => r.status === 200 && Array.isArray(r.data) && r.data.length === 1,
      soft: true,
    },
  ];

  for (const check of checks) {
    try {
      const result = await check.run();
      if (check.verify(result)) {
        pass(check.name);
      } else if (check.soft) {
        warn(`${check.name} 返回异常（可能依赖外网词典）：${result.status} ${result.text.slice(0, 150)}`);
      } else {
        fail(`${check.name} 返回异常：${result.status} ${result.text.slice(0, 200)}`);
      }
    } catch (error) {
      if (check.soft) warn(`${check.name} 请求失败（可能依赖外网词典）：${error.message}`);
      else fail(`${check.name} 请求失败：${error.message}`);
    }
  }

  console.log('\n[3/5] 录音与语音合成');
  try {
    const media = await cdp.evaluate(`navigator.mediaDevices.getUserMedia({ audio: true })
      .then((stream) => {
        const tracks = stream.getAudioTracks().length;
        stream.getTracks().forEach((track) => track.stop());
        return { ok: true, tracks };
      })
      .catch((error) => ({ ok: false, name: error.name, message: error.message }))`);
    if (media?.ok) pass(`录音可用（音频轨道 ${media.tracks} 个）`);
    else warn(`录音不可用（${media?.name ?? '未知'}：${media?.message ?? ''}），可能是本机没有麦克风`);
  } catch (error) {
    warn(`录音检查失败：${error.message}`);
  }

  try {
    const voices = await cdp.evaluate(
      `(window.speechSynthesis?.getVoices() ?? []).map((voice) => voice.lang)`
    );
    const english = Array.isArray(voices) ? voices.filter((lang) => String(lang).toLowerCase().startsWith('en')) : [];
    if (english.length > 0) pass(`语音合成可用（英文语音 ${english.length} 个）`);
    else warn('未检测到英文语音包，朗读将使用系统默认语音或提示安装语音包');
  } catch (error) {
    warn(`语音合成检查失败：${error.message}`);
  }

  console.log('\n[4/5] 导出学习报告');
  try {
    await cdp.send('Page.navigate', { url: `${origin}/stats` });
    await waitFor(
      cdp,
      `(() => {
        const button = document.querySelector('[data-testid="stats-export"]');
        return Boolean(button) && !button.disabled;
      })()`,
      25000,
      '统计页导出按钮可用'
    );
    await cdp.evaluate(`(() => {
      window.__asywlSmoke = { blobs: [], anchors: [] };
      const originalCreate = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        window.__asywlSmoke.blobs.push({ type: blob.type, size: blob.size });
        return originalCreate(blob);
      };
      const proto = HTMLAnchorElement.prototype;
      if (!proto.__asywlSmokePatched) {
        proto.__asywlSmokePatched = true;
        const originalClick = proto.click;
        proto.click = function () {
          if (this.download) {
            window.__asywlSmoke.anchors.push(this.download);
            return;
          }
          return originalClick.call(this);
        };
      }
      return true;
    })()`);
    await cdp.evaluate(`document.querySelector('[data-testid="stats-export"]').click(); true`);
    const exported = await waitFor(
      cdp,
      `(() => {
        const state = window.__asywlSmoke;
        const toast = document.body.innerText.includes('学习报告已导出');
        return (state.blobs.length > 0 || state.anchors.length > 0 || toast)
          ? { blobs: state.blobs, anchors: state.anchors, toast }
          : null;
      })()`,
      20000,
      '导出完成'
    );
    if (exported.blobs.length > 0 || exported.anchors.length > 0) {
      pass(`导出成功（Blob ${exported.blobs.length} 个，下载 ${exported.anchors.join(', ') || '无'}）`);
    } else {
      pass('导出成功（界面提示：学习报告已导出）');
    }
  } catch (error) {
    fail(`导出学习报告失败：${error.message}`);
  }

  console.log('\n[5/5] 汇总网络与页面错误');
  const remoteRequests = [...requestUrls.values()].filter((url) => url.includes(REMOTE_API_MARKER));
  if (remoteRequests.length > 0) fail(`发现请求远端 API（${REMOTE_API_MARKER}）：${remoteRequests[0]}`);
  else pass('未发现请求远端 API');

  const localApiFailures = apiResponses.filter(
    (item) => item.url.includes('/api/') && item.status >= 400
  );
  if (localApiFailures.length > 0) {
    fail(`本地 API 失败 ${localApiFailures.length} 次，例如：${localApiFailures[0].status} ${localApiFailures[0].url}`);
  } else {
    pass('页面请求的本地 API 全部成功');
  }

  const localLoadFailures = loadingFailures.filter((item) => item.url.startsWith(origin));
  if (localLoadFailures.length > 0) {
    fail(`本地资源加载失败 ${localLoadFailures.length} 次，例如：${localLoadFailures[0].url}（${localLoadFailures[0].error}）`);
  } else {
    pass('本地资源加载无失败');
  }

  const externalFailures = loadingFailures.filter((item) => !item.url.startsWith(origin));
  if (externalFailures.length > 0) {
    warn(`外部网络请求失败 ${externalFailures.length} 次（OCR/词典等，不影响离线功能）`);
  }

  if (pageErrors.length > 0) {
    pageErrors.slice(0, 5).forEach((message) => fail(`页面异常：${message.split('\n')[0]}`));
  } else {
    pass('无页面异常');
  }
  if (consoleErrors.length > 0) {
    consoleErrors.slice(0, 5).forEach((message) => fail(`console.error：${message}`));
  } else {
    pass('无 console.error');
  }
} catch (error) {
  fail(`冒烟测试执行失败：${error.message}`);
  if (childOutput.trim()) {
    console.error('\n--- 应用输出（截断）---');
    console.error(childOutput.slice(-4000));
  }
}

const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
console.log(`\n========== 冒烟结果（${elapsed}s）==========`);
console.log(`通过/失败项：失败 ${failures.length} 项，警告 ${warnings.length} 项`);
if (warnings.length > 0) {
  console.log('\n警告：');
  warnings.forEach((message) => console.log(`  ! ${message}`));
}
if (failures.length > 0) {
  console.log('\n失败：');
  failures.forEach((message) => console.log(`  ✗ ${message}`));
}

cleanup();
process.exit(failures.length > 0 ? 1 : 0);
