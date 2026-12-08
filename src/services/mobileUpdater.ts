import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

import type {
  AppInfo,
  AsyWLUpdateBridge,
  UpdateSettings,
  UpdateState,
} from "@/types/update";

/**
 * Android 原生更新插件（android/app/src/main/java/com/lushengxing/asywl/MobileUpdaterPlugin.java）。
 * 清单拉取、下载、校验、安装都在原生完成，避免 WebView 的 CORS 与文件目录限制。
 */
interface MobileUpdaterPlugin {
  getAppInfo(): Promise<AppInfo>;
  getState(): Promise<UpdateState>;
  getSettings(): Promise<UpdateSettings>;
  check(options: { manual: boolean }): Promise<UpdateState>;
  download(): Promise<UpdateState>;
  cancelDownload(): Promise<{ cancelled: boolean }>;
  install(): Promise<UpdateState>;
  skip(): Promise<UpdateState>;
  mute(): Promise<UpdateState>;
  remindLater(): Promise<UpdateState>;
  setAutoDownload(options: { value: boolean }): Promise<UpdateSettings>;
  setSilentUpdate(options: { value: boolean }): Promise<UpdateSettings>;
  openExternal(options: { url: string }): Promise<{ opened: boolean }>;
  quitApp(): Promise<void>;
  addListener(
    eventName: "updateStatus",
    listener: (event: { state: UpdateState }) => void
  ): Promise<PluginListenerHandle>;
  removeAllListeners(): Promise<void>;
}

const MobileUpdater = registerPlugin<MobileUpdaterPlugin>("MobileUpdater");

async function safeState(run: () => Promise<UpdateState>): Promise<UpdateState | null> {
  try {
    return await run();
  } catch {
    try {
      return await MobileUpdater.getState();
    } catch {
      return null;
    }
  }
}

async function safeSettings(
  run: () => Promise<UpdateSettings>
): Promise<UpdateSettings | null> {
  try {
    return await run();
  } catch {
    try {
      return await MobileUpdater.getSettings();
    } catch {
      return null;
    }
  }
}

/** 只在 Android Capacitor 原生壳里返回桥；浏览器 / Electron 返回 null。 */
export function createMobileBridge(): AsyWLUpdateBridge | null {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
    return null;
  }
  if (!Capacitor.isPluginAvailable("MobileUpdater")) {
    return null;
  }

  const bridge: AsyWLUpdateBridge = {
    isElectron: false,
    platform: "android",

    getAppInfo: () => MobileUpdater.getAppInfo(),
    updateGetState: () => MobileUpdater.getState(),
    updateGetSettings: () => MobileUpdater.getSettings(),

    updateCheck: async (manual = true) => {
      const next = await safeState(() => MobileUpdater.check({ manual }));
      return next ?? (await MobileUpdater.getState());
    },
    updateDownload: async () => {
      const next = await safeState(() => MobileUpdater.download());
      return next ?? (await MobileUpdater.getState());
    },
    updateCancel: async () => {
      try {
        const result = await MobileUpdater.cancelDownload();
        return Boolean(result?.cancelled);
      } catch {
        return false;
      }
    },
    updateInstall: async () => {
      const next = await safeState(() => MobileUpdater.install());
      return next ?? (await MobileUpdater.getState());
    },
    updateSkip: async () => {
      const next = await safeState(() => MobileUpdater.skip());
      return next ?? (await MobileUpdater.getState());
    },
    updateMute: async () => {
      const next = await safeState(() => MobileUpdater.mute());
      return next ?? (await MobileUpdater.getState());
    },
    updateRemindLater: async () => {
      const next = await safeState(() => MobileUpdater.remindLater());
      return next ?? (await MobileUpdater.getState());
    },

    updateSetAutoDownload: async (value: boolean) => {
      const next = await safeSettings(() => MobileUpdater.setAutoDownload({ value }));
      return next ?? (await MobileUpdater.getSettings());
    },
    updateSetSilentUpdate: async (value: boolean) => {
      const next = await safeSettings(() => MobileUpdater.setSilentUpdate({ value }));
      return next ?? (await MobileUpdater.getSettings());
    },

    onUpdateStatus: (callback) => {
      let disposed = false;
      let handle: PluginListenerHandle | null = null;
      MobileUpdater.addListener("updateStatus", (event) => {
        if (!disposed && event?.state) callback(event.state);
      })
        .then((next) => {
          if (disposed) void next.remove();
          else handle = next;
        })
        .catch(() => {});
      return () => {
        disposed = true;
        if (handle) {
          void handle.remove();
          handle = null;
        }
      };
    },

    openExternal: async (url: string) => {
      if (!/^https?:\/\//i.test(url)) return false;
      try {
        const result = await MobileUpdater.openExternal({ url });
        return Boolean(result?.opened);
      } catch {
        return false;
      }
    },
    quitApp: async () => {
      try {
        await MobileUpdater.quitApp();
        return true;
      } catch {
        return false;
      }
    },
  };

  return bridge;
}
