use std::process::Stdio;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::Utc;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use uuid::Uuid;

use crate::db;
use crate::llm::LlmToolSpec;
use crate::models::{PluginConfig, PluginTestResult};
use crate::state::AppState;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn tools_for_plugin_kind(kind: &str) -> Vec<String> {
    match kind {
        "gmail" => vec!["gmail_search".into(), "gmail_read".into(), "gmail_send".into()],
        "gcalendar" => vec!["gcal_list_events".into(), "gcal_create_event".into()],
        "github" => vec![
            "github_list_repos".into(),
            "github_list_issues".into(),
            "github_create_issue".into(),
        ],
        "notion" => vec![
            "notion_search".into(),
            "notion_read_page".into(),
            "notion_create_page".into(),
        ],
        "slack" => vec!["slack_list_channels".into(), "slack_post_message".into()],
        "discord" => vec!["discord_send_message".into()],
        "linear" => vec!["linear_list_issues".into(), "linear_create_issue".into()],
        "web_search" => vec!["web_search".into()],
        "custom_webhook" => vec!["custom_http_call".into()],
        _ => vec![],
    }
}

pub fn default_plugin_catalog() -> Vec<PluginConfig> {
    let now = db::now_iso();
    vec![
        PluginConfig {
            id: "plug-gmail".into(),
            name: "Google Gmail".into(),
            kind: "gmail".into(),
            category: "Communication".into(),
            description: "Search inbox threads, read emails cleanly, and send replies or messages via Google OAuth.".into(),
            enabled: false,
            config_json: json!({
                "clientId": "",
                "clientSecret": "",
                "accessToken": "",
                "refreshToken": "",
                "expiresAt": 0,
                "userEmail": ""
            })
            .to_string(),
            status: "disconnected".into(),
            last_error: None,
            tools: tools_for_plugin_kind("gmail"),
            updated_at: now.clone(),
        },
        PluginConfig {
            id: "plug-gcalendar".into(),
            name: "Google Calendar".into(),
            kind: "gcalendar".into(),
            category: "Productivity".into(),
            description: "Inspect upcoming meetings and schedule new Google Calendar events via OAuth.".into(),
            enabled: false,
            config_json: json!({
                "clientId": "",
                "clientSecret": "",
                "accessToken": "",
                "refreshToken": "",
                "expiresAt": 0,
                "userEmail": ""
            })
            .to_string(),
            status: "disconnected".into(),
            last_error: None,
            tools: tools_for_plugin_kind("gcalendar"),
            updated_at: now.clone(),
        },
        PluginConfig {
            id: "plug-github".into(),
            name: "GitHub".into(),
            kind: "github".into(),
            category: "Developer".into(),
            description: "List repositories, inspect issues, and open new issues using a PAT or your local `gh` CLI token.".into(),
            enabled: false,
            config_json: json!({
                "token": "",
                "defaultOwner": ""
            })
            .to_string(),
            status: "disconnected".into(),
            last_error: None,
            tools: tools_for_plugin_kind("github"),
            updated_at: now.clone(),
        },
        PluginConfig {
            id: "plug-notion".into(),
            name: "Notion".into(),
            kind: "notion".into(),
            category: "Productivity".into(),
            description: "Search Notion pages and databases, read page blocks, and create structured notes.".into(),
            enabled: false,
            config_json: json!({
                "apiKey": ""
            })
            .to_string(),
            status: "disconnected".into(),
            last_error: None,
            tools: tools_for_plugin_kind("notion"),
            updated_at: now.clone(),
        },
        PluginConfig {
            id: "plug-slack".into(),
            name: "Slack".into(),
            kind: "slack".into(),
            category: "Communication".into(),
            description: "List channels and post updates via a Slack Bot Token or Incoming Webhook.".into(),
            enabled: false,
            config_json: json!({
                "botToken": "",
                "webhookUrl": ""
            })
            .to_string(),
            status: "disconnected".into(),
            last_error: None,
            tools: tools_for_plugin_kind("slack"),
            updated_at: now.clone(),
        },
        PluginConfig {
            id: "plug-discord".into(),
            name: "Discord".into(),
            kind: "discord".into(),
            category: "Communication".into(),
            description: "Send formatted messages and alerts to any Discord channel using a webhook URL.".into(),
            enabled: false,
            config_json: json!({
                "webhookUrl": "",
                "botUsername": "Michi Bot"
            })
            .to_string(),
            status: "disconnected".into(),
            last_error: None,
            tools: tools_for_plugin_kind("discord"),
            updated_at: now.clone(),
        },
        PluginConfig {
            id: "plug-linear".into(),
            name: "Linear".into(),
            kind: "linear".into(),
            category: "Developer".into(),
            description: "Query Linear issues and create new tracked tasks with your Linear personal API key.".into(),
            enabled: false,
            config_json: json!({
                "apiKey": ""
            })
            .to_string(),
            status: "disconnected".into(),
            last_error: None,
            tools: tools_for_plugin_kind("linear"),
            updated_at: now.clone(),
        },
        PluginConfig {
            id: "plug-websearch".into(),
            name: "Web Search".into(),
            kind: "web_search".into(),
            category: "Research".into(),
            description: "Give bots live internet search via DuckDuckGo (no API key needed) or optional Brave / Tavily keys.".into(),
            enabled: false,
            config_json: json!({
                "engine": "duckduckgo",
                "apiKey": ""
            })
            .to_string(),
            status: "connected".into(),
            last_error: None,
            tools: tools_for_plugin_kind("web_search"),
            updated_at: now.clone(),
        },
        PluginConfig {
            id: "plug-webhook".into(),
            name: "Custom HTTP / Webhook".into(),
            kind: "custom_webhook".into(),
            category: "Custom".into(),
            description: "Connect any internal REST API or webhook endpoint with custom base URL and auth header.".into(),
            enabled: false,
            config_json: json!({
                "baseUrl": "",
                "authHeader": "Authorization",
                "authValue": ""
            })
            .to_string(),
            status: "disconnected".into(),
            last_error: None,
            tools: tools_for_plugin_kind("custom_webhook"),
            updated_at: now,
        },
    ]
}

pub fn is_plugin_tool(name: &str) -> bool {
    matches!(
        name,
        "gmail_search"
            | "gmail_read"
            | "gmail_send"
            | "gcal_list_events"
            | "gcal_create_event"
            | "github_list_repos"
            | "github_list_issues"
            | "github_create_issue"
            | "notion_search"
            | "notion_read_page"
            | "notion_create_page"
            | "slack_list_channels"
            | "slack_post_message"
            | "discord_send_message"
            | "linear_list_issues"
            | "linear_create_issue"
            | "web_search"
            | "custom_http_call"
    )
}

pub fn is_sensitive_plugin_tool(name: &str) -> bool {
    matches!(
        name,
        "gmail_send"
            | "gcal_create_event"
            | "github_create_issue"
            | "notion_create_page"
            | "slack_post_message"
            | "discord_send_message"
            | "linear_create_issue"
            | "custom_http_call"
    )
}

