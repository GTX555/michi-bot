use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use chrono::{DateTime, Local};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

use crate::agent::{self, DelegationContext};
use crate::db;
use crate::llm::LlmToolSpec;
use crate::models::{
    CreateBotInput, TeamEvent, TodoInput, WorkspaceFileEntry, WorkspaceFilePreview,
};
use crate::state::AppState;

const MAX_READ_BYTES: usize = 64 * 1024;
const MAX_PREVIEW_TEXT_BYTES: usize = 512 * 1024;
const MAX_PREVIEW_BIN_BYTES: usize = 10 * 1024 * 1024;
const MAX_CMD_BYTES: usize = 32 * 1024;
const MAX_WEB_BYTES: usize = 24 * 1024;

pub fn requires_approval(policy: &str, tool_name: &str, is_session_approved: bool) -> bool {
    if is_session_approved {
        return false;
    }
    match policy {
        "autonomous" => false,
        "always" => true,
        _ => {
            matches!(tool_name, "run_command" | "write_file" | "delete_file")
                || crate::plugins::is_sensitive_plugin_tool(tool_name)
        }
    }
}

pub fn summarize_tool_call(tool_name: &str, args: &Value) -> String {
    if let Some(plug_sum) = crate::plugins::summarize_plugin_tool(tool_name, args) {
        return plug_sum;
    }
    match tool_name {
        "run_command" => {
            let cmd = args.get("command").and_then(|v| v.as_str()).unwrap_or("");
            format!("Run PowerShell: {}", truncate_chars(cmd, 90))
        }
        "write_file" => {
            let p = args.get("path").and_then(|v| v.as_str()).unwrap_or("file");
            format!("Write file `{p}`")
        }
        "delete_file" => {
            let p = args.get("path").and_then(|v| v.as_str()).unwrap_or("file");
            format!("Delete file `{p}`")
        }
        "read_file" => {
            let p = args.get("path").and_then(|v| v.as_str()).unwrap_or("file");
            format!("Read `{p}`")
        }
        "list_files" => {
            let p = args.get("path").and_then(|v| v.as_str()).unwrap_or(".");
            format!("List files in `{p}`")
        }
        "web_fetch" => {
            let u = args.get("url").and_then(|v| v.as_str()).unwrap_or("");
            format!("Fetch {}", truncate_chars(u, 80))
        }
        "save_memory" => {
            let k = args.get("key").and_then(|v| v.as_str()).unwrap_or("memory");
            format!("Save memory `{k}`")
        }
        "delete_memory" => {
            let k = args.get("key").and_then(|v| v.as_str()).unwrap_or("memory");
            format!("Delete memory `{k}`")
        }
        "list_bots" => "List bots in team roster".into(),
        "create_bot" => {
            let name = args.get("name").and_then(|v| v.as_str()).unwrap_or("bot");
            format!("Create bot `{name}`")
        }
        "message_bot" => {
            let target = args.get("bot").and_then(|v| v.as_str()).unwrap_or("bot");
            format!("Message `{target}`")
        }
        "read_bot_chat" => {
            let target = args.get("bot").and_then(|v| v.as_str()).unwrap_or("bot");
            format!("Read chat of `{target}`")
        }
        "update_todos" => {
            let n = args
                .get("todos")
                .and_then(|v| v.as_array())
                .map(|a| a.len())
                .unwrap_or(0);
            format!("Update To-Do plan ({n} goals)")
        }
        _ => format!("Run `{tool_name}`"),
    }
}

