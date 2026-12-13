use crate::models::{ServerTelemetryPoint, SystemMemoryInfo, WsEventEnvelope};
use regex::Regex;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::ipc::Channel;
use tokio::sync::broadcast;

#[derive(Debug, Clone)]
pub struct ParsedConsoleMetrics {
    pub tps: Option<f32>,
    pub mspt: Option<f32>,
    pub online_players: Option<u32>,
    pub max_players: Option<u32>,
    pub player_delta: i32,
}

#[derive(Clone)]
struct ServerTelemetryState {
    tps: Option<f32>,
    mspt: Option<f32>,
    online_players: u32,
    max_players: Option<u32>,
    last_player_activity: Instant,
    history: VecDeque<ServerTelemetryPoint>,
    subscribers: Vec<Channel<ServerTelemetryPoint>>,
}

impl Default for ServerTelemetryState {
    fn default() -> Self {
        Self {
            tps: None,
            mspt: None,
            online_players: 0,
            max_players: None,
            last_player_activity: Instant::now(),
            history: VecDeque::with_capacity(120),
            subscribers: Vec::new(),
        }
    }
}

#[derive(Clone)]
pub struct TelemetryHub {
    inner: Arc<Mutex<HashMap<String, ServerTelemetryState>>>,
    sys: Arc<Mutex<System>>,
    event_bus: broadcast::Sender<WsEventEnvelope>,
}

impl TelemetryHub {
    pub fn new() -> Self {
        let (event_bus, _) = broadcast::channel(512);
        let mut sys = System::new_all();
        sys.refresh_all();
        Self {
            inner: Arc::new(Mutex::new(HashMap::new())),
            sys: Arc::new(Mutex::new(sys)),
            event_bus,
        }
    }

    pub fn subscribe_ws(&self) -> broadcast::Receiver<WsEventEnvelope> {
        self.event_bus.subscribe()
    }

    pub fn broadcast(&self, event: &str, payload: serde_json::Value) {
        let _ = self.event_bus.send(WsEventEnvelope {
            event: event.to_string(),
            payload,
        });
    }

    pub fn reset_server(&self, server_id: &str) {
        let mut map = self.inner.lock().unwrap();
        let entry = map.entry(server_id.to_string()).or_default();
        entry.tps = None;
        entry.mspt = None;
        entry.online_players = 0;
        entry.last_player_activity = Instant::now();
        entry.history.clear();
    }

    pub fn add_channel_subscriber(&self, server_id: &str, channel: Channel<ServerTelemetryPoint>) {
        let mut map = self.inner.lock().unwrap();
        let entry = map.entry(server_id.to_string()).or_default();
        // Send recent history backfill immediately cleanly
        for point in &entry.history {
            let _ = channel.send(point.clone());
        }
        entry.subscribers.push(channel);
    }

