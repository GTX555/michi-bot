import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Send,
  Square,
  Plus,
  Terminal,
  SlidersHorizontal,
  Trash2,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  Check,
  X,
  Sparkles,
  Brain,
  Wrench,
  Clock,
  Cpu,
  Paperclip,
} from "lucide-react";
import type {
  Bot,
  ChatMessage,
  InlineToolTrace,
  PendingApproval,
  ProviderConfig,
  RightPanelMode,
  WorkspaceFileEntry,
} from "../types";
import { BotAvatar } from "../lib/avatars";
import { MarkdownMessage } from "./MarkdownMessage";
import { api } from "../lib/api";

export interface LiveStreamState {
  botId: string;
  content: string;
  reasoning: string;
  traces: InlineToolTrace[];
}

interface ChatPaneProps {
  bot: Bot;
  messages: ChatMessage[];
  liveStream: LiveStreamState | null;
  pendingApprovals: PendingApproval[];
  providers: ProviderConfig[];
  defaultProviderId: string | null;
  defaultModel: string | null;
  hasConfiguredProvider: boolean;
  rightPanel: RightPanelMode;
  errorBanner: string | null;
  onDismissError: () => void;
  onSendMessage: (text: string) => void;
  onStopRun: () => void;
  onClearChat: () => void;
  onResolveApproval: (id: string, decision: "approve" | "approve_session" | "reject") => void;
  onToggleRightPanel: (mode: RightPanelMode) => void;
  onQuickSwitchModel: (providerId: string | null, model: string | null) => void;
  onOpenProviders: () => void;
}

const STARTER_PROMPTS: Record<string, string[]> = {
  "bot-michi": [
    "Summarize what tools you have and inspect your workspace.",
    "Create a daily task checklist in workspace/todo.md.",
    "Remember that I prefer concise bullet-point answers.",
  ],
  "bot-forge": [
    "Check my installed Node, Python, and Rust versions via PowerShell.",
    "Scaffold a clean Python utility script in workspace/hello.py and run it.",
    "List files in your workspace and summarize the setup.",
  ],
  "bot-scout": [
    "Fetch https://news.ycombinator.com and summarize the top stories.",
    "Research best practices for local LLM prompting and save a brief.md.",
  ],
  "bot-pulse": [
    "Create a structured morning briefing template in workspace/briefing.md.",
    "Remember my morning routine check-in is at 09:00.",
  ],
};