pub fn get_tool_specs(enabled_tools: &[String]) -> Vec<LlmToolSpec> {
    let all = vec![
        LlmToolSpec {
            name: "list_files".into(),
            description: "List files and directories inside the bot's sandboxed workspace.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Relative directory path inside workspace (defaults to '.')."
                    }
                }
            }),
        },
        LlmToolSpec {
            name: "read_file".into(),
            description: "Read a UTF-8 text file inside the bot's workspace with line numbers.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Relative file path inside workspace."
                    },
                    "start_line": {
                        "type": "integer",
                        "description": "Optional 1-based start line."
                    },
                    "end_line": {
                        "type": "integer",
                        "description": "Optional 1-based end line (inclusive)."
                    }
                },
                "required": ["path"]
            }),
        },
        LlmToolSpec {
            name: "write_file".into(),
            description: "Create or overwrite a file inside the bot's workspace.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Relative file path inside workspace."
                    },
                    "content": {
                        "type": "string",
                        "description": "Full text content to write."
                    }
                },
                "required": ["path", "content"]
            }),
        },
        LlmToolSpec {
            name: "delete_file".into(),
            description: "Delete a file inside the bot's workspace.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": {
                        "type": "string",
                        "description": "Relative file path inside workspace."
                    }
                },
                "required": ["path"]
            }),
        },
        LlmToolSpec {
            name: "run_command".into(),
            description: "Execute a PowerShell command inside the bot's workspace directory.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "command": {
                        "type": "string",
                        "description": "PowerShell command to execute."
                    },
                    "working_dir": {
                        "type": "string",
                        "description": "Optional relative subdirectory inside workspace."
                    }
                },
                "required": ["command"]
            }),
        },
        LlmToolSpec {
            name: "web_fetch".into(),
            description: "Fetch a public HTTP/HTTPS web page and extract readable text.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "url": {
                        "type": "string",
                        "description": "Full http:// or https:// URL."
                    }
                },
                "required": ["url"]
            }),
        },
        LlmToolSpec {
            name: "save_memory".into(),
            description: "Persist a key-value fact or preference in this bot's long-term memory.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "key": {
                        "type": "string",
                        "description": "Short identifier key, e.g. 'user_timezone' or 'project_goal'."
                    },
                    "content": {
                        "type": "string",
                        "description": "Fact or instruction to remember across sessions."
                    }
                },
                "required": ["key", "content"]
            }),
        },
        LlmToolSpec {
            name: "delete_memory".into(),
            description: "Remove a memory entry by key from this bot's long-term memory.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "key": {
                        "type": "string",
                        "description": "Memory key to remove."
                    }
                },
                "required": ["key"]
            }),
        },
        LlmToolSpec {
            name: "list_bots".into(),
            description: "List all bots currently in the Michi Bot team roster with their roles, statuses, and models.".into(),
            parameters: json!({
                "type": "object",
                "properties": {}
            }),
        },
        LlmToolSpec {
            name: "create_bot".into(),
            description: "Create a new specialized teammate bot in Michi Bot.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "name": {
                        "type": "string",
                        "description": "Short name for the new bot."
                    },
                    "role": {
                        "type": "string",
                        "description": "Role or specialty (e.g. 'Researcher', 'Code Reviewer')."
                    },
                    "system_prompt": {
                        "type": "string",
                        "description": "System instructions defining the bot's behavior."
                    },
                    "avatar": {
                        "type": "string",
                        "description": "Michi portrait variant: classic, noir, shades, pixel, coder, boss, sketch, or film."
                    },
                    "engine": {
                        "type": "string",
                        "description": "Optional engine override: 'agy' for headless AGY CLI, or 'api' for default API."
                    },
                    "model": {
                        "type": "string",
                        "description": "Optional model ID override."
                    }
                },
                "required": ["name", "system_prompt"]
            }),
        },
        LlmToolSpec {
            name: "message_bot".into(),
            description: "Send a task or message to another bot in the roster, run its turn, and return its reply.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "bot": {
                        "type": "string",
                        "description": "Target bot's exact name or ID."
                    },
                    "message": {
                        "type": "string",
                        "description": "Prompt or instructions to send to the target bot."
                    }
                },
                "required": ["bot", "message"]
            }),
        },
        LlmToolSpec {
            name: "read_bot_chat".into(),
            description: "Read recent messages from another bot's conversation history.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "bot": {
                        "type": "string",
                        "description": "Target bot's name or ID."
                    },
                    "limit": {
                        "type": "integer",
                        "description": "Number of recent messages to read (default 10, max 30)."
                    }
                },
                "required": ["bot"]
            }),
        },
        LlmToolSpec {
            name: "update_todos".into(),
            description: "Design and update this bot's visible To-Do goal list before and while executing multi-step tasks.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "todos": {
                        "type": "array",
                        "description": "Ordered list of goal items.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "title": { "type": "string", "description": "Short goal title." },
                                "status": { "type": "string", "description": "pending | in_progress | done | failed" }
                            },
                            "required": ["title", "status"]
                        }
                    }
                },
                "required": ["todos"]
            }),
        },
    ];

    all.into_iter()
        .filter(|spec| enabled_tools.iter().any(|t| t == &spec.name))
        .collect()
}

