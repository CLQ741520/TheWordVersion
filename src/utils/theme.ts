/**
 * 界面主题：浅色 / 深色 / 自定义主题。
 *
 * 自定义主题 = 底色（浅/深）+ 主色。底色复用现有 [data-theme] 令牌，
 * 主色通过内联 CSS 变量覆盖到 .app-shell 上（样式表中 .app-shell 自带变量声明，
 * 只有内联样式能压过它）。
 */

export type BaseTheme = "light" | "dark";
export type ThemeValue = BaseTheme | "system" | `custom:${string}`;

export const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";

export interface CustomTheme {
  id: string;
  name: string;
  base: BaseTheme;
  primary: string;
}

export const THEME_STORAGE_KEY = "asywl:theme";
export const CUSTOM_THEMES_STORAGE_KEY = "asywl:custom-themes";
export const THEME_CHANGE_EVENT = "asywl:theme-change";
export const THEMES_CHANGE_EVENT = "asywl:themes-change";
export const MAX_CUSTOM_THEMES = 12;

export const THEME_COLORS: { name: string; value: string }[] = [
  { name: "宝石蓝", value: "#2563eb" },
  { name: "天空蓝", value: "#0ea5e9" },
  { name: "青碧", value: "#0d9f9a" },
  { name: "森林绿", value: "#17a65c" },
  { name: "琥珀", value: "#e8950b" },
  { name: "蔷薇", value: "#e5486b" },
  { name: "紫罗兰", value: "#7c3aed" },
  { name: "石墨", value: "#475569" },
  // 深色底搭配使用的亮色，保证在深色背景上对比度足够
  { name: "深空蓝", value: "#3b82f6" },
  { name: "暗夜青", value: "#14b8a6" },
  { name: "夜翡翠", value: "#34d399" },
  { name: "夜玫瑰", value: "#f472b6" },
  { name: "夜幕紫", value: "#a78bfa" },
  { name: "月光灰", value: "#94a3b8" },
];

export interface ThemePreset {
  key: string;
  name: string;
  base: BaseTheme;
  primary: string;
}

/**
 * 推荐搭配：底色 + 主色的现成组合。深色底的色值比浅色底更亮，
 * 保证在深色背景上有足够对比度。
 */
export const THEME_PRESETS: ThemePreset[] = [
  { key: "sea-salt", name: "海盐蓝", base: "light", primary: "#2563eb" },
  { key: "mint", name: "薄荷青", base: "light", primary: "#0d9f9a" },
  { key: "forest", name: "森野绿", base: "light", primary: "#17a65c" },
  { key: "amber", name: "暖琥珀", base: "light", primary: "#e8950b" },
  { key: "sakura", name: "樱粉", base: "light", primary: "#e5486b" },
  { key: "lavender", name: "薰衣草", base: "light", primary: "#7c3aed" },
  { key: "deep-space", name: "深空蓝", base: "dark", primary: "#3b82f6" },
  { key: "night-teal", name: "暗夜青", base: "dark", primary: "#14b8a6" },
  { key: "night-emerald", name: "夜翡翠", base: "dark", primary: "#34d399" },
  { key: "night-rose", name: "夜玫瑰", base: "dark", primary: "#f472b6" },
  { key: "night-violet", name: "夜幕紫", base: "dark", primary: "#a78bfa" },
  { key: "moon-gray", name: "月光灰", base: "dark", primary: "#94a3b8" },
];

const THEME_VARIABLES = [
  "--primary",
  "--primary-2",
  "--primary-soft",
  "--primary-ink",
  "--grad-primary",
];

const CUSTOM_PREFIX = "custom:";

/** 自定义主题 id 只允许安全字符，避免拼进选择器/属性时出问题 */
const SAFE_ID = /^[A-Za-z0-9_-]{1,40}$/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function isCustomThemeValue(value: string): value is `custom:${string}` {
  return value.startsWith(CUSTOM_PREFIX);
}

export function customThemeOf(value: string, themes: CustomTheme[]): CustomTheme | null {
  if (!isCustomThemeValue(value)) return null;
  const id = value.slice(CUSTOM_PREFIX.length);
  return themes.find((theme) => theme.id === id) ?? null;
}

/** 系统当前是否偏好深色；无 matchMedia 的环境回退浅色 */
export function systemBaseTheme(): BaseTheme {
  try {
    return window.matchMedia(SYSTEM_DARK_QUERY).matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function resolveBaseTheme(value: string, themes: CustomTheme[]): BaseTheme {
  if (value === "system") return systemBaseTheme();
  if (value === "dark") return "dark";
  return customThemeOf(value, themes)?.base ?? "light";
}

function isCustomTheme(value: unknown): value is CustomTheme {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    SAFE_ID.test(item.id) &&
    typeof item.name === "string" &&
    (item.base === "light" || item.base === "dark") &&
    typeof item.primary === "string" &&
    HEX_COLOR.test(item.primary)
  );
}

export function sanitizeCustomThemes(value: unknown): CustomTheme[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isCustomTheme).slice(0, MAX_CUSTOM_THEMES);
}

export function readCustomThemes(): CustomTheme[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY);
    return raw === null ? [] : sanitizeCustomThemes(JSON.parse(raw));
  } catch {
    return [];
  }
}

function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** 把主题应用到文档：底色走 data-theme，自定义主色走 .app-shell 内联变量 */
export function applyTheme(value: string, themes: CustomTheme[] = readCustomThemes()) {
  const base = resolveBaseTheme(value, themes);
  document.documentElement.dataset.theme = base;

  const shell = document.querySelector<HTMLElement>(".app-shell");
  if (!shell) return;

  const custom = customThemeOf(value, themes);
  if (!custom) {
    for (const name of THEME_VARIABLES) shell.style.removeProperty(name);
    return;
  }

  const primary = custom.primary;
  shell.style.setProperty("--primary", primary);
  shell.style.setProperty("--primary-2", `color-mix(in srgb, ${primary} 60%, #ffffff)`);
  shell.style.setProperty(
    "--primary-soft",
    withAlpha(primary, base === "dark" ? 0.22 : 0.1)
  );
  shell.style.setProperty(
    "--primary-ink",
    base === "dark"
      ? `color-mix(in srgb, ${primary} 55%, #ffffff)`
      : `color-mix(in srgb, ${primary} 82%, #000000)`
  );
  shell.style.setProperty(
    "--grad-primary",
    `linear-gradient(135deg, ${primary}, color-mix(in srgb, ${primary} 60%, #ffffff))`
  );
}

export function emitThemeChange(value: ThemeValue) {
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: value }));
}

export function emitThemesChange(themes: CustomTheme[]) {
  window.dispatchEvent(new CustomEvent(THEMES_CHANGE_EVENT, { detail: themes }));
}
