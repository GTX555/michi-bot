use std::collections::HashMap;
use std::fs;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::time::{Duration, Instant, SystemTime};

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Emitter};
use tokio::sync::{mpsc, oneshot, watch};
use uuid::Uuid;

use crate::agy;
use crate::db;
use crate::llm::{self, LlmAttachment, LlmMessage, LlmStreamEvent, LlmToolCall};
use crate::models::{
    AppSettings, ApprovalDecision, AttachmentUpload, Bot, BotContextStats, BotMemory, BotTodo,
    ChatMessage, PendingApproval, PluginConfig, ProducedFile, ProviderConfig, StoredAttachment,
    ToolExecutionRecord,
};
use crate::plugins;
use crate::pricing;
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
        effort: Option<String>,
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

    let effective_effort = bot
        .reasoning_effort
        .clone()
        .or_else(|| settings.agy_effort.clone());

    let use_agy = bot.provider_id.as_deref() == Some("agy-cli")
        || (bot.provider_id.is_none() && settings.engine_mode == "agy");

    if use_agy {
        let model = bot
            .model
            .as_deref()
            .filter(|m| !m.trim().is_empty())
            .or_else(|| {
                settings
                    .agy_default_model
                    .as_deref()
                    .filter(|m| !m.trim().is_empty())
            })
            .map(String::from);

        return Ok(ResolvedEngine::Agy {
            binary_path: settings.agy_binary_path,
            model,
            effort: effective_effort,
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
        effort: effective_effort,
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

fn format_todos_section(todos: &[BotTodo]) -> String {
    if todos.is_empty() {
        return String::new();
    }
    let lines: Vec<String> = todos
        .iter()
        .map(|t| format!("- [{}] {}", t.status, t.title))
        .collect();
    format!("\n\n[Current To-Do Goals]\n{}", lines.join("\n"))
}

fn infer_file_kind(rel_path: &str) -> &'static str {
    let ext = Path::new(rel_path)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "html" | "htm" => "html",
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "ico" => "image",
        "md" | "mdx" | "markdown" => "markdown",
        "pdf" => "pdf",
        "ts" | "tsx" | "js" | "jsx" | "rs" | "py" | "css" | "json" | "toml" | "yaml" | "yml"
        | "sh" | "ps1" | "sql" | "xml" => "code",
        _ => "file",
    }
}

type WorkspaceSnapshot = HashMap<String, (u64, Option<SystemTime>)>;

fn walk_snapshot(root: &Path, dir: &Path, depth: usize, out: &mut WorkspaceSnapshot) {
    if depth > 3 || out.len() >= 400 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if depth == 0 && name == "attachments" {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_dir() {
            walk_snapshot(root, &p, depth + 1, out);
        } else if meta.is_file() {
            if let Ok(rel) = p.strip_prefix(root) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                out.insert(rel_str, (meta.len(), meta.modified().ok()));
            }
        }
    }
}

fn snapshot_workspace_files(workspace_dir: &str) -> WorkspaceSnapshot {
    let root = PathBuf::from(workspace_dir);
    let mut map = HashMap::new();
    if let Ok(canon) = fs::canonicalize(&root) {
        walk_snapshot(&canon, &canon, 0, &mut map);
    } else if root.is_dir() {
        walk_snapshot(&root, &root, 0, &mut map);
    }
    map
}

