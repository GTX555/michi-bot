use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::watch;
use uuid::Uuid;

use crate::agent::InlineToolTrace;
use crate::db;
use crate::models::{
    AgyCliStatus, AgyModelInfo, AgyUsageBucket, AgyUsageGroup, AgyUsageReport,
    ToolExecutionRecord,
};
use crate::state::AppState;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn resolve_agy_binary(configured: &str) -> PathBuf {
    let trimmed = configured.trim();
    if !trimmed.is_empty() && trimmed != "agy" && trimmed != "agy.exe" {
        let p = PathBuf::from(trimmed);
        if p.exists() {
            return p;
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let candidate = PathBuf::from(local).join("agy").join("bin").join("agy.exe");
            if candidate.exists() {
                return candidate;
            }
        }
    }

    if trimmed.is_empty() {
        PathBuf::from("agy")
    } else {
        PathBuf::from(trimmed)
    }
}

pub fn parse_agy_models_output(stdout: &str) -> Vec<AgyModelInfo> {
    let mut out = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("Fetching") {
            continue;
        }
        if let Some((id, label)) = trimmed.split_once('\t') {
            let clean_id = id.trim().to_string();
            let clean_label = label.trim().to_string();
            if !clean_id.is_empty() {
                out.push(AgyModelInfo {
                    id: clean_id.clone(),
                    label: if clean_label.is_empty() {
                        clean_id
                    } else {
                        clean_label
                    },
                });
            }
        } else if !trimmed.contains(' ') {
            out.push(AgyModelInfo {
                id: trimmed.to_string(),
                label: trimmed.to_string(),
            });
        }
    }
    out
}

pub async fn check_agy_cli(configured_path: &str) -> AgyCliStatus {
    let bin = resolve_agy_binary(configured_path);
    let bin_str = bin.to_string_lossy().to_string();

    let mut ver_cmd = Command::new(&bin);
    ver_cmd
        .arg("--version")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    #[cfg(target_os = "windows")]
    ver_cmd.creation_flags(CREATE_NO_WINDOW);

    let ver_res = tokio::time::timeout(Duration::from_secs(10), ver_cmd.output()).await;
    let version = match ver_res {
        Ok(Ok(out)) if out.status.success() => {
            String::from_utf8_lossy(&out.stdout).trim().to_string()
        }
        Ok(Ok(out)) => {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return AgyCliStatus {
                installed: false,
                version: String::new(),
                path: bin_str,
                models: Vec::new(),
                error: Some(if err.is_empty() {
                    format!("agy exited with status {}", out.status)
                } else {
                    err
                }),
            };
        }
        Ok(Err(e)) => {
            return AgyCliStatus {
                installed: false,
                version: String::new(),
                path: bin_str.clone(),
                models: Vec::new(),
                error: Some(format!("Could not run '{bin_str}': {e}")),
            };
        }
        Err(_) => {
            return AgyCliStatus {
                installed: false,
                version: String::new(),
                path: bin_str,
                models: Vec::new(),
                error: Some("Timed out checking agy --version".into()),
            };
        }
    };

    let mut mdl_cmd = Command::new(&bin);
    mdl_cmd
        .arg("models")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    #[cfg(target_os = "windows")]
    mdl_cmd.creation_flags(CREATE_NO_WINDOW);

    let models = match tokio::time::timeout(Duration::from_secs(20), mdl_cmd.output()).await {
        Ok(Ok(out)) if out.status.success() => {
            parse_agy_models_output(&String::from_utf8_lossy(&out.stdout))
        }
        _ => Vec::new(),
    };

    AgyCliStatus {
        installed: true,
        version,
        path: bin_str,
        models,
        error: None,
    }
}

#[derive(Debug, Clone)]
pub enum AgyStreamEvent {
    Init {
        conversation_id: Option<String>,
    },
    TextDelta(String),
    ThinkingDelta(String),
    ToolStart {
        step_index: u64,
        tool_name: String,
        arguments_json: String,
    },
    ToolFinish {
        step_index: u64,
        tool_name: String,
        status: String,
        output: String,
        duration_ms: i64,
    },
    Result {
        conversation_id: Option<String>,
        status: String,
        response: String,
        error: Option<String>,
        denied_actions: Vec<String>,
        input_tokens: u64,
        output_tokens: u64,
    },
}

