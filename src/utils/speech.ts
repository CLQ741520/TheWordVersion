import { toast } from "sonner";

export type Accent = "US" | "UK";

let cachedVoices: SpeechSynthesisVoice[] = [];
let warnedAboutVoice = false;

function loadVoices() {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  cachedVoices = window.speechSynthesis.getVoices();
}

if (typeof window !== "undefined" && "speechSynthesis" in window) {
  loadVoices();
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** 系统是否至少提供一个英语语音（中文 Windows 常见为没有） */
export function hasEnglishVoice(): boolean {
  if (!canSpeak()) return false;
  if (cachedVoices.length === 0) loadVoices();
  return cachedVoices.some((item) => item.lang.toLowerCase().startsWith("en"));
}

/** 朗读单词；返回 false 表示当前环境不支持语音合成 */
export function speakWord(text: string, accent: Accent = "US"): boolean {
  if (!canSpeak() || !text.trim()) return false;
  const synth = window.speechSynthesis;
  synth.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  const lang = accent === "UK" ? "en-GB" : "en-US";
  utterance.lang = lang;
  utterance.rate = 0.9;

  if (cachedVoices.length === 0) loadVoices();
  const normalized = (value: string) => value.replace("_", "-").toLowerCase();
  const voice =
    cachedVoices.find((item) => normalized(item.lang) === lang.toLowerCase()) ??
    cachedVoices.find((item) => normalized(item.lang).startsWith("en"));
  if (voice) utterance.voice = voice;
  else if (!warnedAboutVoice) {
    warnedAboutVoice = true;
    toast.warning("未检测到英语语音，将使用系统默认语音；可在 Windows「设置 → 时间和语言 → 语音」中添加英语语音包");
  }

  utterance.onerror = (event) => {
    toast.error(
      event.error === "not-allowed"
        ? "语音播放被系统拦截，请检查系统声音设置后重试"
        : "语音播放失败，请在 Windows「设置 → 时间和语言 → 语音」中安装英语语音包后重试"
    );
  };

  try {
    synth.speak(utterance);
  } catch {
    toast.error("语音播放失败，请检查系统声音设置后重试");
    return false;
  }
  return true;
}

/** 从识别文本中取与目标词最接近的片段，返回 0–100 的相似度 */
export function scorePronunciation(target: string, alternatives: string[]): number {
  const expected = target.toLowerCase().replace(/[^a-z']/g, "");
  if (!expected) return 0;

  let best = 0;
  for (const alternative of alternatives) {
    const heard = alternative.toLowerCase().replace(/[^a-z' ]/g, " ").trim();
    if (!heard) continue;
    const candidates = [heard, ...heard.split(/\s+/).filter(Boolean)];
    for (const candidate of candidates) {
      const distance = levenshtein(expected, candidate.replace(/[^a-z']/g, ""));
      const score = Math.round((1 - distance / Math.max(expected.length, candidate.length, 1)) * 100);
      best = Math.max(best, Math.max(0, score));
    }
  }
  return best;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}
