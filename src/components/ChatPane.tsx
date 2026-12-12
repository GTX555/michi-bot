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
  Clock,
  Paperclip,
  Search,
  RefreshCw,
  Copy,
  Image as ImageIcon,
  FileText,
  ListChecks,
  Loader2,
  Circle,
  CheckCircle2,
  AlertCircle,
  Upload,
  Globe,
  ArrowUpRight,
  Slash,
  Code2,
  FileCode2,
  Sparkles,
  Minimize2,
  Maximize2,
} from "lucide-react";
import type {
  AgyCliStatus,
  AttachmentUpload,
  Bot,
  BotTodo,
  ChatMessage,
  CustomCommand,
  InlineToolTrace,
  PendingApproval,
  ProducedFile,
  ProviderConfig,
  RightPanelMode,
  StoredAttachment,
  WorkspaceFileEntry,
} from "../types";
import { BotAvatar } from "../lib/avatars";
import { ModelLogo } from "../lib/modelLogos";
import {
  EFFORT_LEVELS,
  formatEffortLabel,
  groupAgyModels,
  parseModelEffort,
  resolveVariantForEffort,
  type EffortLevel,
} from "../lib/modelGroups";
import { MarkdownMessage } from "./MarkdownMessage";
import { BUILTIN_SLASH_COMMANDS } from "./SlashCommandsModal";
import { api } from "../lib/api";

export interface LiveStreamState {
  botId: string;
  content: string;
  reasoning: string;
  progressNotes: string[];
  traces: InlineToolTrace[];
  startedAt: number;
}

interface ChatPaneProps {
  bot: Bot;
  bots: Bot[];
  messages: ChatMessage[];
  todos: BotTodo[];
  liveStream: LiveStreamState | null;
  pendingApprovals: PendingApproval[];
  providers: ProviderConfig[];
  customCommands: CustomCommand[];
  defaultProviderId: string | null;
  defaultModel: string | null;
  engineMode: "api" | "agy" | string;
  agyStatus: AgyCliStatus | null;
  agyDefaultModel: string | null;
  agyEffort: string | null;
  hasConfiguredProvider: boolean;
  rightPanel: RightPanelMode;
  errorBanner: string | null;
  onDismissError: () => void;
  onSendMessage: (text: string, attachments?: AttachmentUpload[]) => void;
  onStopRun: () => void;
  onClearChat: () => void;
  onResolveApproval: (id: string, decision: "approve" | "approve_session" | "reject") => void;
  onToggleRightPanel: (mode: RightPanelMode) => void;
  onQuickSwitchModel: (
    providerId: string | null,
    model: string | null,
    reasoningEffort?: string | null
  ) => void;
  onSelectBot: (botId: string) => void;
  onRefreshAgy: () => void;
  onOpenProviders: () => void;
  onOpenSettings: () => void;
  onOpenSlashCommands: () => void;
  onRunBuiltinSlashCommand: (name: string, args: string) => void;
  onOpenPreviewUrl: (url: string) => void;
  onOpenPreviewFile: (relativePath: string) => void;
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

function parseAttachments(raw?: string | null): StoredAttachment[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function createImageThumbnail(dataUrl: string, maxDim = 280): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", 0.78));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function fileToAttachmentUpload(file: File): Promise<AttachmentUpload> {
  const isImage = file.type.startsWith("image/");
  const dataUrl: string = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  const base64Part = dataUrl.includes("base64,")
    ? dataUrl.split("base64,")[1]
    : dataUrl;

  if (isImage) {
    const thumb = await createImageThumbnail(dataUrl);
    return {
      name: file.name || `screenshot-${Date.now()}.png`,
      mimeType: file.type || "image/png",
      isImage: true,
      dataBase64: base64Part,
      thumbnailDataUrl: thumb,
    };
  }

  let textContent: string | null = null;
  if (
    file.size <= 256 * 1024 &&
    (file.type.startsWith("text/") ||
      /\.(txt|md|json|ts|tsx|js|jsx|py|rs|toml|yaml|yml|css|html|csv|log|xml|sql|sh|ps1)$/i.test(
        file.name
      ))
  ) {
    try {
      textContent = await file.text();
    } catch {
      textContent = null;
    }
  }

  return {
    name: file.name || "file.bin",
    mimeType: file.type || "application/octet-stream",
    isImage: false,
    dataBase64: base64Part,
    textContent,
  };
}

function parseProducedFiles(msg: ChatMessage, traces: InlineToolTrace[]): ProducedFile[] {
  const byPath = new Map<string, ProducedFile>();
  if (msg.producedFilesJson) {
    try {
      const arr = JSON.parse(msg.producedFilesJson);
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (item && typeof item.relativePath === "string") {
            byPath.set(item.relativePath, item as ProducedFile);
          }
        }
      }
    } catch {
      // ignore
    }
  }
  for (const t of traces) {
    if (t.toolName === "write_file" && t.status === "completed") {
      try {
        const parsed = JSON.parse(t.argumentsJson);
        if (typeof parsed?.path === "string" && parsed.path.trim()) {
          const clean = parsed.path.trim().replace(/\\/g, "/");
          if (!byPath.has(clean)) {
            const name = clean.split("/").pop() || clean;
            const ext = (name.split(".").pop() || "").toLowerCase();
            const kind =
              ext === "html" || ext === "htm"
                ? "html"
                : ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)
                ? "image"
                : ext === "md" || ext === "mdx"
                ? "markdown"
                : ext === "pdf"
                ? "pdf"
                : "file";
            byPath.set(clean, { relativePath: clean, name, sizeBytes: 0, kind });
          }
        }
      } catch {
        // ignore
      }
    }
  }
  return Array.from(byPath.values());
}

