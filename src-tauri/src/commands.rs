use std::path::PathBuf;

use chrono::Utc;
use tauri::{AppHandle, Emitter, State};

use crate::agent;
use crate::agy;
use crate::browser;
use crate::db;
use crate::llm;
use crate::models::{
    AgyCliStatus, AgyUsageReport, AppSettings, ApprovalDecision, AttachmentUpload, BootstrapState,
    Bot, BotMemory, BotTemplate, BotTodo, ChatMessage, ConnectionTestResult, CreateBotInput,
    CustomCommand, PendingApproval, PluginConfig, PluginTestResult, ProviderConfig, Routine,
    RoutineRun, SaveCustomCommandInput, SavePluginInput, SaveRoutineInput, SessionMetrics,
    SidebarSection, TeamEvent, TodoInput, ToolExecutionRecord, UpdateBotInput, UpdateInfo,
    WorkspaceFileEntry, WorkspaceFilePreview,
};
use crate::plugins;
use crate::scheduler;
use crate::state::AppState;
use crate::tools;
use crate::updater;

#[tauri::command]
pub fn get_bootstrap_state(state: State<'_, AppState>) -> Result<BootstrapState, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    let settings = db::get_settings(&conn, &state.app_data_dir)?;
    let providers = db::list_providers(&conn)?;
    let sections = db::list_sections(&conn)?;
    let bots = db::list_bots(&conn)?;
    let custom_commands = db::list_custom_commands(&conn)?;
    let plugins = db::list_plugins(&conn)?;
    let pending_approvals: Vec<PendingApproval> = state
        .pending_approvals
        .lock()
        .map(|m| m.values().map(|e| e.info.clone()).collect())
        .unwrap_or_default();
    let session_metrics = state
        .session_metrics
        .lock()
        .map(|m| m.clone())
        .unwrap_or_default();

    Ok(BootstrapState {
        settings,
        providers,
        sections,
        bots,
        pending_approvals,
        session_metrics,
        custom_commands,
        plugins,
    })
}

#[tauri::command]
pub fn create_bot(
    state: State<'_, AppState>,
    input: CreateBotInput,
) -> Result<Bot, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::create_bot(&conn, &state.app_data_dir, input)
}

#[tauri::command]
pub fn update_bot(state: State<'_, AppState>, input: UpdateBotInput) -> Result<Bot, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::update_bot(&conn, input)
}

#[tauri::command]
pub fn delete_bot(state: State<'_, AppState>, bot_id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::delete_bot(&conn, &bot_id)
}

#[tauri::command]
pub fn reorder_bots(state: State<'_, AppState>, ordered_ids: Vec<String>) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::reorder_bots(&conn, &ordered_ids)
}

#[tauri::command]
pub fn create_section(state: State<'_, AppState>, name: String) -> Result<SidebarSection, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::create_section(&conn, &name)
}

#[tauri::command]
pub fn update_section(state: State<'_, AppState>, section: SidebarSection) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::update_section(&conn, &section)
}

#[tauri::command]
pub fn delete_section(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::delete_section(&conn, &id)
}

#[tauri::command]
pub fn export_bot_template(state: State<'_, AppState>, bot_id: String) -> Result<BotTemplate, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::export_bot_template(&conn, &bot_id)
}

#[tauri::command]
pub fn import_bot_template(
    state: State<'_, AppState>,
    template: BotTemplate,
    section_id: String,
) -> Result<Bot, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::import_bot_template(&conn, &state.app_data_dir, template, section_id)
}

#[tauri::command]
pub fn get_messages(state: State<'_, AppState>, bot_id: String) -> Result<Vec<ChatMessage>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_messages(&conn, &bot_id, 200)
}

#[tauri::command]
pub async fn send_message(
    app: AppHandle,
    state: State<'_, AppState>,
    bot_id: String,
    content: String,
    attachments: Option<Vec<AttachmentUpload>>,
) -> Result<ChatMessage, String> {
    let atts = attachments.unwrap_or_default();
    if content.trim().is_empty() && atts.is_empty() {
        return Err("Message cannot be empty".into());
    }
    agent::run_bot_turn_with_attachments(app, &state, bot_id, content, atts).await
}

