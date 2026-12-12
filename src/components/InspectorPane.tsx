import React, { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  FolderOpen,
  RefreshCw,
  FileText,
  Folder,
  ArrowLeft,
  Terminal,
  Brain,
  Plus,
  Trash2,
  X,
  ListChecks,
  CheckCircle2,
  Circle,
  Loader2,
  AlertCircle,
  Eye,
} from "lucide-react";
import type {
  Bot,
  BotMemory,
  BotTodo,
  ToolExecutionRecord,
  WorkspaceFileEntry,
} from "../types";
import { api } from "../lib/api";

interface InspectorPaneProps {
  bot: Bot;
  todos: BotTodo[];
  initialTab?: InspectorTab;
  onPreviewFile?: (relativePath: string) => void;
  onClose: () => void;
}

type InspectorTab = "files" | "goals" | "activity" | "memory";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const InspectorPane: React.FC<InspectorPaneProps> = ({
  bot,
  todos,
  initialTab,
  onPreviewFile,
  onClose,
}) => {
  const [tab, setTab] = useState<InspectorTab>(initialTab || "files");

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);
  const [relDir, setRelDir] = useState(".");
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([]);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string>("");
  const [executions, setExecutions] = useState<ToolExecutionRecord[]>([]);
  const [memories, setMemories] = useState<BotMemory[]>([]);
  const [memKey, setMemKey] = useState("");
  const [memVal, setMemVal] = useState("");
  const [newGoal, setNewGoal] = useState("");

  const loadFiles = useCallback(async () => {
    try {
      const list = await api.listWorkspaceFiles(bot.id, relDir);
      setFiles(list);
    } catch {
      setFiles([]);
    }
  }, [bot.id, relDir]);

  const loadActivity = useCallback(async () => {
    try {
      const list = await api.getToolExecutions(bot.id);
      setExecutions(list);
    } catch {
      setExecutions([]);
    }
  }, [bot.id]);

  const loadMemories = useCallback(async () => {
    try {
      const list = await api.getMemories(bot.id);
      setMemories(list);
    } catch {
      setMemories([]);
    }
  }, [bot.id]);

  useEffect(() => {
    setRelDir(".");
    setPreviewPath(null);
  }, [bot.id]);

  useEffect(() => {
    loadFiles();
    loadActivity();
    loadMemories();
  }, [loadFiles, loadActivity, loadMemories]);

  useEffect(() => {
    const unsubs: (() => void)[] = [];
    listen<{ botId: string }>("bot:files_updated", (e) => {
      if (e.payload.botId === bot.id) loadFiles();
    }).then((u) => unsubs.push(u));
    listen<{ botId: string }>("bot:memories_updated", (e) => {
      if (e.payload.botId === bot.id) loadMemories();
    }).then((u) => unsubs.push(u));
    listen<{ botId: string }>("chat:tool_result", (e) => {
      if (e.payload.botId === bot.id) loadActivity();
    }).then((u) => unsubs.push(u));

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [bot.id, loadFiles, loadMemories, loadActivity]);

  const openEntry = async (entry: WorkspaceFileEntry) => {
    if (entry.isDir) {
      setPreviewPath(null);
      setRelDir(entry.relativePath);
    } else {
      try {
        const text = await api.readWorkspaceFile(bot.id, entry.relativePath);
        setPreviewPath(entry.relativePath);
        setPreviewContent(text);
      } catch (err) {
        setPreviewPath(entry.relativePath);
        setPreviewContent(String(err));
      }
    }
  };

  const handleSaveMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memKey.trim() || !memVal.trim()) return;
    await api.upsertMemory(bot.id, memKey.trim(), memVal.trim());
    setMemKey("");
    setMemVal("");
    loadMemories();
  };

  const handleDeleteMemory = async (id: string) => {
    await api.deleteMemory(id);
    loadMemories();
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGoal.trim()) return;
    await api.saveTodos(bot.id, [
      ...todos.map((t) => ({ title: t.title, status: t.status })),
      { title: newGoal.trim(), status: "pending" },
    ]);
    setNewGoal("");
  };

  const handleToggleGoal = async (id: string) => {
    const next = todos.map((t) =>
      t.id === id
        ? { title: t.title, status: t.status === "done" ? "pending" : "done" }
        : { title: t.title, status: t.status }
    );
    await api.saveTodos(bot.id, next);
  };

  const handleRemoveGoal = async (id: string) => {
    const next = todos
      .filter((t) => t.id !== id)
      .map((t) => ({ title: t.title, status: t.status }));
    await api.saveTodos(bot.id, next);
  };

  return (
    <aside
      className="animate-slide-right flex h-full w-[348px] shrink-0 flex-col border-l"
      style={{
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Header */}
      <div
        className="flex h-[48px] shrink-0 items-center justify-between border-b px-3.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2">
          <Terminal className="h-3.5 w-3.5" style={{ color: "var(--text-secondary)" }} />
          <span className="text-[11.5px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-primary)" }}>
            {bot.name}&apos;s Computer
          </span>
        </div>
        <button
          onClick={onClose}
          className="btn-ghost flex h-7 w-7 items-center justify-center rounded-md"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 4 Tabs */}
      <div
        className="grid grid-cols-4 gap-1 border-b p-1.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        {(
          [
            { id: "files", label: "Files", icon: Folder },
            { id: "goals", label: "Goals", icon: ListChecks },
            { id: "activity", label: "Activity", icon: Terminal },
            { id: "memory", label: "Memory", icon: Brain },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className="btn-ghost flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium"
            style={{
              backgroundColor: tab === id ? "var(--bg-elevated)" : undefined,
              color: tab === id ? "var(--text-primary)" : "var(--text-muted)",
            }}
          >
            <Icon className="h-3 w-3" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3">
        {tab === "files" && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1">
                {relDir !== "." && (
                  <button
                    onClick={() => {
                      const parts = relDir.split("/");
                      parts.pop();
                      setRelDir(parts.length > 0 ? parts.join("/") : ".");
                    }}
                    className="btn-ghost flex h-6 w-6 items-center justify-center rounded"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                )}
                <span className="truncate font-mono text-[11px]" style={{ color: "var(--text-muted)" }}>
                  /{relDir === "." ? "" : relDir}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={loadFiles}
                  title="Refresh files"
                  className="btn-ghost flex h-7 w-7 items-center justify-center rounded-lg"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => api.openWorkspaceInExplorer(bot.id)}
                  title="Open workspace in Windows Explorer"
                  className="btn-secondary flex h-7 items-center gap-1 rounded-lg px-2 text-[11px]"
                >
                  <FolderOpen className="h-3 w-3" />
                  <span>Explorer</span>
                </button>
              </div>
            </div>

            {previewPath ? (
              <div
                className="animate-fade-in overflow-hidden rounded-xl border"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div
                  className="flex items-center justify-between border-b px-2.5 py-1.5"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <span className="truncate font-mono text-[11px]" style={{ color: "var(--text-primary)" }}>
                    {previewPath}
                  </span>
                  <div className="flex items-center gap-1">
                    {onPreviewFile && (
                      <button
                        onClick={() => onPreviewFile(previewPath)}
                        title="Open in Right-Sidebar Preview"
                        className="btn-secondary flex items-center gap-1 rounded px-2 py-0.5 text-[11px]"
                      >
                        <Eye className="h-3 w-3" />
                        <span>Preview</span>
                      </button>
                    )}
                    <button
                      onClick={() => setPreviewPath(null)}
                      className="btn-ghost rounded px-1.5 py-0.5 text-[11px]"
                      style={{ color: "var(--text-primary)" }}
                    >
                      Back
                    </button>
                  </div>
                </div>
                <pre
                  className="max-h-[420px] overflow-auto p-2.5 font-mono text-[11px] whitespace-pre-wrap"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {previewContent}
                </pre>
              </div>
            ) : files.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-5 text-center text-xs"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                Workspace is empty. Files and pasted screenshots appear here.
              </div>
            ) : (
              <div className="space-y-1">
                {files.map((entry) => (
                  <div
                    key={entry.relativePath}
                    className="group flex w-full items-center justify-between rounded-lg pr-1 hover:bg-[var(--bg-hover)]"
                  >
                    <button
                      onClick={() => openEntry(entry)}
                      className="flex min-w-0 flex-1 items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {entry.isDir ? (
                          <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-secondary)" }} />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-secondary)" }} />
                        )}
                        <span className="truncate" style={{ color: "var(--text-primary)" }}>
                          {entry.name}
                        </span>
                      </span>
                      {!entry.isDir && (
                        <span className="shrink-0 font-mono text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                          {formatBytes(entry.size)}
                        </span>
                      )}
                    </button>
                    {!entry.isDir && onPreviewFile && (
                      <button
                        onClick={() => onPreviewFile(entry.relativePath)}
                        title="Preview in right sidebar"
                        className="btn-ghost flex h-6 w-6 shrink-0 items-center justify-center rounded opacity-0 group-hover:opacity-100"
                      >
                        <Eye className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "goals" && (
          <div className="space-y-3">
            <form onSubmit={handleAddGoal} className="flex gap-1.5">
              <input
                type="text"
                value={newGoal}
                onChange={(e) => setNewGoal(e.target.value)}
                placeholder="Add goal..."
                className="flex-1 rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <button type="submit" className="btn-primary rounded-lg px-2.5 py-1.5 text-xs font-semibold">
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>

            {todos.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-5 text-center text-xs"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                No active To-Do goals. When {bot.name} plans a task, goals appear here automatically.
              </div>
            ) : (
              <div className="space-y-1.5">
                {todos.map((t) => (
                  <div
                    key={t.id}
                    className="group flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-xs"
                    style={{
                      backgroundColor: "var(--bg-app)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <button
                      onClick={() => handleToggleGoal(t.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      {t.status === "done" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : t.status === "in_progress" ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: "var(--text-primary)" }} />
                      ) : t.status === "failed" ? (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                      ) : (
                        <Circle className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
                      )}
                      <span
                        className={`truncate ${t.status === "done" ? "line-through opacity-60" : ""}`}
                        style={{ color: "var(--text-primary)" }}
                      >
                        {t.title}
                      </span>
                    </button>
                    <button
                      onClick={() => handleRemoveGoal(t.id)}
                      className="opacity-0 transition-opacity group-hover:opacity-100 text-[var(--text-muted)] hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                <button
                  onClick={() => api.clearTodos(bot.id)}
                  className="btn-secondary w-full rounded-lg py-1.5 text-[11px]"
                >
                  Clear All Goals
                </button>
              </div>
            )}
          </div>
        )}

        {tab === "activity" && (
          <div className="space-y-2">
            {executions.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-5 text-center text-xs"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                No tool executions recorded yet.
              </div>
            ) : (
              executions.map((ex) => (
                <div
                  key={ex.id}
                  className="rounded-xl border p-2.5 text-xs"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold" style={{ color: "var(--text-primary)" }}>
                      {ex.toolName}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        ex.status === "completed"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : ex.status === "rejected"
                          ? "bg-amber-500/15 text-amber-400"
                          : ex.status === "error"
                          ? "bg-rose-500/15 text-rose-400"
                          : "bg-white/10 text-[var(--text-secondary)]"
                      }`}
                    >
                      {ex.status}
                    </span>
                  </div>
                  <pre
                    className="mt-1.5 max-h-24 overflow-auto rounded p-1.5 font-mono text-[10.5px]"
                    style={{
                      backgroundColor: "var(--code-bg)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {ex.argumentsJson}
                  </pre>
                  {ex.output && (
                    <pre
                      className="mt-1.5 max-h-28 overflow-auto rounded p-1.5 font-mono text-[10.5px] whitespace-pre-wrap"
                      style={{
                        backgroundColor: "var(--code-bg)",
                        color: "var(--text-primary)",
                      }}
                    >
                      {ex.output}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === "memory" && (
          <div className="space-y-3">
            <form onSubmit={handleSaveMemory} className="space-y-2">
              <input
                type="text"
                value={memKey}
                onChange={(e) => setMemKey(e.target.value)}
                placeholder="Memory key (e.g. coding_style)"
                className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <textarea
                rows={2}
                value={memVal}
                onChange={(e) => setMemVal(e.target.value)}
                placeholder="Fact or preference to always remember..."
                className="w-full resize-none rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <button
                type="submit"
                disabled={!memKey.trim() || !memVal.trim()}
                className="btn-primary flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Memory</span>
              </button>
            </form>

            {memories.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-4 text-center text-xs"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                No persistent memories stored for {bot.name} yet.
              </div>
            ) : (
              <div className="space-y-2">
                {memories.map((m) => (
                  <div
                    key={m.id}
                    className="group rounded-xl border p-2.5 text-xs"
                    style={{
                      backgroundColor: "var(--bg-app)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold" style={{ color: "var(--text-primary)" }}>
                        {m.key}
                      </span>
                      <button
                        onClick={() => handleDeleteMemory(m.id)}
                        className="opacity-0 transition-opacity group-hover:opacity-100 text-[var(--text-muted)] hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap" style={{ color: "var(--text-secondary)" }}>
                      {m.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
