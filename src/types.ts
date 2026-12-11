export type AvatarShape =
  | "classic"
  | "noir"
  | "shades"
  | "pixel"
  | "coder"
  | "boss"
  | "sketch"
  | "film";

export type BotStatus = "idle" | "thinking" | "running" | "awaiting_approval";
export type ApprovalPolicy = "sensitive" | "always" | "autonomous";
export type ProviderKind =
  | "openai"
  | "anthropic"
  | "gemini"
  | "xai"
  | "openrouter"
  | "ollama"
  | "lmstudio"
  | "custom";

export interface ProviderConfig {
  id: string;
  name: string;
  kind: ProviderKind | string;
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  models: string[];
  enabled: boolean;
  createdAt: string;
}

export interface SidebarSection {
  id: string;
  name: string;
  sortOrder: number;
  collapsed: boolean;
}

export interface Bot {
  id: string;
  name: string;
  role: string;
  avatarShape: AvatarShape | string;
  accentColor: string;
  sectionId: string;
  isPrimary: boolean;
  isPinned: boolean;
  sortOrder: number;
  systemPrompt: string;
  providerId: string | null;
  model: string | null;
  temperature: number;
  maxSteps: number;
  workspaceDir: string;
  approvalMode: ApprovalPolicy | string;
  enabledTools: string[];
  status: BotStatus | string;
  agyConversationId?: string | null;
  reasoningEffort?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InlineToolTrace {
  id: string;
  toolName: string;
  argumentsJson: string;
  output: string;
  status: string;
  durationMs: number;
}

export interface AttachmentUpload {
  name: string;
  mimeType: string;
  isImage: boolean;
  dataBase64: string;
  thumbnailDataUrl?: string | null;
  textContent?: string | null;
}

export interface StoredAttachment {
  id: string;
  name: string;
  mimeType: string;
  isImage: boolean;
  sizeBytes: number;
  relativePath: string;
  savedPath: string;
  thumbnailDataUrl?: string | null;
}

export interface ChatMessage {
  id: string;
  botId: string;
  role: "user" | "assistant" | "system" | string;
  content: string;
  reasoning?: string | null;
  toolCallsJson?: string | null;
  createdAt: string;
  routineId?: string | null;
  senderBotId?: string | null;
  senderBotName?: string | null;
  attachmentsJson?: string | null;
  modelUsed?: string | null;
  providerUsed?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  tokensPerSec?: number | null;
  costUsd?: number | null;
  producedFilesJson?: string | null;
}

export interface ProducedFile {
  relativePath: string;
  name: string;
  sizeBytes: number;
  kind: "html" | "image" | "markdown" | "code" | "pdf" | "file" | string;
}

export interface WorkspaceFilePreview {
  relativePath: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  isBinary: boolean;
  textContent?: string | null;
  dataUrl?: string | null;
}

export interface CustomCommand {
  id: string;
  name: string;
  description: string;
  promptTemplate: string;
  createdAt: string;
  updatedAt: string;
}

export interface PluginConfig {
  id: string;
  name: string;
  kind: string;
  category: string;
  description: string;
  enabled: boolean;
  configJson: string;
  status: "connected" | "disconnected" | "error" | string;
  lastError?: string | null;
  tools: string[];
  updatedAt: string;
}

export interface PluginTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
}

export type PreviewTarget =
  | { mode: "url"; url: string }
  | { mode: "file"; relativePath: string };

export interface BotTodo {
  id: string;
  botId: string;
  title: string;
  status: "pending" | "in_progress" | "done" | "failed" | string;
  sortOrder: number;
  updatedAt: string;
}

export interface TodoInput {
  title: string;
  status: string;
}

export interface TeamEvent {
  id: string;
  eventType: "spawn" | "message" | "read" | string;
  fromBotId: string;
  fromBotName: string;
  toBotId?: string | null;
  toBotName?: string | null;
  summary: string;
  status: "active" | "completed" | "error" | string;
  durationMs: number;
  createdAt: string;
}

export interface BotContextStats {
  contextTokens: number;
  contextWindow: number;
  lastTokensPerSec: number;
  lastModel: string;
}

export interface SessionMetrics {
  totalApiCostUsd: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  apiRequests: number;
  botContext: Record<string, BotContextStats>;
}

export interface AgyUsageBucket {
  id: string;
  name: string;
  window: string;
  remainingPercent: number;
  resetTime?: string | null;
  description?: string | null;
}