pub fn summarize_plugin_tool(tool_name: &str, args: &Value) -> Option<String> {
    let s = |k: &str| args.get(k).and_then(|v| v.as_str()).unwrap_or("");
    let res = match tool_name {
        "gmail_search" => format!("Search Gmail: {}", s("query")),
        "gmail_read" => format!("Read Gmail message `{}`", s("message_id")),
        "gmail_send" => format!("Send email to {} ({})", s("to"), s("subject")),
        "gcal_list_events" => "List upcoming Google Calendar events".into(),
        "gcal_create_event" => format!("Create calendar event `{}`", s("summary")),
        "github_list_repos" => "List GitHub repositories".into(),
        "github_list_issues" => format!("List GitHub issues in `{}`", s("repo")),
        "github_create_issue" => format!("Create GitHub issue in `{}`: {}", s("repo"), s("title")),
        "notion_search" => format!("Search Notion: {}", s("query")),
        "notion_read_page" => format!("Read Notion page `{}`", s("page_id")),
        "notion_create_page" => format!("Create Notion page `{}`", s("title")),
        "slack_list_channels" => "List Slack channels".into(),
        "slack_post_message" => format!("Post Slack message to `{}`", s("channel")),
        "discord_send_message" => "Send Discord webhook message".into(),
        "linear_list_issues" => "List Linear issues".into(),
        "linear_create_issue" => format!("Create Linear issue `{}`", s("title")),
        "web_search" => format!("Search web for `{}`", s("query")),
        "custom_http_call" => format!("HTTP {} {}", s("method"), s("path")),
        _ => return None,
    };
    Some(res)
}

pub fn get_enabled_plugin_tool_specs(enabled_plugins: &[PluginConfig]) -> Vec<LlmToolSpec> {
    let has_kind = |k: &str| enabled_plugins.iter().any(|p| p.enabled && p.kind == k);
    let mut specs = Vec::new();

    if has_kind("gmail") {
        specs.push(LlmToolSpec {
            name: "gmail_search".into(),
            description: "Search Gmail inbox using standard Gmail query syntax (e.g. 'is:unread', 'from:alice').".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Gmail search query string." },
                    "max_results": { "type": "integer", "description": "Max messages to return (1-20, default 10)." }
                },
                "required": ["query"]
            }),
        });
        specs.push(LlmToolSpec {
            name: "gmail_read".into(),
            description: "Read full text body and headers of a Gmail message by ID.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "message_id": { "type": "string", "description": "Gmail message ID returned by gmail_search." }
                },
                "required": ["message_id"]
            }),
        });
        specs.push(LlmToolSpec {
            name: "gmail_send".into(),
            description: "Send an email from the connected Gmail account.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "to": { "type": "string", "description": "Recipient email address." },
                    "subject": { "type": "string", "description": "Email subject line." },
                    "body": { "type": "string", "description": "Plain text email body." }
                },
                "required": ["to", "subject", "body"]
            }),
        });
    }

    if has_kind("gcalendar") {
        specs.push(LlmToolSpec {
            name: "gcal_list_events".into(),
            description: "List upcoming events from the user's primary Google Calendar.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "max_results": { "type": "integer", "description": "Max events to return (default 10)." },
                    "time_min": { "type": "string", "description": "Optional RFC3339 lower bound timestamp (defaults to now)." }
                }
            }),
        });
        specs.push(LlmToolSpec {
            name: "gcal_create_event".into(),
            description: "Create a new event on the user's primary Google Calendar.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "summary": { "type": "string", "description": "Event title." },
                    "start_iso": { "type": "string", "description": "RFC3339 start datetime (e.g. 2026-12-12T10:00:00+01:00)." },
                    "end_iso": { "type": "string", "description": "RFC3339 end datetime." },
                    "description": { "type": "string", "description": "Optional event notes." }
                },
                "required": ["summary", "start_iso", "end_iso"]
            }),
        });
    }

    if has_kind("github") {
        specs.push(LlmToolSpec {
            name: "github_list_repos".into(),
            description: "List GitHub repositories for a user/owner or the authenticated user.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "owner": { "type": "string", "description": "Optional GitHub username or org." }
                }
            }),
        });
        specs.push(LlmToolSpec {
            name: "github_list_issues".into(),
            description: "List open or closed issues in a GitHub repository (owner/repo).".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "repo": { "type": "string", "description": "Repository slug 'owner/repo'." },
                    "state": { "type": "string", "enum": ["open", "closed", "all"] }
                },
                "required": ["repo"]
            }),
        });
        specs.push(LlmToolSpec {
            name: "github_create_issue".into(),
            description: "Create a new GitHub issue in 'owner/repo'.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "repo": { "type": "string" },
                    "title": { "type": "string" },
                    "body": { "type": "string" }
                },
                "required": ["repo", "title"]
            }),
        });
    }

    if has_kind("notion") {
        specs.push(LlmToolSpec {
            name: "notion_search".into(),
            description: "Search Notion pages and databases accessible to the integration.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "query": { "type": "string" }
                },
                "required": ["query"]
            }),
        });
        specs.push(LlmToolSpec {
            name: "notion_read_page".into(),
            description: "Read metadata and block content from a Notion page ID.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "page_id": { "type": "string" }
                },
                "required": ["page_id"]
            }),
        });
        specs.push(LlmToolSpec {
            name: "notion_create_page".into(),
            description: "Create a child Notion page under an existing parent page or database ID.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "parent_id": { "type": "string" },
                    "title": { "type": "string" },
                    "content": { "type": "string" }
                },
                "required": ["parent_id", "title", "content"]
            }),
        });
    }

    if has_kind("slack") {
        specs.push(LlmToolSpec {
            name: "slack_list_channels".into(),
            description: "List public Slack channels in the connected workspace.".into(),
            parameters: json!({
                "type": "object",
                "properties": {}
            }),
        });
        specs.push(LlmToolSpec {
            name: "slack_post_message".into(),
            description: "Post a message to a Slack channel ID/name or webhook.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "channel": { "type": "string", "description": "Channel ID or name (required when using Bot Token)." },
                    "text": { "type": "string", "description": "Message text." }
                },
                "required": ["text"]
            }),
        });
    }

    if has_kind("discord") {
        specs.push(LlmToolSpec {
            name: "discord_send_message".into(),
            description: "Send a message to the configured Discord webhook channel.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "content": { "type": "string", "description": "Discord markdown message text." }
                },
                "required": ["content"]
            }),
        });
    }

    if has_kind("linear") {
        specs.push(LlmToolSpec {
            name: "linear_list_issues".into(),
            description: "List recent Linear issues assigned or visible to the API key.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "limit": { "type": "integer", "description": "Max issues (default 15)." }
                }
            }),
        });
        specs.push(LlmToolSpec {
            name: "linear_create_issue".into(),
            description: "Create a new Linear issue (requires team_id or uses first active team).".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "title": { "type": "string" },
                    "description": { "type": "string" },
                    "team_id": { "type": "string", "description": "Optional Linear team ID." }
                },
                "required": ["title"]
            }),
        });
    }

    if has_kind("web_search") {
        specs.push(LlmToolSpec {
            name: "web_search".into(),
            description: "Search the live web and return top page titles, URLs, and snippets.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "query": { "type": "string" },
                    "max_results": { "type": "integer", "description": "Default 6." }
                },
                "required": ["query"]
            }),
        });
    }

    if has_kind("custom_webhook") {
        specs.push(LlmToolSpec {
            name: "custom_http_call".into(),
            description: "Call the configured Custom HTTP / Webhook base URL at a relative path.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "method": { "type": "string", "enum": ["GET", "POST", "PUT", "PATCH", "DELETE"] },
                    "path": { "type": "string", "description": "Relative endpoint path, e.g. '/items'." },
                    "body": { "type": "object", "description": "Optional JSON request body." }
                },
                "required": ["method", "path"]
            }),
        });
    }

    specs
}

fn find_enabled_plugin_by_kind(state: &AppState, kind: &str) -> Result<(PluginConfig, Value), String> {
    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    let all = db::list_enabled_plugins(&conn)?;
    let plug = all
        .into_iter()
        .find(|p| p.kind == kind)
        .ok_or_else(|| format!("Plugin '{kind}' is not enabled. Enable & configure it in Plugins."))?;
    let cfg: Value = serde_json::from_str(&plug.config_json).unwrap_or_else(|_| json!({}));
    Ok((plug, cfg))
}