#[tauri::command]
pub fn stop_bot_run(state: State<'_, AppState>, bot_id: String) -> Result<(), String> {
    if let Ok(runs) = state.active_runs.lock() {
        if let Some(cancel_tx) = runs.get(&bot_id) {
            let _ = cancel_tx.send(true);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn clear_messages(state: State<'_, AppState>, bot_id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::clear_messages(&conn, &bot_id)
}

#[tauri::command]
pub fn resolve_approval(
    app: AppHandle,
    state: State<'_, AppState>,
    approval_id: String,
    decision: String,
) -> Result<(), String> {
    let parsed = match decision.as_str() {
        "approve" => ApprovalDecision::Approve,
        "approve_session" => ApprovalDecision::ApproveSession,
        _ => ApprovalDecision::Reject,
    };

    let entry = {
        let mut map = state
            .pending_approvals
            .lock()
            .map_err(|_| "Approval lock error".to_string())?;
        map.remove(&approval_id)
    };

    if let Some(entry) = entry {
        let bot_id = entry.info.bot_id.clone();
        let _ = entry.responder.send(parsed);
        let _ = app.emit(
            "chat:approval_resolved",
            serde_json::json!({ "id": approval_id, "botId": bot_id, "decision": decision }),
        );
        Ok(())
    } else {
        Err("Approval request no longer pending".into())
    }
}

#[tauri::command]
pub fn get_pending_approvals(state: State<'_, AppState>) -> Result<Vec<PendingApproval>, String> {
    let map = state
        .pending_approvals
        .lock()
        .map_err(|_| "Approval lock error".to_string())?;
    Ok(map.values().map(|e| e.info.clone()).collect())
}

#[tauri::command]
pub fn list_workspace_files(
    state: State<'_, AppState>,
    bot_id: String,
    relative_path: Option<String>,
) -> Result<Vec<WorkspaceFileEntry>, String> {
    let ws = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        let bot = db::get_bot(&conn, &bot_id)?.ok_or_else(|| "Bot not found".to_string())?;
        PathBuf::from(bot.workspace_dir)
    };
    tools::list_workspace_dir(&ws, relative_path.as_deref().unwrap_or("."))
}

#[tauri::command]
pub fn read_workspace_file(
    state: State<'_, AppState>,
    bot_id: String,
    relative_path: String,
) -> Result<String, String> {
    let ws = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        let bot = db::get_bot(&conn, &bot_id)?.ok_or_else(|| "Bot not found".to_string())?;
        PathBuf::from(bot.workspace_dir)
    };
    tools::read_workspace_file_plain(&ws, &relative_path)
}

#[tauri::command]
pub fn open_workspace_in_explorer(state: State<'_, AppState>, bot_id: String) -> Result<(), String> {
    let ws = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        let bot = db::get_bot(&conn, &bot_id)?.ok_or_else(|| "Bot not found".to_string())?;
        PathBuf::from(bot.workspace_dir)
    };
    std::fs::create_dir_all(&ws).map_err(|e| format!("Failed creating workspace: {e}"))?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&ws)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_tool_executions(
    state: State<'_, AppState>,
    bot_id: String,
) -> Result<Vec<ToolExecutionRecord>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_tool_executions(&conn, &bot_id, 100)
}

#[tauri::command]
pub fn get_memories(state: State<'_, AppState>, bot_id: String) -> Result<Vec<BotMemory>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_memories(&conn, &bot_id)
}

#[tauri::command]
pub fn upsert_memory(
    state: State<'_, AppState>,
    bot_id: String,
    key: String,
    content: String,
) -> Result<BotMemory, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::upsert_memory(&conn, &bot_id, &key, &content)
}

#[tauri::command]
pub fn delete_memory(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::delete_memory_by_id(&conn, &id)
}

#[tauri::command]
pub fn save_provider(
    state: State<'_, AppState>,
    provider: ProviderConfig,
) -> Result<ProviderConfig, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::save_provider(&conn, &provider)
}

#[tauri::command]
pub fn delete_provider(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::delete_provider(&conn, &id)
}

#[tauri::command]
pub async fn test_provider_connection(
    state: State<'_, AppState>,
    provider: ProviderConfig,
) -> Result<ConnectionTestResult, String> {
    Ok(llm::test_connection(&state.http, &provider).await)
}