    pub fn get_history(&self, server_id: &str) -> Vec<ServerTelemetryPoint> {
        let map = self.inner.lock().unwrap();
        map.get(server_id)
            .map(|s| s.history.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn get_latest_metrics(&self, server_id: &str) -> (Option<f32>, Option<f32>, u32, Option<u32>, Instant) {
        let map = self.inner.lock().unwrap();
        if let Some(s) = map.get(server_id) {
            (
                s.tps,
                s.mspt,
                s.online_players,
                s.max_players,
                s.last_player_activity,
            )
        } else {
            (None, None, 0, None, Instant::now())
        }
    }

    pub fn ingest_console_line(&self, server_id: &str, line: &str) -> Option<ParsedConsoleMetrics> {
        let parsed = parse_console_metrics_line(line)?;
        let mut map = self.inner.lock().unwrap();
        let entry = map.entry(server_id.to_string()).or_default();

        if let Some(tps) = parsed.tps {
            entry.tps = Some(tps);
        }
        if let Some(mspt) = parsed.mspt {
            entry.mspt = Some(mspt);
        }
        if let Some(max_p) = parsed.max_players {
            entry.max_players = Some(max_p);
        }
        if let Some(online) = parsed.online_players {
            if online > 0 || entry.online_players > 0 {
                entry.last_player_activity = Instant::now();
            }
            entry.online_players = online;
        } else if parsed.player_delta != 0 {
            let next = (entry.online_players as i32 + parsed.player_delta).max(0) as u32;
            if next > 0 || entry.online_players > 0 {
                entry.last_player_activity = Instant::now();
            }
            entry.online_players = next;
        }

        Some(parsed)
    }

    /// Samples RSS memory (MB) & CPU (%) across the target root PID and all descendant processes (e.g. wrapper scripts -> java.exe)
    pub fn sample_server_process(
        &self,
        server_id: &str,
        root_pid: u32,
        allocated_ram_mb: u32,
    ) -> ServerTelemetryPoint {
        let (memory_used_mb, cpu_percent) = {
            let mut sys = self.sys.lock().unwrap();
            sys.refresh_processes_specifics(
                ProcessesToUpdate::All,
                true,
                ProcessRefreshKind::everything(),
            );
            let cpu_count = sys.cpus().len().max(1) as f32;

            let root = Pid::from_u32(root_pid);
            let mut target_pids = HashSet::new();
            let mut queue = VecDeque::new();
            target_pids.insert(root);
            queue.push_back(root);

            while let Some(parent_pid) = queue.pop_front() {
                for (pid, proc_info) in sys.processes() {
                    if proc_info.parent() == Some(parent_pid) && target_pids.insert(*pid) {
                        queue.push_back(*pid);
                    }
                }
            }

            let mut total_bytes: u64 = 0;
            let mut total_cpu: f32 = 0.0;
            for pid in target_pids {
                if let Some(p) = sys.process(pid) {
                    total_bytes = total_bytes.saturating_add(p.memory());
                    total_cpu += p.cpu_usage();
                }
            }

            let mem_mb = (total_bytes as f64) / (1024.0 * 1024.0);
            let normalized_cpu = (total_cpu / cpu_count).clamp(0.0, 100.0);
            ((mem_mb * 10.0).round() / 10.0, (normalized_cpu * 10.0).round() / 10.0)
        };

        let point = {
            let mut map = self.inner.lock().unwrap();
            let entry = map.entry(server_id.to_string()).or_default();
            let pt = ServerTelemetryPoint {
                server_id: server_id.to_string(),
                timestamp_ms: chrono::Utc::now().timestamp_millis(),
                memory_used_mb,
                memory_allocated_mb: allocated_ram_mb,
                cpu_percent,
                tps: entry.tps.or(Some(20.0)),
                mspt: entry.mspt,
                online_players: entry.online_players,
            };

            if entry.history.len() >= 120 {
                entry.history.pop_front();
            }
            entry.history.push_back(pt.clone());

            entry.subscribers.retain(|ch| ch.send(pt.clone()).is_ok());
            pt
        };

        if let Ok(val) = serde_json::to_value(&point) {
            self.broadcast("server-telemetry", val);
        }

        point
    }

    pub fn get_system_memory_info(&self) -> SystemMemoryInfo {
        let mut sys = self.sys.lock().unwrap();
        sys.refresh_memory();
        let total_mb = sys.total_memory() / (1024 * 1024);
        let avail_mb = sys.available_memory() / (1024 * 1024);
        let used_mb = sys.used_memory() / (1024 * 1024);
        SystemMemoryInfo {
            total_ram_mb: total_mb,
            available_ram_mb: avail_mb,
            used_ram_mb: used_mb,
            cpu_cores: sys.cpus().len().max(1),
        }
    }
}

pub fn parse_console_metrics_line(line: &str) -> Option<ParsedConsoleMetrics> {
    static RE_PAPER_TPS: OnceLock<Regex> = OnceLock::new();
    static RE_SPARK_MSPT: OnceLock<Regex> = OnceLock::new();
    static RE_LIST_PLAYERS: OnceLock<Regex> = OnceLock::new();
    static RE_OVERLOAD: OnceLock<Regex> = OnceLock::new();

    // Strip ANSI escape codes cleanly
    let clean = strip_ansi(line);
    let lower = clean.to_lowercase();

    // 1. Paper / Purpur TPS command: "TPS from last 1m, 5m, 15m: *20.0, 20.0, 19.95"
    let re_tps = RE_PAPER_TPS.get_or_init(|| {
        Regex::new(r"(?i)tps from last[^:]*:\s*\*?([0-9]+(?:\.[0-9]+)?)").unwrap()
    });
    if let Some(cap) = re_tps.captures(&clean) {
        if let Ok(tps) = cap[1].parse::<f32>() {
            return Some(ParsedConsoleMetrics {
                tps: Some(tps.clamp(0.0, 20.0)),
                mspt: None,
                online_players: None,
                max_players: None,
                player_delta: 0,
            });
        }
    }

    // 2. Paper/Spark MSPT: "MSPT: 12.4 ms" or "Mean tick time: 11.2ms"
    let re_mspt = RE_SPARK_MSPT.get_or_init(|| {
        Regex::new(r"(?i)(?:mspt|mean tick(?: duration| time)?)[^0-9]*([0-9]+(?:\.[0-9]+)?)\s*ms")
            .unwrap()
    });
    if let Some(cap) = re_mspt.captures(&clean) {
        if let Ok(mspt) = cap[1].parse::<f32>() {
            return Some(ParsedConsoleMetrics {
                tps: None,
                mspt: Some(mspt),
                online_players: None,
                max_players: None,
                player_delta: 0,
            });
        }
    }

    // 3. Vanilla overload warning: "Running 2500ms or 50 ticks behind"
    let re_overload =
        RE_OVERLOAD.get_or_init(|| Regex::new(r"Running\s+([0-9]+)ms\s+or\s+([0-9]+)\s+ticks\s+behind").unwrap());
    if let Some(cap) = re_overload.captures(&clean) {
        if let Ok(ms_behind) = cap[1].parse::<f32>() {
            // Rough TPS impact indicator based on tick lag
            let degraded = (20.0 - (ms_behind / 1000.0)).clamp(1.0, 19.5);
            return Some(ParsedConsoleMetrics {
                tps: Some((degraded * 10.0).round() / 10.0),
                mspt: Some(50.0 + (ms_behind / 40.0)),
                online_players: None,
                max_players: None,
                player_delta: 0,
            });
        }
    }

    // 4. `/list` output: "There are 2 of a max of 20 players online"
    let re_list = RE_LIST_PLAYERS.get_or_init(|| {
        Regex::new(r"(?i)there are\s+([0-9]+)\s+(?:of a max(?:imum)?(?: of)?|/)?\s*([0-9]+)\s+players? online")
            .unwrap()
    });
    if let Some(cap) = re_list.captures(&clean) {
        let online = cap[1].parse::<u32>().ok();
        let max_p = cap[2].parse::<u32>().ok();
        return Some(ParsedConsoleMetrics {
            tps: None,
            mspt: None,
            online_players: online,
            max_players: max_p,
            player_delta: 0,
        });
    }

    // 5. Player join / leave notifications
    if lower.contains("joined the game") {
        return Some(ParsedConsoleMetrics {
            tps: None,
            mspt: None,
            online_players: None,
            max_players: None,
            player_delta: 1,
        });
    }
    if lower.contains("left the game") {
        return Some(ParsedConsoleMetrics {
            tps: None,
            mspt: None,
            online_players: None,
            max_players: None,
            player_delta: -1,
        });
    }

    None
}

fn strip_ansi(input: &str) -> String {
    static RE_ANSI: OnceLock<Regex> = OnceLock::new();
    let re = RE_ANSI.get_or_init(|| Regex::new(r"\x1B\[[0-9;]*[A-Za-z]").unwrap());
    re.replace_all(input, "").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_paper_tps_and_mspt() {
        let p = parse_console_metrics_line("[12:00:00 INFO]: TPS from last 1m, 5m, 15m: *20.0, 19.98, 19.95")
            .unwrap();
        assert_eq!(p.tps, Some(20.0));

        let m = parse_console_metrics_line("[12:00:01 INFO]: MSPT: 14.35 ms").unwrap();
        assert_eq!(m.mspt, Some(14.35));
    }

    #[test]
    fn test_parse_player_counts_and_join_leave() {
        let list = parse_console_metrics_line("[12:00:02 INFO]: There are 3 of a max of 20 players online: Steve, Alex")
            .unwrap();
        assert_eq!(list.online_players, Some(3));
        assert_eq!(list.max_players, Some(20));

        let join = parse_console_metrics_line("[12:00:03 INFO]: Steve joined the game").unwrap();
        assert_eq!(join.player_delta, 1);

        let leave = parse_console_metrics_line("[12:00:04 INFO]: Steve left the game").unwrap();
        assert_eq!(leave.player_delta, -1);
    }

    #[test]
    fn test_parse_overload_line() {
        let overload = parse_console_metrics_line(
            "[12:00:05 WARN]: Can't keep up! Is the server overloaded? Running 3000ms or 60 ticks behind",
        )
        .unwrap();
        assert_eq!(overload.tps, Some(17.0));
    }
}
