import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { createMobileBridge } from "@/services/mobileUpdater";
import type {
  AppInfo,
  AsyWLUpdateBridge,
  UpdateSettings,
  UpdateState,
} from "@/types/update";
import { recordInstalledVersion } from "@/utils/installedVersions";

const REPO_URL = "https://gitee.com/LikQ0317/the-word";
const UPDATES_REPO_URL = "https://gitee.com/LikQ0317/asy-wl-update";
const MANIFEST_URL = "https://gitee.com/LikQ0317/asy-wl-update/raw/main/latest.json";

const EMPTY_STATE: UpdateState = {
  status: "idle",
  currentVersion: __APP_VERSION__,
  latestVersion: null,
  releasedAt: "",
  force: false,
  notes: [],
  history: [],
  size: null,
  progress: 0,
  error: null,
  suppressed: false,
  prompt: false,
  origin: "startup",
  autoDownload: false,
  silentUpdate: false,
  downloadUrl: null,
  manifestUrl: MANIFEST_URL,
};

const BROWSER_INFO: AppInfo = {
  name: "AsyWL",
  identifier: "AsyWL",
  version: __APP_VERSION__,
  copyright: "Copyright © 2026 卢盛兴",
  author: "卢盛兴",
  electron: "—",
  chrome: "—",
  node: "—",
  platform: "Web / Android",
  dataDir: "",
  repoUrl: REPO_URL,
  updatesRepoUrl: UPDATES_REPO_URL,
  manifestUrl: MANIFEST_URL,
  updateSupported: false,
};

function useAppUpdate() {
  // Electron 桥优先；Android 原生壳里用 Capacitor 插件桥；浏览器两者都没有。
  const electronBridge = useMemo<AsyWLUpdateBridge | undefined>(
    () => (typeof window !== "undefined" ? window.asywl : undefined),
    []
  );
  const mobileBridge = useMemo(() => createMobileBridge(), []);
  const bridge = electronBridge ?? mobileBridge ?? undefined;
  const supported = Boolean(bridge);
  const platform: "electron" | "android" | "web" = bridge
    ? bridge.isElectron
      ? "electron"
      : "android"
    : "web";
  const [info, setInfo] = useState<AppInfo>(BROWSER_INFO);
  const [state, setState] = useState<UpdateState>(EMPTY_STATE);
  const [settings, setSettings] = useState<UpdateSettings>({
    autoDownload: false,
    silentUpdate: false,
  });

  useEffect(() => {
    if (!bridge) return;

    let alive = true;
    Promise.all([bridge.getAppInfo(), bridge.updateGetState(), bridge.updateGetSettings()])
      .then(([nextInfo, nextState, nextSettings]) => {
        if (!alive) return;
        setInfo(nextInfo);
        setState(nextState);
        setSettings(nextSettings);
        // 记录本机运行过的版本，供「更新日志只显示安装过的版本」过滤使用。
        recordInstalledVersion(nextInfo.version);
      })
      .catch(() => {
        if (alive) setInfo({ ...BROWSER_INFO, version: "—" });
      });

    const off = bridge.onUpdateStatus((next) => {
      if (!alive) return;
      setState(next);
      setSettings((prev) => ({
        ...prev,
        autoDownload: next.autoDownload,
        silentUpdate: next.silentUpdate,
      }));
    });

    // Android：等 WebView 挂载完成后再做冷启动检查，原生 check 完成后会推送弹窗状态。
    let startupTimer: number | undefined;
    if (!bridge.isElectron) {
      startupTimer = window.setTimeout(() => {
        if (!alive) return;
        void bridge
          .updateCheck(false)
          .then((next) => {
            if (alive) setState(next);
          })
          .catch(() => {});
      }, 1500);
    }

    return () => {
      alive = false;
      if (startupTimer) window.clearTimeout(startupTimer);
      off();
    };
  }, [bridge]);

  // Android 从后台回前台时，同步原生侧可能在暂停期间变化的状态。
  useEffect(() => {
    if (!bridge || bridge.isElectron) return;
    const sync = () => {
      if (document.visibilityState !== "visible") return;
      void bridge
        .updateGetState()
        .then(setState)
        .catch(() => {});
    };
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [bridge]);

  const check = useCallback(
    async (manual = true) => {
      if (!bridge) return null;
      const next = await bridge.updateCheck(manual);
      setState(next);
      return next;
    },
    [bridge]
  );

  const download = useCallback(async () => {
    if (!bridge) return null;
    const next = await bridge.updateDownload();
    setState(next);
    return next;
  }, [bridge]);

  const cancelDownload = useCallback(async () => {
    if (!bridge) return;
    await bridge.updateCancel();
  }, [bridge]);

  const install = useCallback(async () => {
    if (!bridge) return null;
    const next = await bridge.updateInstall();
    setState(next);
    return next;
  }, [bridge]);

  const skip = useCallback(async () => {
    if (!bridge) return null;
    const next = await bridge.updateSkip();
    setState(next);
    return next;
  }, [bridge]);

  const mute = useCallback(async () => {
    if (!bridge) return null;
    const next = await bridge.updateMute();
    setState(next);
    return next;
  }, [bridge]);

  const remindLater = useCallback(async () => {
    if (!bridge) return;
    const next = await bridge.updateRemindLater();
    setState(next);
  }, [bridge]);

  const setAutoDownload = useCallback(
    async (value: boolean) => {
      if (!bridge) return;
      const next = await bridge.updateSetAutoDownload(value);
      setSettings((prev) => ({ ...prev, ...next }));
      setState((prev) => ({ ...prev, autoDownload: next.autoDownload }));
    },
    [bridge]
  );

  const setSilentUpdate = useCallback(
    async (value: boolean) => {
      if (!bridge) return;
      const next = await bridge.updateSetSilentUpdate(value);
      setSettings((prev) => ({ ...prev, ...next }));
      // Android 上开启静默更新会联动开启自动下载，这里同步保持界面一致。
      setState((prev) => ({
        ...prev,
        silentUpdate: next.silentUpdate,
        autoDownload: next.autoDownload,
      }));
    },
    [bridge]
  );

  const openExternal = useCallback(
    (url: string) => {
      if (!url) return;
      if (bridge) void bridge.openExternal(url);
      else window.open(url, "_blank", "noopener,noreferrer");
    },
    [bridge]
  );

  const quitApp = useCallback(() => {
    if (bridge) void bridge.quitApp();
  }, [bridge]);

  return {
    supported,
    platform,
    info,
    state,
    settings,
    promptOpen: supported && state.prompt,
    check,
    download,
    cancelDownload,
    install,
    skip,
    mute,
    remindLater,
    setAutoDownload,
    setSilentUpdate,
    openExternal,
    quitApp,
  };
}

export type UpdateApi = ReturnType<typeof useAppUpdate>;

const UpdateContext = createContext<UpdateApi | null>(null);

export function UpdateProvider({ children }: { children: ReactNode }) {
  const api = useAppUpdate();
  return <UpdateContext.Provider value={api}>{children}</UpdateContext.Provider>;
}

export function useUpdate(): UpdateApi {
  const value = useContext(UpdateContext);
  if (!value) throw new Error("useUpdate 必须在 UpdateProvider 内使用");
  return value;
}

/** 只读的展示辅助：版本号、日期、安装包大小 */
export function formatBytes(n: number | null): string {
  if (!n || n <= 0) return "—";
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
