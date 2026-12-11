use std::time::Instant;

use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Emitter};
use tokio::sync::{mpsc, oneshot, watch};
use uuid::Uuid;

use crate::db;
use crate::llm::{self, LlmMessage, LlmStreamEvent, LlmToolCall};
use crate::models::{
    ApprovalDecision, Bot, ChatMessage, PendingApproval, ProviderConfig, ToolExecutionRecord,
};
use crate::state::{AppState, PendingApprovalEntry};
use crate::tools;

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

fn resolve_provider_and_model(
    state: &AppState,
    bot: &Bot,
) -> Result<(ProviderConfig, String), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    let settings = db::get_settings(&conn, &state.app_data_dir)?;
    let providers = db::list_providers(&conn)?;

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
            "No LLM provider configured yet. Open API Providers in the sidebar to add an API key or connect Ollama."
                .to_string()
        })?;

    if chosen_provider.api_key.trim().is_empty()
        && !matches!(chosen_provider.kind.as_str(), "ollama" | "lmstudio" | "custom")
    {
        return Err(format!(
            "{} has no API key configured yet. Open API Providers to enter your key.",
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

    Ok((chosen_provider, chosen_model))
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

pub async fn run_bot_turn(
    app: AppHandle,
    state: &AppState,
    bot_id: String,
    user_text: String,
    routine_id: Option<String>,
) -> Result<ChatMessage, String> {
    let (bot, history, memories) = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        let bot = db::get_bot(&conn, &bot_id)?
            .ok_or_else(|| format!("Bot '{bot_id}' not found"))?;
        let history = db::list_messages(&conn, &bot_id, 30)?;
        let memories = db::list_memories(&conn, &bot_id)?;
        (bot, history, memories)
    };

    let (provider, model) = match resolve_provider_and_model(state, &bot) {
        Ok(pair) => pair,
        Err(err) => {
            // Still persist user prompt so it isn't lost, then return clear error
            return Err(err);
        }
    };

    // Register cancellation channel
    let (cancel_tx, cancel_rx) = watch::channel(false);
    {
        let mut runs = state.active_runs.lock().map_err(|_| "Runs lock error".to_string())?;
        if runs.contains_key(&bot_id) {
            return Err("This bot is already running a task. Stop it first or wait for completion.".into());
        }
        runs.insert(bot_id.clone(), cancel_tx);
    }

    // Persist user message
    let user_msg = ChatMessage {
        id: Uuid::new_v4().to_string(),
        bot_id: bot_id.clone(),
        role: "user".into(),
        content: user_text.clone(),
        reasoning: None,
        tool_calls_json: None,
        created_at: db::now_iso(),
        routine_id: routine_id.clone(),
    };
    {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::insert_message(&conn, &user_msg)?;
    }
    let _ = app.emit("chat:message_added", &user_msg);

    emit_bot_status(&app, state, &bot_id, "thinking");

    let result = execute_agent_loop(
        &app,
        state,
        &bot,
        &provider,
        &model,
        history,
        &user_text,
        &memories,
        routine_id,
        cancel_rx,
    )
    .await;

    // Cleanup active run and reset status
    if let Ok(mut runs) = state.active_runs.lock() {
        runs.remove(&bot_id);
    }
    emit_bot_status(&app, state, &bot_id, "idle");

    result
}

#[allow(clippy::too_many_arguments)]
async fn execute_agent_loop(
    app: &AppHandle,
    state: &AppState,
    bot: &Bot,
    provider: &ProviderConfig,
    model: &str,
    history: Vec<ChatMessage>,
    user_text: &str,
    memories: &[crate::models::BotMemory],
    routine_id: Option<String>,
    cancel_rx: watch::Receiver<bool>,
) -> Result<ChatMessage, String> {
    let assistant_msg_id = Uuid::new_v4().to_string();
    let tool_specs = tools::get_tool_specs(&bot.enabled_tools);

    let mut sys = bot.system_prompt.clone();
    sys.push_str(&format!(
        "\n\n[Environment]\nCurrent local time: {}\nYour sandboxed workspace directory: {}\nBot name: {} ({})",
        Local::now().format("%Y-%m-%d %H:%M:%S"),
        bot.workspace_dir,
        bot.name,
        bot.role
    ));
    if !memories.is_empty() {
        sys.push_str("\n\n[Persistent Bot Memory]");
        for mem in memories {
            sys.push_str(&format!("\n- {}: {}", mem.key, mem.content));
        }
    }

    let mut llm_messages: Vec<LlmMessage> = history
        .into_iter()
        .filter(|m| m.role == "user" || m.role == "assistant")
        .map(|m| LlmMessage {
            role: m.role,
            content: m.content,
            tool_calls: Vec::new(),
            tool_call_id: None,
            tool_name: None,
        })
        .collect();

    llm_messages.push(LlmMessage {
        role: "user".into(),
        content: user_text.to_string(),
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
                    if step > 0 && step_text.is_empty() && !full_content.is_empty() && !full_content.ends_with('\n') {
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
            let _ = app.emit(
                "chat:error",
                json!({ "botId": bot.id, "error": err }),
            );
            return Err(err);
        }

        if step_tool_calls.is_empty() {
            break;
        }

        // Record assistant turn with tool calls in conversation context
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
            let exec_id = Uuid::new_v4().to_string();
            let args_json =
                serde_json::to_string_pretty(&tc.arguments).unwrap_or_else(|_| "{}".into());

            let rec = ToolExecutionRecord {
                id: exec_id.clone(),
                bot_id: bot.id.clone(),
                message_id: assistant_msg_id.clone(),
                tool_name: tc.name.clone(),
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
                .map(|set| set.contains(&(bot.id.clone(), tc.name.clone())))
                .unwrap_or(false);

            let needs_approval =
                tools::requires_approval(&bot.approval_mode, &tc.name, is_session_approved);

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
                    tool_name: tc.name.clone(),
                    arguments_json: args_json.clone(),
                    summary: tools::summarize_tool_call(&tc.name, &tc.arguments),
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
                            set.insert((bot.id.clone(), tc.name.clone()));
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
                    &tc.name,
                    &tc.arguments,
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
                id: exec_id.clone(),
                tool_name: tc.name.clone(),
                arguments_json: args_json,
                output: output_str.clone(),
                status: status_str.clone(),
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
            tool_traces.push(trace);

            llm_messages.push(LlmMessage {
                role: "tool".into(),
                content: output_str,
                tool_calls: Vec::new(),
                tool_call_id: Some(tc.id),
                tool_name: Some(tc.name),
            });
        }
    }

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
