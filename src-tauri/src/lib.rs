pub mod ai_agent;
pub mod app_updater;
pub mod autostart;
pub mod backup_manager;
pub mod commands;
pub mod config_manager;
pub mod database;
pub mod extension_manager;
pub mod java_manager;
pub mod mcp_tools;
pub mod models;
pub mod modpack_manager;
pub mod openrouter_oauth;
pub mod portal_manager;
pub mod process_guard;
pub mod scheduler;
pub mod security;
pub mod server_lifecycle;
pub mod sleep_proxy;
pub mod software_manager;
pub mod telemetry;
pub mod web_server;

use ai_agent::AiAgent;
use app_updater::AppUpdaterManager;
use commands::{AppState, make_web_invoke_handler};
use database::Database;
use mcp_tools::McpToolEngine;
use openrouter_oauth::OpenRouterOAuthManager;
use portal_manager::PortalManager;
use scheduler::TaskChainScheduler;
use server_lifecycle::ServerLifecycleManager;
use sleep_proxy::SleepProxyManager;
use software_manager::SoftwareProviderManager;
use crate::models::TrayCloseBehavior;
use std::sync::Arc;
use tauri::menu::{MenuBuilder, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};
use telemetry::TelemetryHub;
use web_server::WebDashboardManager;

pub const MAIN_TRAY_ID: &str = "mcset-main-tray";

pub fn load_tray_close_behavior(db: &Database) -> TrayCloseBehavior {
    match db
        .get_setting("tray_close_behavior")
        .ok()
        .flatten()
        .as_deref()
    {
        Some("always_tray") => TrayCloseBehavior::AlwaysTray,
        Some("ask") => TrayCloseBehavior::Ask,
        _ => TrayCloseBehavior::TrayWhenActive,
    }
}

pub fn load_start_minimized(db: &Database) -> bool {
    db.get_setting("tray_start_minimized")
        .ok()
        .flatten()
        .map(|v| v == "true" || v == "1")
        .unwrap_or(false)
}

pub fn compute_tray_tooltip_text(state: &AppState) -> String {
    let srv_count = state.lifecycle.get_running_server_ids().len();
    let sleep_count = state.sleep_proxy.count();
    let tunnel_count = state.portal_manager.get_running_tunnel_ids().len();
    let web_on = state.web_server.is_running();

    let mut parts = Vec::new();
    if srv_count > 0 {
        parts.push(format!("{} running", srv_count));
    }
    if sleep_count > 0 {
        parts.push(format!("{} sleeping", sleep_count));
    }
    if tunnel_count > 0 {
        parts.push(format!("{} tunnel(s)", tunnel_count));
    }
    if web_on {
        parts.push("LAN Web active".to_string());
    }
    if parts.is_empty() {
        "MCSet — Background Service Idle".to_string()
    } else {
        format!("MCSet — {}", parts.join(" • "))
    }
}

