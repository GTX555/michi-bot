use std::collections::BTreeMap;

use futures_util::StreamExt;
use serde_json::{json, Value};
use tokio::sync::{mpsc, watch};
use uuid::Uuid;

use super::{drain_sse_lines, LlmMessage, LlmStreamEvent, LlmToolCall, LlmToolSpec};
use crate::models::ProviderConfig;

#[derive(Default)]
struct PartialToolCall {
    id: String,
    name: String,
    arguments_raw: String,
}

fn build_openai_messages(system_prompt: &str, messages: &[LlmMessage]) -> Vec<Value> {
    let mut out = Vec::new();
    if !system_prompt.trim().is_empty() {
        out.push(json!({
            "role": "system",
            "content": system_prompt
        }));
    }
    for msg in messages {
        match msg.role.as_str() {
            "assistant" => {
                if msg.tool_calls.is_empty() {
                    out.push(json!({
                        "role": "assistant",
                        "content": msg.content
                    }));
                } else {
                    let tcs: Vec<Value> = msg
                        .tool_calls
                        .iter()
                        .map(|tc| {
                            json!({
                                "id": tc.id,
                                "type": "function",
                                "function": {
                                    "name": tc.name,
                                    "arguments": serde_json::to_string(&tc.arguments).unwrap_or_else(|_| "{}".into())
                                }
                            })
                        })
                        .collect();
                    out.push(json!({
                        "role": "assistant",
                        "content": if msg.content.is_empty() { Value::Null } else { json!(msg.content) },
                        "tool_calls": tcs
                    }));
                }
            }
            "tool" => {
                out.push(json!({
                    "role": "tool",
                    "tool_call_id": msg.tool_call_id.clone().unwrap_or_else(|| "call_0".into()),
                    "content": msg.content
                }));
            }
            _ => {
                if msg.attachments.is_empty() {
                    out.push(json!({
                        "role": "user",
                        "content": msg.content
                    }));
                } else {
                    let mut parts = vec![json!({
                        "type": "text",
                        "text": msg.content
                    })];
                    for att in &msg.attachments {
                        parts.push(json!({
                            "type": "image_url",
                            "image_url": {
                                "url": format!("data:{};base64,{}", att.mime_type, att.data_base64)
                            }
                        }));
                    }
                    out.push(json!({
                        "role": "user",
                        "content": parts
                    }));
                }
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
    let url = format!("{base}/chat/completions");

    let mut body = json!({
        "model": model,
        "messages": build_openai_messages(system_prompt, messages),
        "stream": true
    });

    let ml = model.to_lowercase();
    let is_o_series = ml.starts_with("o1") || ml.starts_with("o3") || ml.starts_with("o4");
    if !is_o_series {
        body["temperature"] = json!(temperature);
    }

    if let Some(eff) = reasoning_effort.map(str::trim).filter(|s| !s.is_empty() && *s != "auto") {
        let is_reasoning_model = is_o_series
            || ml.starts_with("gpt-5")
            || ml.contains("deepseek-r1")
            || ml.contains("grok-3-mini")
            || ml.contains("qwq")
            || ml.contains("thinking");
        if is_reasoning_model {
            let mapped = match eff {
                "xhigh" | "max" => "high",
                other => other,
            };
            body["reasoning_effort"] = json!(mapped);
        }
    }

    if matches!(provider.kind.as_str(), "openai" | "xai" | "openrouter") {
        body["stream_options"] = json!({ "include_usage": true });
    }

    if !tools.is_empty() {
        let tool_defs: Vec<Value> = tools
            .iter()
            .map(|t| {
                json!({
                    "type": "function",
                    "function": {
                        "name": t.name,
                        "description": t.description,
                        "parameters": t.parameters
                    }
                })
            })
            .collect();
        body["tools"] = Value::Array(tool_defs);
        body["tool_choice"] = json!("auto");
    }

    let mut req = http.post(&url).json(&body);
    if !provider.api_key.trim().is_empty() {
        req = req.bearer_auth(provider.api_key.trim());
    }
    if provider.kind == "openrouter" {
        req = req
            .header("HTTP-Referer", "https://github.com/GTX555/michi-bot")
            .header("X-Title", "Michi Bot");
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Request to {} failed: {e}", provider.name))?;

    let status = resp.status();
    if !status.is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        return Err(extract_error_message(status.as_u16(), &err_body));
    }

    let mut stream = resp.bytes_stream();
    let mut buffer = String::new();
    let mut partial_tools: BTreeMap<usize, PartialToolCall> = BTreeMap::new();

    while let Some(chunk_res) = stream.next().await {
        if *cancel.borrow() {
            return Err("Cancelled by user".into());
        }
        let chunk = chunk_res.map_err(|e| format!("Stream read error: {e}"))?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        for line in drain_sse_lines(&mut buffer) {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with(':') {
                continue;
            }
            if let Some(data) = trimmed.strip_prefix("data:") {
                let data = data.trim();
                if data == "[DONE]" {
                    flush_partial_tools(&mut partial_tools, &tx);
                    let _ = tx.send(LlmStreamEvent::Done);
                    return Ok(());
                }
                parse_openai_sse_chunk(data, &mut partial_tools, &tx)?;
            } else if trimmed.starts_with('{') {
                // Non-streaming JSON fallback if server ignored stream: true
                parse_openai_non_stream(trimmed, &tx)?;
                let _ = tx.send(LlmStreamEvent::Done);
                return Ok(());
            }
        }
    }

    flush_partial_tools(&mut partial_tools, &tx);
    let _ = tx.send(LlmStreamEvent::Done);
    Ok(())
}

fn parse_openai_sse_chunk(
    data: &str,
    partial_tools: &mut BTreeMap<usize, PartialToolCall>,
    tx: &mpsc::UnboundedSender<LlmStreamEvent>,
) -> Result<(), String> {
    let val: Value = match serde_json::from_str(data) {
        Ok(v) => v,
        Err(_) => return Ok(()),
    };

    if let Some(err) = val.get("error") {
        let msg = err
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("Unknown API error");
        return Err(msg.to_string());
    }

    if let Some(usage) = val.get("usage") {
        let in_tok = usage.get("prompt_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
        let out_tok = usage
            .get("completion_tokens")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        if in_tok > 0 || out_tok > 0 {
            let _ = tx.send(LlmStreamEvent::Usage {
                input_tokens: in_tok,
                output_tokens: out_tok,
            });
        }
    }

    let Some(choices) = val.get("choices").and_then(|c| c.as_array()) else {
        return Ok(());
    };
    let Some(first) = choices.first() else {
        return Ok(());
    };
    let Some(delta) = first.get("delta") else {
        return Ok(());
    };

    if let Some(reasoning) = delta
        .get("reasoning_content")
        .or_else(|| delta.get("reasoning"))
        .and_then(|r| r.as_str())
    {
        if !reasoning.is_empty() {
            let _ = tx.send(LlmStreamEvent::Reasoning(reasoning.to_string()));
        }
    }

    if let Some(content) = delta.get("content").and_then(|c| c.as_str()) {
        if !content.is_empty() {
            let _ = tx.send(LlmStreamEvent::Token(content.to_string()));
        }
    }

    if let Some(tcs) = delta.get("tool_calls").and_then(|t| t.as_array()) {
        for (fallback_idx, tc) in tcs.iter().enumerate() {
            let idx = tc
                .get("index")
                .and_then(|i| i.as_u64())
                .map(|i| i as usize)
                .unwrap_or(fallback_idx);
            let entry = partial_tools.entry(idx).or_default();
            if let Some(id) = tc.get("id").and_then(|s| s.as_str()) {
                if !id.is_empty() {
                    entry.id = id.to_string();
                }
            }
            if let Some(func) = tc.get("function") {
                if let Some(name) = func.get("name").and_then(|s| s.as_str()) {
                    entry.name.push_str(name);
                }
                if let Some(args) = func.get("arguments").and_then(|s| s.as_str()) {
                    entry.arguments_raw.push_str(args);
                }
            }
        }
    }

    Ok(())
}

fn parse_openai_non_stream(
    raw: &str,
    tx: &mpsc::UnboundedSender<LlmStreamEvent>,
) -> Result<(), String> {
    let val: Value = serde_json::from_str(raw).map_err(|e| format!("Invalid JSON response: {e}"))?;
    if let Some(err) = val.get("error") {
        let msg = err
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("API error");
        return Err(msg.to_string());
    }
    if let Some(msg) = val
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("message"))
    {
        if let Some(content) = msg.get("content").and_then(|c| c.as_str()) {
            if !content.is_empty() {
                let _ = tx.send(LlmStreamEvent::Token(content.to_string()));
            }
        }
        if let Some(tcs) = msg.get("tool_calls").and_then(|t| t.as_array()) {
            for tc in tcs {
                let id = tc
                    .get("id")
                    .and_then(|s| s.as_str())
                    .map(String::from)
                    .unwrap_or_else(|| Uuid::new_v4().to_string());
                let name = tc
                    .get("function")
                    .and_then(|f| f.get("name"))
                    .and_then(|s| s.as_str())
                    .unwrap_or("")
                    .to_string();
                let args_str = tc
                    .get("function")
                    .and_then(|f| f.get("arguments"))
                    .and_then(|s| s.as_str())
                    .unwrap_or("{}");
                let arguments = serde_json::from_str(args_str).unwrap_or_else(|_| json!({}));
                if !name.is_empty() {
                    let _ = tx.send(LlmStreamEvent::ToolCall(LlmToolCall {
                        id,
                        name,
                        arguments,
                    }));
                }
            }
        }
    }
    Ok(())
}

fn flush_partial_tools(
    partial_tools: &mut BTreeMap<usize, PartialToolCall>,
    tx: &mpsc::UnboundedSender<LlmStreamEvent>,
) {
    for (_, tc) in std::mem::take(partial_tools) {
        if tc.name.is_empty() {
            continue;
        }
        let id = if tc.id.is_empty() {
            format!("call_{}", Uuid::new_v4().simple())
        } else {
            tc.id
        };
        let arguments: Value = if tc.arguments_raw.trim().is_empty() {
            json!({})
        } else {
            serde_json::from_str(&tc.arguments_raw).unwrap_or_else(|_| json!({}))
        };
        let _ = tx.send(LlmStreamEvent::ToolCall(LlmToolCall {
            id,
            name: tc.name,
            arguments,
        }));
    }
}

pub async fn fetch_models(
    http: &reqwest::Client,
    provider: &ProviderConfig,
) -> Result<Vec<String>, String> {
    let base = provider.base_url.trim_end_matches('/');
    let url = format!("{base}/models");

    let mut req = http.get(&url);
    if !provider.api_key.trim().is_empty() {
        req = req.bearer_auth(provider.api_key.trim());
    }
    if provider.kind == "openrouter" {
        req = req
            .header("HTTP-Referer", "https://github.com/GTX555/michi-bot")
            .header("X-Title", "Michi Bot");
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Failed to reach {}: {e}", url))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(extract_error_message(status.as_u16(), &text));
    }

    let val: Value =
        serde_json::from_str(&text).map_err(|e| format!("Unexpected models JSON: {e}"))?;
    let mut models: Vec<String> = val
        .get("data")
        .and_then(|d| d.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.get("id").and_then(|id| id.as_str()).map(String::from))
                .collect()
        })
        .unwrap_or_default();

    // Ollama sometimes returns { "models": [ { "name": "..." } ] } on /api/tags
    if models.is_empty() {
        if let Some(arr) = val.get("models").and_then(|m| m.as_array()) {
            models = arr
                .iter()
                .filter_map(|item| item.get("name").and_then(|n| n.as_str()).map(String::from))
                .collect();
        }
    }

    models.sort();
    models.dedup();
    Ok(models)
}

fn extract_error_message(status: u16, body: &str) -> String {
    if let Ok(val) = serde_json::from_str::<Value>(body) {
        if let Some(msg) = val
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
        {
            return format!("HTTP {status}: {msg}");
        }
        if let Some(msg) = val.get("message").and_then(|m| m.as_str()) {
            return format!("HTTP {status}: {msg}");
        }
    }
    let trimmed = body.trim();
    if trimmed.is_empty() {
        format!("HTTP {status}")
    } else {
        format!("HTTP {status}: {}", trimmed.chars().take(240).collect::<String>())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn incremental_openai_tool_calls_parse() {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let mut partial = BTreeMap::new();

        parse_openai_sse_chunk(
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_","arguments":"{\"path\":"}}]}}]}"#,
            &mut partial,
            &tx,
        )
        .unwrap();

        parse_openai_sse_chunk(
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"file","arguments":"\"notes.md\"}"}}]}}]}"#,
            &mut partial,
            &tx,
        )
        .unwrap();

        flush_partial_tools(&mut partial, &tx);
        drop(tx);

        let ev = rx.blocking_recv().unwrap();
        match ev {
            LlmStreamEvent::ToolCall(tc) => {
                assert_eq!(tc.id, "call_1");
                assert_eq!(tc.name, "read_file");
                assert_eq!(tc.arguments["path"], "notes.md");
            }
            _ => panic!("expected tool call"),
        }
    }
}