pub fn resolve_workspace_path(workspace_root: &Path, rel_path: &str) -> Result<PathBuf, String> {
    fs::create_dir_all(workspace_root)
        .map_err(|e| format!("Failed to access workspace directory: {e}"))?;

    let trimmed = rel_path.trim().replace('\\', "/");
    let rel = if trimmed.is_empty() || trimmed == "." {
        PathBuf::new()
    } else {
        let p = Path::new(&trimmed);
        if p.is_absolute() {
            return Err("Access denied: absolute paths outside workspace are not allowed".into());
        }
        let mut clean = PathBuf::new();
        for comp in p.components() {
            match comp {
                Component::CurDir => {}
                Component::Normal(seg) => clean.push(seg),
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err("Access denied: path cannot escape the bot workspace".into());
                }
            }
        }
        clean
    };

    let root_canon = fs::canonicalize(workspace_root)
        .map_err(|e| format!("Failed to canonicalize workspace root: {e}"))?;
    let target = root_canon.join(&rel);

    // Verify existing ancestor stays inside workspace root (blocks symlink escapes)
    let mut probe = target.as_path();
    while !probe.exists() {
        if let Some(parent) = probe.parent() {
            probe = parent;
        } else {
            break;
        }
    }
    if probe.exists() {
        let probe_canon =
            fs::canonicalize(probe).map_err(|e| format!("Failed to verify path: {e}"))?;
        if !probe_canon.starts_with(&root_canon) {
            return Err("Access denied: resolved path escapes bot workspace".into());
        }
    }

    Ok(target)
}

pub fn list_workspace_dir(
    workspace_root: &Path,
    rel_path: &str,
) -> Result<Vec<WorkspaceFileEntry>, String> {
    let dir = resolve_workspace_path(workspace_root, rel_path)?;
    if !dir.exists() {
        return Ok(Vec::new());
    }
    if !dir.is_dir() {
        return Err("Target path is not a directory".into());
    }
    let root_canon = fs::canonicalize(workspace_root).map_err(|e| e.to_string())?;
    let mut entries = Vec::new();
    for item in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = item.map_err(|e| e.to_string())?;
        let path = entry.path();
        let meta = entry.metadata().map_err(|e| e.to_string())?;
        let rel = path
            .strip_prefix(&root_canon)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let modified_at = meta.modified().ok().map(|t| {
            let dt: DateTime<Local> = t.into();
            dt.format("%Y-%m-%d %H:%M").to_string()
        });
        entries.push(WorkspaceFileEntry {
            name: entry.file_name().to_string_lossy().to_string(),
            relative_path: rel,
            is_dir: meta.is_dir(),
            size: if meta.is_dir() { 0 } else { meta.len() },
            modified_at,
        });
    }
    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    Ok(entries)
}

pub fn read_workspace_file_plain(workspace_root: &Path, rel_path: &str) -> Result<String, String> {
    let target = resolve_workspace_path(workspace_root, rel_path)?;
    if !target.exists() || !target.is_file() {
        return Err(format!("File not found: {rel_path}"));
    }
    let bytes = fs::read(&target).map_err(|e| format!("Failed to read file: {e}"))?;
    let truncated = bytes.len() > MAX_READ_BYTES;
    let slice = if truncated {
        &bytes[..MAX_READ_BYTES]
    } else {
        &bytes[..]
    };
    let mut text = String::from_utf8_lossy(slice).to_string();
    if truncated {
        text.push_str("\n\n[Truncated at 64 KB]");
    }
    Ok(text)
}