fn collect_produced_files(
    workspace_dir: &str,
    before: &WorkspaceSnapshot,
    traces: &[InlineToolTrace],
) -> Vec<ProducedFile> {
    let after = snapshot_workspace_files(workspace_dir);
    let mut found: HashMap<String, ProducedFile> = HashMap::new();

    for (rel, (size, mtime)) in &after {
        let changed = match before.get(rel) {
            None => true,
            Some((prev_size, prev_mtime)) => prev_size != size || prev_mtime != mtime,
        };
        if changed {
            let name = Path::new(rel)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| rel.clone());
            found.insert(
                rel.clone(),
                ProducedFile {
                    relative_path: rel.clone(),
                    name,
                    size_bytes: *size,
                    kind: infer_file_kind(rel).into(),
                },
            );
        }
    }

    for tr in traces {
        if tr.tool_name == "write_file" && tr.status == "completed" {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&tr.arguments_json) {
                if let Some(rel) = val.get("path").and_then(|v| v.as_str()) {
                    let clean = rel.trim().replace('\\', "/");
                    if !clean.is_empty() && !found.contains_key(&clean) {
                        let size = after.get(&clean).map(|(s, _)| *s).unwrap_or(0);
                        let name = Path::new(&clean)
                            .file_name()
                            .map(|s| s.to_string_lossy().to_string())
                            .unwrap_or_else(|| clean.clone());
                        found.insert(
                            clean.clone(),
                            ProducedFile {
                                relative_path: clean.clone(),
                                name,
                                size_bytes: size,
                                kind: infer_file_kind(&clean).into(),
                            },
                        );
                    }
                }
            }
        }
    }

    let mut list: Vec<ProducedFile> = found.into_values().collect();
    list.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    list.truncate(20);
    list
}

fn persist_attachments(
    app: &AppHandle,
    bot_id: &str,
    workspace_dir: &str,
    uploads: &[AttachmentUpload],
) -> Result<(Vec<StoredAttachment>, Vec<LlmAttachment>, String), String> {
    if uploads.is_empty() {
        return Ok((Vec::new(), Vec::new(), String::new()));
    }

    let ws_root = PathBuf::from(workspace_dir);
    let att_dir = ws_root.join("attachments");
    fs::create_dir_all(&att_dir).map_err(|e| format!("Failed creating attachments dir: {e}"))?;

    let mut stored = Vec::new();
    let mut llm_images = Vec::new();
    let mut text_notes = Vec::new();

    for up in uploads {
        let clean_name: String = up
            .name
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        let short_id = &Uuid::new_v4().simple().to_string()[..8];
        let file_name = format!(
            "{short_id}-{}",
            if clean_name.is_empty() {
                "attachment.bin"
            } else {
                &clean_name
            }
        );
        let target = att_dir.join(&file_name);
        let rel_path = format!("attachments/{file_name}");

        let raw_b64 = up
            .data_base64
            .split_once("base64,")
            .map(|(_, b)| b)
            .unwrap_or(&up.data_base64)
            .trim();

        let bytes = if !raw_b64.is_empty() {
            BASE64_STANDARD
                .decode(raw_b64)
                .map_err(|e| format!("Invalid attachment base64 for '{}': {e}", up.name))?
        } else if let Some(txt) = &up.text_content {
            txt.as_bytes().to_vec()
        } else {
            Vec::new()
        };

        fs::write(&target, &bytes).map_err(|e| format!("Failed saving '{}': {e}", up.name))?;

        let size_bytes = bytes.len() as u64;
        stored.push(StoredAttachment {
            id: Uuid::new_v4().to_string(),
            name: up.name.clone(),
            mime_type: up.mime_type.clone(),
            is_image: up.is_image,
            size_bytes,
            relative_path: rel_path.clone(),
            saved_path: target.to_string_lossy().to_string(),
            thumbnail_data_url: up.thumbnail_data_url.clone(),
        });

        if up.is_image {
            let b64_for_llm = if !raw_b64.is_empty() {
                raw_b64.to_string()
            } else {
                BASE64_STANDARD.encode(&bytes)
            };
            llm_images.push(LlmAttachment {
                mime_type: up.mime_type.clone(),
                data_base64: b64_for_llm,
            });
            text_notes.push(format!(
                "[Attached image `{}` saved at `{}` ({} bytes)]",
                up.name, rel_path, size_bytes
            ));
        } else {
            let extracted = up.text_content.clone().unwrap_or_else(|| {
                let slice = if bytes.len() > 16 * 1024 {
                    &bytes[..16 * 1024]
                } else {
                    &bytes[..]
                };
                String::from_utf8_lossy(slice).to_string()
            });
            let capped: String = extracted.chars().take(16000).collect();
            text_notes.push(format!(
                "[Attached file `{}` saved at `{}` ({} bytes)]\n```\n{}\n```",
                up.name, rel_path, size_bytes, capped
            ));
        }
    }

    let _ = app.emit("bot:files_updated", json!({ "botId": bot_id }));
    Ok((stored, llm_images, text_notes.join("\n\n")))
}