pub fn parse_agy_ndjson_line(line: &str) -> Option<AgyStreamEvent> {
    let trimmed = line.trim();
    if !trimmed.starts_with('{') {
        return None;
    }
    let val: Value = serde_json::from_str(trimmed).ok()?;
    let ev = val.get("event").and_then(|v| v.as_str()).unwrap_or("");

    match ev {
        "init" => {
            let conv_id = val
                .get("conversation_id")
                .and_then(|v| v.as_str())
                .map(String::from);
            Some(AgyStreamEvent::Init {
                conversation_id: conv_id,
            })
        }
        "step_update" => {
            let su = val.get("step_update")?;
            let step_type = su.get("step_type").and_then(|v| v.as_str()).unwrap_or("");
            let step_index = su.get("step_index").and_then(|v| v.as_u64()).unwrap_or(0);
            let state = su.get("state").and_then(|v| v.as_str()).unwrap_or("");

            match step_type {
                "agent_response" => {
                    if let Some(thinking) = su
                        .get("thinking_delta")
                        .or_else(|| su.get("thought_delta"))
                        .and_then(|v| v.as_str())
                    {
                        if !thinking.is_empty() {
                            return Some(AgyStreamEvent::ThinkingDelta(thinking.to_string()));
                        }
                    }
                    if let Some(delta) = su.get("text_delta").and_then(|v| v.as_str()) {
                        if !delta.is_empty() {
                            return Some(AgyStreamEvent::TextDelta(delta.to_string()));
                        }
                    }
                    None
                }
                "tool" => {
                    let tool_name = su
                        .get("tool_name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("tool")
                        .to_string();
                    let info = su.get("tool_info").unwrap_or(&Value::Null);
                    if state == "ACTIVE" {
                        let params = info.get("parameters").cloned().unwrap_or_else(|| json!({}));
                        let arguments_json = serde_json::to_string_pretty(&params)
                            .unwrap_or_else(|_| "{}".into());
                        Some(AgyStreamEvent::ToolStart {
                            step_index,
                            tool_name,
                            arguments_json,
                        })
                    } else if state == "DONE" || state == "ERROR" {
                        let duration_ms = su
                            .get("duration_seconds")
                            .and_then(|v| v.as_f64())
                            .map(|s| (s * 1000.0).round() as i64)
                            .unwrap_or(0);
                        let err_msg = info
                            .get("error")
                            .and_then(|e| e.get("message"))
                            .and_then(|m| m.as_str())
                            .map(String::from);
                        let out_msg = info
                            .get("output")
                            .and_then(|o| o.as_str())
                            .unwrap_or("")
                            .to_string();
                        let (status, output) = if state == "ERROR" || err_msg.is_some() {
                            (
                                "error".to_string(),
                                err_msg.unwrap_or_else(|| "Tool execution failed".into()),
                            )
                        } else {
                            ("completed".to_string(), out_msg)
                        };
                        Some(AgyStreamEvent::ToolFinish {
                            step_index,
                            tool_name,
                            status,
                            output,
                            duration_ms,
                        })
                    } else {
                        None
                    }
                }
                _ => None,
            }
        }
        "result" => {
            let res = val.get("result")?;
            let conv_id = res
                .get("conversation_id")
                .and_then(|v| v.as_str())
                .map(String::from);
            let status = res
                .get("status")
                .and_then(|v| v.as_str())
                .unwrap_or("SUCCESS")
                .to_string();
            let response = res
                .get("response")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let error = res
                .get("error")
                .and_then(|v| v.as_str())
                .map(String::from);
            let denied_actions = res
                .get("denied_actions")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| {
                            x.get("display_name")
                                .or_else(|| x.get("action"))
                                .and_then(|s| s.as_str())
                                .map(String::from)
                        })
                        .collect()
                })
                .unwrap_or_default();
            let usage = res.get("usage");
            let input_tokens = usage
                .and_then(|u| u.get("input_tokens"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let output_tokens = usage
                .and_then(|u| u.get("output_tokens"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            Some(AgyStreamEvent::Result {
                conversation_id: conv_id,
                status,
                response,
                error,
                denied_actions,
                input_tokens,
                output_tokens,
            })
        }
        _ => None,
    }
}

/// Extract ```michi-action { ... } ``` blocks emitted by headless AGY bots so they can
/// inspect/create/message sibling bots and save memories regardless of CLI permission mode.
pub fn extract_michi_actions(text: &str) -> (String, Vec<Value>) {
    let mut cleaned = String::with_capacity(text.len());
    let mut actions = Vec::new();
    let mut rest = text;
    let marker = "```michi-action";

    while let Some(start) = rest.find(marker) {
        cleaned.push_str(&rest[..start]);
        let after_marker = &rest[start + marker.len()..];
        if let Some(end) = after_marker.find("```") {
            let block = after_marker[..end].trim();
            if let Ok(val) = serde_json::from_str::<Value>(block) {
                actions.push(val);
            } else {
                // Keep malformed blocks untouched
                cleaned.push_str(&rest[start..start + marker.len() + end + 3]);
            }
            rest = &after_marker[end + 3..];
        } else {
            cleaned.push_str(&rest[start..]);
            rest = "";
            break;
        }
    }
    cleaned.push_str(rest);
    (cleaned.trim().to_string(), actions)
}

pub struct AgyTurnOutcome {
    pub content: String,
    pub reasoning: String,
    pub conversation_id: Option<String>,
    pub traces: Vec<InlineToolTrace>,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub tokens_per_sec: f64,
}

#[allow(clippy::too_many_arguments)]
pub async fn run_agy_prompt(
    app: &AppHandle,
    state: &AppState,
    bot_id: &str,
    assistant_msg_id: &str,
    workspace_dir: &str,
    binary_path: &str,
    model: Option<&str>,
    effort: Option<&str>,
    permission_mode: &str,
    conversation_id: Option<&str>,
    prompt: &str,
    emit_tokens: bool,
    mut cancel_rx: watch::Receiver<bool>,
) -> Result<AgyTurnOutcome, String> {
    let bin = resolve_agy_binary(binary_path);
    std::fs::create_dir_all(workspace_dir)
        .map_err(|e| format!("Failed creating bot workspace: {e}"))?;

    let safe_prompt: String = if prompt.chars().count() > 24000 {
        prompt.chars().take(24000).collect()
    } else {
        prompt.to_string()
    };

    let mut cmd = Command::new(&bin);
    cmd.arg("--output-format")
        .arg("stream-json")
        .arg("--disable-slash-commands")
        .current_dir(workspace_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    if let Some(m) = model.filter(|s| !s.trim().is_empty()) {
        cmd.arg("--model").arg(m.trim());
    }
    let model_has_effort = model
        .map(|m| {
            let ml = m.trim().to_lowercase();
            ["-low", "-medium", "-high", "-xhigh", "-max"]
                .iter()
                .any(|suf| ml.ends_with(suf))
        })
        .unwrap_or(false);
    if !model_has_effort {
        if let Some(eff) = effort.filter(|s| !s.trim().is_empty() && s.trim() != "auto") {
            cmd.arg("--effort").arg(eff.trim());
        }
    }
    if let Some(conv) = conversation_id.filter(|s| !s.trim().is_empty()) {
        cmd.arg("--conversation").arg(conv.trim());
    }
    match permission_mode {
        "autonomous" => {
            cmd.arg("--dangerously-skip-permissions");
        }
        "accept-edits" => {
            cmd.arg("--mode").arg("accept-edits");
        }
        _ => {}
    }

    cmd.arg("--print").arg(&safe_prompt);

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start AGY CLI ({}): {e}", bin.display()))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture AGY CLI stdout".to_string())?;
    let stderr = child.stderr.take();

    let stderr_task = tokio::spawn(async move {
        let mut buf = String::new();
        if let Some(err_stream) = stderr {
            let mut lines = BufReader::new(err_stream).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if !buf.is_empty() {
                    buf.push('\n');
                }
                buf.push_str(&line);
            }
        }
        buf
    });

    let mut lines = BufReader::new(stdout).lines();
    let mut streamed_text = String::new();
    let mut reasoning_text = String::new();
    let mut final_response: Option<String> = None;
    let mut detected_conv_id: Option<String> = conversation_id.map(String::from);
    let mut active_tool_ids: HashMap<u64, (String, String)> = HashMap::new();
    let mut traces: Vec<InlineToolTrace> = Vec::new();
    let mut denied_actions: Vec<String> = Vec::new();
    let mut result_error: Option<String> = None;
    let mut result_input_tokens: u64 = 0;
    let mut result_output_tokens: u64 = 0;
    let mut first_token_at: Option<Instant> = None;
    let mut last_metric_emit = Instant::now();

    loop {
        tokio::select! {
            _ = cancel_rx.changed() => {
                if *cancel_rx.borrow() {
                    let _ = child.kill().await;
                    return Err("Cancelled by user".into());
                }
            }
            line_res = lines.next_line() => {
                match line_res {
                    Ok(Some(line)) => {
                        if let Some(ev) = parse_agy_ndjson_line(&line) {
                            match ev {
                                AgyStreamEvent::Init { conversation_id } => {
                                    if conversation_id.is_some() {
                                        detected_conv_id = conversation_id;
                                    }
                                }
                                AgyStreamEvent::TextDelta(tok) => {
                                    if first_token_at.is_none() {
                                        first_token_at = Some(Instant::now());
                                    }
                                    streamed_text.push_str(&tok);
                                    if emit_tokens {
                                        let _ = app.emit(
                                            "chat:token",
                                            json!({
                                                "botId": bot_id,
                                                "messageId": assistant_msg_id,
                                                "token": tok
                                            }),
                                        );
                                        if last_metric_emit.elapsed() >= Duration::from_millis(250) {
                                            last_metric_emit = Instant::now();
                                            let elapsed = first_token_at
                                                .map(|t| t.elapsed().as_secs_f64().max(0.05))
                                                .unwrap_or(0.5);
                                            let approx_tok = (streamed_text.len() as f64 / 4.0).max(1.0);
                                            let _ = app.emit(
                                                "chat:metrics",
                                                json!({
                                                    "botId": bot_id,
                                                    "tokensPerSec": approx_tok / elapsed,
                                                    "outputTokens": approx_tok.round() as u64,
                                                }),
                                            );
                                        }
                                    }
                                }
                                AgyStreamEvent::ThinkingDelta(tok) => {
                                    reasoning_text.push_str(&tok);
                                    let _ = app.emit(
                                        "chat:reasoning",
                                        json!({
                                            "botId": bot_id,
                                            "messageId": assistant_msg_id,
                                            "token": tok
                                        }),
                                    );
                                }
                                AgyStreamEvent::ToolStart {
                                    step_index,
                                    tool_name,
                                    arguments_json,
                                } => {
                                    // Harness separation: move intermediate pre-tool commentary into progress
                                    if !streamed_text.trim().is_empty() {
                                        let moved = streamed_text.trim().to_string();
                                        if !reasoning_text.is_empty() {
                                            reasoning_text.push_str("\n\n");
                                        }
                                        reasoning_text.push_str(&moved);
                                        if emit_tokens {
                                            let _ = app.emit(
                                                "chat:step_progress",
                                                json!({
                                                    "botId": bot_id,
                                                    "text": moved
                                                }),
                                            );
                                        }
                                    }
                                    streamed_text.clear();
                                    first_token_at = None;

                                    let exec_id = Uuid::new_v4().to_string();
                                    let rec = ToolExecutionRecord {
                                        id: exec_id.clone(),
                                        bot_id: bot_id.to_string(),
                                        message_id: assistant_msg_id.to_string(),
                                        tool_name: tool_name.clone(),
                                        arguments_json: arguments_json.clone(),
                                        output: String::new(),
                                        status: "running".into(),
                                        duration_ms: 0,
                                        created_at: db::now_iso(),
                                    };
                                    if let Ok(conn) = state.db.lock() {
                                        let _ = db::insert_tool_execution(&conn, &rec);
                                    }
                                    let _ = app.emit("chat:tool_start", &rec);
                                    active_tool_ids.insert(step_index, (exec_id, arguments_json));
                                }
                                AgyStreamEvent::ToolFinish {
                                    step_index,
                                    tool_name,
                                    status,
                                    output,
                                    duration_ms,
                                } => {
                                    let (exec_id, args_json) = active_tool_ids
                                        .remove(&step_index)
                                        .unwrap_or_else(|| (Uuid::new_v4().to_string(), "{}".into()));
                                    if let Ok(conn) = state.db.lock() {
                                        let _ = db::update_tool_execution(
                                            &conn,
                                            &exec_id,
                                            &status,
                                            &output,
                                            duration_ms,
                                        );
                                    }
                                    let trace = InlineToolTrace {
                                        id: exec_id,
                                        tool_name,
                                        arguments_json: args_json,
                                        output,
                                        status,
                                        duration_ms,
                                    };
                                    let _ = app.emit(
                                        "chat:tool_result",
                                        json!({
                                            "botId": bot_id,
                                            "messageId": assistant_msg_id,
                                            "trace": trace
                                        }),
                                    );
                                    traces.push(trace);
                                }
                                AgyStreamEvent::Result {
                                    conversation_id,
                                    status,
                                    response,
                                    error,
                                    denied_actions: denied,
                                    input_tokens,
                                    output_tokens,
                                } => {
                                    if conversation_id.is_some() {
                                        detected_conv_id = conversation_id;
                                    }
                                    if !response.is_empty() {
                                        final_response = Some(response);
                                    }
                                    if status != "SUCCESS" {
                                        result_error = error.or_else(|| Some(format!("AGY CLI returned status {status}")));
                                    }
                                    denied_actions = denied;
                                    result_input_tokens = input_tokens;
                                    result_output_tokens = output_tokens;
                                }
                            }
                        }
                    }
                    Ok(None) => break,
                    Err(e) => {
                        let _ = child.kill().await;
                        return Err(format!("Failed reading AGY CLI output: {e}"));
                    }
                }
            }
        }
    }

    let exit_status = child
        .wait()
        .await
        .map_err(|e| format!("Failed waiting for AGY CLI: {e}"))?;
    let stderr_text = stderr_task.await.unwrap_or_default();

    if let Some(err) = result_error {
        return Err(err);
    }

    let content = final_response
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(streamed_text);

    if content.trim().is_empty() && !denied_actions.is_empty() {
        return Err(format!(
            "AGY CLI blocked headless tool action(s) ({}). Switch AGY Headless Permissions to 'Full Auto' in Settings to allow unrestricted CLI tools.",
            denied_actions.join(", ")
        ));
    }

    if !exit_status.success() && content.trim().is_empty() {
        let msg = if stderr_text.trim().is_empty() {
            format!("AGY CLI exited with {exit_status}")
        } else {
            stderr_text.trim().to_string()
        };
        return Err(msg);
    }

    let elapsed_secs = first_token_at
        .map(|t| t.elapsed().as_secs_f64().max(0.05))
        .unwrap_or(1.0);
    let final_out_tokens = if result_output_tokens > 0 {
        result_output_tokens
    } else {
        (content.len() as u64 / 4).max(1)
    };
    let tokens_per_sec = if first_token_at.is_some() {
        final_out_tokens as f64 / elapsed_secs
    } else {
        0.0
    };

    Ok(AgyTurnOutcome {
        content,
        reasoning: reasoning_text,
        conversation_id: detected_conv_id,
        traces,
        input_tokens: result_input_tokens,
        output_tokens: final_out_tokens,
        tokens_per_sec,
    })
}

pub fn parse_agy_usage_json(raw: &str) -> Result<AgyUsageReport, String> {
    let val: Value =
        serde_json::from_str(raw).map_err(|e| format!("Invalid AGY usage JSON: {e}"))?;

    let mut groups = Vec::new();
    if let Some(arr) = val
        .get("command")
        .and_then(|c| c.get("data"))
        .and_then(|d| d.get("groups"))
        .and_then(|g| g.as_array())
    {
        for g in arr {
            let name = g
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("Models")
                .to_string();
            let description = g
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let mut buckets = Vec::new();
            if let Some(b_arr) = g.get("buckets").and_then(|b| b.as_array()) {
                for b in b_arr {
                    let frac = b
                        .get("remaining_fraction")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.0)
                        .clamp(0.0, 1.0);
                    buckets.push(AgyUsageBucket {
                        id: b
                            .get("id")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        name: b
                            .get("name")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        window: b
                            .get("window")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        remaining_percent: (frac * 1000.0).round() / 10.0,
                        reset_time: b
                            .get("reset_time")
                            .and_then(|v| v.as_str())
                            .map(String::from),
                        description: b
                            .get("description")
                            .and_then(|v| v.as_str())
                            .map(String::from),
                    });
                }
            }
            groups.push(AgyUsageGroup {
                name,
                description,
                buckets,
            });
        }
    }

    Ok(AgyUsageReport {
        available: !groups.is_empty(),
        groups,
        fetched_at: db::now_iso(),
        error: None,
    })
}

