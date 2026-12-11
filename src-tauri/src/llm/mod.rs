pub mod anthropic;
pub mod gemini;
pub mod openai;

use std::time::Instant;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::{mpsc, watch};

use crate::models::{ConnectionTestResult, ProviderConfig};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmToolCall {
    pub id: String,
    pub name: String,
    pub arguments: Value,
}

#[derive(Debug, Clone)]
pub struct LlmAttachment {
    pub mime_type: String,
    pub data_base64: String,
}

#[derive(Debug, Clone)]
pub struct LlmMessage {
    /// "user" | "assistant" | "tool"
    pub role: String,
    pub content: String,
    pub tool_calls: Vec<LlmToolCall>,
    pub tool_call_id: Option<String>,
    pub tool_name: Option<String>,
    pub attachments: Vec<LlmAttachment>,
}

#[derive(Debug, Clone)]
pub struct LlmToolSpec {
    pub name: String,
    pub description: String,
    pub parameters: Value,
}

#[derive(Debug, Clone)]
pub enum LlmStreamEvent {
    Token(String),
    Reasoning(String),
    ToolCall(LlmToolCall),
    Usage { input_tokens: u64, output_tokens: u64 },
    Done,
}

pub async fn stream_chat(
    http: &reqwest::Client,
    provider: &ProviderConfig,
    model: &str,
    system_prompt: &str,
    messages: &[LlmMessage],
    tools: &[LlmToolSpec],
    temperature: f32,
    reasoning_effort: Option<&str>,
    tx: mpsc::UnboundedSender<LlmStreamEvent>,
    cancel: watch::Receiver<bool>,
) -> Result<(), String> {
    match provider.kind.as_str() {
        "anthropic" => {
            anthropic::stream_chat(
                http,
                provider,
                model,
                system_prompt,
                messages,
                tools,
                temperature,
                reasoning_effort,
                tx,
                cancel,
            )
            .await
        }
        "gemini" => {
            gemini::stream_chat(
                http,
                provider,
                model,
                system_prompt,
                messages,
                tools,
                temperature,
                reasoning_effort,
                tx,
                cancel,
            )
            .await
        }
        _ => {
            openai::stream_chat(
                http,
                provider,
                model,
                system_prompt,
                messages,
                tools,
                temperature,
                reasoning_effort,
                tx,
                cancel,
            )
            .await
        }
    }
}

pub async fn fetch_models(
    http: &reqwest::Client,
    provider: &ProviderConfig,
) -> Result<Vec<String>, String> {
    match provider.kind.as_str() {
        "anthropic" => anthropic::fetch_models(http, provider).await,
        "gemini" => gemini::fetch_models(http, provider).await,
        _ => openai::fetch_models(http, provider).await,
    }
}

pub async fn test_connection(
    http: &reqwest::Client,
    provider: &ProviderConfig,
) -> ConnectionTestResult {
    let started = Instant::now();
    match fetch_models(http, provider).await {
        Ok(models) => {
            let latency_ms = started.elapsed().as_millis() as u64;
            ConnectionTestResult {
                ok: true,
                message: format!(
                    "Connected to {} ({} model{} found)",
                    provider.name,
                    models.len(),
                    if models.len() == 1 { "" } else { "s" }
                ),
                latency_ms,
                model_count: models.len(),
            }
        }
        Err(err) => ConnectionTestResult {
            ok: false,
            message: err,
            latency_ms: started.elapsed().as_millis() as u64,
            model_count: 0,
        },
    }
}

/// Split buffered SSE stream into complete `data:` payloads across arbitrary chunk boundaries.
pub fn drain_sse_lines(buffer: &mut String) -> Vec<String> {
    let mut lines = Vec::new();
    while let Some(pos) = buffer.find('\n') {
        let mut line = buffer[..pos].to_string();
        buffer.drain(..=pos);
        if line.ends_with('\r') {
            line.pop();
        }
        lines.push(line);
    }
    lines
}
