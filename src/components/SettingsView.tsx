import React, { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Monitor,
  Moon,
  Sun,
  Check,
  Folder,
  Bell,
  Keyboard,
  RefreshCw,
  Download,
  ExternalLink,
  Slash,
} from "lucide-react";
import type {
  AgyCliStatus,
  AppSettings,
  ProviderConfig,
  UpdateInfo,
  UpdateProgress,
} from "../types";
import { api } from "../lib/api";
import { Toggle } from "./Toggle";

interface SettingsViewProps {
  settings: AppSettings;
  providers: ProviderConfig[];
  updateInfo: UpdateInfo | null;
  agyStatus: AgyCliStatus | null;
  onRefreshAgy: () => void;
  onUpdateInfoChanged: (info: UpdateInfo) => void;
  onSettingsChanged: (settings: AppSettings) => void;
  onOpenSlashCommands?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  providers,
  updateInfo,
  agyStatus,
  onRefreshAgy,
  onUpdateInfoChanged,
  onSettingsChanged,
  onOpenSlashCommands,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [savedNotice, setSavedNotice] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [checkedOnce, setCheckedOnce] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    listen<UpdateProgress>("update:progress", (e) => {
      setUpdateProgress(e.payload);
    }).then((u) => {
      unsub = u;
    });
    return () => {
      if (unsub) unsub();
    };
  }, []);

  const handleSave = async (next: AppSettings) => {
    setDraft(next);
    const saved = await api.saveSettings(next);
    onSettingsChanged(saved);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const info = await api.checkForUpdates();
      onUpdateInfoChanged(info);
      setCheckedOnce(true);
    } catch (err) {
      setUpdateError(String(err));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo?.downloadUrl || !updateInfo.assetName) return;
    setInstallingUpdate(true);
    setUpdateError(null);
    try {
      await api.installUpdate({
        downloadUrl: updateInfo.downloadUrl,
        assetName: updateInfo.assetName,
        expectedDigest: updateInfo.assetDigest,
      });
    } catch (err) {
      setUpdateError(String(err));
      setInstallingUpdate(false);
    }
  };

  return (
    <div className="animate-fade-in flex flex-1 flex-col overflow-hidden" style={{ backgroundColor: "var(--bg-app)" }}>
      <div
        className="flex shrink-0 items-center justify-between border-b px-8 py-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div>
          <h1 className="text-[17px] font-semibold tracking-tight" style={{ color: "var(--text-primary)" }}>
            Settings
          </h1>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
            Manage GitHub updates, appearance, Windows tray behavior, and model defaults.
          </p>
        </div>
        {savedNotice && (
          <span
            className="animate-pop-in flex items-center gap-1 rounded-full border px-3 py-1 text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          >
            <Check className="h-3.5 w-3.5" />
            <span>Saved</span>
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-2xl space-y-5 text-xs">

        {/* App Updates (GitHub) */}
        <div
          className="space-y-3 rounded-2xl border p-4"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: updateInfo?.updateAvailable
              ? "var(--border-strong)"
              : "var(--border-subtle)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                App Updates
              </div>
              <div className="mt-0.5 font-mono text-[11px]" style={{ color: "var(--text-muted)" }}>
                Installed: v{updateInfo?.currentVersion || "0.6.0"} · {draft.updateRepo}
              </div>
            </div>

            <button
              onClick={handleCheckUpdates}
              disabled={checkingUpdate || installingUpdate}
              className="btn-secondary flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? "animate-spin" : ""}`} />
              <span>{checkingUpdate ? "Checking..." : "Check for Updates"}</span>
            </button>
          </div>

          {updateError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-300">
              {updateError}
            </div>
          )}

          {updateInfo?.updateAvailable ? (
            <div
              className="animate-pop-in space-y-3 rounded-xl border p-3.5"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-strong)",
              }}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold" style={{ color: "var(--text-primary)" }}>
                    {updateInfo.releaseName || `Michi Bot v${updateInfo.latestVersion}`} is available
                  </div>
                  {updateInfo.assetName && (
                    <div className="mt-0.5 font-mono text-[11px]" style={{ color: "var(--text-muted)" }}>
                      {updateInfo.assetName} · {(updateInfo.assetSize / (1024 * 1024)).toFixed(2)} MB
                    </div>
                  )}
                </div>
                <a
                  href={updateInfo.releaseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-ghost flex items-center gap-1 rounded-lg px-2 py-1 text-[11px]"
                >
                  <span>GitHub</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {updateInfo.releaseNotes && (
                <p className="max-h-24 overflow-y-auto whitespace-pre-wrap text-[11.5px]" style={{ color: "var(--text-secondary)" }}>
                  {updateInfo.releaseNotes}
                </p>
              )}

              {installingUpdate && updateProgress && (
                <div className="space-y-1.5">
                  <div className="flex justify-between font-mono text-[11px]" style={{ color: "var(--text-secondary)" }}>
                    <span>
                      {updateProgress.stage === "launching"
                        ? "Launching installer..."
                        : "Downloading installer..."}
                    </span>
                    <span>{Math.round(updateProgress.percent)}%</span>
                  </div>
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: "var(--bg-elevated)" }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-150"
                      style={{
                        width: `${updateProgress.percent}%`,
                        backgroundColor: "var(--accent)",
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                {updateInfo.downloadUrl && updateInfo.assetName ? (
                  <button
                    onClick={handleInstallUpdate}
                    disabled={installingUpdate}
                    className="btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      {installingUpdate
                        ? "Updating..."
                        : `Download & Install v${updateInfo.latestVersion}`}
                    </span>
                  </button>
                ) : (
                  <a
                    href={updateInfo.releaseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open Release on GitHub</span>
                  </a>
                )}
              </div>
            </div>
          ) : (
            (checkedOnce || updateInfo) &&
            !updateError && (
              <div
                className="flex items-center gap-2 rounded-xl border px-3 py-2"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                <Check className="h-3.5 w-3.5" />
                <span>
                  You are up to date (v{updateInfo?.currentVersion || "0.2.0"}).
                </span>
              </div>
            )
          )}
        </div>

        {/* Engine Mode & Headless AGY CLI */}
        <div
          className="space-y-3 rounded-2xl border p-4"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                Engine Mode & Headless AGY CLI
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                Run bots via your configured API keys or locally through headless `agy` CLI.
              </div>
            </div>
            <button
              onClick={onRefreshAgy}
              className="btn-secondary flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 font-medium"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Detect AGY</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {[
              { id: "api", label: "API LLM Providers" },
              { id: "agy", label: "Headless AGY CLI" },
            ].map((mode) => (
              <button
                key={mode.id}
                onClick={() => handleSave({ ...draft, engineMode: mode.id })}
                className="btn-secondary rounded-xl py-2 font-medium"
                style={{
                  backgroundColor:
                    draft.engineMode === mode.id ? "var(--bg-elevated)" : "var(--bg-app)",
                  borderColor:
                    draft.engineMode === mode.id
                      ? "var(--text-primary)"
                      : "var(--border-subtle)",
                  color:
                    draft.engineMode === mode.id
                      ? "var(--text-primary)"
                      : "var(--text-secondary)",
                }}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <div
            className="rounded-xl border px-3 py-2 text-[11px]"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            {agyStatus?.installed ? (
              <span className="font-mono">
                Detected agy v{agyStatus.version} ({agyStatus.models.length} models) · {agyStatus.path}
              </span>
            ) : (
              <span className="text-amber-300">
                {agyStatus?.error || "agy CLI not detected yet. Click Detect AGY or set path below."}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                AGY Binary Path
              </label>
              <input
                type="text"
                value={draft.agyBinaryPath}
                onChange={(e) => setDraft({ ...draft, agyBinaryPath: e.target.value })}
                onBlur={() => handleSave(draft)}
                placeholder="agy"
                className="w-full rounded-xl border px-3 py-2 font-mono outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>

            <div>
              <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                Default AGY Model
              </label>
              <select
                value={draft.agyDefaultModel || ""}
                onChange={(e) =>
                  handleSave({ ...draft, agyDefaultModel: e.target.value || null })
                }
                className="w-full rounded-xl border px-3 py-2 outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <option value="">AGY CLI Default</option>
                {(agyStatus?.models || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                AGY Headless Permissions
              </label>
              <select
                value={draft.agyPermissionMode}
                onChange={(e) =>
                  handleSave({ ...draft, agyPermissionMode: e.target.value })
                }
                className="w-full rounded-xl border px-3 py-2 outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <option value="default">Safe (Read-only)</option>
                <option value="accept-edits">Accept Edits</option>
                <option value="autonomous">Full Auto (Skip Permissions)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                AGY Reasoning Effort
              </label>
              <select
                value={draft.agyEffort || ""}
                onChange={(e) =>
                  handleSave({ ...draft, agyEffort: e.target.value || null })
                }
                className="w-full rounded-xl border px-3 py-2 outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <option value="">Default</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="xhigh">XHigh</option>
                <option value="max">Max</option>
              </select>
            </div>
          </div>
        </div>

        {/* Theme */}
        <div
          className="space-y-3 rounded-2xl border p-4"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            Appearance
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "dark", label: "Dark", icon: Moon },
              { id: "light", label: "Light", icon: Sun },
              { id: "system", label: "System", icon: Monitor },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => handleSave({ ...draft, theme: id })}
                className="btn-secondary flex items-center justify-center gap-2 rounded-xl py-2.5 font-medium"
                style={{
                  backgroundColor:
                    draft.theme === id ? "var(--bg-elevated)" : "var(--bg-app)",
                  borderColor:
                    draft.theme === id
                      ? "var(--text-primary)"
                      : "var(--border-subtle)",
                  color:
                    draft.theme === id
                      ? "var(--text-primary)"
                      : "var(--text-secondary)",
                }}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Global Default Model */}
        <div
          className="space-y-3 rounded-2xl border p-4"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            Global Default Model
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                Default Provider
              </label>
              <select
                value={draft.defaultProviderId || ""}
                onChange={(e) => {
                  const pid = e.target.value || null;
                  const p = providers.find((x) => x.id === pid);
                  handleSave({
                    ...draft,
                    defaultProviderId: pid,
                    defaultModel: p?.defaultModel || null,
                  });
                }}
                className="w-full rounded-xl border px-3 py-2 outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <option value="">Auto-select first configured provider</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                Default Model ID
              </label>
              <input
                type="text"
                value={draft.defaultModel || ""}
                onChange={(e) =>
                  setDraft({ ...draft, defaultModel: e.target.value || null })
                }
                onBlur={() => handleSave(draft)}
                placeholder="e.g. gpt-4.1"
                className="w-full rounded-xl border px-3 py-2 font-mono outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
          </div>
        </div>

        {/* Windows Desktop Integration */}
        <div
          className="space-y-3 rounded-2xl border p-4"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            Windows Integration
          </div>

          <div
            onClick={() => handleSave({ ...draft, minimizeToTray: !draft.minimizeToTray })}
            className="card-interactive flex cursor-pointer items-center justify-between rounded-xl border p-3"
            style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-subtle)" }}
          >
            <div>
              <div className="font-medium" style={{ color: "var(--text-primary)" }}>
                Minimize to System Tray on Close
              </div>
              <div style={{ color: "var(--text-muted)" }}>
                Keep Michi Bot and scheduled routines running quietly in the background.
              </div>
            </div>
            <Toggle
              checked={draft.minimizeToTray}
              onChange={(checked) => handleSave({ ...draft, minimizeToTray: checked })}
              ariaLabel="Minimize to System Tray on Close"
            />
          </div>

          <div
            onClick={() => handleSave({ ...draft, notificationsEnabled: !draft.notificationsEnabled })}
            className="card-interactive flex cursor-pointer items-center justify-between rounded-xl border p-3"
            style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5">
              <Bell className="h-4 w-4" style={{ color: "var(--text-secondary)" }} />
              <div>
                <div className="font-medium" style={{ color: "var(--text-primary)" }}>
                  Windows Notifications
                </div>
                <div style={{ color: "var(--text-muted)" }}>
                  Notify when an agent needs tool approval or completes a scheduled routine.
                </div>
              </div>
            </div>
            <Toggle
              checked={draft.notificationsEnabled}
              onChange={(checked) => handleSave({ ...draft, notificationsEnabled: checked })}
              ariaLabel="Windows Notifications"
            />
          </div>

          <div
            className="flex items-center justify-between rounded-xl border p-3"
            style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5">
              <Keyboard className="h-4 w-4" style={{ color: "var(--text-secondary)" }} />
              <div>
                <div className="font-medium" style={{ color: "var(--text-primary)" }}>
                  Global Quick-Invoke Shortcut
                </div>
                <div style={{ color: "var(--text-muted)" }}>
                  Applies on next restart (in-app palette is always Ctrl+K).
                </div>
              </div>
            </div>
            <input
              type="text"
              value={draft.globalHotkey}
              onChange={(e) => setDraft({ ...draft, globalHotkey: e.target.value })}
              onBlur={() => handleSave(draft)}
              className="w-32 rounded-lg border px-2.5 py-1 text-center font-mono outline-none"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          {onOpenSlashCommands && (
            <div
              className="flex items-center justify-between rounded-xl border p-3"
              style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-subtle)" }}
            >
              <div className="flex items-center gap-2.5">
                <Slash className="h-4 w-4" style={{ color: "var(--text-secondary)" }} />
                <div>
                  <div className="font-medium" style={{ color: "var(--text-primary)" }}>
                    Custom &quot;/&quot; Slash Commands
                  </div>
                  <div style={{ color: "var(--text-muted)" }}>
                    Create reusable prompt shortcuts triggered by typing / in chat.
                  </div>
                </div>
              </div>
              <button
                onClick={onOpenSlashCommands}
                className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                Manage Commands
              </button>
            </div>
          )}
        </div>

        {/* Storage & About */}
        <div
          className="space-y-2 rounded-2xl border p-4"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            <Folder className="h-4 w-4" style={{ color: "var(--text-secondary)" }} />
            <span>Local Data & Workspaces</span>
          </div>
          <div
            className="rounded-xl border px-3 py-2 font-mono text-[11px]"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            {draft.workspacesRoot}
          </div>
          <p className="pt-1" style={{ color: "var(--text-muted)" }}>
            Michi Bot v{updateInfo?.currentVersion || "0.6.0"} · Native Rust + WebView2 · MIT License
          </p>
        </div>
        </div>
      </div>
    </div>
  );
};