function friendlyToolLabel(t: InlineToolTrace): string {
  try {
    const a = JSON.parse(t.argumentsJson || "{}");
    switch (t.toolName) {
      case "list_files":
        return `Listing files in ${a.path || "."}`;
      case "read_file":
        return `Reading ${a.path || "file"}`;
      case "write_file":
        return `Writing ${a.path || "file"}`;
      case "delete_file":
        return `Deleting ${a.path || "file"}`;
      case "run_command":
        return `Running PowerShell command`;
      case "web_fetch":
        return `Fetching ${String(a.url || "page").slice(0, 48)}`;
      case "web_search":
        return `Searching web for "${a.query || ""}"`;
      case "update_todos":
        return "Updating To-Do goals";
      case "list_bots":
        return "Inspecting bot team roster";
      case "create_bot":
        return `Spawning teammate ${a.name || ""}`;
      case "message_bot":
        return `Collaborating with ${a.bot || "teammate"}`;
      case "read_bot_chat":
        return `Reading ${a.bot || "teammate"} chat`;
      case "save_memory":
        return `Saving memory "${a.key || ""}"`;
      case "gmail_search":
        return `Searching Gmail (${a.query || ""})`;
      case "gmail_read":
        return "Reading Gmail email";
      case "gmail_send":
        return `Sending email to ${a.to || ""}`;
      case "gcal_list_events":
        return "Checking Google Calendar";
      case "gcal_create_event":
        return `Scheduling "${a.summary || "event"}"`;
      case "github_list_repos":
        return "Listing GitHub repositories";
      case "github_list_issues":
        return `Checking GitHub issues (${a.repo || ""})`;
      case "github_create_issue":
        return `Opening GitHub issue (${a.repo || ""})`;
      case "notion_search":
        return `Searching Notion (${a.query || ""})`;
      case "notion_read_page":
        return "Reading Notion page";
      case "slack_post_message":
        return `Posting to Slack ${a.channel || ""}`;
      case "discord_send_message":
        return "Posting to Discord";
      case "linear_list_issues":
        return "Checking Linear issues";
      case "custom_http_call":
        return `Calling ${a.method || "HTTP"} ${a.path || ""}`;
      default:
        return t.toolName;
    }
  } catch {
    return t.toolName;
  }
}

const FileKindIcon: React.FC<{ kind: string }> = ({ kind }) => {
  switch (kind) {
    case "html":
      return <Globe className="h-3.5 w-3.5" />;
    case "image":
      return <ImageIcon className="h-3.5 w-3.5" />;
    case "code":
      return <Code2 className="h-3.5 w-3.5" />;
    case "markdown":
      return <FileCode2 className="h-3.5 w-3.5" />;
    default:
      return <FileText className="h-3.5 w-3.5" />;
  }
};

