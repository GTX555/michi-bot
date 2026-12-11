use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderConfig {
    pub id: String,
    pub name: String,
    /// One of: openai | anthropic | gemini | xai | openrouter | ollama | lmstudio | custom
    pub kind: String,
    pub base_url: String,
    pub api_key: String,
    pub default_model: String,
    pub models: Vec<String>,
    pub enabled: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SidebarSection {
    pub id: String,
    pub name: String,
    pub sort_order: i32,
    pub collapsed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bot {
    pub id: String,
    pub name: String,
    pub role: String,
    /// One of: michi | clover | orb | hex | spark | diamond | cube | ghost
    pub avatar_shape: String,
    pub accent_color: String,
    pub section_id: String,
    pub is_primary: bool,
    pub is_pinned: bool,
    pub sort_order: i32,
    pub system_prompt: String,
    pub provider_id: Option<String>,
    pub model: Option<String>,
    pub temperature: f32,
    pub max_steps: u32,
    pub workspace_dir: String,
    /// One of: sensitive | always | autonomous
    pub approval_mode: String,
    pub enabled_tools: Vec<String>,
    /// One of: idle | thinking | running | awaiting_approval
    pub status: String,
    #[serde(default)]
    pub agy_conversation_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: String,
    pub bot_id: String,
    pub role: String,
    pub content: String,
    pub reasoning: Option<String>,
    pub tool_calls_json: Option<String>,
    pub created_at: String,
    pub routine_id: Option<String>,
    #[serde(default)]
    pub sender_bot_id: Option<String>,
    #[serde(default)]
    pub sender_bot_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolExecutionRecord {
    pub id: String,
    pub bot_id: String,
    pub message_id: String,
    pub tool_name: String,
    pub arguments_json: String,
    pub output: String,
    /// One of: pending_approval | running | completed | rejected | error
    pub status: String,
    pub duration_ms: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BotMemory {
    pub id: String,
    pub bot_id: String,
    pub key: String,
    pub content: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Routine {
    pub id: String,
    pub bot_id: String,
    pub name: String,
    pub prompt: String,
    /// One of: interval | daily | cron
    pub schedule_type: String,
    pub schedule_value: String,
    pub enabled: bool,
    pub last_run_at: Option<String>,
    pub next_run_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineRun {
    pub id: String,
    pub routine_id: String,
    pub bot_id: String,
    pub status: String,
    pub summary: String,
    pub started_at: String,
    pub finished_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingApproval {
    pub id: String,
    pub bot_id: String,
    pub bot_name: String,
    pub tool_name: String,
    pub arguments_json: String,
    pub summary: String,
    pub created_at: String,
}

fn default_update_repo() -> String {
    "GTX555/michi-bot".into()
}

fn default_engine_mode() -> String {
    "api".into()
}

fn default_agy_binary_path() -> String {
    "agy".into()
}

fn default_agy_permission_mode() -> String {
    "accept-edits".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    /// dark | light | system
    pub theme: String,
    pub default_provider_id: Option<String>,
    pub default_model: Option<String>,
    pub global_hotkey: String,
    pub minimize_to_tray: bool,
    pub notifications_enabled: bool,
    pub workspaces_root: String,
    #[serde(default = "default_update_repo")]
    pub update_repo: String,
    /// api | agy
    #[serde(default = "default_engine_mode")]
    pub engine_mode: String,
    #[serde(default = "default_agy_binary_path")]
    pub agy_binary_path: String,
    #[serde(default)]
    pub agy_default_model: Option<String>,
    /// default | accept-edits | autonomous
    #[serde(default = "default_agy_permission_mode")]
    pub agy_permission_mode: String,
    #[serde(default)]
    pub agy_effort: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgyModelInfo {
    pub id: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgyCliStatus {
    pub installed: bool,
    pub version: String,
    pub path: String,
    pub models: Vec<AgyModelInfo>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFileEntry {
    pub name: String,
    pub relative_path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BotTemplate {
    pub name: String,
    pub role: String,
    pub avatar_shape: String,
    pub accent_color: String,
    pub system_prompt: String,
    pub temperature: f32,
    pub max_steps: u32,
    pub approval_mode: String,
    pub enabled_tools: Vec<String>,
    pub version: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapState {
    pub settings: AppSettings,
    pub providers: Vec<ProviderConfig>,
    pub sections: Vec<SidebarSection>,
    pub bots: Vec<Bot>,
    pub pending_approvals: Vec<PendingApproval>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub message: String,
    pub latency_ms: u64,
    pub model_count: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateBotInput {
    pub name: String,
    pub role: String,
    pub avatar_shape: String,
    pub accent_color: String,
    pub section_id: String,
    pub system_prompt: String,
    pub provider_id: Option<String>,
    pub model: Option<String>,
    pub temperature: Option<f32>,
    pub max_steps: Option<u32>,
    pub approval_mode: Option<String>,
    pub enabled_tools: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateBotInput {
    pub id: String,
    pub name: String,
    pub role: String,
    pub avatar_shape: String,
    pub accent_color: String,
    pub section_id: String,
    pub is_pinned: bool,
    pub system_prompt: String,
    pub provider_id: Option<String>,
    pub model: Option<String>,
    pub temperature: f32,
    pub max_steps: u32,
    pub workspace_dir: String,
    pub approval_mode: String,
    pub enabled_tools: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRoutineInput {
    pub id: Option<String>,
    pub bot_id: String,
    pub name: String,
    pub prompt: String,
    pub schedule_type: String,
    pub schedule_value: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub update_available: bool,
    pub current_version: String,
    pub latest_version: String,
    pub release_name: String,
    pub release_notes: String,
    pub release_url: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: u64,
    pub asset_digest: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub stage: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApprovalDecision {
    Approve,
    ApproveSession,
    Reject,
}
