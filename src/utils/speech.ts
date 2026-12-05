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

/** 系统语音合成兜底朗读；返回 false 表示当前环境不支持语音合成 */
function speakWithSynthesis(text: string, accent: Accent): boolean {
  if (!canSpeak() || !text.trim()) return false;
  const synth = window.speechSynthesis;
  synth.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  const lang = accent === "UK" ? "en-GB" : "en-US";
  utterance.lang = lang;
  utterance.rate = 0.9;

  if (cachedVoices.length === 0) loadVoices();
  const normalized = (value: string) => value.replace("_", "-").toLowerCase();
  const exactVoice = cachedVoices.find((item) => normalized(item.lang) === lang.toLowerCase());
  const anyEnglishVoice = cachedVoices.find((item) => normalized(item.lang).startsWith("en"));
  const voice = exactVoice ?? anyEnglishVoice;
  if (voice) utterance.voice = voice;
  else if (!warnedAboutVoice) {
    warnedAboutVoice = true;
    toast.warning("未检测到英语语音，将使用系统默认语音；如无声音，请在系统设置中安装英语语音包");
  }
  if (!exactVoice && anyEnglishVoice && !warnedAboutAccent) {
    // 系统只有一种英语口音时，英美切换听起来会一样，如实提示
    warnedAboutAccent = true;
    toast.info("系统未安装对应口音语音包，暂用默认英语语音朗读；联网时优先播放词典原声");
  }

  utterance.onerror = (event) => {
    toast.error(
      event.error === "not-allowed"
        ? "语音播放被浏览器拦截，请再次点击朗读按钮"
        : "语音播放失败，请检查媒体音量，或安装英语语音包后重试"
    );
  };

  try {
    synth.speak(utterance);
  } catch {
    toast.error("语音播放失败，请检查媒体音量后重试");
    return false;
  }
  return true;
}

let warnedAboutAccent = false;
let activeAudio: HTMLAudioElement | null = null;

function stopActiveAudio() {
  if (!activeAudio) return;
  try {
    activeAudio.pause();
    activeAudio.removeAttribute("src");
    activeAudio.load();
  } catch {
    // ignore
  }
  activeAudio = null;
}

/**
 * 播放有道词典发音音频：type=1 英式、type=2 美式。
 * 系统语音包常只装一种英语口音，导致英美切换听起来一样，所以优先用词典原声。
 */
function playPronunciationAudio(text: string, accent: Accent): Promise<boolean> {
  return new Promise((resolve) => {
    stopActiveAudio();
    if (typeof Audio === "undefined") {
      resolve(false);
      return;
    }

    const audio = new Audio();
    activeAudio = audio;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (activeAudio === audio) activeAudio = null;
      resolve(ok);
    };
    const timer = window.setTimeout(() => {
      // 弱网或音频被拦截时，迟迟没有可播放数据就回落到系统语音
      if (audio.readyState < 2) finish(false);
    }, 3000);

    audio.preload = "auto";
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    audio.src = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=${
      accent === "UK" ? 1 : 2
    }`;
    audio.play().catch(() => finish(false));
  });
}

/** 朗读单词；优先词典原声，失败时回落到系统语音合成 */
export function speakWord(text: string, accent: Accent = "US"): boolean {
  if (!text.trim()) return false;
  void playPronunciationAudio(text, accent).then((ok) => {
    if (ok) return;
    if (!speakWithSynthesis(text, accent) && !canSpeak()) {
      toast.error("当前浏览器不支持语音播放，请使用 Chrome / Edge 浏览器或桌面版");
    }
  });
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
