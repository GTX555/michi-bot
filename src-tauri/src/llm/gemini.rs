use futures_util::StreamExt;
use serde_json::{json, Value};
use tokio::sync::{mpsc, watch};
use uuid::Uuid;

use super::{drain_sse_lines, LlmMessage, LlmStreamEvent, LlmToolCall, LlmToolSpec};
use crate::models::ProviderConfig;

fn build_gemini_contents(messages: &[LlmMessage]) -> Vec<Value> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < messages.len() {
        let msg = &messages[i];
        match msg.role.as_str() {
            "tool" => {
                let mut parts = Vec::new();
                while i < messages.len() && messages[i].role == "tool" {
                    let t = &messages[i];
                    parts.push(json!({
                        "functionResponse": {
                            "name": t.tool_name.clone().unwrap_or_else(|| "tool".into()),
                            "response": {
                                "result": t.content
                            }
                        }
                    }));
                    i += 1;
                }
                out.push(json!({
                    "role": "user",
                    "parts": parts
                }));
            }
            "assistant" => {
                let mut parts = Vec::new();
                if !msg.content.is_empty() {
                    parts.push(json!({ "text": msg.content }));
                }
                for tc in &msg.tool_calls {
                    parts.push(json!({
                        "functionCall": {
                            "name": tc.name,
                            "args": tc.arguments
                        }
                    }));
                }
                if parts.is_empty() {
                    parts.push(json!({ "text": "" }));
                }
                out.push(json!({
                    "role": "model",
                    "parts": parts
                }));
                i += 1;
            }
            _ => {
                let mut parts = vec![json!({ "text": msg.content })];
                for att in &msg.attachments {
                    parts.push(json!({
                        "inlineData": {
                            "mimeType": att.mime_type,
                            "data": att.data_base64
                        }
                    }));
                }
                out.push(json!({
                    "role": "user",
                    "parts": parts
                }));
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
    let clean_model = model.strip_prefix("models/").unwrap_or(model);
    let url = format!(
        "{base}/models/{clean_model}:streamGenerateContent?alt=sse&key={}",
        provider.api_key.trim()
    );

    let mut gen_cfg = json!({
        "temperature": temperature
    });

    let ml = clean_model.to_lowercase();
    if ml.contains("gemini-2.5") || ml.contains("gemini-3") || ml.contains("gemini-4") {
        if let Some(eff) = reasoning_effort.map(str::trim).filter(|s| !s.is_empty() && *s != "auto") {
            let budget = match eff {
                "low" => Some(1024u64),
                "medium" => Some(4096u64),
                "high" => Some(12288u64),
                "xhigh" | "max" => Some(24576u64),
                _ => None,
            };
            if let Some(b) = budget {
                gen_cfg["thinkingConfig"] = json!({ "thinkingBudget": b });
            }
        }
    }

    let mut body = json!({
        "contents": build_gemini_contents(messages),
        "generationConfig": gen_cfg
    });

    if !system_prompt.trim().is_empty() {
        body["systemInstruction"] = json!({
            "parts": [{ "text": system_prompt }]
        });
    }

    if !tools.is_empty() {
        let decls: Vec<Value> = tools
            .iter()
            .map(|t| {
                json!({
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.parameters
                })
            })
            .collect();
        body["tools"] = json!([{
            "functionDeclarations": decls
        }]);
    }

    let resp = http
        .post(&url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Gemini request failed: {e}"))?;

    let status = resp.status();
    if !status.is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {}: {}", status.as_u16(), text));
    }

    let mut stream = resp.bytes_stream();
    let mut buffer = String::new();

    while let Some(chunk_res) = stream.next().await {
        if *cancel.borrow() {
            return Err("Cancelled by user".into());
        }
        let chunk = chunk_res.map_err(|e| format!("Gemini stream error: {e}"))?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        for line in drain_sse_lines(&mut buffer) {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some(data) = trimmed.strip_prefix("data:") {
                parse_gemini_sse_chunk(data.trim(), &tx)?;
            }
        }
    }

    let _ = tx.send(LlmStreamEvent::Done);
    Ok(())
}

fn parse_gemini_sse_chunk(
    data: &str,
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
            .unwrap_or("Gemini API error");
        return Err(msg.to_string());
    }

    if let Some(um) = val.get("usageMetadata") {
        let in_tok = um.get("promptTokenCount").and_then(|v| v.as_u64()).unwrap_or(0);
        let out_tok = um
            .get("candidatesTokenCount")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        if in_tok > 0 || out_tok > 0 {
            let _ = tx.send(LlmStreamEvent::Usage {
                input_tokens: in_tok,
                output_tokens: out_tok,
            });
        }
    }

    let Some(parts) = val
        .get("candidates")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("content"))
        .and_then(|c| c.get("parts"))
        .and_then(|p| p.as_array())
    else {
        return Ok(());
    };

    for part in parts {
        if let Some(fc) = part.get("functionCall") {
            let name = fc
                .get("name")
                .and_then(|n| n.as_str())
                .unwrap_or("")
                .to_string();
            let args = fc.get("args").cloned().unwrap_or_else(|| json!({}));
            if !name.is_empty() {
                let _ = tx.send(LlmStreamEvent::ToolCall(LlmToolCall {
                    id: format!("gem_{}", Uuid::new_v4().simple()),
                    name,
                    arguments: args,
                }));
            }
        } else if let Some(text) = part.get("text").and_then(|t| t.as_str()) {
            let is_thought = part
                .get("thought")
                .and_then(|b| b.as_bool())
                .unwrap_or(false);
            if !text.is_empty() {
                if is_thought {
                    let _ = tx.send(LlmStreamEvent::Reasoning(text.to_string()));
                } else {
                    let _ = tx.send(LlmStreamEvent::Token(text.to_string()));
                }
            }
        }
    }

    Ok(())
}