const HarnessProgressDrawer: React.FC<{
  reasoning?: string | null;
  progressNotes?: string[];
  traces: InlineToolTrace[];
  isLive?: boolean;
  startedAt?: number;
  status?: string;
}> = ({ reasoning, progressNotes = [], traces, isLive = false, startedAt, status }) => {
  const [expanded, setExpanded] = useState(isLive);
  const [showRawTraceId, setShowRawTraceId] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setExpanded(isLive);
  }, [isLive]);

  useEffect(() => {
    if (!isLive || !startedAt) return;
    const update = () => setElapsedSec(Math.max(1, Math.floor((Date.now() - startedAt) / 1000)));
    update();
    const t = setInterval(update, 500);
    return () => clearInterval(t);
  }, [isLive, startedAt]);

  const hasReasoning = Boolean(reasoning && reasoning.trim());
  const hasNotes = progressNotes.length > 0;
  if (!isLive && !hasReasoning && !hasNotes && traces.length === 0) return null;

  const runningTrace = [...traces].reverse().find((t) => t.status === "running");
  const totalDurMs = traces.reduce((acc, t) => acc + (t.durationMs || 0), 0);

  const summaryText = isLive
    ? runningTrace
      ? friendlyToolLabel(runningTrace)
      : status === "awaiting_approval"
      ? "Waiting for approval..."
      : traces.length > 0
      ? `Worked through ${traces.length} step${traces.length === 1 ? "" : "s"} · Thinking...`
      : "Thinking..."
    : traces.length > 0
    ? `Completed in ${traces.length} action${traces.length === 1 ? "" : "s"}${
        totalDurMs > 0 ? ` · ${(totalDurMs / 1000).toFixed(1)}s` : ""
      }${hasReasoning ? " · Thought" : ""}`
    : "Thought process";

  return (
    <div
      className={isLive ? "rounded-xl border" : "py-0.5"}
      style={
        isLive
          ? {
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }
          : undefined
      }
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className={`flex w-full items-center justify-between text-left transition-colors ${
          isLive
            ? "px-3.5 py-2 text-[11.5px] hover:bg-[var(--bg-hover)]"
            : "inline-flex w-auto gap-1.5 rounded-md px-1.5 py-1 text-[11.5px] hover:bg-[var(--bg-hover)]"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {isLive ? (
            <span
              className="h-2 w-2 shrink-0 animate-pulse rounded-full"
              style={{ backgroundColor: "var(--signal)" }}
            />
          ) : (
            <Sparkles className="h-3 w-3 shrink-0" style={{ color: "var(--text-muted)" }} />
          )}
          <span
            className="truncate font-medium"
            style={{ color: isLive ? "var(--text-primary)" : "var(--text-muted)" }}
          >
            {summaryText}
          </span>
        </span>
        <span className="tabular-nums flex shrink-0 items-center gap-1.5 font-mono text-[10.5px]" style={{ color: "var(--text-muted)" }}>
          {isLive && elapsedSec > 0 && <span>{elapsedSec}s</span>}
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </span>
      </button>

      {expanded && (
        <div
          className={`animate-fade-in space-y-2 text-xs ${
            isLive
              ? "border-t px-3.5 py-2.5"
              : "mt-1.5 ml-2 border-l pl-3.5 py-1"
          }`}
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {traces.length > 0 && (
            <div className="space-y-1">
              {traces.map((t) => {
                const showRaw = showRawTraceId === t.id;
                return (
                  <div
                    key={t.id}
                    className="rounded-lg border px-2.5 py-1.5 transition-colors hover:border-[var(--border-strong)]"
                    style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-subtle)" }}
                  >
                    <button
                      type="button"
                      onClick={() => setShowRawTraceId(showRaw ? null : t.id)}
                      className="flex w-full items-center justify-between text-left"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {t.status === "running" ? (
                          <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: "var(--signal)" }} />
                        ) : t.status === "error" || t.status === "rejected" ? (
                          <AlertCircle className="h-3 w-3 shrink-0 text-amber-400" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                        )}
                        <span className="truncate text-[11.5px]" style={{ color: "var(--text-primary)" }}>
                          {friendlyToolLabel(t)}
                        </span>
                      </span>
                      <span className="tabular-nums shrink-0 font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>
                        {t.durationMs > 0 ? `${t.durationMs}ms` : t.status}
                      </span>
                    </button>
                    {showRaw && (
                      <div className="mt-2 space-y-1.5 border-t pt-1.5" style={{ borderColor: "var(--border-subtle)" }}>
                        <div className="font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>
                          {t.toolName}
                        </div>
                        <pre className="max-h-24 overflow-auto rounded p-1.5 font-mono text-[10.5px]" style={{ backgroundColor: "var(--code-bg)", color: "var(--text-secondary)" }}>
                          {t.argumentsJson}
                        </pre>
                        {t.output && (
                          <pre className="max-h-32 overflow-auto rounded p-1.5 font-mono text-[10.5px] whitespace-pre-wrap" style={{ backgroundColor: "var(--code-bg)", color: "var(--text-primary)" }}>
                            {t.output}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {progressNotes.length > 0 && (
            <div className="space-y-1">
              {progressNotes.map((note, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border px-2.5 py-1.5 text-[11px] whitespace-pre-wrap"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {note}
                </div>
              ))}
            </div>
          )}

          {hasReasoning && (
            <div
              className="max-h-48 overflow-auto rounded-lg border p-2.5 text-[11px] whitespace-pre-wrap"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                <Brain className="h-3 w-3" />
                <span>Reasoning</span>
              </div>
              {reasoning}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const AssistantResultCard: React.FC<{
  bot: Bot;
  msg: ChatMessage;
  onOpenUrl: (url: string) => void;
  onOpenFile: (relativePath: string) => void;
}> = ({ bot, msg, onOpenUrl, onOpenFile }) => {
  const [copied, setCopied] = useState(false);
  const traces = useMemo(() => parseTraces(msg.toolCallsJson), [msg.toolCallsJson]);
  const files = useMemo(() => parseProducedFiles(msg, traces), [msg, traces]);
  const knownFiles = useMemo(() => files.map((f) => f.relativePath), [files]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const totalTok = (msg.inputTokens || 0) + (msg.outputTokens || 0);

  return (
    <div className="group animate-message space-y-2">
      {/* Quiet 1-line Identity Strip */}
      <div className="flex items-center justify-between gap-2 px-0.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-2">
          <BotAvatar shape={bot.avatarShape} size="xs" />
          <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
            {bot.name}
          </span>
          {msg.modelUsed && (
            <span
              className="inline-flex items-center gap-1 font-mono text-[10.5px]"
              style={{ color: "var(--text-muted)" }}
            >
              <ModelLogo model={msg.modelUsed} providerKind={msg.providerUsed} size={11} />
              <span className="max-w-[180px] truncate">{msg.modelUsed}</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {totalTok > 0 && (
            <span className="tabular-nums hidden font-mono text-[10.5px] sm:inline" style={{ color: "var(--text-muted)" }}>
              {msg.tokensPerSec && msg.tokensPerSec > 0 ? `${msg.tokensPerSec.toFixed(1)} tok/s · ` : ""}
              {totalTok.toLocaleString()} tok
              {msg.costUsd && msg.costUsd > 0 ? ` · $${msg.costUsd.toFixed(4)}` : ""}
            </span>
          )}
          <button
            onClick={handleCopy}
            title="Copy response"
            className="btn-ghost flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] opacity-60 group-hover:opacity-100"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Auto-collapsed Harness Progress Disclosure */}
      <HarnessProgressDrawer
        reasoning={msg.reasoning}
        traces={traces}
        isLive={false}
      />

      {/* Editorial Final Answer Surface */}
      <div
        className="overflow-hidden rounded-xl border px-5 py-4"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <MarkdownMessage
          content={msg.content}
          knownFiles={knownFiles}
          onOpenUrl={onOpenUrl}
          onOpenFile={onOpenFile}
        />

        {/* Clickable Produced File Artifacts */}
        {files.length > 0 && (
          <div
            className="mt-4 grid grid-cols-1 gap-1.5 border-t pt-3 sm:grid-cols-2"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            {files.map((f) => (
              <button
                key={f.relativePath}
                type="button"
                onClick={() => onOpenFile(f.relativePath)}
                title={`Preview ${f.relativePath} in right sidebar`}
                className="card-interactive group/file flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2 text-left"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <FileKindIcon kind={f.kind} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-[11.5px] font-medium" style={{ color: "var(--text-primary)" }}>
                      {f.name}
                    </span>
                    <span className="block truncate font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>
                      {f.relativePath}
                    </span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-[10.5px] opacity-60 transition-opacity group-hover/file:opacity-100" style={{ color: "var(--text-secondary)" }}>
                  <span>Preview</span>
                  <ArrowUpRight className="h-3 w-3" />
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const ChatPane: React.FC<ChatPaneProps> = ({
  bot,
  bots,
  messages,
  todos,
  liveStream,
  pendingApprovals,
  providers,
  customCommands,
  defaultProviderId,
  defaultModel,
  engineMode,
  agyStatus,
  agyDefaultModel,
  agyEffort,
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
  onOpenSlashCommands,
  onRunBuiltinSlashCommand,
  onOpenPreviewUrl,
  onOpenPreviewFile,
}) => {
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<AttachmentUpload[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [todosExpanded, setTodosExpanded] = useState(true);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [modelTab, setModelTab] = useState<"api" | "agy">("api");
  const [modelSearch, setModelSearch] = useState("");
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileEntry[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const groupedAgyFamilies = useMemo(
    () => groupAgyModels(agyStatus?.models || []),
    [agyStatus?.models]
  );

  const resolvedModelInfo = useMemo(() => {
    const parsedBotModel = parseModelEffort(bot.model);
    const effectiveEff =
      bot.reasoningEffort || parsedBotModel.effort || agyEffort || null;

    if (usingAgy) {
      const mdlId = bot.model || (!bot.providerId ? agyDefaultModel : null);
      const parsed = parseModelEffort(mdlId);
      const grp = groupedAgyFamilies.find((g) => g.familyId === parsed.familyId);
      const cleanLabel =
        grp?.label ||
        (agyStatus?.models.find((m) => m.id === mdlId)?.label || mdlId || "AGY Default").replace(
          /\s*\((low|medium|high|xhigh|max)\)\s*$/i,
          ""
        );
      return {
        providerName: "AGY CLI",
        providerKind: "agy",
        modelId: mdlId || "agy",
        familyId: grp?.familyId || parsed.familyId,
        modelName: cleanLabel,
        effort: parsed.effort || bot.reasoningEffort || agyEffort || null,
        group: grp || null,
      };
    }

    const prov =
      providers.find((p) => p.id === bot.providerId) ||
      providers.find((p) => p.id === defaultProviderId) ||
      providers.find((p) => p.enabled && p.apiKey.trim()) ||
      providers.find((p) => p.enabled && (p.kind === "ollama" || p.kind === "lmstudio"));

    if (!prov) {
      return {
        providerName: "No Provider",
        providerKind: "generic",
        modelId: "",
        familyId: "",
        modelName: "Configure API",
        effort: effectiveEff,
        group: null,
      };
    }
    const mdl =
      bot.model ||
      (!bot.providerId ? defaultModel : null) ||
      prov.defaultModel ||
      prov.models[0] ||
      "model";
    return {
      providerName: prov.name,
      providerKind: prov.kind,
      modelId: mdl,
      familyId: mdl,
      modelName: mdl,
      effort: effectiveEff,
      group: null,
    };
  }, [usingAgy, bot, agyDefaultModel, agyStatus, agyEffort, groupedAgyFamilies, providers, defaultProviderId, defaultModel]);

  const slashMenuOpen = useMemo(() => {
    if (!draft.startsWith("/")) return false;
    const afterSlash = draft.slice(1);
    return !afterSlash.includes(" ") && !afterSlash.includes("\n");
  }, [draft]);

  const slashSuggestions = useMemo(() => {
    if (!slashMenuOpen) return [];
    const q = draft.slice(1).toLowerCase();
    const customItems = customCommands.map((c) => ({
      id: `custom-${c.id}`,
      name: c.name,
      description: c.description || "Custom prompt shortcut",
      usage: `/${c.name}`,
      isCustom: true,
      custom: c,
    }));
    const builtinItems = BUILTIN_SLASH_COMMANDS.map((b) => ({
      id: `builtin-${b.name}`,
      name: b.name,
      description: b.description,
      usage: b.usage,
      isCustom: false,
      custom: null as CustomCommand | null,
    }));
    return [...customItems, ...builtinItems].filter(
      (item) => !q || item.name.toLowerCase().includes(q)
    );
  }, [slashMenuOpen, draft, customCommands]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashSuggestions.length, draft]);

  const botApprovals = useMemo(
    () => pendingApprovals.filter((a) => a.botId === bot.id),
    [pendingApprovals, bot.id]
  );

  const stageFiles = async (files: File[]) => {
    const uploads = await Promise.all(files.map(fileToAttachmentUpload));
    setAttachments((prev) => [...prev, ...uploads]);
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files: File[] = [];
    for (const item of items) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      await stageFiles(files);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) {
      await stageFiles(files);
    }
  };

  const applySlashSelection = (item: (typeof slashSuggestions)[number]) => {
    if (!item.isCustom && !item.usage.includes("[") && !item.usage.includes("high")) {
      setDraft("");
      if (textareaRef.current) textareaRef.current.style.height = "auto";
      onRunBuiltinSlashCommand(item.name, "");
      return;
    }
    setDraft(`/${item.name} `);
    textareaRef.current?.focus();
  };

  const handleSubmit = () => {
    const trimmed = draft.trim();
    if ((!trimmed && attachments.length === 0) || isStreaming) return;
    const toSend = attachments;

    if (trimmed.startsWith("/")) {
      const withoutSlash = trimmed.slice(1);
      const spaceIdx = withoutSlash.search(/\s/);
      const cmdName = (spaceIdx === -1 ? withoutSlash : withoutSlash.slice(0, spaceIdx)).toLowerCase();
      const cmdArgs = spaceIdx === -1 ? "" : withoutSlash.slice(spaceIdx + 1).trim();

      const customMatch = customCommands.find((c) => c.name.toLowerCase() === cmdName);
      if (customMatch) {
        const expanded = customMatch.promptTemplate.includes("{{args}}")
          ? customMatch.promptTemplate.replace(/\{\{args\}\}/g, cmdArgs)
          : cmdArgs
          ? `${customMatch.promptTemplate}\n\n${cmdArgs}`
          : customMatch.promptTemplate;
        setDraft("");
        setAttachments([]);
        if (textareaRef.current) textareaRef.current.style.height = "auto";
        onSendMessage(expanded, toSend);
        return;
      }

      const builtinMatch = BUILTIN_SLASH_COMMANDS.find((b) => b.name === cmdName);
      if (builtinMatch) {
        setDraft("");
        setAttachments([]);
        if (textareaRef.current) textareaRef.current.style.height = "auto";
        onRunBuiltinSlashCommand(cmdName, cmdArgs);
        return;
      }
    }

    setDraft("");
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    onSendMessage(trimmed, toSend);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (slashMenuOpen && slashSuggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % slashSuggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + slashSuggestions.length) % slashSuggestions.length);
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const chosen = slashSuggestions[slashIndex];
        if (chosen) applySlashSelection(chosen);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (slashMenuOpen && slashSuggestions.length > 0) {
        const chosen = slashSuggestions[slashIndex];
        if (chosen) {
          applySlashSelection(chosen);
          return;
        }
      }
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
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className="relative flex h-full min-w-0 flex-1 flex-col"
      style={{ backgroundColor: "var(--bg-app)" }}
    >
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center border-2 border-dashed border-[var(--text-primary)] bg-black/50 backdrop-blur-xs">
          <div className="rounded-2xl border px-6 py-4 text-sm font-medium" style={{ backgroundColor: "var(--bg-elevated)", borderColor: "var(--border-strong)" }}>
            Drop files or screenshots to attach
          </div>
        </div>
      )}

      {/* 48px Header with Cohesive Segmented Control */}
      <div
        className="flex h-[48px] shrink-0 items-center justify-between border-b px-5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <button
          onClick={() =>
            onToggleRightPanel(rightPanel === "details" ? "none" : "details")
          }
          className="btn-ghost flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1 text-left"
        >
          <BotAvatar shape={bot.avatarShape} size="xs" status={bot.status} />
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-[13.5px] font-semibold tracking-tight" style={{ color: "var(--text-primary)" }}>
              {bot.name}
            </span>
            <span className="hidden truncate text-[11.5px] sm:inline" style={{ color: "var(--text-muted)" }}>
              {bot.role}
            </span>
            <ChevronDown className="h-3 w-3 shrink-0 self-center" style={{ color: "var(--text-muted)" }} />
          </div>
        </button>

        {/* Right Segmented Panel Controls */}
        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <button
              onClick={onClearChat}
              title="Clear conversation"
              className="btn-ghost flex h-7 w-7 items-center justify-center rounded-md"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          <div
            className="flex items-center rounded-lg border p-0.5 text-[11.5px] font-medium"
            style={{
              backgroundColor: "var(--bg-sidebar)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <button
              onClick={() =>
                onToggleRightPanel(rightPanel === "preview" ? "none" : "preview")
              }
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors"
              style={{
                backgroundColor: rightPanel === "preview" ? "var(--bg-elevated)" : "transparent",
                color: rightPanel === "preview" ? "var(--text-primary)" : "var(--text-muted)",
              }}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Preview</span>
            </button>
            <button
              onClick={() =>
                onToggleRightPanel(rightPanel === "computer" ? "none" : "computer")
              }
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors"
              style={{
                backgroundColor: rightPanel === "computer" ? "var(--bg-elevated)" : "transparent",
                color: rightPanel === "computer" ? "var(--text-primary)" : "var(--text-muted)",
              }}
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>Computer</span>
            </button>
            <button
              onClick={() =>
                onToggleRightPanel(rightPanel === "details" ? "none" : "details")
              }
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors"
              style={{
                backgroundColor: rightPanel === "details" ? "var(--bg-elevated)" : "transparent",
                color: rightPanel === "details" ? "var(--text-primary)" : "var(--text-muted)",
              }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Details</span>
            </button>
          </div>
        </div>
      </div>

      {!hasConfiguredProvider && (
        <div
          className="flex items-center justify-between border-b px-4 py-2 text-xs"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <span style={{ color: "var(--text-secondary)" }}>
            Add an LLM API key or switch to AGY CLI mode to start chatting.
          </span>
          <button
            onClick={onOpenProviders}
            className="btn-secondary rounded-lg px-2.5 py-1 text-xs font-medium"
          >
            Configure Providers
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="animate-fade-in flex items-center justify-between border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
          <span className="truncate pr-4">{errorBanner}</span>
          <button onClick={onDismissError} className="shrink-0 hover:text-white">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Editorial Message Stream */}
      <div className="flex-1 overflow-y-auto px-5 py-7">
        <div className="mx-auto max-w-[760px] space-y-6">
          {messages.length === 0 && !liveStream && (
            <div className="animate-pop-in flex flex-col items-center justify-center py-16 text-center">
              <BotAvatar shape={bot.avatarShape} size="xl" status={bot.status} />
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
                Type <kbd className="font-mono">/</kbd> for commands, paste screenshots (<kbd className="font-mono">Ctrl+V</kbd>), or drop files.
              </p>
            </div>
          )}

          {messages.map((msg) => {
            if (msg.role === "user") {
              const senderBot = msg.senderBotId
                ? bots.find((b) => b.id === msg.senderBotId)
                : null;
              const msgAtts = parseAttachments(msg.attachmentsJson);
              return (
                <div key={msg.id} className="animate-message flex justify-end">
                  <div className="max-w-[82%] space-y-1.5">
                    {msg.routineId && (
                      <div className="flex items-center justify-end gap-1 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                        <Clock className="h-3 w-3" />
                        <span>Scheduled Routine</span>
                      </div>
                    )}
                    {msg.senderBotName && (
                      <div className="flex justify-end">
                        <button
                          onClick={() => msg.senderBotId && onSelectBot(msg.senderBotId)}
                          className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px]"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {senderBot && <BotAvatar shape={senderBot.avatarShape} size="xs" />}
                          <span>From {msg.senderBotName}</span>
                        </button>
                      </div>
                    )}
                    {msgAtts.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {msgAtts.map((att) =>
                          att.isImage && att.thumbnailDataUrl ? (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => onOpenPreviewFile(att.relativePath)}
                              title={`Preview ${att.name}`}
                              className="overflow-hidden rounded-xl border transition-opacity hover:opacity-90"
                              style={{ borderColor: "var(--border-strong)" }}
                            >
                              <img
                                src={att.thumbnailDataUrl}
                                alt={att.name}
                                className="max-h-36 max-w-[200px] object-cover"
                              />
                            </button>
                          ) : (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => onOpenPreviewFile(att.relativePath)}
                              title={`Preview ${att.name}`}
                              className="btn-secondary flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px]"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              <FileText className="h-3.5 w-3.5" />
                              <span className="max-w-[160px] truncate font-mono">{att.name}</span>
                            </button>
                          )
                        )}
                      </div>
                    )}
                    <div
                      className="rounded-2xl rounded-br-sm border px-4 py-2.5"
                      style={{
                        backgroundColor: "var(--bg-elevated)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                    >
                      <MarkdownMessage
                        content={msg.content}
                        compact
                        onOpenUrl={onOpenPreviewUrl}
                        onOpenFile={onOpenPreviewFile}
                      />
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <AssistantResultCard
                key={msg.id}
                bot={bot}
                msg={msg}
                onOpenUrl={onOpenPreviewUrl}
                onOpenFile={onOpenPreviewFile}
              />
            );
          })}

          {/* Harness Streaming Progress FIRST, then emerging clean answer card */}
          {liveStream && liveStream.botId === bot.id && (
            <div className="animate-message space-y-2.5">
              <HarnessProgressDrawer
                reasoning={liveStream.reasoning}
                progressNotes={liveStream.progressNotes}
                traces={liveStream.traces}
                isLive={true}
                startedAt={liveStream.startedAt}
                status={bot.status}
              />

              {liveStream.content.trim().length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-0.5 text-[11px]">
                    <div className="flex items-center gap-2">
                      <BotAvatar shape={bot.avatarShape} size="xs" status={bot.status} />
                      <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                        {bot.name}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                        <ModelLogo
                          model={resolvedModelInfo.modelId}
                          providerKind={resolvedModelInfo.providerKind}
                          size={11}
                        />
                        <span>{resolvedModelInfo.modelName}</span>
                      </span>
                    </div>
                    <span className="font-mono text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                      writing...
                    </span>
                  </div>

                  <div
                    className="overflow-hidden rounded-xl border px-5 py-4"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-strong)",
                    }}
                  >
                    <MarkdownMessage
                      content={liveStream.content}
                      onOpenUrl={onOpenPreviewUrl}
                      onOpenFile={onOpenPreviewFile}
                    />
                  </div>
                </div>
              )}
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

      {/* Live Goal / To-Do Strip above Composer (Minimize-only, no X dismiss) */}
      {todos.length > 0 && (() => {
        const doneCount = todos.filter((t) => t.status === "done").length;
        const activeGoal = todos.find((t) => t.status === "in_progress");
        return (
          <div className="shrink-0 px-5 pb-1.5">
            <div
              className="animate-slide-up mx-auto max-w-[760px] overflow-hidden rounded-xl border text-xs"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <button
                type="button"
                onClick={() => setTodosExpanded((v) => !v)}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex min-w-0 items-center gap-2 font-medium" style={{ color: "var(--text-primary)" }}>
                  <ListChecks className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-secondary)" }} />
                  <span className="shrink-0">
                    Goals ({doneCount}/{todos.length})
                  </span>
                  <div
                    className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full"
                    style={{ backgroundColor: "var(--bg-elevated)" }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.round((doneCount / todos.length) * 100)}%`,
                        backgroundColor: "var(--text-primary)",
                      }}
                    />
                  </div>
                  {!todosExpanded && activeGoal && (
                    <span className="truncate text-[11px]" style={{ color: "var(--text-muted)" }}>
                      · {activeGoal.title}
                    </span>
                  )}
                </span>

                <span
                  className="flex shrink-0 items-center gap-1 text-[10.5px]"
                  style={{ color: "var(--text-muted)" }}
                >
                  {todosExpanded ? (
                    <>
                      <span>Minimize</span>
                      <Minimize2 className="h-3 w-3" />
                    </>
                  ) : (
                    <>
                      <span>Expand</span>
                      <Maximize2 className="h-3 w-3" />
                    </>
                  )}
                </span>
              </button>

              {todosExpanded && (
                <div
                  className="max-h-36 space-y-1 overflow-y-auto border-t px-3 py-2"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  {todos.map((t) => (
                    <div key={t.id} className="flex items-center gap-2 text-[11.5px]">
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
                        className={t.status === "done" ? "line-through opacity-60" : ""}
                        style={{ color: "var(--text-primary)" }}
                      >
                        {t.title}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Hidden File Picker */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files || []);
          if (files.length > 0) await stageFiles(files);
          e.target.value = "";
        }}
      />

      {/* Chatbar Composer with Attachments & Model Selector */}
      <div className="shrink-0 px-5 pb-3.5 pt-1">
        <div
          className="relative mx-auto max-w-[760px] rounded-xl border p-2.5 transition-colors focus-within:border-[var(--border-strong)]"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-composer)",
          }}
        >
          {/* Custom "/" Slash Commands Popover */}
          {slashMenuOpen && (
            <div
              className="animate-slide-up absolute bottom-full left-0 z-40 mb-2 w-80 overflow-hidden rounded-xl border p-1.5"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-strong)",
                boxShadow: "var(--shadow-popover)",
              }}
            >
              <div className="flex items-center justify-between px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                <span className="flex items-center gap-1">
                  <Slash className="h-3 w-3" />
                  <span>Slash Commands</span>
                </span>
                <button
                  type="button"
                  onClick={() => onOpenSlashCommands()}
                  className="btn-ghost rounded px-1.5 py-0.5 text-[10px]"
                  style={{ color: "var(--text-primary)" }}
                >
                  + Manage
                </button>
              </div>
              {slashSuggestions.length === 0 ? (
                <div className="px-2.5 py-2 text-xs" style={{ color: "var(--text-muted)" }}>
                  No matching /command. Create one in Manage.
                </div>
              ) : (
                <div className="max-h-56 space-y-0.5 overflow-y-auto">
                  {slashSuggestions.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => applySlashSelection(item)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors"
                      style={{
                        backgroundColor: idx === slashIndex ? "var(--bg-hover)" : "transparent",
                        color: "var(--text-primary)",
                      }}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold">{item.usage}</span>
                          {item.isCustom && (
                            <span
                              className="rounded px-1 py-0.5 text-[9.5px] uppercase"
                              style={{ backgroundColor: "var(--bg-app)", color: "var(--text-muted)" }}
                            >
                              custom
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {item.description}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Plus Menu: Upload File OR Reference Workspace File */}
          {showAttachMenu && (
            <div
              className="animate-slide-up absolute bottom-full left-0 z-40 mb-2 w-72 overflow-hidden rounded-xl border p-1.5"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-strong)",
                boxShadow: "var(--shadow-popover)",
              }}
            >
              <button
                onClick={() => {
                  setShowAttachMenu(false);
                  fileInputRef.current?.click();
                }}
                className="btn-ghost flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium"
                style={{ color: "var(--text-primary)" }}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Attach File or Screenshot...</span>
              </button>

              <div className="my-1 h-[1px]" style={{ backgroundColor: "var(--border-subtle)" }} />

              <div
                className="flex items-center justify-between px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                <span>Workspace Files</span>
                <button onClick={() => setShowAttachMenu(false)} className="btn-ghost rounded p-0.5">
                  <X className="h-3 w-3" />
                </button>
              </div>
              {workspaceFiles.length === 0 ? (
                <div className="px-2 py-2 text-xs" style={{ color: "var(--text-muted)" }}>
                  No files in workspace yet.
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto">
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

          {/* Staged Attachment Chips */}
          {attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2 px-1.5 pt-1">
              {attachments.map((att, idx) => (
                <div
                  key={`${att.name}-${idx}`}
                  className="animate-pop-in relative flex items-center gap-2 rounded-xl border p-1.5 pr-7 text-xs"
                  style={{
                    backgroundColor: "var(--bg-app)",
                    borderColor: "var(--border-strong)",
                  }}
                >
                  {att.isImage && att.thumbnailDataUrl ? (
                    <img
                      src={att.thumbnailDataUrl}
                      alt={att.name}
                      className="h-9 w-9 rounded-lg object-cover"
                    />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg" style={{ backgroundColor: "var(--bg-elevated)" }}>
                      {att.isImage ? <ImageIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                    </span>
                  )}
                  <span className="max-w-[140px] truncate font-mono text-[11px]" style={{ color: "var(--text-primary)" }}>
                    {att.name}
                  </span>
                  <button
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    className="btn-ghost absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full"
                    title="Remove attachment"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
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
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            placeholder={`Message ${bot.name}... (type / for commands, Ctrl+V for screenshot)`}
            className="w-full resize-none bg-transparent px-2.5 py-1.5 text-[13.5px] outline-none placeholder:text-[var(--text-muted)]"
            style={{ color: "var(--text-primary)", maxHeight: 160 }}
          />

          <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                onClick={openAttachMenu}
                title="Attach file, screenshot, or workspace reference"
                className="btn-secondary flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>

              {/* Model Selector + Effort Slider inside Chatbar */}
              <div ref={modelMenuRef} className="relative min-w-0">
                <button
                  onClick={() => {
                    setShowAttachMenu(false);
                    setModelSearch("");
                    setModelTab(usingAgy ? "agy" : "api");
                    setShowModelMenu((v) => !v);
                  }}
                  className="btn-secondary flex h-7 max-w-[320px] items-center gap-1.5 rounded-lg px-2.5 text-[11.5px]"
                  title="Select LLM model, AGY CLI, and Reasoning Effort"
                >
                  <ModelLogo
                    model={resolvedModelInfo.modelId}
                    providerKind={resolvedModelInfo.providerKind}
                    size={13}
                  />
                  <span className="truncate font-medium" style={{ color: "var(--text-primary)" }}>
                    {resolvedModelInfo.modelName}
                  </span>
                  {resolvedModelInfo.effort && resolvedModelInfo.effort !== "auto" && (
                    <span
                      className="shrink-0 rounded px-1 py-0.5 font-mono text-[9.5px] uppercase"
                      style={{
                        backgroundColor: "var(--bg-app)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {formatEffortLabel(resolvedModelInfo.effort)}
                    </span>
                  )}
                  <ChevronUp
                    className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
                      showModelMenu ? "rotate-180" : ""
                    }`}
                    style={{ color: "var(--text-muted)" }}
                  />
                </button>

                {showModelMenu && (() => {
                  const effOptions: readonly string[] =
                    modelTab === "agy" &&
                    resolvedModelInfo.group &&
                    resolvedModelInfo.group.supportedEfforts.length > 0
                      ? resolvedModelInfo.group.supportedEfforts
                      : ["auto", ...EFFORT_LEVELS];
                  const curEffRaw = (resolvedModelInfo.effort || (effOptions.includes("medium") ? "medium" : effOptions[0])).toLowerCase();
                  const curEffIdx = Math.max(0, effOptions.indexOf(curEffRaw));

                  const handleSliderChange = (idx: number) => {
                    const nextEff = effOptions[idx] || "medium";
                    if (modelTab === "agy") {
                      if (resolvedModelInfo.group) {
                        const res = resolveVariantForEffort(
                          resolvedModelInfo.group,
                          nextEff as EffortLevel
                        );
                        onQuickSwitchModel("agy-cli", res.modelId, res.snappedEffort);
                      } else {
                        onQuickSwitchModel(
                          "agy-cli",
                          bot.model,
                          nextEff === "auto" ? null : nextEff
                        );
                      }
                    } else {
                      onQuickSwitchModel(
                        bot.providerId,
                        bot.model,
                        nextEff === "auto" ? null : nextEff
                      );
                    }
                  };

                  return (
                    <div
                      className="animate-slide-up absolute bottom-full left-0 z-40 mb-2 w-80 overflow-hidden rounded-xl border p-1.5"
                      style={{
                        backgroundColor: "var(--bg-elevated)",
                        borderColor: "var(--border-strong)",
                        boxShadow: "var(--shadow-popover)",
                      }}
                    >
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

                      {/* Effort Slider (eliminates separate low/medium/high duplicate models) */}
                      <div
                        className="mb-1.5 rounded-lg border px-2.5 py-2"
                        style={{
                          backgroundColor: "var(--bg-app)",
                          borderColor: "var(--border-subtle)",
                        }}
                      >
                        <div className="mb-1 flex items-center justify-between text-[10.5px]">
                          <span className="font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                            Reasoning Effort
                          </span>
                          <span className="font-mono font-semibold" style={{ color: "var(--text-primary)" }}>
                            {formatEffortLabel(effOptions[curEffIdx])}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={Math.max(0, effOptions.length - 1)}
                          step={1}
                          value={curEffIdx}
                          onChange={(e) => handleSliderChange(Number(e.target.value))}
                          className="michi-slider w-full"
                        />
                        <div className="mt-1 flex justify-between text-[9.5px] font-mono" style={{ color: "var(--text-muted)" }}>
                          {effOptions.map((opt, idx) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => handleSliderChange(idx)}
                              style={{
                                color: idx === curEffIdx ? "var(--text-primary)" : "var(--text-muted)",
                                fontWeight: idx === curEffIdx ? 600 : 400,
                              }}
                            >
                              {formatEffortLabel(opt)}
                            </button>
                          ))}
                        </div>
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
                          placeholder="Filter model families..."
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
                            onQuickSwitchModel("agy-cli", null, resolvedModelInfo.effort);
                          } else {
                            onQuickSwitchModel(null, null, resolvedModelInfo.effort);
                          }
                          setShowModelMenu(false);
                        }}
                        className="btn-ghost flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs"
                        style={{ color: "var(--text-primary)" }}
                      >
                        <span className="flex items-center gap-2">
                          <ModelLogo providerKind={modelTab === "agy" ? "agy" : "generic"} size={13} />
                          <span>
                            {modelTab === "agy" ? "AGY Default Model" : "Inherit Global Default"}
                          </span>
                        </span>
                        {((modelTab === "agy" && bot.providerId === "agy-cli" && !bot.model) ||
                          (modelTab === "api" && !bot.providerId)) && (
                          <Check className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <div className="my-1 h-[1px]" style={{ backgroundColor: "var(--border-subtle)" }} />

                      {modelTab === "agy" ? (
                        <div className="max-h-52 space-y-0.5 overflow-y-auto">
                          {!agyStatus?.installed ? (
                            <div className="px-2.5 py-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
                              {agyStatus?.error || "agy CLI not detected. Configure path in Settings."}
                            </div>
                          ) : (
                            groupedAgyFamilies
                              .filter((grp) => {
                                const q = modelSearch.trim().toLowerCase();
                                return (
                                  !q ||
                                  grp.familyId.toLowerCase().includes(q) ||
                                  grp.label.toLowerCase().includes(q)
                                );
                              })
                              .map((grp) => {
                                const active =
                                  bot.providerId === "agy-cli" &&
                                  resolvedModelInfo.familyId === grp.familyId;
                                return (
                                  <button
                                    key={grp.familyId}
                                    onClick={() => {
                                      const res = resolveVariantForEffort(
                                        grp,
                                        resolvedModelInfo.effort || "medium"
                                      );
                                      onQuickSwitchModel("agy-cli", res.modelId, res.snappedEffort);
                                      setShowModelMenu(false);
                                    }}
                                    className="btn-ghost flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs"
                                    style={{ color: "var(--text-primary)" }}
                                  >
                                    <div className="flex min-w-0 items-center gap-2 pr-2">
                                      <ModelLogo model={grp.familyId} providerKind="agy" size={14} />
                                      <div className="min-w-0">
                                        <div className="truncate text-[11.5px] font-medium">
                                          {grp.label}
                                        </div>
                                        <div className="truncate font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>
                                          {grp.familyId}
                                        </div>
                                      </div>
                                    </div>
                                    {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                                  </button>
                                );
                              })
                          )}
                        </div>
                      ) : (
                        <div className="max-h-52 space-y-1 overflow-y-auto">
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
                                    className="flex items-center gap-1.5 px-1.5 py-1 text-[10px] font-semibold uppercase tracking-wider"
                                    style={{ color: "var(--text-muted)" }}
                                  >
                                    <ModelLogo providerKind={p.kind} size={11} />
                                    <span>{p.name}</span>
                                  </div>
                                  {candidates.map((m) => {
                                    const active =
                                      bot.providerId === p.id && bot.model === m;
                                    return (
                                      <button
                                        key={`${p.id}-${m}`}
                                        onClick={() => {
                                          onQuickSwitchModel(p.id, m, resolvedModelInfo.effort);
                                          setShowModelMenu(false);
                                        }}
                                        className="btn-ghost flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs"
                                        style={{ color: "var(--text-primary)" }}
                                      >
                                        <span className="flex min-w-0 items-center gap-2 pr-2">
                                          <ModelLogo model={m} providerKind={p.kind} size={13} />
                                          <span className="truncate font-mono text-[11px]">
                                            {m}
                                          </span>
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
                  );
                })()}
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
                disabled={!draft.trim() && attachments.length === 0}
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
