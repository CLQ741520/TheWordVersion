import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Keyboard,
  Lightbulb,
  Loader2,
  Play,
  RotateCcw,
  Target,
  Volume2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { fetchQuiz, submitQuizResult } from "@/services/studyService";
import type { QuizQuestion } from "@/types/study";
import { isTouchOrNative } from "@/utils/platform";
import { canSpeak, speakWord } from "@/utils/speech";

type Phase = "idle" | "playing" | "result";
type QuizMode = "choice" | "spelling";

const QUIZ_SIZES = [10, 20, 30];
const GIVE_UP = "__give_up__";

function normalizeAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** 按单词长度保留少量可见字母：长度 6 保留 2 个，长度 9 保留 3 个，其余挖空 */
function maskWord(word: string): { ch: string; blank: boolean }[] {
  const result: { ch: string; blank: boolean }[] = [];
  let index = 0;
  while (index < word.length) {
    if (/[A-Za-z]/.test(word[index])) {
      let end = index;
      while (end < word.length && /[A-Za-z]/.test(word[end])) end += 1;
      const part = word.slice(index, end);
      const visibleCount = part.length <= 2 ? 1 : Math.max(1, Math.floor(part.length / 3));
      const visible = new Set<number>([0]);
      const extra = visibleCount - 1;
      for (let step = 1; step <= extra; step += 1) {
        visible.add(Math.round((step * (part.length - 1)) / (extra + 1)));
      }
      for (let offset = 0; offset < part.length; offset += 1) {
        result.push({ ch: part[offset], blank: !visible.has(offset) });
      }
      index = end;
    } else {
      result.push({ ch: word[index], blank: false });
      index += 1;
    }
  }
  return result;
}

function maxStreak(results: Record<number, boolean>, questions: QuizQuestion[]): number {
  let best = 0;
  let current = 0;
  for (const question of questions) {
    if (results[question.id] === true) {
      current += 1;
      best = Math.max(best, current);
    } else {
      current = 0;
    }
  }
  return best;
}

