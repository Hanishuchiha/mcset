use crate::ai_agent::AiAgent;
use crate::database::Database;
use crate::extension_manager::ExtensionManager;
use crate::models::{
    AiProviderConfig, CrashTriageResult, ServerCrashEvent, ServerProfile, ServerStatus,
    ServerStatusState,
};
use crate::openrouter_oauth::normalize_openrouter_model;
use crate::security::SecurityPolicy;
use crate::sleep_proxy::SleepProxyManager;
use crate::telemetry::TelemetryHub;
use anyhow::{Result, anyhow};
use regex::Regex;
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExitIntent {
    Unexpected,
    UserStop,
    Restart,
    SleepTransition,
}

pub struct RunningProcess {
    pub pid: u32,
    pub max_ram_mb: u32,
    pub stdin_tx: mpsc::UnboundedSender<String>,
    pub kill_tx: Option<oneshot::Sender<()>>,
    pub exit_intent: Arc<Mutex<ExitIntent>>,
    pub log_buffer: Arc<Mutex<VecDeque<String>>>,
    pub status: Arc<RwLock<ServerStatus>>,
}

#[derive(Clone)]
pub struct RuntimeDeps {
    pub db: Database,
    pub ai_agent: Arc<AiAgent>,
    pub app: AppHandle,
}

#[derive(Clone)]
pub struct ServerLifecycleManager {
    processes: Arc<Mutex<HashMap<String, RunningProcess>>>,
    log_buffers: Arc<Mutex<HashMap<String, Arc<Mutex<VecDeque<String>>>>>>,
    loop_guards: Arc<Mutex<HashMap<String, VecDeque<Instant>>>>,
    restart_counts: Arc<Mutex<HashMap<String, u32>>>,
    latest_crashes: Arc<Mutex<HashMap<String, ServerCrashEvent>>>,
    latest_triages: Arc<Mutex<HashMap<String, CrashTriageResult>>>,
    telemetry: TelemetryHub,
    sleep_proxy: SleepProxyManager,
    deps: Arc<Mutex<Option<RuntimeDeps>>>,
}

impl ServerLifecycleManager {
    pub fn new(telemetry: TelemetryHub, sleep_proxy: SleepProxyManager) -> Self {
        ServerLifecycleManager {
            processes: Arc::new(Mutex::new(HashMap::new())),
            log_buffers: Arc::new(Mutex::new(HashMap::new())),
            loop_guards: Arc::new(Mutex::new(HashMap::new())),
            restart_counts: Arc::new(Mutex::new(HashMap::new())),
            latest_crashes: Arc::new(Mutex::new(HashMap::new())),
            latest_triages: Arc::new(Mutex::new(HashMap::new())),
            telemetry,
            sleep_proxy,
            deps: Arc::new(Mutex::new(None)),
        }
    }

    pub fn attach_runtime_deps(&self, db: Database, ai_agent: Arc<AiAgent>, app: AppHandle) {
        {
            let mut guard = self.deps.lock().unwrap();
            *guard = Some(RuntimeDeps {
                db,
                ai_agent,
                app,
            });
        }
        self.start_telemetry_and_idle_loop();
    }

    pub fn telemetry(&self) -> &TelemetryHub {
        &self.telemetry
    }

    pub fn sleep_proxy(&self) -> &SleepProxyManager {
        &self.sleep_proxy
    }

    /// Background 1.5s loop sampling `sysinfo` memory/CPU, updating ServerStatus, streaming to Channels/WS, and checking Auto-Sleep idle timers.
    fn start_telemetry_and_idle_loop(&self) {
        let mgr = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_millis(1500));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