fn cfg_str(cfg: &Value, key: &str) -> String {
    cfg.get(key)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string()
}

pub fn encode_rfc2822_base64url(to: &str, subject: &str, body: &str) -> String {
    let clean_to = to.replace(['\r', '\n'], "");
    let clean_subj = subject.replace(['\r', '\n'], "");
    let raw = format!(
        "To: {clean_to}\r\nSubject: {clean_subj}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=\"UTF-8\"\r\n\r\n{body}"
    );
    URL_SAFE_NO_PAD.encode(raw.as_bytes())
}

fn decode_google_body_part(part: &Value) -> String {
    let mut out = String::new();
    let mime = part.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
    if (mime == "text/plain" || mime.is_empty()) && part.get("body").and_then(|b| b.get("data")).is_some() {
        if let Some(data) = part.get("body").and_then(|b| b.get("data")).and_then(|v| v.as_str()) {
            if let Ok(bytes) = URL_SAFE_NO_PAD.decode(data) {
                let text = String::from_utf8_lossy(&bytes).to_string();
                if !text.trim().is_empty() {
                    out.push_str(&text);
                }
            }
        }
    }
    if out.is_empty() {
        if let Some(parts) = part.get("parts").and_then(|v| v.as_array()) {
            for p in parts {
                let sub = decode_google_body_part(p);
                if !sub.is_empty() {
                    if !out.is_empty() {
                        out.push('\n');
                    }
                    out.push_str(&sub);
                }
            }
        }
    }
    out
}

async fn ensure_google_access_token(
    state: &AppState,
    plug: &PluginConfig,
    cfg: &Value,
) -> Result<String, String> {
    let access_token = cfg_str(cfg, "accessToken");
    let refresh_token = cfg_str(cfg, "refreshToken");
    let client_id = cfg_str(cfg, "clientId");
    let client_secret = cfg_str(cfg, "clientSecret");
    let expires_at = cfg.get("expiresAt").and_then(|v| v.as_i64()).unwrap_or(0);
    let now_ts = Utc::now().timestamp();

    if !access_token.is_empty() && (expires_at == 0 || now_ts + 60 < expires_at) {
        return Ok(access_token);
    }
    if refresh_token.is_empty() || client_id.is_empty() {
        if !access_token.is_empty() {
            return Ok(access_token);
        }
        return Err(format!(
            "{} is not authenticated. Open Plugins and click 'Sign in with Google' (or provide an access token).",
            plug.name
        ));
    }

    let mut form = vec![
        ("client_id", client_id),
        ("refresh_token", refresh_token),
        ("grant_type", "refresh_token".to_string()),
    ];
    if !client_secret.is_empty() {
        form.push(("client_secret", client_secret));
    }

    let resp = state
        .http
        .post("https://oauth2.googleapis.com/token")
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("Google token refresh failed: {e}"))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Google OAuth refresh rejected: {body}"));
    }

    let tok: Value = resp.json().await.map_err(|e| e.to_string())?;
    let new_access = tok
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing access_token in Google refresh response".to_string())?
        .to_string();
    let expires_in = tok.get("expires_in").and_then(|v| v.as_i64()).unwrap_or(3600);

    let mut next_cfg = cfg.clone();
    if let Some(obj) = next_cfg.as_object_mut() {
        obj.insert("accessToken".into(), json!(new_access));
        obj.insert("expiresAt".into(), json!(Utc::now().timestamp() + expires_in));
    }
    if let Ok(conn) = state.db.lock() {
        let _ = db::update_plugin_config_and_status(
            &conn,
            &plug.id,
            plug.enabled,
            &next_cfg.to_string(),
            "connected",
            None,
        );
    }

    Ok(new_access)
}

