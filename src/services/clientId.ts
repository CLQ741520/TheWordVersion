/**
 * 设备标识：用于服务端按设备隔离数据。
 * 生成后存入 localStorage；Electron 由主进程通过 URL 参数注入并持久保存。
 */
const CLIENT_ID_KEY = "asywl:client-id";
const CLIENT_ID_QUERY = "asywl-client-id";
const CLIENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;

function isValidClientId(value: string | null): value is string {
  return typeof value === "string" && CLIENT_ID_PATTERN.test(value);
}

function readInjectedClientId(): string | null {
  // 仅本机（Electron）接受 URL 注入，避免公开站点被链接指定设备身份
  const host = window.location.hostname;
  if (host !== "127.0.0.1" && host !== "localhost") return null;
  const value = new URLSearchParams(window.location.search).get(CLIENT_ID_QUERY);
  return isValidClientId(value) ? value : null;
}

function generateClientId(): string {
  const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (c && typeof c.randomUUID === "function") {
    try {
      return c.randomUUID();
    } catch {
      // 某些环境存在函数但调用失败，继续走 getRandomValues
    }
  }
  if (c && typeof c.getRandomValues === "function") {
    // 非安全上下文（HTTP）没有 randomUUID，用 getRandomValues 生成 UUID v4
    const bytes = new Uint8Array(16);
    c.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  // 最后兜底：仅要求满足服务端格式校验
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2).padEnd(24, "0")}`.slice(
    0,
    64
  );
}

export function getOrCreateClientId(): string {
  const injected = readInjectedClientId();
  try {
    if (injected) {
      window.localStorage.setItem(CLIENT_ID_KEY, injected);
      return injected;
    }
    const stored = window.localStorage.getItem(CLIENT_ID_KEY);
    if (isValidClientId(stored)) return stored;
  } catch {
    // localStorage 不可用（隐私模式/配额）时继续生成，至少保证本次会话有标识
  }

  const generated = generateClientId();
  try {
    window.localStorage.setItem(CLIENT_ID_KEY, generated);
    // 多标签页同时首次打开时，以先写入的为准
    const stored = window.localStorage.getItem(CLIENT_ID_KEY);
    return isValidClientId(stored) ? stored : generated;
  } catch {
    return generated;
  }
}
