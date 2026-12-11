import React, { useState } from "react";
import { Monitor, Moon, Sun, Check, Folder, Bell, Keyboard } from "lucide-react";
import type { AppSettings, ProviderConfig } from "../types";
import { api } from "../lib/api";

interface SettingsViewProps {
  settings: AppSettings;
  providers: ProviderConfig[];
  onSettingsChanged: (settings: AppSettings) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  providers,
  onSettingsChanged,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = async (next: AppSettings) => {
    setDraft(next);
    const saved = await api.saveSettings(next);
    onSettingsChanged(saved);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6" style={{ backgroundColor: "var(--bg-app)" }}>
      <div className="mx-auto max-w-2xl space-y-6 text-xs">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight" style={{ color: "var(--text-primary)" }}>
              Settings
            </h1>
            <p className="mt-1" style={{ color: "var(--text-secondary)" }}>
              Customize appearance, Windows tray behavior, and global model defaults.
            </p>
          </div>
          {savedNotice && (
            <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              <span>Saved</span>
            </span>
          )}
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
              { id: "dark", label: "MichiNight (Dark)", icon: Moon },
              { id: "light", label: "MichiDay (Light)", icon: Sun },
              { id: "system", label: "System Auto", icon: Monitor },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => handleSave({ ...draft, theme: id })}
                className="flex items-center justify-center gap-2 rounded-xl border py-2.5 font-medium transition-colors"
                style={{
                  backgroundColor:
                    draft.theme === id ? "var(--bg-elevated)" : "var(--bg-app)",
                  borderColor:
                    draft.theme === id ? "#22D3EE" : "var(--border-subtle)",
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

          <label className="flex cursor-pointer items-center justify-between rounded-xl border p-3"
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
            <input
              type="checkbox"
              checked={draft.minimizeToTray}
              onChange={(e) =>
                handleSave({ ...draft, minimizeToTray: e.target.checked })
              }
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border p-3"
            style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5">
              <Bell className="h-4 w-4 text-cyan-400" />
              <div>
                <div className="font-medium" style={{ color: "var(--text-primary)" }}>
                  Windows Notifications
                </div>
                <div style={{ color: "var(--text-muted)" }}>
                  Notify when an agent needs tool approval or completes a scheduled routine.
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={draft.notificationsEnabled}
              onChange={(e) =>
                handleSave({ ...draft, notificationsEnabled: e.target.checked })
              }
            />
          </label>

          <div
            className="flex items-center justify-between rounded-xl border p-3"
            style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5">
              <Keyboard className="h-4 w-4 text-violet-400" />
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
            <Folder className="h-4 w-4 text-amber-400" />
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
            Michi Bot v0.1.0 · Native Rust + WebView2 · MIT License
          </p>
        </div>
      </div>
    </div>
  );
};
