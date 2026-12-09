import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Mic, RefreshCw, RotateCcw, Volume2 } from "lucide-react";
import { toast } from "sonner";

import { useLocalStorage } from "@/hooks/useLocalStorage";
import {
  canUseNativeRecognition,
  nativeRecognitionMessage,
  recognizeNative,
} from "@/services/mobileSpeechRecognizer";
import { fetchWordbook } from "@/services/wordbookService";
import type { WordbookItem } from "@/types/study";
import { isNativeApp } from "@/utils/saveFile";
import { scorePronunciation, speakWord, type Accent } from "@/utils/speech";

interface RecognitionResultItem {
  transcript: string;
}
interface RecognitionResultItemList {
  length: number;
  [index: number]: RecognitionResultItem;
}
interface RecognitionResultList {
  length: number;
  [index: number]: RecognitionResultItemList;
}
interface RecognitionEvent {
  resultIndex: number;
  results: RecognitionResultList;
}
interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionConstructor = new () => RecognitionLike;

function getRecognitionConstructor(): RecognitionConstructor | null {
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export default function ReadPage() {
  const [accent, setAccent] = useLocalStorage<Accent>("asywl:accent", "US");
  const [words, setWords] = useState<WordbookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [index, setIndex] = useState(0);
  const [scores, setScores] = useState<Record<number, number>>({});
  const [heard, setHeard] = useState<Record<number, string>>({});
  const [tested, setTested] = useState<Record<number, true>>({});
  const [recording, setRecording] = useState(false);
  // 录音按单词 id 隔离：每个单词只回放自己的跟读录音
  const [audioUrls, setAudioUrls] = useState<Record<number, string>>({});
  const [audioError, setAudioError] = useState("");
  const [switching, setSwitching] = useState(false);
  const [recognizing, setRecognizing] = useState(false);

  const recognitionSupported = useMemo(
    () => Boolean(getRecognitionConstructor()) || canUseNativeRecognition(),
    []
  );
  const warnedRecognitionRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const audioUrlsRef = useRef<Record<number, string>>({});
  const audioRef = useRef<HTMLAudioElement>(null);
  // 「重新开始」时丢弃正在录制、尚未保存的录音
  const discardRecordingRef = useRef(false);

  const current = words[index];
  const currentAudioUrl = current ? audioUrls[current.id] ?? "" : "";
  const currentScore = current ? scores[current.id] : undefined;
  const phoneticUK = current?.phonetic_uk || "";
  const phoneticUS = current?.phonetic_us || "";
  // 只有英美音标都存在且不同时才值得提供切换
  const hasAccentChoice = Boolean(phoneticUK && phoneticUS && phoneticUK !== phoneticUS);
  const shownPhonetic = hasAccentChoice
    ? accent === "UK"
      ? phoneticUK
      : phoneticUS
    : current?.phonetic || "—";

  useEffect(() => {
    fetchWordbook({ pageSize: 100 })
      .then((response) => setWords(response.items))
      .catch((error) => setLoadError(error instanceof Error ? error.message : "加载词表失败"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    return () => {
      for (const url of Object.values(audioUrlsRef.current)) URL.revokeObjectURL(url);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      recognitionRef.current?.abort();
      if (stopTimerRef.current !== null) window.clearTimeout(stopTimerRef.current);
    };
  }, []);

  const stopRecording = useCallback(() => {
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    recognitionRef.current?.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setRecording(false);
  }, []);

  const startRecording = useCallback(async (forceRecognize = false) => {
    if (recording) {
      stopRecording();
      return;
    }
    const word = words[index];
    if (!word) return;

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setAudioError(
        window.isSecureContext
          ? "当前环境不支持录音，回放不可用"
          : isNativeApp()
            ? "当前环境不允许使用麦克风，请检查应用权限后重试"
            : "当前为 HTTP 访问，浏览器禁止使用麦克风；请改用 HTTPS 地址打开"
      );
      return;
    }

    setAudioError("");
    // 录制/识别开始时的单词 id：即使之后切换单词，结果也只记录到这个单词
    const wordId = word.id;
    const alreadyScored = scores[wordId] !== undefined;

    // Android：识别与录音分开进行，避免 MediaRecorder 与 SpeechRecognizer 抢麦克风。
    if (canUseNativeRecognition() && (!alreadyScored || forceRecognize)) {
      setRecognizing(true);
      try {
        // 先请求并立即释放麦克风，确保原生识别拿到麦克风权限且没有其他流占用。
        const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        permissionStream.getTracks().forEach((track) => track.stop());
        const result = await recognizeNative(accent);
        const alternatives = (result.matches ?? [])
          .map((item) => item.trim())
          .filter(Boolean);
        // 没有识别到任何发音时记 0 分。
        setScores((prev) => ({
          ...prev,
          [wordId]: scorePronunciation(word.word, alternatives),
        }));
        if (alternatives.length > 0) {
          setHeard((prev) => ({ ...prev, [wordId]: alternatives.join(" / ") }));
        }
      } catch (error) {
        if (error instanceof DOMException) {
          setAudioError(
            error.name === "NotAllowedError"
              ? "麦克风权限被拒绝：请在系统设置中允许本应用使用麦克风，然后重试"
              : "无法访问麦克风，请检查系统权限后重试"
          );
        } else {
          const code = (error as { code?: string } | null)?.code;
          toast.info(nativeRecognitionMessage(code));
        }
      } finally {
        setRecognizing(false);
      }
      return;
    }

    setRecording(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        mediaRecorderRef.current = null;
        if (discardRecordingRef.current) {
          discardRecordingRef.current = false;
          return;
        }
        setTested((prev) => ({ ...prev, [wordId]: true }));
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          const url = URL.createObjectURL(blob);
          // 重新录制同一单词时释放旧录音
          const previous = audioUrlsRef.current[wordId];
          if (previous) URL.revokeObjectURL(previous);
          audioUrlsRef.current = { ...audioUrlsRef.current, [wordId]: url };
          setAudioUrls((prev) => ({ ...prev, [wordId]: url }));
        }
      };
      const startRecorder = () => {
        try {
          recorder.start();
          stopTimerRef.current = window.setTimeout(() => {
            stopRecording();
          }, 5000);
        } catch {
          // 录音启动失败不影响识别评分，回放不可用而已。
        }
      };

      if (canUseNativeRecognition()) {
        // 已有评分：本次只录音回放，不再启动识别。
        startRecorder();
      } else {
        // 桌面 / 浏览器：先启动录音，再启动 Web Speech 识别（恢复原有顺序，
        // 避免 MediaRecorder 与语音识别争抢麦克风导致识别无结果）。
        startRecorder();
        const Recognition = getRecognitionConstructor();
        if (Recognition) {
          const recognition = new Recognition();
          recognitionRef.current = recognition;
          recognition.lang = accent === "UK" ? "en-GB" : "en-US";
          recognition.interimResults = false;
          recognition.maxAlternatives = 3;
          recognition.onresult = (event) => {
            const alternatives: string[] = [];
            for (let i = event.resultIndex; i < event.results.length; i += 1) {
              const result = event.results[i];
              for (let j = 0; j < result.length; j += 1) {
                alternatives.push(result[j].transcript);
              }
            }
            const text = alternatives.map((item) => item.trim()).filter(Boolean).join(" / ");
            setScores((prev) => ({
              ...prev,
              [wordId]: scorePronunciation(word.word, alternatives),
            }));
            if (text) setHeard((prev) => ({ ...prev, [wordId]: text }));
          };
          recognition.onerror = (event) => {
            // 桌面端同样同步评分规则：没听到任何语音时记 0 分。
            if (event.error === "no-speech") {
              setScores((prev) => ({ ...prev, [wordId]: 0 }));
              return;
            }
            // 桌面版依赖浏览器语音识别服务；服务不可用时保留回放对比，不误判 0 分。
            if (event.error === "network") {
              setScores((prev) => {
                const next = { ...prev };
                delete next[wordId];
                return next;
              });
              if (!warnedRecognitionRef.current) {
                warnedRecognitionRef.current = true;
                toast.info("桌面版语音识别服务不可用，可回放跟读自行对比");
              }
            }
          };
          recognition.onend = () => {
            recognitionRef.current = null;
          };
          try {
            recognition.start();
          } catch {
            recognitionRef.current = null;
          }
        }
      }
    } catch (error) {
      setRecording(false);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      const name = error instanceof DOMException ? error.name : "";
      const isWindows = /Windows/i.test(navigator.userAgent);
      setAudioError(
        name === "NotAllowedError"
          ? isNativeApp()
            ? "麦克风权限被拒绝：请在系统设置中允许本应用使用麦克风，然后重试"
            : isWindows
              ? "麦克风权限被拒绝：请在 Windows「设置 → 隐私和安全性 → 麦克风」中允许桌面应用访问麦克风，然后重试"
              : "麦克风权限被拒绝，请在系统设置中允许麦克风后重试"
          : name === "NotFoundError"
            ? "没有检测到可用的麦克风，请连接麦克风后重试"
            : name === "NotReadableError"
              ? "麦克风被其他程序占用，请关闭占用麦克风的程序后重试"
              : "无法访问麦克风，录音回放不可用"
      );
    }
  }, [accent, index, recording, scores, stopRecording, words]);

  const goToIndex = useCallback(
    (next: number) => {
      if (recording) stopRecording();
      // 切换单词时停止正在回放的录音，避免听到上一个词的跟读
      audioRef.current?.pause();
      if (words.length === 0) return;
      setIndex(Math.min(Math.max(next, 0), words.length - 1));
    },
    [recording, stopRecording, words.length]
  );

  const playStandard = useCallback(() => {
    if (!current) return;
    if (!speakWord(current.word, accent)) {
      toast.error("当前环境不支持语音合成，无法播放标准发音");
    }
  }, [accent, current]);

  const playRecording = useCallback(() => {
    if (!currentAudioUrl || !audioRef.current) return;
    audioRef.current.currentTime = 0;
    audioRef.current.play().catch(() => setAudioError("跟读回放失败，请重新录制"));
  }, [currentAudioUrl]);

  const restart = useCallback(() => {
    if (recording) {
      discardRecordingRef.current = true;
      stopRecording();
    }
    audioRef.current?.pause();
    for (const url of Object.values(audioUrlsRef.current)) URL.revokeObjectURL(url);
    audioUrlsRef.current = {};
    setAudioUrls({});
    setScores({});
    setHeard({});
    setTested({});
    setIndex(0);
  }, [recording, stopRecording]);

  const shuffleWords = useCallback(async () => {
    if (switching) return;
    if (recording) stopRecording();
    setSwitching(true);
    try {
      // 真正换一组：排除当前词表里的 id，让后端随机返回另一批单词。
      const exclude = words.map((item) => item.id);
      let response = await fetchWordbook({ pageSize: 100, random: true, exclude });
      let items = response.items;
      if (items.length === 0) {
        // 词库不比当前组多时无法换新词，退化为随机打乱当前词表。
        response = await fetchWordbook({ pageSize: 100, random: true });
        items = response.items;
        if (items.length > 0) toast.info("词库不足，已重新打乱当前单词");
      }
      audioRef.current?.pause();
      for (const url of Object.values(audioUrlsRef.current)) URL.revokeObjectURL(url);
      audioUrlsRef.current = {};
      setAudioUrls({});
      setScores({});
      setHeard({});
      setTested({});
      setWords(items);
      setIndex(0);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "换一组失败，请重试");
    } finally {
      setSwitching(false);
    }
  }, [recording, stopRecording, switching, words]);

  const groups = useMemo(() => {
    const excellent: WordbookItem[] = [];
    const good: WordbookItem[] = [];
    const low: WordbookItem[] = [];
    const untested: WordbookItem[] = [];
    for (const word of words) {
      const score = scores[word.id];
      if (score === undefined) untested.push(word);
      else if (score >= 85) excellent.push(word);
      else if (score >= 60) good.push(word);
      else low.push(word);
    }
    return [
      { key: "excellent", title: "发音优秀", items: excellent },
      { key: "good", title: "基本准确", items: good },
      { key: "low", title: "需要再读", items: low },
      { key: "untested", title: "未测试", items: untested },
    ].filter((group) => group.items.length > 0);
  }, [scores, words]);

  const testedCount = Object.keys(tested).length;
  const scoreClass =
    currentScore === undefined ? "" : currentScore >= 80 ? "good" : currentScore >= 60 ? "mid" : "low";

  let verdict = "等待跟读";
  let hint = "点击下方按钮，朗读上面的单词。";
  if (recognizing) {
    verdict = "正在识别发音…";
    hint = "请保持朗读，识别完成后自动评分。";
  } else if (recording) {
    verdict = "正在录音…";
    hint = "请朗读单词，5 秒后自动结束。";
  } else if (currentScore !== undefined) {
    verdict = currentScore >= 85 ? "发音优秀" : currentScore >= 60 ? "基本准确" : "再读一次";
    hint = `与标准发音的匹配度 ${currentScore} 分。`;
  } else if (!recognitionSupported && current && tested[current.id]) {
    verdict = "已录音 · 请回放对比";
    hint = "当前环境不支持自动语音识别，点击「回放跟读」与标准发音对比。";
  }
  if (audioError) hint = audioError;

  return (
    <section className="view active">
      <div className="page-head">
        <div className="page-head-text">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            听音 · 跟读 · 评分
          </div>
          <h1>单词跟读</h1>
          <p>先听标准发音，再跟读单词。支持自动评分的环境会给出发音匹配度，录音可随时回放。</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={() => void shuffleWords()}
            disabled={switching || words.length < 2}
          >
            <RefreshCw className="icon" strokeWidth={1.8} />
            {switching ? "换组中…" : "换一组"}
          </button>
          <button type="button" className="btn primary" onClick={restart} disabled={words.length === 0}>
            <RotateCcw className="icon" strokeWidth={1.8} />
            重新开始
          </button>
        </div>
      </div>

      <div className="read-layout">
        <div className="panel read-stage">
          <div className="read-progress-head">
            <span>
              当前单词 <strong>{words.length === 0 ? 0 : index + 1}</strong> /{" "}
              <span>{words.length}</span>
            </span>
            <span>
              已测 <strong>{testedCount}</strong> 个
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${words.length === 0 ? 0 : Math.round(((index + 1) / words.length) * 100)}%` }}
            />
          </div>

          {loading ? (
            <div className="ocr-empty" style={{ padding: "40px 0" }}>
              <h4>正在加载生词本…</h4>
            </div>
          ) : loadError ? (
            <div className="ocr-empty" style={{ padding: "40px 0" }}>
              <h4>词表加载失败</h4>
              <p>{loadError}</p>
            </div>
          ) : !current ? (
            <div className="ocr-empty" style={{ padding: "40px 0" }}>
              <h4>生词本还没有单词</h4>
              <p>先去「单词识别」收录一些单词，再回来跟读。</p>
            </div>
          ) : (
            <>
              <div className="read-word-box">
                <div className="read-word">{current.word}</div>
                <div className="phonetic-row center">
                  <span className="phonetic-text">{shownPhonetic}</span>
                  {hasAccentChoice && (
                    <div className="accent-toggle">
                      <button
                        type="button"
                        className={accent === "US" ? "active" : ""}
                        onClick={() => setAccent("US")}
                      >
                        US
                      </button>
                      <button
                        type="button"
                        className={accent === "UK" ? "active" : ""}
                        onClick={() => setAccent("UK")}
                      >
                        UK
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    className="sound-btn sm"
                    onClick={playStandard}
                    title="听标准发音"
                  >
                    <Volume2 className="icon" strokeWidth={1.8} />
                  </button>
                </div>
                <div className="read-meaning">{current.translation || "—"}</div>
              </div>

              <div className="read-meter">
                <div
                  className={`read-meter-ring ${scoreClass}`}
                  style={{ "--p": currentScore ?? 0 } as React.CSSProperties}
                >
                  <span>{currentScore ?? "—"}</span>
                </div>
                <div className="read-meter-text">
                  <strong>{verdict}</strong>
                  <p>{hint}</p>
                  {heard[current.id] && <p className="read-heard">识别到：「{heard[current.id]}」</p>}
                </div>
              </div>

              <div className="read-actions">
                <button
                  type="button"
                  className="btn primary lg"
                  onClick={() => void startRecording()}
                  disabled={recognizing}
                >
                  <Mic className="icon" strokeWidth={1.8} />
                  {recognizing
                    ? "识别中…"
                    : recording
                      ? "停止录音"
                      : canUseNativeRecognition() && currentScore !== undefined
                        ? "录音回放"
                        : "开始跟读"}
                </button>
                {canUseNativeRecognition() && currentScore !== undefined && (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => void startRecording(true)}
                    disabled={recognizing || recording}
                  >
                    <RefreshCw className="icon" strokeWidth={1.8} />
                    重新评分
                  </button>
                )}
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => goToIndex(index - 1)}
                  disabled={index === 0}
                >
                  <ArrowLeft className="icon" strokeWidth={1.8} />
                  上一词
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={playRecording}
                  disabled={!currentAudioUrl}
                  title="回放该单词的跟读录音"
                >
                  <Volume2 className="icon" strokeWidth={1.8} />
                  回放跟读
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => goToIndex(index + 1)}
                  disabled={index >= words.length - 1}
                >
                  下一词
                  <ArrowRight className="icon" strokeWidth={1.8} />
                </button>
              </div>

              <div className="read-tip">
                {recognitionSupported
                  ? isNativeApp()
                    ? "先识别评分，再点「录音回放」录一遍；识别结果仅保存在本次会话中。"
                    : "自动评分基于浏览器语音识别，识别结果仅保存在本次会话中。"
                  : "当前环境不支持自动语音识别：录音后可回放对比，标准发音可随时播放。"}
              </div>
            </>
          )}
          <audio ref={audioRef} src={currentAudioUrl || undefined} hidden />
        </div>

        <aside className="read-side">
          <div className="panel">
            <div className="panel-head">
              <div>
                <h3>跟读词表</h3>
                <p>按准确度自动分类，点击可跳转</p>
              </div>
              <span className="badge soft">
                {testedCount} / {words.length}
              </span>
            </div>
            <div className="read-groups">
              {groups.length === 0 ? (
                <p className="muted-text" style={{ padding: "8px 0" }}>
                  词表为空。
                </p>
              ) : (
                groups.map((group) => (
                  <div className={`read-group ${group.key}`} key={group.key}>
                    <div className="read-group-head">
                      <span>{group.title}</span>
                      <span className="rg-count">{group.items.length}</span>
                    </div>
                    {group.items.map((word) => {
                      const score = scores[word.id];
                      return (
                        <button
                          type="button"
                          className="read-item"
                          key={word.id}
                          onClick={() => goToIndex(words.indexOf(word))}
                        >
                          <div className="ri-main">
                            <div className="ri-word">{word.word}</div>
                            <div className="ri-sub">{word.phonetic || "—"}</div>
                            <div className="ri-bar">
                              <span style={{ width: `${score ?? 0}%` }} />
                            </div>
                          </div>
                          <span className="ri-score">{score === undefined ? "—" : score}</span>
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="panel tip-panel">
            <div className="tip-icon">
              <Mic className="icon" strokeWidth={1.8} />
            </div>
            <div>
              <strong>小提示</strong>
              <p>先点喇叭听一遍标准发音，再朗读单词；若无法自动评分，可回放跟读自行对比。</p>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
