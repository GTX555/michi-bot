use std::collections::BTreeMap;

use futures_util::StreamExt;
use serde_json::{json, Value};
use tokio::sync::{mpsc, watch};
use uuid::Uuid;

use super::{drain_sse_lines, LlmMessage, LlmStreamEvent, LlmToolCall, LlmToolSpec};
use crate::models::ProviderConfig;

#[derive(Default)]
struct AnthropicBlock {
    kind: String,
    id: String,
    name: String,
    input_json: String,
}

/// Anthropic requires strictly alternating user/assistant messages and grouping consecutive tool results.
fn build_anthropic_messages(messages: &[LlmMessage]) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    let mut i = 0;
    while i < messages.len() {
        let msg = &messages[i];
        match msg.role.as_str() {
            "tool" => {
                let mut blocks = Vec::new();
                while i < messages.len() && messages[i].role == "tool" {
                    let t = &messages[i];
                    blocks.push(json!({
                        "type": "tool_result",
                        "tool_use_id": t.tool_call_id.clone().unwrap_or_else(|| "tool_0".into()),
                        "content": t.content
                    }));
                    i += 1;
                }
                out.push(json!({
                    "role": "user",
                    "content": blocks
                }));
            }
            "assistant" => {
                if msg.tool_calls.is_empty() {
                    out.push(json!({
                        "role": "assistant",
                        "content": msg.content
                    }));
                } else {
                    let mut blocks = Vec::new();
                    if !msg.content.trim().is_empty() {
                        blocks.push(json!({
                            "type": "text",
                            "text": msg.content
                        }));
                    }
                    for tc in &msg.tool_calls {
                        blocks.push(json!({
                            "type": "tool_use",
                            "id": tc.id,
                            "name": tc.name,
                            "input": tc.arguments
                        }));
                    }
                    out.push(json!({
                        "role": "assistant",
                        "content": blocks
                    }));
                }
                i += 1;
            }
            _ => {
                if msg.attachments.is_empty() {
                    out.push(json!({
                        "role": "user",
                        "content": msg.content
                    }));
                } else {
                    let mut blocks = Vec::new();
                    for att in &msg.attachments {
                        let media_type = if att.mime_type == "image/jpg" {
                            "image/jpeg".to_string()
                        } else {
                            att.mime_type.clone()
                        };
                        blocks.push(json!({
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": media_type,
                                "data": att.data_base64
                            }
                        }));
                    }
                    blocks.push(json!({
                        "type": "text",
                        "text": msg.content
                    }));
                    out.push(json!({
                        "role": "user",
                        "content": blocks
                    }));
                }
                i += 1;
            }
        }
    }
    out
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
    let base = provider.base_url.trim_end_matches('/');
    let url = format!("{base}/messages");

    let mut body = json!({
        "model": model,
        "max_tokens": 4096,
        "stream": true,
        "messages": build_anthropic_messages(messages)
    });

    let ml = model.to_lowercase();
    let supports_thinking = ml.contains("claude-3-7")
        || ml.contains("claude-sonnet-4")
        || ml.contains("claude-opus-4")
        || ml.contains("claude-sonnet-5")
        || ml.contains("claude-opus-5")
        || ml.contains("claude-4")
        || ml.contains("claude-5");

    let effort_budget = reasoning_effort
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "auto")
        .and_then(|eff| match eff {
            "low" => Some(2048u64),
            "medium" => Some(6144u64),
            "high" => Some(12288u64),
            "xhigh" | "max" => Some(20480u64),
            _ => None,
        });

    if let (true, Some(budget)) = (supports_thinking, effort_budget) {
        body["thinking"] = json!({
            "type": "enabled",
            "budget_tokens": budget
        });
        body["max_tokens"] = json!(budget + 4096);
    } else {
        body["temperature"] = json!(temperature);
    }

    if !system_prompt.trim().is_empty() {
        body["system"] = json!(system_prompt);
    }

    if !tools.is_empty() {
        let tool_defs: Vec<Value> = tools
            .iter()
            .map(|t| {
                json!({
                    "name": t.name,
                    "description": t.description,
                    "input_schema": t.parameters
                })
            })
            .collect();
        body["tools"] = Value::Array(tool_defs);
    }

    let resp = http
        .post(&url)
        .header("x-api-key", provider.api_key.trim())
        .header("anthropic-version", "2023-06-01")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Anthropic request failed: {e}"))?;

    let status = resp.status();
    if !status.is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {}: {}", status.as_u16(), text));
    }

    let mut stream = resp.bytes_stream();
    let mut buffer = String::new();
    let mut blocks: BTreeMap<usize, AnthropicBlock> = BTreeMap::new();

    while let Some(chunk_res) = stream.next().await {
        if *cancel.borrow() {
            return Err("Cancelled by user".into());
        }
        let chunk = chunk_res.map_err(|e| format!("Anthropic stream error: {e}"))?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        for line in drain_sse_lines(&mut buffer) {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some(data) = trimmed.strip_prefix("data:") {
                let data = data.trim();
                if let Some(done) = parse_anthropic_event(data, &mut blocks, &tx)? {
                    if done {
                        let _ = tx.send(LlmStreamEvent::Done);
                        return Ok(());
                    }
                }
            }
        }
    }

    let _ = tx.send(LlmStreamEvent::Done);
    Ok(())
}

