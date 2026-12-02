import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  Info,
  Keyboard,
  RefreshCw,
  Sun,
  Target,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";

import { useLocalStorage } from "@/hooks/useLocalStorage";
import { API_BASE } from "@/services/config";
import { fetchServerDate } from "@/services/studyService";
import type { Accent } from "@/utils/speech";

type ThemeValue = "light" | "dark";
type DensityValue = "comfortable" | "compact";

interface GoalLock {
  date: string;
  goal: number;
}

const APP_VERSION = __APP_VERSION__;

export default function SettingsPage() {
  const [theme, setTheme] = useLocalStorage<ThemeValue>("asywl:theme", "light");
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

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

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

  const changeTheme = (value: ThemeValue) => {
    setTheme(value);
    window.dispatchEvent(new CustomEvent("asywl:theme-change", { detail: value }));
  };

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

  const sections = useMemo(
    () => [
      {
        icon: Sun,
        tone: "blue",
        title: "界面主题",
        description: "在浅色与深色之间切换，深色模式适合夜间使用。",
        control: (
          <div className="segmented">
            <button
              type="button"
              className={theme === "light" ? "active" : ""}
              onClick={() => changeTheme("light")}
            >
              浅色
            </button>
            <button
              type="button"
              className={theme === "dark" ? "active" : ""}
              onClick={() => changeTheme("dark")}
            >
              深色
            </button>
          </div>
        ),
      },
      {
        icon: Keyboard,
        tone: "violet",
        title: "字号",
        description: "舒适模式适合桌面阅读，紧凑模式一屏显示更多内容。",
        control: (
          <div className="segmented">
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
    ],
    [accent, density, setAccent, setDensity, setTheme, theme]
  );

  return (
    <section className="view active">
      <div className="page-head">
        <div className="page-head-text">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            偏好与数据
          </div>
          <h1>设置</h1>
          <p>调整界面、默认发音与每日目标，并查看当前数据连接状态。</p>
        </div>
      </div>

      <div className="settings-grid">
        {sections.map(({ icon: Icon, tone, title, description, control }) => (
          <div className="panel setting-card" key={title}>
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

        <div className="panel setting-card">
          <div className="setting-icon amber">
            <Info className="icon" strokeWidth={1.8} />
          </div>
          <div className="setting-body">
            <h3>关于 AsyWL</h3>
            <p>忆廿 · 单词学习工具，支持图片 / 文档识别、生词本、复习、跟读、测验与统计。</p>
            <div className="setting-row muted-text">版本 {APP_VERSION} · Windows / macOS / Android</div>
          </div>
        </div>
      </div>
    </section>
  );
}