pub async fn run_bot_turn(
    app: AppHandle,
    state: &AppState,
    bot_id: String,
    user_text: String,
    routine_id: Option<String>,
) -> Result<ChatMessage, String> {
    run_bot_turn_internal(
        app,
        state,
        bot_id,
        user_text,
        Vec::new(),
        routine_id,
        DelegationContext::root(),
    )
    .await
}

pub async fn run_bot_turn_with_attachments(
    app: AppHandle,
    state: &AppState,
    bot_id: String,
    user_text: String,
    attachments: Vec<AttachmentUpload>,
) -> Result<ChatMessage, String> {
    run_bot_turn_internal(
        app,
        state,
        bot_id,
        user_text,
        attachments,
        None,
        DelegationContext::root(),
    )
    .await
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
        app,
        state,
        bot_id,
        user_text,
        Vec::new(),
        routine_id,
        delegation,
    ))
}

async fn run_bot_turn_internal(
    app: AppHandle,
    state: &AppState,
    bot_id: String,
    user_text: String,
    attachments: Vec<AttachmentUpload>,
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

    let (bot, history, memories, todos, team_bots, settings, enabled_plugins) = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        let bot = db::get_bot(&conn, &bot_id)?
            .ok_or_else(|| format!("Bot '{bot_id}' not found"))?;
        let history = db::list_messages(&conn, &bot_id, 30)?;
        let memories = db::list_memories(&conn, &bot_id)?;
        let todos = db::list_todos(&conn, &bot_id)?;
        let team_bots = db::list_bots(&conn)?;
        let settings = db::get_settings(&conn, &state.app_data_dir)?;
        let enabled_plugins = db::list_enabled_plugins(&conn)?;
        (bot, history, memories, todos, team_bots, settings, enabled_plugins)
    };

    let engine = resolve_engine(state, &bot)?;
    let before_files = snapshot_workspace_files(&bot.workspace_dir);
    let (stored_attachments, llm_attachments, attachment_notes) =
        persist_attachments(&app, &bot_id, &bot.workspace_dir, &attachments)?;

    let attachments_json = if stored_attachments.is_empty() {
        None
    } else {
        serde_json::to_string(&stored_attachments).ok()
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

    let display_text = if user_text.trim().is_empty() && !stored_attachments.is_empty() {
        format!(
            "Sent {} attachment{}.",
            stored_attachments.len(),
            if stored_attachments.len() == 1 { "" } else { "s" }
        )
    } else {
        user_text.clone()
    };

    let effective_prompt_text = if attachment_notes.is_empty() {
        display_text.clone()
    } else {
        format!("{display_text}\n\n{attachment_notes}")
    };

    // Persist incoming user or delegated teammate message
    let user_msg = ChatMessage {
        id: Uuid::new_v4().to_string(),
        bot_id: bot_id.clone(),
        role: "user".into(),
        content: display_text.clone(),
        reasoning: None,
        tool_calls_json: None,
        created_at: db::now_iso(),
        routine_id: routine_id.clone(),
        sender_bot_id: delegation.sender_bot_id.clone(),
        sender_bot_name: delegation.sender_bot_name.clone(),
        attachments_json,
        model_used: None,
        provider_used: None,
        input_tokens: None,
        output_tokens: None,
        tokens_per_sec: None,
        cost_usd: None,
        produced_files_json: None,
    };
    {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::insert_message(&conn, &user_msg)?;
    }
    let _ = app.emit("chat:message_added", &user_msg);

    emit_bot_status(&app, state, &bot_id, "thinking");

    let result = match engine {
        ResolvedEngine::Api {
            provider,
            model,
            effort,
        } => {
            execute_api_loop(
                &app,
                state,
                &bot,
                &provider,
                &model,
                effort.as_deref(),
                history,
                &effective_prompt_text,
                llm_attachments,
                &memories,
                &todos,
                &team_bots,
                &enabled_plugins,
                &before_files,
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
                &effective_prompt_text,
                &memories,
                &todos,
                &team_bots,
                &enabled_plugins,
                &before_files,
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

fn build_system_prompt(
    bot: &Bot,
    memories: &[BotMemory],
    todos: &[BotTodo],
    team_bots: &[Bot],
    enabled_plugins: &[PluginConfig],
) -> String {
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
    if !enabled_plugins.is_empty() {
        let plist: Vec<String> = enabled_plugins
            .iter()
            .map(|p| format!("- {} ({})", p.name, p.tools.join(", ")))
            .collect();
        sys.push_str(&format!("\n\n[Connected Plugins]\n{}", plist.join("\n")));
    }
    if bot.enabled_tools.iter().any(|t| t == "update_todos") {
        sys.push_str("\n\n[Goal Planning]\nFor multi-step or complex requests, first design a concise goal checklist with `update_todos` (statuses: `pending`, `in_progress`, `done`, `failed`), mark goals `in_progress` while working, and mark them `done` as you complete each step.");
        sys.push_str(&format_todos_section(todos));
    }
    if !memories.is_empty() {
        sys.push_str("\n\n[Persistent Bot Memory]");
        for mem in memories {
            sys.push_str(&format!("\n- {}: {}", mem.key, mem.content));
        }
    }
    sys.push_str("\n\n[Final Response Style]\nThe UI shows your thinking and tool calls separately in a collapsible progress drawer while working. Keep your final response clean, concise, scannable Markdown focused only on the answer/outcome (do not narrate your tool steps or dump raw tool output). If you created or modified files in your workspace, reference their relative file paths cleanly.");
    sys
}

#[allow(clippy::too_many_arguments)]
async fn execute_api_loop(
    app: &AppHandle,
    state: &AppState,
    bot: &Bot,
    provider: &ProviderConfig,
    model: &str,
    effort: Option<&str>,
    history: Vec<ChatMessage>,
    user_text: &str,
    user_attachments: Vec<LlmAttachment>,
    memories: &[BotMemory],
    todos: &[BotTodo],
    team_bots: &[Bot],
    enabled_plugins: &[PluginConfig],
    before_files: &WorkspaceSnapshot,
    routine_id: Option<String>,
    delegation: &DelegationContext,
    cancel_rx: watch::Receiver<bool>,
) -> Result<ChatMessage, String> {
    let assistant_msg_id = Uuid::new_v4().to_string();
    let mut tool_specs = tools::get_tool_specs(&bot.enabled_tools);
    tool_specs.extend(plugins::get_enabled_plugin_tool_specs(enabled_plugins));
    let sys = build_system_prompt(bot, memories, todos, team_bots, enabled_plugins);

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
            attachments: Vec::new(),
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
        attachments: user_attachments,
    });

    let mut final_content = String::new();
    let mut last_non_empty_step = String::new();
    let mut full_reasoning = String::new();
    let mut tool_traces: Vec<InlineToolTrace> = Vec::new();
    let max_steps = bot.max_steps.clamp(1, 30);

    let mut total_input_tokens: u64 = 0;
    let mut total_output_tokens: u64 = 0;
    let mut first_token_at: Option<Instant> = None;
    let mut last_metric_emit = Instant::now();
    let mut api_calls: u64 = 0;

    for _step in 0..max_steps {
        if *cancel_rx.borrow() {
            break;
        }
        emit_bot_status(app, state, &bot.id, "thinking");
        api_calls += 1;

        let (tx, mut rx) = mpsc::unbounded_channel();
        let http = state.http.clone();
        let prov = provider.clone();
        let mdl = model.to_string();
        let eff_clone = effort.map(String::from);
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
                eff_clone.as_deref(),
                tx,
                cancel_clone,
            )
            .await
        });

        let mut step_text = String::new();
        let mut step_tool_calls: Vec<LlmToolCall> = Vec::new();
        let mut step_in_tok: u64 = 0;
        let mut step_out_tok: u64 = 0;

        while let Some(ev) = rx.recv().await {
            match ev {
                LlmStreamEvent::Token(tok) => {
                    if first_token_at.is_none() {
                        first_token_at = Some(Instant::now());
                    }
                    step_text.push_str(&tok);
                    let _ = app.emit(
                        "chat:token",
                        json!({ "botId": bot.id, "messageId": assistant_msg_id, "token": tok }),
                    );
                    if last_metric_emit.elapsed() >= Duration::from_millis(250) {
                        last_metric_emit = Instant::now();
                        let elapsed = first_token_at
                            .map(|t| t.elapsed().as_secs_f64().max(0.05))
                            .unwrap_or(0.5);
                        let approx_tok = (step_text.len() as f64 / 4.0).max(1.0);
                        let _ = app.emit(
                            "chat:metrics",
                            json!({
                                "botId": bot.id,
                                "tokensPerSec": approx_tok / elapsed,
                                "outputTokens": total_output_tokens + approx_tok.round() as u64,
                            }),
                        );
                    }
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
                LlmStreamEvent::Usage {
                    input_tokens,
                    output_tokens,
                } => {
                    if input_tokens > 0 {
                        step_in_tok = input_tokens;
                    }
                    if output_tokens > 0 {
                        step_out_tok = output_tokens;
                    }
                }
                LlmStreamEvent::Done => {}
            }
        }

        let stream_res = stream_handle
            .await
            .map_err(|e| format!("Stream task panicked: {e}"))?;

        if let Err(err) = stream_res {
            if *cancel_rx.borrow() {
                if final_content.trim().is_empty() {
                    final_content = if !step_text.trim().is_empty() {
                        step_text
                    } else {
                        "_Stopped by user._".into()
                    };
                }
                break;
            }
            let _ = app.emit("chat:error", json!({ "botId": bot.id, "error": err }));
            return Err(err);
        }

        if step_in_tok == 0 {
            let char_sum: usize = sys.len()
                + llm_messages
                    .iter()
                    .map(|m| m.content.len() + 16)
                    .sum::<usize>();
            step_in_tok = (char_sum as u64 / 4).max(1);
        }
        if step_out_tok == 0 && !step_text.is_empty() {
            step_out_tok = (step_text.len() as u64 / 4).max(1);
        }
        total_input_tokens = step_in_tok;
        total_output_tokens += step_out_tok;

        if !step_text.trim().is_empty() {
            last_non_empty_step = step_text.trim().to_string();
        }

        if step_tool_calls.is_empty() {
            final_content = step_text;
            break;
        }

        // Harness separation: fold intermediate pre-tool commentary into collapsed Progress
        if !step_text.trim().is_empty() {
            if !full_reasoning.is_empty() {
                full_reasoning.push_str("\n\n");
            }
            full_reasoning.push_str(step_text.trim());
            let _ = app.emit(
                "chat:step_progress",
                json!({
                    "botId": bot.id,
                    "text": step_text.trim()
                }),
            );
        }
        first_token_at = None;

        llm_messages.push(LlmMessage {
            role: "assistant".into(),
            content: step_text,
            tool_calls: step_tool_calls.clone(),
            tool_call_id: None,
            tool_name: None,
            attachments: Vec::new(),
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
                attachments: Vec::new(),
            });
            tool_traces.push(trace);
        }
    }

    if final_content.trim().is_empty() && !last_non_empty_step.is_empty() {
        final_content = last_non_empty_step;
    }

    let elapsed_secs = first_token_at
        .map(|t| t.elapsed().as_secs_f64().max(0.05))
        .unwrap_or(1.0);
    let tokens_per_sec = if total_output_tokens > 0 {
        ((total_output_tokens as f64 / elapsed_secs) * 10.0).round() / 10.0
    } else {
        0.0
    };
    let cost_usd = pricing::estimate_cost_usd(
        &provider.kind,
        model,
        total_input_tokens,
        total_output_tokens,
    );

    record_session_metrics(
        app,
        state,
        &bot.id,
        model,
        total_input_tokens,
        total_output_tokens,
        tokens_per_sec,
        cost_usd,
        api_calls,
    );

    let produced_files = collect_produced_files(&bot.workspace_dir, before_files, &tool_traces);

    finalize_assistant_message(
        app,
        state,
        bot,
        assistant_msg_id,
        final_content,
        full_reasoning,
        tool_traces,
        produced_files,
        routine_id,
        Some(model.to_string()),
        Some(provider.name.clone()),
        Some(total_input_tokens),
        Some(total_output_tokens),
        Some(tokens_per_sec),
        Some(cost_usd),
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
    todos: &[BotTodo],
    team_bots: &[Bot],
    enabled_plugins: &[PluginConfig],
    before_files: &WorkspaceSnapshot,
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
        build_agy_initial_prompt(bot, memories, todos, team_bots, enabled_plugins, &incoming)
    } else {
        format!(
            "[Team Roster Snapshot]\n{}{}\n\n{}",
            format_team_roster(team_bots, &bot.id),
            format_todos_section(todos),
            incoming
        )
    };

    let mut final_content = String::new();
    let mut last_non_empty_step = String::new();
    let mut full_reasoning = String::new();
    let mut all_traces: Vec<InlineToolTrace> = Vec::new();
    let max_steps = bot.max_steps.clamp(1, 8);
    let mut total_in_tok: u64 = 0;
    let mut total_out_tok: u64 = 0;
    let mut last_tps: f64 = 0.0;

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
            let fresh_prompt = build_agy_initial_prompt(
                bot,
                memories,
                todos,
                team_bots,
                enabled_plugins,
                &incoming,
            );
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
                    if final_content.trim().is_empty() {
                        final_content = "_Stopped by user._".into();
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

        if res.input_tokens > 0 {
            total_in_tok = res.input_tokens;
        }
        total_out_tok += res.output_tokens;
        if res.tokens_per_sec > 0.0 {
            last_tps = (res.tokens_per_sec * 10.0).round() / 10.0;
        }

        if !res.reasoning.is_empty() {
            if !full_reasoning.is_empty() {
                full_reasoning.push_str("\n\n");
            }
            full_reasoning.push_str(&res.reasoning);
        }
        all_traces.extend(res.traces);

        let (cleaned_text, actions) = agy::extract_michi_actions(&res.content);
        if !cleaned_text.trim().is_empty() {
            last_non_empty_step = cleaned_text.trim().to_string();
        }

        if actions.is_empty() {
            final_content = cleaned_text;
            break;
        }

        if !cleaned_text.trim().is_empty() {
            if !full_reasoning.is_empty() {
                full_reasoning.push_str("\n\n");
            }
            full_reasoning.push_str(cleaned_text.trim());
            let _ = app.emit(
                "chat:step_progress",
                json!({
                    "botId": bot.id,
                    "text": cleaned_text.trim()
                }),
            );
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

            let is_builtin_michi = matches!(
                tool_name.as_str(),
                "list_bots"
                    | "create_bot"
                    | "message_bot"
                    | "read_bot_chat"
                    | "save_memory"
                    | "delete_memory"
                    | "update_todos"
            );
            let is_enabled_plugin_act = plugins::is_plugin_tool(&tool_name)
                && enabled_plugins
                    .iter()
                    .any(|p| p.enabled && p.tools.iter().any(|t| t == &tool_name));

            if !is_builtin_michi && !is_enabled_plugin_act {
                continue;
            }

            if is_builtin_michi && !bot.enabled_tools.iter().any(|t| t == &tool_name) {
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
            final_content = cleaned_text;
            break;
        }

        current_prompt = format!(
            "[Michi Action Results]\n{}\n\nContinue and give your concise, clean final Markdown response focusing on the verified outcome (or emit another michi-action block if needed).",
            action_results.join("\n\n")
        );
    }

    if final_content.trim().is_empty() && !last_non_empty_step.is_empty() {
        final_content = last_non_empty_step;
    }

    let used_model = model.unwrap_or("agy-default").to_string();
    record_session_metrics(
        app,
        state,
        &bot.id,
        &used_model,
        total_in_tok,
        total_out_tok,
        last_tps,
        0.0,
        0,
    );

    let produced_files = collect_produced_files(&bot.workspace_dir, before_files, &all_traces);

    finalize_assistant_message(
        app,
        state,
        bot,
        assistant_msg_id,
        final_content,
        full_reasoning,
        all_traces,
        produced_files,
        routine_id,
        Some(used_model),
        Some("AGY CLI".into()),
        Some(total_in_tok),
        Some(total_out_tok),
        Some(last_tps),
        Some(0.0),
    )
}

