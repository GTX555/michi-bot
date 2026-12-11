use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::models::{
    AppSettings, Bot, BotMemory, BotTemplate, BotTodo, ChatMessage, CreateBotInput, CustomCommand,
    PluginConfig, ProviderConfig, Routine, RoutineRun, SaveCustomCommandInput, SavePluginInput,
    SaveRoutineInput, SidebarSection, TeamEvent, TodoInput, ToolExecutionRecord, UpdateBotInput,
};

pub fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

pub fn init_db(app_data_dir: &Path) -> Result<Connection, String> {
    fs::create_dir_all(app_data_dir).map_err(|e| format!("Failed to create app data dir: {e}"))?;
    let workspaces_root = app_data_dir.join("workspaces");
    fs::create_dir_all(&workspaces_root)
        .map_err(|e| format!("Failed to create workspaces root: {e}"))?;

    let db_path = app_data_dir.join("michi_bot.db");
    let conn = Connection::open(&db_path).map_err(|e| format!("Failed to open SQLite DB: {e}"))?;

    init_schema(&conn)?;
    seed_if_empty(&conn, &workspaces_root)?;
    migrate_v2_remove_presets(&conn)?;
    migrate_v3_agy_and_team(&conn)?;
    migrate_v4_attachments_todos_metrics(&conn)?;
    migrate_v5_v050(&conn)?;

    Ok(conn)
}