            loop {
                interval.tick().await;
                let snapshot: Vec<(String, u32, u32, Arc<RwLock<ServerStatus>>)> = {
                    let procs = mgr.processes.lock().unwrap();
                    procs
                        .iter()
                        .map(|(id, p)| (id.clone(), p.pid, p.max_ram_mb, p.status.clone()))
                        .collect()
                };

                if snapshot.is_empty() {
                    continue;
                }

                let deps_opt = mgr.deps.lock().unwrap().clone();

                for (server_id, pid, max_ram_mb, status_arc) in snapshot {
                    let point = mgr
                        .telemetry
                        .sample_server_process(&server_id, pid, max_ram_mb);
                    let (_tps, mspt, online, max_p, last_active) =
                        mgr.telemetry.get_latest_metrics(&server_id);

                    let is_running_state = {
                        let mut st = status_arc.write().unwrap();
                        st.memory_used_mb = Some(point.memory_used_mb.round() as u64);
                        st.cpu_percent = Some(point.cpu_percent);
                        st.tps = point.tps;
                        st.mspt = mspt;
                        st.online_players = Some(online);
                        if max_p.is_some() {
                            st.max_players = max_p;
                        }
                        st.state == ServerStatusState::Running
                    };

                    // Auto-Sleep idle monitor
                    if is_running_state && online == 0 {
                        if let Some(ref deps) = deps_opt {
                            if let Ok(Some(profile)) = deps.db.get_server(&server_id) {
                                if profile.auto_sleep_enabled {
                                    let threshold = Duration::from_secs(
                                        (profile.auto_sleep_idle_minutes.max(1) as u64) * 60,
                                    );
                                    if last_active.elapsed() >= threshold {
                                        log::info!(
                                            "[AutoSleep] Server '{}' idle >= {} min — transitioning to Sleep mode",
                                            profile.name,
                                            profile.auto_sleep_idle_minutes
                                        );
                                        let m = mgr.clone();
                                        let a = deps.app.clone();
                                        let sid = server_id.clone();
                                        tauri::async_runtime::spawn(async move {
                                            let _ = m.put_server_to_sleep(&sid, Some(a)).await;
                                        });
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });
    }

    /// Gets current server status
    pub fn get_status(&self, server_id: &str, default_port: u16) -> ServerStatus {
        let is_sleeping = self.sleep_proxy.is_sleeping(server_id);
        let restart_count = *self
            .restart_counts
            .lock()
            .unwrap()
            .get(server_id)
            .unwrap_or(&0);

        let procs = self.processes.lock().unwrap();
        if let Some(proc) = procs.get(server_id) {
            let mut st = proc.status.read().unwrap().clone();
            st.restart_count = restart_count;
            st
        } else if is_sleeping {
            ServerStatus {
                state: ServerStatusState::Sleeping,
                pid: None,
                port: default_port,
                online_players: Some(0),
                max_players: None,
                memory_used_mb: Some(0),
                cpu_percent: Some(0.0),
                tps: None,
                mspt: None,
                restart_count,
                exit_code: None,
                error_message: None,
            }
        } else {
            let crash_err = self
                .latest_crashes
                .lock()
                .unwrap()
                .get(server_id)
                .map(|c| c.summary.clone());
            ServerStatus {
                state: if crash_err.is_some() {
                    ServerStatusState::Crashed
                } else {
                    ServerStatusState::Stopped
                },
                pid: None,
                port: default_port,
                online_players: None,
                max_players: None,
                memory_used_mb: None,
                cpu_percent: None,
                tps: None,
                mspt: None,
                restart_count,
                exit_code: None,
                error_message: crash_err,
            }
        }
    }

    pub fn get_latest_crash(&self, server_id: &str) -> Option<ServerCrashEvent> {
        self.latest_crashes.lock().unwrap().get(server_id).cloned()
    }

    pub fn get_latest_triage(&self, server_id: &str) -> Option<CrashTriageResult> {
        self.latest_triages.lock().unwrap().get(server_id).cloned()
    }

    pub fn clear_crash_state(&self, server_id: &str) {
        self.latest_crashes.lock().unwrap().remove(server_id);
        self.latest_triages.lock().unwrap().remove(server_id);
    }

    /// Gets in-memory log buffer for the server (last 1000 lines)
    pub fn get_logs(&self, server_id: &str) -> Vec<String> {
        let buffers = self.log_buffers.lock().unwrap();
        if let Some(buf) = buffers.get(server_id) {
            let b = buf.lock().unwrap();
            b.iter().cloned().collect()
        } else {
            Vec::new()
        }
    }

    /// Prepares EULA file if accepted
    pub fn ensure_eula(server_dir: &Path, accepted: bool) -> Result<()> {
        let eula_path = server_dir.join("eula.txt");
        if accepted {
            let content = format!(
                "# By changing the setting below to TRUE you are indicating your agreement to our EULA (https://aka.ms/MinecraftEULA).\n# {}\neula=true\n",
                chrono::Utc::now().to_rfc3339()
            );
            std::fs::write(eula_path, content)?;
        }
        Ok(())
    }

    /// Records a crash timestamp into the server's 60-second sliding ring buffer and checks Loop Guard (3 crashes in 60s).
    pub fn record_crash_in_loop_guard(
        loop_guards: &Mutex<HashMap<String, VecDeque<Instant>>>,
        server_id: &str,
        now: Instant,
    ) -> (usize, bool) {
        let mut map = loop_guards.lock().unwrap();
        let window = map
            .entry(server_id.to_string())
            .or_insert_with(|| VecDeque::with_capacity(8));
        while let Some(&front) = window.front() {
            if now.duration_since(front) > Duration::from_secs(60) {
                window.pop_front();
            } else {
                break;
            }
        }
        window.push_back(now);
        let count = window.len();
        (count, count >= 3)
    }

    /// Starts a Minecraft server process managed asynchronously via `tokio::process::Command`
    pub fn start_server(&self, app: AppHandle, profile: &ServerProfile) -> Result<()> {
        // Ensure sleep proxy is torn down cleanly if waking up or manually started
        if self.sleep_proxy.is_sleeping(&profile.id) {
            self.sleep_proxy.stop_sleeping(&profile.id);
        }

        self.clear_crash_state(&profile.id);
        self.telemetry.reset_server(&profile.id);

        {
            let mut procs = self.processes.lock().unwrap();
            let mut should_remove = false;

            if let Some(proc) = procs.get(&profile.id) {
                let st = proc.status.read().unwrap();
                if st.state == ServerStatusState::Crashed || st.state == ServerStatusState::Stopped
                {
                    should_remove = true;
                } else {
                    return Err(anyhow!("Server '{}' is already running", profile.name));
                }
            }

            if should_remove {
                procs.remove(&profile.id);
            }
        }

        let clean_server_dir = profile
            .server_dir
            .strip_prefix(r"\\?\")
            .unwrap_or(&profile.server_dir);
        let server_dir = PathBuf::from(clean_server_dir);
        if !server_dir.exists() {
            std::fs::create_dir_all(&server_dir)?;
        }

        SecurityPolicy::validate_memory(profile.min_ram_mb, profile.max_ram_mb)?;
        Self::ensure_eula(&server_dir, profile.eula_accepted)?;

        let raw_java = if let Some(ref custom_java) = profile.java_path {
            custom_java.clone()
        } else {
            #[cfg(target_os = "windows")]
            let def_java = "java.exe".to_string();
            #[cfg(not(target_os = "windows"))]
            let def_java = "java".to_string();
            def_java
        };

        let java_binary = raw_java
            .strip_prefix(r"\\?\")
            .unwrap_or(&raw_java)
            .to_string();

        let (active_target, jar_path) = Self::resolve_launch_target(&server_dir, &profile.jar_file)?;

        let user_jvm_args_path = server_dir.join("user_jvm_args.txt");
        if user_jvm_args_path.exists()
            || active_target.ends_with(".bat")
            || active_target.ends_with(".sh")
        {
            let user_jvm_content = format!(
                "# Generated by MCSet\n-Xms{}M\n-Xmx{}M\n{}\n",
                profile.min_ram_mb,
                profile.max_ram_mb,
                profile.jvm_flags.trim()
            );
            let _ = std::fs::write(&user_jvm_args_path, user_jvm_content);
        }

        let is_batch = active_target.ends_with(".bat") || active_target.ends_with(".cmd");
        let is_sh = active_target.ends_with(".sh");

        let mut cmd = if is_batch {
            #[cfg(target_os = "windows")]
            {
                let mut c = Command::new("cmd.exe");
                c.current_dir(&server_dir);
                c.args(["/c", &active_target, "nogui"]);
                c
            }
            #[cfg(not(target_os = "windows"))]
            {
                let mut c = Command::new("sh");
                c.current_dir(&server_dir);
                let sh_target = if server_dir.join("run.sh").exists() {
                    "run.sh"
                } else {
                    &active_target
                };
                c.args([sh_target, "nogui"]);
                c
            }
        } else if is_sh {
            let mut c = Command::new("sh");
            c.current_dir(&server_dir);
            c.args([&active_target, "nogui"]);
            c
        } else {
            let mut c = Command::new(&java_binary);
            c.current_dir(&server_dir);
            c.arg(format!("-Xms{}M", profile.min_ram_mb));
            c.arg(format!("-Xmx{}M", profile.max_ram_mb));

            if !profile.jvm_flags.trim().is_empty() {
                for flag in profile.jvm_flags.split_whitespace() {
                    c.arg(flag);
                }
            }

            c.arg("-jar");
            c.arg(&active_target);
            c.arg("nogui");
            c
        };

        if let Some(java_parent) = Path::new(&java_binary).parent() {
            let current_path = std::env::var("PATH").unwrap_or_default();
            #[cfg(target_os = "windows")]
            let new_path = format!("{};{}", java_parent.display(), current_path);
            #[cfg(not(target_os = "windows"))]
            let new_path = format!("{}:{}", java_parent.display(), current_path);

            cmd.env("PATH", new_path);
            if let Some(java_home) = java_parent.parent() {
                cmd.env("JAVA_HOME", java_home);
            }
        }

        cmd.stdin(Stdio::piped());
        cmd.stdout(Stdio::piped());
        cmd.stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        // Fast-fail if port is already locked
        let port = profile.port;
        let is_v4_avail = std::net::TcpListener::bind(("0.0.0.0", port)).is_ok()
            || std::net::TcpListener::bind(("127.0.0.1", port)).is_ok();
        if !is_v4_avail {
            return Err(anyhow!(
                "Port {} is already locked by another process or lingering server. Please free port {} or change the port in server settings.",
                port,
                port
            ));
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| anyhow!("Failed to spawn Java process '{}': {}", java_binary, e))?;

        #[cfg(target_os = "windows")]
        if let Some(raw) = child.raw_handle() {
            crate::process_guard::guard_raw_handle(raw);
        }

        let pid = child.id().unwrap_or(0);
        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| anyhow!("Failed to open child stdin"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| anyhow!("Failed to open child stdout"))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| anyhow!("Failed to open child stderr"))?;

        let restart_count = *self
            .restart_counts
            .lock()
            .unwrap()
            .get(&profile.id)
            .unwrap_or(&0);

        let status = Arc::new(RwLock::new(ServerStatus {
            state: ServerStatusState::Starting,
            pid: if pid > 0 { Some(pid) } else { None },
            port: profile.port,
            online_players: Some(0),
            max_players: None,
            memory_used_mb: None,
            cpu_percent: None,
            tps: None,
            mspt: None,
            restart_count,
            exit_code: None,
            error_message: None,
        }));

        let log_buffer = {
            let mut buffers = self.log_buffers.lock().unwrap();
            buffers
                .entry(profile.id.clone())
                .or_insert_with(|| Arc::new(Mutex::new(VecDeque::with_capacity(1000))))
                .clone()
        };

        let (stdin_tx, mut stdin_rx) = mpsc::unbounded_channel::<String>();
        let (kill_tx, mut kill_rx) = oneshot::channel::<()>();
        let exit_intent = Arc::new(Mutex::new(ExitIntent::Unexpected));

        // Async stdin writer loop
        tauri::async_runtime::spawn(async move {
            while let Some(cmd_line) = stdin_rx.recv().await {
                if stdin
                    .write_all(format!("{}\n", cmd_line.trim()).as_bytes())
                    .await
                    .is_err()
                {
                    break;
                }
                if stdin.flush().await.is_err() {
                    break;
                }
            }
        });

        // Async stdout log reader
        {
            let server_id = profile.id.clone();
            let status_clone = status.clone();
            let app_handle = app.clone();
            let log_buffer_stdout = log_buffer.clone();
            let telemetry = self.telemetry.clone();
            let is_proxy_type = matches!(
                profile.server_type,
                crate::models::ServerType::Velocity | crate::models::ServerType::BungeeCord
            );

            tauri::async_runtime::spawn(async move {
                let mut reader = BufReader::new(stdout).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    let lower = line.to_lowercase();
                    if (lower.contains("done (") && lower.contains("for help, type"))
                        || (is_proxy_type && lower.contains("listening on"))
                    {
                        let mut st = status_clone.write().unwrap();
                        if st.state != ServerStatusState::Running {
                            st.state = ServerStatusState::Running;
                            let _ = app_handle.emit("server-status-changed", &*st);
                            if let Ok(v) = serde_json::to_value(&*st) {
                                telemetry.broadcast("server-status-changed", v);
                            }
                        }
                    } else if lower.contains("failed to bind to port")
                        || lower.contains("address already in use")
                    {
                        let mut st = status_clone.write().unwrap();
                        st.state = ServerStatusState::Crashed;
                        st.error_message = Some(
                            "Port conflict: Another application is already using this port."
                                .to_string(),
                        );
                    } else if lower
                        .contains("has been compiled by a more recent version of the java runtime")
                    {
                        let mut st = status_clone.write().unwrap();
                        st.state = ServerStatusState::Crashed;
                        st.error_message = Some(
                            "Java version incompatibility: Server jar requires a newer Java version."
                                .to_string(),
                        );
                    } else if lower.contains("outofmemoryerror")
                        || lower.contains("could not reserve enough space")
                    {
                        let mut st = status_clone.write().unwrap();
                        st.state = ServerStatusState::Crashed;
                        st.error_message =
                            Some("Out of Memory: The server exceeded allocated JVM RAM.".to_string());
                    }

                    // Feed telemetry TPS / MSPT / player counts
                    telemetry.ingest_console_line(&server_id, &line);

                    let should_emit = Self::push_dedup_line(&log_buffer_stdout, &line);
                    if should_emit {
                        let payload = serde_json::json!({
                            "server_id": server_id,
                            "line": line,
                            "is_error": false,
                        });
                        let _ = app_handle.emit(&format!("server-console:{}", server_id), &payload);
                        telemetry.broadcast(&format!("server-console:{}", server_id), payload);
                    }
                }
            });
        }

        // Async stderr log reader
        {
            let server_id_err = profile.id.clone();
            let app_handle_err = app.clone();
            let log_buffer_stderr = log_buffer.clone();
            let telemetry = self.telemetry.clone();

            tauri::async_runtime::spawn(async move {
                let mut reader = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    let should_emit = Self::push_dedup_line(&log_buffer_stderr, &line);
                    if should_emit {
                        let payload = serde_json::json!({
                            "server_id": server_id_err,
                            "line": line,
                            "is_error": true,
                        });
                        let _ = app_handle_err
                            .emit(&format!("server-console:{}", server_id_err), &payload);
                        telemetry.broadcast(&format!("server-console:{}", server_id_err), payload);
                    }
                }
            });
        }

        {
            let mut procs = self.processes.lock().unwrap();
            procs.insert(
                profile.id.clone(),
                RunningProcess {
                    pid,
                    max_ram_mb: profile.max_ram_mb,
                    stdin_tx,
                    kill_tx: Some(kill_tx),
                    exit_intent: exit_intent.clone(),
                    log_buffer: log_buffer.clone(),
                    status: status.clone(),
                },
            );
        }

        // Event-driven Tokio watchdog waiting directly on `child.wait().await` or forced `kill_rx`
        let mgr_watcher = self.clone();
        let profile_clone = profile.clone();
        let _ = jar_path;
        let status_watcher = status.clone();
        let app_watcher = app.clone();

        tauri::async_runtime::spawn(async move {
            let exit_status = tokio::select! {
                wait_res = child.wait() => wait_res.ok(),
                _ = &mut kill_rx => {
                    let _ = child.kill().await;
                    child.wait().await.ok()
                }
            };

            let exit_code = exit_status.and_then(|s| s.code());
            let intent = *exit_intent.lock().unwrap();

            // Remove process entry safely if it still belongs to this run
            {
                let mut procs = mgr_watcher.processes.lock().unwrap();
                if let Some(cur) = procs.get(&profile_clone.id) {
                    if Arc::ptr_eq(&cur.status, &status_watcher) {
                        procs.remove(&profile_clone.id);
                    }
                }
            }

            if intent == ExitIntent::UserStop || intent == ExitIntent::Restart {
                let mut st = status_watcher.write().unwrap();
                st.state = ServerStatusState::Stopped;
                st.exit_code = exit_code;
                st.pid = None;
                let _ = app_watcher.emit("server-status-changed", &*st);
                if let Ok(v) = serde_json::to_value(&*st) {
                    mgr_watcher.telemetry.broadcast("server-status-changed", v);
                }
                return;
            }

            if intent == ExitIntent::SleepTransition {
                let mut st = status_watcher.write().unwrap();
                st.state = ServerStatusState::Sleeping;
                st.exit_code = exit_code;
                st.pid = None;
                let _ = app_watcher.emit("server-status-changed", &*st);
                if let Ok(v) = serde_json::to_value(&*st) {
                    mgr_watcher.telemetry.broadcast("server-status-changed", v);
                }
                return;
            }

            // Unexpected exit -> Crash Watchdog + Loop Guard + AI Crash-Log Triage
            let (crashes_in_window, loop_guard_tripped) =
                Self::record_crash_in_loop_guard(&mgr_watcher.loop_guards, &profile_clone.id, Instant::now());

            let should_auto_restart = !loop_guard_tripped && profile_clone.auto_restart;

            let srv_dir = PathBuf::from(
                profile_clone
                    .server_dir
                    .strip_prefix(r"\\?\")
                    .unwrap_or(&profile_clone.server_dir),
            );
            let mem_logs: Vec<String> = log_buffer.lock().unwrap().iter().cloned().collect();
            let (log_excerpt, crash_report_name, crash_report_excerpt) =
                extract_crash_context(&srv_dir, &mem_logs);

            let installed_jars: Vec<String> = ExtensionManager::list_installed(&srv_dir, &profile_clone.server_type)
                .map(|list| {
                    list.into_iter()
                        .filter(|e| e.enabled)
                        .map(|e| e.file_name)
                        .collect()
                })
                .unwrap_or_default();

            let (heuristic_summary, suspected_jar, suspected_cfg, rec_action) =
                quick_heuristic_crash_triage(&log_excerpt, crash_report_excerpt.as_deref(), &installed_jars);

            {
                let mut st = status_watcher.write().unwrap();
                st.state = ServerStatusState::Crashed;
                st.exit_code = exit_code;
                st.pid = None;
                st.error_message = Some(heuristic_summary.clone());
                let _ = app_watcher.emit("server-status-changed", &*st);
                if let Ok(v) = serde_json::to_value(&*st) {
                    mgr_watcher.telemetry.broadcast("server-status-changed", v);
                }
            }

            let crash_event = ServerCrashEvent {
                server_id: profile_clone.id.clone(),
                server_name: profile_clone.name.clone(),
                exit_code,
                timestamp: chrono::Utc::now().timestamp(),
                log_excerpt: log_excerpt.clone(),
                crash_report_name,
                crash_report_excerpt: crash_report_excerpt.clone(),
                crashes_in_window,
                loop_guard_tripped,
                auto_restarting: should_auto_restart,
                suspected_mod_jar: suspected_jar.clone(),
                suspected_config_key: suspected_cfg.clone(),
                summary: heuristic_summary.clone(),
                recommended_action: rec_action.clone(),
            };

            {
                mgr_watcher
                    .latest_crashes
                    .lock()
                    .unwrap()
                    .insert(profile_clone.id.clone(), crash_event.clone());
            }

            let _ = app_watcher.emit("server-crashed", &crash_event);
            if let Ok(v) = serde_json::to_value(&crash_event) {
                mgr_watcher.telemetry.broadcast("server-crashed", v);
            }

            let deps_opt = mgr_watcher.deps.lock().unwrap().clone();
            if let Some(ref deps) = deps_opt {
                let op_msg = if loop_guard_tripped {
                    format!(
                        "Crash Loop Guard triggered ({} crashes in 60s) on '{}'; auto-restart aborted.",
                        crashes_in_window, profile_clone.name
                    )
                } else {
                    format!(
                        "Server '{}' exited unexpectedly (exit_code={:?}). Auto-restart={}",
                        profile_clone.name, exit_code, should_auto_restart
                    )
                };
                let _ = deps.db.record_operation(
                    Some(&profile_clone.id),
                    if loop_guard_tripped {
                        "crash_loop_guard"
                    } else {
                        "server_crash"
                    },
                    &op_msg,
                    false,
                );

                if loop_guard_tripped {
                    let _ = app_watcher.emit("crash-loop-alert", &crash_event);
                    if let Ok(v) = serde_json::to_value(&crash_event) {
                        mgr_watcher.telemetry.broadcast("crash-loop-alert", v);
                    }
                }
            }

            // Spawn AI Crash-Log Triage asynchronously cleanly if configured
            if let Some(deps) = deps_opt.clone() {
                let mgr_ai = mgr_watcher.clone();
                let prof_ai = profile_clone.clone();
                let log_ai = log_excerpt.clone();
                let report_ai = crash_report_excerpt.clone();
                let jars_ai = installed_jars.clone();
                let app_ai = app_watcher.clone();

                tauri::async_runtime::spawn(async move {
                    if let Some(ai_cfg) = load_ai_config_from_db(&deps.db) {
                        if !ai_cfg.api_key.trim().is_empty() || ai_cfg.provider == "ollama" {
                            match deps
                                .ai_agent
                                .triage_crash(
                                    &ai_cfg,
                                    &prof_ai.name,
                                    &log_ai,
                                    report_ai.as_deref(),
                                    &jars_ai,
                                )
                                .await
                            {
                                Ok((diagnosis, mod_jar, cfg_key, rec)) => {
                                    let triage = CrashTriageResult {
                                        server_id: prof_ai.id.clone(),
                                        server_name: prof_ai.name.clone(),
                                        timestamp: chrono::Utc::now().timestamp(),
                                        diagnosis: diagnosis.clone(),
                                        suspected_mod_jar: mod_jar.clone(),
                                        suspected_config_key: cfg_key.clone(),
                                        recommended_action: rec.clone(),
                                        is_ai_generated: true,
                                    };
                                    mgr_ai
                                        .latest_triages
                                        .lock()
                                        .unwrap()
                                        .insert(prof_ai.id.clone(), triage.clone());
                                    if let Some(existing) = mgr_ai
                                        .latest_crashes
                                        .lock()
                                        .unwrap()
                                        .get_mut(&prof_ai.id)
                                    {
                                        existing.summary = diagnosis;
                                        if mod_jar.is_some() {
                                            existing.suspected_mod_jar = mod_jar;
                                        }
                                        if cfg_key.is_some() {
                                            existing.suspected_config_key = cfg_key;
                                        }
                                        if rec.is_some() {
                                            existing.recommended_action = rec;
                                        }
                                    }
                                    let _ = app_ai.emit("server-crash-triage", &triage);
                                    if let Ok(v) = serde_json::to_value(&triage) {
                                        mgr_ai.telemetry.broadcast("server-crash-triage", v);
                                    }
                                    return;
                                }
                                Err(err) => {
                                    log::warn!("[CrashTriage] AI triage failed (falling back to heuristic): {}", err);
                                }
                            }
                        }
                    }

                    // Emit deterministic heuristic triage if AI isn't configured or failed
                    let fallback = CrashTriageResult {
                        server_id: prof_ai.id.clone(),
                        server_name: prof_ai.name.clone(),
                        timestamp: chrono::Utc::now().timestamp(),
                        diagnosis: heuristic_summary,
                        suspected_mod_jar: suspected_jar,
                        suspected_config_key: suspected_cfg,
                        recommended_action: rec_action,
                        is_ai_generated: false,
                    };
                    mgr_ai
                        .latest_triages
                        .lock()
                        .unwrap()
                        .insert(prof_ai.id.clone(), fallback.clone());
                    let _ = app_ai.emit("server-crash-triage", &fallback);
                    if let Ok(v) = serde_json::to_value(&fallback) {
                        mgr_ai.telemetry.broadcast("server-crash-triage", v);
                    }
                });
            }

            // Auto-restart after short cool-down if Loop Guard allows it
            if should_auto_restart {
                tokio::time::sleep(Duration::from_secs(2)).await;
                if let Some(deps) = deps_opt {
                    if let Ok(Some(latest_profile)) = deps.db.get_server(&profile_clone.id) {
                        if latest_profile.auto_restart
                            && !mgr_watcher.processes.lock().unwrap().contains_key(&profile_clone.id)
                        {
                            {
                                let mut rc = mgr_watcher.restart_counts.lock().unwrap();
                                *rc.entry(profile_clone.id.clone()).or_insert(0) += 1;
                            }
                            let _ = mgr_watcher.start_server(app_watcher.clone(), &latest_profile);
                        }
                    }
                }
            }
        });

        let st_initial = status.read().unwrap().clone();
        let _ = app.emit("server-status-changed", &st_initial);
        if let Ok(v) = serde_json::to_value(&st_initial) {
            self.telemetry.broadcast("server-status-changed", v);
        }

        Ok(())
    }

    fn resolve_launch_target(server_dir: &Path, configured_jar: &str) -> Result<(String, PathBuf)> {
        let mut active_target = configured_jar.to_string();
        let mut jar_path = server_dir.join(&active_target);

        if !jar_path.exists() {
            #[cfg(target_os = "windows")]
            let script_name = "run.bat";
            #[cfg(not(target_os = "windows"))]
            let script_name = "run.sh";

            let script_path = server_dir.join(script_name);
            if script_path.exists() {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    if let Ok(meta) = std::fs::metadata(&script_path) {
                        let mut perms = meta.permissions();
                        perms.set_mode(0o755);
                        let _ = std::fs::set_permissions(&script_path, perms);
                    }
                }
                active_target = script_name.to_string();
                jar_path = script_path;
            } else if server_dir.join("run.bat").exists() {
                active_target = "run.bat".to_string();
                jar_path = server_dir.join("run.bat");
            } else if server_dir.join("run.sh").exists() {
                let run_sh = server_dir.join("run.sh");
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    if let Ok(meta) = std::fs::metadata(&run_sh) {
                        let mut perms = meta.permissions();
                        perms.set_mode(0o755);
                        let _ = std::fs::set_permissions(&run_sh, perms);
                    }
                }
                active_target = "run.sh".to_string();
                jar_path = run_sh;
            } else if let Ok(entries) = std::fs::read_dir(server_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_file() && p.extension().map(|e| e == "jar").unwrap_or(false) {
                        let name = p.file_name().unwrap_or_default().to_string_lossy().to_string();
                        if (name.contains("forge")
                            || name.contains("neoforge")
                            || name.contains("velocity")
                            || name.contains("bungee")
                            || name.contains("server"))
                            && !name.ends_with("-installer.jar")
                        {
                            active_target = name;
                            jar_path = p;
                            break;
                        }
                    }
                }
            }
        }

        if !jar_path.exists() {
            return Err(anyhow!(
                "Server launch target not found at: {:?}. Please install a server jar or launch script into the server directory.",
                jar_path
            ));
        }

        Ok((active_target, jar_path))
    }

    fn push_dedup_line(buf: &Arc<Mutex<VecDeque<String>>>, line: &str) -> bool {
        let mut guard = buf.lock().unwrap();
        if let Some(last) = guard.back() {
            if last == line {
                return false;
            }
        }
        if guard.len() >= 1000 {
            guard.pop_front();
        }
        guard.push_back(line.to_string());
        true
    }

    /// Sends a console command to the running server stdin
    pub fn send_command(&self, server_id: &str, command: &str) -> Result<()> {
        let procs = self.processes.lock().unwrap();
        if let Some(proc) = procs.get(server_id) {
            proc.stdin_tx
                .send(command.to_string())
                .map_err(|_| anyhow!("Failed to write to server stdin"))?;
            Ok(())
        } else {
            Err(anyhow!("Server is not currently running"))
        }
    }

    /// Stops a running server gracefully with user intent (does not trigger auto-restart)
    pub fn stop_server(&self, server_id: &str) -> Result<()> {
        if self.sleep_proxy.is_sleeping(server_id) {
            self.sleep_proxy.stop_sleeping(server_id);
            return Ok(());
        }
        self.stop_server_with_intent(server_id, ExitIntent::UserStop)
    }

    fn stop_server_with_intent(&self, server_id: &str, intent: ExitIntent) -> Result<()> {
        let mut procs = self.processes.lock().unwrap();
        if let Some(mut proc) = procs.remove(server_id) {
            *proc.exit_intent.lock().unwrap() = intent;
            {
                let mut st = proc.status.write().unwrap();
                st.state = ServerStatusState::Stopping;
            }

            let _ = proc.stdin_tx.send("stop".to_string());
            let kill_tx = proc.kill_tx.take();
            let status_arc = proc.status.clone();

            tauri::async_runtime::spawn(async move {
                for _ in 0..20 {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                    let st = status_arc.read().unwrap().state.clone();
                    if st == ServerStatusState::Stopped || st == ServerStatusState::Sleeping {
                        return;
                    }
                }
                if let Some(tx) = kill_tx {
                    let _ = tx.send(());
                }
            });

            Ok(())
        } else {
            Err(anyhow!("Server is not running"))
        }
    }

    /// Waits cleanly for any active process and port to release, then starts again
    pub async fn restart_server_async(&self, app: AppHandle, profile: &ServerProfile) -> Result<()> {
        let _ = self.stop_server_with_intent(&profile.id, ExitIntent::Restart);
        for _ in 0..24 {
            tokio::time::sleep(Duration::from_millis(500)).await;
            let still_tracked = self.processes.lock().unwrap().contains_key(&profile.id);
            let port_free = std::net::TcpListener::bind(("0.0.0.0", profile.port)).is_ok()
                || std::net::TcpListener::bind(("127.0.0.1", profile.port)).is_ok();
            if !still_tracked && port_free {
                break;
            }
        }
        self.start_server(app, profile)
    }

    /// Synchronous blocking helper preserved for compatibility
    pub fn restart_server(&self, app: AppHandle, profile: &ServerProfile) -> Result<()> {
        let _ = self.stop_server_with_intent(&profile.id, ExitIntent::Restart);
        for _ in 0..24 {
            std::thread::sleep(Duration::from_millis(500));
            let still_tracked = self.processes.lock().unwrap().contains_key(&profile.id);
            let port_free = std::net::TcpListener::bind(("0.0.0.0", profile.port)).is_ok()
                || std::net::TcpListener::bind(("127.0.0.1", profile.port)).is_ok();
            if !still_tracked && port_free {
                break;
            }
        }
        self.start_server(app, profile)
    }

    /// Transitions a server into Sleep mode, releasing Java RAM and listening for Minecraft Pings / Login wakes
    pub async fn put_server_to_sleep(&self, server_id: &str, app_opt: Option<AppHandle>) -> Result<()> {
        let deps = self
            .deps
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| anyhow!("Lifecycle runtime dependencies not initialized"))?;
        let app = app_opt.unwrap_or(deps.app);
        let profile = deps
            .db
            .get_server(server_id)?
            .ok_or_else(|| anyhow!("Server not found"))?;

        if self.processes.lock().unwrap().contains_key(server_id) {
            let _ = self.stop_server_with_intent(server_id, ExitIntent::SleepTransition);
            for _ in 0..24 {
                tokio::time::sleep(Duration::from_millis(500)).await;
                let still_tracked = self.processes.lock().unwrap().contains_key(server_id);
                let port_free = std::net::TcpListener::bind(("0.0.0.0", profile.port)).is_ok()
                    || std::net::TcpListener::bind(("127.0.0.1", profile.port)).is_ok();
                if !still_tracked && port_free {
                    break;
                }
            }
        }

        let motd = profile
            .sleep_motd
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Server is sleeping — join to wake!".to_string());

        let mgr_wake = self.clone();
        let db_wake = deps.db.clone();
        let app_wake = app.clone();
        let sid_wake = profile.id.clone();

        self.sleep_proxy
            .start_sleep_listener(
                profile.id.clone(),
                profile.name.clone(),
                profile.port,
                motd,
                self.telemetry.clone(),
                Some(app.clone()),
                move |_player_name| {
                    let m = mgr_wake.clone();
                    let d = db_wake.clone();
                    let a = app_wake.clone();
                    let s = sid_wake.clone();
                    async move {
                        if let Some(fresh_prof) = d.get_server(&s)? {
                            m.start_server(a, &fresh_prof)?;
                        }
                        Ok(())
                    }
                },
            )
            .await?;

        let status = self.get_status(&profile.id, profile.port);
        let _ = app.emit("server-status-changed", &status);
        if let Ok(v) = serde_json::to_value(&status) {
            self.telemetry.broadcast("server-status-changed", v);
        }

        Ok(())
    }