fn parse_anthropic_event(
    data: &str,
    blocks: &mut BTreeMap<usize, AnthropicBlock>,
    tx: &mpsc::UnboundedSender<LlmStreamEvent>,
) -> Result<Option<bool>, String> {
    let val: Value = match serde_json::from_str(data) {
        Ok(v) => v,
        Err(_) => return Ok(None),
    };

    let event_type = val.get("type").and_then(|t| t.as_str()).unwrap_or("");
    match event_type {
        "error" => {
            let msg = val
                .get("error")
                .and_then(|e| e.get("message"))
                .and_then(|m| m.as_str())
                .unwrap_or("Anthropic streaming error");
            return Err(msg.to_string());
        }
        "content_block_start" => {
            let idx = val.get("index").and_then(|i| i.as_u64()).unwrap_or(0) as usize;
            if let Some(cb) = val.get("content_block") {
                let kind = cb.get("type").and_then(|t| t.as_str()).unwrap_or("").to_string();
                let id = cb
                    .get("id")
                    .and_then(|s| s.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| format!("toolu_{}", Uuid::new_v4().simple()));
                let name = cb
                    .get("name")
                    .and_then(|s| s.as_str())
                    .unwrap_or("")
                    .to_string();
                blocks.insert(
                    idx,
                    AnthropicBlock {
                        kind,
                        id,
                        name,
                        input_json: String::new(),
                    },
                );
            }
        }
        "content_block_delta" => {
            let idx = val.get("index").and_then(|i| i.as_u64()).unwrap_or(0) as usize;
            if let Some(delta) = val.get("delta") {
                let delta_type = delta.get("type").and_then(|t| t.as_str()).unwrap_or("");
                match delta_type {
                    "text_delta" => {
                        if let Some(text) = delta.get("text").and_then(|s| s.as_str()) {
                            let _ = tx.send(LlmStreamEvent::Token(text.to_string()));
                        }
                    }
                    "thinking_delta" => {
                        if let Some(thinking) = delta.get("thinking").and_then(|s| s.as_str()) {
                            let _ = tx.send(LlmStreamEvent::Reasoning(thinking.to_string()));
                        }
                    }
                    "input_json_delta" => {
                        if let Some(partial) = delta.get("partial_json").and_then(|s| s.as_str()) {
                            if let Some(b) = blocks.get_mut(&idx) {
                                b.input_json.push_str(partial);
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        "content_block_stop" => {
            let idx = val.get("index").and_then(|i| i.as_u64()).unwrap_or(0) as usize;
            if let Some(b) = blocks.remove(&idx) {
                if b.kind == "tool_use" && !b.name.is_empty() {
                    let arguments = if b.input_json.trim().is_empty() {
                        json!({})
                    } else {
                        serde_json::from_str(&b.input_json).unwrap_or_else(|_| json!({}))
                    };
                    let _ = tx.send(LlmStreamEvent::ToolCall(LlmToolCall {
                        id: b.id,
                        name: b.name,
                        arguments,
                    }));
                }
            }
        }
        "message_start" => {
            if let Some(in_tok) = val
                .get("message")
                .and_then(|m| m.get("usage"))
                .and_then(|u| u.get("input_tokens"))
                .and_then(|v| v.as_u64())
            {
                if in_tok > 0 {
                    let _ = tx.send(LlmStreamEvent::Usage {
                        input_tokens: in_tok,
                        output_tokens: 0,
                    });
                }
            }
        }
        "message_delta" => {
            if let Some(out_tok) = val
                .get("usage")
                .and_then(|u| u.get("output_tokens"))
                .and_then(|v| v.as_u64())
            {
                if out_tok > 0 {
                    let _ = tx.send(LlmStreamEvent::Usage {
                        input_tokens: 0,
                        output_tokens: out_tok,
                    });
                }
            }
        }
        "message_stop" => return Ok(Some(true)),
        _ => {}
    }

    Ok(None)
}

pub async fn fetch_models(
    http: &reqwest::Client,
    provider: &ProviderConfig,
) -> Result<Vec<String>, String> {
    let base = provider.base_url.trim_end_matches('/');
    let url = format!("{base}/models");

    let resp = http
        .get(&url)
        .header("x-api-key", provider.api_key.trim())
        .header("anthropic-version", "2023-06-01")
        .send()
        .await
        .map_err(|e| format!("Failed to reach Anthropic API: {e}"))?;

    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("HTTP {}: {}", status.as_u16(), text));
    }

    let val: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    let mut models: Vec<String> = val
        .get("data")
        .and_then(|d| d.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.get("id").and_then(|id| id.as_str()).map(String::from))
                .collect()
        })
        .unwrap_or_default();

    if models.is_empty() {
        models = vec![
            "claude-sonnet-4-20250514".into(),
            "claude-3-7-sonnet-20250219".into(),
            "claude-3-5-haiku-20241022".into(),
        ];
    }
    Ok(models)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_consecutive_tool_results() {
        let msgs = vec![
            LlmMessage {
                role: "assistant".into(),
                content: String::new(),
                tool_calls: vec![
                    LlmToolCall {
                        id: "t1".into(),
                        name: "list_files".into(),
                        arguments: json!({}),
                    },
                    LlmToolCall {
                        id: "t2".into(),
                        name: "read_file".into(),
                        arguments: json!({"path": "a.txt"}),
                    },
                ],
                tool_call_id: None,
                tool_name: None,
                attachments: vec![],
            },
            LlmMessage {
                role: "tool".into(),
                content: "dir".into(),
                tool_calls: vec![],
                tool_call_id: Some("t1".into()),
                tool_name: Some("list_files".into()),
                attachments: vec![],
            },
            LlmMessage {
                role: "tool".into(),
                content: "hello".into(),
                tool_calls: vec![],
                tool_call_id: Some("t2".into()),
                tool_name: Some("read_file".into()),
                attachments: vec![],
            },
        ];
        let built = build_anthropic_messages(&msgs);
        assert_eq!(built.len(), 2);
        assert_eq!(built[1]["role"], "user");
        assert_eq!(built[1]["content"].as_array().unwrap().len(), 2);
    }
}