pub async fn fetch_agy_usage(configured_path: &str) -> AgyUsageReport {
    let bin = resolve_agy_binary(configured_path);
    let mut cmd = Command::new(&bin);
    cmd.args(["usage", "--json"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    match tokio::time::timeout(Duration::from_secs(15), cmd.output()).await {
        Ok(Ok(out)) if out.status.success() => {
            let stdout = String::from_utf8_lossy(&out.stdout);
            match parse_agy_usage_json(&stdout) {
                Ok(report) => report,
                Err(err) => AgyUsageReport {
                    available: false,
                    groups: Vec::new(),
                    fetched_at: db::now_iso(),
                    error: Some(err),
                },
            }
        }
        Ok(Ok(out)) => {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            AgyUsageReport {
                available: false,
                groups: Vec::new(),
                fetched_at: db::now_iso(),
                error: Some(if err.is_empty() {
                    format!("agy usage exited with {}", out.status)
                } else {
                    err
                }),
            }
        }
        Ok(Err(e)) => AgyUsageReport {
            available: false,
            groups: Vec::new(),
            fetched_at: db::now_iso(),
            error: Some(format!("Failed running agy usage: {e}")),
        },
        Err(_) => AgyUsageReport {
            available: false,
            groups: Vec::new(),
            fetched_at: db::now_iso(),
            error: Some("Timed out fetching agy usage".into()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_agy_models_output() {
        let sample = "gemini-4-neon-high\tGemini 4 Neon (High)\n\nclaude-opus-5-5-high\tClaude Opus 5.5 (High)\n";
        let models = parse_agy_models_output(sample);
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "gemini-4-neon-high");
        assert_eq!(models[0].label, "Gemini 4 Neon (High)");
        assert_eq!(models[1].id, "claude-opus-5-5-high");
    }

    #[test]
    fn parses_agy_stream_json_events() {
        let init = r#"{"event":"init","conversation_id":"abc-123"}"#;
        assert!(matches!(
            parse_agy_ndjson_line(init),
            Some(AgyStreamEvent::Init { conversation_id: Some(ref id) }) if id == "abc-123"
        ));

        let delta = r#"{"event":"step_update","step_update":{"step_index":1,"state":"ACTIVE","step_type":"agent_response","text_delta":"hello"}}"#;
        assert!(matches!(
            parse_agy_ndjson_line(delta),
            Some(AgyStreamEvent::TextDelta(ref s)) if s == "hello"
        ));

        let tool_done = r#"{"event":"step_update","step_update":{"step_index":2,"state":"DONE","step_type":"tool","tool_name":"read_file","duration_seconds":0.25,"tool_info":{"output":"ok"}}}"#;
        assert!(matches!(
            parse_agy_ndjson_line(tool_done),
            Some(AgyStreamEvent::ToolFinish { ref tool_name, duration_ms: 250, .. }) if tool_name == "read_file"
        ));
    }

    #[test]
    fn extracts_and_strips_michi_action_blocks() {
        let text = "Let me ask Scout first.\n```michi-action\n{\"tool\":\"message_bot\",\"args\":{\"bot\":\"Scout\",\"message\":\"Check docs\"}}\n```\nDone!";
        let (clean, actions) = extract_michi_actions(text);
        assert_eq!(actions.len(), 1);
        assert_eq!(actions[0]["tool"], "message_bot");
        assert!(!clean.contains("michi-action"));
        assert!(clean.contains("Let me ask Scout first."));
    }

    #[test]
    fn parses_agy_usage_json_payload() {
        let sample = r#"{"status":"SUCCESS","command":{"name":"usage","data":{"groups":[{"name":"Gemini Models","description":"Gemini 4","buckets":[{"id":"gemini-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":0.9397,"reset_time":"2026-12-13T15:34:19Z"}]}]}}}"#;
        let report = parse_agy_usage_json(sample).unwrap();
        assert!(report.available);
        assert_eq!(report.groups.len(), 1);
        assert_eq!(report.groups[0].name, "Gemini Models");
        assert!((report.groups[0].buckets[0].remaining_percent - 94.0).abs() < 0.2);
    }
}
