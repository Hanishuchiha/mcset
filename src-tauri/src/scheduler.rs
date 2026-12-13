use crate::backup_manager::BackupManager;
use crate::database::Database;
use crate::mcp_tools::McpToolEngine;
use crate::models::{CreateTaskChainRequest, TaskChain, TaskChainExecutionEvent, TaskChainStep};
use crate::server_lifecycle::ServerLifecycleManager;
use crate::telemetry::TelemetryHub;
use anyhow::{Result, anyhow};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use tokio::sync::Mutex as AsyncMutex;
use tokio_cron_scheduler::{Job, JobScheduler};
use tokio_util::sync::CancellationToken;

#[derive(Clone)]
pub struct TaskChainScheduler {
    db: Database,
    lifecycle: ServerLifecycleManager,
    telemetry: TelemetryHub,
    scheduler: Arc<AsyncMutex<Option<JobScheduler>>>,
    job_ids: Arc<Mutex<HashMap<String, uuid::Uuid>>>,
    active_runs: Arc<Mutex<HashMap<String, CancellationToken>>>,
    app_handle: Arc<Mutex<Option<AppHandle>>>,
}

impl TaskChainScheduler {
    pub fn new(
        db: Database,
        lifecycle: ServerLifecycleManager,
        telemetry: TelemetryHub,
    ) -> Self {
        Self {
            db,
            lifecycle,
            telemetry,
            scheduler: Arc::new(AsyncMutex::new(None)),
            job_ids: Arc::new(Mutex::new(HashMap::new())),
            active_runs: Arc::new(Mutex::new(HashMap::new())),
            app_handle: Arc::new(Mutex::new(None)),
        }
    }

    /// Initializes the underlying `tokio-cron-scheduler`, registers all enabled chains from SQLite, and starts ticking.
    pub async fn init(&self, app: AppHandle) -> Result<()> {
        *self.app_handle.lock().unwrap() = Some(app);

        let sched = JobScheduler::new()
            .await
            .map_err(|e| anyhow!("Failed to initialize cron scheduler: {}", e))?;

        let enabled_chains = self.db.list_all_enabled_task_chains()?;
        for chain in enabled_chains {
            if let Err(err) = self.register_job_on_scheduler(&sched, &chain).await {
                log::warn!(
                    "[Scheduler] Skipping invalid cron chain '{}' ({}): {}",
                    chain.name,
                    chain.id,
                    err
                );
            }
        }

        sched
            .start()
            .await
            .map_err(|e| anyhow!("Failed to start cron scheduler: {}", e))?;

        *self.scheduler.lock().await = Some(sched);
        Ok(())
    }

