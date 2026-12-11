import React, { useState } from "react";
import { X, Plus, Trash2, Slash, Check, Edit3 } from "lucide-react";
import type { CustomCommand } from "../types";
import { api } from "../lib/api";

export const BUILTIN_SLASH_COMMANDS: {
  name: string;
  description: string;
  usage: string;
}[] = [
  { name: "preview", description: "Open URL or workspace file in the right Preview sidebar", usage: "/preview [url or file]" },
  { name: "files", description: "Toggle the Bot Computer Files panel", usage: "/files" },
  { name: "goals", description: "Open the To-Do Goals panel", usage: "/goals" },
  { name: "effort", description: "Set reasoning effort (low | medium | high | xhigh | max | auto)", usage: "/effort high" },
  { name: "clear", description: "Clear the current conversation", usage: "/clear" },
  { name: "overview", description: "Jump to Swarm Agent Overview", usage: "/overview" },
  { name: "plugins", description: "Open Plugins & Integrations", usage: "/plugins" },
  { name: "commands", description: "Manage custom / slash commands", usage: "/commands" },
  { name: "new", description: "Create a new Michi Bot", usage: "/new" },
];

interface SlashCommandsModalProps {
  commands: CustomCommand[];
  onClose: () => void;
  onChanged: (next: CustomCommand[]) => void;
}

export const SlashCommandsModal: React.FC<SlashCommandsModalProps> = ({
  commands,
  onClose,
  onChanged,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [promptTemplate, setPromptTemplate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setDescription("");
    setPromptTemplate("");
    setError(null);
  };

  const handleEdit = (cmd: CustomCommand) => {
    setEditingId(cmd.id);
    setName(cmd.name);
    setDescription(cmd.description);
    setPromptTemplate(cmd.promptTemplate);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.saveCustomCommand({
        id: editingId,
        name,
        description,
        promptTemplate,
      });
      const updated = await api.getCustomCommands();
      onChanged(updated);
      resetForm();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteCustomCommand(id);
    onChanged(commands.filter((c) => c.id !== id));
    if (editingId === id) resetForm();
  };

  return (
    <div
      onClick={onClose}
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-pop-in flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border"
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
            <Slash className="h-4 w-4" style={{ color: "var(--text-primary)" }} />
            <span className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              Custom &quot;/&quot; Slash Commands
            </span>
          </div>
          <button
            onClick={onClose}
            className="btn-ghost flex h-7 w-7 items-center justify-center rounded-lg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
          {/* Add / Edit Custom Command */}
          <form
            onSubmit={handleSave}
            className="space-y-3 rounded-xl border p-4"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                {editingId ? "Edit Custom Command" : "Create Custom Command"}
              </span>
              {editingId && (
                <button type="button" onClick={resetForm} className="btn-ghost rounded px-2 py-0.5 text-[11px]">
                  Cancel Edit
                </button>
              )}
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-300">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                  Command Name
                </label>
                <div className="flex items-center rounded-xl border px-2.5" style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-subtle)" }}>
                  <span className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>/</span>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="bug-hunt"
                    className="w-full bg-transparent px-1.5 py-2 font-mono text-xs outline-none"
                    style={{ color: "var(--text-primary)" }}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                  Short Description
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Inspect workspace files for bugs"
                  className="w-full rounded-xl border px-3 py-2 outline-none"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                Prompt Template <span style={{ color: "var(--text-muted)" }}>(use <code>{"{{args}}"}</code> where your command arguments go)</span>
              </label>
              <textarea
                rows={3}
                required
                value={promptTemplate}
                onChange={(e) => setPromptTemplate(e.target.value)}
                placeholder="Analyze the following target carefully and report concise findings:\n\n{{args}}"
                className="w-full rounded-xl border px-3 py-2 font-mono text-[11.5px] outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="btn-primary flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-semibold"
              >
                {editingId ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                <span>{saving ? "Saving..." : editingId ? "Save Changes" : "Add Command"}</span>
              </button>
            </div>
          </form>

          {/* User Custom Commands */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Your Custom Commands ({commands.length})
            </div>
            {commands.length === 0 ? (
              <div className="rounded-xl border border-dashed p-4 text-center" style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}>
                No custom commands yet. Create one above to trigger reusable prompts with /.
              </div>
            ) : (
              commands.map((cmd) => (
                <div
                  key={cmd.id}
                  className="flex items-start justify-between gap-3 rounded-xl border p-3"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold" style={{ color: "var(--text-primary)" }}>
                        /{cmd.name}
                      </span>
                      {cmd.description && (
                        <span className="truncate" style={{ color: "var(--text-secondary)" }}>
                          — {cmd.description}
                        </span>
                      )}
                    </div>
                    <pre
                      className="mt-1.5 line-clamp-2 whitespace-pre-wrap font-mono text-[11px]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {cmd.promptTemplate}
                    </pre>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      onClick={() => handleEdit(cmd)}
                      title="Edit command"
                      className="btn-ghost flex h-7 w-7 items-center justify-center rounded-lg"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(cmd.id)}
                      title="Delete command"
                      className="btn-ghost flex h-7 w-7 items-center justify-center rounded-lg hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Built-in Reference */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Built-in Commands
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {BUILTIN_SLASH_COMMANDS.map((b) => (
                <div
                  key={b.name}
                  className="rounded-xl border px-3 py-2"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="font-mono font-medium" style={{ color: "var(--text-primary)" }}>
                    {b.usage}
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {b.description}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
