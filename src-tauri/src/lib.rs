mod agent;
mod agy;
mod browser;
mod commands;
mod db;
mod llm;
mod models;
mod plugins;
mod pricing;
mod scheduler;
mod state;
mod tools;
mod updater;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::state::AppState;

fn resolve_app_data_dir(app: &tauri::AppHandle) -> PathBuf {
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        return PathBuf::from(local).join("MichiBot");
    }
    app.path()
        .app_local_data_dir()
        .unwrap_or_else(|_| PathBuf::from(".michi-bot"))
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let quitting = Arc::new(AtomicBool::new(false));
    let quitting_setup = Arc::clone(&quitting);
    let quitting_window = Arc::clone(&quitting);

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        show_main_window(app);
                        let _ = app.emit("app:open_command_palette", ());
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let app_data_dir = resolve_app_data_dir(app.handle());
            let conn = db::init_db(&app_data_dir)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            let initial_settings = db::get_settings(&conn, &app_data_dir)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            app.manage(AppState::new(conn, app_data_dir));

            // System Tray setup
            let show_item = MenuItem::with_id(app, "show", "Show Michi Bot", true, None::<&str>)?;
            let palette_item = MenuItem::with_id(
                app,
                "palette",
                "Quick Command (Ctrl+K)",
                true,
                None::<&str>,
            )?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Michi Bot", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &palette_item, &sep, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("michi-tray")
                .menu(&tray_menu)
                .tooltip("Michi Bot — AI Teammate Workspace")
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "palette" => {
                        show_main_window(app);
                        let _ = app.emit("app:open_command_palette", ());
                    }
                    "quit" => {
                        quitting_setup.store(true, Ordering::SeqCst);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app)?;

            // Global hotkey (best-effort; never crash if another app already claimed it)
            let hotkey = initial_settings.global_hotkey.trim();
            if !hotkey.is_empty() {
                if let Err(err) = app.global_shortcut().register(hotkey) {
                    eprintln!("Warning: could not register global shortcut '{hotkey}': {err}");
                }
            }

            // Start autonomous routine scheduler
            scheduler::start_scheduler(app.handle().clone());

            Ok(())
        })
        .on_window_event(move |window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if quitting_window.load(Ordering::SeqCst) {
                    return;
                }
                let state = window.app_handle().state::<AppState>();
                let minimize_to_tray = state
                    .db
                    .lock()
                    .ok()
                    .and_then(|conn| db::get_settings(&conn, &state.app_data_dir).ok())
                    .map(|s| s.minimize_to_tray)
                    .unwrap_or(true);

                if minimize_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_bootstrap_state,
            commands::create_bot,
            commands::update_bot,
            commands::delete_bot,
            commands::reorder_bots,
            commands::create_section,
            commands::update_section,
            commands::delete_section,
            commands::export_bot_template,
            commands::import_bot_template,
            commands::get_messages,
            commands::send_message,
            commands::stop_bot_run,
            commands::clear_messages,
            commands::resolve_approval,
            commands::get_pending_approvals,
            commands::list_workspace_files,
            commands::read_workspace_file,
            commands::open_workspace_in_explorer,
            commands::get_tool_executions,
            commands::get_memories,
            commands::upsert_memory,
            commands::delete_memory,
            commands::save_provider,
            commands::delete_provider,
            commands::test_provider_connection,
            commands::fetch_provider_models,
            commands::get_routines,
            commands::save_routine,
            commands::delete_routine,
            commands::toggle_routine,
            commands::run_routine_now,
            commands::get_routine_runs,
            commands::save_settings,
            commands::check_for_updates,
            commands::install_update,
            commands::check_agy_cli,
            commands::list_bots,
            commands::get_todos,
            commands::get_all_todos,
            commands::save_todos,
            commands::clear_todos,
            commands::get_team_events,
            commands::get_session_metrics,
            commands::get_agy_usage,
            commands::read_workspace_file_preview,
            commands::open_external_url,
            commands::get_custom_commands,
            commands::save_custom_command,
            commands::delete_custom_command,
            commands::get_plugins,
            commands::save_plugin,
            commands::delete_plugin,
            commands::test_plugin,
            commands::start_google_oauth,
            commands::import_gh_cli_token,
            commands::preview_browser_navigate,
            commands::preview_browser_set_bounds,
            commands::preview_browser_hide,
            commands::preview_browser_show,
            commands::preview_browser_back,
            commands::preview_browser_forward,
            commands::preview_browser_reload,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Michi Bot");
}