pub fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS providers (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            kind TEXT NOT NULL,
            base_url TEXT NOT NULL,
            api_key TEXT NOT NULL DEFAULT '',
            default_model TEXT NOT NULL DEFAULT '',
            models_json TEXT NOT NULL DEFAULT '[]',
            enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sections (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            collapsed INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS bots (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            role TEXT NOT NULL,
            avatar_shape TEXT NOT NULL,
            accent_color TEXT NOT NULL,
            section_id TEXT NOT NULL,
            is_primary INTEGER NOT NULL DEFAULT 0,
            is_pinned INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0,
            system_prompt TEXT NOT NULL DEFAULT '',
            provider_id TEXT,
            model TEXT,
            temperature REAL NOT NULL DEFAULT 0.7,
            max_steps INTEGER NOT NULL DEFAULT 12,
            workspace_dir TEXT NOT NULL,
            approval_mode TEXT NOT NULL DEFAULT 'sensitive',
            enabled_tools_json TEXT NOT NULL DEFAULT '[]',
            status TEXT NOT NULL DEFAULT 'idle',
            agy_conversation_id TEXT,
            reasoning_effort TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            bot_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            reasoning TEXT,
            tool_calls_json TEXT,
            created_at TEXT NOT NULL,
            routine_id TEXT,
            sender_bot_id TEXT,
            sender_bot_name TEXT,
            attachments_json TEXT,
            model_used TEXT,
            provider_used TEXT,
            input_tokens INTEGER,
            output_tokens INTEGER,
            tokens_per_sec REAL,
            cost_usd REAL,
            produced_files_json TEXT,
            FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_messages_bot_created ON messages(bot_id, created_at);

        CREATE TABLE IF NOT EXISTS custom_commands (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            description TEXT NOT NULL DEFAULT '',
            prompt_template TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS plugins (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            kind TEXT NOT NULL,
            category TEXT NOT NULL,
            description TEXT NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 0,
            config_json TEXT NOT NULL DEFAULT '{}',
            status TEXT NOT NULL DEFAULT 'disconnected',
            last_error TEXT,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS bot_todos (
            id TEXT PRIMARY KEY,
            bot_id TEXT NOT NULL,
            title TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_bot_todos_bot ON bot_todos(bot_id, sort_order);

        CREATE TABLE IF NOT EXISTS team_events (
            id TEXT PRIMARY KEY,
            event_type TEXT NOT NULL,
            from_bot_id TEXT NOT NULL,
            from_bot_name TEXT NOT NULL,
            to_bot_id TEXT,
            to_bot_name TEXT,
            summary TEXT NOT NULL,
            status TEXT NOT NULL,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_team_events_created ON team_events(created_at);

        CREATE TABLE IF NOT EXISTS tool_executions (
            id TEXT PRIMARY KEY,
            bot_id TEXT NOT NULL,
            message_id TEXT NOT NULL,
            tool_name TEXT NOT NULL,
            arguments_json TEXT NOT NULL,
            output TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_tool_exec_bot_created ON tool_executions(bot_id, created_at);

        CREATE TABLE IF NOT EXISTS memories (
            id TEXT PRIMARY KEY,
            bot_id TEXT NOT NULL,
            key TEXT NOT NULL,
            content TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE(bot_id, key),
            FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS routines (
            id TEXT PRIMARY KEY,
            bot_id TEXT NOT NULL,
            name TEXT NOT NULL,
            prompt TEXT NOT NULL,
            schedule_type TEXT NOT NULL,
            schedule_value TEXT NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            last_run_at TEXT,
            next_run_at TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS routine_runs (
            id TEXT PRIMARY KEY,
            routine_id TEXT NOT NULL,
            bot_id TEXT NOT NULL,
            status TEXT NOT NULL,
            summary TEXT NOT NULL DEFAULT '',
            started_at TEXT NOT NULL,
            finished_at TEXT,
            FOREIGN KEY (routine_id) REFERENCES routines(id) ON DELETE CASCADE,
            FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        "#,
    )
    .map_err(|e| format!("Failed to initialize DB schema: {e}"))
}

pub fn seed_if_empty(conn: &Connection, workspaces_root: &Path) -> Result<(), String> {
    // Ensure transient statuses reset to idle on startup
    conn.execute("UPDATE bots SET status = 'idle' WHERE status != 'idle'", [])
        .map_err(|e| e.to_string())?;

    let initialized: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'db_initialized'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if initialized.is_some() {
        return Ok(());
    }

    let provider_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM providers", [], |row| row.get(0))
        .unwrap_or(0);

    if provider_count > 0 {
        // Legacy v0.1.0 DB already seeded
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('db_initialized', '1')
             ON CONFLICT(key) DO UPDATE SET value = '1'",
            [],
        )
        .map_err(|e| e.to_string())?;
        return Ok(());
    }

    let now = now_iso();

    let default_providers = vec![
        ProviderConfig {
            id: "prov-openai".into(),
            name: "OpenAI".into(),
            kind: "openai".into(),
            base_url: "https://api.openai.com/v1".into(),
            api_key: String::new(),
            default_model: "gpt-4.1".into(),
            models: vec![
                "gpt-4.1".into(),
                "gpt-4.1-mini".into(),
                "gpt-4o".into(),
                "o3-mini".into(),
            ],
            enabled: true,
            created_at: now.clone(),
        },
        ProviderConfig {
            id: "prov-anthropic".into(),
            name: "Anthropic".into(),
            kind: "anthropic".into(),
            base_url: "https://api.anthropic.com/v1".into(),
            api_key: String::new(),
            default_model: "claude-sonnet-4-20250514".into(),
            models: vec![
                "claude-sonnet-4-20250514".into(),
                "claude-3-7-sonnet-20250219".into(),
                "claude-3-5-haiku-20241022".into(),
            ],
            enabled: true,
            created_at: now.clone(),
        },
        ProviderConfig {
            id: "prov-gemini".into(),
            name: "Google Gemini".into(),
            kind: "gemini".into(),
            base_url: "https://generativelanguage.googleapis.com/v1beta".into(),
            api_key: String::new(),
            default_model: "gemini-2.5-flash".into(),
            models: vec![
                "gemini-2.5-pro".into(),
                "gemini-2.5-flash".into(),
                "gemini-2.0-flash".into(),
            ],
            enabled: true,
            created_at: now.clone(),
        },
        ProviderConfig {
            id: "prov-xai".into(),
            name: "xAI (Grok)".into(),
            kind: "xai".into(),
            base_url: "https://api.x.ai/v1".into(),
            api_key: String::new(),
            default_model: "grok-3".into(),
            models: vec!["grok-3".into(), "grok-3-mini".into(), "grok-2-1212".into()],
            enabled: true,
            created_at: now.clone(),
        },
        ProviderConfig {
            id: "prov-openrouter".into(),
            name: "OpenRouter".into(),
            kind: "openrouter".into(),
            base_url: "https://openrouter.ai/api/v1".into(),
            api_key: String::new(),
            default_model: "anthropic/claude-sonnet-4".into(),
            models: vec![
                "anthropic/claude-sonnet-4".into(),
                "openai/gpt-4.1".into(),
                "google/gemini-2.5-flash".into(),
                "deepseek/deepseek-chat-v3-0324".into(),
            ],
            enabled: true,
            created_at: now.clone(),
        },
        ProviderConfig {
            id: "prov-ollama".into(),
            name: "Ollama (Local)".into(),
            kind: "ollama".into(),
            base_url: "http://127.0.0.1:11434/v1".into(),
            api_key: String::new(),
            default_model: "llama3.2".into(),
            models: vec![
                "llama3.2".into(),
                "qwen2.5-coder:7b".into(),
                "deepseek-r1:8b".into(),
            ],
            enabled: true,
            created_at: now.clone(),
        },
        ProviderConfig {
            id: "prov-lmstudio".into(),
            name: "LM Studio (Local)".into(),
            kind: "lmstudio".into(),
            base_url: "http://127.0.0.1:1234/v1".into(),
            api_key: String::new(),
            default_model: "local-model".into(),
            models: vec!["local-model".into()],
            enabled: true,
            created_at: now.clone(),
        },
    ];

    for prov in &default_providers {
        save_provider(conn, prov)?;
    }

    // Single clean default section; no preset bots
    conn.execute(
        "INSERT OR IGNORE INTO sections (id, name, sort_order, collapsed) VALUES ('sec-bots', 'Bots', 0, 0)",
        [],
    )
    .map_err(|e| e.to_string())?;

    // Seed default settings
    let default_settings = AppSettings {
        theme: "dark".into(),
        default_provider_id: None,
        default_model: None,
        global_hotkey: "Alt+Space".into(),
        minimize_to_tray: true,
        notifications_enabled: true,
        workspaces_root: workspaces_root.to_string_lossy().to_string(),
        update_repo: "GTX555/michi-bot".into(),
        engine_mode: "api".into(),
        agy_binary_path: "agy".into(),
        agy_default_model: None,
        agy_permission_mode: "accept-edits".into(),
        agy_effort: None,
    };
    save_settings(conn, &default_settings)?;

    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('db_initialized', '1')
         ON CONFLICT(key) DO UPDATE SET value = '1'",
        [],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

pub fn migrate_v2_remove_presets(conn: &Connection) -> Result<(), String> {
    let done: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'migrated_v2_no_presets'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if done.is_some() {
        return Ok(());
    }

    for preset_id in ["bot-michi", "bot-forge", "bot-scout", "bot-pulse"] {
        let user_msgs: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM messages WHERE bot_id = ?1 AND role = 'user'",
                params![preset_id],
                |row| row.get(0),
            )
            .unwrap_or(0);
        if user_msgs == 0 {
            let _ = conn.execute("DELETE FROM bots WHERE id = ?1", params![preset_id]);
        }
    }

    // Unlock primary lock & normalize legacy geometric avatar shapes to 'classic'
    let _ = conn.execute("UPDATE bots SET is_primary = 0 WHERE is_primary != 0", []);
    let _ = conn.execute(
        "UPDATE bots SET avatar_shape = 'classic'
         WHERE avatar_shape NOT IN ('classic','noir','shades','pixel','coder','boss','sketch','film')",
        [],
    );

    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('migrated_v2_no_presets', '1')
         ON CONFLICT(key) DO UPDATE SET value = '1'",
        [],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

fn has_column(conn: &Connection, table: &str, col: &str) -> bool {
    let sql = format!("PRAGMA table_info({table})");
    let Ok(mut stmt) = conn.prepare(&sql) else {
        return false;
    };
    let Ok(rows) = stmt.query_map([], |row| row.get::<_, String>(1)) else {
        return false;
    };
    for r in rows.flatten() {
        if r == col {
            return true;
        }
    }
    false
}

pub fn migrate_v3_agy_and_team(conn: &Connection) -> Result<(), String> {
    if !has_column(conn, "bots", "agy_conversation_id") {
        conn.execute("ALTER TABLE bots ADD COLUMN agy_conversation_id TEXT", [])
            .map_err(|e| format!("Failed adding agy_conversation_id: {e}"))?;
    }
    if !has_column(conn, "messages", "sender_bot_id") {
        conn.execute("ALTER TABLE messages ADD COLUMN sender_bot_id TEXT", [])
            .map_err(|e| format!("Failed adding sender_bot_id: {e}"))?;
    }
    if !has_column(conn, "messages", "sender_bot_name") {
        conn.execute("ALTER TABLE messages ADD COLUMN sender_bot_name TEXT", [])
            .map_err(|e| format!("Failed adding sender_bot_name: {e}"))?;
    }

    let done: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'migrated_v3_team_tools'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if done.is_none() {
        let bots = list_bots(conn)?;
        for b in bots {
            let mut tools = b.enabled_tools;
            let mut changed = false;
            for t in ["list_bots", "create_bot", "message_bot", "read_bot_chat"] {
                if !tools.iter().any(|x| x == t) {
                    tools.push(t.to_string());
                    changed = true;
                }
            }
            if changed {
                let json = serde_json::to_string(&tools).unwrap_or_else(|_| "[]".into());
                let _ = conn.execute(
                    "UPDATE bots SET enabled_tools_json = ?1 WHERE id = ?2",
                    params![json, b.id],
                );
            }
        }
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('migrated_v3_team_tools', '1')
             ON CONFLICT(key) DO UPDATE SET value = '1'",
            [],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(())
}

pub fn migrate_v4_attachments_todos_metrics(conn: &Connection) -> Result<(), String> {
    let msg_cols = [
        ("attachments_json", "TEXT"),
        ("model_used", "TEXT"),
        ("provider_used", "TEXT"),
        ("input_tokens", "INTEGER"),
        ("output_tokens", "INTEGER"),
        ("tokens_per_sec", "REAL"),
        ("cost_usd", "REAL"),
    ];
    for (col, ty) in msg_cols {
        if !has_column(conn, "messages", col) {
            let sql = format!("ALTER TABLE messages ADD COLUMN {col} {ty}");
            conn.execute(&sql, [])
                .map_err(|e| format!("Failed adding messages.{col}: {e}"))?;
        }
    }

    let done: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'migrated_v4_todos'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if done.is_none() {
        let bots = list_bots(conn)?;
        for b in bots {
            let mut tools = b.enabled_tools;
            if !tools.iter().any(|x| x == "update_todos") {
                tools.push("update_todos".to_string());
                let json = serde_json::to_string(&tools).unwrap_or_else(|_| "[]".into());
                let _ = conn.execute(
                    "UPDATE bots SET enabled_tools_json = ?1 WHERE id = ?2",
                    params![json, b.id],
                );
            }
        }
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('migrated_v4_todos', '1')
             ON CONFLICT(key) DO UPDATE SET value = '1'",
            [],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(())
}

pub fn migrate_v5_v050(conn: &Connection) -> Result<(), String> {
    if !has_column(conn, "bots", "reasoning_effort") {
        conn.execute("ALTER TABLE bots ADD COLUMN reasoning_effort TEXT", [])
            .map_err(|e| format!("Failed adding bots.reasoning_effort: {e}"))?;
    }
    if !has_column(conn, "messages", "produced_files_json") {
        conn.execute("ALTER TABLE messages ADD COLUMN produced_files_json TEXT", [])
            .map_err(|e| format!("Failed adding messages.produced_files_json: {e}"))?;
    }

    // Seed built-in extensible plugin catalog
    for plugin in crate::plugins::default_plugin_catalog() {
        conn.execute(
            "INSERT OR IGNORE INTO plugins (id, name, kind, category, description, enabled, config_json, status, last_error, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                plugin.id,
                plugin.name,
                plugin.kind,
                plugin.category,
                plugin.description,
                plugin.enabled as i32,
                plugin.config_json,
                plugin.status,
                plugin.last_error,
                plugin.updated_at
            ],
        )
        .map_err(|e| format!("Failed seeding plugin '{}': {e}", plugin.id))?;
    }

    // Seed 3 starter custom "/" slash commands once
    let done: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'migrated_v5_commands'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if done.is_none() {
        let now = now_iso();
        let starters = [
            (
                "cmd-summarize",
                "summarize",
                "Summarize text, URLs, or workspace files concisely",
                "Summarize the following clearly with key takeaways and action items:\n\n{{args}}",
            ),
            (
                "cmd-review",
                "review",
                "Review code or workspace changes for bugs and edge cases",
                "Review the specified files or code carefully for correctness bugs, security issues, and missing edge cases. Be concise and list findings by severity:\n\n{{args}}",
            ),
            (
                "cmd-plan",
                "plan",
                "Break down a goal into concrete milestones with update_todos",
                "Design a step-by-step plan using `update_todos` before executing. Goal:\n\n{{args}}",
            ),
        ];
        for (id, name, desc, tpl) in starters {
            let _ = conn.execute(
                "INSERT OR IGNORE INTO custom_commands (id, name, description, prompt_template, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
                params![id, name, desc, tpl, now],
            );
        }
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('migrated_v5_commands', '1')
             ON CONFLICT(key) DO UPDATE SET value = '1'",
            [],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(())
}

pub fn get_settings(conn: &Connection, app_data_dir: &Path) -> Result<AppSettings, String> {
    let val: Option<String> = conn
        .query_row(
            "SELECT value FROM settings WHERE key = 'app_settings'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    if let Some(json) = val {
        if let Ok(parsed) = serde_json::from_str::<AppSettings>(&json) {
            return Ok(parsed);
        }
    }

    Ok(AppSettings {
        theme: "dark".into(),
        default_provider_id: None,
        default_model: None,
        global_hotkey: "Alt+Space".into(),
        minimize_to_tray: true,
        notifications_enabled: true,
        workspaces_root: app_data_dir
            .join("workspaces")
            .to_string_lossy()
            .to_string(),
        update_repo: "GTX555/michi-bot".into(),
        engine_mode: "api".into(),
        agy_binary_path: "agy".into(),
        agy_default_model: None,
        agy_permission_mode: "accept-edits".into(),
        agy_effort: None,
    })
}

pub fn save_settings(conn: &Connection, settings: &AppSettings) -> Result<(), String> {
    let json = serde_json::to_string(settings).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('app_settings', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![json],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_providers(conn: &Connection) -> Result<Vec<ProviderConfig>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, kind, base_url, api_key, default_model, models_json, enabled, created_at
             FROM providers ORDER BY created_at ASC, name ASC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            let models_json: String = row.get(6)?;
            let models: Vec<String> = serde_json::from_str(&models_json).unwrap_or_default();
            Ok(ProviderConfig {
                id: row.get(0)?,
                name: row.get(1)?,
                kind: row.get(2)?,
                base_url: row.get(3)?,
                api_key: row.get(4)?,
                default_model: row.get(5)?,
                models,
                enabled: row.get::<_, i32>(7)? != 0,
                created_at: row.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn get_provider(conn: &Connection, id: &str) -> Result<Option<ProviderConfig>, String> {
    conn.query_row(
        "SELECT id, name, kind, base_url, api_key, default_model, models_json, enabled, created_at
         FROM providers WHERE id = ?1",
        params![id],
        |row| {
            let models_json: String = row.get(6)?;
            let models: Vec<String> = serde_json::from_str(&models_json).unwrap_or_default();
            Ok(ProviderConfig {
                id: row.get(0)?,
                name: row.get(1)?,
                kind: row.get(2)?,
                base_url: row.get(3)?,
                api_key: row.get(4)?,
                default_model: row.get(5)?,
                models,
                enabled: row.get::<_, i32>(7)? != 0,
                created_at: row.get(8)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn save_provider(conn: &Connection, p: &ProviderConfig) -> Result<ProviderConfig, String> {
    let id = if p.id.trim().is_empty() {
        format!("prov-{}", Uuid::new_v4())
    } else {
        p.id.clone()
    };
    let created_at = if p.created_at.trim().is_empty() {
        now_iso()
    } else {
        p.created_at.clone()
    };
    let models_json = serde_json::to_string(&p.models).unwrap_or_else(|_| "[]".into());

    conn.execute(
        "INSERT INTO providers (id, name, kind, base_url, api_key, default_model, models_json, enabled, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            kind = excluded.kind,
            base_url = excluded.base_url,
            api_key = excluded.api_key,
            default_model = excluded.default_model,
            models_json = excluded.models_json,
            enabled = excluded.enabled",
        params![
            id,
            p.name.trim(),
            p.kind.trim(),
            p.base_url.trim().trim_end_matches('/'),
            p.api_key.trim(),
            p.default_model.trim(),
            models_json,
            p.enabled as i32,
            created_at
        ],
    )
    .map_err(|e| e.to_string())?;

    get_provider(conn, &id)?.ok_or_else(|| "Saved provider not found".into())
}

pub fn delete_provider(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE bots SET provider_id = NULL, model = NULL WHERE provider_id = ?1",
        params![id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM providers WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_sections(conn: &Connection) -> Result<Vec<SidebarSection>, String> {
    let mut stmt = conn
        .prepare("SELECT id, name, sort_order, collapsed FROM sections ORDER BY sort_order ASC, name ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(SidebarSection {
                id: row.get(0)?,
                name: row.get(1)?,
                sort_order: row.get(2)?,
                collapsed: row.get::<_, i32>(3)? != 0,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn create_section(conn: &Connection, name: &str) -> Result<SidebarSection, String> {
    let max_order: i32 = conn
        .query_row(
            "SELECT COALESCE(MAX(sort_order), -1) FROM sections",
            [],
            |row| row.get(0),
        )
        .unwrap_or(-1);
    let sec = SidebarSection {
        id: format!("sec-{}", Uuid::new_v4()),
        name: name.trim().to_string(),
        sort_order: max_order + 1,
        collapsed: false,
    };
    conn.execute(
        "INSERT INTO sections (id, name, sort_order, collapsed) VALUES (?1, ?2, ?3, 0)",
        params![sec.id, sec.name, sec.sort_order],
    )
    .map_err(|e| e.to_string())?;
    Ok(sec)
}

pub fn update_section(conn: &Connection, sec: &SidebarSection) -> Result<(), String> {
    conn.execute(
        "UPDATE sections SET name = ?1, sort_order = ?2, collapsed = ?3 WHERE id = ?4",
        params![sec.name.trim(), sec.sort_order, sec.collapsed as i32, sec.id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_section(conn: &Connection, id: &str) -> Result<(), String> {
    let fallback: Option<String> = conn
        .query_row(
            "SELECT id FROM sections WHERE id != ?1 ORDER BY sort_order ASC LIMIT 1",
            params![id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let fallback_id = fallback.ok_or_else(|| "Cannot delete the last sidebar section".to_string())?;
    conn.execute(
        "UPDATE bots SET section_id = ?1 WHERE section_id = ?2",
        params![fallback_id, id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM sections WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn map_bot_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Bot> {
    let tools_json: String = row.get(16)?;
    let enabled_tools: Vec<String> = serde_json::from_str(&tools_json).unwrap_or_default();
    Ok(Bot {
        id: row.get(0)?,
        name: row.get(1)?,
        role: row.get(2)?,
        avatar_shape: row.get(3)?,
        accent_color: row.get(4)?,
        section_id: row.get(5)?,
        is_primary: row.get::<_, i32>(6)? != 0,
        is_pinned: row.get::<_, i32>(7)? != 0,
        sort_order: row.get(8)?,
        system_prompt: row.get(9)?,
        provider_id: row.get(10)?,
        model: row.get(11)?,
        temperature: row.get(12)?,
        max_steps: row.get::<_, i32>(13)? as u32,
        workspace_dir: row.get(14)?,
        approval_mode: row.get(15)?,
        enabled_tools,
        status: row.get(17)?,
        agy_conversation_id: row.get(18)?,
        reasoning_effort: row.get(19)?,
        created_at: row.get(20)?,
        updated_at: row.get(21)?,
    })
}

pub fn list_bots(conn: &Connection) -> Result<Vec<Bot>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, role, avatar_shape, accent_color, section_id,
                    is_primary, is_pinned, sort_order, system_prompt, provider_id, model,
                    temperature, max_steps, workspace_dir, approval_mode, enabled_tools_json,
                    status, agy_conversation_id, reasoning_effort, created_at, updated_at
             FROM bots ORDER BY is_primary DESC, sort_order ASC, created_at ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], map_bot_row).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn get_bot(conn: &Connection, id: &str) -> Result<Option<Bot>, String> {
    conn.query_row(
        "SELECT id, name, role, avatar_shape, accent_color, section_id,
                is_primary, is_pinned, sort_order, system_prompt, provider_id, model,
                temperature, max_steps, workspace_dir, approval_mode, enabled_tools_json,
                status, agy_conversation_id, reasoning_effort, created_at, updated_at
         FROM bots WHERE id = ?1",
        params![id],
        map_bot_row,
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn find_bot_by_name_or_id(conn: &Connection, query: &str) -> Result<Option<Bot>, String> {
    let clean = query.trim();
    if clean.is_empty() {
        return Ok(None);
    }
    if let Some(by_id) = get_bot(conn, clean)? {
        return Ok(Some(by_id));
    }
    conn.query_row(
        "SELECT id, name, role, avatar_shape, accent_color, section_id,
                is_primary, is_pinned, sort_order, system_prompt, provider_id, model,
                temperature, max_steps, workspace_dir, approval_mode, enabled_tools_json,
                status, agy_conversation_id, reasoning_effort, created_at, updated_at
         FROM bots WHERE LOWER(TRIM(name)) = LOWER(?1) LIMIT 1",
        params![clean],
        map_bot_row,
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn set_bot_agy_conversation_id(
    conn: &Connection,
    bot_id: &str,
    conv_id: Option<&str>,
) -> Result<(), String> {
    conn.execute(
        "UPDATE bots SET agy_conversation_id = ?1 WHERE id = ?2",
        params![conv_id, bot_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn create_bot(
    conn: &Connection,
    app_data_dir: &Path,
    input: CreateBotInput,
) -> Result<Bot, String> {
    let id = format!("bot-{}", Uuid::new_v4().simple());
    let now = now_iso();
    let max_order: i32 = conn
        .query_row("SELECT COALESCE(MAX(sort_order), 0) FROM bots", [], |row| {
            row.get(0)
        })
        .unwrap_or(0);

    let settings = get_settings(conn, app_data_dir)?;
    let ws_root = PathBuf::from(&settings.workspaces_root);
    let ws_dir = ws_root.join(&id);
    fs::create_dir_all(&ws_dir).map_err(|e| format!("Failed to create bot workspace: {e}"))?;

    let tools = input.enabled_tools.unwrap_or_else(|| {
        vec![
            "list_files".into(),
            "read_file".into(),
            "write_file".into(),
            "delete_file".into(),
            "run_command".into(),
            "web_fetch".into(),
            "save_memory".into(),
            "delete_memory".into(),
            "list_bots".into(),
            "create_bot".into(),
            "message_bot".into(),
            "read_bot_chat".into(),
            "update_todos".into(),
        ]
    });
    let tools_json = serde_json::to_string(&tools).unwrap_or_else(|_| "[]".into());

    conn.execute(
        "INSERT INTO bots (
            id, name, role, avatar_shape, accent_color, section_id,
            is_primary, is_pinned, sort_order, system_prompt, provider_id, model,
            temperature, max_steps, workspace_dir, approval_mode, enabled_tools_json,
            status, reasoning_effort, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, 0, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'idle', ?16, ?17, ?17)",
        params![
            id,
            input.name.trim(),
            input.role.trim(),
            input.avatar_shape,
            input.accent_color,
            input.section_id,
            max_order + 1,
            input.system_prompt,
            input.provider_id,
            input.model,
            input.temperature.unwrap_or(0.7),
            input.max_steps.unwrap_or(12) as i32,
            ws_dir.to_string_lossy().to_string(),
            input.approval_mode.unwrap_or_else(|| "sensitive".into()),
            tools_json,
            input.reasoning_effort.filter(|s| !s.trim().is_empty()),
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    get_bot(conn, &id)?.ok_or_else(|| "Created bot missing".into())
}

pub fn update_bot(conn: &Connection, input: UpdateBotInput) -> Result<Bot, String> {
    let existing = get_bot(conn, &input.id)?.ok_or_else(|| "Bot not found".to_string())?;
    let ws = PathBuf::from(input.workspace_dir.trim());
    if !ws.as_os_str().is_empty() {
        fs::create_dir_all(&ws).map_err(|e| format!("Invalid workspace directory: {e}"))?;
    }
    let tools_json = serde_json::to_string(&input.enabled_tools).unwrap_or_else(|_| "[]".into());
    let now = now_iso();

    conn.execute(
        "UPDATE bots SET
            name = ?1,
            role = ?2,
            avatar_shape = ?3,
            accent_color = ?4,
            section_id = ?5,
            is_pinned = ?6,
            system_prompt = ?7,
            provider_id = ?8,
            model = ?9,
            temperature = ?10,
            max_steps = ?11,
            workspace_dir = ?12,
            approval_mode = ?13,
            enabled_tools_json = ?14,
            reasoning_effort = ?15,
            updated_at = ?16
         WHERE id = ?17",
        params![
            input.name.trim(),
            input.role.trim(),
            input.avatar_shape,
            input.accent_color,
            input.section_id,
            input.is_pinned as i32,
            input.system_prompt,
            input.provider_id.filter(|s| !s.trim().is_empty()),
            input.model.filter(|s| !s.trim().is_empty()),
            input.temperature,
            input.max_steps.clamp(1, 30) as i32,
            if ws.as_os_str().is_empty() {
                existing.workspace_dir
            } else {
                ws.to_string_lossy().to_string()
            },
            input.approval_mode,
            tools_json,
            input.reasoning_effort.filter(|s| !s.trim().is_empty()),
            now,
            input.id
        ],
    )
    .map_err(|e| e.to_string())?;

    get_bot(conn, &input.id)?.ok_or_else(|| "Bot missing after update".into())
}

pub fn set_bot_status(conn: &Connection, bot_id: &str, status: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE bots SET status = ?1, updated_at = ?2 WHERE id = ?3",
        params![status, now_iso(), bot_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_bot(conn: &Connection, bot_id: &str) -> Result<(), String> {
    let _ = get_bot(conn, bot_id)?.ok_or_else(|| "Bot not found".to_string())?;
    conn.execute("DELETE FROM bots WHERE id = ?1", params![bot_id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn reorder_bots(conn: &Connection, ordered_ids: &[String]) -> Result<(), String> {
    for (idx, id) in ordered_ids.iter().enumerate() {
        conn.execute(
            "UPDATE bots SET sort_order = ?1 WHERE id = ?2",
            params![idx as i32, id],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn export_bot_template(conn: &Connection, bot_id: &str) -> Result<BotTemplate, String> {
    let bot = get_bot(conn, bot_id)?.ok_or_else(|| "Bot not found".to_string())?;
    Ok(BotTemplate {
        name: bot.name,
        role: bot.role,
        avatar_shape: bot.avatar_shape,
        accent_color: bot.accent_color,
        system_prompt: bot.system_prompt,
        temperature: bot.temperature,
        max_steps: bot.max_steps,
        approval_mode: bot.approval_mode,
        enabled_tools: bot.enabled_tools,
        version: 1,
    })
}

pub fn import_bot_template(
    conn: &Connection,
    app_data_dir: &Path,
    tpl: BotTemplate,
    section_id: String,
) -> Result<Bot, String> {
    create_bot(
        conn,
        app_data_dir,
        CreateBotInput {
            name: tpl.name,
            role: tpl.role,
            avatar_shape: tpl.avatar_shape,
            accent_color: tpl.accent_color,
            section_id,
            system_prompt: tpl.system_prompt,
            provider_id: None,
            model: None,
            temperature: Some(tpl.temperature),
            max_steps: Some(tpl.max_steps),
            approval_mode: Some(tpl.approval_mode),
            enabled_tools: Some(tpl.enabled_tools),
            reasoning_effort: None,
        },
    )
}

pub fn list_messages(
    conn: &Connection,
    bot_id: &str,
    limit: i64,
) -> Result<Vec<ChatMessage>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, bot_id, role, content, reasoning, tool_calls_json, created_at, routine_id,
                    sender_bot_id, sender_bot_name, attachments_json, model_used, provider_used,
                    input_tokens, output_tokens, tokens_per_sec, cost_usd, produced_files_json
             FROM messages WHERE bot_id = ?1 ORDER BY created_at DESC LIMIT ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![bot_id, limit], |row| {
            Ok(ChatMessage {
                id: row.get(0)?,
                bot_id: row.get(1)?,
                role: row.get(2)?,
                content: row.get(3)?,
                reasoning: row.get(4)?,
                tool_calls_json: row.get(5)?,
                created_at: row.get(6)?,
                routine_id: row.get(7)?,
                sender_bot_id: row.get(8)?,
                sender_bot_name: row.get(9)?,
                attachments_json: row.get(10)?,
                model_used: row.get(11)?,
                provider_used: row.get(12)?,
                input_tokens: row.get::<_, Option<i64>>(13)?.map(|v| v.max(0) as u64),
                output_tokens: row.get::<_, Option<i64>>(14)?.map(|v| v.max(0) as u64),
                tokens_per_sec: row.get(15)?,
                cost_usd: row.get(16)?,
                produced_files_json: row.get(17)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    out.reverse();
    Ok(out)
}

pub fn insert_message(conn: &Connection, msg: &ChatMessage) -> Result<(), String> {
    conn.execute(
        "INSERT INTO messages (
            id, bot_id, role, content, reasoning, tool_calls_json, created_at, routine_id,
            sender_bot_id, sender_bot_name, attachments_json, model_used, provider_used,
            input_tokens, output_tokens, tokens_per_sec, cost_usd, produced_files_json
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
        params![
            msg.id,
            msg.bot_id,
            msg.role,
            msg.content,
            msg.reasoning,
            msg.tool_calls_json,
            msg.created_at,
            msg.routine_id,
            msg.sender_bot_id,
            msg.sender_bot_name,
            msg.attachments_json,
            msg.model_used,
            msg.provider_used,
            msg.input_tokens.map(|v| v as i64),
            msg.output_tokens.map(|v| v as i64),
            msg.tokens_per_sec,
            msg.cost_usd,
            msg.produced_files_json
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_todos(conn: &Connection, bot_id: &str) -> Result<Vec<BotTodo>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, bot_id, title, status, sort_order, updated_at
             FROM bot_todos WHERE bot_id = ?1 ORDER BY sort_order ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![bot_id], |row| {
            Ok(BotTodo {
                id: row.get(0)?,
                bot_id: row.get(1)?,
                title: row.get(2)?,
                status: row.get(3)?,
                sort_order: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn list_all_todos(conn: &Connection) -> Result<Vec<BotTodo>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, bot_id, title, status, sort_order, updated_at
             FROM bot_todos ORDER BY bot_id ASC, sort_order ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(BotTodo {
                id: row.get(0)?,
                bot_id: row.get(1)?,
                title: row.get(2)?,
                status: row.get(3)?,
                sort_order: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn replace_todos(
    conn: &Connection,
    bot_id: &str,
    items: &[TodoInput],
) -> Result<Vec<BotTodo>, String> {
    conn.execute("DELETE FROM bot_todos WHERE bot_id = ?1", params![bot_id])
        .map_err(|e| e.to_string())?;
    let now = now_iso();
    for (idx, item) in items.iter().enumerate() {
        let title = item.title.trim();
        if title.is_empty() {
            continue;
        }
        let status = match item.status.trim().to_lowercase().as_str() {
            "in_progress" | "in-progress" | "active" => "in_progress",
            "done" | "completed" => "done",
            "failed" | "error" => "failed",
            _ => "pending",
        };
        conn.execute(
            "INSERT INTO bot_todos (id, bot_id, title, status, sort_order, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                Uuid::new_v4().to_string(),
                bot_id,
                title,
                status,
                idx as i32,
                now
            ],
        )
        .map_err(|e| e.to_string())?;
    }
    list_todos(conn, bot_id)
}

pub fn clear_todos(conn: &Connection, bot_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM bot_todos WHERE bot_id = ?1", params![bot_id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn insert_team_event(conn: &Connection, ev: &TeamEvent) -> Result<(), String> {
    conn.execute(
        "INSERT INTO team_events (
            id, event_type, from_bot_id, from_bot_name, to_bot_id, to_bot_name,
            summary, status, duration_ms, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            ev.id,
            ev.event_type,
            ev.from_bot_id,
            ev.from_bot_name,
            ev.to_bot_id,
            ev.to_bot_name,
            ev.summary,
            ev.status,
            ev.duration_ms,
            ev.created_at
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn update_team_event(
    conn: &Connection,
    id: &str,
    status: &str,
    summary: &str,
    duration_ms: i64,
) -> Result<(), String> {
    conn.execute(
        "UPDATE team_events SET status = ?1, summary = ?2, duration_ms = ?3 WHERE id = ?4",
        params![status, summary, duration_ms, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_team_events(conn: &Connection, limit: i64) -> Result<Vec<TeamEvent>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, event_type, from_bot_id, from_bot_name, to_bot_id, to_bot_name,
                    summary, status, duration_ms, created_at
             FROM team_events ORDER BY created_at DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![limit], |row| {
            Ok(TeamEvent {
                id: row.get(0)?,
                event_type: row.get(1)?,
                from_bot_id: row.get(2)?,
                from_bot_name: row.get(3)?,
                to_bot_id: row.get(4)?,
                to_bot_name: row.get(5)?,
                summary: row.get(6)?,
                status: row.get(7)?,
                duration_ms: row.get(8)?,
                created_at: row.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn clear_messages(conn: &Connection, bot_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM messages WHERE bot_id = ?1", params![bot_id])
        .map_err(|e| e.to_string())?;
    conn.execute(
        "DELETE FROM tool_executions WHERE bot_id = ?1",
        params![bot_id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE bots SET agy_conversation_id = NULL WHERE id = ?1",
        params![bot_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn insert_tool_execution(conn: &Connection, rec: &ToolExecutionRecord) -> Result<(), String> {
    conn.execute(
        "INSERT INTO tool_executions (id, bot_id, message_id, tool_name, arguments_json, output, status, duration_ms, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            rec.id,
            rec.bot_id,
            rec.message_id,
            rec.tool_name,
            rec.arguments_json,
            rec.output,
            rec.status,
            rec.duration_ms,
            rec.created_at
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn update_tool_execution(
    conn: &Connection,
    id: &str,
    status: &str,
    output: &str,
    duration_ms: i64,
) -> Result<(), String> {
    conn.execute(
        "UPDATE tool_executions SET status = ?1, output = ?2, duration_ms = ?3 WHERE id = ?4",
        params![status, output, duration_ms, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_tool_executions(
    conn: &Connection,
    bot_id: &str,
    limit: i64,
) -> Result<Vec<ToolExecutionRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, bot_id, message_id, tool_name, arguments_json, output, status, duration_ms, created_at
             FROM tool_executions WHERE bot_id = ?1 ORDER BY created_at DESC LIMIT ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![bot_id, limit], |row| {
            Ok(ToolExecutionRecord {
                id: row.get(0)?,
                bot_id: row.get(1)?,
                message_id: row.get(2)?,
                tool_name: row.get(3)?,
                arguments_json: row.get(4)?,
                output: row.get(5)?,
                status: row.get(6)?,
                duration_ms: row.get(7)?,
                created_at: row.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn list_memories(conn: &Connection, bot_id: &str) -> Result<Vec<BotMemory>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, bot_id, key, content, updated_at FROM memories WHERE bot_id = ?1 ORDER BY updated_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![bot_id], |row| {
            Ok(BotMemory {
                id: row.get(0)?,
                bot_id: row.get(1)?,
                key: row.get(2)?,
                content: row.get(3)?,
                updated_at: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn upsert_memory(
    conn: &Connection,
    bot_id: &str,
    key: &str,
    content: &str,
) -> Result<BotMemory, String> {
    let id = Uuid::new_v4().to_string();
    let now = now_iso();
    let clean_key = key.trim();
    if clean_key.is_empty() {
        return Err("Memory key cannot be empty".into());
    }
    conn.execute(
        "INSERT INTO memories (id, bot_id, key, content, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(bot_id, key) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at",
        params![id, bot_id, clean_key, content.trim(), now],
    )
    .map_err(|e| e.to_string())?;

    conn.query_row(
        "SELECT id, bot_id, key, content, updated_at FROM memories WHERE bot_id = ?1 AND key = ?2",
        params![bot_id, clean_key],
        |row| {
            Ok(BotMemory {
                id: row.get(0)?,
                bot_id: row.get(1)?,
                key: row.get(2)?,
                content: row.get(3)?,
                updated_at: row.get(4)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

pub fn delete_memory_by_key(conn: &Connection, bot_id: &str, key: &str) -> Result<bool, String> {
    let changed = conn
        .execute(
            "DELETE FROM memories WHERE bot_id = ?1 AND key = ?2",
            params![bot_id, key.trim()],
        )
        .map_err(|e| e.to_string())?;
    Ok(changed > 0)
}

pub fn delete_memory_by_id(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM memories WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_routines(conn: &Connection) -> Result<Vec<Routine>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, bot_id, name, prompt, schedule_type, schedule_value, enabled, last_run_at, next_run_at, created_at
             FROM routines ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Routine {
                id: row.get(0)?,
                bot_id: row.get(1)?,
                name: row.get(2)?,
                prompt: row.get(3)?,
                schedule_type: row.get(4)?,
                schedule_value: row.get(5)?,
                enabled: row.get::<_, i32>(6)? != 0,
                last_run_at: row.get(7)?,
                next_run_at: row.get(8)?,
                created_at: row.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn get_routine(conn: &Connection, id: &str) -> Result<Option<Routine>, String> {
    conn.query_row(
        "SELECT id, bot_id, name, prompt, schedule_type, schedule_value, enabled, last_run_at, next_run_at, created_at
         FROM routines WHERE id = ?1",
        params![id],
        |row| {
            Ok(Routine {
                id: row.get(0)?,
                bot_id: row.get(1)?,
                name: row.get(2)?,
                prompt: row.get(3)?,
                schedule_type: row.get(4)?,
                schedule_value: row.get(5)?,
                enabled: row.get::<_, i32>(6)? != 0,
                last_run_at: row.get(7)?,
                next_run_at: row.get(8)?,
                created_at: row.get(9)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn save_routine(
    conn: &Connection,
    input: SaveRoutineInput,
    next_run_at: Option<String>,
) -> Result<Routine, String> {
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("rtn-{}", Uuid::new_v4().simple()));
    let now = now_iso();

    conn.execute(
        "INSERT INTO routines (id, bot_id, name, prompt, schedule_type, schedule_value, enabled, last_run_at, next_run_at, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8, ?9)
         ON CONFLICT(id) DO UPDATE SET
            bot_id = excluded.bot_id,
            name = excluded.name,
            prompt = excluded.prompt,
            schedule_type = excluded.schedule_type,
            schedule_value = excluded.schedule_value,
            enabled = excluded.enabled,
            next_run_at = excluded.next_run_at",
        params![
            id,
            input.bot_id,
            input.name.trim(),
            input.prompt.trim(),
            input.schedule_type,
            input.schedule_value.trim(),
            input.enabled as i32,
            next_run_at,
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    get_routine(conn, &id)?.ok_or_else(|| "Routine missing".into())
}

pub fn delete_routine(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM routines WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn update_routine_run_times(
    conn: &Connection,
    id: &str,
    last_run_at: &str,
    next_run_at: Option<&str>,
) -> Result<(), String> {
    conn.execute(
        "UPDATE routines SET last_run_at = ?1, next_run_at = ?2 WHERE id = ?3",
        params![last_run_at, next_run_at, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn toggle_routine(
    conn: &Connection,
    id: &str,
    enabled: bool,
    next_run_at: Option<&str>,
) -> Result<Routine, String> {
    conn.execute(
        "UPDATE routines SET enabled = ?1, next_run_at = ?2 WHERE id = ?3",
        params![enabled as i32, next_run_at, id],
    )
    .map_err(|e| e.to_string())?;
    get_routine(conn, id)?.ok_or_else(|| "Routine not found".into())
}

pub fn insert_routine_run(conn: &Connection, run: &RoutineRun) -> Result<(), String> {
    conn.execute(
        "INSERT INTO routine_runs (id, routine_id, bot_id, status, summary, started_at, finished_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            run.id,
            run.routine_id,
            run.bot_id,
            run.status,
            run.summary,
            run.started_at,
            run.finished_at
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn finish_routine_run(
    conn: &Connection,
    id: &str,
    status: &str,
    summary: &str,
) -> Result<(), String> {
    conn.execute(
        "UPDATE routine_runs SET status = ?1, summary = ?2, finished_at = ?3 WHERE id = ?4",
        params![status, summary, now_iso(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_routine_runs(
    conn: &Connection,
    routine_id: Option<&str>,
    limit: i64,
) -> Result<Vec<RoutineRun>, String> {
    let mut out = Vec::new();
    if let Some(rid) = routine_id {
        let mut stmt = conn
            .prepare(
                "SELECT id, routine_id, bot_id, status, summary, started_at, finished_at
                 FROM routine_runs WHERE routine_id = ?1 ORDER BY started_at DESC LIMIT ?2",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![rid, limit], |row| {
                Ok(RoutineRun {
                    id: row.get(0)?,
                    routine_id: row.get(1)?,
                    bot_id: row.get(2)?,
                    status: row.get(3)?,
                    summary: row.get(4)?,
                    started_at: row.get(5)?,
                    finished_at: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
    } else {
        let mut stmt = conn
            .prepare(
                "SELECT id, routine_id, bot_id, status, summary, started_at, finished_at
                 FROM routine_runs ORDER BY started_at DESC LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![limit], |row| {
                Ok(RoutineRun {
                    id: row.get(0)?,
                    routine_id: row.get(1)?,
                    bot_id: row.get(2)?,
                    status: row.get(3)?,
                    summary: row.get(4)?,
                    started_at: row.get(5)?,
                    finished_at: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
    }
    Ok(out)
}

// ---------- Custom "/" Slash Commands ----------

pub fn list_custom_commands(conn: &Connection) -> Result<Vec<CustomCommand>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, description, prompt_template, created_at, updated_at
             FROM custom_commands ORDER BY LOWER(name) ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(CustomCommand {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                prompt_template: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn save_custom_command(
    conn: &Connection,
    input: SaveCustomCommandInput,
) -> Result<CustomCommand, String> {
    let clean_name = input
        .name
        .trim()
        .trim_start_matches('/')
        .to_lowercase()
        .replace(' ', "-");
    if clean_name.is_empty()
        || !clean_name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(
            "Command name must use only letters, numbers, '-' or '_' (e.g. summarize, code-review)."
                .into(),
        );
    }
    if input.prompt_template.trim().is_empty() {
        return Err("Prompt template cannot be empty.".into());
    }
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("cmd-{}", Uuid::new_v4().simple()));
    let now = now_iso();

    conn.execute(
        "INSERT INTO custom_commands (id, name, description, prompt_template, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            description = excluded.description,
            prompt_template = excluded.prompt_template,
            updated_at = excluded.updated_at",
        params![
            id,
            clean_name,
            input.description.trim(),
            input.prompt_template.trim(),
            now
        ],
    )
    .map_err(|e| {
        if e.to_string().contains("UNIQUE") {
            format!("A command named '/{clean_name}' already exists.")
        } else {
            e.to_string()
        }
    })?;

    conn.query_row(
        "SELECT id, name, description, prompt_template, created_at, updated_at
         FROM custom_commands WHERE id = ?1",
        params![id],
        |row| {
            Ok(CustomCommand {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                prompt_template: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

pub fn delete_custom_command(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM custom_commands WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

// ---------- Extensible Plugins ----------

fn map_plugin_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<PluginConfig> {
    let kind: String = row.get(2)?;
    Ok(PluginConfig {
        id: row.get(0)?,
        name: row.get(1)?,
        tools: crate::plugins::tools_for_plugin_kind(&kind),
        kind,
        category: row.get(3)?,
        description: row.get(4)?,
        enabled: row.get::<_, i32>(5)? != 0,
        config_json: row.get(6)?,
        status: row.get(7)?,
        last_error: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

pub fn list_plugins(conn: &Connection) -> Result<Vec<PluginConfig>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, kind, category, description, enabled, config_json, status, last_error, updated_at
             FROM plugins ORDER BY category ASC, name ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], map_plugin_row)
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn get_plugin(conn: &Connection, id: &str) -> Result<Option<PluginConfig>, String> {
    conn.query_row(
        "SELECT id, name, kind, category, description, enabled, config_json, status, last_error, updated_at
         FROM plugins WHERE id = ?1",
        params![id],
        map_plugin_row,
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn list_enabled_plugins(conn: &Connection) -> Result<Vec<PluginConfig>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, kind, category, description, enabled, config_json, status, last_error, updated_at
             FROM plugins WHERE enabled = 1 ORDER BY name ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], map_plugin_row)
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn save_plugin(conn: &Connection, input: SavePluginInput) -> Result<PluginConfig, String> {
    let now = now_iso();
    let existing = get_plugin(conn, &input.id)?;
    if let Some(cur) = existing {
        let next_name = input
            .name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&cur.name)
            .to_string();
        let next_desc = input
            .description
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&cur.description)
            .to_string();
        conn.execute(
            "UPDATE plugins SET name = ?1, description = ?2, enabled = ?3, config_json = ?4, updated_at = ?5 WHERE id = ?6",
            params![next_name, next_desc, input.enabled as i32, input.config_json, now, input.id],
        )
        .map_err(|e| e.to_string())?;
        return get_plugin(conn, &input.id)?.ok_or_else(|| "Plugin missing after save".into());
    }

    let id = if input.id.trim().is_empty() {
        format!("plug-{}", Uuid::new_v4().simple())
    } else {
        input.id.trim().to_string()
    };
    let name = input
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Custom Plugin".into());
    let kind = input
        .kind
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "custom_webhook".into());
    let category = input
        .category
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Custom".into());
    let description = input
        .description
        .unwrap_or_else(|| "Custom HTTP API or webhook tool".into());

    conn.execute(
        "INSERT INTO plugins (id, name, kind, category, description, enabled, config_json, status, last_error, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'disconnected', NULL, ?8)",
        params![id, name, kind, category, description, input.enabled as i32, input.config_json, now],
    )
    .map_err(|e| e.to_string())?;

    get_plugin(conn, &id)?.ok_or_else(|| "Inserted plugin missing".into())
}

pub fn update_plugin_status(
    conn: &Connection,
    id: &str,
    status: &str,
    last_error: Option<&str>,
) -> Result<(), String> {
    conn.execute(
        "UPDATE plugins SET status = ?1, last_error = ?2, updated_at = ?3 WHERE id = ?4",
        params![status, last_error, now_iso(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn update_plugin_config_and_status(
    conn: &Connection,
    id: &str,
    enabled: bool,
    config_json: &str,
    status: &str,
    last_error: Option<&str>,
) -> Result<PluginConfig, String> {
    conn.execute(
        "UPDATE plugins SET enabled = ?1, config_json = ?2, status = ?3, last_error = ?4, updated_at = ?5 WHERE id = ?6",
        params![enabled as i32, config_json, status, last_error, now_iso(), id],
    )
    .map_err(|e| e.to_string())?;
    get_plugin(conn, id)?.ok_or_else(|| "Plugin not found".into())
}

pub fn delete_plugin(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM plugins WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schema_and_seed_work() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let tmp = std::env::temp_dir().join(format!("michi_test_{}", Uuid::new_v4()));
        seed_if_empty(&conn, &tmp).unwrap();
        migrate_v2_remove_presets(&conn).unwrap();
        migrate_v3_agy_and_team(&conn).unwrap();
        migrate_v4_attachments_todos_metrics(&conn).unwrap();
        migrate_v5_v050(&conn).unwrap();

        let bots = list_bots(&conn).unwrap();
        assert!(bots.is_empty());

        let providers = list_providers(&conn).unwrap();
        assert!(providers.len() >= 7);

        let plugins = list_plugins(&conn).unwrap();
        assert!(plugins.iter().any(|p| p.kind == "gmail"));
        assert_eq!(plugins.len(), 9);

        let cmds = list_custom_commands(&conn).unwrap();
        assert!(cmds.iter().any(|c| c.name == "summarize"));

        let sections = list_sections(&conn).unwrap();
        assert_eq!(sections.len(), 1);

        let created = create_bot(
            &conn,
            &tmp,
            CreateBotInput {
                name: "Test Michi".into(),
                role: "Helper".into(),
                avatar_shape: "classic".into(),
                accent_color: "#F5F5F7".into(),
                section_id: sections[0].id.clone(),
                system_prompt: "Hi".into(),
                provider_id: None,
                model: None,
                temperature: None,
                max_steps: None,
                approval_mode: None,
                enabled_tools: None,
                reasoning_effort: Some("high".into()),
            },
        )
        .unwrap();
        assert_eq!(created.reasoning_effort.as_deref(), Some("high"));

        let mem = upsert_memory(&conn, &created.id, "user_name", "Luis").unwrap();
        assert_eq!(mem.content, "Luis");
        let mems = list_memories(&conn, &created.id).unwrap();
        assert_eq!(mems.len(), 1);
        assert!(delete_memory_by_key(&conn, &created.id, "user_name").unwrap());
        assert!(list_memories(&conn, &created.id).unwrap().is_empty());

        delete_bot(&conn, &created.id).unwrap();
        assert!(list_bots(&conn).unwrap().is_empty());

        let _ = fs::remove_dir_all(&tmp);
    }
}