pub fn read_workspace_file_preview(
    workspace_root: &Path,
    rel_path: &str,
) -> Result<WorkspaceFilePreview, String> {
    let target = resolve_workspace_path(workspace_root, rel_path)?;
    if !target.exists() || !target.is_file() {
        return Err(format!("File not found: {rel_path}"));
    }
    let meta = fs::metadata(&target).map_err(|e| format!("Failed stating file: {e}"))?;
    let size_bytes = meta.len();
    let name = target
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| rel_path.to_string());
    let ext = target
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    let (mime_type, is_binary_kind) = match ext.as_str() {
        "png" => ("image/png", true),
        "jpg" | "jpeg" => ("image/jpeg", true),
        "gif" => ("image/gif", true),
        "webp" => ("image/webp", true),
        "bmp" => ("image/bmp", true),
        "ico" => ("image/x-icon", true),
        "svg" => ("image/svg+xml", false),
        "pdf" => ("application/pdf", true),
        "html" | "htm" => ("text/html", false),
        "css" => ("text/css", false),
        "js" | "mjs" | "cjs" => ("text/javascript", false),
        "ts" | "tsx" => ("text/typescript", false),
        "json" => ("application/json", false),
        "md" | "mdx" | "markdown" => ("text/markdown", false),
        "csv" => ("text/csv", false),
        "xml" => ("application/xml", false),
        _ => ("text/plain", false),
    };

    if is_binary_kind {
        if size_bytes as usize > MAX_PREVIEW_BIN_BYTES {
            return Err("Binary file exceeds 10 MB preview limit".into());
        }
        let bytes = fs::read(&target).map_err(|e| format!("Failed reading file: {e}"))?;
        let b64 = BASE64_STANDARD.encode(&bytes);
        return Ok(WorkspaceFilePreview {
            relative_path: rel_path.replace('\\', "/"),
            name,
            mime_type: mime_type.into(),
            size_bytes,
            is_binary: true,
            text_content: None,
            data_url: Some(format!("data:{mime_type};base64,{b64}")),
        });
    }

    let bytes = fs::read(&target).map_err(|e| format!("Failed reading file: {e}"))?;
    let truncated = bytes.len() > MAX_PREVIEW_TEXT_BYTES;
    let slice = if truncated {
        &bytes[..MAX_PREVIEW_TEXT_BYTES]
    } else {
        &bytes[..]
    };
    let mut text = String::from_utf8_lossy(slice).to_string();
    if truncated {
        text.push_str("\n\n[Preview truncated at 512 KB]");
    }
    let data_url = if ext == "svg" {
        Some(format!(
            "data:image/svg+xml;base64,{}",
            BASE64_STANDARD.encode(&bytes)
        ))
    } else {
        None
    };

    Ok(WorkspaceFilePreview {
        relative_path: rel_path.replace('\\', "/"),
        name,
        mime_type: mime_type.into(),
        size_bytes,
        is_binary: false,
        text_content: Some(text),
        data_url,
    })
}

