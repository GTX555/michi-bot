import React, { useEffect, useState } from "react";
import { X, Download, Trash2, Save } from "lucide-react";
import {
  ALL_TOOLS,
  type AgyCliStatus,
  type Bot,
  type ProviderConfig,
  type SidebarSection,
} from "../types";
import { BotAvatar, DEFAULT_ACCENT, MICHI_VARIANTS } from "../lib/avatars";
import { groupAgyModels } from "../lib/modelGroups";
import { api } from "../lib/api";
import { Toggle } from "./Toggle";

interface BotDetailsDrawerProps {
  bot: Bot;
  sections: SidebarSection[];
  providers: ProviderConfig[];
  agyStatus: AgyCliStatus | null;
  onClose: () => void;
  onUpdated: (bot: Bot) => void;
  onDeleted: (botId: string) => void;
}

export const BotDetailsDrawer: React.FC<BotDetailsDrawerProps> = ({
  bot,
  sections,
  providers,
  agyStatus,
  onClose,
  onUpdated,
  onDeleted,
}) => {
  const [name, setName] = useState(bot.name);
  const [role, setRole] = useState(bot.role);
  const [avatarShape, setAvatarShape] = useState(bot.avatarShape);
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
        accentColor: DEFAULT_ACCENT,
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
        reasoningEffort: bot.reasoningEffort ?? null,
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
      className="animate-slide-right flex h-full w-[380px] shrink-0 flex-col border-l"
      style={{
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <div
        className="flex h-[48px] shrink-0 items-center justify-between border-b px-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-secondary)" }}>
          Bot Details
        </span>
        <button
          onClick={onClose}
          className="btn-ghost flex h-7 w-7 items-center justify-center rounded-md"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {/* Identity Preview */}
        <div className="flex items-center gap-3">
          <BotAvatar shape={avatarShape} size="lg" />
          <div className="flex-1 space-y-1.5">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Bot Name"
              required
              className="w-full rounded-lg border px-2.5 py-1.5 text-sm font-semibold outline-none focus:border-[var(--border-strong)]"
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
              className="w-full rounded-lg border px-2.5 py-1 text-xs outline-none focus:border-[var(--border-strong)]"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            />
          </div>
        </div>

        {/* Michi Variant Picker */}
        <div className="space-y-2">
          <label className="block font-medium" style={{ color: "var(--text-secondary)" }}>
            Michi Picture Variant
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            {MICHI_VARIANTS.map((v) => {
              const selected = avatarShape === v.id;
              return (
                <button
                  type="button"
                  key={v.id}
                  onClick={() => setAvatarShape(v.id)}
                  className="group flex flex-col items-center gap-1 rounded-lg border py-1.5 transition-all hover:bg-[var(--bg-hover)] active:scale-95"
                  style={{
                    backgroundColor: selected ? "var(--bg-elevated)" : "var(--bg-app)",
                    borderColor: selected
                      ? "var(--text-primary)"
                      : "var(--border-subtle)",
                  }}
                >
                  <img
                    src={v.src}
                    alt={v.label}
                    draggable={false}
                    className="h-8 w-8 rounded-md object-cover transition-transform duration-150 group-hover:scale-105"
                  />
                  <span className="text-[10px]" style={{ color: "var(--text-secondary)" }}>
                    {v.label}
                  </span>
                </button>
              );
            })}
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
            <div
              className="flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 transition-colors hover:border-[var(--border-strong)]"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <span style={{ color: "var(--text-primary)" }}>Pin to Top</span>
              <Toggle
                checked={isPinned}
                onChange={setIsPinned}
                size="sm"
                ariaLabel="Pin to Top"
              />
            </div>
          </div>
        </div>

        {/* LLM Provider & Model */}
        <div
          className="space-y-2 rounded-xl border p-3"
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="font-semibold" style={{ color: "var(--text-primary)" }}>
            Model Override
          </div>
          <div>
            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
              Engine / Provider
            </label>
            <select
              value={providerId}
              onChange={(e) => {
                const pid = e.target.value;
                setProviderId(pid);
                if (pid === "agy-cli") {
                  setModel(agyStatus?.models[0]?.id || "");
                } else {
                  const p = providers.find((x) => x.id === pid);
                  setModel(p ? p.defaultModel : "");
                }
              }}
              className="w-full rounded-lg border px-2 py-1.5 outline-none"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              <option value="">Inherit Global Default</option>
              <option value="agy-cli">Headless AGY CLI</option>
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
                placeholder={
                  providerId === "agy-cli"
                    ? "Leave blank for AGY default"
                    : selectedProvider?.defaultModel || "e.g. gpt-4.1"
                }
                className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <datalist id="bot-model-suggestions">
                {providerId === "agy-cli"
                  ? groupAgyModels(agyStatus?.models || []).map((g) => (
                      <option key={g.familyId} value={g.defaultModelId}>
                        {g.label}
                      </option>
                    ))
                  : (selectedProvider?.models || []).map((m) => (
                      <option key={m} value={m} />
                    ))}
              </datalist>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="mb-1.5 flex justify-between" style={{ color: "var(--text-secondary)" }}>
                <span>Temp</span>
                <span className="font-mono tabular-nums">{temperature.toFixed(1)}</span>
              </label>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(parseFloat(e.target.value))}
                className="michi-slider w-full"
              />
            </div>
            <div>
              <label className="mb-1.5 flex justify-between" style={{ color: "var(--text-secondary)" }}>
                <span>Max Steps</span>
                <span className="font-mono tabular-nums">{maxSteps}</span>
              </label>
              <input
                type="range"
                min={1}
                max={25}
                step={1}
                value={maxSteps}
                onChange={(e) => setMaxSteps(parseInt(e.target.value, 10))}
                className="michi-slider w-full"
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
            className="w-full rounded-xl border p-2.5 text-xs leading-relaxed outline-none focus:border-[var(--border-strong)]"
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
                className="rounded-lg border py-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor:
                    approvalMode === pol.id ? "var(--bg-elevated)" : "var(--bg-app)",
                  borderColor:
                    approvalMode === pol.id
                      ? "var(--text-primary)"
                      : "var(--border-subtle)",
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
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: checked
                      ? "var(--border-strong)"
                      : "var(--border-subtle)",
                  }}
                >
                  <span style={{ color: "var(--text-primary)" }}>{t.label}</span>
                  <Toggle
                    checked={checked}
                    onChange={() => toggleTool(t.id)}
                    size="sm"
                    ariaLabel={t.label}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {notice && (
          <div
            className="animate-fade-in rounded-lg border px-3 py-2"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          >
            {notice}
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="btn-primary flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 font-semibold"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? "Saving..." : "Save Changes"}</span>
          </button>

          <button
            type="button"
            onClick={handleExportTemplate}
            title="Export Bot as JSON Template"
            className="btn-secondary flex h-9 items-center gap-1 rounded-xl px-3"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </button>

          <button
            type="button"
            onClick={handleDelete}
            title="Delete Bot"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 active:scale-95"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </aside>
  );
};