pub async fn execute_plugin_tool(
    state: &AppState,
    tool_name: &str,
    args: &Value,
) -> Result<String, String> {
    match tool_name {
        "gmail_search" => {
            let (plug, cfg) = find_enabled_plugin_by_kind(state, "gmail")?;
            let token = ensure_google_access_token(state, &plug, &cfg).await?;
            let query = args.get("query").and_then(|v| v.as_str()).unwrap_or("in:inbox");
            let max_results = args.get("max_results").and_then(|v| v.as_u64()).unwrap_or(10).clamp(1, 20);
            let resp = state
                .http
                .get("https://gmail.googleapis.com/gmail/v1/users/me/messages")
                .bearer_auth(&token)
                .query(&[("q", query), ("maxResults", &max_results.to_string())])
                .send()
                .await
                .map_err(|e| format!("Gmail API request failed: {e}"))?;
            if !resp.status().is_success() {
                let err = resp.text().await.unwrap_or_default();
                return Err(format!("Gmail search error: {err}"));
            }
            let data: Value = resp.json().await.map_err(|e| e.to_string())?;
            let msgs = data.get("messages").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            if msgs.is_empty() {
                return Ok(format!("No Gmail messages found for query `{query}`."));
            }
            let mut lines = Vec::new();
            for item in msgs.into_iter().take(10) {
                let Some(id) = item.get("id").and_then(|v| v.as_str()) else { continue };
                let detail = state
                    .http
                    .get(format!("https://gmail.googleapis.com/gmail/v1/users/me/messages/{id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date"))
                    .bearer_auth(&token)
                    .send()
                    .await;
                if let Ok(r) = detail {
                    if let Ok(j) = r.json::<Value>().await {
                        let headers = j.get("payload").and_then(|p| p.get("headers")).and_then(|h| h.as_array());
                        let mut subj = "(no subject)";
                        let mut from = "";
                        let mut date = "";
                        if let Some(hdrs) = headers {
                            for h in hdrs {
                                let k = h.get("name").and_then(|v| v.as_str()).unwrap_or("");
                                let v = h.get("value").and_then(|v| v.as_str()).unwrap_or("");
                                if k.eq_ignore_ascii_case("Subject") { subj = v; }
                                else if k.eq_ignore_ascii_case("From") { from = v; }
                                else if k.eq_ignore_ascii_case("Date") { date = v; }
                            }
                        }
                        let snippet = j.get("snippet").and_then(|v| v.as_str()).unwrap_or("");
                        lines.push(format!("- [id: {id}] **{subj}** | From: {from} | {date}\n  {snippet}"));
                    }
                }
            }
            Ok(lines.join("\n"))
        }
        "gmail_read" => {
            let (plug, cfg) = find_enabled_plugin_by_kind(state, "gmail")?;
            let token = ensure_google_access_token(state, &plug, &cfg).await?;
            let id = args.get("message_id").and_then(|v| v.as_str()).ok_or("Missing 'message_id'")?;
            let resp = state
                .http
                .get(format!("https://gmail.googleapis.com/gmail/v1/users/me/messages/{id}?format=full"))
                .bearer_auth(&token)
                .send()
                .await
                .map_err(|e| format!("Gmail read failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Gmail read error: {}", resp.text().await.unwrap_or_default()));
            }
            let j: Value = resp.json().await.map_err(|e| e.to_string())?;
            let payload = j.get("payload").cloned().unwrap_or(json!({}));
            let mut subj = String::new();
            let mut from = String::new();
            let mut date = String::new();
            if let Some(hdrs) = payload.get("headers").and_then(|v| v.as_array()) {
                for h in hdrs {
                    let k = h.get("name").and_then(|v| v.as_str()).unwrap_or("");
                    let v = h.get("value").and_then(|v| v.as_str()).unwrap_or("");
                    if k.eq_ignore_ascii_case("Subject") { subj = v.to_string(); }
                    else if k.eq_ignore_ascii_case("From") { from = v.to_string(); }
                    else if k.eq_ignore_ascii_case("Date") { date = v.to_string(); }
                }
            }
            let body = decode_google_body_part(&payload);
            let snippet = j.get("snippet").and_then(|v| v.as_str()).unwrap_or("");
            let final_body = if body.trim().is_empty() { snippet } else { body.trim() };
            let capped: String = final_body.chars().take(12000).collect();
            Ok(format!("Subject: {subj}\nFrom: {from}\nDate: {date}\n\n{capped}"))
        }
        "gmail_send" => {
            let (plug, cfg) = find_enabled_plugin_by_kind(state, "gmail")?;
            let token = ensure_google_access_token(state, &plug, &cfg).await?;
            let to = args.get("to").and_then(|v| v.as_str()).ok_or("Missing 'to'")?;
            let subject = args.get("subject").and_then(|v| v.as_str()).ok_or("Missing 'subject'")?;
            let body = args.get("body").and_then(|v| v.as_str()).ok_or("Missing 'body'")?;
            let raw = encode_rfc2822_base64url(to, subject, body);
            let resp = state
                .http
                .post("https://gmail.googleapis.com/gmail/v1/users/me/messages/send")
                .bearer_auth(&token)
                .json(&json!({ "raw": raw }))
                .send()
                .await
                .map_err(|e| format!("Gmail send failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Gmail send error: {}", resp.text().await.unwrap_or_default()));
            }
            let sent: Value = resp.json().await.unwrap_or(json!({}));
            let msg_id = sent.get("id").and_then(|v| v.as_str()).unwrap_or("ok");
            Ok(format!("Email sent to {to} (id: {msg_id})."))
        }
        "gcal_list_events" => {
            let (plug, cfg) = find_enabled_plugin_by_kind(state, "gcalendar")?;
            let token = ensure_google_access_token(state, &plug, &cfg).await?;
            let max_results = args.get("max_results").and_then(|v| v.as_u64()).unwrap_or(10).clamp(1, 25);
            let time_min = args
                .get("time_min")
                .and_then(|v| v.as_str())
                .map(String::from)
                .unwrap_or_else(|| Utc::now().to_rfc3339());
            let resp = state
                .http
                .get("https://www.googleapis.com/calendar/v3/calendars/primary/events")
                .bearer_auth(&token)
                .query(&[
                    ("singleEvents", "true"),
                    ("orderBy", "startTime"),
                    ("timeMin", &time_min),
                    ("maxResults", &max_results.to_string()),
                ])
                .send()
                .await
                .map_err(|e| format!("Google Calendar request failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Calendar API error: {}", resp.text().await.unwrap_or_default()));
            }
            let j: Value = resp.json().await.map_err(|e| e.to_string())?;
            let items = j.get("items").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            if items.is_empty() {
                return Ok("No upcoming Google Calendar events found.".into());
            }
            let lines: Vec<String> = items
                .into_iter()
                .map(|ev| {
                    let sum = ev.get("summary").and_then(|v| v.as_str()).unwrap_or("(Untitled)");
                    let start = ev.get("start").and_then(|s| s.get("dateTime").or_else(|| s.get("date"))).and_then(|v| v.as_str()).unwrap_or("");
                    format!("- {start} — {sum}")
                })
                .collect();
            Ok(lines.join("\n"))
        }
        "gcal_create_event" => {
            let (plug, cfg) = find_enabled_plugin_by_kind(state, "gcalendar")?;
            let token = ensure_google_access_token(state, &plug, &cfg).await?;
            let summary = args.get("summary").and_then(|v| v.as_str()).ok_or("Missing 'summary'")?;
            let start_iso = args.get("start_iso").and_then(|v| v.as_str()).ok_or("Missing 'start_iso'")?;
            let end_iso = args.get("end_iso").and_then(|v| v.as_str()).ok_or("Missing 'end_iso'")?;
            let desc = args.get("description").and_then(|v| v.as_str()).unwrap_or("");
            let resp = state
                .http
                .post("https://www.googleapis.com/calendar/v3/calendars/primary/events")
                .bearer_auth(&token)
                .json(&json!({
                    "summary": summary,
                    "description": desc,
                    "start": { "dateTime": start_iso },
                    "end": { "dateTime": end_iso }
                }))
                .send()
                .await
                .map_err(|e| format!("Calendar create event failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Calendar create error: {}", resp.text().await.unwrap_or_default()));
            }
            let created: Value = resp.json().await.unwrap_or(json!({}));
            let link = created.get("htmlLink").and_then(|v| v.as_str()).unwrap_or("");
            Ok(format!("Created Google Calendar event '{summary}'. {link}"))
        }
        "github_list_repos" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "github")?;
            let token = cfg_str(&cfg, "token");
            let owner = args.get("owner").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty());
            let url = match owner {
                Some(o) => format!("https://api.github.com/users/{o}/repos?sort=updated&per_page=15"),
                None if !token.is_empty() => "https://api.github.com/user/repos?sort=updated&per_page=15".to_string(),
                None => {
                    let def = cfg_str(&cfg, "defaultOwner");
                    if def.is_empty() {
                        return Err("GitHub plugin needs a token or 'owner' parameter.".into());
                    }
                    format!("https://api.github.com/users/{def}/repos?sort=updated&per_page=15")
                }
            };
            let mut req = state.http.get(&url).header("User-Agent", "Michi-Bot/0.5.0");
            if !token.is_empty() {
                req = req.bearer_auth(&token);
            }
            let resp = req.send().await.map_err(|e| format!("GitHub error: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("GitHub API error: {}", resp.text().await.unwrap_or_default()));
            }
            let repos: Vec<Value> = resp.json().await.map_err(|e| e.to_string())?;
            if repos.is_empty() {
                return Ok("No GitHub repositories found.".into());
            }
            Ok(repos
                .into_iter()
                .map(|r| {
                    let name = r.get("full_name").and_then(|v| v.as_str()).unwrap_or("");
                    let stars = r.get("stargazers_count").and_then(|v| v.as_u64()).unwrap_or(0);
                    let desc = r.get("description").and_then(|v| v.as_str()).unwrap_or("");
                    format!("- {name} (*{stars}) — {desc}")
                })
                .collect::<Vec<_>>()
                .join("\n"))
        }
        "github_list_issues" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "github")?;
            let token = cfg_str(&cfg, "token");
            let repo = args.get("repo").and_then(|v| v.as_str()).ok_or("Missing 'repo'")?;
            let state_filter = args.get("state").and_then(|v| v.as_str()).unwrap_or("open");
            let url = format!("https://api.github.com/repos/{repo}/issues?state={state_filter}&per_page=15");
            let mut req = state.http.get(&url).header("User-Agent", "Michi-Bot/0.5.0");
            if !token.is_empty() {
                req = req.bearer_auth(&token);
            }
            let resp = req.send().await.map_err(|e| format!("GitHub error: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("GitHub API error: {}", resp.text().await.unwrap_or_default()));
            }
            let issues: Vec<Value> = resp.json().await.map_err(|e| e.to_string())?;
            if issues.is_empty() {
                return Ok(format!("No {state_filter} issues in `{repo}`."));
            }
            Ok(issues
                .into_iter()
                .map(|i| {
                    let num = i.get("number").and_then(|v| v.as_u64()).unwrap_or(0);
                    let title = i.get("title").and_then(|v| v.as_str()).unwrap_or("");
                    let st = i.get("state").and_then(|v| v.as_str()).unwrap_or("");
                    format!("- #{num} [{st}] {title}")
                })
                .collect::<Vec<_>>()
                .join("\n"))
        }
        "github_create_issue" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "github")?;
            let token = cfg_str(&cfg, "token");
            if token.is_empty() {
                return Err("GitHub token is required to create issues. Configure it in Plugins.".into());
            }
            let repo = args.get("repo").and_then(|v| v.as_str()).ok_or("Missing 'repo'")?;
            let title = args.get("title").and_then(|v| v.as_str()).ok_or("Missing 'title'")?;
            let body = args.get("body").and_then(|v| v.as_str()).unwrap_or("");
            let resp = state
                .http
                .post(format!("https://api.github.com/repos/{repo}/issues"))
                .header("User-Agent", "Michi-Bot/0.5.0")
                .bearer_auth(&token)
                .json(&json!({ "title": title, "body": body }))
                .send()
                .await
                .map_err(|e| format!("GitHub error: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("GitHub create issue failed: {}", resp.text().await.unwrap_or_default()));
            }
            let created: Value = resp.json().await.unwrap_or(json!({}));
            let url = created.get("html_url").and_then(|v| v.as_str()).unwrap_or("");
            Ok(format!("Created GitHub issue: {url}"))
        }
        "notion_search" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "notion")?;
            let key = cfg_str(&cfg, "apiKey");
            if key.is_empty() {
                return Err("Notion integration key missing in Plugins.".into());
            }
            let query = args.get("query").and_then(|v| v.as_str()).unwrap_or("");
            let resp = state
                .http
                .post("https://api.notion.com/v1/search")
                .bearer_auth(&key)
                .header("Notion-Version", "2022-06-28")
                .json(&json!({ "query": query, "page_size": 10 }))
                .send()
                .await
                .map_err(|e| format!("Notion error: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Notion API error: {}", resp.text().await.unwrap_or_default()));
            }
            let j: Value = resp.json().await.map_err(|e| e.to_string())?;
            let results = j.get("results").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            if results.is_empty() {
                return Ok("No Notion results found.".into());
            }
            Ok(results
                .into_iter()
                .map(|r| {
                    let id = r.get("id").and_then(|v| v.as_str()).unwrap_or("");
                    let obj = r.get("object").and_then(|v| v.as_str()).unwrap_or("page");
                    let url = r.get("url").and_then(|v| v.as_str()).unwrap_or("");
                    format!("- [{obj}] id: {id} {url}")
                })
                .collect::<Vec<_>>()
                .join("\n"))
        }
        "notion_read_page" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "notion")?;
            let key = cfg_str(&cfg, "apiKey");
            if key.is_empty() {
                return Err("Notion integration key missing in Plugins.".into());
            }
            let page_id = args.get("page_id").and_then(|v| v.as_str()).ok_or("Missing 'page_id'")?;
            let resp = state
                .http
                .get(format!("https://api.notion.com/v1/blocks/{page_id}/children?page_size=50"))
                .bearer_auth(&key)
                .header("Notion-Version", "2022-06-28")
                .send()
                .await
                .map_err(|e| format!("Notion read failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Notion API error: {}", resp.text().await.unwrap_or_default()));
            }
            let j: Value = resp.json().await.map_err(|e| e.to_string())?;
            let blocks = j.get("results").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            let mut out = Vec::new();
            for b in blocks {
                let btype = b.get("type").and_then(|v| v.as_str()).unwrap_or("");
                if let Some(rt) = b.get(btype).and_then(|x| x.get("rich_text")).and_then(|v| v.as_array()) {
                    let txt: String = rt
                        .iter()
                        .filter_map(|t| t.get("plain_text").and_then(|s| s.as_str()))
                        .collect::<Vec<_>>()
                        .join("");
                    if !txt.trim().is_empty() {
                        out.push(txt);
                    }
                }
            }
            if out.is_empty() {
                Ok("(Page has no readable text blocks)".into())
            } else {
                Ok(out.join("\n"))
            }
        }
        "notion_create_page" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "notion")?;
            let key = cfg_str(&cfg, "apiKey");
            if key.is_empty() {
                return Err("Notion integration key missing in Plugins.".into());
            }
            let parent_id = args.get("parent_id").and_then(|v| v.as_str()).ok_or("Missing 'parent_id'")?;
            let title = args.get("title").and_then(|v| v.as_str()).ok_or("Missing 'title'")?;
            let content = args.get("content").and_then(|v| v.as_str()).unwrap_or("");
            let body = json!({
                "parent": { "page_id": parent_id },
                "properties": {
                    "title": {
                        "title": [{ "text": { "content": title } }]
                    }
                },
                "children": [{
                    "object": "block",
                    "type": "paragraph",
                    "paragraph": {
                        "rich_text": [{ "type": "text", "text": { "content": content } }]
                    }
                }]
            });
            let resp = state
                .http
                .post("https://api.notion.com/v1/pages")
                .bearer_auth(&key)
                .header("Notion-Version", "2022-06-28")
                .json(&body)
                .send()
                .await
                .map_err(|e| format!("Notion create failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Notion create error: {}", resp.text().await.unwrap_or_default()));
            }
            let created: Value = resp.json().await.unwrap_or(json!({}));
            let url = created.get("url").and_then(|v| v.as_str()).unwrap_or("");
            Ok(format!("Created Notion page '{title}'. {url}"))
        }
        "slack_list_channels" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "slack")?;
            let bot_token = cfg_str(&cfg, "botToken");
            if bot_token.is_empty() {
                return Err("Slack Bot Token required to list channels (webhooks can only post).".into());
            }
            let resp = state
                .http
                .get("https://slack.com/api/conversations.list?types=public_channel&limit=30")
                .bearer_auth(&bot_token)
                .send()
                .await
                .map_err(|e| format!("Slack error: {e}"))?;
            let j: Value = resp.json().await.map_err(|e| e.to_string())?;
            if !j.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
                return Err(format!("Slack error: {}", j.get("error").and_then(|v| v.as_str()).unwrap_or("unknown")));
            }
            let chans = j.get("channels").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            Ok(chans
                .into_iter()
                .map(|c| {
                    let id = c.get("id").and_then(|v| v.as_str()).unwrap_or("");
                    let name = c.get("name").and_then(|v| v.as_str()).unwrap_or("");
                    format!("- #{name} [id: {id}]")
                })
                .collect::<Vec<_>>()
                .join("\n"))
        }
        "slack_post_message" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "slack")?;
            let bot_token = cfg_str(&cfg, "botToken");
            let webhook = cfg_str(&cfg, "webhookUrl");
            let text = args.get("text").and_then(|v| v.as_str()).ok_or("Missing 'text'")?;
            if !bot_token.is_empty() {
                let channel = args.get("channel").and_then(|v| v.as_str()).ok_or("Missing 'channel'")?;
                let resp = state
                    .http
                    .post("https://slack.com/api/chat.postMessage")
                    .bearer_auth(&bot_token)
                    .json(&json!({ "channel": channel, "text": text }))
                    .send()
                    .await
                    .map_err(|e| format!("Slack post failed: {e}"))?;
                let j: Value = resp.json().await.map_err(|e| e.to_string())?;
                if !j.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
                    return Err(format!("Slack error: {}", j.get("error").and_then(|v| v.as_str()).unwrap_or("unknown")));
                }
                Ok(format!("Posted Slack message to `{channel}`."))
            } else if !webhook.is_empty() {
                let resp = state
                    .http
                    .post(&webhook)
                    .json(&json!({ "text": text }))
                    .send()
                    .await
                    .map_err(|e| format!("Slack webhook failed: {e}"))?;
                if !resp.status().is_success() {
                    return Err(format!("Slack webhook error: HTTP {}", resp.status()));
                }
                Ok("Posted message via Slack webhook.".into())
            } else {
                Err("Slack plugin has neither Bot Token nor Webhook URL configured.".into())
            }
        }
        "discord_send_message" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "discord")?;
            let webhook = cfg_str(&cfg, "webhookUrl");
            if webhook.is_empty() {
                return Err("Discord Webhook URL is missing in Plugins.".into());
            }
            let username = cfg_str(&cfg, "botUsername");
            let content = args.get("content").and_then(|v| v.as_str()).ok_or("Missing 'content'")?;
            let mut payload = json!({ "content": content });
            if !username.is_empty() {
                payload["username"] = json!(username);
            }
            let resp = state
                .http
                .post(&webhook)
                .json(&payload)
                .send()
                .await
                .map_err(|e| format!("Discord webhook failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Discord error: HTTP {}", resp.status()));
            }
            Ok("Sent message to Discord webhook.".into())
        }
        "linear_list_issues" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "linear")?;
            let key = cfg_str(&cfg, "apiKey");
            if key.is_empty() {
                return Err("Linear API key missing in Plugins.".into());
            }
            let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(15).clamp(1, 30);
            let gql = format!("{{ issues(first: {limit}) {{ nodes {{ identifier title state {{ name }} url }} }} }}");
            let resp = state
                .http
                .post("https://api.linear.app/graphql")
                .header("Authorization", &key)
                .json(&json!({ "query": gql }))
                .send()
                .await
                .map_err(|e| format!("Linear error: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Linear API error: {}", resp.text().await.unwrap_or_default()));
            }
            let j: Value = resp.json().await.map_err(|e| e.to_string())?;
            let nodes = j.get("data").and_then(|d| d.get("issues")).and_then(|i| i.get("nodes")).and_then(|v| v.as_array()).cloned().unwrap_or_default();
            if nodes.is_empty() {
                return Ok("No Linear issues found.".into());
            }
            Ok(nodes
                .into_iter()
                .map(|n| {
                    let id = n.get("identifier").and_then(|v| v.as_str()).unwrap_or("");
                    let title = n.get("title").and_then(|v| v.as_str()).unwrap_or("");
                    let st = n.get("state").and_then(|s| s.get("name")).and_then(|v| v.as_str()).unwrap_or("");
                    format!("- {id} [{st}] {title}")
                })
                .collect::<Vec<_>>()
                .join("\n"))
        }
        "linear_create_issue" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "linear")?;
            let key = cfg_str(&cfg, "apiKey");
            if key.is_empty() {
                return Err("Linear API key missing in Plugins.".into());
            }
            let title = args.get("title").and_then(|v| v.as_str()).ok_or("Missing 'title'")?;
            let desc = args.get("description").and_then(|v| v.as_str()).unwrap_or("");
            let mut team_id = args.get("team_id").and_then(|v| v.as_str()).map(String::from).unwrap_or_default();
            if team_id.is_empty() {
                let team_resp = state
                    .http
                    .post("https://api.linear.app/graphql")
                    .header("Authorization", &key)
                    .json(&json!({ "query": "{ teams(first: 1) { nodes { id name } } }" }))
                    .send()
                    .await
                    .map_err(|e| format!("Linear teams lookup failed: {e}"))?;
                let tj: Value = team_resp.json().await.map_err(|e| e.to_string())?;
                team_id = tj
                    .get("data")
                    .and_then(|d| d.get("teams"))
                    .and_then(|t| t.get("nodes"))
                    .and_then(|n| n.as_array())
                    .and_then(|a| a.first())
                    .and_then(|x| x.get("id"))
                    .and_then(|s| s.as_str())
                    .ok_or_else(|| "No Linear team found; specify team_id".to_string())?
                    .to_string();
            }
            let gql = "mutation($teamId: String!, $title: String!, $description: String) { issueCreate(input: { teamId: $teamId, title: $title, description: $description }) { success issue { identifier url } } }";
            let resp = state
                .http
                .post("https://api.linear.app/graphql")
                .header("Authorization", &key)
                .json(&json!({
                    "query": gql,
                    "variables": { "teamId": team_id, "title": title, "description": desc }
                }))
                .send()
                .await
                .map_err(|e| format!("Linear issue create failed: {e}"))?;
            let j: Value = resp.json().await.map_err(|e| e.to_string())?;
            let url = j.get("data").and_then(|d| d.get("issueCreate")).and_then(|c| c.get("issue")).and_then(|i| i.get("url")).and_then(|v| v.as_str()).unwrap_or("created");
            Ok(format!("Created Linear issue: {url}"))
        }
        "web_search" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "web_search")?;
            let query = args.get("query").and_then(|v| v.as_str()).ok_or("Missing 'query'")?;
            let max_results = args.get("max_results").and_then(|v| v.as_u64()).unwrap_or(6) as usize;
            let engine = cfg_str(&cfg, "engine");
            let key = cfg_str(&cfg, "apiKey");

            if engine == "tavily" && !key.is_empty() {
                let resp = state
                    .http
                    .post("https://api.tavily.com/search")
                    .json(&json!({ "api_key": key, "query": query, "max_results": max_results }))
                    .send()
                    .await
                    .map_err(|e| format!("Tavily error: {e}"))?;
                let j: Value = resp.json().await.map_err(|e| e.to_string())?;
                let arr = j.get("results").and_then(|v| v.as_array()).cloned().unwrap_or_default();
                return Ok(arr
                    .into_iter()
                    .map(|r| format!("- **{}** ({})\n  {}", r.get("title").and_then(|v| v.as_str()).unwrap_or(""), r.get("url").and_then(|v| v.as_str()).unwrap_or(""), r.get("content").and_then(|v| v.as_str()).unwrap_or("")))
                    .collect::<Vec<_>>()
                    .join("\n"));
            }

            if engine == "brave" && !key.is_empty() {
                let resp = state
                    .http
                    .get("https://api.search.brave.com/res/v1/web/search")
                    .header("X-Subscription-Token", &key)
                    .query(&[("q", query), ("count", &max_results.to_string())])
                    .send()
                    .await
                    .map_err(|e| format!("Brave Search error: {e}"))?;
                let j: Value = resp.json().await.map_err(|e| e.to_string())?;
                let arr = j.get("web").and_then(|w| w.get("results")).and_then(|v| v.as_array()).cloned().unwrap_or_default();
                return Ok(arr
                    .into_iter()
                    .map(|r| format!("- **{}** ({})\n  {}", r.get("title").and_then(|v| v.as_str()).unwrap_or(""), r.get("url").and_then(|v| v.as_str()).unwrap_or(""), r.get("description").and_then(|v| v.as_str()).unwrap_or("")))
                    .collect::<Vec<_>>()
                    .join("\n"));
            }

            // Default DuckDuckGo HTML lightweight search (no key required)
            let resp = state
                .http
                .get("https://html.duckduckgo.com/html/")
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) MichiBot/0.5.0")
                .query(&[("q", query)])
                .send()
                .await
                .map_err(|e| format!("Web search error: {e}"))?;
            let html = resp.text().await.map_err(|e| e.to_string())?;
            let results = extract_ddg_links(&html, max_results);
            if results.is_empty() {
                Ok(format!("No web search results extracted for `{query}`."))
            } else {
                Ok(results.join("\n"))
            }
        }
        "custom_http_call" => {
            let (_, cfg) = find_enabled_plugin_by_kind(state, "custom_webhook")?;
            let base = cfg_str(&cfg, "baseUrl").trim_end_matches('/').to_string();
            if base.is_empty() {
                return Err("Custom HTTP Base URL is empty. Configure it in Plugins.".into());
            }
            let path = args.get("path").and_then(|v| v.as_str()).unwrap_or("");
            let full_url = if path.starts_with("http://") || path.starts_with("https://") {
                path.to_string()
            } else {
                format!("{base}/{}", path.trim_start_matches('/'))
            };
            let method = args
                .get("method")
                .and_then(|v| v.as_str())
                .unwrap_or("GET")
                .to_uppercase();
            let mut req = match method.as_str() {
                "POST" => state.http.post(&full_url),
                "PUT" => state.http.put(&full_url),
                "PATCH" => state.http.patch(&full_url),
                "DELETE" => state.http.delete(&full_url),
                _ => state.http.get(&full_url),
            };
            let auth_hdr = cfg_str(&cfg, "authHeader");
            let auth_val = cfg_str(&cfg, "authValue");
            if !auth_hdr.is_empty() && !auth_val.is_empty() {
                req = req.header(&auth_hdr, &auth_val);
            }
            if let Some(body) = args.get("body") {
                if !body.is_null() {
                    req = req.json(body);
                }
            }
            let resp = req.send().await.map_err(|e| format!("HTTP call failed: {e}"))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            let capped: String = text.chars().take(12000).collect();
            Ok(format!("HTTP {status}\n\n{capped}"))
        }
        _ => Err(format!("Unknown plugin tool: {tool_name}")),
    }
}

