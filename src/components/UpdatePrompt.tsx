import { useEffect, useState } from "react";

import { formatBytes, useUpdate } from "@/contexts/UpdateContext";
import type { UpdateNote } from "@/types/update";

function featureNotes(notes: UpdateNote[]) {
  return (notes || []).filter((n) => n.type === "new" || n.type === "update");
}

/**
 * 启动时发现新版本的提示。
 * 非强制更新可以「去更新 / 跳过此版本 / 下次再说」，并勾选「不再提醒此版本」；
 * 强制更新只留「立即更新」和「退出应用」。
 */
export function UpdatePrompt() {
  const update = useUpdate();
  const s = update.state;
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    setMuted(false);
  }, [s.latestVersion]);

  if (!update.promptOpen || !s.latestVersion) return null;

  const percent = Math.round(Math.max(0, Math.min(1, s.progress)) * 100);
  const notes = featureNotes(s.notes);
  const force = s.force;

  const later = async () => {
    if (muted && !force) await update.mute();
    await update.remindLater();
  };

  const skip = async () => {
    await update.skip();
    if (muted) await update.mute();
  };

  const primary = () => {
    if (s.status === "downloaded") void update.install();
    else void update.download();
  };

  return (
    <div className="modal-layer open" role="dialog" aria-modal="true" aria-label="发现新版本">
      <div className="modal-backdrop" />
      <div className="modal modal--update">
        <div className="modal-head">
          <h3>{force ? "需要更新 AsyWL" : "发现新版本"}</h3>
          <span className="badge soft update-version">
            v{s.currentVersion} → v{s.latestVersion}
          </span>
        </div>

        <div className="modal-body">
          <p className="update-summary">
            {force
              ? `这个版本是强制更新（v${s.latestVersion}），完成更新后才能继续使用。`
              : `新版本 v${s.latestVersion} 已经可以安装。`}
            {s.releasedAt && <span> · {s.releasedAt}</span>}
            {s.size ? <span> · 安装包 {formatBytes(s.size)}</span> : null}
          </p>

          {notes.length > 0 && (
            <ul className="update-notes">
              {notes.map((note, index) => (
                <li key={`${note.type}-${index}`} className="update-note">
                  <span className={`update-note-tag ${note.type}`}>
                    {note.type === "new" ? "新增" : "更新"}
                  </span>
                  <span>{note.text}</span>
                </li>
              ))}
            </ul>
          )}

          {s.status === "downloading" && (
            <div className="update-progress">
              <div className="progress-track sm">
                <div className="progress-fill" style={{ width: `${percent}%` }} />
              </div>
              <span className="update-progress-text">{percent}%</span>
            </div>
          )}
          {s.status === "downloading" && (
            <p className="update-hint">正在下载安装包，下载完成后会自动校验 SHA256。</p>
          )}
          {update.platform === "android" && s.status === "downloaded" && (
            <p className="update-hint">
              点「立即安装」会打开系统安装界面，请允许 AsyWL 安装未知来源应用。
            </p>
          )}

          {s.error && <p className="update-error">{s.error}</p>}
          {s.suppressed && !force && (
            <p className="update-hint">你之前跳过或不再提醒这个版本，仍可以手动更新。</p>
          )}

          {!force && s.status !== "downloading" && s.status !== "installing" && (
            <label className="update-mute">
              <input
                type="checkbox"
                checked={muted}
                onChange={(event) => setMuted(event.target.checked)}
              />
              <span>不再提醒此版本（下一个版本仍会提醒）</span>
            </label>
          )}
        </div>

        <div className="modal-foot update-foot">
          {force ? (
            <>
              <button type="button" className="btn ghost" onClick={update.quitApp}>
                退出应用
              </button>
              {s.status === "downloading" && (
                <button type="button" className="btn ghost" onClick={() => void update.cancelDownload()}>
                  取消下载
                </button>
              )}
              <button
                type="button"
                className="btn primary"
                disabled={s.status === "downloading" || s.status === "installing"}
                onClick={primary}
              >
                {s.status === "downloaded"
                  ? "立即安装"
                  : s.status === "error"
                    ? "重试下载"
                    : s.status === "downloading"
                      ? "正在下载…"
                      : s.status === "installing"
                        ? "正在安装…"
                        : "立即更新"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn ghost"
                disabled={s.status === "installing"}
                onClick={() => void later()}
              >
                下次再说
              </button>
              <button
                type="button"
                className="btn ghost"
                disabled={s.status === "installing"}
                onClick={() => void skip()}
              >
                跳过此版本
              </button>
              {s.status === "downloading" ? (
                <>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => void update.cancelDownload()}
                  >
                    取消下载
                  </button>
                  <button type="button" className="btn primary" disabled>
                    正在下载… {percent}%
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn primary"
                  disabled={s.status === "installing"}
                  onClick={primary}
                >
                  {s.status === "downloaded"
                    ? "立即安装"
                    : s.status === "error"
                      ? "重试下载"
                      : s.status === "installing"
                        ? "正在安装…"
                        : "立即更新"}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