    pub async fn wake_server_from_sleep(&self, server_id: &str, app_opt: Option<AppHandle>) -> Result<()> {
        let deps = self
            .deps
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| anyhow!("Lifecycle runtime dependencies not initialized"))?;
        let app = app_opt.unwrap_or(deps.app);
        let profile = deps
            .db
            .get_server(server_id)?
            .ok_or_else(|| anyhow!("Server not found"))?;

        self.sleep_proxy.stop_sleeping(server_id);
        for _ in 0..10 {
            if std::net::TcpListener::bind(("0.0.0.0", profile.port)).is_ok() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(80)).await;
        }
        self.start_server(app, &profile)
    }

    /// Gets list of currently running server IDs
    pub fn get_running_server_ids(&self) -> Vec<String> {
        let procs = self.processes.lock().unwrap();
        procs.keys().cloned().collect()
    }

    /// Stops all running servers and sleep proxies cleanly for application shutdown
    pub fn stop_all(&self) {
        self.sleep_proxy.stop_all();
        let mut procs = self.processes.lock().unwrap();
        if procs.is_empty() {
            return;
        }

        log::info!(
            "Terminating {} running server(s) for application shutdown",
            procs.len()
        );

        for (_id, proc) in procs.iter_mut() {
            *proc.exit_intent.lock().unwrap() = ExitIntent::UserStop;
            let _ = proc.stdin_tx.send("stop".to_string());
        }

        std::thread::sleep(Duration::from_millis(800));

        for (server_id, mut proc) in procs.drain() {
            log::info!("Terminating server '{}' process", server_id);
            if let Some(tx) = proc.kill_tx.take() {
                let _ = tx.send(());
            }
            if let Ok(mut st) = proc.status.write() {
                st.state = ServerStatusState::Stopped;
            }
        }
    }
}