    pub fn normalize_cron_expr(raw: &str) -> Result<String> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Err(anyhow!("Cron expression cannot be empty"));
        }
        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        let normalized = match parts.len() {
            // Standard 5-field Unix cron (`min hour dom month dow`) -> prepend second = 0
            5 => format!("0 {}", trimmed),
            6 | 7 => trimmed.to_string(),
            _ => {
                return Err(anyhow!(
                    "Invalid cron expression '{}': expected 5 fields (e.g. '0 4 * * *') or 6 fields ('0 0 4 * * *')",
                    trimmed
                ));
            }
        };

        // Probe parse via Job::new_async cleanly
        Job::new_async(normalized.as_str(), |_uuid, _lock| Box::pin(async {}))
            .map_err(|e| anyhow!("Invalid cron syntax '{}': {}", raw, e))?;

        Ok(normalized)
    }

    pub fn validate_steps(steps: &[TaskChainStep]) -> Result<()> {
        if steps.is_empty() {
            return Err(anyhow!("Task chain must contain at least one step"));
        }
        if steps.len() > 25 {
            return Err(anyhow!("Task chain cannot exceed 25 steps"));
        }

        for (idx, step) in steps.iter().enumerate() {
            match step {
                TaskChainStep::SendCommand { command } => {
                    if command.trim().is_empty() {
                        return Err(anyhow!("Step {} has an empty console command", idx + 1));
                    }
                    let cls = McpToolEngine::normalize_and_classify_command(command);
                    if cls.is_rejected {
                        return Err(anyhow!(
                            "Step {} command rejected: {}",
                            idx + 1,
                            cls.rejection_reason
                                .unwrap_or_else(|| "Unsafe command token".to_string())
                        ));
                    }
                }
                TaskChainStep::Delay { seconds } => {
                    if *seconds == 0 || *seconds > 3600 {
                        return Err(anyhow!(
                            "Step {} delay must be between 1 and 3600 seconds",
                            idx + 1
                        ));
                    }
                }
                TaskChainStep::StopServer | TaskChainStep::StartServer => {}
                TaskChainStep::CreateBackup { .. } => {}
            }
        }
        Ok(())
    }

    async fn register_job_on_scheduler(&self, sched: &JobScheduler, chain: &TaskChain) -> Result<()> {
        let normalized = Self::normalize_cron_expr(&chain.cron_expr)?;
        let chain_id = chain.id.clone();
        let me = self.clone();

        let job = Job::new_async(normalized.as_str(), move |_uuid, _lock| {
            let runner = me.clone();
            let cid = chain_id.clone();
            Box::pin(async move {
                if let Err(err) = runner.execute_chain_by_id(&cid).await {
                    log::error!("[Scheduler] Scheduled execution of '{}' failed: {}", cid, err);
                }
            })
        })
        .map_err(|e| anyhow!("Failed to construct cron job: {}", e))?;

        let uuid = job.guid();
        sched
            .add(job)
            .await
            .map_err(|e| anyhow!("Failed adding job to scheduler: {}", e))?;
        self.job_ids.lock().unwrap().insert(chain.id.clone(), uuid);
        Ok(())
    }

    async fn unregister_job(&self, chain_id: &str) {
        let prev_uuid = self.job_ids.lock().unwrap().remove(chain_id);
        if let Some(uuid) = prev_uuid {
            let guard = self.scheduler.lock().await;
            if let Some(ref sched) = *guard {
                let _ = sched.remove(&uuid).await;
            }
        }
        if let Some(tok) = self.active_runs.lock().unwrap().remove(chain_id) {
            tok.cancel();
        }
    }

    async fn sync_job(&self, chain: &TaskChain) -> Result<()> {
        self.unregister_job(&chain.id).await;
        if chain.enabled {
            let guard = self.scheduler.lock().await;
            if let Some(ref sched) = *guard {
                self.register_job_on_scheduler(sched, chain).await?;
            }
        }
        Ok(())
    }

    pub async fn create_chain(&self, req: CreateTaskChainRequest) -> Result<TaskChain> {
        let name = req.name.trim().to_string();
        if name.is_empty() {
            return Err(anyhow!("Task chain name cannot be empty"));
        }
        Self::normalize_cron_expr(&req.cron_expr)?;
        Self::validate_steps(&req.steps)?;

        // Verify referenced server exists
        let _ = self
            .db
            .get_server(&req.server_id)?
            .ok_or_else(|| anyhow!("Server not found"))?;

        let now = chrono::Utc::now().timestamp();
        let chain = TaskChain {
            id: uuid::Uuid::new_v4().to_string(),
            server_id: req.server_id,
            name,
            cron_expr: req.cron_expr.trim().to_string(),
            enabled: req.enabled,
            steps: req.steps,
            last_run_at: None,
            last_status: None,
            last_error: None,
            created_at: now,
            updated_at: now,
        };

        self.db.insert_task_chain(&chain)?;
        self.sync_job(&chain).await?;
        Ok(chain)
    }

    pub async fn update_chain(&self, mut chain: TaskChain) -> Result<TaskChain> {
        chain.name = chain.name.trim().to_string();
        if chain.name.is_empty() {
            return Err(anyhow!("Task chain name cannot be empty"));
        }
        Self::normalize_cron_expr(&chain.cron_expr)?;
        Self::validate_steps(&chain.steps)?;
        chain.updated_at = chrono::Utc::now().timestamp();

        self.db.update_task_chain(&chain)?;
        self.sync_job(&chain).await?;
        Ok(chain)
    }

    pub async fn toggle_chain(&self, chain_id: &str, enabled: bool) -> Result<TaskChain> {
        let mut chain = self
            .db
            .get_task_chain(chain_id)?
            .ok_or_else(|| anyhow!("Task chain not found"))?;
        chain.enabled = enabled;
        chain.updated_at = chrono::Utc::now().timestamp();
        self.db.update_task_chain(&chain)?;
        self.sync_job(&chain).await?;
        Ok(chain)
    }

    pub async fn delete_chain(&self, chain_id: &str) -> Result<bool> {
        self.unregister_job(chain_id).await;
        self.db.delete_task_chain(chain_id)?;
        Ok(true)
    }

    pub async fn execute_chain_by_id(&self, chain_id: &str) -> Result<()> {
        let chain = self
            .db
            .get_task_chain(chain_id)?
            .ok_or_else(|| anyhow!("Task chain '{}' not found", chain_id))?;

        let cancel = CancellationToken::new();
        {
            let mut active = self.active_runs.lock().unwrap();
            if active.contains_key(&chain.id) {
                return Err(anyhow!("Task chain '{}' is already executing", chain.name));
            }
            active.insert(chain.id.clone(), cancel.clone());
        }

        let res = self.run_steps(&chain, cancel.clone()).await;

        self.active_runs.lock().unwrap().remove(&chain.id);

        let now = chrono::Utc::now().timestamp();
        match &res {
            Ok(()) => {
                let _ = self
                    .db
                    .update_task_chain_run_status(&chain.id, now, "success", None);
                self.emit_progress(
                    &chain,
                    chain.steps.len(),
                    "success",
                    "Task chain completed successfully",
                );
                let _ = self.db.record_operation(
                    Some(&chain.server_id),
                    "task_chain",
                    &format!("Executed scheduled chain '{}'", chain.name),
                    true,
                );
            }
            Err(e) => {
                let status_str = if cancel.is_cancelled() {
                    "cancelled"
                } else {
                    "failed"
                };
                let err_msg = e.to_string();
                let _ = self.db.update_task_chain_run_status(
                    &chain.id,
                    now,
                    status_str,
                    Some(&err_msg),
                );
                self.emit_progress(&chain, 0, status_str, &err_msg);
                let _ = self.db.record_operation(
                    Some(&chain.server_id),
                    "task_chain",
                    &format!("Chain '{}' {}: {}", chain.name, status_str, err_msg),
                    false,
                );
            }
        }

        res
    }

    async fn run_steps(&self, chain: &TaskChain, cancel: CancellationToken) -> Result<()> {
        let total = chain.steps.len();
        for (idx, step) in chain.steps.iter().enumerate() {
            if cancel.is_cancelled() {
                return Err(anyhow!("Execution cancelled"));
            }

            let step_desc = match step {
                TaskChainStep::SendCommand { command } => {
                    format!("Sending command '{}'", command)
                }
                TaskChainStep::Delay { seconds } => format!("Waiting {}s...", seconds),
                TaskChainStep::StopServer => "Stopping server gracefully...".to_string(),
                TaskChainStep::CreateBackup { description } => format!(
                    "Creating backup ({})",
                    description.as_deref().unwrap_or("Scheduled snapshot")
                ),
                TaskChainStep::StartServer => "Starting server...".to_string(),
            };
            self.emit_progress(chain, idx + 1, "running", &step_desc);

            match step {
                TaskChainStep::SendCommand { command } => {
                    let cls = McpToolEngine::normalize_and_classify_command(command);
                    if cls.is_rejected {
                        return Err(anyhow!(
                            "{}",
                            cls.rejection_reason
                                .unwrap_or_else(|| "Rejected command".to_string())
                        ));
                    }
                    let cmd_clean = command.trim().trim_start_matches('/').to_string();
                    self.lifecycle.send_command(&chain.server_id, &cmd_clean)?;
                }
                TaskChainStep::Delay { seconds } => {
                    let dur = std::time::Duration::from_secs((*seconds).min(3600));
                    tokio::select! {
                        _ = tokio::time::sleep(dur) => {}
                        _ = cancel.cancelled() => {
                            return Err(anyhow!("Execution cancelled during delay"));
                        }
                    }
                }
                TaskChainStep::StopServer => {
                    let _ = self.lifecycle.stop_server(&chain.server_id);
                    if let Some(profile) = self.db.get_server(&chain.server_id)? {
                        for _ in 0..30 {
                            if cancel.is_cancelled() {
                                return Err(anyhow!("Execution cancelled while stopping"));
                            }
                            let port_free =
                                std::net::TcpListener::bind(("0.0.0.0", profile.port)).is_ok()
                                    || std::net::TcpListener::bind(("127.0.0.1", profile.port))
                                        .is_ok();
                            let running = self
                                .lifecycle
                                .get_running_server_ids()
                                .contains(&profile.id);
                            if !running && port_free {
                                break;
                            }
                            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                        }
                    }
                }
                TaskChainStep::CreateBackup { description } => {
                    let profile = self
                        .db
                        .get_server(&chain.server_id)?
                        .ok_or_else(|| anyhow!("Server not found"))?;
                    let dir = PathBuf::from(
                        profile
                            .server_dir
                            .strip_prefix(r"\\?\")
                            .unwrap_or(&profile.server_dir),
                    );
                    let sid = profile.id.clone();
                    let desc = description
                        .clone()
                        .unwrap_or_else(|| format!("Scheduled chain: {}", chain.name));

                    let record = tokio::task::spawn_blocking(move || {
                        BackupManager::create_backup(&dir, &sid, &desc)
                    })
                    .await
                    .map_err(|e| anyhow!("Backup task panicked: {}", e))??;

                    self.db.insert_backup(&record)?;
                    let _ = BackupManager::prune_backups(
                        &self.db,
                        &profile,
                        chrono::Utc::now().timestamp(),
                        Some(&record.id),
                    );
                }
                TaskChainStep::StartServer => {
                    let profile = self
                        .db
                        .get_server(&chain.server_id)?
                        .ok_or_else(|| anyhow!("Server not found"))?;
                    let app = self
                        .app_handle
                        .lock()
                        .unwrap()
                        .clone()
                        .ok_or_else(|| anyhow!("AppHandle not initialized"))?;
                    self.lifecycle.start_server(app, &profile)?;
                }
            }
            let _ = total;
        }
        Ok(())
    }

    fn emit_progress(&self, chain: &TaskChain, step_index: usize, status: &str, message: &str) {
        let evt = TaskChainExecutionEvent {
            chain_id: chain.id.clone(),
            server_id: chain.server_id.clone(),
            chain_name: chain.name.clone(),
            step_index,
            total_steps: chain.steps.len(),
            status: status.to_string(),
            message: message.to_string(),
            timestamp: chrono::Utc::now().timestamp(),
        };
        if let Some(ref app) = *self.app_handle.lock().unwrap() {
            let _ = app.emit("task-chain-status", &evt);
        }
        if let Ok(v) = serde_json::to_value(&evt) {
            self.telemetry.broadcast("task-chain-status", v);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_cron_expressions() {
        assert_eq!(
            TaskChainScheduler::normalize_cron_expr("0 4 * * *").unwrap(),
            "0 0 4 * * *"
        );
        assert_eq!(
            TaskChainScheduler::normalize_cron_expr("*/15 * * * *").unwrap(),
            "0 */15 * * * *"
        );
        assert_eq!(
            TaskChainScheduler::normalize_cron_expr("30 0 4 * * *").unwrap(),
            "30 0 4 * * *"
        );
        assert!(TaskChainScheduler::normalize_cron_expr("not a cron").is_err());
        assert!(TaskChainScheduler::normalize_cron_expr("").is_err());
    }

    #[test]
    fn test_validate_task_steps_rejects_unsafe_commands_and_bounds_delay() {
        let safe = vec![
            TaskChainStep::SendCommand {
                command: "/say Restarting...".to_string(),
            },
            TaskChainStep::Delay { seconds: 60 },
            TaskChainStep::CreateBackup {
                description: Some("Auto".to_string()),
            },
        ];
        assert!(TaskChainScheduler::validate_steps(&safe).is_ok());

        let chained = vec![TaskChainStep::SendCommand {
            command: "say hi && op hacker".to_string(),
        }];
        assert!(TaskChainScheduler::validate_steps(&chained).is_err());

        let zero_delay = vec![TaskChainStep::Delay { seconds: 0 }];
        assert!(TaskChainScheduler::validate_steps(&zero_delay).is_err());
    }
}
