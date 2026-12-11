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
} from "lucide-react";
import type {
  Bot,
  BotMemory,
  ToolExecutionRecord,
  WorkspaceFileEntry,
} from "../types";
import { api } from "../lib/api";

interface InspectorPaneProps {
  bot: Bot;
  onClose: () => void;
}

type InspectorTab = "files" | "activity" | "memory";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const InspectorPane: React.FC<InspectorPaneProps> = ({ bot, onClose }) => {
  const [tab, setTab] = useState<InspectorTab>("files");
  const [relDir, setRelDir] = useState(".");
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([]);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string>("");
  const [executions, setExecutions] = useState<ToolExecutionRecord[]>([]);
  const [memories, setMemories] = useState<BotMemory[]>([]);
  const [memKey, setMemKey] = useState("");
  const [memVal, setMemVal] = useState("");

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

  return (
    <aside
      className="flex h-full w-[340px] shrink-0 flex-col border-l"
      style={{
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Header */}
      <div
        className="flex h-[54px] shrink-0 items-center justify-between border-b px-3.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4" style={{ color: bot.accentColor }} />
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-primary)" }}>
            {bot.name}&apos;s Computer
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

      {/* Tabs */}
      <div
        className="grid grid-cols-3 gap-1 border-b p-1.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        {(
          [
            { id: "files", label: "Files", icon: Folder },
            { id: "activity", label: "Activity", icon: Terminal },
            { id: "memory", label: "Memory", icon: Brain },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors"
            style={{
              backgroundColor: tab === id ? "var(--bg-elevated)" : "transparent",
              color: tab === id ? "var(--text-primary)" : "var(--text-muted)",
            }}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3">
        {tab === "files" && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 min-w-0">
                {relDir !== "." && (
                  <button
                    onClick={() => {
                      const parts = relDir.split("/");
                      parts.pop();
                      setRelDir(parts.length > 0 ? parts.join("/") : ".");
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--bg-hover)]"
                    style={{ color: "var(--text-secondary)" }}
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
                  className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => api.openWorkspaceInExplorer(bot.id)}
                  title="Open workspace in Windows Explorer"
                  className="flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] hover:bg-[var(--bg-hover)]"
                  style={{
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <FolderOpen className="h-3 w-3" />
                  <span>Explorer</span>
                </button>
              </div>
            </div>

            {previewPath ? (
              <div
                className="overflow-hidden rounded-xl border"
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
                  <button
                    onClick={() => setPreviewPath(null)}
                    className="text-[11px] hover:underline"
                    style={{ color: bot.accentColor }}
                  >
                    Back
                  </button>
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
                Workspace is empty. Ask {bot.name} to create or inspect files here.
              </div>
            ) : (
              <div className="space-y-1">
                {files.map((entry) => (
                  <button
                    key={entry.relativePath}
                    onClick={() => openEntry(entry)}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {entry.isDir ? (
                        <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: bot.accentColor }} />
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
                ))}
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
                          : "bg-cyan-500/15 text-cyan-400"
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
                className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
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
                className="w-full resize-none rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <button
                type="submit"
                disabled={!memKey.trim() || !memVal.trim()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold text-black disabled:opacity-35"
                style={{ backgroundColor: bot.accentColor }}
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
                      <span className="font-mono font-semibold" style={{ color: bot.accentColor }}>
                        {m.key}
                      </span>
                      <button
                        onClick={() => handleDeleteMemory(m.id)}
                        className="opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-rose-400"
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
