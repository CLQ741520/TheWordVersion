import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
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
  Search,
  Settings,
  Sparkles,
  Sun,
} from "lucide-react";

import { useLocalStorage } from "@/hooks/useLocalStorage";
import { getOrCreateClientId } from "@/services/clientId";
import { API_BASE } from "@/services/config";
import { fetchReviewQueue } from "@/services/studyService";
import { fetchWordbookWords } from "@/services/wordbookService";

interface NavEntry {
  to: string;
  label: string;
  icon: typeof ScanLine;
  end?: boolean;
}

const studyNav: NavEntry[] = [
  { to: "/", label: "单词识别", icon: ScanLine, end: true },
  { to: "/wordbook", label: "生词本", icon: BookOpen },
  { to: "/review", label: "复习", icon: Sparkles },
  { to: "/read", label: "跟读", icon: Mic },
  { to: "/quiz", label: "测验", icon: ListChecks },
];

const dataNav: NavEntry[] = [
  { to: "/history", label: "识别历史", icon: History },
  { to: "/stats", label: "学习统计", icon: BarChart3 },
];

const pageTitles: Record<string, string> = {
  "/": "单词识别",
  "/wordbook": "生词本",
  "/review": "复习",
  "/read": "跟读",
  "/quiz": "测验",
  "/history": "识别历史",
  "/stats": "学习统计",
  "/settings": "设置",
};

function formatDeviceId(clientId: string): string {
  if (clientId.length <= 14) return clientId;
  return `${clientId.slice(0, 8)}…${clientId.slice(-6)}`;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const searchRef = useRef<HTMLInputElement>(null);

  const [collapsed, setCollapsed] = useLocalStorage("asywl:sidebar", false);
  const [theme, setTheme] = useLocalStorage<"light" | "dark">("asywl:theme", "light");
  const [density] = useLocalStorage<"comfortable" | "compact">("asywl:density", "comfortable");
  const [query, setQuery] = useState("");
  const [wordCount, setWordCount] = useState<number | null>(null);
  const [dueCount, setDueCount] = useState<number | null>(null);
  const [syncState, setSyncState] = useState<"checking" | "ok" | "offline">("checking");

  const clientId = useMemo(() => getOrCreateClientId(), []);
  const currentTitle = pageTitles[location.pathname] ?? "单词识别";

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.collapsed = collapsed ? "true" : "false";
  }, [collapsed]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  useEffect(() => {
    const onThemeChange = (event: Event) => {
      const value = (event as CustomEvent<"light" | "dark">).detail;
      if (value === "light" || value === "dark") setTheme(value);
    };
    window.addEventListener("asywl:theme-change", onThemeChange);
    return () => window.removeEventListener("asywl:theme-change", onThemeChange);
  }, [setTheme]);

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
    axios
      .get(`${API_BASE}/health`)
      .then(() => setSyncState("ok"))
      .catch(() => setSyncState("offline"));
  }, [refreshCounts, location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const submitSearch = () => {
    const value = query.trim();
    if (!value) return;
    navigate(`/wordbook?q=${encodeURIComponent(value)}`);
    setQuery("");
  };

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
        {to === "/review" && dueCount !== null && dueCount > 0 && (
          <span className="nav-badge accent">{dueCount}</span>
        )}
        {to === "/" && <span className="nav-dot" />}
      </NavLink>
    ));

  return (
    <div className="app-shell">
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
          <div className="device-card">
            <div className="device-card-top">
              <span className={`status-dot${syncState === "offline" ? " offline" : ""}`} />
              <span>
                {syncState === "checking"
                  ? "正在连接数据服务…"
                  : syncState === "ok"
                    ? "服务端同步正常"
                    : "离线 · 数据保存在本机"}
              </span>
            </div>
            <div className="device-id">设备 {formatDeviceId(clientId)}</div>
            <div className="device-meta">不显示服务器地址</div>
          </div>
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

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn expand-btn"
              title="展开侧边栏"
              onClick={() => setCollapsed(false)}
            >
              <PanelLeftOpen className="icon" strokeWidth={1.8} />
            </button>
            <div className="breadcrumb">
              <span>工作台</span>
              <ChevronRight className="icon crumb-sep" strokeWidth={1.8} />
              <strong id="breadcrumbCurrent">{currentTitle}</strong>
            </div>
          </div>

          <div className="topbar-center">
            <div className="searchbox" id="searchbox">
              <Search className="icon" strokeWidth={1.8} />
              <input
                ref={searchRef}
                id="globalSearch"
                type="text"
                placeholder="搜索生词本中的单词或释义…"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") submitSearch();
                }}
              />
              <kbd>Ctrl K</kbd>
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="icon-btn"
              id="themeToggle"
              title="切换浅色 / 深色"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? (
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
    </div>
  );
}
