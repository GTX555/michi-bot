import React, { useEffect, useState } from "react";
import { X, Download, Trash2, Save } from "lucide-react";
import {
  ALL_TOOLS,
  type Bot,
  type ProviderConfig,
  type SidebarSection,
} from "../types";
import { ACCENT_COLORS, AVATAR_SHAPES, BotAvatar } from "../lib/avatars";
import { api } from "../lib/api";

interface BotDetailsDrawerProps {
  bot: Bot;
  sections: SidebarSection[];
  providers: ProviderConfig[];
  onClose: () => void;
  onUpdated: (bot: Bot) => void;
  onDeleted: (botId: string) => void;
}

export const BotDetailsDrawer: React.FC<BotDetailsDrawerProps> = ({
  bot,
  sections,
  providers,
  onClose,
  onUpdated,
  onDeleted,
}) => {
  const [name, setName] = useState(bot.name);
  const [role, setRole] = useState(bot.role);
  const [avatarShape, setAvatarShape] = useState(bot.avatarShape);
  const [accentColor, setAccentColor] = useState(bot.accentColor);
  const [sectionId, setSectionId] = useState(bot.sectionId);
  const [isPinned, setIsPinned] = useState(bot.isPinned);
  const [systemPrompt, setSystemPrompt] = useState(bot.systemPrompt);
  const [providerId, setProviderId] = useState(bot.providerId || "");
  const [model, setModel] = useState(bot.model || "");
  const [temperature, setTemperature] = useState(bot.temperature);
  const [maxSteps, setMaxSteps] = useState(bot.maxSteps);
  const [workspaceDir, setWorkspaceDir] = useState(bot.workspaceDir);
  const [approvalMode, setApprovalMode] = useState(bot.approvalMode);
  const [enabledTools, setEnabledTools] = useState<string[]>(bot.enabledTools);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setName(bot.name);
    setRole(bot.role);
    setAvatarShape(bot.avatarShape);
    setAccentColor(bot.accentColor);
    setSectionId(bot.sectionId);
    setIsPinned(bot.isPinned);
    setSystemPrompt(bot.systemPrompt);
    setProviderId(bot.providerId || "");
    setModel(bot.model || "");
    setTemperature(bot.temperature);
    setMaxSteps(bot.maxSteps);
    setWorkspaceDir(bot.workspaceDir);
    setApprovalMode(bot.approvalMode);
    setEnabledTools(bot.enabledTools);
    setNotice(null);
  }, [bot]);

  const selectedProvider = providers.find((p) => p.id === providerId);

  const toggleTool = (toolId: string) => {
    setEnabledTools((prev) =>
      prev.includes(toolId) ? prev.filter((t) => t !== toolId) : [...prev, toolId]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const updated = await api.updateBot({
        id: bot.id,
        name,
        role,
        avatarShape,
        accentColor,
        sectionId,
        isPinned,
        systemPrompt,
        providerId: providerId || null,
        model: model || null,
        temperature,
        maxSteps,
        workspaceDir,
        approvalMode,
        enabledTools,
      });
      onUpdated(updated);
      setNotice("Saved changes");
    } catch (err) {
      setNotice(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleExportTemplate = async () => {
    try {
      const tpl = await api.exportBotTemplate(bot.id);
      const blob = new Blob([JSON.stringify(tpl, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${bot.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-bot.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setNotice(String(err));
    }
  };

  const handleDelete = async () => {
    try {
      await api.deleteBot(bot.id);
      onDeleted(bot.id);
    } catch (err) {
      setNotice(String(err));
    }
  };

  return (
    <aside
      className="flex h-full w-[380px] shrink-0 flex-col border-l"
      style={{
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <div
        className="flex h-[54px] shrink-0 items-center justify-between border-b px-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-primary)" }}>
          Bot Details
        </span>
        <button
          onClick={onClose}
          className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]"
          style={{ color: "var(--text-muted)" }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {/* Identity Preview */}
        <div className="flex items-center gap-3">
          <BotAvatar shape={avatarShape} color={accentColor} size="lg" />
          <div className="flex-1 space-y-1.5">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Bot Name"
              required
              className="w-full rounded-lg border px-2.5 py-1.5 text-sm font-semibold outline-none"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            />
            <input
              type="text"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Role / Specialty"
              className="w-full rounded-lg border px-2.5 py-1 text-xs outline-none"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            />
          </div>
        </div>

        {/* Shape & Color Picker */}
        <div className="space-y-2">
          <label className="block font-medium" style={{ color: "var(--text-secondary)" }}>
            Shape & Accent Color
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            {AVATAR_SHAPES.map((s) => (
              <button
                type="button"
                key={s.id}
                onClick={() => setAvatarShape(s.id)}
                className="flex flex-col items-center gap-1 rounded-lg border py-1.5 transition-colors"
                style={{
                  backgroundColor:
                    avatarShape === s.id ? "var(--bg-elevated)" : "var(--bg-app)",
                  borderColor:
                    avatarShape === s.id ? accentColor : "var(--border-subtle)",
                }}
              >
                <BotAvatar shape={s.id} color={accentColor} size="xs" />
                <span className="text-[10px]" style={{ color: "var(--text-secondary)" }}>
                  {s.label}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 pt-1">
            {ACCENT_COLORS.map((c) => (
              <button
                type="button"
                key={c.hex}
                onClick={() => setAccentColor(c.hex)}
                title={c.name}
                className="h-6 w-6 rounded-full border-2 transition-transform hover:scale-110"
                style={{
                  backgroundColor: c.hex,
                  borderColor:
                    accentColor.toLowerCase() === c.hex.toLowerCase()
                      ? "#FFFFFF"
                      : "transparent",
                }}
              />
            ))}
          </div>
        </div>

        {/* Section & Pin */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block font-medium" style={{ color: "var(--text-secondary)" }}>
              Section
            </label>
            <select
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
              className="w-full rounded-lg border px-2 py-1.5 outline-none"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <label className="flex w-full cursor-pointer items-center justify-between rounded-lg border px-2.5 py-1.5"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <span style={{ color: "var(--text-primary)" }}>Pin to Top</span>
              <input
                type="checkbox"
                checked={bot.isPrimary || isPinned}
                disabled={bot.isPrimary}
                onChange={(e) => setIsPinned(e.target.checked)}
              />
            </label>
          </div>
        </div>

        {/* LLM Provider & Model */}
        <div className="space-y-2 rounded-xl border p-3" style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-subtle)" }}>
          <div className="font-semibold" style={{ color: "var(--text-primary)" }}>
            Model Routing
          </div>
          <div>
            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
              Provider
            </label>
            <select
              value={providerId}
              onChange={(e) => {
                const pid = e.target.value;
                setProviderId(pid);
                const p = providers.find((x) => x.id === pid);
                setModel(p ? p.defaultModel : "");
              }}
              className="w-full rounded-lg border px-2 py-1.5 outline-none"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              <option value="">Inherit Global Default</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {providerId && (
            <div>
              <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                Model ID
              </label>
              <input
                type="text"
                list="bot-model-suggestions"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={selectedProvider?.defaultModel || "e.g. gpt-4.1"}
                className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <datalist id="bot-model-suggestions">
                {(selectedProvider?.models || []).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <div>
              <label className="mb-1 flex justify-between" style={{ color: "var(--text-secondary)" }}>
                <span>Temp</span>
                <span className="font-mono">{temperature.toFixed(1)}</span>
              </label>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(parseFloat(e.target.value))}
                className="w-full"
              />
            </div>
            <div>
              <label className="mb-1 flex justify-between" style={{ color: "var(--text-secondary)" }}>
                <span>Max Steps</span>
                <span className="font-mono">{maxSteps}</span>
              </label>
              <input
                type="range"
                min={1}
                max={25}
                step={1}
                value={maxSteps}
                onChange={(e) => setMaxSteps(parseInt(e.target.value, 10))}
                className="w-full"
              />
            </div>
          </div>
        </div>

        {/* System Instructions */}
        <div>
          <label className="mb-1 block font-medium" style={{ color: "var(--text-secondary)" }}>
            System Instructions
          </label>
          <textarea
            rows={5}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className="w-full rounded-xl border p-2.5 text-xs leading-relaxed outline-none"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          />
        </div>

        {/* Workspace Folder */}
        <div>
          <label className="mb-1 block font-medium" style={{ color: "var(--text-secondary)" }}>
            Workspace Folder
          </label>
          <input
            type="text"
            value={workspaceDir}
            onChange={(e) => setWorkspaceDir(e.target.value)}
            className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          />
        </div>

        {/* Approval Policy */}
        <div>
          <label className="mb-1.5 block font-medium" style={{ color: "var(--text-secondary)" }}>
            Approval Checkpoint Policy
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { id: "sensitive", label: "Sensitive" },
              { id: "always", label: "Always Ask" },
              { id: "autonomous", label: "Autonomous" },
            ].map((pol) => (
              <button
                type="button"
                key={pol.id}
                onClick={() => setApprovalMode(pol.id)}
                className="rounded-lg border py-1.5 text-[11px] font-medium transition-colors"
                style={{
                  backgroundColor:
                    approvalMode === pol.id ? "var(--bg-elevated)" : "var(--bg-app)",
                  borderColor:
                    approvalMode === pol.id ? accentColor : "var(--border-subtle)",
                  color:
                    approvalMode === pol.id
                      ? "var(--text-primary)"
                      : "var(--text-secondary)",
                }}
              >
                {pol.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tool Permissions */}
        <div>
          <label className="mb-1.5 block font-medium" style={{ color: "var(--text-secondary)" }}>
            Enabled Capabilities
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {ALL_TOOLS.map((t) => {
              const checked = enabledTools.includes(t.id);
              return (
                <label
                  key={t.id}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: checked ? `${accentColor}55` : "var(--border-subtle)",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleTool(t.id)}
                  />
                  <span style={{ color: "var(--text-primary)" }}>{t.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {notice && (
          <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-cyan-300">
            {notice}
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 font-semibold text-black transition-opacity hover:opacity-90"
            style={{ backgroundColor: accentColor }}
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? "Saving..." : "Save Changes"}</span>
          </button>

          <button
            type="button"
            onClick={handleExportTemplate}
            title="Share / Export Bot as JSON Template"
            className="flex h-9 items-center gap-1 rounded-xl border px-3 hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </button>

          {!bot.isPrimary && (
            <button
              type="button"
              onClick={handleDelete}
              title="Delete Bot"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </form>
    </aside>
  );
};
