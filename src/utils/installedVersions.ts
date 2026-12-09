/**
 * 本机安装过的版本记录：用于「更新日志只显示用户安装过的版本」。
 *
 * 记录保存在本机 localStorage，覆盖安装会保留；卸载后清空，符合「本机安装过」的语义。
 * 老版本（尚未包含此功能的版本）没有记录，升级后从新版本开始累积，旧记录不会被清掉。
 */
const STORAGE_KEY = "asywl:installed-versions";
const MAX_VERSIONS = 100;

export function readInstalledVersions(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (value): value is string => typeof value === "string" && value.trim() !== ""
    );
  } catch {
    return [];
  }
}

export function recordInstalledVersion(version: string): void {
  if (typeof window === "undefined") return;
  const value = version.trim();
  if (!value || value === "—") return;
  const versions = readInstalledVersions();
  if (versions.includes(value)) return;
  versions.push(value);
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(versions.slice(-MAX_VERSIONS))
    );
  } catch {
    // 隐私模式 / 配额不足时忽略，不影响其他功能
  }
}

/**
 * 按「本机安装过的版本」过滤更新日志。
 * 当前运行版本即使尚未写入记录，也视为已安装，避免首次加载时日志短暂消失。
 */
export function filterInstalledHistory<T extends { version: string }>(
  entries: T[],
  currentVersion: string
): T[] {
  const installed = new Set([...readInstalledVersions(), currentVersion.trim()]);
  return entries.filter((entry) => installed.has(entry.version));
}
