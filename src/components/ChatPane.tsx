import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Send,
  Square,
  Plus,
  Terminal,
  SlidersHorizontal,
  Trash2,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ShieldAlert,
  Check,
  X,
  Brain,
  Wrench,
  Clock,
  Cpu,
  Paperclip,
  Search,
  RefreshCw,
} from "lucide-react";
import type {
  AgyCliStatus,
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
  bots: Bot[];
  messages: ChatMessage[];
  liveStream: LiveStreamState | null;
  pendingApprovals: PendingApproval[];
  providers: ProviderConfig[];
  defaultProviderId: string | null;
  defaultModel: string | null;
  engineMode: "api" | "agy" | string;
  agyStatus: AgyCliStatus | null;
  agyDefaultModel: string | null;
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
  onSelectBot: (botId: string) => void;
  onRefreshAgy: () => void;
  onOpenProviders: () => void;
  onOpenSettings: () => void;
}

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
        className="btn-ghost flex w-full items-center justify-between px-3 py-2 text-left text-xs"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Wrench
            className={`h-3.5 w-3.5 shrink-0 ${
              hasErr ? "text-amber-400" : "text-[var(--text-secondary)]"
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
          className="animate-fade-in space-y-2 border-t p-2.5"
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
                        : "bg-white/10 text-[var(--text-secondary)]"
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
        className="btn-ghost flex w-full items-center justify-between px-3 py-1.5 text-xs"
      >
        <span className="flex items-center gap-1.5">
          <Brain className="h-3.5 w-3.5" />
          <span>Reasoning</span>
        </span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>
      {open && (
        <div
          className="animate-fade-in max-h-48 overflow-auto border-t px-3 py-2 text-xs whitespace-pre-wrap"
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
  bots,
  messages,
  liveStream,
  pendingApprovals,
  providers,
  defaultProviderId,
  defaultModel,
  engineMode,
  agyStatus,
  agyDefaultModel,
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
  onSelectBot,
  onRefreshAgy,
  onOpenProviders,
  onOpenSettings,
}) => {
  const [draft, setDraft] = useState("");
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [modelTab, setModelTab] = useState<"api" | "agy">("api");
  const [modelSearch, setModelSearch] = useState("");
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileEntry[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);

  const isStreaming = bot.status !== "idle" || (liveStream && liveStream.botId === bot.id);
  const usingAgy = bot.providerId === "agy-cli" || (!bot.providerId && engineMode === "agy");

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, liveStream?.content, liveStream?.traces.length, pendingApprovals.length]);

  useEffect(() => {
    if (!showModelMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setShowModelMenu(false);
      }
    };
    window.addEventListener("mousedown", handleClickOutside);
    return () => window.removeEventListener("mousedown", handleClickOutside);
  }, [showModelMenu]);

  const resolvedModelInfo = useMemo(() => {
    if (usingAgy) {
      const mdlId = bot.model || (!bot.providerId ? agyDefaultModel : null);
      const found = agyStatus?.models.find((m) => m.id === mdlId);
      return {
        providerName: "AGY CLI",
        modelName: found?.label || mdlId || "AGY Default",
      };
    }

    const prov =
      providers.find((p) => p.id === bot.providerId) ||
      providers.find((p) => p.id === defaultProviderId) ||
      providers.find((p) => p.enabled && p.apiKey.trim()) ||
      providers.find((p) => p.enabled && (p.kind === "ollama" || p.kind === "lmstudio"));

    if (!prov) return { providerName: "No Provider", modelName: "Configure API" };
    const mdl =
      bot.model ||
      (!bot.providerId ? defaultModel : null) ||
      prov.defaultModel ||
      prov.models[0] ||
      "model";
    return { providerName: prov.name, modelName: mdl };
  }, [usingAgy, bot, agyDefaultModel, agyStatus, providers, defaultProviderId, defaultModel]);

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
    setShowModelMenu(false);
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

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col" style={{ backgroundColor: "var(--bg-app)" }}>
      {/* Clean Top Bot Header */}
      <div
        className="flex h-[54px] shrink-0 items-center justify-between border-b px-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <button
          onClick={() =>
            onToggleRightPanel(rightPanel === "details" ? "none" : "details")
          }
          className="btn-ghost flex min-w-0 items-center gap-2.5 rounded-xl px-2 py-1 text-left"
        >
          <BotAvatar
            shape={bot.avatarShape}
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

        {/* Right Controls: Clear, Computer Panel, Bot Details */}
        <div className="flex items-center gap-1.5">
          {messages.length > 0 && (
            <button
              onClick={onClearChat}
              title="Clear conversation"
              className="btn-ghost flex h-8 w-8 items-center justify-center rounded-lg"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            onClick={() =>
              onToggleRightPanel(rightPanel === "computer" ? "none" : "computer")
            }
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${
              rightPanel === "computer" ? "btn-secondary" : "btn-ghost"
            }`}
            style={{
              borderColor:
                rightPanel === "computer" ? "var(--border-strong)" : "var(--border-subtle)",
            }}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>Computer</span>
          </button>

          <button
            onClick={() =>
              onToggleRightPanel(rightPanel === "details" ? "none" : "details")
            }
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${
              rightPanel === "details" ? "btn-secondary" : "btn-ghost"
            }`}
            style={{
              borderColor:
                rightPanel === "details" ? "var(--border-strong)" : "var(--border-subtle)",
            }}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Details</span>
          </button>
        </div>
      </div>

      {/* Subtle Setup Banner when no provider has a key / local endpoint */}
      {!hasConfiguredProvider && (
        <div
          className="flex items-center justify-between border-b px-4 py-2 text-xs"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <span style={{ color: "var(--text-secondary)" }}>
            Add an LLM API key or connect local Ollama / LM Studio to start chatting.
          </span>
          <button
            onClick={onOpenProviders}
            className="btn-secondary rounded-lg px-2.5 py-1 text-xs font-medium"
          >
            Configure Providers
          </button>
        </div>
      )}

      {/* Error Banner */}
      {errorBanner && (
        <div className="animate-fade-in flex items-center justify-between border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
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
            <div className="animate-pop-in flex flex-col items-center justify-center py-16 text-center">
              <BotAvatar
                shape={bot.avatarShape}
                size="xl"
                status={bot.status}
              />
              <h2
                className="mt-4 text-lg font-semibold tracking-tight"
                style={{ color: "var(--text-primary)" }}
              >
                {bot.name}
              </h2>
              <p className="mt-1 max-w-sm text-xs" style={{ color: "var(--text-secondary)" }}>
                {bot.role}
              </p>
              <p className="mt-4 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                Pick a model in the chatbar below and send a message to begin.
              </p>
            </div>
          )}

          {messages.map((msg) => {
            if (msg.role === "user") {
              const senderBot = msg.senderBotId
                ? bots.find((b) => b.id === msg.senderBotId)
                : null;
              return (
                <div key={msg.id} className="animate-message flex justify-end">
                  <div className="max-w-[82%]">
                    {msg.routineId && (
                      <div className="mb-1 flex items-center justify-end gap-1 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                        <Clock className="h-3 w-3" />
                        <span>Scheduled Routine</span>
                      </div>
                    )}
                    {msg.senderBotName && (
                      <div className="mb-1 flex justify-end">
                        <button
                          onClick={() => msg.senderBotId && onSelectBot(msg.senderBotId)}
                          className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px]"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {senderBot && (
                            <BotAvatar shape={senderBot.avatarShape} size="xs" />
                          )}
                          <span>From {msg.senderBotName}</span>
                        </button>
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
              <div key={msg.id} className="animate-message flex items-start gap-3">
                <BotAvatar shape={bot.avatarShape} size="xs" />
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
            <div className="animate-message flex items-start gap-3">
              <BotAvatar
                shape={bot.avatarShape}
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
                  <div className="flex items-center gap-2.5 py-1 text-xs" style={{ color: "var(--text-muted)" }}>
                    <span className="inline-flex items-center gap-1">
                      <span className="typing-dot h-1.5 w-1.5 rounded-full bg-current" style={{ animationDelay: "0ms" }} />
                      <span className="typing-dot h-1.5 w-1.5 rounded-full bg-current" style={{ animationDelay: "160ms" }} />
                      <span className="typing-dot h-1.5 w-1.5 rounded-full bg-current" style={{ animationDelay: "320ms" }} />
                    </span>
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
              className="animate-pop-in rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4"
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
                  className="btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Approve Once</span>
                </button>
                <button
                  onClick={() => onResolveApproval(app.id, "approve_session")}
                  className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium"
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

      {/* Chatbar Composer with Integrated Model Selector */}
      <div className="shrink-0 px-4 pb-4 pt-1">
        <div
          className="relative mx-auto max-w-3xl rounded-2xl border p-2 transition-colors focus-within:border-[var(--border-strong)]"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          {/* Workspace File Attach Popover */}
          {showAttachMenu && (
            <div
              className="animate-slide-up absolute bottom-full left-0 mb-2 w-72 overflow-hidden rounded-xl border p-1.5"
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
                <button onClick={() => setShowAttachMenu(false)} className="btn-ghost rounded p-0.5">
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
                      className="btn-ghost flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs"
                    >
                      <Paperclip className="h-3 w-3 shrink-0" />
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

          <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                onClick={openAttachMenu}
                title="Reference workspace file"
                className="btn-secondary flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>

              {/* Model Selector inside Chatbar */}
              <div ref={modelMenuRef} className="relative min-w-0">
                <button
                  onClick={() => {
                    setShowAttachMenu(false);
                    setModelSearch("");
                    setModelTab(usingAgy ? "agy" : "api");
                    setShowModelMenu((v) => !v);
                  }}
                  className="btn-secondary flex h-7 max-w-[270px] items-center gap-1.5 rounded-lg px-2.5 text-[11.5px]"
                  title="Select LLM model or Headless AGY CLI for this bot"
                >
                  <Cpu className="h-3 w-3 shrink-0" style={{ color: "var(--text-secondary)" }} />
                  <span className="truncate font-medium" style={{ color: "var(--text-primary)" }}>
                    {resolvedModelInfo.modelName}
                  </span>
                  <span className="hidden truncate text-[10.5px] sm:inline" style={{ color: "var(--text-muted)" }}>
                    · {resolvedModelInfo.providerName}
                  </span>
                  <ChevronUp
                    className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
                      showModelMenu ? "rotate-180" : ""
                    }`}
                    style={{ color: "var(--text-muted)" }}
                  />
                </button>

                {showModelMenu && (
                  <div
                    className="animate-slide-up absolute bottom-full left-0 z-40 mb-2 w-80 overflow-hidden rounded-xl border p-1.5"
                    style={{
                      backgroundColor: "var(--bg-elevated)",
                      borderColor: "var(--border-strong)",
                      boxShadow: "var(--shadow-popover)",
                    }}
                  >
                    {/* API vs AGY CLI mode tabs */}
                    <div
                      className="mb-1.5 grid grid-cols-2 gap-1 rounded-lg border p-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--bg-app)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <button
                        onClick={() => setModelTab("api")}
                        className="rounded-md py-1 transition-colors"
                        style={{
                          backgroundColor: modelTab === "api" ? "var(--bg-elevated)" : "transparent",
                          color: modelTab === "api" ? "var(--text-primary)" : "var(--text-muted)",
                        }}
                      >
                        API Models
                      </button>
                      <button
                        onClick={() => setModelTab("agy")}
                        className="rounded-md py-1 transition-colors"
                        style={{
                          backgroundColor: modelTab === "agy" ? "var(--bg-elevated)" : "transparent",
                          color: modelTab === "agy" ? "var(--text-primary)" : "var(--text-muted)",
                        }}
                      >
                        AGY CLI (Headless)
                      </button>
                    </div>

                    <div
                      className="mb-1 flex items-center gap-2 rounded-lg border px-2 py-1"
                      style={{
                        backgroundColor: "var(--bg-app)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <Search className="h-3 w-3 shrink-0" style={{ color: "var(--text-muted)" }} />
                      <input
                        autoFocus
                        type="text"
                        value={modelSearch}
                        onChange={(e) => setModelSearch(e.target.value)}
                        placeholder="Filter models..."
                        className="w-full bg-transparent text-xs outline-none placeholder:text-[var(--text-muted)]"
                        style={{ color: "var(--text-primary)" }}
                      />
                      {modelTab === "agy" && (
                        <button
                          onClick={onRefreshAgy}
                          title="Refresh agy models"
                          className="btn-ghost rounded p-0.5"
                        >
                          <RefreshCw className="h-3 w-3" />
                        </button>
                      )}
                    </div>

                    <button
                      onClick={() => {
                        if (modelTab === "agy") {
                          onQuickSwitchModel("agy-cli", null);
                        } else {
                          onQuickSwitchModel(null, null);
                        }
                        setShowModelMenu(false);
                      }}
                      className="btn-ghost flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs"
                      style={{ color: "var(--text-primary)" }}
                    >
                      <span>
                        {modelTab === "agy" ? "AGY Default Model" : "Inherit Global Default"}
                      </span>
                      {((modelTab === "agy" && bot.providerId === "agy-cli" && !bot.model) ||
                        (modelTab === "api" && !bot.providerId)) && (
                        <Check className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <div className="my-1 h-[1px]" style={{ backgroundColor: "var(--border-subtle)" }} />

                    {modelTab === "agy" ? (
                      <div className="max-h-60 overflow-y-auto space-y-0.5">
                        {!agyStatus?.installed ? (
                          <div className="px-2.5 py-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
                            {agyStatus?.error || "agy CLI not detected. Configure path in Settings."}
                          </div>
                        ) : (
                          agyStatus.models
                            .filter((m) => {
                              const q = modelSearch.trim().toLowerCase();
                              return (
                                !q ||
                                m.id.toLowerCase().includes(q) ||
                                m.label.toLowerCase().includes(q)
                              );
                            })
                            .map((m) => {
                              const active = bot.providerId === "agy-cli" && bot.model === m.id;
                              return (
                                <button
                                  key={m.id}
                                  onClick={() => {
                                    onQuickSwitchModel("agy-cli", m.id);
                                    setShowModelMenu(false);
                                  }}
                                  className="btn-ghost flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs"
                                  style={{ color: "var(--text-primary)" }}
                                >
                                  <div className="min-w-0 pr-2">
                                    <div className="truncate font-medium text-[11.5px]">
                                      {m.label}
                                    </div>
                                    <div className="truncate font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>
                                      {m.id}
                                    </div>
                                  </div>
                                  {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                                </button>
                              );
                            })
                        )}
                      </div>
                    ) : (
                      <div className="max-h-60 overflow-y-auto space-y-1">
                        {providers
                          .filter((p) => p.enabled)
                          .map((p) => {
                            const q = modelSearch.trim().toLowerCase();
                            const candidates = (
                              p.models.length > 0 ? p.models : [p.defaultModel]
                            )
                              .filter(Boolean)
                              .filter(
                                (m) =>
                                  !q ||
                                  m.toLowerCase().includes(q) ||
                                  p.name.toLowerCase().includes(q)
                              );
                            if (candidates.length === 0) return null;
                            return (
                              <div key={p.id} className="px-1">
                                <div
                                  className="px-1.5 py-1 text-[10px] font-semibold uppercase tracking-wider"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {p.name}
                                </div>
                                {candidates.map((m) => {
                                  const active =
                                    bot.providerId === p.id && bot.model === m;
                                  return (
                                    <button
                                      key={`${p.id}-${m}`}
                                      onClick={() => {
                                        onQuickSwitchModel(p.id, m);
                                        setShowModelMenu(false);
                                      }}
                                      className="btn-ghost flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs"
                                      style={{ color: "var(--text-primary)" }}
                                    >
                                      <span className="truncate font-mono text-[11px]">
                                        {m}
                                      </span>
                                      {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                                    </button>
                                  );
                                })}
                              </div>
                            );
                          })}
                      </div>
                    )}

                    <div className="my-1 h-[1px]" style={{ backgroundColor: "var(--border-subtle)" }} />
                    <button
                      onClick={() => {
                        setShowModelMenu(false);
                        if (modelTab === "agy") onOpenSettings();
                        else onOpenProviders();
                      }}
                      className="btn-ghost w-full rounded-lg px-2.5 py-1.5 text-left text-[11.5px]"
                    >
                      {modelTab === "agy" ? "AGY CLI Settings..." : "Manage API Providers..."}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {isStreaming ? (
              <button
                onClick={onStopRun}
                className="flex h-8 items-center gap-1.5 rounded-xl bg-rose-500/20 px-3 text-xs font-medium text-rose-300 hover:bg-rose-500/30 active:scale-95"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                onClick={handleSubmit}
                disabled={!draft.trim()}
                className="btn-primary flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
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
