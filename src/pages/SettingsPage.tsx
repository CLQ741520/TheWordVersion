import axios from "axios";
import {
  Download,
  History,
  Info,
  RefreshCw,
  Target,
  Type,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { formatBytes, useUpdate } from "@/contexts/UpdateContext";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { API_BASE } from "@/services/config";
import { fetchServerDate } from "@/services/studyService";
import type { UpdateHistoryEntry } from "@/types/update";
import type { Accent } from "@/utils/speech";

type DensityValue = "comfortable" | "compact";

interface GoalLock {
  date: string;
  goal: number;
}

const APP_VERSION = __APP_VERSION__;

export default function SettingsPage() {
  const [density, setDensity] = useLocalStorage<DensityValue>("asywl:density", "comfortable");
  const [accent, setAccent] = useLocalStorage<Accent>("asywl:accent", "US");
  const [dailyGoal, setDailyGoal] = useLocalStorage<number>("theword:daily-goal", 20);
  const [goalLastChange, setGoalLastChange] = useLocalStorage<GoalLock | null>(
    "theword:goal-last-change",
    null
  );

  const [networkDate, setNetworkDate] = useState("");
  const [goalSaving, setGoalSaving] = useState(false);
  const [syncState, setSyncState] = useState<"checking" | "ok" | "offline">("checking");
  const [logOpen, setLogOpen] = useState(false);
  const update = useUpdate();

  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  useEffect(() => {
    fetchServerDate()
      .then(setNetworkDate)
      .catch(() => setNetworkDate(""));
    axios
      .get(`${API_BASE}/health`)
      .then(() => setSyncState("ok"))
      .catch(() => setSyncState("offline"));
  }, []);

  const goalLocked = networkDate !== "" && goalLastChange?.date === networkDate;
  const safeGoal = Math.max(1, Number(dailyGoal) || 1);

  const applyGoal = async (value: number) => {
    if (goalSaving) return;
    const goal = Math.round(Number(value));
    if (!Number.isFinite(goal) || goal < 1 || goal > 999) {
      toast.error("请输入 1–999 之间的目标词数");
      return;
    }
    if (goal === safeGoal) {
      toast.info(`当前目标已经是 ${goal} 词`);
      return;
    }
    setGoalSaving(true);
    try {
      const today = networkDate || (await fetchServerDate());
      if (!networkDate) setNetworkDate(today);
      if (goalLastChange?.date === today) {
        toast.error(`今天已经修改过目标（${goalLastChange.goal} 词），明天再调整吧`);
        return;
      }
      setDailyGoal(goal);
      setGoalLastChange({ date: today, goal });
      toast.success(`每日目标已设为 ${goal} 词`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "请先检查网络是否正常！");
    } finally {
      setGoalSaving(false);
    }
  };

  const sections = [
    {
      icon: Type,
      tone: "blue",
      title: "字号",
      description: "调整界面的字号与间距密度，修改后立即生效。",
      control: (
        <div className="segmented sm">
          <button
            type="button"
            className={density === "comfortable" ? "active" : ""}
            onClick={() => setDensity("comfortable")}
          >
            舒适
          </button>
          <button
            type="button"
            className={density === "compact" ? "active" : ""}
            onClick={() => setDensity("compact")}
          >
            紧凑
          </button>
        </div>
      ),
    },
    {
      icon: Volume2,
      tone: "teal",
      title: "默认发音",
      description: "朗读标准发音时使用的口音，可在单词旁随时切换。",
      control: (
        <div className="segmented">
          <button
            type="button"
            className={accent === "US" ? "active" : ""}
            onClick={() => setAccent("US")}
          >
            美式 US
          </button>
          <button
            type="button"
            className={accent === "UK" ? "active" : ""}
            onClick={() => setAccent("UK")}
          >
            英式 UK
          </button>
        </div>
      ),
    },
  ];

  const updateState = update.state;
  const updatePercent = Math.round(Math.max(0, Math.min(1, updateState.progress)) * 100);
  const updateBusy =
    updateState.status === "checking" ||
    updateState.status === "downloading" ||
    updateState.status === "installing";
  const updateStatusText = (() => {
    if (!update.supported) return "在线升级仅在 Windows 安装版中可用。";
    switch (updateState.status) {
      case "checking":
        return "正在连接更新服务器…";
      case "up-to-date":
        return "当前已经是最新版本。";
      case "available":
        if (updateState.force) {
          return `发现强制更新版本 v${updateState.latestVersion}。`;
        }
        if (updateState.suppressed) {
          return `你之前跳过或不再提醒 v${updateState.latestVersion}，仍可以手动更新。`;
        }
        return `发现新版本 v${updateState.latestVersion}。`;
      case "downloading":
        return `正在下载 v${updateState.latestVersion}…`;
      case "downloaded":
        return updateState.silentUpdate && !updateState.force
          ? `新版本 v${updateState.latestVersion} 已下载，退出应用时会自动安装。`
          : `新版本 v${updateState.latestVersion} 已下载，可以安装。`;
      case "installing":
        return "正在启动安装程序，应用会随后退出…";
      case "error":
        return "检查或下载更新失败。";
      default:
        return "还没有检查更新。";
    }
  })();
  const updateDotClass =
    updateState.status === "error" || !update.supported
      ? "status-dot offline"
      : updateState.status === "checking" || updateState.status === "downloading"
        ? "status-dot warn"
        : "status-dot";
  const historyEntries: UpdateHistoryEntry[] = updateState.history.length
    ? updateState.history
    : updateState.latestVersion && updateState.notes.length
      ? [
          {
            version: updateState.latestVersion,
            date: updateState.releasedAt,
            force: updateState.force,
            notes: updateState.notes,
          },
        ]
      : [];

  return (
    <section className="view active">
      <div className="page-head">
        <div className="page-head-text">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            偏好与数据
          </div>
          <h1>设置</h1>
          <p>调整字号、默认发音与每日目标，并查看当前数据连接状态。</p>
        </div>
      </div>

      <div className="settings-grid">
        {sections.map(({ icon: Icon, tone, title, description, control, wide }) => (
          <div className={`panel setting-card${wide ? " setting-card-wide" : ""}`} key={title}>
            <div className={`setting-icon ${tone}`}>
              <Icon className="icon" strokeWidth={1.8} />
            </div>
            <div className="setting-body">
              <h3>{title}</h3>
              <p>{description}</p>
              {control}
            </div>
          </div>
        ))}

        <div className="panel setting-card">
          <div className="setting-icon amber">
            <Target className="icon" strokeWidth={1.8} />
          </div>
          <div className="setting-body">
            <h3>每日目标</h3>
            <p>按学习单词量设定目标，每个北京时间自然日只能修改一次。</p>
            <div className="segmented">
              {[20, 30, 50, 100].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={safeGoal === value ? "active" : ""}
                  disabled={goalSaving || goalLocked}
                  onClick={() => void applyGoal(value)}
                >
                  {value} 词
                </button>
              ))}
            </div>
            <p className="goal-lock-hint">
              {goalLocked
                ? `今天已修改过目标（${goalLastChange?.goal} 词），明天可再调整。`
                : `当前目标 ${safeGoal} 词；今天还可修改一次。`}
            </p>
          </div>
        </div>

        <div className="panel setting-card">
          <div className="setting-icon teal">
            <RefreshCw className="icon" strokeWidth={1.8} />
          </div>
          <div className="setting-body">
            <h3>数据同步</h3>
            <p>
              数据按设备隔离保存。桌面版写入本机数据库；Web / Android 通过服务端同步。设备标识保存在应用本地，清除应用数据会生成新标识。
            </p>
            <div className="setting-row">
              <span className={`status-dot${syncState === "offline" ? " offline" : ""}`} />
              <span>
                {syncState === "checking"
                  ? "正在检查连接…"
                  : syncState === "ok"
                    ? "已连接 · 服务端同步正常"
                    : "离线 · 数据保存在本机"}
              </span>
            </div>
          </div>
        </div>

        <div className="panel setting-card setting-card-wide">
          <div className="setting-icon amber">
            <Info className="icon" strokeWidth={1.8} />
          </div>
          <div className="setting-body">
            <div className="setting-headline">
              <h3>关于 AsyWL</h3>
              <span className="badge soft">v{update.info.version || APP_VERSION}</span>
            </div>
            <p>忆廿 · 单词学习工具，支持图片 / 文档识别、生词本、单词学习、单词跟读、单词测验与统计。</p>

            <div className="update-block">
              <div className="update-status-row">
                <span className={updateDotClass} />
                <span className="update-status-text">{updateStatusText}</span>
                {updateState.force && updateState.status !== "idle" && (
                  <span className="badge warn">强制更新</span>
                )}
              </div>

              {(updateState.latestVersion || updateState.releasedAt) && (
                <div className="update-meta">
                  当前 v{updateState.currentVersion || update.info.version}
                  {" · 最新 "}
                  {updateState.latestVersion ? `v${updateState.latestVersion}` : "—"}
                  {updateState.releasedAt ? ` · ${updateState.releasedAt}` : ""}
                  {updateState.size ? ` · 安装包 ${formatBytes(updateState.size)}` : ""}
                </div>
              )}

              {updateState.status === "downloading" && (
                <div className="update-progress">
                  <div className="progress-track sm">
                    <div className="progress-fill" style={{ width: `${updatePercent}%` }} />
                  </div>
                  <span className="update-progress-text">{updatePercent}%</span>
                </div>
              )}

              {updateState.error && <p className="update-error">{updateState.error}</p>}

              <div className="update-actions">
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={!update.supported || updateBusy}
                  onClick={() => void update.check(true)}
                >
                  <RefreshCw
                    className={updateState.status === "checking" ? "icon spin" : "icon"}
                    strokeWidth={1.8}
                  />
                  {updateState.status === "checking" ? "检查中…" : "检查更新"}
                </button>

                {updateState.status === "available" && (
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={() => void update.download()}
                  >
                    <Download className="icon" strokeWidth={1.8} />
                    立即更新
                  </button>
                )}
                {updateState.status === "downloading" && (
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => void update.cancelDownload()}
                  >
                    取消下载
                  </button>
                )}
                {updateState.status === "downloaded" && (
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={() => void update.install()}
                  >
                    <Download className="icon" strokeWidth={1.8} />
                    立即安装
                  </button>
                )}
                {updateState.status === "error" && updateState.latestVersion && (
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => void update.download()}
                  >
                    重试下载
                  </button>
                )}
                <button type="button" className="text-btn" onClick={() => setLogOpen(true)}>
                  <History className="icon" strokeWidth={1.8} />
                  更新日志
                </button>
              </div>

              {update.supported ? (
                <div className="update-switch">
                  <div className="update-switch-text">
                    <strong>静默自动更新</strong>
                    <span>
                      默认关闭。开启后自动下载，退出应用时自动安装（会弹一次 Windows
                      管理员授权）。
                    </span>
                  </div>
                  <div className="segmented sm">
                    <button
                      type="button"
                      className={updateState.silentUpdate ? "active" : ""}
                      onClick={() => void update.setSilentUpdate(true)}
                    >
                      开启
                    </button>
                    <button
                      type="button"
                      className={!updateState.silentUpdate ? "active" : ""}
                      onClick={() => void update.setSilentUpdate(false)}
                    >
                      关闭
                    </button>
                  </div>
                </div>
              ) : (
                <p className="update-hint">
                  桌面安装版（Windows）会自动检查新版本；Web / Android 版本随服务端更新。
                </p>
              )}
            </div>

            <div className="setting-row muted-text">
              版本 {update.info.version || APP_VERSION} · Windows / macOS / Android
            </div>
          </div>
        </div>
      </div>

      {logOpen && (
        <div className="modal-layer open" role="dialog" aria-modal="true" aria-label="更新日志">
          <div className="modal-backdrop" onClick={() => setLogOpen(false)} />
          <div className="modal modal--update-log">
            <div className="modal-head">
              <h3>更新日志</h3>
              <button
                type="button"
                className="icon-btn"
                title="关闭"
                onClick={() => setLogOpen(false)}
              >
                <X className="icon" strokeWidth={1.8} />
              </button>
            </div>
            <div className="modal-body update-log-body">
              {historyEntries.length === 0 ? (
                <p className="muted-text">
                  还没有可展示的更新记录。检查更新后会显示新版本内容。
                </p>
              ) : (
                historyEntries.map((entry, index) => {
                  const notes = (entry.notes || []).filter(
                    (note) => note.type === "new" || note.type === "update"
                  );
                  return (
                    <details
                      className="update-log-item"
                      key={`${entry.version}-${index}`}
                      open={index === 0}
                    >
                      <summary>
                        <strong>v{entry.version}</strong>
                        {entry.date && <span className="update-log-date">{entry.date}</span>}
                        {entry.force && <span className="badge warn">强制更新</span>}
                      </summary>
                      {notes.length > 0 ? (
                        <ul className="update-notes">
                          {notes.map((note, noteIndex) => (
                            <li className="update-note" key={noteIndex}>
                              <span className={`update-note-tag ${note.type}`}>
                                {note.type === "new" ? "新增" : "更新"}
                              </span>
                              <span>{note.text}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="update-hint">这个版本没有记录新增/更新内容。</p>
                      )}
                    </details>
                  );
                })
              )}
            </div>
            <div className="modal-foot update-log-foot">
              <button
                type="button"
                className="text-btn"
                onClick={() => update.openExternal(update.info.updatesRepoUrl)}
              >
                打开更新仓库
              </button>
              <button type="button" className="btn primary sm" onClick={() => setLogOpen(false)}>
                知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
