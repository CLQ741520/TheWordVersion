import axios from "axios";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  Info,
  Languages,
  RefreshCw,
  Target,
  Type,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { formatBytes, useUpdate } from "@/contexts/UpdateContext";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { API_BASE } from "@/services/config";
import { fetchServerDate } from "@/services/studyService";
import type { UpdateHistoryEntry } from "@/types/update";
import { filterInstalledHistory } from "@/utils/installedVersions";
import type { Accent } from "@/utils/speech";

type DensityValue = "comfortable" | "compact";

type SettingKey = "density" | "accent" | "goal" | "sync" | "about";

type SettingGroupKey = "language" | "study" | "about";

interface GoalLock {
  date: string;
  goal: number;
}

const APP_VERSION = __APP_VERSION__;
/** 与 android/app/build.gradle 的 applicationId、electron-builder.yml 的 appId 保持一致 */
const APP_ID = "com.lushengxing.asywl";
const COPYRIGHT_YEAR = 2026;
const COPYRIGHT_HOLDER = "卢盛兴";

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
  // 移动端设置列表：null 表示分类列表，否则进入对应分类的设置子页
  const [activeKey, setActiveKey] = useState<SettingGroupKey | null>(null);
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

  const densityControl = (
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
  );

  const accentControl = (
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
  );

  const goalControl = (
    <>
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
    </>
  );

  const syncText =
    syncState === "checking"
      ? "正在检查连接…"
      : syncState === "ok"
        ? "已连接 · 服务端同步正常"
        : "离线 · 数据保存在本机";

  const syncControl = (
    <div className="setting-row">
      <span className={`status-dot${syncState === "offline" ? " offline" : ""}`} />
      <span>{syncText}</span>
    </div>
  );

  const updateState = update.state;
  const isAndroid = update.platform === "android";
  const isElectron = update.platform === "electron";
  const updatePercent = Math.round(Math.max(0, Math.min(1, updateState.progress)) * 100);
  const updateBusy =
    updateState.status === "checking" ||
    updateState.status === "downloading" ||
    updateState.status === "installing";
  const updateStatusText = (() => {
    if (!update.supported) return "在线升级仅在桌面安装版或 Android 客户端中可用。";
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
        if (isAndroid) {
          return updateState.silentUpdate && !updateState.force
            ? `新版本 v${updateState.latestVersion} 已后台下载，点「立即安装」后需在系统界面确认。`
            : `新版本 v${updateState.latestVersion} 已下载，点「立即安装」后需在系统界面确认。`;
        }
        return updateState.silentUpdate && !updateState.force
          ? `新版本 v${updateState.latestVersion} 已下载，退出应用时会自动安装。`
          : `新版本 v${updateState.latestVersion} 已下载，可以安装。`;
      case "installing":
        return isAndroid
          ? "正在打开系统安装界面，请按提示确认…"
          : "正在启动安装程序，应用会随后退出…";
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
  // 更新日志只展示本机安装过的版本：没安装过的版本不显示，已记录的旧版本不会被清空。
  const currentVersion =
    update.info.version && update.info.version !== "—"
      ? update.info.version
      : updateState.currentVersion || APP_VERSION;
  // Android 清单的历史条目字段是 versionName，桌面/Web 清单是 version，这里统一归一化。
  const rawHistory = Array.isArray(updateState.history) ? updateState.history : [];
  const normalizedHistory: UpdateHistoryEntry[] = rawHistory
    .map((entry) => {
      const raw = entry as UpdateHistoryEntry & { versionName?: string; releasedAt?: string };
      return {
        version: String(raw.version ?? raw.versionName ?? "").trim(),
        date: String(raw.date ?? raw.releasedAt ?? "").trim(),
        force: Boolean(raw.force),
        notes: Array.isArray(raw.notes) ? raw.notes : [],
      };
    })
    .filter((entry) => entry.version !== "");
  const allHistoryEntries: UpdateHistoryEntry[] = normalizedHistory.length
    ? normalizedHistory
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
  const historyEntries = filterInstalledHistory(allHistoryEntries, currentVersion);

  const versionLabel = `v${update.info.version || APP_VERSION}${
    update.info.versionCode ? ` (${update.info.versionCode})` : ""
  }`;
  const aboutFacts = [
    { label: "软件名称", value: "AsyWL（忆廿）" },
    { label: "当前版本", value: versionLabel },
    { label: "软件标识", value: APP_ID, wide: true },
    { label: "版权", value: `© ${COPYRIGHT_YEAR} ${COPYRIGHT_HOLDER}` },
    { label: "著作权人", value: COPYRIGHT_HOLDER },
  ];

  const aboutUpdateBlock = (
    <>
      <div className="about-facts" aria-label="应用信息">
        {aboutFacts.map((fact) => (
          <div className={`about-fact${fact.wide ? " wide" : ""}`} key={fact.label}>
            <span className="about-fact-label">{fact.label}</span>
            <span className="about-fact-value">{fact.value}</span>
          </div>
        ))}
      </div>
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

        {isAndroid ? (
          <>
            <div className="update-switch">
              <div className="update-switch-text">
                <strong>自动更新</strong>
                <span>发现新版本后自动下载安装包；仍会提示你确认安装。</span>
              </div>
              <div className="segmented sm">
                <button
                  type="button"
                  className={updateState.autoDownload ? "active" : ""}
                  onClick={() => void update.setAutoDownload(true)}
                >
                  开启
                </button>
                <button
                  type="button"
                  className={!updateState.autoDownload ? "active" : ""}
                  onClick={() => void update.setAutoDownload(false)}
                >
                  关闭
                </button>
              </div>
            </div>
            <div className="update-switch">
              <div className="update-switch-text">
                <strong>静默更新</strong>
                <span>
                  后台下载且不弹启动提示。Android 不允许静默安装，安装仍需在系统界面确认。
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
          </>
        ) : isElectron ? (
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
            在线升级仅在桌面安装版或 Android 客户端中可用。
          </p>
        )}
      </div>
    </>
  );

  interface SettingSection {
    key: SettingKey;
    icon: typeof Type;
    tone: string;
    title: string;
    description: string;
    summary: string;
    control: ReactNode;
    badge?: ReactNode;
    wide?: boolean;
  }

  const sections: SettingSection[] = [
    {
      key: "density",
      icon: Type,
      tone: "blue",
      title: "字号",
      description: "调整界面的字号与间距密度，修改后立即生效。",
      summary: density === "comfortable" ? "舒适" : "紧凑",
      control: densityControl,
    },
    {
      key: "accent",
      icon: Volume2,
      tone: "teal",
      title: "默认发音",
      description: "朗读标准发音时使用的口音，可在单词旁随时切换。",
      summary: accent === "US" ? "美式 US" : "英式 UK",
      control: accentControl,
    },
    {
      key: "goal",
      icon: Target,
      tone: "amber",
      title: "每日目标",
      description: "按学习单词量设定目标，每个北京时间自然日只能修改一次。",
      summary: `${safeGoal} 词`,
      control: goalControl,
    },
    {
      key: "sync",
      icon: RefreshCw,
      tone: "teal",
      title: "数据同步",
      description:
        update.platform === "android"
          ? "数据按设备隔离保存在服务端。设备标识保存在应用本地，清除应用数据会生成新标识。"
          : update.platform === "electron"
            ? "数据按设备隔离保存。桌面版写入本机数据库；Web / Android 通过服务端同步。设备标识保存在应用本地，清除应用数据会生成新标识。"
            : "数据按设备隔离保存在服务端。设备标识保存在浏览器本地，清除站点数据会生成新标识。",
      summary: syncState === "ok" ? "已连接" : syncState === "offline" ? "离线" : "检查中",
      control: syncControl,
    },
    {
      key: "about",
      icon: Info,
      tone: "amber",
      title: "关于 AsyWL",
      description:
        "忆廿 · 单词学习工具，支持图片 / 文档识别、生词本、单词学习、单词跟读、单词测验与统计。",
      summary: `v${update.info.version || APP_VERSION}`,
      control: aboutUpdateBlock,
      badge: <span className="badge soft">v{update.info.version || APP_VERSION}</span>,
      wide: true,
    },
  ];

  interface SettingGroup {
    key: SettingGroupKey;
    icon: typeof Type;
    tone: string;
    title: string;
    description: string;
    summary: string;
    itemKeys: SettingKey[];
  }

  const settingByKey = new Map(sections.map((item) => [item.key, item]));

  const groups: SettingGroup[] = [
    {
      key: "language",
      icon: Languages,
      tone: "blue",
      title: "字体与语言",
      description: "字号显示与朗读发音口音。",
      summary: `${density === "comfortable" ? "舒适" : "紧凑"} · ${
        accent === "US" ? "美式 US" : "英式 UK"
      }`,
      itemKeys: ["density", "accent"],
    },
    {
      key: "study",
      icon: Target,
      tone: "amber",
      title: "学习与数据",
      description: "每日学习目标与数据同步状态。",
      summary: `${safeGoal} 词 · ${
        syncState === "ok" ? "已连接" : syncState === "offline" ? "离线" : "检查中"
      }`,
      itemKeys: ["goal", "sync"],
    },
    {
      key: "about",
      icon: Info,
      tone: "amber",
      title: "关于 AsyWL",
      description: "版本信息、在线升级与更新日志。",
      summary: `v${update.info.version || APP_VERSION}`,
      itemKeys: ["about"],
    },
  ];

  const activeGroup = groups.find((group) => group.key === activeKey) ?? null;

  return (
    <section className="view active settings-page">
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

      <div className="settings-desktop">
        <div className="settings-grid">
          {sections.map(({ icon: Icon, tone, title, description, control, wide, badge }) => (
            <div className={`panel setting-card${wide ? " setting-card-wide" : ""}`} key={title}>
              <div className={`setting-icon ${tone}`}>
                <Icon className="icon" strokeWidth={1.8} />
              </div>
              <div className="setting-body">
                <div className="setting-headline">
                  <h3>{title}</h3>
                  {badge}
                </div>
                <p>{description}</p>
                {control}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 移动端：分类列表 → 点击进入对应分类的设置子页 */}
      <div className="settings-mobile">
        {activeGroup ? (
          <div className="settings-detail" key={activeGroup.key}>
            <button
              type="button"
              className="text-btn settings-back"
              onClick={() => setActiveKey(null)}
            >
              <ChevronLeft className="icon" strokeWidth={1.8} />
              返回设置
            </button>
            <h2 className="settings-detail-title">{activeGroup.title}</h2>
            <p className="settings-detail-desc">{activeGroup.description}</p>
            <div className="settings-detail-cards">
              {activeGroup.itemKeys.map((key) => {
                const item = settingByKey.get(key);
                if (!item) return null;
                const ItemIcon = item.icon;
                return (
                  <div className="panel setting-card" key={key}>
                    <div className={`setting-icon ${item.tone}`}>
                      <ItemIcon className="icon" strokeWidth={1.8} />
                    </div>
                    <div className="setting-body">
                      <div className="setting-headline">
                        <h3>{item.title}</h3>
                        {item.badge}
                      </div>
                      <p>{item.description}</p>
                      {item.control}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="settings-list">
            {groups.map(({ key, icon: Icon, tone, title, summary }) => (
              <button
                type="button"
                className="settings-list-item"
                key={key}
                onClick={() => setActiveKey(key)}
              >
                <span className={`setting-icon ${tone}`}>
                  <Icon className="icon" strokeWidth={1.8} />
                </span>
                <span className="settings-item-text">
                  <strong>{title}</strong>
                  <span>{summary}</span>
                </span>
                <ChevronRight className="icon settings-item-chevron" strokeWidth={1.8} />
              </button>
            ))}
          </div>
        )}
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
