import { invoke } from "@tauri-apps/api/core";
import type {
  AgyCliStatus,
  AgyUsageReport,
  AppSettings,
  AttachmentUpload,
  BootstrapState,
  Bot,
  BotMemory,
  BotTemplate,
  BotTodo,
  ChatMessage,
  ConnectionTestResult,
  CustomCommand,
  PendingApproval,
  PluginConfig,
  PluginTestResult,
  ProviderConfig,
  Routine,
  RoutineRun,
  SessionMetrics,
  SidebarSection,
  TeamEvent,
  TodoInput,
  ToolExecutionRecord,
  UpdateInfo,
  WorkspaceFileEntry,
  WorkspaceFilePreview,
} from "../types";

export const api = {
  getBootstrapState: () => invoke<BootstrapState>("get_bootstrap_state"),

  createBot: (input: {
    name: string;
    role: string;
    avatarShape: string;
    accentColor: string;
    sectionId: string;
    systemPrompt: string;
    providerId?: string | null;
    model?: string | null;
    temperature?: number;
    maxSteps?: number;
    approvalMode?: string;
    enabledTools?: string[];
    reasoningEffort?: string | null;
  }) => invoke<Bot>("create_bot", { input }),

  updateBot: (input: {
    id: string;
    name: string;
    role: string;
    avatarShape: string;
    accentColor: string;
    sectionId: string;
    isPinned: boolean;
    systemPrompt: string;
    providerId: string | null;
    model: string | null;
    temperature: number;
    maxSteps: number;
    workspaceDir: string;
    approvalMode: string;
    enabledTools: string[];
    reasoningEffort?: string | null;
  }) => invoke<Bot>("update_bot", { input }),

  deleteBot: (botId: string) => invoke<void>("delete_bot", { botId }),
  reorderBots: (orderedIds: string[]) => invoke<void>("reorder_bots", { orderedIds }),

  createSection: (name: string) => invoke<SidebarSection>("create_section", { name }),
  updateSection: (section: SidebarSection) => invoke<void>("update_section", { section }),
  deleteSection: (id: string) => invoke<void>("delete_section", { id }),

  exportBotTemplate: (botId: string) => invoke<BotTemplate>("export_bot_template", { botId }),
  importBotTemplate: (template: BotTemplate, sectionId: string) =>
    invoke<Bot>("import_bot_template", { template, sectionId }),

  getMessages: (botId: string) => invoke<ChatMessage[]>("get_messages", { botId }),
  sendMessage: (
    botId: string,
    content: string,
    attachments?: AttachmentUpload[]
  ) => invoke<ChatMessage>("send_message", { botId, content, attachments }),
  stopBotRun: (botId: string) => invoke<void>("stop_bot_run", { botId }),
  clearMessages: (botId: string) => invoke<void>("clear_messages", { botId }),

  resolveApproval: (
    approvalId: string,
    decision: "approve" | "approve_session" | "reject"
  ) => invoke<void>("resolve_approval", { approvalId, decision }),
  getPendingApprovals: () => invoke<PendingApproval[]>("get_pending_approvals"),

  listWorkspaceFiles: (botId: string, relativePath?: string) =>
    invoke<WorkspaceFileEntry[]>("list_workspace_files", { botId, relativePath }),
  readWorkspaceFile: (botId: string, relativePath: string) =>
    invoke<string>("read_workspace_file", { botId, relativePath }),
  openWorkspaceInExplorer: (botId: string) =>
    invoke<void>("open_workspace_in_explorer", { botId }),

  getToolExecutions: (botId: string) =>
    invoke<ToolExecutionRecord[]>("get_tool_executions", { botId }),
  getMemories: (botId: string) => invoke<BotMemory[]>("get_memories", { botId }),
  upsertMemory: (botId: string, key: string, content: string) =>
    invoke<BotMemory>("upsert_memory", { botId, key, content }),
  deleteMemory: (id: string) => invoke<void>("delete_memory", { id }),

  saveProvider: (provider: ProviderConfig) =>
    invoke<ProviderConfig>("save_provider", { provider }),
  deleteProvider: (id: string) => invoke<void>("delete_provider", { id }),
  testProviderConnection: (provider: ProviderConfig) =>
    invoke<ConnectionTestResult>("test_provider_connection", { provider }),
  fetchProviderModels: (provider: ProviderConfig) =>
    invoke<string[]>("fetch_provider_models", { provider }),

  getRoutines: () => invoke<Routine[]>("get_routines"),
  saveRoutine: (input: {
    id?: string | null;
    botId: string;
    name: string;
    prompt: string;
    scheduleType: string;
    scheduleValue: string;
    enabled: boolean;
  }) => invoke<Routine>("save_routine", { input }),
  deleteRoutine: (id: string) => invoke<void>("delete_routine", { id }),
  toggleRoutine: (id: string, enabled: boolean) =>
    invoke<Routine>("toggle_routine", { id, enabled }),
  runRoutineNow: (id: string) => invoke<void>("run_routine_now", { id }),
  getRoutineRuns: (routineId?: string) =>
    invoke<RoutineRun[]>("get_routine_runs", { routineId }),

  saveSettings: (settings: AppSettings) =>
    invoke<AppSettings>("save_settings", { settings }),

  checkForUpdates: () => invoke<UpdateInfo>("check_for_updates"),
  installUpdate: (params: {
    downloadUrl: string;
    assetName: string;
    expectedDigest: string | null;
  }) => invoke<void>("install_update", params),

  checkAgyCli: () => invoke<AgyCliStatus>("check_agy_cli"),
  listBots: () => invoke<Bot[]>("list_bots"),

  getTodos: (botId: string) => invoke<BotTodo[]>("get_todos", { botId }),
  getAllTodos: () => invoke<BotTodo[]>("get_all_todos"),
  saveTodos: (botId: string, todos: TodoInput[]) =>
    invoke<BotTodo[]>("save_todos", { botId, todos }),
  clearTodos: (botId: string) => invoke<void>("clear_todos", { botId }),

  getTeamEvents: () => invoke<TeamEvent[]>("get_team_events"),
  getSessionMetrics: () => invoke<SessionMetrics>("get_session_metrics"),
  getAgyUsage: () => invoke<AgyUsageReport>("get_agy_usage"),

  readWorkspaceFilePreview: (botId: string, relativePath: string) =>
    invoke<WorkspaceFilePreview>("read_workspace_file_preview", { botId, relativePath }),
  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),

  getCustomCommands: () => invoke<CustomCommand[]>("get_custom_commands"),
  saveCustomCommand: (input: {
    id?: string | null;
    name: string;
    description: string;
    promptTemplate: string;
  }) => invoke<CustomCommand>("save_custom_command", { input }),
  deleteCustomCommand: (id: string) => invoke<void>("delete_custom_command", { id }),

  getPlugins: () => invoke<PluginConfig[]>("get_plugins"),
  savePlugin: (input: {
    id: string;
    name?: string | null;
    kind?: string | null;
    category?: string | null;
    description?: string | null;
    enabled: boolean;
    configJson: string;
  }) => invoke<PluginConfig>("save_plugin", { input }),
  deletePlugin: (id: string) => invoke<void>("delete_plugin", { id }),
  testPlugin: (pluginId: string) => invoke<PluginTestResult>("test_plugin", { pluginId }),
  startGoogleOauth: (pluginId: string, clientId: string, clientSecret: string) =>
    invoke<PluginConfig>("start_google_oauth", { pluginId, clientId, clientSecret }),
  importGhCliToken: () => invoke<string>("import_gh_cli_token"),

  previewBrowserNavigate: (params: {
    url: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }) => invoke<string>("preview_browser_navigate", params),
  previewBrowserSetBounds: (params: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => invoke<void>("preview_browser_set_bounds", params),
  previewBrowserHide: () => invoke<void>("preview_browser_hide"),
  previewBrowserShow: () => invoke<void>("preview_browser_show"),
  previewBrowserBack: () => invoke<void>("preview_browser_back"),
  previewBrowserForward: () => invoke<void>("preview_browser_forward"),
  previewBrowserReload: () => invoke<void>("preview_browser_reload"),
};