pub fn refresh_tray_tooltip(app: &tauri::AppHandle, state: &AppState) {
    if let Some(tray) = app.tray_by_id(MAIN_TRAY_ID) {
        let _ = tray.set_tooltip(Some(compute_tray_tooltip_text(state)));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Panic hook to catch any unexpected Rust panics and write to crash.log
    std::panic::set_hook(Box::new(|info| {
        let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
            s.to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "Unknown panic payload".to_string()
        };
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_default();
        let log_msg = format!(
            "[{}] CRASH PANIC at {}: {}\n",
            chrono::Utc::now().to_rfc3339(),
            location,
            payload
        );
        eprintln!("{}", log_msg);
        if let Some(dir) = dirs::data_dir().map(|p| p.join("mcset")) {
            let _ = std::fs::create_dir_all(&dir);
            let _ = std::fs::write(dir.join("crash.log"), &log_msg);
        }
    }));

    let app = tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // Determine data directory (per-user app data or local directory)
            let data_dir = dirs::data_dir()
                .map(|p| p.join("mcset"))
                .unwrap_or_else(|| std::env::current_dir().unwrap().join(".mcset_data"));
            std::fs::create_dir_all(&data_dir).expect("Failed to create app data directory");

            let db_path = data_dir.join("mcset.sqlite");
            let db = Database::new(db_path).expect("Failed to initialize SQLite database");
            let telemetry = TelemetryHub::new();
            let sleep_proxy = SleepProxyManager::new();
            let lifecycle = ServerLifecycleManager::new(telemetry.clone(), sleep_proxy.clone());
            let scheduler =
                TaskChainScheduler::new(db.clone(), lifecycle.clone(), telemetry.clone());
            let web_server = WebDashboardManager::new(db.clone(), telemetry.clone());

            let software_manager = Arc::new(SoftwareProviderManager::new(data_dir.join("cache")));
            let portal_manager = Arc::new(PortalManager::new(&data_dir));
            let modpack_manager = Arc::new(modpack_manager::ModpackManager::new(data_dir.clone()));
            let mcp_engine = Arc::new(McpToolEngine::new(
                db.clone(),
                lifecycle.clone(),
                scheduler.clone(),
                software_manager.clone(),
                portal_manager.clone(),
                modpack_manager.clone(),
                app.handle().clone(),
            ));
            let ai_agent = Arc::new(AiAgent::new(mcp_engine.clone()));
            let openrouter_oauth = Arc::new(OpenRouterOAuthManager::new());
            let app_updater = Arc::new(AppUpdaterManager::new(data_dir.clone()));

            lifecycle.attach_runtime_deps(db.clone(), ai_agent.clone(), app.handle().clone());

            let app_state = AppState {
                db,
                lifecycle,
                telemetry,
                sleep_proxy,
                scheduler: scheduler.clone(),
                web_server: web_server.clone(),
                mcp_engine,
                ai_agent,
                software_manager,
                portal_manager,
                modpack_manager,
                openrouter_oauth,
                app_updater,
                data_dir,
            };

            let app_handle_bg = app.handle().clone();
            let bg_state = app_state.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(err) = scheduler.init(app_handle_bg.clone()).await {
                    log::error!("[Scheduler] Initialization failed: {}", err);
                }
                let handler = make_web_invoke_handler(bg_state.clone(), app_handle_bg.clone());
                web_server.start_if_enabled(app_handle_bg.clone(), handler).await;

                // Boot servers marked with autostart=true (proxies first, staggered cleanly)
                if let Ok(mut servers) = bg_state.db.list_servers() {
                    servers.sort_by_key(|s| {
                        let is_proxy = matches!(
                            s.server_type,
                            crate::models::ServerType::Velocity | crate::models::ServerType::BungeeCord
                        ) || s.stack_role.as_deref() == Some("proxy");
                        if is_proxy { 0 } else { 1 }
                    });
                    for profile in servers.into_iter().filter(|s| s.autostart) {
                        log::info!("[Autostart] Launching '{}' ({:?})", profile.name, profile.server_type);
                        if let Err(err) = bg_state
                            .lifecycle
                            .start_server(app_handle_bg.clone(), &profile)
                        {
                            log::warn!("[Autostart] Failed starting '{}': {}", profile.name, err);
                        } else {
                            let _ = bg_state.db.record_operation(
                                Some(&profile.id),
                                "autostart",
                                &format!("Auto-started '{}' on MCSet launch", profile.name),
                                true,
                            );
                        }
                        tokio::time::sleep(std::time::Duration::from_millis(800)).await;
                    }
                }

                // Periodically keep system tray tooltip synchronized with background services
                let mut last_tip = String::new();
                loop {
                    let next_tip = compute_tray_tooltip_text(&bg_state);
                    if next_tip != last_tip {
                        if let Some(tray) = app_handle_bg.tray_by_id(MAIN_TRAY_ID) {
                            let _ = tray.set_tooltip(Some(&next_tip));
                        }
                        last_tip = next_tip;
                    }
                    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                }
            });

            app.manage(app_state.clone());

            // Build persistent System Tray for Headless / Background Service Mode
            let show_item =
                MenuItem::with_id(app, "tray_show", "Open MCSet Dashboard", true, None::<&str>)?;
            let hide_item =
                MenuItem::with_id(app, "tray_hide", "Minimize to Tray", true, None::<&str>)?;
            let quit_item =
                MenuItem::with_id(app, "tray_quit", "Stop All & Quit MCSet", true, None::<&str>)?;

            let tray_menu = MenuBuilder::new(app)
                .item(&show_item)
                .item(&hide_item)
                .separator()
                .item(&quit_item)
                .build()?;

            let mut tray_builder = TrayIconBuilder::with_id(MAIN_TRAY_ID)
                .menu(&tray_menu)
                .tooltip("MCSet — Background Service Ready")
                .show_menu_on_left_click(false)
                .on_menu_event(|app_handle, event| match event.id.as_ref() {
                    "tray_show" => {
                        if let Some(window) = app_handle.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                        }
                    }
                    "tray_hide" => {
                        if let Some(window) = app_handle.get_webview_window("main") {
                            let _ = window.hide();
                        }
                    }
                    "tray_quit" => {
                        if let Some(state) = app_handle.try_state::<AppState>() {
                            log::info!("[Tray] Quit requested — shutting down active services cleanly");
                            state.lifecycle.stop_all();
                            state.sleep_proxy.stop_all();
                            state.portal_manager.stop_all();
                            state.web_server.stop();
                        }
                        app_handle.exit(0);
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
                        let app_handle = tray.app_handle();
                        if let Some(window) = app_handle.get_webview_window("main") {
                            let visible = window.is_visible().unwrap_or(false);
                            let minimized = window.is_minimized().unwrap_or(false);
                            if visible && !minimized {
                                let _ = window.hide();
                            } else {
                                let _ = window.show();
                                let _ = window.unminimize();
                                let _ = window.set_focus();
                            }
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            if let Err(err) = tray_builder.build(app) {
                log::warn!("[Tray] Failed initializing system tray icon: {}", err);
            }

            let cli_headless = std::env::args().any(|arg| {
                matches!(
                    arg.as_str(),
                    "--minimized" | "--headless" | "--background"
                )
            });
            let start_minimized = cli_headless || load_start_minimized(&app_state.db);

            if let Some(window) = app.get_webview_window("main") {
                if start_minimized {
                    log::info!("[Tray] Starting in background service mode (window hidden)");
                    let _ = window.hide();
                } else {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if let Some(state) = window.try_state::<AppState>() {
                    let running_servers = state.lifecycle.get_running_server_ids();
                    let running_tunnels = state.portal_manager.get_running_tunnel_ids();
                    let sleepers_count = state.sleep_proxy.count();
                    let web_running = state.web_server.is_running();
                    let has_active_services = !running_servers.is_empty()
                        || !running_tunnels.is_empty()
                        || sleepers_count > 0
                        || web_running;

                    let close_behavior = load_tray_close_behavior(&state.db);

                    let should_hide_to_tray = match close_behavior {
                        TrayCloseBehavior::AlwaysTray => true,
                        TrayCloseBehavior::TrayWhenActive => has_active_services,
                        TrayCloseBehavior::Ask => false,
                    };

                    if should_hide_to_tray {
                        api.prevent_close();
                        refresh_tray_tooltip(window.app_handle(), &state);
                        log::info!(
                            "[Tray] Hiding window to system tray (active_servers={}, sleepers={}, tunnels={}, web={})",
                            running_servers.len(),
                            sleepers_count,
                            running_tunnels.len(),
                            web_running
                        );
                        let _ = window.hide();
                    } else if has_active_services {
                        // `Ask` mode with active background services: let frontend prompt (Minimize to Tray vs Stop All & Exit)
                        api.prevent_close();

                        let mut server_names = Vec::new();
                        for s_id in &running_servers {
                            if let Ok(Some(server)) = state.db.get_server(s_id) {
                                server_names.push(server.name);
                            } else {
                                server_names.push(s_id.clone());
                            }
                        }

                        let payload = serde_json::json!({
                            "running_servers": server_names,
                            "running_server_ids": running_servers,
                            "running_tunnels": running_tunnels,
                            "sleepers_count": sleepers_count,
                            "web_dashboard_running": web_running,
                            "count": server_names.len()
                                + running_tunnels.len()
                                + sleepers_count
                                + if web_running { 1 } else { 0 },
                        });

                        log::info!(
                            "[Shutdown] Window close prompt emitted (behavior={:?}, items={})",
                            close_behavior,
                            payload["count"]
                        );
                        let _ = window.emit("app-close-requested", &payload);
                    } else {
                        log::info!(
                            "[Shutdown] Clean application exit (no active servers, sleepers, tunnels, or web dashboard)"
                        );
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_servers,
            commands::get_server,
            commands::create_server,
            commands::update_server_profile,
            commands::delete_server,
            commands::start_server,
            commands::stop_server,
            commands::restart_server,
            commands::send_console_command,
            commands::get_server_status,
            commands::get_server_logs,
            commands::detect_java_runtimes,
            commands::download_java_runtime,
            commands::auto_fix_server_java,
            commands::get_server_config,
            commands::apply_server_config,
            commands::propose_server_config,
            commands::read_raw_config,
            commands::write_raw_config,
            commands::list_extensions,
            commands::toggle_extension,
            commands::remove_extension,
            commands::search_modrinth,
            commands::get_modrinth_versions,
            commands::install_modrinth_extension,
            commands::list_backups,
            commands::create_backup,
            commands::restore_backup,
            commands::delete_backup,
            commands::list_operations,
            commands::execute_mcp_tool,
            commands::get_mcp_tools,
            commands::get_ai_config,
            commands::save_ai_config,
            commands::chat_with_ai,
            commands::stop_ai,
            commands::connect_openrouter_oauth,
            commands::cancel_openrouter_oauth,
            commands::get_openrouter_free_models,
            commands::get_minecraft_versions,
            commands::get_minecraft_required_java,
            commands::resolve_provider_build,
            commands::open_server_directory,
            commands::open_browser_url,
            commands::get_network_addresses,
            commands::start_portal_tunnel,
            commands::stop_portal_tunnel,
            commands::get_portal_status,
            commands::get_portal_logs,
            commands::verify_portal_connectivity,
            commands::approve_console_command,
            commands::reject_console_command,
            commands::list_pending_approvals,
            commands::confirm_app_shutdown,
            commands::search_modpacks,
            commands::get_modpack_versions,
            commands::install_modpack_server,
            commands::cancel_modpack_install,
            commands::pick_local_file,
            commands::install_local_extension,
            commands::get_server_player_data,
            commands::toggle_server_whitelist,
            commands::add_server_whitelist,
            commands::remove_server_whitelist,
            commands::add_server_op,
            commands::remove_server_op,
            commands::ban_server_player,
            commands::unban_server_player,
            commands::kick_server_player,
            commands::get_world_info,
            commands::reset_dimension,
            commands::import_world_archive,
            commands::list_server_dir,
            commands::read_text_file,
            commands::save_text_file,
            commands::delete_server_path,
            commands::create_server_folder,
            commands::get_app_update_context,
            commands::check_app_update,
            commands::download_app_update,
            commands::cancel_app_update,
            commands::install_app_update,
            // Phase 1: Crash Triage & Cron-Style Task Chains
            commands::disable_mod_and_restart,
            commands::get_latest_crash,
            commands::get_latest_triage,
            commands::list_task_chains,
            commands::create_task_chain,
            commands::update_task_chain,
            commands::toggle_task_chain,
            commands::delete_task_chain,
            commands::run_task_chain_now,
            // Phase 2: Auto-Sleep / Wake-on-Join & Telemetry Channels
            commands::put_server_to_sleep,
            commands::wake_server_from_sleep,
            commands::subscribe_server_telemetry,
            commands::get_telemetry_history,
            commands::get_system_memory_info,
            commands::trigger_tps_probe,
            // Phase 3: Embedded LAN Web Dashboard & Proxy Stack Orchestration
            commands::get_web_dashboard_status,
            commands::update_web_dashboard_config,
            commands::list_web_users,
            commands::create_web_user,
            commands::update_web_user_role,
            commands::reset_web_user_password,
            commands::delete_web_user,
            commands::start_server_stack,
            commands::stop_server_stack,
            commands::update_server_group,
            // Final Polish: Backup Retention, GeyserMC Crossplay & Background Tray Service
            commands::prune_server_backups,
            commands::update_backup_retention,
            commands::get_geyser_status,
            commands::toggle_geyser_crossplay,
            commands::get_background_service_status,
            commands::update_background_service_config,
            commands::minimize_to_tray,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| match event {
        tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit => {
            if let Some(state) = app_handle.try_state::<AppState>() {
                log::info!("Application exiting - stopping all servers, sleep proxies, tunnels, and LAN web dashboard");
                state.lifecycle.stop_all();
                state.sleep_proxy.stop_all();
                state.portal_manager.stop_all();
                state.web_server.stop();
            }
        }
        _ => {}
    });
}
