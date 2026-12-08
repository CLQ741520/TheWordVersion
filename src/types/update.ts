/** 版本推送 / 在线升级的类型，与 electron/updater.mjs 的状态结构保持一致 */

export type UpdateNoteType = "new" | "update" | "fix" | "other";

export interface UpdateNote {
  type: UpdateNoteType;
  text: string;
}

export interface UpdateHistoryEntry {
  version: string;
  date: string;
  force?: boolean;
  notes: UpdateNote[];
}

export type UpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "downloaded"
  | "installing"
  | "error";

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion: string | null;
  releasedAt: string;
  force: boolean;
  notes: UpdateNote[];
  history: UpdateHistoryEntry[];
  size: number | null;
  progress: number;
  error: string | null;
  suppressed: boolean;
  prompt: boolean;
  origin: "startup" | "foreground" | "manual";
  autoDownload: boolean;
  silentUpdate: boolean;
  downloadUrl: string | null;
  manifestUrl: string;
  /** Android 原生端使用的 versionCode，Web/Electron 下为空 */
  currentVersionCode?: number;
  latestVersionCode?: number;
  /** Android 原生错误码，例如 INSTALL_PERMISSION */
  errorCode?: string | null;
}

export interface UpdateSettings {
  autoDownload: boolean;
  silentUpdate: boolean;
  skippedVersion?: string;
  mutedVersion?: string;
  /** Android 按 versionCode 记录，跳过/静默只影响当前版本 */
  skippedVersionCode?: number;
  mutedVersionCode?: number;
}

export interface AppInfo {
  name: string;
  identifier: string;
  version: string;
  copyright: string;
  author: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  dataDir: string;
  repoUrl: string;
  updatesRepoUrl: string;
  manifestUrl: string;
  updateSupported: boolean;
  versionCode?: number;
}

export interface AsyWLUpdateBridge {
  isElectron: boolean;
  /** electron = 桌面主进程桥；android = Capacitor 原生插件桥 */
  platform?: "electron" | "android";
  getAppInfo: () => Promise<AppInfo>;
  updateGetState: () => Promise<UpdateState>;
  updateGetSettings: () => Promise<UpdateSettings>;
  updateCheck: (manual?: boolean) => Promise<UpdateState>;
  updateDownload: () => Promise<UpdateState>;
  updateCancel: () => Promise<boolean>;
  updateInstall: () => Promise<UpdateState>;
  updateSkip: () => Promise<UpdateState>;
  updateMute: () => Promise<UpdateState>;
  updateRemindLater: () => Promise<UpdateState>;
  updateSetAutoDownload: (value: boolean) => Promise<UpdateSettings>;
  updateSetSilentUpdate: (value: boolean) => Promise<UpdateSettings>;
  onUpdateStatus: (callback: (state: UpdateState) => void) => () => void;
  openExternal: (url: string) => Promise<boolean>;
  quitApp: () => Promise<boolean>;
}

declare global {
  interface Window {
    asywl?: AsyWLUpdateBridge;
  }
}