export interface AgyUsageGroup {
  name: string;
  description: string;
  buckets: AgyUsageBucket[];
}

export interface AgyUsageReport {
  available: boolean;
  groups: AgyUsageGroup[];
  fetchedAt: string;
  error: string | null;
}

export interface ToolExecutionRecord {
  id: string;
  botId: string;
  messageId: string;
  toolName: string;
  argumentsJson: string;
  output: string;
  status: string;
  durationMs: number;
  createdAt: string;
}

export interface BotMemory {
  id: string;
  botId: string;
  key: string;
  content: string;
  updatedAt: string;
}

export interface Routine {
  id: string;
  botId: string;
  name: string;
  prompt: string;
  scheduleType: "interval" | "daily" | "cron" | string;
  scheduleValue: string;
  enabled: boolean;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  createdAt: string;
}

export interface RoutineRun {
  id: string;
  routineId: string;
  botId: string;
  status: string;
  summary: string;
  startedAt: string;
  finishedAt?: string | null;
}

export interface PendingApproval {
  id: string;
  botId: string;
  botName: string;
  toolName: string;
  argumentsJson: string;
  summary: string;
  createdAt: string;
}

export interface AppSettings {
  theme: "dark" | "light" | "system" | string;
  defaultProviderId: string | null;
  defaultModel: string | null;
  globalHotkey: string;
  minimizeToTray: boolean;
  notificationsEnabled: boolean;
  workspacesRoot: string;
  updateRepo: string;
  engineMode: "api" | "agy" | string;
  agyBinaryPath: string;
  agyDefaultModel: string | null;
  agyPermissionMode: "default" | "accept-edits" | "autonomous" | string;
  agyEffort: string | null;
}

export interface AgyModelInfo {
  id: string;
  label: string;
}

export interface AgyCliStatus {
  installed: boolean;
  version: string;
  path: string;
  models: AgyModelInfo[];
  error: string | null;
}

export interface UpdateInfo {
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
  assetSize: number;
  assetDigest: string | null;
}

export interface UpdateProgress {
  stage: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface WorkspaceFileEntry {
  name: string;
  relativePath: string;
  isDir: boolean;
  size: number;
  modifiedAt?: string | null;
}

export interface BotTemplate {
  name: string;
  role: string;
  avatarShape: string;
  accentColor: string;
  systemPrompt: string;
  temperature: number;
  maxSteps: number;
  approvalMode: string;
  enabledTools: string[];
  version: number;
}

export interface BootstrapState {
  settings: AppSettings;
  providers: ProviderConfig[];
  sections: SidebarSection[];
  bots: Bot[];
  pendingApprovals: PendingApproval[];
  sessionMetrics: SessionMetrics;
  customCommands: CustomCommand[];
  plugins: PluginConfig[];
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  modelCount: number;
}

export type MainView = "chat" | "overview" | "plugins" | "routines" | "providers" | "settings";
export type RightPanelMode = "none" | "computer" | "preview" | "details";

export const ALL_TOOLS: { id: string; label: string; desc: string; sensitive: boolean }[] = [
  { id: "list_files", label: "List Files", desc: "Browse files inside bot workspace", sensitive: false },
  { id: "read_file", label: "Read File", desc: "Read file contents with line numbers", sensitive: false },
  { id: "write_file", label: "Write File", desc: "Create or overwrite workspace files", sensitive: true },
  { id: "delete_file", label: "Delete File", desc: "Remove workspace files or folders", sensitive: true },
  { id: "run_command", label: "PowerShell", desc: "Run PowerShell commands in workspace", sensitive: true },
  { id: "web_fetch", label: "Web Fetch", desc: "Read public HTTP/HTTPS pages", sensitive: false },
  { id: "save_memory", label: "Save Memory", desc: "Persist long-term bot facts", sensitive: false },
  { id: "delete_memory", label: "Delete Memory", desc: "Remove stored bot facts", sensitive: false },
  { id: "list_bots", label: "List Bots", desc: "Inspect teammates in roster", sensitive: false },
  { id: "create_bot", label: "Create Bot", desc: "Spawn a new specialized bot", sensitive: false },
  { id: "message_bot", label: "Message Bot", desc: "Talk to and delegate tasks to other bots", sensitive: false },
  { id: "read_bot_chat", label: "Read Bot Chat", desc: "Read another bot's conversation", sensitive: false },
  { id: "update_todos", label: "To-Do Goals", desc: "Design and track structured goal checklists", sensitive: false },
];