fn strip_tags(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#x27;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn extract_ddg_links(html: &str, max_results: usize) -> Vec<String> {
    let mut out = Vec::new();
    let marker = "class=\"result__a\"";
    let mut rest = html;
    while out.len() < max_results {
        let Some(pos) = rest.find(marker) else { break };
        let after = &rest[pos..];
        let href = if let Some(hpos) = after.find("href=\"") {
            let h_rest = &after[hpos + 6..];
            h_rest.find('"').map(|e| h_rest[..e].to_string()).unwrap_or_default()
        } else {
            String::new()
        };
        let title = if let Some(gt) = after.find('>') {
            let t_rest = &after[gt + 1..];
            t_rest
                .find("</a>")
                .map(|e| strip_tags(&t_rest[..e]))
                .unwrap_or_default()
        } else {
            String::new()
        };
        if !title.is_empty() && !href.is_empty() {
            out.push(format!("- **{title}** — {href}"));
        }
        rest = &rest[pos + marker.len()..];
    }
    out
}

pub async fn import_gh_cli_token() -> Result<String, String> {
    let mut cmd = tokio::process::Command::new("gh");
    cmd.args(["auth", "token"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = tokio::time::timeout(Duration::from_secs(5), cmd.output())
        .await
        .map_err(|_| "Timed out running `gh auth token`".to_string())?
        .map_err(|e| format!("Could not run `gh` CLI: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "`gh auth token` returned an error. Run `gh auth login` first.".into()
        } else {
            err
        });
    }
    let tok = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if tok.is_empty() {
        return Err("No GitHub token found from `gh auth token`.".into());
    }
    Ok(tok)
}

fn url_encode_component(input: &str) -> String {
    let mut out = String::new();
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

pub async fn start_google_oauth(
    state: &AppState,
    plugin_id: &str,
    client_id: &str,
    client_secret: &str,
) -> Result<PluginConfig, String> {
    let cid = client_id.trim();
    if cid.is_empty() {
        return Err("Enter your Google OAuth Desktop Client ID first.".into());
    }
    let csec = client_secret.trim();

    let plug = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::get_plugin(&conn, plugin_id)?
            .ok_or_else(|| format!("Plugin '{plugin_id}' not found"))?
    };

    let scopes = match plug.kind.as_str() {
        "gmail" => "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/userinfo.email",
        "gcalendar" => "https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/userinfo.email",
        _ => return Err("Google OAuth is only supported for Gmail and Google Calendar plugins.".into()),
    };

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed binding loopback callback port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");

    let verifier = format!(
        "{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let mut hasher = Sha256::new();
    hasher.update(verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(hasher.finalize());

    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&code_challenge={}&code_challenge_method=S256&access_type=offline&prompt=consent",
        url_encode_component(cid),
        url_encode_component(&redirect_uri),
        url_encode_component(scopes),
        url_encode_component(&challenge)
    );

    #[cfg(target_os = "windows")]
    {
        let mut cmd = tokio::process::Command::new("cmd");
        cmd.args(["/C", "start", "", &auth_url]);
        cmd.creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.spawn();
    }

    let (mut stream, _) = tokio::time::timeout(Duration::from_secs(120), listener.accept())
        .await
        .map_err(|_| "Google OAuth timed out waiting for browser authorization (120s).".to_string())?
        .map_err(|e| format!("OAuth callback accept error: {e}"))?;

    let mut buf = [0u8; 4096];
    let n = stream.read(&mut buf).await.unwrap_or(0);
    let req_str = String::from_utf8_lossy(&buf[..n]);
    let first_line = req_str.lines().next().unwrap_or("");
    let path_q = first_line.split_whitespace().nth(1).unwrap_or("");
    let query = path_q.split_once('?').map(|(_, q)| q).unwrap_or("");

    let mut code = None;
    let mut oauth_err = None;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == "code" {
                code = Some(v.to_string());
            } else if k == "error" {
                oauth_err = Some(v.to_string());
            }
        }
    }

    let html = if code.is_some() {
        "<html><body style='font-family:Segoe UI,sans-serif;background:#0a0a0b;color:#f4f4f6;display:flex;align-items:center;justify-content:center;height:100vh;margin:0'><div><h2>Michi Bot connected</h2><p>Google account authorized. You can close this browser tab.</p></div></body></html>"
    } else {
        "<html><body style='font-family:Segoe UI,sans-serif;background:#0a0a0b;color:#fca5a5;display:flex;align-items:center;justify-content:center;height:100vh;margin:0'><div><h2>Authorization failed</h2><p>Please check your Google OAuth Client ID / consent screen and retry inside Michi Bot.</p></div></body></html>"
    };
    let http_resp = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    );
    let _ = stream.write_all(http_resp.as_bytes()).await;

    let auth_code = match (code, oauth_err) {
        (Some(c), _) => c,
        (None, Some(e)) => return Err(format!("Google OAuth denied: {e}")),
        (None, None) => return Err("Missing authorization code in Google callback.".into()),
    };

    let mut form = vec![
        ("code", auth_code),
        ("client_id", cid.to_string()),
        ("redirect_uri", redirect_uri),
        ("grant_type", "authorization_code".to_string()),
        ("code_verifier", verifier),
    ];
    if !csec.is_empty() {
        form.push(("client_secret", csec.to_string()));
    }

    let tok_resp = state
        .http
        .post("https://oauth2.googleapis.com/token")
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("Google token exchange failed: {e}"))?;
    if !tok_resp.status().is_success() {
        return Err(format!(
            "Google token exchange rejected: {}",
            tok_resp.text().await.unwrap_or_default()
        ));
    }

    let tok_json: Value = tok_resp.json().await.map_err(|e| e.to_string())?;
    let access_token = tok_json
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or("Missing access_token")?
        .to_string();
    let refresh_token = tok_json
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let expires_in = tok_json
        .get("expires_in")
        .and_then(|v| v.as_i64())
        .unwrap_or(3600);

    let user_email = match state
        .http
        .get("https://www.googleapis.com/oauth2/v2/userinfo")
        .bearer_auth(&access_token)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r
            .json::<Value>()
            .await
            .ok()
            .and_then(|j| j.get("email").and_then(|v| v.as_str()).map(String::from))
            .unwrap_or_default(),
        _ => String::new(),
    };

    let mut cfg: Value = serde_json::from_str(&plug.config_json).unwrap_or_else(|_| json!({}));
    if let Some(obj) = cfg.as_object_mut() {
        obj.insert("clientId".into(), json!(cid));
        if !csec.is_empty() {
            obj.insert("clientSecret".into(), json!(csec));
        }
        obj.insert("accessToken".into(), json!(access_token));
        if !refresh_token.is_empty() {
            obj.insert("refreshToken".into(), json!(refresh_token));
        }
        obj.insert("expiresAt".into(), json!(Utc::now().timestamp() + expires_in));
        if !user_email.is_empty() {
            obj.insert("userEmail".into(), json!(user_email));
        }
    }

    let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
    db::update_plugin_config_and_status(&conn, plugin_id, true, &cfg.to_string(), "connected", None)
}

