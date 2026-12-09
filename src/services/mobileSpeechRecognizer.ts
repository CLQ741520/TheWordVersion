import { Capacitor, registerPlugin } from "@capacitor/core";

/**
 * Android 原生语音识别插件（跟读评分）。
 * WebView 不支持 Web Speech API，这里用系统 SpeechRecognizer 获取候选文本。
 */
export interface NativeRecognitionResult {
  /** 识别到的候选文本；空数组表示没有识别到任何发音 */
  matches: string[];
  /** 部分识别引擎提供的置信度，0–1 */
  confidences?: number[];
}

interface MobileSpeechRecognizerPlugin {
  recognize(options: { accent?: "US" | "UK" }): Promise<NativeRecognitionResult>;
}

const MobileSpeechRecognizer = registerPlugin<MobileSpeechRecognizerPlugin>(
  "MobileSpeechRecognizer"
);

export function canUseNativeRecognition(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

export function recognizeNative(accent: "US" | "UK" = "US"): Promise<NativeRecognitionResult> {
  return MobileSpeechRecognizer.recognize({ accent });
}

export function nativeRecognitionMessage(code?: string): string {
  switch (code) {
    case "RECOGNITION_UNAVAILABLE":
      return "当前设备没有可用的语音识别服务，可回放跟读自行对比";
    case "RECOGNITION_PERMISSION_DENIED":
      return "麦克风权限不足，请在系统设置中允许本应用使用麦克风";
    case "RECOGNITION_LANGUAGE_NOT_SUPPORTED":
      return "系统未安装英语语音识别服务，可回放跟读自行对比";
    case "RECOGNITION_NETWORK":
      return "语音识别需要网络，请检查网络后重试";
    case "RECOGNITION_AUDIO":
      return "麦克风被占用，请稍后重试";
    default:
      return "语音识别失败，可回放跟读自行对比";
  }
}