#[tauri::command]
pub async fn fetch_provider_models(
    state: State<'_, AppState>,
    provider: ProviderConfig,
) -> Result<Vec<String>, String> {
    let models = llm::fetch_models(&state.http, &provider).await?;
    if !provider.id.trim().is_empty() && !models.is_empty() {
        let mut updated = provider;
        updated.models = models.clone();
        if updated.default_model.trim().is_empty() {
            updated.default_model = models[0].clone();
        }
        if let Ok(conn) = state.db.lock() {
            let _ = db::save_provider(&conn, &updated);
        }
    }
    Ok(models)
}

#[tauri::command]
pub fn get_routines(state: State<'_, AppState>) -> Result<Vec<Routine>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_routines(&conn)
}

#[tauri::command]
pub fn save_routine(
    state: State<'_, AppState>,
    input: SaveRoutineInput,
) -> Result<Routine, String> {
    let next_run = if input.enabled {
        scheduler::compute_next_run(&input.schedule_type, &input.schedule_value, Utc::now())?
    } else {
        // Still validate schedule syntax even when disabled
        let _ = scheduler::compute_next_run(&input.schedule_type, &input.schedule_value, Utc::now())?;
        None
    };
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::save_routine(&conn, input, next_run)
}

#[tauri::command]
pub fn delete_routine(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::delete_routine(&conn, &id)
}

#[tauri::command]
pub fn toggle_routine(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> Result<Routine, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    let existing = db::get_routine(&conn, &id)?.ok_or_else(|| "Routine not found".to_string())?;
    let next_run = if enabled {
        scheduler::compute_next_run(&existing.schedule_type, &existing.schedule_value, Utc::now())?
    } else {
        None
    };
    db::toggle_routine(&conn, &id, enabled, next_run.as_deref())
}

#[tauri::command]
pub async fn run_routine_now(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    let routine = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::get_routine(&conn, &id)?.ok_or_else(|| "Routine not found".to_string())?
    };
    scheduler::execute_routine_now(app, routine).await;
    Ok(())
}

#[tauri::command]
pub fn get_routine_runs(
    state: State<'_, AppState>,
    routine_id: Option<String>,
) -> Result<Vec<RoutineRun>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_routine_runs(&conn, routine_id.as_deref(), 50)
}

#[tauri::command]
pub fn save_settings(state: State<'_, AppState>, settings: AppSettings) -> Result<AppSettings, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::save_settings(&conn, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub async fn check_for_updates(state: State<'_, AppState>) -> Result<UpdateInfo, String> {
    let repo = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::get_settings(&conn, &state.app_data_dir)?.update_repo
    };
    updater::check_for_updates(&state.http, &repo).await
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    download_url: String,
    asset_name: String,
    expected_digest: Option<String>,
) -> Result<(), String> {
    updater::download_and_install_update(
        app,
        &state.http,
        download_url,
        asset_name,
        expected_digest,
    )
    .await
}

#[tauri::command]
pub async fn check_agy_cli(state: State<'_, AppState>) -> Result<AgyCliStatus, String> {
    let binary = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::get_settings(&conn, &state.app_data_dir)?.agy_binary_path
    };
    Ok(agy::check_agy_cli(&binary).await)
}

#[tauri::command]
pub fn list_bots(state: State<'_, AppState>) -> Result<Vec<Bot>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_bots(&conn)
}

#[tauri::command]
pub fn get_todos(state: State<'_, AppState>, bot_id: String) -> Result<Vec<BotTodo>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_todos(&conn, &bot_id)
}

#[tauri::command]
pub fn get_all_todos(state: State<'_, AppState>) -> Result<Vec<BotTodo>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_all_todos(&conn)
}

#[tauri::command]
pub fn save_todos(
    app: AppHandle,
    state: State<'_, AppState>,
    bot_id: String,
    todos: Vec<TodoInput>,
) -> Result<Vec<BotTodo>, String> {
    let updated = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::replace_todos(&conn, &bot_id, &todos)?
    };
    let _ = app.emit(
        "bot:todos_updated",
        serde_json::json!({ "botId": bot_id, "todos": updated }),
    );
    Ok(updated)
}