function parseTraces(raw?: string | null): InlineToolTrace[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const ToolTracesAccordion: React.FC<{ traces: InlineToolTrace[] }> = ({ traces }) => {
  const [expanded, setExpanded] = useState(false);
  if (traces.length === 0) return null;

  const summary = traces.map((t) => t.toolName).join(" → ");
  const hasErr = traces.some((t) => t.status === "error" || t.status === "rejected");

  return (
    <div
      className="mb-2.5 overflow-hidden rounded-xl border"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <button
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
      >
        <span className="flex items-center gap-2 min-w-0">
          <Wrench
            className={`h-3.5 w-3.5 shrink-0 ${
              hasErr ? "text-amber-400" : "text-emerald-400"
            }`}
          />
          <span className="font-medium" style={{ color: "var(--text-primary)" }}>
            Ran {traces.length} {traces.length === 1 ? "action" : "actions"}:
          </span>
          <span className="truncate font-mono text-[11px]" style={{ color: "var(--text-secondary)" }}>
            {summary}
          </span>
        </span>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
        )}
      </button>

      {expanded && (
        <div
          className="space-y-2 border-t p-2.5"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {traces.map((t) => (
            <div
              key={t.id}
              className="rounded-lg border p-2.5 text-xs"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono font-semibold" style={{ color: "var(--text-primary)" }}>
                  {t.toolName}
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  <span style={{ color: "var(--text-muted)" }}>{t.durationMs}ms</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-medium ${
                      t.status === "completed"
                        ? "bg-emerald-500/15 text-emerald-400"
                        : t.status === "rejected"
                        ? "bg-amber-500/15 text-amber-400"
                        : t.status === "error"
                        ? "bg-rose-500/15 text-rose-400"
                        : "bg-cyan-500/15 text-cyan-400"
                    }`}
                  >
                    {t.status}
                  </span>
                </div>
              </div>
              <pre
                className="mb-1.5 max-h-28 overflow-auto rounded p-2 font-mono text-[11px]"
                style={{
                  backgroundColor: "var(--code-bg)",
                  color: "var(--text-secondary)",
                }}
              >
                {t.argumentsJson}
              </pre>
              {t.output && (
                <pre
                  className="max-h-40 overflow-auto rounded p-2 font-mono text-[11px] whitespace-pre-wrap"
                  style={{
                    backgroundColor: "var(--code-bg)",
                    color: "var(--text-primary)",
                  }}
                >
                  {t.output}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const ReasoningAccordion: React.FC<{ reasoning: string }> = ({ reasoning }) => {
  const [open, setOpen] = useState(false);
  if (!reasoning.trim()) return null;
  return (
    <div
      className="mb-2.5 overflow-hidden rounded-xl border"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
        style={{ color: "var(--text-secondary)" }}
      >
        <span className="flex items-center gap-1.5">
          <Brain className="h-3.5 w-3.5 text-violet-400" />
          <span>Reasoning</span>
        </span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>
      {open && (
        <div
          className="max-h-48 overflow-auto border-t px-3 py-2 text-xs whitespace-pre-wrap"
          style={{
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          {reasoning}
        </div>
      )}
    </div>
  );
};

export const ChatPane: React.FC<ChatPaneProps> = ({
  bot,
  messages,
  liveStream,
  pendingApprovals,
  providers,
  defaultProviderId,
  defaultModel,
  hasConfiguredProvider,
  rightPanel,
  errorBanner,
  onDismissError,
  onSendMessage,
  onStopRun,
  onClearChat,
  onResolveApproval,
  onToggleRightPanel,
  onQuickSwitchModel,
  onOpenProviders,
}) => {
  const [draft, setDraft] = useState("");
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileEntry[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isStreaming = bot.status !== "idle" || (liveStream && liveStream.botId === bot.id);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, liveStream?.content, liveStream?.traces.length, pendingApprovals.length]);

  const resolvedModelLabel = useMemo(() => {
    const prov =
      providers.find((p) => p.id === bot.providerId) ||
      providers.find((p) => p.id === defaultProviderId) ||
      providers.find((p) => p.enabled && p.apiKey.trim()) ||
      providers.find((p) => p.enabled && (p.kind === "ollama" || p.kind === "lmstudio"));

    if (!prov) return "No provider";
    const mdl =
      bot.model ||
      (!bot.providerId ? defaultModel : null) ||
      prov.defaultModel ||
      prov.models[0] ||
      "model";
    return `${prov.name} · ${mdl}`;
  }, [bot, providers, defaultProviderId, defaultModel]);

  const botApprovals = useMemo(
    () => pendingApprovals.filter((a) => a.botId === bot.id),
    [pendingApprovals, bot.id]
  );

  const handleSubmit = () => {
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) return;
    setDraft("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    onSendMessage(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const openAttachMenu = async () => {
    if (showAttachMenu) {
      setShowAttachMenu(false);
      return;
    }
    try {
      const files = await api.listWorkspaceFiles(bot.id, ".");
      setWorkspaceFiles(files.filter((f) => !f.isDir));
    } catch {
      setWorkspaceFiles([]);
    }
    setShowAttachMenu(true);
  };

  const attachFileReference = (file: WorkspaceFileEntry) => {
    setDraft((prev) =>
      prev.trim()
        ? `${prev}\nPlease inspect workspace file \`${file.relativePath}\`.`
        : `Please inspect workspace file \`${file.relativePath}\`.`
    );
    setShowAttachMenu(false);
    textareaRef.current?.focus();
  };

  const starters = STARTER_PROMPTS[bot.id] || [
    `What can you help me with as ${bot.role}?`,
    "Inspect your workspace and list any existing files.",
    "Save a note in memory about my current priorities.",
  ];

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col" style={{ backgroundColor: "var(--bg-app)" }}>
      {/* Top Bot Header */}
      <div
        className="flex h-[54px] shrink-0 items-center justify-between border-b px-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() =>
              onToggleRightPanel(rightPanel === "details" ? "none" : "details")
            }
            className="flex items-center gap-2.5 rounded-xl px-2 py-1 text-left transition-colors hover:bg-[var(--bg-hover)] min-w-0"
          >
            <BotAvatar
              shape={bot.avatarShape}
              color={bot.accentColor}
              size="sm"
              status={bot.status}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                  {bot.name}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
              </div>
              <div className="truncate text-[11px]" style={{ color: "var(--text-muted)" }}>
                {bot.role}
              </div>
            </div>
          </button>

          {/* Quick Model Switcher */}
          <div className="relative">
            <button
              onClick={() => setShowModelMenu((v) => !v)}
              className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors hover:border-[var(--border-strong)]"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <Cpu className="h-3 w-3" style={{ color: bot.accentColor }} />
              <span className="max-w-[200px] truncate">{resolvedModelLabel}</span>
              <ChevronDown className="h-3 w-3 opacity-60" />
            </button>

            {showModelMenu && (
              <div
                className="absolute left-0 top-9 z-40 w-72 overflow-hidden rounded-xl border p-1.5"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-strong)",
                  boxShadow: "var(--shadow-popover)",
                }}
              >
                <button
                  onClick={() => {
                    onQuickSwitchModel(null, null);
                    setShowModelMenu(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[var(--bg-hover)]"
                  style={{ color: "var(--text-primary)" }}
                >
                  <span>Inherit Global Default</span>
                  {!bot.providerId && <Check className="h-3.5 w-3.5 text-cyan-400" />}
                </button>
                <div className="my-1 h-[1px]" style={{ backgroundColor: "var(--border-subtle)" }} />
                <div className="max-h-64 overflow-y-auto space-y-1">
                  {providers
                    .filter((p) => p.enabled)
                    .map((p) => (
                      <div key={p.id} className="px-1">
                        <div
                          className="px-1.5 py-1 text-[10px] font-semibold uppercase tracking-wider"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {p.name}
                        </div>
                        {(p.models.length > 0 ? p.models.slice(0, 6) : [p.defaultModel])
                          .filter(Boolean)
                          .map((m) => {
                            const active = bot.providerId === p.id && bot.model === m;
                            return (
                              <button
                                key={`${p.id}-${m}`}
                                onClick={() => {
                                  onQuickSwitchModel(p.id, m);
                                  setShowModelMenu(false);
                                }}
                                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
                                style={{ color: "var(--text-primary)" }}
                              >
                                <span className="truncate font-mono text-[11px]">{m}</span>
                                {active && <Check className="h-3.5 w-3.5 text-cyan-400" />}
                              </button>
                            );
                          })}
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Controls: Clear, Computer Panel, Bot Details */}
        <div className="flex items-center gap-1.5">
          {messages.length > 0 && (
            <button
              onClick={onClearChat}
              title="Clear conversation"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-muted)" }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            onClick={() =>
              onToggleRightPanel(rightPanel === "computer" ? "none" : "computer")
            }
            className="flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors"
            style={{
              backgroundColor:
                rightPanel === "computer" ? "var(--bg-elevated)" : "transparent",
              borderColor:
                rightPanel === "computer" ? "var(--border-strong)" : "var(--border-subtle)",
              color:
                rightPanel === "computer"
                  ? "var(--text-primary)"
                  : "var(--text-secondary)",
            }}
          >
            <Terminal className="h-3.5 w-3.5" style={{ color: bot.accentColor }} />
            <span>Computer</span>
          </button>

          <button
            onClick={() =>
              onToggleRightPanel(rightPanel === "details" ? "none" : "details")
            }
            className="flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors"
            style={{
              backgroundColor:
                rightPanel === "details" ? "var(--bg-elevated)" : "transparent",
              borderColor:
                rightPanel === "details" ? "var(--border-strong)" : "var(--border-subtle)",
              color:
                rightPanel === "details"
                  ? "var(--text-primary)"
                  : "var(--text-secondary)",
            }}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Details</span>
          </button>
        </div>
      </div>

      {/* Setup Banner when no provider has a key / local endpoint */}
      {!hasConfiguredProvider && (
        <div
          className="flex items-center justify-between border-b px-4 py-2 text-xs"
          style={{
            backgroundColor: "rgba(245, 158, 11, 0.08)",
            borderColor: "rgba(245, 158, 11, 0.25)",
          }}
        >
          <span className="text-amber-300">
            Add an LLM API key (OpenAI, Anthropic, Gemini, xAI, OpenRouter) or ensure Ollama is running to chat.
          </span>
          <button
            onClick={onOpenProviders}
            className="rounded-lg bg-amber-500/20 px-2.5 py-1 font-medium text-amber-300 hover:bg-amber-500/30"
          >
            Configure Providers
          </button>
        </div>
      )}

      {/* Error Banner */}
      {errorBanner && (
        <div className="flex items-center justify-between border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
          <span className="truncate pr-4">{errorBanner}</span>
          <button onClick={onDismissError} className="shrink-0 hover:text-white">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {messages.length === 0 && !liveStream && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <BotAvatar
                shape={bot.avatarShape}
                color={bot.accentColor}
                size="xl"
                status={bot.status}
              />
              <h2
                className="mt-4 text-lg font-semibold tracking-tight"
                style={{ color: "var(--text-primary)" }}
              >
                {bot.name}
              </h2>
              <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                {bot.role}
              </p>

              <div className="mt-6 flex flex-wrap justify-center gap-2 max-w-xl">
                {starters.map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => onSendMessage(prompt)}
                    className="flex items-center gap-1.5 rounded-xl border px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Sparkles className="h-3 w-3 shrink-0" style={{ color: bot.accentColor }} />
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            if (msg.role === "user") {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[82%]">
                    {msg.routineId && (
                      <div className="mb-1 flex items-center justify-end gap-1 text-[10.5px] text-amber-400">
                        <Clock className="h-3 w-3" />
                        <span>Scheduled Routine</span>
                      </div>
                    )}
                    <div
                      className="rounded-2xl rounded-br-sm border px-4 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap"
                      style={{
                        backgroundColor: "var(--bg-elevated)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                    >
                      {msg.content}
                    </div>
                  </div>
                </div>
              );
            }

            const traces = parseTraces(msg.toolCallsJson);
            return (
              <div key={msg.id} className="flex items-start gap-3">
                <BotAvatar shape={bot.avatarShape} color={bot.accentColor} size="xs" />
                <div className="min-w-0 flex-1 pt-0.5">
                  {msg.reasoning && <ReasoningAccordion reasoning={msg.reasoning} />}
                  <ToolTracesAccordion traces={traces} />
                  <MarkdownMessage content={msg.content} />
                </div>
              </div>
            );
          })}

          {/* Active Live Streaming Bubble */}
          {liveStream && liveStream.botId === bot.id && (
            <div className="flex items-start gap-3">
              <BotAvatar
                shape={bot.avatarShape}
                color={bot.accentColor}
                size="xs"
                status={bot.status}
              />
              <div className="min-w-0 flex-1 pt-0.5">
                {liveStream.reasoning && (
                  <ReasoningAccordion reasoning={liveStream.reasoning} />
                )}
                <ToolTracesAccordion traces={liveStream.traces} />
                {liveStream.content ? (
                  <MarkdownMessage content={liveStream.content} />
                ) : (
                  <div className="flex items-center gap-2 text-xs" style={{ color: "var(--text-muted)" }}>
                    <span
                      className="inline-block h-2 w-2 animate-pulse rounded-full"
                      style={{ backgroundColor: bot.accentColor }}
                    />
                    <span>
                      {bot.status === "awaiting_approval"
                        ? "Waiting for your approval..."
                        : bot.status === "running"
                        ? "Executing tool..."
                        : "Thinking..."}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Inline Human-in-the-Loop Approval Cards */}
          {botApprovals.map((app) => (
            <div
              key={app.id}
              className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
                  <ShieldAlert className="h-4 w-4" />
                  <span>Approval Required · {app.toolName}</span>
                </div>
                <span className="font-mono text-[11px] text-amber-300/70">
                  {bot.approvalMode} policy
                </span>
              </div>
              <p className="mt-1.5 text-xs text-amber-100/90">{app.summary}</p>
              <pre
                className="mt-2.5 max-h-40 overflow-auto rounded-xl border border-amber-500/20 p-2.5 font-mono text-[11.5px]"
                style={{
                  backgroundColor: "var(--bg-app)",
                  color: "var(--text-primary)",
                }}
              >
                {app.argumentsJson}
              </pre>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  onClick={() => onResolveApproval(app.id, "approve")}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-black transition-opacity hover:opacity-90"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Approve Once</span>
                </button>
                <button
                  onClick={() => onResolveApproval(app.id, "approve_session")}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
                >
                  Approve `{app.toolName}` for Session
                </button>
                <button
                  onClick={() => onResolveApproval(app.id, "reject")}
                  className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Reject</span>
                </button>
              </div>
            </div>
          ))}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Grok-Style Floating Composer */}
      <div className="shrink-0 px-4 pb-4 pt-1">
        <div
          className="relative mx-auto max-w-3xl rounded-2xl border p-2 transition-colors focus-within:border-[var(--border-strong)]"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          {showAttachMenu && (
            <div
              className="absolute bottom-full left-0 mb-2 w-72 overflow-hidden rounded-xl border p-1.5"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-strong)",
                boxShadow: "var(--shadow-popover)",
              }}
            >
              <div
                className="flex items-center justify-between px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                <span>Reference Workspace File</span>
                <button onClick={() => setShowAttachMenu(false)}>
                  <X className="h-3 w-3" />
                </button>
              </div>
              {workspaceFiles.length === 0 ? (
                <div className="px-2 py-2 text-xs" style={{ color: "var(--text-muted)" }}>
                  No files in workspace yet.
                </div>
              ) : (
                <div className="max-h-48 overflow-y-auto">
                  {workspaceFiles.map((f) => (
                    <button
                      key={f.relativePath}
                      onClick={() => attachFileReference(f)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
                      style={{ color: "var(--text-primary)" }}
                    >
                      <Paperclip className="h-3 w-3 shrink-0" style={{ color: bot.accentColor }} />
                      <span className="truncate font-mono text-[11px]">{f.relativePath}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
            }}
            onKeyDown={handleKeyDown}
            placeholder={`Message ${bot.name}...`}
            className="w-full resize-none bg-transparent px-2.5 py-1.5 text-[13.5px] outline-none placeholder:text-[var(--text-muted)]"
            style={{ color: "var(--text-primary)", maxHeight: 160 }}
          />

          <div className="mt-1 flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5">
              <button
                onClick={openAttachMenu}
                title="Reference workspace file"
                className="flex h-7 w-7 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <span
                className="rounded-md px-2 py-0.5 text-[11px]"
                style={{ color: "var(--text-muted)" }}
              >
                {bot.enabledTools.length} tools · {bot.approvalMode}
              </span>
            </div>

            {isStreaming ? (
              <button
                onClick={onStopRun}
                className="flex h-8 items-center gap-1.5 rounded-xl bg-rose-500/20 px-3 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/30"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                onClick={handleSubmit}
                disabled={!draft.trim()}
                className="flex h-8 w-8 items-center justify-center rounded-xl text-black transition-opacity disabled:opacity-30"
                style={{ backgroundColor: bot.accentColor }}
                title="Send (Enter)"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
