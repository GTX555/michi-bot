use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::time::Duration;

use futures_util::StreamExt;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use crate::models::{UpdateInfo, UpdateProgress};

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let core = clean.split(['-', '+']).next()?.trim();
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(cur), Some(lat)) => lat > cur,
        _ => false,
    }
}

pub async fn check_for_updates(
    http: &reqwest::Client,
    repo_slug: &str,
) -> Result<UpdateInfo, String> {
    let repo = repo_slug.trim().trim_matches('/');
    if repo.is_empty() || !repo.contains('/') {
        return Err("Invalid GitHub repository slug (expected owner/repo)".into());
    }

    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let resp = http
        .get(&url)
        .timeout(Duration::from_secs(15))
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", format!("MichiBot/{CURRENT_VERSION}"))
        .send()
        .await
        .map_err(|e| format!("Failed to check GitHub updates: {e}"))?;

    if resp.status().as_u16() == 404 {
        return Ok(UpdateInfo {
            update_available: false,
            current_version: CURRENT_VERSION.to_string(),
            latest_version: CURRENT_VERSION.to_string(),
            release_name: String::new(),
            release_notes: String::new(),
            release_url: format!("https://github.com/{repo}/releases"),
            download_url: None,
            asset_name: None,
            asset_size: 0,
            asset_digest: None,
        });
    }

    if !resp.status().is_success() {
        let status = resp.status().as_u16();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("GitHub API HTTP {status}: {}", body.chars().take(200).collect::<String>()));
    }

    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid GitHub release JSON: {e}"))?;

    let tag_name = val
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(CURRENT_VERSION);
    let latest_version = tag_name.trim_start_matches(['v', 'V']).to_string();
    let release_name = val
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(tag_name)
        .to_string();
    let release_notes = val
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let release_url = val
        .get("html_url")
        .and_then(|v| v.as_str())
        .map(String::from)
        .unwrap_or_else(|| format!("https://github.com/{repo}/releases"));

    let assets = val
        .get("assets")
        .and_then(|a| a.as_array())
        .cloned()
        .unwrap_or_default();

    // Prefer NSIS *-setup.exe over *.msi
    let chosen_asset = assets
        .iter()
        .find(|a| {
            a.get("name")
                .and_then(|n| n.as_str())
                .map(|n| {
                    let low = n.to_lowercase();
                    low.ends_with("-setup.exe") || low.ends_with(".exe")
                })
                .unwrap_or(false)
        })
        .or_else(|| {
            assets.iter().find(|a| {
                a.get("name")
                    .and_then(|n| n.as_str())
                    .map(|n| n.to_lowercase().ends_with(".msi"))
                    .unwrap_or(false)
            })
        });

    let (download_url, asset_name, asset_size, asset_digest) = if let Some(asset) = chosen_asset {
        (
            asset
                .get("browser_download_url")
                .and_then(|v| v.as_str())
                .map(String::from),
            asset.get("name").and_then(|v| v.as_str()).map(String::from),
            asset.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
            asset.get("digest").and_then(|v| v.as_str()).map(String::from),
        )
    } else {
        (None, None, 0, None)
    };

    Ok(UpdateInfo {
        update_available: is_newer_version(CURRENT_VERSION, &latest_version),
        current_version: CURRENT_VERSION.to_string(),
        latest_version,
        release_name,
        release_notes,
        release_url,
        download_url,
        asset_name,
        asset_size,
        asset_digest,
    })
}

pub async fn download_and_install_update(
    app: AppHandle,
    http: &reqwest::Client,
    download_url: String,
    asset_name: String,
    expected_digest: Option<String>,
) -> Result<(), String> {
    if !(download_url.starts_with("https://github.com/")
        || download_url.starts_with("https://objects.githubusercontent.com/")
        || download_url.starts_with("https://release-assets.githubusercontent.com/"))
    {
        return Err("Update download URL must be hosted on GitHub".into());
    }

    let safe_name = std::path::Path::new(&asset_name)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid installer filename".to_string())?
        .to_string();
    let lower_name = safe_name.to_lowercase();
    if !(lower_name.ends_with(".exe") || lower_name.ends_with(".msi")) {
        return Err("Unsupported installer format (expected .exe or .msi)".into());
    }

    let updates_dir = PathBuf::from(std::env::temp_dir()).join("MichiBot-Updates");
    fs::create_dir_all(&updates_dir)
        .map_err(|e| format!("Failed to create updates directory: {e}"))?;
    let dest_path = updates_dir.join(&safe_name);

    let _ = app.emit(
        "update:progress",
        UpdateProgress {
            stage: "downloading".into(),
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 0.0,
        },
    );

    let resp = http
        .get(&download_url)
        .timeout(Duration::from_secs(300))
        .header("User-Agent", format!("MichiBot/{CURRENT_VERSION}"))
        .send()
        .await
        .map_err(|e| format!("Download failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Download failed with HTTP {}", resp.status().as_u16()));
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    let mut file =
        File::create(&dest_path).map_err(|e| format!("Failed to create installer file: {e}"))?;
    let mut hasher = Sha256::new();
    let mut downloaded_bytes: u64 = 0;
    let mut stream = resp.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Stream interrupted: {e}"))?;
        file.write_all(&chunk)
            .map_err(|e| format!("Failed writing installer: {e}"))?;
        hasher.update(&chunk);
        downloaded_bytes += chunk.len() as u64;

        let percent = if total_bytes > 0 {
            ((downloaded_bytes as f32 / total_bytes as f32) * 100.0).min(100.0)
        } else {
            0.0
        };
        let _ = app.emit(
            "update:progress",
            UpdateProgress {
                stage: "downloading".into(),
                downloaded_bytes,
                total_bytes,
                percent,
            },
        );
    }
    drop(file);

    // Verify SHA-256 digest if GitHub provided one
    if let Some(expected) = expected_digest {
        let expected_hex = expected
            .trim()
            .strip_prefix("sha256:")
            .unwrap_or(expected.trim())
            .to_lowercase();
        let digest = hasher.finalize();
        let actual_hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
        if !expected_hex.is_empty() && actual_hex != expected_hex {
            let _ = fs::remove_file(&dest_path);
            return Err(format!(
                "SHA-256 verification failed (expected {expected_hex}, got {actual_hex})"
            ));
        }
    }

    let _ = app.emit(
        "update:progress",
        UpdateProgress {
            stage: "launching".into(),
            downloaded_bytes,
            total_bytes: total_bytes.max(downloaded_bytes),
            percent: 100.0,
        },
    );

    #[cfg(target_os = "windows")]
    {
        if lower_name.ends_with(".msi") {
            std::process::Command::new("msiexec.exe")
                .args(["/i", &dest_path.to_string_lossy()])
                .spawn()
                .map_err(|e| format!("Failed to launch MSI installer: {e}"))?;
        } else {
            std::process::Command::new(&dest_path)
                .spawn()
                .map_err(|e| format!("Failed to launch setup installer: {e}"))?;
        }
    }

    tokio::time::sleep(Duration::from_millis(350)).await;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_tags_correctly() {
        assert_eq!(parse_semver("v0.2.0"), Some((0, 2, 0)));
        assert_eq!(parse_semver("0.1.0-beta.1"), Some((0, 1, 0)));
        assert!(is_newer_version("0.1.0", "0.2.0"));
        assert!(is_newer_version("0.2.0", "v1.0.0"));
        assert!(!is_newer_version("0.2.0", "v0.2.0"));
        assert!(!is_newer_version("0.2.0", "0.1.9"));
        assert!(!is_newer_version("0.2.0", "invalid"));
    }
}