pub async fn fetch_models(
    http: &reqwest::Client,
    provider: &ProviderConfig,
) -> Result<Vec<String>, String> {
    let base = provider.base_url.trim_end_matches('/');
    let url = format!("{base}/models?key={}", provider.api_key.trim());

    let resp = http
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Failed to reach Gemini API: {e}"))?;

    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("HTTP {}: {}", status.as_u16(), text));
    }

    let val: Value =
        serde_json::from_str(&text).map_err(|e| format!("Invalid Gemini models JSON: {e}"))?;
    let mut models: Vec<String> = val
        .get("models")
        .and_then(|m| m.as_array())
        .map(|arr| {
            arr.iter()
                .filter(|item| {
                    item.get("supportedGenerationMethods")
                        .and_then(|m| m.as_array())
                        .map(|methods| {
                            methods
                                .iter()
                                .any(|x| x.as_str() == Some("generateContent"))
                        })
                        .unwrap_or(true)
                })
                .filter_map(|item| {
                    item.get("name")
                        .and_then(|n| n.as_str())
                        .map(|s| s.strip_prefix("models/").unwrap_or(s).to_string())
                })
                .collect()
        })
        .unwrap_or_default();

    models.sort();
    models.dedup();
    Ok(models)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_gemini_text_and_function_call() {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let chunk = r#"{"candidates":[{"content":{"parts":[{"thought":true,"text":"Thinking..."},{"text":"Hello!"},{"functionCall":{"name":"list_files","args":{"path":"."}}}]}}]}"#;
        parse_gemini_sse_chunk(chunk, &tx).unwrap();
        drop(tx);

        let e1 = rx.blocking_recv().unwrap();
        let e2 = rx.blocking_recv().unwrap();
        let e3 = rx.blocking_recv().unwrap();

        assert!(matches!(e1, LlmStreamEvent::Reasoning(s) if s == "Thinking..."));
        assert!(matches!(e2, LlmStreamEvent::Token(s) if s == "Hello!"));
        assert!(matches!(e3, LlmStreamEvent::ToolCall(tc) if tc.name == "list_files"));
    }
}
