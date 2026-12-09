import { isNativeApp } from "@/utils/saveFile";

/** 触摸设备（平板、触摸屏笔记本等）。headless 或桌面浏览器通常为 false。 */
export function isTouchDevice(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}

/**
 * 移动端 App 或触摸设备（平板）。
 * 平板默认没有键盘、鼠标、拖拽、快捷键等桌面输入能力，提示与入口按移动端处理。
 */
export function isTouchOrNative(): boolean {
  return isNativeApp() || isTouchDevice();
}
