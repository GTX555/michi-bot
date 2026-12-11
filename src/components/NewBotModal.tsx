import React, { useState } from "react";
import { X, Upload } from "lucide-react";
import type { Bot, BotTemplate, SidebarSection } from "../types";
import {
  BotAvatar,
  DEFAULT_ACCENT,
  MICHI_VARIANTS,
} from "../lib/avatars";
import { api } from "../lib/api";

interface NewBotModalProps {
  sections: SidebarSection[];
  onClose: () => void;
  onCreated: (bot: Bot) => void;
}

const DEFAULT_PROMPT =
  "You are a capable AI teammate inside Michi Bot. Be clear, direct, and verify outcomes inside your workspace.";

export const NewBotModal: React.FC<NewBotModalProps> = ({
  sections,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [variant, setVariant] = useState("classic");
  const [sectionId, setSectionId] = useState(sections[0]?.id || "sec-bots");
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const tpl = JSON.parse(text) as BotTemplate;
      setBusy(true);
      const created = await api.importBotTemplate(tpl, sectionId);
      onCreated(created);
    } catch (err) {
      setError(`Invalid template JSON: ${err}`);
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const bot = await api.createBot({
        name: name.trim(),
        role: role.trim() || "AI Teammate",
        avatarShape: variant,
        accentColor: DEFAULT_ACCENT,
        sectionId,
        systemPrompt: prompt.trim() || DEFAULT_PROMPT,
      });
      onCreated(bot);
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-pop-in w-full max-w-lg overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-strong)",
          boxShadow: "var(--shadow-popover)",
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <span className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            Create New Bot
          </span>
          <div className="flex items-center gap-2">
            <label
              className="btn-secondary flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium"
            >
              <Upload className="h-3 w-3" />
              <span>Import JSON</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
            </label>
            <button
              onClick={onClose}
              className="btn-ghost flex h-7 w-7 items-center justify-center rounded-lg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleCreate} className="space-y-4 p-5 text-xs">
          <div className="flex items-center gap-3.5">
            <BotAvatar shape={variant} size="xl" />
            <div className="flex-1 space-y-2">
              <input
                autoFocus
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Bot name (e.g. Michi)"
                required
                className="w-full rounded-xl border px-3 py-2 text-sm font-semibold outline-none transition-colors focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="Role (optional)"
                  className="rounded-xl border px-3 py-1.5 outline-none transition-colors focus:border-[var(--border-strong)]"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
                <select
                  value={sectionId}
                  onChange={(e) => setSectionId(e.target.value)}
                  className="rounded-xl border px-2.5 py-1.5 outline-none"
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
            </div>
          </div>

          {/* 8 Michi Variants Picker */}
          <div className="space-y-1.5">
            <label className="block font-medium" style={{ color: "var(--text-secondary)" }}>
              Choose Michi Look
            </label>
            <div className="grid grid-cols-4 gap-2">
              {MICHI_VARIANTS.map((v) => {
                const selected = variant === v.id;
                return (
                  <button
                    type="button"
                    key={v.id}
                    onClick={() => setVariant(v.id)}
                    className="group flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-all hover:bg-[var(--bg-hover)] active:scale-95"
                    style={{
                      backgroundColor: selected ? "var(--bg-app)" : "transparent",
                      borderColor: selected
                        ? "var(--text-primary)"
                        : "var(--border-subtle)",
                    }}
                  >
                    <img
                      src={v.src}
                      alt={v.label}
                      draggable={false}
                      className="h-10 w-10 rounded-lg object-cover transition-transform duration-150 group-hover:scale-105"
                    />
                    <span
                      className="text-[10.5px] font-medium"
                      style={{
                        color: selected
                          ? "var(--text-primary)"
                          : "var(--text-muted)",
                      }}
                    >
                      {v.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium" style={{ color: "var(--text-secondary)" }}>
              System Instructions
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full rounded-xl border p-2.5 leading-relaxed outline-none transition-colors focus:border-[var(--border-strong)]"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary rounded-xl px-4 py-2 font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="btn-primary rounded-xl px-5 py-2 font-semibold"
            >
              {busy ? "Creating..." : "Create Bot"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
