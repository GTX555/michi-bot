use std::future::Future;
use std::pin::Pin;
use std::time::Instant;

use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Emitter};
use tokio::sync::{mpsc, oneshot, watch};
use uuid::Uuid;

use crate::agy;
use crate::db;
use crate::llm::{self, LlmMessage, LlmStreamEvent, LlmToolCall};
use crate::models::{
    AppSettings, ApprovalDecision, Bot, BotMemory, ChatMessage, PendingApproval, ProviderConfig,
    ToolExecutionRecord,
};
use crate::state::{AppState, PendingApprovalEntry};
use crate::tools;

pub const MAX_DELEGATION_DEPTH: u8 = 4;

#[derive(Debug, Clone, Default)]
pub struct DelegationContext {
    pub depth: u8,
    pub call_chain: Vec<String>,
    pub sender_bot_id: Option<String>,
    pub sender_bot_name: Option<String>,
}

impl DelegationContext {
    pub fn root() -> Self {
        Self::default()
    }

    pub fn child(&self, caller_id: String, caller_name: String) -> Self {
        let mut chain = self.call_chain.clone();
        if !chain.contains(&caller_id) {
            chain.push(caller_id.clone());
        }
        Self {
            depth: self.depth + 1,
            call_chain: chain,
            sender_bot_id: Some(caller_id),
            sender_bot_name: Some(caller_name),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InlineToolTrace {
    pub id: String,
    pub tool_name: String,
    pub arguments_json: String,
    pub output: String,
    pub status: String,
    pub duration_ms: i64,
}

enum ResolvedEngine {
    Api {
        provider: ProviderConfig,
        model: String,
    },
    Agy {
        binary_path: String,
        model: Option<String>,
        effort: Option<String>,
        permission_mode: String,
    },
}

fn resolve_engine(state: &AppState, bot: &Bot) -> Result<ResolvedEngine, String> {
    let (settings, providers) = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        (
            db::get_settings(&conn, &state.app_data_dir)?,
            db::list_providers(&conn)?,
        )
    };

    let use_agy = bot.provider_id.as_deref() == Some("agy-cli")
        || (bot.provider_id.is_none() && settings.engine_mode == "agy");

    if use_agy {
        let model = bot
            .model
            .as_deref()
            .filter(|m| !m.trim().is_empty())
            .or_else(|| settings.agy_default_model.as_deref().filter(|m| !m.trim().is_empty()))
            .map(String::from);

        return Ok(ResolvedEngine::Agy {
            binary_path: settings.agy_binary_path,
            model,
            effort: settings.agy_effort,
            permission_mode: settings.agy_permission_mode,
        });
    }

    let chosen_provider = bot
        .provider_id
        .as_ref()
        .and_then(|pid| providers.iter().find(|p| &p.id == pid && p.enabled))
        .or_else(|| {
            settings
                .default_provider_id
                .as_ref()
                .and_then(|pid| providers.iter().find(|p| &p.id == pid && p.enabled))
        })
        .or_else(|| {
            providers
                .iter()
                .find(|p| p.enabled && !p.api_key.trim().is_empty())
        })
        .or_else(|| {
            providers
                .iter()
                .find(|p| p.enabled && (p.kind == "ollama" || p.kind == "lmstudio"))
        })
        .cloned()
        .ok_or_else(|| {
            "No LLM provider configured yet. Open API Providers to add a key, or switch to AGY CLI Mode in Settings."
                .to_string()
        })?;

    if chosen_provider.api_key.trim().is_empty()
        && !matches!(chosen_provider.kind.as_str(), "ollama" | "lmstudio" | "custom")
    {
        return Err(format!(
            "{} has no API key configured yet. Open API Providers to enter your key, or switch to AGY CLI Mode.",
            chosen_provider.name
        ));
    }

    let chosen_model = bot
        .model
        .as_deref()
        .filter(|m| !m.trim().is_empty())
        .or_else(|| {
            if bot.provider_id.is_none() {
                settings
                    .default_model
                    .as_deref()
                    .filter(|m| !m.trim().is_empty())
            } else {
                None
            }
        })
        .or_else(|| {
            if !chosen_provider.default_model.trim().is_empty() {
                Some(chosen_provider.default_model.as_str())
            } else {
                chosen_provider.models.first().map(|s| s.as_str())
            }
        })
        .unwrap_or("gpt-4.1")
        .to_string();

    Ok(ResolvedEngine::Api {
        provider: chosen_provider,
        model: chosen_model,
    })
}

fn emit_bot_status(app: &AppHandle, state: &AppState, bot_id: &str, status: &str) {
    if let Ok(conn) = state.db.lock() {
        let _ = db::set_bot_status(&conn, bot_id, status);
    }
    let _ = app.emit(
        "bot:status",
        json!({
            "botId": bot_id,
            "status": status
        }),
    );
}

fn format_team_roster(bots: &[Bot], self_id: &str) -> String {
    if bots.is_empty() {
        return "(none)".into();
    }
    bots.iter()
        .map(|b| {
            let tag = if b.id == self_id { " (you)" } else { "" };
            format!("- {}{}: {} [status: {}]", b.name, tag, b.role, b.status)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub async fn run_bot_turn(
    app: AppHandle,
    state: &AppState,
    bot_id: String,
    user_text: String,
    routine_id: Option<String>,
) -> Result<ChatMessage, String> {
    run_bot_turn_internal(app, state, bot_id, user_text, routine_id, DelegationContext::root()).await
}

pub fn run_bot_turn_delegated<'a>(
    app: AppHandle,
    state: &'a AppState,
    bot_id: String,
    user_text: String,
    routine_id: Option<String>,
    delegation: DelegationContext,
) -> Pin<Box<dyn Future<Output = Result<ChatMessage, String>> + Send + 'a>> {
    Box::pin(run_bot_turn_internal(
        app, state, bot_id, user_text, routine_id, delegation,
    ))
}

async fn run_bot_turn_internal(
    app: AppHandle,
    state: &AppState,
    bot_id: String,
    user_text: String,
    routine_id: Option<String>,
    delegation: DelegationContext,
) -> Result<ChatMessage, String> {
    if delegation.depth > MAX_DELEGATION_DEPTH {
        return Err(format!(
            "Maximum bot-to-bot delegation depth ({MAX_DELEGATION_DEPTH}) reached"
        ));
    }
    if delegation.call_chain.contains(&bot_id) {
        return Err("Deadlock prevented: target bot is already waiting on this delegation chain".into());
    }

    let (bot, history, memories, team_bots, settings) = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        let bot = db::get_bot(&conn, &bot_id)?
            .ok_or_else(|| format!("Bot '{bot_id}' not found"))?;
        let history = db::list_messages(&conn, &bot_id, 30)?;
        let memories = db::list_memories(&conn, &bot_id)?;
        let team_bots = db::list_bots(&conn)?;
        let settings = db::get_settings(&conn, &state.app_data_dir)?;
        (bot, history, memories, team_bots, settings)
    };

    let engine = resolve_engine(state, &bot)?;

    // Register cancellation channel
    let (cancel_tx, cancel_rx) = watch::channel(false);
    {
        let mut runs = state.active_runs.lock().map_err(|_| "Runs lock error".to_string())?;
        if runs.contains_key(&bot_id) {
            return Err("This bot is already running a task. Stop it first or wait for completion.".into());
        }
        runs.insert(bot_id.clone(), cancel_tx);
    }

    // Persist incoming user or delegated teammate message
    let user_msg = ChatMessage {
        id: Uuid::new_v4().to_string(),
        bot_id: bot_id.clone(),
        role: "user".into(),
        content: user_text.clone(),
        reasoning: None,
        tool_calls_json: None,
        created_at: db::now_iso(),
        routine_id: routine_id.clone(),
        sender_bot_id: delegation.sender_bot_id.clone(),
        sender_bot_name: delegation.sender_bot_name.clone(),
    };
    {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::insert_message(&conn, &user_msg)?;
    }
    let _ = app.emit("chat:message_added", &user_msg);

    emit_bot_status(&app, state, &bot_id, "thinking");

    let result = match engine {
        ResolvedEngine::Api { provider, model } => {
            execute_api_loop(
                &app,
                state,
                &bot,
                &provider,
                &model,
                history,
                &user_text,
                &memories,
                &team_bots,
                routine_id,
                &delegation,
                cancel_rx,
            )
            .await
        }
        ResolvedEngine::Agy {
            binary_path,
            model,
            effort,
            permission_mode,
        } => {
            execute_agy_loop(
                &app,
                state,
                &bot,
                &settings,
                &binary_path,
                model.as_deref(),
                effort.as_deref(),
                &permission_mode,
                &user_text,
                &memories,
                &team_bots,
                routine_id,
                &delegation,
                cancel_rx,
            )
            .await
        }
    };

    if let Ok(mut runs) = state.active_runs.lock() {
        runs.remove(&bot_id);
    }
    emit_bot_status(&app, state, &bot_id, "idle");

    result
}

fn build_system_prompt(bot: &Bot, memories: &[BotMemory], team_bots: &[Bot]) -> String {
    let mut sys = bot.system_prompt.clone();
    sys.push_str(&format!(
        "\n\n[Environment]\nCurrent local time: {}\nYour sandboxed workspace directory: {}\nBot name: {} ({})",
        Local::now().format("%Y-%m-%d %H:%M:%S"),
        bot.workspace_dir,
        bot.name,
        bot.role
    ));
    sys.push_str(&format!(
        "\n\n[Team Roster]\n{}\nYou can collaborate with teammates using `list_bots`, `create_bot`, `message_bot`, and `read_bot_chat` when enabled.",
        format_team_roster(team_bots, &bot.id)
    ));
    if !memories.is_empty() {
        sys.push_str("\n\n[Persistent Bot Memory]");
        for mem in memories {
            sys.push_str(&format!("\n- {}: {}", mem.key, mem.content));
        }
    }
    sys
}

#[allow(clippy::too_many_arguments)]
async fn execute_api_loop(
    app: &AppHandle,
    state: &AppState,
    bot: &Bot,
    provider: &ProviderConfig,
    model: &str,
    history: Vec<ChatMessage>,
    user_text: &str,
    memories: &[BotMemory],
    team_bots: &[Bot],
    routine_id: Option<String>,
    delegation: &DelegationContext,
    cancel_rx: watch::Receiver<bool>,
) -> Result<ChatMessage, String> {
    let assistant_msg_id = Uuid::new_v4().to_string();
    let tool_specs = tools::get_tool_specs(&bot.enabled_tools);
    let sys = build_system_prompt(bot, memories, team_bots);

    let mut llm_messages: Vec<LlmMessage> = history
        .into_iter()
        .filter(|m| m.role == "user" || m.role == "assistant")
        .map(|m| LlmMessage {
            role: m.role,
            content: if let Some(sender) = &m.sender_bot_name {
                format!("[Message from teammate {sender}]: {}", m.content)
            } else {
                m.content
            },
            tool_calls: Vec::new(),
            tool_call_id: None,
            tool_name: None,
        })
        .collect();

    let incoming_prompt = if let Some(sender) = &delegation.sender_bot_name {
        format!("[Message from teammate {sender}]: {user_text}")
    } else {
        user_text.to_string()
    };

    llm_messages.push(LlmMessage {
        role: "user".into(),
        content: incoming_prompt,
        tool_calls: Vec::new(),
        tool_call_id: None,
        tool_name: None,
    });

    let mut full_content = String::new();
    let mut full_reasoning = String::new();
    let mut tool_traces: Vec<InlineToolTrace> = Vec::new();
    let max_steps = bot.max_steps.clamp(1, 30);

    for step in 0..max_steps {
        if *cancel_rx.borrow() {
            break;
        }
        emit_bot_status(app, state, &bot.id, "thinking");

        let (tx, mut rx) = mpsc::unbounded_channel();
        let http = state.http.clone();
        let prov = provider.clone();
        let mdl = model.to_string();
        let sys_clone = sys.clone();
        let msgs_clone = llm_messages.clone();
        let specs_clone = tool_specs.clone();
        let temp = bot.temperature;
        let cancel_clone = cancel_rx.clone();

        let stream_handle = tokio::spawn(async move {
            llm::stream_chat(
                &http,
                &prov,
                &mdl,
                &sys_clone,
                &msgs_clone,
                &specs_clone,
                temp,
                tx,
                cancel_clone,
            )
            .await
        });

        let mut step_text = String::new();
        let mut step_tool_calls: Vec<LlmToolCall> = Vec::new();

        while let Some(ev) = rx.recv().await {
            match ev {
                LlmStreamEvent::Token(tok) => {
                    if step > 0
                        && step_text.is_empty()
                        && !full_content.is_empty()
                        && !full_content.ends_with('\n')
                    {
                        full_content.push_str("\n\n");
                        let _ = app.emit(
                            "chat:token",
                            json!({ "botId": bot.id, "messageId": assistant_msg_id, "token": "\n\n" }),
                        );
                    }
                    step_text.push_str(&tok);
                    full_content.push_str(&tok);
                    let _ = app.emit(
                        "chat:token",
                        json!({ "botId": bot.id, "messageId": assistant_msg_id, "token": tok }),
                    );
                }
                LlmStreamEvent::Reasoning(r) => {
                    full_reasoning.push_str(&r);
                    let _ = app.emit(
                        "chat:reasoning",
                        json!({ "botId": bot.id, "messageId": assistant_msg_id, "token": r }),
                    );
                }
                LlmStreamEvent::ToolCall(tc) => {
                    step_tool_calls.push(tc);
                }
                LlmStreamEvent::Done => {}
            }
        }

        let stream_res = stream_handle
            .await
            .map_err(|e| format!("Stream task panicked: {e}"))?;

        if let Err(err) = stream_res {
            if *cancel_rx.borrow() {
                if full_content.is_empty() {
                    full_content = "_Stopped by user._".into();
                }
                break;
            }
            let _ = app.emit("chat:error", json!({ "botId": bot.id, "error": err }));
            return Err(err);
        }

        if step_tool_calls.is_empty() {
            break;
        }

        llm_messages.push(LlmMessage {
            role: "assistant".into(),
            content: step_text,
            tool_calls: step_tool_calls.clone(),
            tool_call_id: None,
            tool_name: None,
        });

        for tc in step_tool_calls {
            if *cancel_rx.borrow() {
                break;
            }
            let trace = run_tracked_tool(
                app,
                state,
                bot,
                &assistant_msg_id,
                &tc.name,
                &tc.arguments,
                delegation,
                &cancel_rx,
            )
            .await?;

            llm_messages.push(LlmMessage {
                role: "tool".into(),
                content: trace.output.clone(),
                tool_calls: Vec::new(),
                tool_call_id: Some(tc.id),
                tool_name: Some(tc.name),
            });
            tool_traces.push(trace);
        }
    }

    finalize_assistant_message(
        app,
        state,
        bot,
        assistant_msg_id,
        full_content,
        full_reasoning,
        tool_traces,
        routine_id,
    )
}

#[allow(clippy::too_many_arguments)]
async fn execute_agy_loop(
    app: &AppHandle,
    state: &AppState,
    bot: &Bot,
    _settings: &AppSettings,
    binary_path: &str,
    model: Option<&str>,
    effort: Option<&str>,
    permission_mode: &str,
    user_text: &str,
    memories: &[BotMemory],
    team_bots: &[Bot],
    routine_id: Option<String>,
    delegation: &DelegationContext,
    cancel_rx: watch::Receiver<bool>,
) -> Result<ChatMessage, String> {
    let assistant_msg_id = Uuid::new_v4().to_string();
    let mut conv_id = bot.agy_conversation_id.clone();

    let incoming = if let Some(sender) = &delegation.sender_bot_name {
        format!("[Message from teammate {sender}]: {user_text}")
    } else {
        user_text.to_string()
    };

    let mut current_prompt = if conv_id.is_none() {
        build_agy_initial_prompt(bot, memories, team_bots, &incoming)
    } else {
        format!(
            "[Team Roster Snapshot]\n{}\n\n{}",
            format_team_roster(team_bots, &bot.id),
            incoming
        )
    };

    let mut full_content = String::new();
    let mut full_reasoning = String::new();
    let mut all_traces: Vec<InlineToolTrace> = Vec::new();
    let max_steps = bot.max_steps.clamp(1, 8);

    for step in 0..max_steps {
        if *cancel_rx.borrow() {
            break;
        }
        emit_bot_status(app, state, &bot.id, "thinking");

        let mut outcome = agy::run_agy_prompt(
            app,
            state,
            &bot.id,
            &assistant_msg_id,
            &bot.workspace_dir,
            binary_path,
            model,
            effort,
            permission_mode,
            conv_id.as_deref(),
            &current_prompt,
            true,
            cancel_rx.clone(),
        )
        .await;

        // If resuming a stale/expired AGY conversation ID fails on step 0, retry fresh
        if outcome.is_err() && step == 0 && conv_id.is_some() && !*cancel_rx.borrow() {
            conv_id = None;
            if let Ok(conn) = state.db.lock() {
                let _ = db::set_bot_agy_conversation_id(&conn, &bot.id, None);
            }
            let fresh_prompt = build_agy_initial_prompt(bot, memories, team_bots, &incoming);
            outcome = agy::run_agy_prompt(
                app,
                state,
                &bot.id,
                &assistant_msg_id,
                &bot.workspace_dir,
                binary_path,
                model,
                effort,
                permission_mode,
                None,
                &fresh_prompt,
                true,
                cancel_rx.clone(),
            )
            .await;
        }

        let res = match outcome {
            Ok(r) => r,
            Err(err) => {
                if *cancel_rx.borrow() {
                    if full_content.is_empty() {
                        full_content = "_Stopped by user._".into();
                    }
                    break;
                }
                let _ = app.emit("chat:error", json!({ "botId": bot.id, "error": err }));
                return Err(err);
            }
        };

        if let Some(new_cid) = res.conversation_id {
            conv_id = Some(new_cid.clone());
            if let Ok(conn) = state.db.lock() {
                let _ = db::set_bot_agy_conversation_id(&conn, &bot.id, Some(&new_cid));
            }
        }

        if !res.reasoning.is_empty() {
            full_reasoning.push_str(&res.reasoning);
        }
        all_traces.extend(res.traces);

        let (cleaned_text, actions) = agy::extract_michi_actions(&res.content);
        if !cleaned_text.is_empty() {
            if !full_content.is_empty() {
                full_content.push_str("\n\n");
            }
            full_content.push_str(&cleaned_text);
        }

        if actions.is_empty() {
            break;
        }

        let mut action_results = Vec::new();
        for action in actions {
            if *cancel_rx.borrow() {
                break;
            }
            let tool_name = action
                .get("tool")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let args = action.get("args").cloned().unwrap_or_else(|| json!({}));

            if !matches!(
                tool_name.as_str(),
                "list_bots"
                    | "create_bot"
                    | "message_bot"
                    | "read_bot_chat"
                    | "save_memory"
                    | "delete_memory"
            ) {
                continue;
            }

            if !bot.enabled_tools.iter().any(|t| t == &tool_name) {
                action_results.push(format!("[{tool_name}]: Tool is disabled on this bot."));
                continue;
            }

            let trace = run_tracked_tool(
                app,
                state,
                bot,
                &assistant_msg_id,
                &tool_name,
                &args,
                delegation,
                &cancel_rx,
            )
            .await?;

            action_results.push(format!("[{tool_name} ({})]:\n{}", trace.status, trace.output));
            all_traces.push(trace);
        }

        if action_results.is_empty() {
            break;
        }

        current_prompt = format!(
            "[Michi Action Results]\n{}\n\nContinue and give your final response to the user (or emit another michi-action block if needed).",
            action_results.join("\n\n")
        );
    }

    finalize_assistant_message(
        app,
        state,
        bot,
        assistant_msg_id,
        full_content,
        full_reasoning,
        all_traces,
        routine_id,
    )
}

fn build_agy_initial_prompt(
    bot: &Bot,
    memories: &[BotMemory],
    team_bots: &[Bot],
    incoming: &str,
) -> String {
    let mut prompt = format!(
        "You are {}, a teammate inside Michi Bot.\nRole: {}\nSystem Instructions:\n{}\n\n[Workspace]\nCurrent time: {}\nYour workspace directory: {}\n\n[Team Roster]\n{}",
        bot.name,
        bot.role,
        bot.system_prompt,
        Local::now().format("%Y-%m-%d %H:%M:%S"),
        bot.workspace_dir,
        format_team_roster(team_bots, &bot.id)
    );

    if !memories.is_empty() {
        prompt.push_str("\n\n[Persistent Memory]");
        for mem in memories {
            prompt.push_str(&format!("\n- {}: {}", mem.key, mem.content));
        }
    }

    let enabled_michi: Vec<&str> = [
        "list_bots",
        "create_bot",
        "message_bot",
        "read_bot_chat",
        "save_memory",
        "delete_memory",
    ]
    .into_iter()
    .filter(|t| bot.enabled_tools.iter().any(|x| x == t))
    .collect();

    if !enabled_michi.is_empty() {
        prompt.push_str("\n\n[Michi Bot Team & Memory Protocol]\nTo run Michi Bot team or memory actions, output a fenced block like:\n```michi-action\n{\"tool\":\"message_bot\",\"args\":{\"bot\":\"Name\",\"message\":\"Task\"}}\n```\nAvailable Michi actions:");
        if enabled_michi.contains(&"list_bots") {
            prompt.push_str("\n- list_bots: {}");
        }
        if enabled_michi.contains(&"create_bot") {
            prompt.push_str("\n- create_bot: {\"name\":\"...\",\"role\":\"...\",\"system_prompt\":\"...\",\"avatar\":\"classic|noir|shades|pixel|coder|boss|sketch|film\"}");
        }
        if enabled_michi.contains(&"message_bot") {
            prompt.push_str("\n- message_bot: {\"bot\":\"Exact Name or ID\",\"message\":\"...\"}");
        }
        if enabled_michi.contains(&"read_bot_chat") {
            prompt.push_str("\n- read_bot_chat: {\"bot\":\"Name or ID\",\"limit\":10}");
        }
        if enabled_michi.contains(&"save_memory") {
            prompt.push_str("\n- save_memory: {\"key\":\"...\",\"content\":\"...\"}");
        }
        if enabled_michi.contains(&"delete_memory") {
            prompt.push_str("\n- delete_memory: {\"key\":\"...\"}");
        }
    }

    prompt.push_str(&format!("\n\n[User Request]\n{incoming}"));
    prompt
}

#[allow(clippy::too_many_arguments)]
async fn run_tracked_tool(
    app: &AppHandle,
    state: &AppState,
    bot: &Bot,
    assistant_msg_id: &str,
    tool_name: &str,
    arguments: &serde_json::Value,
    delegation: &DelegationContext,
    cancel_rx: &watch::Receiver<bool>,
) -> Result<InlineToolTrace, String> {
    let exec_id = Uuid::new_v4().to_string();
    let args_json =
        serde_json::to_string_pretty(arguments).unwrap_or_else(|_| "{}".into());

    let rec = ToolExecutionRecord {
        id: exec_id.clone(),
        bot_id: bot.id.clone(),
        message_id: assistant_msg_id.to_string(),
        tool_name: tool_name.to_string(),
        arguments_json: args_json.clone(),
        output: String::new(),
        status: "running".into(),
        duration_ms: 0,
        created_at: db::now_iso(),
    };
    if let Ok(conn) = state.db.lock() {
        let _ = db::insert_tool_execution(&conn, &rec);
    }
    let _ = app.emit("chat:tool_start", &rec);

    let is_session_approved = state
        .session_approved_tools
        .lock()
        .map(|set| set.contains(&(bot.id.clone(), tool_name.to_string())))
        .unwrap_or(false);

    let needs_approval =
        tools::requires_approval(&bot.approval_mode, tool_name, is_session_approved);

    let mut approved = true;
    if needs_approval {
        emit_bot_status(app, state, &bot.id, "awaiting_approval");
        if let Ok(conn) = state.db.lock() {
            let _ = db::update_tool_execution(&conn, &exec_id, "pending_approval", "", 0);
        }

        let approval = PendingApproval {
            id: exec_id.clone(),
            bot_id: bot.id.clone(),
            bot_name: bot.name.clone(),
            tool_name: tool_name.to_string(),
            arguments_json: args_json.clone(),
            summary: tools::summarize_tool_call(tool_name, arguments),
            created_at: db::now_iso(),
        };
        let (resp_tx, resp_rx) = oneshot::channel();
        {
            let mut map = state
                .pending_approvals
                .lock()
                .map_err(|_| "Approval lock error".to_string())?;
            map.insert(
                exec_id.clone(),
                PendingApprovalEntry {
                    info: approval.clone(),
                    responder: resp_tx,
                },
            );
        }
        let _ = app.emit("chat:approval_required", &approval);
        send_notification_if_enabled(
            app,
            state,
            &format!("{} needs approval", bot.name),
            &approval.summary,
        );

        let mut cancel_wait = cancel_rx.clone();
        let decision = tokio::select! {
            res = resp_rx => res.unwrap_or(ApprovalDecision::Reject),
            _ = cancel_wait.changed() => ApprovalDecision::Reject,
        };

        if let Ok(mut map) = state.pending_approvals.lock() {
            map.remove(&exec_id);
        }

        match decision {
            ApprovalDecision::Approve => approved = true,
            ApprovalDecision::ApproveSession => {
                if let Ok(mut set) = state.session_approved_tools.lock() {
                    set.insert((bot.id.clone(), tool_name.to_string()));
                }
                approved = true;
            }
            ApprovalDecision::Reject => approved = false,
        }
    }

    let started = Instant::now();
    let (status_str, output_str) = if !approved {
        (
            "rejected".to_string(),
            "Action was rejected by the user.".to_string(),
        )
    } else {
        emit_bot_status(app, state, &bot.id, "running");
        match tools::execute_tool(
            app,
            state,
            &bot.id,
            &bot.workspace_dir,
            tool_name,
            arguments,
            delegation,
        )
        .await
        {
            Ok(out) => ("completed".to_string(), out),
            Err(err) => ("error".to_string(), format!("Error: {err}")),
        }
    };

    let duration_ms = started.elapsed().as_millis() as i64;
    if let Ok(conn) = state.db.lock() {
        let _ = db::update_tool_execution(&conn, &exec_id, &status_str, &output_str, duration_ms);
    }

    let trace = InlineToolTrace {
        id: exec_id,
        tool_name: tool_name.to_string(),
        arguments_json: args_json,
        output: output_str,
        status: status_str,
        duration_ms,
    };
    let _ = app.emit(
        "chat:tool_result",
        json!({
            "botId": bot.id,
            "messageId": assistant_msg_id,
            "trace": trace
        }),
    );

    Ok(trace)
}

#[allow(clippy::too_many_arguments)]
fn finalize_assistant_message(
    app: &AppHandle,
    state: &AppState,
    bot: &Bot,
    assistant_msg_id: String,
    mut full_content: String,
    full_reasoning: String,
    tool_traces: Vec<InlineToolTrace>,
    routine_id: Option<String>,
) -> Result<ChatMessage, String> {
    if full_content.trim().is_empty() && !tool_traces.is_empty() {
        full_content = "Completed the requested actions.".into();
    }

    let tool_calls_json = if tool_traces.is_empty() {
        None
    } else {
        serde_json::to_string(&tool_traces).ok()
    };

    let final_msg = ChatMessage {
        id: assistant_msg_id,
        bot_id: bot.id.clone(),
        role: "assistant".into(),
        content: full_content,
        reasoning: if full_reasoning.trim().is_empty() {
            None
        } else {
            Some(full_reasoning)
        },
        tool_calls_json,
        created_at: db::now_iso(),
        routine_id,
        sender_bot_id: None,
        sender_bot_name: None,
    };

    {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::insert_message(&conn, &final_msg)?;
    }

    let _ = app.emit("chat:done", &final_msg);
    Ok(final_msg)
}

pub fn send_notification_if_enabled(
    app: &AppHandle,
    state: &AppState,
    title: &str,
    body: &str,
) {
    let enabled = state
        .db
        .lock()
        .ok()
        .and_then(|conn| db::get_settings(&conn, &state.app_data_dir).ok())
        .map(|s| s.notifications_enabled)
        .unwrap_or(false);

    if enabled {
        use tauri_plugin_notification::NotificationExt;
        let _ = app.notification().builder().title(title).body(body).show();
    }
}