export default function QuizPage() {
  const navigate = useNavigate();

  const [phase, setPhase] = useState<Phase>("idle");
  const [quizMode, setQuizMode] = useState<QuizMode>("choice");
  const [quizSize, setQuizSize] = useState(10);
  const [loading, setLoading] = useState(false);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [responses, setResponses] = useState<Record<number, string>>({});
  const [results, setResults] = useState<Record<number, boolean>>({});
  const [spellingInput, setSpellingInput] = useState("");
  const [composing, setComposing] = useState(false);
  const [streak, setStreak] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [emptyMessage, setEmptyMessage] = useState("");

  const current = phase === "playing" ? questions[index] : null;
  const answeredCount = questions.filter((item) => responses[item.id] !== undefined).length;
  const correctCount = questions.filter((item) => results[item.id] === true).length;
  const wrongCount = questions.filter((item) => results[item.id] === false).length;

  const startQuiz = useCallback(async () => {
    setLoading(true);
    setEmptyMessage("");
    try {
      const result = await fetchQuiz(quizSize, quizMode);
      if (result.questions.length === 0) {
        setEmptyMessage(result.message || "暂时无法生成测验");
        setPhase("idle");
        return;
      }
      setQuestions(result.questions);
      setIndex(0);
      setResponses({});
      setResults({});
      setSpellingInput("");
      setStreak(0);
      setPhase("playing");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "生成测验失败");
    } finally {
      setLoading(false);
    }
  }, [quizMode, quizSize]);

  const choose = useCallback(
    (option: string) => {
      if (!current || responses[current.id] !== undefined) return;
      const correct = option === current.answer;
      setResponses((prev) => ({ ...prev, [current.id]: option }));
      setResults((prev) => ({ ...prev, [current.id]: correct }));
      setStreak((prev) => (correct ? prev + 1 : 0));
    },
    [current, responses]
  );

  const submitSpelling = useCallback(() => {
    if (!current || responses[current.id] !== undefined || !spellingInput.trim()) return;
    const correct = normalizeAnswer(spellingInput) === normalizeAnswer(current.answer);
    setResponses((prev) => ({ ...prev, [current.id]: spellingInput }));
    setResults((prev) => ({ ...prev, [current.id]: correct }));
    setStreak((prev) => (correct ? prev + 1 : 0));
  }, [current, responses, spellingInput]);

  const giveUp = useCallback(() => {
    if (!current || responses[current.id] !== undefined || current.type !== "spelling") return;
    setResponses((prev) => ({ ...prev, [current.id]: GIVE_UP }));
    setResults((prev) => ({ ...prev, [current.id]: false }));
    setStreak(0);
  }, [current, responses]);

  const goTo = useCallback(
    (target: number) => {
      if (questions.length === 0) return;
      const nextIndex = Math.min(questions.length - 1, Math.max(0, target));
      setIndex(nextIndex);
      setSpellingInput("");
    },
    [questions.length]
  );

  const finish = useCallback(async () => {
    if (submitting) return;
    const unanswered = questions.filter((item) => responses[item.id] === undefined).length;
    if (unanswered > 0 && !window.confirm(`还有 ${unanswered} 题未作答，确定提交测验吗？`)) {
      return;
    }
    setSubmitting(true);
    try {
      const payload = questions
        .filter((item) => responses[item.id] !== undefined)
        .map((item) => ({
          id: item.id,
          correct: results[item.id] === true,
          // 看提示视为未作答，不保存具体输入
          userAnswer: responses[item.id] === GIVE_UP ? "" : responses[item.id],
          type: item.type,
        }));
      if (payload.length > 0) {
        await submitQuizResult(payload, { mode: quizMode, questionCount: questions.length });
      } else {
        toast.info("本次没有作答的题目，未保存成绩");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存测验结果失败");
    } finally {
      setSubmitting(false);
      setPhase("result");
    }
  }, [questions, responses, results, submitting, quizMode]);

  useEffect(() => {
    if (phase !== "playing") return;
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input,textarea,select")) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goTo(index - 1);
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        goTo(index + 1);
        return;
      }
      if (!current || current.type === "spelling") return;
      if (responses[current.id] !== undefined) return;
      const position = Number.parseInt(event.key, 10);
      if (position >= 1 && position <= current.options.length) {
        choose(current.options[position - 1]);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [phase, current, index, responses, choose, goTo]);

  const typeLabel = (question: QuizQuestion) =>
    question.type === "spelling"
      ? "补全缺失的字母"
      : question.type === "en2zh"
        ? "选择正确的中文释义"
        : "选择正确的英文单词";

  const speak = () => {
    if (!current) return;
    if (!canSpeak()) {
      toast.info("当前环境不支持语音朗读");
      return;
    }
    speakWord(current.word, "US");
  };

  const renderSetup = () => (
    <div className="quiz-setup-state">
      <div className="setup-illustration">
        <Target className="icon" strokeWidth={1.8} />
      </div>
      <h2>准备好开始测验了吗？</h2>
      <p>
        <span className="setup-desc-full">在右上角选择题型和题量，确认后立即生成题目。</span>
        <span className="setup-desc-short">在上方选择题型和题量，确认后立即生成题目。</span>
        <br />
        测验开始后，题型与题量不可更改。
      </p>
      <div className="setup-meta">
        题型：<strong>{quizMode === "choice" ? "选择题" : "挖空题"}</strong> · 已选{" "}
        <strong>{quizSize}</strong> 题
      </div>
      {emptyMessage && <p className="setup-warning">{emptyMessage}</p>}
      <div>
        <button
          type="button"
          className="btn primary lg"
          onClick={() => void startQuiz()}
          disabled={loading}
        >
          {loading ? (
            <Loader2 className="icon animate-spin" strokeWidth={1.8} />
          ) : (
            <Play className="icon" strokeWidth={1.8} />
          )}
          {loading ? "正在生成题目…" : "开始测验"}
        </button>
      </div>
    </div>
  );

  const renderPlaying = () => {
    if (!current) return null;
    const answered = responses[current.id] !== undefined;
    const correct = results[current.id] === true;
    const masked = maskWord(current.word);

    return (
      <>
        <div className="quiz-tag">
          <Target className="icon" strokeWidth={1.8} />
          {typeLabel(current)}
        </div>

        <div className={`quiz-prompt${current.type === "en2zh" ? "" : " cn"}`}>
          {current.type === "en2zh" ? current.word : current.translation}
        </div>

        {current.type !== "zh2en" && current.phonetic && (
          <div className="phonetic-row">
            <span className="phonetic-text">{current.phonetic}</span>
            {current.type === "en2zh" && (
              <button
                type="button"
                className="sound-btn sm"
                title="朗读单词"
                disabled={!canSpeak()}
                onClick={speak}
              >
                <Volume2 className="icon" strokeWidth={1.8} />
              </button>
            )}
          </div>
        )}

        {current.type === "spelling" ? (
          <div className="spell-box">
            <div className="spell-word">
              {masked.map((item, itemIndex) => (
                <span
                  key={`${item.ch}-${itemIndex}`}
                  className={`ch${item.blank ? " blank" : ""}`}
                >
                  {item.blank ? "" : item.ch}
                </span>
              ))}
            </div>
            <div className="spell-row">
              <input
                type="text"
                value={answered ? (responses[current.id] === GIVE_UP ? "" : responses[current.id]) : spellingInput}
                onChange={(event) => setSpellingInput(event.target.value)}
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={() => setComposing(false)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !composing && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    submitSpelling();
                  }
                }}
                placeholder="输入完整单词"
                autoComplete="off"
                spellCheck={false}
                disabled={answered}
                autoFocus
              />
              {!answered && (
                <>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={submitSpelling}
                    disabled={!spellingInput.trim()}
                  >
                    确认拼写
                  </button>
                  <button type="button" className="btn ghost" onClick={giveUp}>
                    <Lightbulb className="icon" strokeWidth={1.8} />
                    提示
                  </button>
                </>
              )}
            </div>
            <p className="spell-hint">提示：根据音标和释义补全缺失的字母。</p>
          </div>
        ) : (
          <div className="quiz-options">
            {current.options.map((option, optionIndex) => {
              const isAnswer = option === current.answer;
              const isPicked = responses[current.id] === option;
              const className = !answered
                ? ""
                : isAnswer
                  ? "correct"
                  : isPicked
                    ? "wrong"
                    : "dimmed";
              return (
                <button
                  key={option}
                  type="button"
                  className={`quiz-option ${className}`.trim()}
                  onClick={() => choose(option)}
                  disabled={answered}
                >
                  <span className="opt-key">{optionIndex + 1}</span>
                  <span>{option}</span>
                </button>
              );
            })}
          </div>
        )}

        {answered && (
          <div className={`quiz-feedback${correct ? "" : " wrong"}`}>
            <div className="feedback-icon">
              {correct ? (
                <CheckCircle2 className="icon" strokeWidth={1.8} />
              ) : (
                <XCircle className="icon" strokeWidth={1.8} />
              )}
            </div>
            <div>
              <strong>{correct ? "回答正确" : "回答错误"}</strong>
              <p>
                {correct
                  ? "很好，继续保持。"
                  : current.type === "spelling"
                    ? `正确答案：${current.answer}`
                    : `正确答案：${current.answer}`}
              </p>
            </div>
          </div>
        )}

        <div className="quiz-actions">
          <button
            type="button"
            className="btn ghost"
            disabled={index <= 0}
            onClick={() => goTo(index - 1)}
          >
            <ArrowLeft className="icon" strokeWidth={1.8} />
            上一题
          </button>
          <div className="quiz-actions-right">
            {index < questions.length - 1 && (
              <button type="button" className="btn ghost" onClick={() => goTo(index + 1)}>
                下一题
                <ArrowRight className="icon" strokeWidth={1.8} />
              </button>
            )}
            <button
              type="button"
              className="btn primary"
              onClick={() => void finish()}
              disabled={submitting}
            >
              {submitting ? (
                <Loader2 className="icon animate-spin" strokeWidth={1.8} />
              ) : (
                <CheckCircle2 className="icon" strokeWidth={1.8} />
              )}
              提交测验
            </button>
          </div>
        </div>
      </>
    );
  };

  const renderSide = (badge: string) => (
    <aside className="quiz-side">
      <div className="panel">
        <div className="panel-head">
          <h3>本轮成绩</h3>
          <span className="badge soft">{badge}</span>
        </div>
        <div className="session-stats">
          <div className="session-stat">
            <span>已答对</span>
            <strong>{correctCount}</strong>
          </div>
          <div className="session-stat">
            <span>已答错</span>
            <strong>{wrongCount}</strong>
          </div>
          <div className="session-stat">
            <span>连击</span>
            <strong>{streak}</strong>
          </div>
        </div>
      </div>
      <div className="panel">
        <div className="panel-head">
          <h3>题组</h3>
          <span className="badge">
            {questions.length > 0 ? `${questions.length} 题` : `${quizSize} 题`}
          </span>
        </div>
        {questions.length > 0 ? (
          <div className="quiz-dots">
            {questions.map((question, questionIndex) => {
              const state =
                results[question.id] === true
                  ? "correct"
                  : results[question.id] === false
                    ? "wrong"
                    : responses[question.id] !== undefined
                      ? "answered"
                      : "";
              return (
                <button
                  key={question.id}
                  type="button"
                  className={`quiz-dot${questionIndex === index ? " current" : ""}${
                    state ? ` ${state}` : ""
                  }`}
                  title={`第 ${questionIndex + 1} 题`}
                  onClick={() => goTo(questionIndex)}
                >
                  {questionIndex + 1}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="quiz-dots-empty">开始测验后，这里会显示每道题的状态。</p>
        )}
      </div>
      {!isTouchOrNative() && (
        <div className="panel tip-panel">
          <div className="tip-icon">
            <Keyboard className="icon" strokeWidth={1.8} />
          </div>
          <div>
            <strong>快捷键</strong>
            <p>
              <kbd>1</kbd>–<kbd>4</kbd> 选择答案，<kbd>←</kbd> <kbd>→</kbd> 切换题目。
            </p>
          </div>
        </div>
      )}
    </aside>
  );

  if (phase === "result") {
    const total = questions.length;
    const skipped = total - answeredCount;
    const score = total > 0 ? Math.round((correctCount / total) * 100) : 0;
    const bestStreak = maxStreak(results, questions);
    const wrongQuestions = questions.filter((item) => results[item.id] === false);
    const title = score >= 80 ? "表现出色" : score >= 60 ? "继续加油" : "需要多练几遍";

    return (
      <section className="view active">
        <div className="quiz-result">
          <div className="result-card">
            <div className="score-ring">
              <svg viewBox="0 0 120 120">
                <circle className="ring-bg" cx="60" cy="60" r="52" />
                <circle
                  className="ring-fg"
                  cx="60"
                  cy="60"
                  r="52"
                  style={{ strokeDashoffset: 327 - 327 * (score / 100) }}
                />
              </svg>
              <div className="score-ring-text">
                <strong>{score}</strong>
                <span>分</span>
              </div>
            </div>
            <h2>{title}</h2>
            <p>
              答对 {correctCount} / {total} 题，正确率 {score}%。
            </p>
            <div className="result-breakdown">
              <div>
                <span className="dot green" />
                答对 <strong>{correctCount}</strong>
              </div>
              <div>
                <span className="dot red" />
                答错 <strong>{wrongCount}</strong>
              </div>
              <div>
                <span className="dot amber" />
                未作答 <strong>{skipped}</strong>
              </div>
              <div>
                <span className="dot amber" />
                最长连击 <strong>{bestStreak}</strong>
              </div>
            </div>
            <div className="complete-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => void startQuiz()}
                disabled={loading}
              >
                {loading ? (
                  <Loader2 className="icon animate-spin" strokeWidth={1.8} />
                ) : (
                  <RotateCcw className="icon" strokeWidth={1.8} />
                )}
                再来一组
              </button>
              <button type="button" className="btn ghost" onClick={() => navigate("/wordbook")}>
                <BookOpen className="icon" strokeWidth={1.8} />
                查看生词本
              </button>
              {wrongQuestions.length > 0 && (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => navigate("/learn?mode=special")}
                >
                  去专项复习
                </button>
              )}
            </div>
          </div>

          {wrongQuestions.length > 0 && (
            <div className="panel result-review">
              <div className="panel-head">
                <div>
                  <h3>错题回顾</h3>
                  <p>错题已自动回到复习队列，建议尽快巩固。</p>
                </div>
                <span className="badge warn">{wrongQuestions.length} 题</span>
              </div>
              <div className="result-review-list">
                {wrongQuestions.map((question) => (
                  <div className="result-review-item" key={question.id}>
                    <div className="result-review-word">
                      <strong>{question.word}</strong>
                      <span className="phonetic-text">{question.phonetic || "—"}</span>
                      <p>{question.translation || "暂无释义"}</p>
                    </div>
                    <div className="result-review-meta">
                      <span>
                        你的答案：
                        {responses[question.id] === GIVE_UP
                          ? "未作答（已看提示）"
                          : responses[question.id] || "未作答"}
                      </span>
                      <span>正确答案：{question.answer}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="view active">
      <div className="page-head">
        <div className="page-head-text">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            即时检验
          </div>
          <h1>单词测验</h1>
          <p>选择题与挖空题分开练习，可回看上一题；交卷前请确认所有题目。</p>
        </div>
        <div className="page-actions">
          <div className="quiz-setup">
            <span className="muted-text">题型</span>
            <div className="segmented">
              <button
                type="button"
                className={quizMode === "choice" ? "active" : ""}
                disabled={phase === "playing"}
                onClick={() => setQuizMode("choice")}
              >
                选择题
              </button>
              <button
                type="button"
                className={quizMode === "spelling" ? "active" : ""}
                disabled={phase === "playing"}
                onClick={() => setQuizMode("spelling")}
              >
                挖空题
              </button>
            </div>
            <span className="muted-text">题量</span>
            <div className="segmented">
              {QUIZ_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  className={quizSize === size ? "active" : ""}
                  disabled={phase === "playing"}
                  onClick={() => setQuizSize(size)}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="quiz-layout">
        <div className="quiz-main">
          {phase === "playing" && (
            <div className="quiz-progress">
              <div className="quiz-progress-top">
                <span>
                  第 <strong>{index + 1}</strong> / {questions.length} 题
                </span>
                <span>
                  已答 {answeredCount} 题 · 答对 {correctCount} 题
                </span>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${questions.length > 0 ? (answeredCount / questions.length) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="panel quiz-card">
            {phase === "idle" ? renderSetup() : renderPlaying()}
          </div>
        </div>

        {renderSide(phase === "playing" ? "进行中" : "未开始")}
      </div>
    </section>
  );
}
