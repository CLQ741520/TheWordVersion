import {
  BarChart3,
  BookOpen,
  ChevronRight,
  History,
  ListChecks,
  Mic,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ScanLine,
  Settings,
  Sparkles,
  Sun,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";

import { UpdatePrompt } from "@/components/UpdatePrompt";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { fetchReviewQueue } from "@/services/studyService";
import { fetchWordbookWords } from "@/services/wordbookService";
import {
  applyTheme,
  type CustomTheme,
  emitThemeChange,
  resolveBaseTheme,
  SYSTEM_DARK_QUERY,
  systemBaseTheme,
  THEME_CHANGE_EVENT,
  THEMES_CHANGE_EVENT,
  type ThemeValue,
} from "@/utils/theme";

interface NavEntry {
  to: string;
  label: string;
  icon: typeof ScanLine;
  end?: boolean;
}

const studyNav: NavEntry[] = [
  { to: "/", label: "单词识别", icon: ScanLine, end: true },
  { to: "/wordbook", label: "生词本", icon: BookOpen },
  { to: "/learn", label: "单词学习", icon: Sparkles },
  { to: "/read", label: "单词跟读", icon: Mic },
  { to: "/quiz", label: "单词测验", icon: ListChecks },
];

const dataNav: NavEntry[] = [
  { to: "/history", label: "历史记录", icon: History },
  { to: "/stats", label: "学习统计", icon: BarChart3 },
];

const pageTitles: Record<string, string> = {
  "/": "单词识别",
  "/wordbook": "生词本",
  "/learn": "单词学习",
  "/read": "单词跟读",
  "/quiz": "单词测验",
  "/history": "历史记录",
  "/stats": "学习统计",
  "/settings": "设置",
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();

  const [collapsed, setCollapsed] = useLocalStorage("asywl:sidebar", false);
  // 窄屏（手机 / 平板）用抽屉导航替代固定侧栏
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isNarrow, setIsNarrow] = useState(() =>
    window.matchMedia("(max-width: 1080px)").matches
  );
  const [theme, setTheme] = useLocalStorage<ThemeValue>("asywl:theme", "light");
  const [customThemes, setCustomThemes] = useLocalStorage<CustomTheme[]>(
    "asywl:custom-themes",
    []
  );
  const [density] = useLocalStorage<"comfortable" | "compact">("asywl:density", "comfortable");
  const [wordCount, setWordCount] = useState<number | null>(null);
  const [dueCount, setDueCount] = useState<number | null>(null);

  const currentTitle = pageTitles[location.pathname] ?? "单词识别";
  // 主题为「跟随系统」时，系统切换浅色/深色需要触发重渲染与重新应用
  const [systemDark, setSystemDark] = useState(() => systemBaseTheme() === "dark");
  const baseTheme = resolveBaseTheme(theme, customThemes);

  useEffect(() => {
    const media = window.matchMedia(SYSTEM_DARK_QUERY);
    const onChange = () => setSystemDark(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    applyTheme(theme, customThemes);
  }, [theme, customThemes, systemDark]);

  useEffect(() => {
    document.documentElement.dataset.collapsed = collapsed ? "true" : "false";
  }, [collapsed]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1080px)");
    const onChange = () => {
      setIsNarrow(media.matches);
      if (!media.matches) setMobileNavOpen(false);
    };
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // 切换页面后收起抽屉
  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  // 路由切换后回到内容顶部，避免新页面继承上一页的滚动位置
  useEffect(() => {
    const content = document.getElementById("content");
    if (content) content.scrollTop = 0;
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  useEffect(() => {
    const onThemeChange = (event: Event) => {
      const value = (event as CustomEvent<ThemeValue>).detail;
      if (typeof value === "string") setTheme(value);
    };
    const onThemesChange = (event: Event) => {
      const value = (event as CustomEvent<CustomTheme[]>).detail;
      if (Array.isArray(value)) setCustomThemes(value);
    };
    window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
    window.addEventListener(THEMES_CHANGE_EVENT, onThemesChange);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
      window.removeEventListener(THEMES_CHANGE_EVENT, onThemesChange);
    };
  }, [setTheme, setCustomThemes]);

  const toggleTheme = () => {
    const next: ThemeValue = baseTheme === "dark" ? "light" : "dark";
    setTheme(next);
    emitThemeChange(next);
  };

  const refreshCounts = useCallback(() => {
    fetchWordbookWords()
      .then((words) => setWordCount(words.length))
      .catch(() => setWordCount(null));
    fetchReviewQueue(1)
      .then((queue) => setDueCount(queue.dueCount))
      .catch(() => setDueCount(null));
  }, []);

  useEffect(() => {
    refreshCounts();
  }, [refreshCounts, location.pathname]);

  // 生词本增删改后同步侧栏数量，无需切换页面即可更新
  useEffect(() => {
    const onWordbookChanged = () => refreshCounts();
    window.addEventListener("asywl:wordbook-changed", onWordbookChanged);
    return () => window.removeEventListener("asywl:wordbook-changed", onWordbookChanged);
  }, [refreshCounts]);

  const renderNav = (items: NavEntry[]) =>
    items.map(({ to, label, icon: Icon, end }) => (
      <NavLink
        key={to}
        to={to}
        end={end}
        className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}
        title={label}
      >
        <Icon className="icon" strokeWidth={1.8} />
        <span>{label}</span>
        {to === "/wordbook" && wordCount !== null && (
          <span className="nav-badge">{wordCount}</span>
        )}
        {to === "/learn" && dueCount !== null && dueCount > 0 && (
          <span className="nav-badge accent">{dueCount}</span>
        )}
        {to === "/" && <span className="nav-dot" />}
      </NavLink>
    ));

  return (
    <div
      className="app-shell"
      data-mobile-nav={mobileNavOpen ? "open" : "closed"}
    >
      <aside className="sidebar" id="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <img src="/asywl-icon.png" alt="AsyWL 图标" />
          </div>
          <div className="brand-text">
            <strong>AsyWL</strong>
            <span>忆廿 · 单词学习</span>
          </div>
          <button
            type="button"
            className="icon-btn sidebar-collapse"
            title="收起侧边栏"
            onClick={() => setCollapsed(true)}
          >
            <PanelLeftClose className="icon" strokeWidth={1.8} />
          </button>
        </div>

        <nav className="nav" aria-label="主导航" data-testid="app-nav">
          <div className="nav-group">
            <div className="nav-label">学习</div>
            {renderNav(studyNav)}
          </div>
          <div className="nav-group">
            <div className="nav-label">数据</div>
            {renderNav(dataNav)}
          </div>
        </nav>

        <div className="sidebar-foot">
          <NavLink
            to="/settings"
            className={({ isActive }) => `nav-item${isActive ? " active" : ""}`}
            title="设置"
          >
            <Settings className="icon" strokeWidth={1.8} />
            <span>设置</span>
          </NavLink>
        </div>
      </aside>

      <button
        type="button"
        className="sidebar-backdrop"
        aria-label="关闭导航"
        onClick={() => setMobileNavOpen(false)}
      />

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn expand-btn"
              title={isNarrow ? "打开导航" : "展开侧边栏"}
              onClick={() => {
                if (isNarrow) setMobileNavOpen(true);
                else setCollapsed(false);
              }}
            >
              <PanelLeftOpen className="icon" strokeWidth={1.8} />
            </button>
            <div className="breadcrumb">
              <span>工作台</span>
              <ChevronRight className="icon crumb-sep" strokeWidth={1.8} />
              <strong id="breadcrumbCurrent">{currentTitle}</strong>
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="icon-btn"
              id="themeToggle"
              title="切换浅色 / 深色"
              onClick={toggleTheme}
            >
              {baseTheme === "dark" ? (
                <Moon className="icon" strokeWidth={1.8} />
              ) : (
                <Sun className="icon" strokeWidth={1.8} />
              )}
            </button>
          </div>
        </header>

        <main className="content" id="content">
          {children}
        </main>
      </div>

      <UpdatePrompt />
    </div>
  );
}