#[tauri::command]
pub fn clear_todos(
    app: AppHandle,
    state: State<'_, AppState>,
    bot_id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::clear_todos(&conn, &bot_id)?;
    }
    let _ = app.emit(
        "bot:todos_updated",
        serde_json::json!({ "botId": bot_id, "todos": [] }),
    );
    Ok(())
}

#[tauri::command]
pub fn get_team_events(state: State<'_, AppState>) -> Result<Vec<TeamEvent>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_team_events(&conn, 100)
}

#[tauri::command]
pub fn get_session_metrics(state: State<'_, AppState>) -> Result<SessionMetrics, String> {
    let metrics = state
        .session_metrics
        .lock()
        .map_err(|_| "Metrics lock error".to_string())?;
    Ok(metrics.clone())
}

#[tauri::command]
pub async fn get_agy_usage(state: State<'_, AppState>) -> Result<AgyUsageReport, String> {
    let binary = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::get_settings(&conn, &state.app_data_dir)?.agy_binary_path
    };
    Ok(agy::fetch_agy_usage(&binary).await)
}

#[tauri::command]
pub fn read_workspace_file_preview(
    state: State<'_, AppState>,
    bot_id: String,
    relative_path: String,
) -> Result<WorkspaceFilePreview, String> {
    let ws = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        let bot = db::get_bot(&conn, &bot_id)?.ok_or_else(|| "Bot not found".to_string())?;
        PathBuf::from(bot.workspace_dir)
    };
    tools::read_workspace_file_preview(&ws, &relative_path)
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let clean = url.trim();
    if !(clean.starts_with("http://") || clean.starts_with("https://")) {
        return Err("Only http:// and https:// URLs are allowed".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", clean])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed opening browser: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_custom_commands(state: State<'_, AppState>) -> Result<Vec<CustomCommand>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_custom_commands(&conn)
}

#[tauri::command]
pub fn save_custom_command(
    state: State<'_, AppState>,
    input: SaveCustomCommandInput,
) -> Result<CustomCommand, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::save_custom_command(&conn, input)
}

#[tauri::command]
pub fn delete_custom_command(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::delete_custom_command(&conn, &id)
}

#[tauri::command]
pub fn get_plugins(state: State<'_, AppState>) -> Result<Vec<PluginConfig>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::list_plugins(&conn)
}

#[tauri::command]
pub fn save_plugin(
    state: State<'_, AppState>,
    input: SavePluginInput,
) -> Result<PluginConfig, String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::save_plugin(&conn, input)
}

#[tauri::command]
pub fn delete_plugin(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::delete_plugin(&conn, &id)
}

#[tauri::command]
pub async fn test_plugin(
    state: State<'_, AppState>,
    plugin_id: String,
) -> Result<PluginTestResult, String> {
    plugins::test_plugin_connection(&state, &plugin_id).await
}

#[tauri::command]
pub async fn start_google_oauth(
    state: State<'_, AppState>,
    plugin_id: String,
    client_id: String,
    client_secret: String,
) -> Result<PluginConfig, String> {
    plugins::start_google_oauth(&state, &plugin_id, &client_id, &client_secret).await
}

#[tauri::command]
pub async fn import_gh_cli_token() -> Result<String, String> {
    plugins::import_gh_cli_token().await
}

#[tauri::command]
pub async fn preview_browser_navigate(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<String, String> {
    browser::navigate(app, &state, url, x, y, width, height).await
}

#[tauri::command]
pub async fn preview_browser_set_bounds(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    browser::set_bounds(&app, x, y, width, height)
}

#[tauri::command]
pub async fn preview_browser_hide(app: AppHandle) -> Result<(), String> {
    browser::hide(&app)
}

#[tauri::command]
pub async fn preview_browser_show(app: AppHandle) -> Result<(), String> {
    browser::show(&app)
}

#[tauri::command]
pub async fn preview_browser_back(app: AppHandle) -> Result<(), String> {
    browser::go_back(&app)
}

#[tauri::command]
pub async fn preview_browser_forward(app: AppHandle) -> Result<(), String> {
    browser::go_forward(&app)
}

#[tauri::command]
pub async fn preview_browser_reload(app: AppHandle) -> Result<(), String> {
    browser::reload(&app)
}
