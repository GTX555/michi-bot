import React, { useState } from "react";
import { X, Upload, Sparkles } from "lucide-react";
import type { Bot, BotTemplate, SidebarSection } from "../types";
import { ACCENT_COLORS, AVATAR_SHAPES, BotAvatar } from "../lib/avatars";
import { api } from "../lib/api";

interface NewBotModalProps {
  sections: SidebarSection[];
  onClose: () => void;
  onCreated: (bot: Bot) => void;
}

const TEMPLATES: {
  id: string;
  label: string;
  name: string;
  role: string;
  shape: string;
  color: string;
  prompt: string;
  tools: string[];
}[] = [
  {
    id: "blank",
    label: "Blank Teammate",
    name: "Nova",
    role: "General Assistant",
    shape: "orb",
    color: "#38BDF8",
    prompt:
      "You are Nova, a capable AI teammate inside Michi Bot. Be clear, structured, and verify results before reporting back.",
    tools: [
      "list_files",
      "read_file",
      "write_file",
      "delete_file",
      "run_command",
      "web_fetch",
      "save_memory",
      "delete_memory",
    ],
  },
  {
    id: "coder",
    label: "Code Engineer",
    name: "Koda",
    role: "Full-Stack Developer",
    shape: "cube",
    color: "#A78BFA",
    prompt:
      "You are Koda, an expert software engineer. Write modular, well-tested code inside your workspace and run build/test commands to verify every change.",
    tools: [
      "list_files",
      "read_file",
      "write_file",
      "delete_file",
      "run_command",
      "save_memory",
    ],
  },
  {
    id: "researcher",
    label: "Web Analyst",
    name: "Vega",
    role: "Research & Synthesis",
    shape: "spark",
    color: "#34D399",
    prompt:
      "You are Vega, an analytical researcher. Fetch sources with `web_fetch`, cross-check claims, and save concise Markdown reports in your workspace.",
    tools: ["list_files", "read_file", "write_file", "web_fetch", "save_memory"],
  },
  {
    id: "ops",
    label: "Routine Ops",
    name: "Atlas",
    role: "Automation & Briefings",
    shape: "diamond",
    color: "#FB923C",
    prompt:
      "You are Atlas, an automation operator. Track checklists, summarize logs, and keep persistent memories updated across scheduled runs.",
    tools: [
      "list_files",
      "read_file",
      "write_file",
      "run_command",
      "web_fetch",
      "save_memory",
      "delete_memory",
    ],
  },
];

export const NewBotModal: React.FC<NewBotModalProps> = ({
  sections,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState("Nova");
  const [role, setRole] = useState("General Assistant");
  const [shape, setShape] = useState("orb");
  const [color, setColor] = useState("#38BDF8");
  const [sectionId, setSectionId] = useState(sections[0]?.id || "sec-workspace");
  const [prompt, setPrompt] = useState(TEMPLATES[0].prompt);
  const [tools, setTools] = useState<string[]>(TEMPLATES[0].tools);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const applyTemplate = (tpl: (typeof TEMPLATES)[number]) => {
    setName(tpl.name);
    setRole(tpl.role);
    setShape(tpl.shape);
    setColor(tpl.color);
    setPrompt(tpl.prompt);
    setTools(tpl.tools);
  };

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
        avatarShape: shape,
        accentColor: color,
        sectionId,
        systemPrompt: prompt,
        enabledTools: tools,
      });
      onCreated(bot);
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border"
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
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-400" />
            <span className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              Create New Bot
            </span>
          </div>
          <button
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--text-muted)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="space-y-4 p-5 text-xs">
          {/* Starter Templates */}
          <div className="flex flex-wrap items-center gap-1.5">
            {TEMPLATES.map((tpl) => (
              <button
                type="button"
                key={tpl.id}
                onClick={() => applyTemplate(tpl)}
                className="rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                {tpl.label}
              </button>
            ))}
            <label
              className="ml-auto flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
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
          </div>

          <div className="flex items-center gap-3.5">
            <BotAvatar shape={shape} color={color} size="xl" />
            <div className="flex-1 space-y-2">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Bot Name"
                required
                className="w-full rounded-xl border px-3 py-2 text-sm font-semibold outline-none"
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
                  placeholder="Role"
                  className="rounded-xl border px-3 py-1.5 outline-none"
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

          {/* Shapes & Colors */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {AVATAR_SHAPES.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => setShape(s.id)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: shape === s.id ? color : "var(--border-subtle)",
                  }}
                >
                  <BotAvatar shape={s.id} color={color} size="xs" />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              {ACCENT_COLORS.map((c) => (
                <button
                  type="button"
                  key={c.hex}
                  onClick={() => setColor(c.hex)}
                  className="h-6 w-6 rounded-full border-2 transition-transform hover:scale-110"
                  style={{
                    backgroundColor: c.hex,
                    borderColor:
                      color.toLowerCase() === c.hex.toLowerCase()
                        ? "#FFFFFF"
                        : "transparent",
                  }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium" style={{ color: "var(--text-secondary)" }}>
              System Instructions
            </label>
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full rounded-xl border p-2.5 leading-relaxed outline-none"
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
              className="rounded-xl border px-4 py-2 font-medium hover:bg-[var(--bg-hover)]"
              style={{
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="rounded-xl px-5 py-2 font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
              style={{ backgroundColor: color }}
            >
              {busy ? "Creating..." : "Create Bot"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