pub fn load_ai_config_from_db(db: &Database) -> Option<AiProviderConfig> {
    let provider = db
        .get_setting("ai_provider")
        .ok()
        .flatten()
        .unwrap_or_else(|| "openrouter".to_string());
    let api_key = db.get_setting("ai_api_key").ok().flatten().unwrap_or_default();
    let raw_model = db.get_setting("ai_model").ok().flatten().unwrap_or_default();
    let model = if provider == "openrouter" {
        normalize_openrouter_model(&raw_model)
    } else if raw_model.trim().is_empty() {
        "gpt-4o-mini".to_string()
    } else {
        raw_model
    };
    let base_url = db.get_setting("ai_base_url").ok().flatten().or_else(|| {
        if provider == "openrouter" {
            Some("https://openrouter.ai/api/v1".to_string())
        } else {
            None
        }
    });

    Some(AiProviderConfig {
        provider,
        api_key,
        model,
        base_url,
    })
}

/// Reads last ~150 lines of `logs/latest.log` (or in-memory buffer) and newest file under `crash-reports/`
pub fn extract_crash_context(
    server_dir: &Path,
    mem_logs: &[String],
) -> (String, Option<String>, Option<String>) {
    let latest_log = server_dir.join("logs").join("latest.log");
    let log_excerpt = if let Ok(content) = std::fs::read_to_string(&latest_log) {
        let lines: Vec<&str> = content.lines().collect();
        let start = lines.len().saturating_sub(150);
        lines[start..].join("\n")
    } else {
        let start = mem_logs.len().saturating_sub(150);
        mem_logs[start..].join("\n")
    };

    let crash_dir = server_dir.join("crash-reports");
    let mut newest_report: Option<(std::time::SystemTime, String, PathBuf)> = None;
    if let Ok(entries) = std::fs::read_dir(&crash_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                let mtime = entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .unwrap_or(std::time::UNIX_EPOCH);
                let name = entry.file_name().to_string_lossy().to_string();
                let replace = match &newest_report {
                    None => true,
                    Some((best_time, _, _)) => mtime > *best_time,
                };
                if replace {
                    newest_report = Some((mtime, name, p));
                }
            }
        }
    }

    if let Some((_, name, path)) = newest_report {
        let body = std::fs::read_to_string(&path).ok().map(|raw| {
            let lines: Vec<&str> = raw.lines().collect();
            let take = lines.len().min(160);
            lines[..take].join("\n")
        });
        (log_excerpt, Some(name), body)
    } else {
        (log_excerpt, None, None)
    }
}