pub async fn execute_tool(
    app: &AppHandle,
    state: &AppState,
    bot_id: &str,
    workspace_dir: &str,
    tool_name: &str,
    args: &Value,
    delegation: &DelegationContext,
) -> Result<String, String> {
    let ws_root = PathBuf::from(workspace_dir);

    match tool_name {
        "list_files" => {
            let rel = args.get("path").and_then(|v| v.as_str()).unwrap_or(".");
            let entries = list_workspace_dir(&ws_root, rel)?;
            if entries.is_empty() {
                return Ok("(Workspace directory is empty)".into());
            }
            let lines: Vec<String> = entries
                .into_iter()
                .map(|e| {
                    if e.is_dir {
                        format!("[DIR]  {}/", e.relative_path)
                    } else {
                        format!("[FILE] {} ({} bytes)", e.relative_path, e.size)
                    }
                })
                .collect();
            Ok(lines.join("\n"))
        }
        "read_file" => {
            let rel = args
                .get("path")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'path' argument".to_string())?;
            let text = read_workspace_file_plain(&ws_root, rel)?;
            let start = args
                .get("start_line")
                .and_then(|v| v.as_u64())
                .map(|n| n.max(1) as usize);
            let end = args.get("end_line").and_then(|v| v.as_u64()).map(|n| n as usize);

            let lines: Vec<&str> = text.lines().collect();
            let s_idx = start.unwrap_or(1).saturating_sub(1).min(lines.len());
            let e_idx = end.unwrap_or(lines.len()).min(lines.len());
            let mut out = String::new();
            for (idx, line) in lines[s_idx..e_idx].iter().enumerate() {
                out.push_str(&format!("{:>4} | {}\n", s_idx + idx + 1, line));
            }
            if out.is_empty() {
                out = "(Empty file or line range)".into();
            }
            Ok(out)
        }
        "write_file" => {
            let rel = args
                .get("path")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'path' argument".to_string())?;
            let content = args
                .get("content")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'content' argument".to_string())?;
            let target = resolve_workspace_path(&ws_root, rel)?;
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("Failed to create folder: {e}"))?;
            }
            fs::write(&target, content).map_err(|e| format!("Failed to write file: {e}"))?;
            let _ = app.emit("bot:files_updated", json!({ "botId": bot_id }));
            Ok(format!("Wrote {} bytes to {}", content.len(), rel))
        }
        "delete_file" => {
            let rel = args
                .get("path")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'path' argument".to_string())?;
            let target = resolve_workspace_path(&ws_root, rel)?;
            if !target.exists() {
                return Err(format!("File not found: {rel}"));
            }
            if target.is_dir() {
                fs::remove_dir_all(&target).map_err(|e| format!("Failed to remove dir: {e}"))?;
            } else {
                fs::remove_file(&target).map_err(|e| format!("Failed to delete file: {e}"))?;
            }
            let _ = app.emit("bot:files_updated", json!({ "botId": bot_id }));
            Ok(format!("Deleted {rel}"))
        }
        "run_command" => {
            let cmd = args
                .get("command")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'command' argument".to_string())?;
            let sub = args.get("working_dir").and_then(|v| v.as_str()).unwrap_or(".");
            let cwd = resolve_workspace_path(&ws_root, sub)?;
            if !cwd.is_dir() {
                return Err("working_dir is not a directory".into());
            }

            let mut command = tokio::process::Command::new("powershell.exe");
            command
                .args(["-NoProfile", "-NonInteractive", "-Command", cmd])
                .current_dir(&cwd);

            #[cfg(target_os = "windows")]
            {
                const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                command.creation_flags(CREATE_NO_WINDOW);
            }

            let output = tokio::time::timeout(Duration::from_secs(30), command.output())
                .await
                .map_err(|_| "Command timed out after 30 seconds".to_string())?
                .map_err(|e| format!("Failed to spawn PowerShell: {e}"))?;

            let stdout = String::from_utf8_lossy(&output.stdout);
            let stderr = String::from_utf8_lossy(&output.stderr);
            let code = output.status.code().unwrap_or(-1);

            let mut combined = format!("Exit code: {code}\n");
            if !stdout.trim().is_empty() {
                combined.push_str(&format!("--- stdout ---\n{stdout}\n"));
            }
            if !stderr.trim().is_empty() {
                combined.push_str(&format!("--- stderr ---\n{stderr}\n"));
            }
            if combined.len() > MAX_CMD_BYTES {
                combined = format!(
                    "{}\n\n[Output truncated at 32 KB]",
                    truncate_chars(&combined, MAX_CMD_BYTES)
                );
            }
            Ok(combined)
        }
        "web_fetch" => {
            let url = args
                .get("url")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'url' argument".to_string())?;
            if !(url.starts_with("http://") || url.starts_with("https://")) {
                return Err("Only http:// and https:// URLs are supported".into());
            }
            let resp = state
                .http
                .get(url)
                .timeout(Duration::from_secs(15))
                .send()
                .await
                .map_err(|e| format!("Fetch failed: {e}"))?;
            let status = resp.status();
            let raw = resp
                .text()
                .await
                .map_err(|e| format!("Failed reading response: {e}"))?;
            if !status.is_success() {
                return Err(format!("HTTP {status} fetching {url}"));
            }
            let cleaned = strip_html_to_text(&raw);
            Ok(truncate_chars(&cleaned, MAX_WEB_BYTES))
        }
        "save_memory" => {
            let key = args
                .get("key")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'key' argument".to_string())?;
            let content = args
                .get("content")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'content' argument".to_string())?;
            {
                let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
                db::upsert_memory(&conn, bot_id, key, content)?;
            }
            let _ = app.emit("bot:memories_updated", json!({ "botId": bot_id }));
            Ok(format!("Saved memory `{key}`"))
        }
        "delete_memory" => {
            let key = args
                .get("key")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing 'key' argument".to_string())?;
            let removed = {
                let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
                db::delete_memory_by_key(&conn, bot_id, key)?
            };
            let _ = app.emit("bot:memories_updated", json!({ "botId": bot_id }));
            if removed {
                Ok(format!("Deleted memory `{key}`"))
            } else {
                Ok(format!("No memory found for key `{key}`"))
            }
        }
        "list_bots" => {
            let bots = {
                let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
                db::list_bots(&conn)?
            };
            if bots.is_empty() {
                return Ok("No bots currently exist in the roster.".into());
            }
            let lines: Vec<String> = bots
                .into_iter()
                .map(|b| {
                    let marker = if b.id == bot_id { " (you)" } else { "" };
                    let engine = b
                        .provider_id
                        .as_deref()
                        .unwrap_or("global-default");
                    let mdl = b.model.as_deref().unwrap_or("default");
                    format!(
                        "- {}{} [id: {}] — {} | avatar: {} | status: {} | engine: {}/{}",
                        b.name, marker, b.id, b.role, b.avatar_shape, b.status, engine, mdl
                    )
                })
                .collect();
            Ok(lines.join("\n"))
        }
        "create_bot" => {
            let name = args
                .get("name")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Missing 'name' argument".to_string())?;
            let system_prompt = args
                .get("system_prompt")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Missing 'system_prompt' argument".to_string())?;
            let role = args
                .get("role")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("AI Teammate");
            let avatar_raw = args
                .get("avatar")
                .and_then(|v| v.as_str())
                .unwrap_or("classic")
                .trim()
                .to_lowercase();
            let avatar = if matches!(
                avatar_raw.as_str(),
                "classic" | "noir" | "shades" | "pixel" | "coder" | "boss" | "sketch" | "film"
            ) {
                avatar_raw
            } else {
                "classic".to_string()
            };
            let engine = args
                .get("engine")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_lowercase());
            let provider_id = match engine.as_deref() {
                Some("agy") | Some("agy-cli") => Some("agy-cli".to_string()),
                _ => None,
            };
            let model = args
                .get("model")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from);

            let (caller_name, created) = {
                let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
                let caller_name = db::get_bot(&conn, bot_id)?
                    .map(|b| b.name)
                    .unwrap_or_else(|| "Bot".into());
                if let Some(existing) = db::find_bot_by_name_or_id(&conn, name)? {
                    return Err(format!(
                        "A bot named '{}' already exists (id: {})",
                        existing.name, existing.id
                    ));
                }
                let sections = db::list_sections(&conn)?;
                let section_id = sections
                    .first()
                    .map(|s| s.id.clone())
                    .unwrap_or_else(|| "sec-bots".into());

                let created = db::create_bot(
                    &conn,
                    &state.app_data_dir,
                    CreateBotInput {
                        name: name.to_string(),
                        role: role.to_string(),
                        avatar_shape: avatar,
                        accent_color: "#F4F4F6".into(),
                        section_id,
                        system_prompt: system_prompt.to_string(),
                        provider_id,
                        model,
                        temperature: None,
                        max_steps: None,
                        approval_mode: None,
                        enabled_tools: None,
                        reasoning_effort: None,
                    },
                )?;
                let ev = TeamEvent {
                    id: Uuid::new_v4().to_string(),
                    event_type: "spawn".into(),
                    from_bot_id: bot_id.to_string(),
                    from_bot_name: caller_name.clone(),
                    to_bot_id: Some(created.id.clone()),
                    to_bot_name: Some(created.name.clone()),
                    summary: format!("Spawned {} ({})", created.name, created.role),
                    status: "completed".into(),
                    duration_ms: 0,
                    created_at: db::now_iso(),
                };
                let _ = db::insert_team_event(&conn, &ev);
                let _ = app.emit("team:event", &ev);
                (caller_name, created)
            };

            let _ = caller_name;
            let _ = app.emit("bots:updated", json!({ "botId": created.id }));
            Ok(format!(
                "Created bot '{}' (id: {}, role: {}, workspace: {})",
                created.name, created.id, created.role, created.workspace_dir
            ))
        }
        "message_bot" => {
            let target_query = args
                .get("bot")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Missing 'bot' argument".to_string())?;
            let message_text = args
                .get("message")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Missing 'message' argument".to_string())?;

            let (caller_name, target_bot) = {
                let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
                let caller = db::get_bot(&conn, bot_id)?
                    .map(|b| b.name)
                    .unwrap_or_else(|| "Teammate".into());
                let target = db::find_bot_by_name_or_id(&conn, target_query)?
                    .ok_or_else(|| format!("Target bot '{target_query}' not found"))?;
                (caller, target)
            };

            if target_bot.id == bot_id {
                return Err("A bot cannot message itself".into());
            }

            let ev_id = Uuid::new_v4().to_string();
            let ev = TeamEvent {
                id: ev_id.clone(),
                event_type: "message".into(),
                from_bot_id: bot_id.to_string(),
                from_bot_name: caller_name.clone(),
                to_bot_id: Some(target_bot.id.clone()),
                to_bot_name: Some(target_bot.name.clone()),
                summary: truncate_chars(message_text, 140),
                status: "active".into(),
                duration_ms: 0,
                created_at: db::now_iso(),
            };
            if let Ok(conn) = state.db.lock() {
                let _ = db::insert_team_event(&conn, &ev);
            }
            let _ = app.emit("team:event", &ev);
            let started = Instant::now();

            let next_ctx = delegation.child(bot_id.to_string(), caller_name);
            let res = agent::run_bot_turn_delegated(
                app.clone(),
                state,
                target_bot.id.clone(),
                message_text.to_string(),
                None,
                next_ctx,
            )
            .await;

            let dur = started.elapsed().as_millis() as i64;
            match res {
                Ok(reply) => {
                    let done_ev = TeamEvent {
                        status: "completed".into(),
                        duration_ms: dur,
                        ..ev
                    };
                    if let Ok(conn) = state.db.lock() {
                        let _ = db::update_team_event(
                            &conn,
                            &ev_id,
                            "completed",
                            &done_ev.summary,
                            dur,
                        );
                    }
                    let _ = app.emit("team:event", &done_ev);
                    Ok(format!("[Reply from {}]:\n{}", target_bot.name, reply.content))
                }
                Err(err) => {
                    let err_summary = truncate_chars(&err, 140);
                    let err_ev = TeamEvent {
                        status: "error".into(),
                        summary: err_summary.clone(),
                        duration_ms: dur,
                        ..ev
                    };
                    if let Ok(conn) = state.db.lock() {
                        let _ = db::update_team_event(&conn, &ev_id, "error", &err_summary, dur);
                    }
                    let _ = app.emit("team:event", &err_ev);
                    Err(err)
                }
            }
        }
        "read_bot_chat" => {
            let target_query = args
                .get("bot")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Missing 'bot' argument".to_string())?;
            let limit = args
                .get("limit")
                .and_then(|v| v.as_i64())
                .unwrap_or(10)
                .clamp(1, 30);

            let (caller_name, target_bot, msgs) = {
                let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
                let caller = db::get_bot(&conn, bot_id)?
                    .map(|b| b.name)
                    .unwrap_or_else(|| "Bot".into());
                let target = db::find_bot_by_name_or_id(&conn, target_query)?
                    .ok_or_else(|| format!("Bot '{target_query}' not found"))?;
                let msgs = db::list_messages(&conn, &target.id, limit)?;
                (caller, target, msgs)
            };

            let ev = TeamEvent {
                id: Uuid::new_v4().to_string(),
                event_type: "read".into(),
                from_bot_id: bot_id.to_string(),
                from_bot_name: caller_name,
                to_bot_id: Some(target_bot.id.clone()),
                to_bot_name: Some(target_bot.name.clone()),
                summary: format!("Read {} recent message(s) from {}", msgs.len(), target_bot.name),
                status: "completed".into(),
                duration_ms: 0,
                created_at: db::now_iso(),
            };
            if let Ok(conn) = state.db.lock() {
                let _ = db::insert_team_event(&conn, &ev);
            }
            let _ = app.emit("team:event", &ev);

            if msgs.is_empty() {
                return Ok(format!("{} has no chat messages yet.", target_bot.name));
            }
            let lines: Vec<String> = msgs
                .into_iter()
                .map(|m| {
                    let who = if m.role == "user" {
                        m.sender_bot_name
                            .map(|n| format!("Bot:{n}"))
                            .unwrap_or_else(|| "User".into())
                    } else {
                        target_bot.name.clone()
                    };
                    format!("[{who}] {}", truncate_chars(&m.content, 600))
                })
                .collect();
            Ok(lines.join("\n\n"))
        }
        "update_todos" => {
            let arr = args
                .get("todos")
                .and_then(|v| v.as_array())
                .ok_or_else(|| "Missing 'todos' array argument".to_string())?;
            let items: Vec<TodoInput> = arr
                .iter()
                .filter_map(|item| {
                    let title = item.get("title").and_then(|t| t.as_str())?.trim().to_string();
                    if title.is_empty() {
                        return None;
                    }
                    let status = item
                        .get("status")
                        .and_then(|s| s.as_str())
                        .unwrap_or("pending")
                        .to_string();
                    Some(TodoInput { title, status })
                })
                .collect();

            let updated = {
                let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
                db::replace_todos(&conn, bot_id, &items)?
            };
            let _ = app.emit(
                "bot:todos_updated",
                json!({ "botId": bot_id, "todos": updated }),
            );
            if updated.is_empty() {
                Ok("Cleared To-Do list.".into())
            } else {
                let lines: Vec<String> = updated
                    .iter()
                    .map(|t| format!("[{}] {}", t.status, t.title))
                    .collect();
                Ok(format!("Updated {} goal(s):\n{}", updated.len(), lines.join("\n")))
            }
        }
        other => {
            if crate::plugins::is_plugin_tool(other) {
                crate::plugins::execute_plugin_tool(state, other, args).await
            } else {
                Err(format!("Unknown tool: {other}"))
            }
        }
    }
}

