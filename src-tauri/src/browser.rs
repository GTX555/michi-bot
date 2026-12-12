use std::fs;

use serde_json::json;
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, WebviewUrl,
};

use crate::state::AppState;

pub const PREVIEW_LABEL: &str = "preview-browser";

fn encode_query_component(input: &str) -> String {
    let mut out = String::new();
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

pub fn normalize_browser_input(raw: &str) -> Result<String, String> {
    let clean = raw.trim();
    if clean.is_empty() {
        return Err("Enter a URL or search query".into());
    }

    let lower = clean.to_lowercase();
    if lower.starts_with("javascript:")
        || lower.starts_with("data:")
        || lower.starts_with("file:")
        || lower.starts_with("vbscript:")
    {
        return Err("Only http:// and https:// URLs are supported".into());
    }
    let candidate = if lower.starts_with("http://") || lower.starts_with("https://") {
        clean.to_string()
    } else if clean.contains("://") {
        return Err("Only http:// and https:// URLs are supported".into());
    } else if !clean.contains(char::is_whitespace)
        && (lower.starts_with("localhost") || lower.starts_with("127.0.0.1"))
    {
        format!("http://{clean}")
    } else if !clean.contains(char::is_whitespace) && clean.contains('.') {
        format!("https://{clean}")
    } else {
        format!("https://www.google.com/search?q={}", encode_query_component(clean))
    };

    let parsed = Url::parse(&candidate).map_err(|e| format!("Invalid URL '{candidate}': {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http:// and https:// URLs are supported".into());
    }
    Ok(parsed.to_string())
}

pub async fn navigate(
    app: AppHandle,
    state: &AppState,
    raw_url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<String, String> {
    let normalized = normalize_browser_input(&raw_url)?;
    let parsed = Url::parse(&normalized).map_err(|e| format!("Invalid URL: {e}"))?;
    let w = width.max(120.0);
    let h = height.max(120.0);
    let pos_x = x.max(0.0);
    let pos_y = y.max(0.0);

    if let Some(wv) = app.get_webview(PREVIEW_LABEL) {
        let _ = wv.set_bounds(Rect {
            position: LogicalPosition::new(pos_x, pos_y).into(),
            size: LogicalSize::new(w, h).into(),
        });
        wv.navigate(parsed)
            .map_err(|e| format!("Failed navigating preview browser: {e}"))?;
        let _ = wv.show();
        return Ok(normalized);
    }

    let win = app
        .get_window("main")
        .ok_or_else(|| "Main window not available".to_string())?;

    let profile_dir = state.app_data_dir.join("browser_profile");
    fs::create_dir_all(&profile_dir)
        .map_err(|e| format!("Failed creating browser profile directory: {e}"))?;

    let app_nav = app.clone();
    let app_title = app.clone();
    let app_load = app.clone();
    let app_nw = app.clone();

    let builder = WebviewBuilder::new(PREVIEW_LABEL, WebviewUrl::External(parsed))
        .data_directory(profile_dir)
        .disable_drag_drop_handler()
        .on_navigation(move |url| {
            let s = url.as_str();
            if s.starts_with("http://") || s.starts_with("https://") || s.starts_with("about:") {
                let _ = app_nav.emit("preview:navigated", json!({ "url": s }));
                true
            } else {
                false
            }
        })
        .on_document_title_changed(move |_wv, title| {
            let _ = app_title.emit("preview:title", json!({ "title": title }));
        })
        .on_page_load(move |_wv, payload| {
            let loading = matches!(payload.event(), PageLoadEvent::Started);
            let _ = app_load.emit(
                "preview:loading",
                json!({
                    "loading": loading,
                    "url": payload.url().as_str()
                }),
            );
        })
        .on_new_window(move |url, _features| {
            if matches!(url.scheme(), "http" | "https") {
                if let Some(wv) = app_nw.get_webview(PREVIEW_LABEL) {
                    let _ = wv.navigate(url);
                }
            }
            NewWindowResponse::Deny
        });

    win.add_child(builder, LogicalPosition::new(pos_x, pos_y), LogicalSize::new(w, h))
        .map_err(|e| format!("Failed embedding preview browser: {e}"))?;

    Ok(normalized)
}

pub fn set_bounds(app: &AppHandle, x: f64, y: f64, width: f64, height: f64) -> Result<(), String> {
    if let Some(wv) = app.get_webview(PREVIEW_LABEL) {
        wv.set_bounds(Rect {
            position: LogicalPosition::new(x.max(0.0), y.max(0.0)).into(),
            size: LogicalSize::new(width.max(120.0), height.max(120.0)).into(),
        })
        .map_err(|e| format!("Failed updating browser bounds: {e}"))?;
    }
    Ok(())
}

pub fn hide(app: &AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview(PREVIEW_LABEL) {
        wv.hide()
            .map_err(|e| format!("Failed hiding preview browser: {e}"))?;
    }
    Ok(())
}

pub fn show(app: &AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview(PREVIEW_LABEL) {
        wv.show()
            .map_err(|e| format!("Failed showing preview browser: {e}"))?;
    }
    Ok(())
}

pub fn go_back(app: &AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview(PREVIEW_LABEL) {
        wv.eval("window.history.back();")
            .map_err(|e| format!("Failed going back: {e}"))?;
    }
    Ok(())
}

pub fn go_forward(app: &AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview(PREVIEW_LABEL) {
        wv.eval("window.history.forward();")
            .map_err(|e| format!("Failed going forward: {e}"))?;
    }
    Ok(())
}

pub fn reload(app: &AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview(PREVIEW_LABEL) {
        wv.reload()
            .map_err(|e| format!("Failed reloading preview browser: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_urls_and_queries_cleanly() {
        assert_eq!(
            normalize_browser_input("google.com").unwrap(),
            "https://google.com/"
        );
        assert_eq!(
            normalize_browser_input("localhost:5173").unwrap(),
            "http://localhost:5173/"
        );
        assert_eq!(
            normalize_browser_input("127.0.0.1:3000/app").unwrap(),
            "http://127.0.0.1:3000/app"
        );
        assert_eq!(
            normalize_browser_input("https://github.com/GTX555/michi-bot").unwrap(),
            "https://github.com/GTX555/michi-bot"
        );
        assert_eq!(
            normalize_browser_input("tauri v2 webview").unwrap(),
            "https://www.google.com/search?q=tauri+v2+webview"
        );
        assert!(normalize_browser_input("   ").is_err());
        assert!(normalize_browser_input("javascript:alert(1)").is_err());
    }
}