/// Fast deterministic crash pattern triage used immediately on crash before/alongside live AI triage.
pub fn quick_heuristic_crash_triage(
    log_excerpt: &str,
    crash_report_excerpt: Option<&str>,
    installed_jars: &[String],
) -> (String, Option<String>, Option<String>, Option<String>) {
    let combined = format!(
        "{}\n{}",
        log_excerpt,
        crash_report_excerpt.unwrap_or_default()
    );
    let lower = combined.to_lowercase();

    // Check explicit .jar matches against enabled jars in mods/ or plugins/
    let mut matched_jar: Option<String> = None;
    for jar in installed_jars {
        let jar_lower = jar.to_lowercase();
        let stem = jar_lower.trim_end_matches(".jar");
        if lower.contains(&jar_lower)
            || (stem.len() >= 4
                && Regex::new(&format!(r"\b{}\b", regex::escape(stem)))
                    .map(|re| re.is_match(&lower))
                    .unwrap_or(false))
        {
            matched_jar = Some(jar.clone());
            break;
        }
    }

    if lower.contains("failed to bind to port") || lower.contains("address already in use") {
        return (
            "Port conflict detected: another process is already bound to the configured server port.".to_string(),
            matched_jar,
            Some("server.properties:server-port".to_string()),
            Some("Change server-port or stop the conflicting process using this port.".to_string()),
        );
    }

    if lower.contains("compiled by a more recent version of the java runtime")
        || lower.contains("unsupportedclassversionerror")
    {
        return (
            "Java runtime mismatch: the server or a mod requires a newer Java version.".to_string(),
            matched_jar,
            None,
            Some("Run Auto-Fix Java or select Java 21 in Server Settings.".to_string()),
        );
    }

    if lower.contains("outofmemoryerror") || lower.contains("could not reserve enough space") {
        return (
            "Out of Memory error: the JVM ran out of allocated heap RAM.".to_string(),
            matched_jar,
            None,
            Some("Increase max RAM allocation in Server Settings.".to_string()),
        );
    }

    if let Some(ref jar) = matched_jar {
        return (
            format!("Server crashed while loading or running extension '{}'.", jar),
            Some(jar.clone()),
            None,
            Some(format!("Disable '{}' and restart the server.", jar)),
        );
    }

    (
        "The server stopped unexpectedly. Review recent log lines or inspect with AI Technician.".to_string(),
        None,
        None,
        Some("Inspect latest.log with AI Technician.".to_string()),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_loop_guard_trips_on_three_crashes_within_60s() {
        let guards = Mutex::new(HashMap::new());
        let base = Instant::now();

        let (c1, trip1) =
            ServerLifecycleManager::record_crash_in_loop_guard(&guards, "srv1", base);
        assert_eq!((c1, trip1), (1, false));

        let (c2, trip2) = ServerLifecycleManager::record_crash_in_loop_guard(
            &guards,
            "srv1",
            base + Duration::from_secs(15),
        );
        assert_eq!((c2, trip2), (2, false));

        let (c3, trip3) = ServerLifecycleManager::record_crash_in_loop_guard(
            &guards,
            "srv1",
            base + Duration::from_secs(40),
        );
        assert_eq!((c3, trip3), (3, true));

        // After 61s from first crash, sliding window forgets earlier entries and recovers
        let (c4, trip4) = ServerLifecycleManager::record_crash_in_loop_guard(
            &guards,
            "srv1",
            base + Duration::from_secs(125),
        );
        assert_eq!((c4, trip4), (1, false));
    }

    #[test]
    fn test_extract_crash_context_and_heuristic_jar_match() {
        let dir = std::env::temp_dir().join(format!("mcset_crash_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(dir.join("logs")).unwrap();
        std::fs::create_dir_all(dir.join("crash-reports")).unwrap();

        let log_lines: Vec<String> = (1..=200).map(|i| format!("[12:00] INFO line {}", i)).collect();
        std::fs::write(dir.join("logs").join("latest.log"), log_lines.join("\n")).unwrap();
        std::fs::write(
            dir.join("crash-reports").join("crash-2026-server.txt"),
            "---- Minecraft Crash Report ----\nDescription: Exception in server tick loop\nSuspected Mod: sodium-fabric-0.5.8.jar",
        )
        .unwrap();

        let (log_ex, cr_name, cr_ex) = extract_crash_context(&dir, &[]);
        assert_eq!(log_ex.lines().count(), 150);
        assert_eq!(cr_name.as_deref(), Some("crash-2026-server.txt"));
        assert!(cr_ex.as_deref().unwrap().contains("sodium-fabric-0.5.8.jar"));

        let jars = vec!["lithium-fabric.jar".to_string(), "sodium-fabric-0.5.8.jar".to_string()];
        let (summary, matched, _, _) =
            quick_heuristic_crash_triage(&log_ex, cr_ex.as_deref(), &jars);
        assert_eq!(matched.as_deref(), Some("sodium-fabric-0.5.8.jar"));
        assert!(summary.contains("sodium-fabric-0.5.8.jar"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