fn strip_html_to_text(input: &str) -> String {
    let lower = input.to_lowercase();
    if !lower.contains("<html") && !lower.contains("<body") && !lower.contains("<div") {
        return input.trim().to_string();
    }

    // Remove <script> and <style> blocks first
    let mut cleaned = remove_tag_blocks(input, "script");
    cleaned = remove_tag_blocks(&cleaned, "style");

    let mut out = String::with_capacity(cleaned.len() / 2);
    let mut in_tag = false;
    let mut last_space = false;

    for ch in cleaned.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                if !last_space {
                    out.push(' ');
                    last_space = true;
                }
            }
            _ if !in_tag => {
                if ch == '\n' || ch == '\r' {
                    if !out.ends_with('\n') {
                        out.push('\n');
                    }
                    last_space = true;
                } else if ch.is_whitespace() {
                    if !last_space {
                        out.push(' ');
                        last_space = true;
                    }
                } else {
                    out.push(ch);
                    last_space = false;
                }
            }
            _ => {}
        }
    }

    out.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .trim()
        .to_string()
}

fn remove_tag_blocks(html: &str, tag: &str) -> String {
    let open = format!("<{tag}");
    let close = format!("</{tag}>");
    let mut result = String::with_capacity(html.len());
    let mut rest = html;

    while let Some(start) = rest.to_lowercase().find(&open) {
        result.push_str(&rest[..start]);
        let after_open = &rest[start..];
        if let Some(end) = after_open.to_lowercase().find(&close) {
            rest = &after_open[end + close.len()..];
        } else {
            rest = "";
            break;
        }
    }
    result.push_str(rest);
    result
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        format!("{}...", s.chars().take(max_chars).collect::<String>())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn path_jail_blocks_traversal() {
        let root = std::env::temp_dir().join(format!("michi_jail_{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();

        assert!(resolve_workspace_path(&root, "notes/todo.md").is_ok());
        assert!(resolve_workspace_path(&root, ".").is_ok());
        assert!(resolve_workspace_path(&root, "../secret.txt").is_err());
        assert!(resolve_workspace_path(&root, "a/../../secret.txt").is_err());
        assert!(resolve_workspace_path(&root, "C:\\Windows\\win.ini").is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn approval_policies_match_spec() {
        assert!(!requires_approval("autonomous", "run_command", false));
        assert!(requires_approval("always", "read_file", false));
        assert!(!requires_approval("always", "read_file", true));
        assert!(requires_approval("sensitive", "run_command", false));
        assert!(requires_approval("sensitive", "write_file", false));
        assert!(requires_approval("sensitive", "delete_file", false));
        assert!(!requires_approval("sensitive", "read_file", false));
        assert!(!requires_approval("sensitive", "list_files", false));
        assert!(!requires_approval("sensitive", "web_fetch", false));
        assert!(!requires_approval("sensitive", "save_memory", false));
    }
}
