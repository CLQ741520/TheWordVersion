/**
 * API 基地址。
 * Web / Electron 版本不设置 VITE_API_BASE，走同源 /api；
 * Android 版本构建时由 .env.android 注入线上服务地址（如 http://8.134.124.64:3001/api）。
 */
export const API_BASE =
  (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, "") || "/api";
