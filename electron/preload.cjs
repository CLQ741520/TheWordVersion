/**
 * 渲染层桥（sandbox 兼容，必须是 CommonJS）。
 *
 * 只暴露白名单方法，不把 Node / ipcRenderer 整体交给页面。
 */
const { contextBridge, ipcRenderer } = require("electron");

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld("asywl", {
  isElectron: true,

  getAppInfo: () => invoke("asywl:get-app-info"),

  updateGetState: () => invoke("asywl:update-get-state"),
  updateGetSettings: () => invoke("asywl:update-get-settings"),
  updateCheck: (manual = true) => invoke("asywl:update-check", { manual }),
  updateDownload: () => invoke("asywl:update-download"),
  updateCancel: () => invoke("asywl:update-cancel"),
  updateInstall: () => invoke("asywl:update-install"),
  updateSkip: () => invoke("asywl:update-skip"),
  updateMute: () => invoke("asywl:update-mute"),
  updateRemindLater: () => invoke("asywl:update-remind-later"),
  updateSetAutoDownload: (value) => invoke("asywl:update-set-auto-download", Boolean(value)),
  updateSetSilentUpdate: (value) => invoke("asywl:update-set-silent-update", Boolean(value)),

  onUpdateStatus: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on("asywl:update-status", handler);
    return () => ipcRenderer.removeListener("asywl:update-status", handler);
  },

  openExternal: (url) => invoke("asywl:open-external", url),
  quitApp: () => invoke("asywl:quit-app"),
});
