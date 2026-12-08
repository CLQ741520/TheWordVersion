import { Capacitor, registerPlugin } from "@capacitor/core";

/**
 * Android 原生朗读插件（android/app/src/main/java/com/lushengxing/asywl/MobileSpeechPlugin.java）。
 * WebView 不支持 window.speechSynthesis，朗读统一交给系统 TextToSpeech。
 */
export interface NativeSpeechResult {
  started: boolean;
  language?: string;
  requestedLanguage?: string;
  fellBack?: boolean;
  superseded?: boolean;
  stopped?: boolean;
}

interface MobileSpeechPlugin {
  speak(options: {
    text: string;
    accent?: "US" | "UK";
    rate?: number;
  }): Promise<NativeSpeechResult>;
  stop(): Promise<{ stopped: boolean }>;
  getStatus(): Promise<{
    ready: boolean;
    initializing: boolean;
    engine: string | null;
    errorCode: string | null;
    errorMessage: string | null;
  }>;
}

const MobileSpeech = registerPlugin<MobileSpeechPlugin>("MobileSpeech");

/**
 * 真正的 Android 原生环境；Web / Electron 始终为 false。
 *
 * 这里只判断平台、不额外依赖 isPluginAvailable：即使插件调用失败，
 * speakNative() 会 reject，上层随即回落到在线词典发音，按钮不会被误禁用。
 */
export function canUseNativeSpeech(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

export function speakNative(
  text: string,
  accent: "US" | "UK" = "US",
  rate = 0.8
): Promise<NativeSpeechResult> {
  if (!canUseNativeSpeech()) {
    const error = new Error("原生语音插件不可用") as Error & { code: string };
    error.code = "TTS_UNAVAILABLE";
    return Promise.reject(error);
  }
  return MobileSpeech.speak({ text: text.trim(), accent, rate });
}

export function stopNativeSpeech(): Promise<{ stopped: boolean }> {
  if (!canUseNativeSpeech()) return Promise.resolve({ stopped: false });
  return MobileSpeech.stop();
}

export function nativeSpeechMessage(code?: string): string {
  switch (code) {
    case "TTS_LANG_NOT_SUPPORTED":
      return "系统未安装英语语音包，请到系统设置的「文字转语音」中安装英语语音后重试";
    case "TTS_UNAVAILABLE":
      return "系统文字转语音引擎不可用，请到系统设置的「文字转语音」中启用引擎后重试";
    case "TTS_SPEAK_FAILED":
      return "语音播放失败，请检查媒体音量后重试";
    case "TTS_DESTROYED":
      return "";
    default:
      return "语音播放失败，请检查媒体音量后重试";
  }
}