#[allow(clippy::too_many_arguments)]
fn record_session_metrics(
    app: &AppHandle,
    state: &AppState,
    bot_id: &str,
    model: &str,
    input_tokens: u64,
    output_tokens: u64,
    tokens_per_sec: f64,
    cost_usd: f64,
    api_calls: u64,
) {
    let ctx_window = pricing::estimate_context_window(model);
    let snapshot = {
        let Ok(mut m) = state.session_metrics.lock() else {
            return;
        };
        if api_calls > 0 {
            m.total_api_cost_usd += cost_usd;
            m.total_input_tokens += input_tokens;
            m.total_output_tokens += output_tokens;
            m.api_requests += api_calls;
        }
        m.bot_context.insert(
            bot_id.to_string(),
            BotContextStats {
                context_tokens: input_tokens + output_tokens,
                context_window: ctx_window,
                last_tokens_per_sec: tokens_per_sec,
                last_model: model.to_string(),
            },
        );
        m.clone()
    };
    let _ = app.emit("session:metrics", &snapshot);
}

fn build_agy_initial_prompt(
    bot: &Bot,
    memories: &[BotMemory],
    todos: &[BotTodo],
    team_bots: &[Bot],
    enabled_plugins: &[PluginConfig],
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

    if !todos.is_empty() {
        prompt.push_str(&format_todos_section(todos));
    }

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
        "update_todos",
    ]
    .into_iter()
    .filter(|t| bot.enabled_tools.iter().any(|x| x == t))
    .collect();

    if !enabled_michi.is_empty() || !enabled_plugins.is_empty() {
        prompt.push_str("\n\n[Michi Bot Team, Plugins, Memory & Goal Protocol]\nFor multi-step tasks, design your goals first via `update_todos`, mark them `in_progress` and `done` as you progress. To run Michi Bot or Plugin actions, output a fenced block:\n```michi-action\n{\"tool\":\"update_todos\",\"args\":{\"todos\":[{\"title\":\"Step 1\",\"status\":\"in_progress\"}]}}\n```\nAvailable Michi & Plugin actions:");
        if enabled_michi.contains(&"update_todos") {
            prompt.push_str("\n- update_todos: {\"todos\":[{\"title\":\"...\",\"status\":\"pending|in_progress|done|failed\"}]}");
        }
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
        for spec in plugins::get_enabled_plugin_tool_specs(enabled_plugins) {
            prompt.push_str(&format!("\n- {}: {}", spec.name, spec.description));
        }
    }

    prompt.push_str("\n\n[Final Response Style]\nThe UI displays your progress/actions separately and collapses them when done. Keep your final response concise, clean Markdown focused on the verified answer/outcome (mention any created/modified workspace files cleanly).");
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
    produced_files: Vec<ProducedFile>,
    routine_id: Option<String>,
    model_used: Option<String>,
    provider_used: Option<String>,
    input_tokens: Option<u64>,
    output_tokens: Option<u64>,
    tokens_per_sec: Option<f64>,
    cost_usd: Option<f64>,
) -> Result<ChatMessage, String> {
    if full_content.trim().is_empty() && !tool_traces.is_empty() {
        full_content = "Completed the requested actions.".into();
    }

    let tool_calls_json = if tool_traces.is_empty() {
        None
    } else {
        serde_json::to_string(&tool_traces).ok()
    };
    let produced_files_json = if produced_files.is_empty() {
        None
    } else {
        serde_json::to_string(&produced_files).ok()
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
        attachments_json: None,
        model_used,
        provider_used,
        input_tokens,
        output_tokens,
        tokens_per_sec,
        cost_usd,
        produced_files_json,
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