pub async fn test_plugin_connection(state: &AppState, plugin_id: &str) -> Result<PluginTestResult, String> {
    let plug = {
        let conn = state.db.lock().map_err(|_| "DB lock error".to_string())?;
        db::get_plugin(&conn, plugin_id)?
            .ok_or_else(|| format!("Plugin '{plugin_id}' not found"))?
    };
    let cfg: Value = serde_json::from_str(&plug.config_json).unwrap_or_else(|_| json!({}));
    let started = Instant::now();

    let res: Result<String, String> = match plug.kind.as_str() {
        "gmail" => match ensure_google_access_token(state, &plug, &cfg).await {
            Ok(tok) => {
                let r = state
                    .http
                    .get("https://gmail.googleapis.com/gmail/v1/users/me/profile")
                    .bearer_auth(&tok)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                if r.status().is_success() {
                    let j: Value = r.json().await.unwrap_or(json!({}));
                    let email = j.get("emailAddress").and_then(|v| v.as_str()).unwrap_or("connected");
                    Ok(format!("Gmail connected ({email})"))
                } else {
                    Err(format!("Gmail HTTP {}: {}", r.status(), r.text().await.unwrap_or_default()))
                }
            }
            Err(e) => Err(e),
        },
        "gcalendar" => match ensure_google_access_token(state, &plug, &cfg).await {
            Ok(tok) => {
                let r = state
                    .http
                    .get("https://www.googleapis.com/calendar/v3/calendars/primary")
                    .bearer_auth(&tok)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                if r.status().is_success() {
                    Ok("Google Calendar connected".into())
                } else {
                    Err(format!("Calendar HTTP {}", r.status()))
                }
            }
            Err(e) => Err(e),
        },
        "github" => {
            let tok = cfg_str(&cfg, "token");
            if tok.is_empty() {
                Err("GitHub token is empty".into())
            } else {
                let r = state
                    .http
                    .get("https://api.github.com/user")
                    .header("User-Agent", "Michi-Bot/0.5.0")
                    .bearer_auth(&tok)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                if r.status().is_success() {
                    let j: Value = r.json().await.unwrap_or(json!({}));
                    let login = j.get("login").and_then(|v| v.as_str()).unwrap_or("authenticated");
                    Ok(format!("GitHub authenticated as @{login}"))
                } else {
                    Err(format!("GitHub HTTP {}", r.status()))
                }
            }
        }
        "notion" => {
            let key = cfg_str(&cfg, "apiKey");
            if key.is_empty() {
                Err("Notion API key is empty".into())
            } else {
                let r = state
                    .http
                    .get("https://api.notion.com/v1/users/me")
                    .bearer_auth(&key)
                    .header("Notion-Version", "2022-06-28")
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                if r.status().is_success() {
                    Ok("Notion integration verified".into())
                } else {
                    Err(format!("Notion HTTP {}", r.status()))
                }
            }
        }
        "slack" => {
            let tok = cfg_str(&cfg, "botToken");
            let wh = cfg_str(&cfg, "webhookUrl");
            if !tok.is_empty() {
                let r = state
                    .http
                    .post("https://slack.com/api/auth.test")
                    .bearer_auth(&tok)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                let j: Value = r.json().await.unwrap_or(json!({}));
                if j.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
                    Ok("Slack Bot Token verified".into())
                } else {
                    Err(format!("Slack auth failed: {}", j.get("error").and_then(|v| v.as_str()).unwrap_or("error")))
                }
            } else if wh.starts_with("https://hooks.slack.com/") {
                Ok("Slack webhook URL configured".into())
            } else {
                Err("Enter a Slack Bot Token or Webhook URL".into())
            }
        }
        "discord" => {
            let wh = cfg_str(&cfg, "webhookUrl");
            if wh.starts_with("https://discord.com/api/webhooks/") || wh.starts_with("https://discordapp.com/api/webhooks/") {
                let r = state.http.get(&wh).send().await.map_err(|e| e.to_string())?;
                if r.status().is_success() {
                    Ok("Discord webhook verified".into())
                } else {
                    Err(format!("Discord HTTP {}", r.status()))
                }
            } else {
                Err("Enter a valid Discord webhook URL".into())
            }
        }
        "linear" => {
            let key = cfg_str(&cfg, "apiKey");
            if key.is_empty() {
                Err("Linear API key is empty".into())
            } else {
                let r = state
                    .http
                    .post("https://api.linear.app/graphql")
                    .header("Authorization", &key)
                    .json(&json!({ "query": "{ viewer { name } }" }))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                if r.status().is_success() {
                    Ok("Linear API verified".into())
                } else {
                    Err(format!("Linear HTTP {}", r.status()))
                }
            }
        }
        "web_search" => Ok("Web Search ready".into()),
        "custom_webhook" => {
            let base = cfg_str(&cfg, "baseUrl");
            if base.starts_with("http://") || base.starts_with("https://") {
                Ok(format!("Configured endpoint: {base}"))
            } else {
                Err("Enter a valid http(s) Base URL".into())
            }
        }
        _ => Ok("Custom plugin saved".into()),
    };

    let latency_ms = started.elapsed().as_millis() as u64;
    let (ok, status, err_opt, message) = match res {
        Ok(msg) => (true, "connected", None, msg),
        Err(err) => (false, "error", Some(err.clone()), err),
    };

    if let Ok(conn) = state.db.lock() {
        let _ = db::update_plugin_status(&conn, plugin_id, status, err_opt.as_deref());
    }

    Ok(PluginTestResult {
        ok,
        message,
        latency_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plugin_catalog_and_policies_work() {
        let cat = default_plugin_catalog();
        assert_eq!(cat.len(), 9);
        assert!(cat.iter().any(|p| p.kind == "gmail"));

        let mut gmail = cat.iter().find(|p| p.kind == "gmail").unwrap().clone();
        assert!(get_enabled_plugin_tool_specs(&[gmail.clone()]).is_empty());

        gmail.enabled = true;
        let specs = get_enabled_plugin_tool_specs(&[gmail]);
        assert_eq!(specs.len(), 3);
        assert!(specs.iter().any(|s| s.name == "gmail_send"));

        assert!(is_sensitive_plugin_tool("gmail_send"));
        assert!(is_sensitive_plugin_tool("github_create_issue"));
        assert!(!is_sensitive_plugin_tool("gmail_search"));
        assert!(!is_sensitive_plugin_tool("web_search"));

        let encoded = encode_rfc2822_base64url("a@b.com", "Hello", "Test body");
        assert!(!encoded.contains('='));
        assert!(!encoded.contains('+'));
        assert!(!encoded.contains('/'));
    }
}
