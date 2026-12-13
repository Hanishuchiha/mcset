use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ServerType {
    Paper,
    Purpur,
    Spigot,
    Fabric,
    Forge,
    #[serde(alias = "neoforge", alias = "neo-forge")]
    NeoForge,
    Arclight,
    Vanilla,
    Quilt,
    #[serde(alias = "velocity")]
    Velocity,
    #[serde(alias = "bungeecord", alias = "bungee-cord", alias = "bungee_cord")]
    BungeeCord,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MinecraftVersionEntry {
    pub id: String,
    #[serde(rename = "type")]
    pub version_type: String, // "release", "snapshot", "old_beta", "old_alpha"
    pub url: String,
    pub time: String,
    #[serde(rename = "releaseTime", alias = "release_time")]
    pub release_time: String,
    pub sha1: String,
    #[serde(rename = "complianceLevel", alias = "compliance_level", default)]
    pub compliance_level: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionManifest {
    pub latest: VersionManifestLatest,
    pub versions: Vec<MinecraftVersionEntry>,
    pub cached_at: Option<i64>,
    pub is_stale: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionManifestLatest {
    pub release: String,
    pub snapshot: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderBuildInfo {
    pub provider: ServerType,
    pub minecraft_version: String,
    pub build_id: String,
    pub download_url: String,
    pub filename: String,
    pub file_size: Option<u64>,
    pub checksum_type: Option<String>, // "sha1", "sha256", "sha512"
    pub checksum_value: Option<String>,
    pub is_installer: bool,
    pub installer_args: Option<Vec<String>>,
    pub target_jar: String,
    pub required_java_major: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadProgressPayload {
    pub server_id: Option<String>,
    pub status: String, // "fetching_metadata", "downloading", "verifying", "installing", "ready", "error"
    pub progress_percent: Option<f32>,
    pub bytes_downloaded: u64,
    pub total_bytes: Option<u64>,
    pub message: String,
}

impl Default for ServerType {
    fn default() -> Self {
        ServerType::Paper
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ServerStatusState {
    Stopped,
    Starting,
    Running,
    Stopping,
    Crashed,
    Sleeping,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerStatus {
    pub state: ServerStatusState,
    pub pid: Option<u32>,
    pub port: u16,
    pub online_players: Option<u32>,
    pub max_players: Option<u32>,
    pub memory_used_mb: Option<u64>,
    pub cpu_percent: Option<f32>,
    #[serde(default)]
    pub tps: Option<f32>,
    #[serde(default)]
    pub mspt: Option<f32>,
    #[serde(default)]
    pub restart_count: u32,
    pub exit_code: Option<i32>,
    pub error_message: Option<String>,
}

fn default_true() -> bool {
    true
}

fn default_idle_minutes() -> u16 {
    15
}

fn default_retention_max_count() -> Option<u32> {
    Some(10)
}

fn default_retention_max_days() -> Option<u32> {
    Some(30)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerProfile {
    pub id: String,
    pub name: String,
    pub server_type: ServerType,
    pub minecraft_version: String,
    pub java_path: Option<String>,
    pub min_ram_mb: u32,
    pub max_ram_mb: u32,
    pub jvm_flags: String,
    pub server_dir: String,
    pub jar_file: String,
    pub port: u16,
    pub eula_accepted: bool,
    pub autostart: bool,
    #[serde(default)]
    pub group_id: Option<String>,
    #[serde(default)]
    pub group_name: Option<String>,
    #[serde(default)]
    pub stack_role: Option<String>,
    #[serde(default = "default_true")]
    pub auto_restart: bool,
    #[serde(default)]
    pub auto_sleep_enabled: bool,
    #[serde(default = "default_idle_minutes")]
    pub auto_sleep_idle_minutes: u16,
    #[serde(default)]
    pub sleep_motd: Option<String>,
    #[serde(default = "default_retention_max_count")]
    pub backup_retention_max_count: Option<u32>,
    #[serde(default = "default_retention_max_days")]
    pub backup_retention_max_days: Option<u32>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateServerRequest {
    pub name: String,
    pub server_type: ServerType,
    pub minecraft_version: String,
    pub java_path: Option<String>,
    pub min_ram_mb: Option<u32>,
    pub max_ram_mb: Option<u32>,
    pub jvm_flags: Option<String>,
    pub port: Option<u16>,
    pub accept_eula: bool,
    pub online_mode: Option<bool>,
    #[serde(default)]
    pub group_id: Option<String>,
    #[serde(default)]
    pub group_name: Option<String>,
    #[serde(default)]
    pub stack_role: Option<String>,
    #[serde(default)]
    pub enable_bedrock_crossplay: Option<bool>,
    #[serde(default)]
    pub autostart: Option<bool>,
    // Import options
    pub import_mode: Option<String>, // "fresh" | "zip" | "directory"
    pub import_zip_path: Option<String>,
    pub existing_dir_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JavaRuntime {
    pub path: String,
    pub major_version: u32,
    pub version_str: String,
    pub vendor: String,
    pub is_valid: bool,
    pub is_recommended: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JdkDownloadProgress {
    pub major_version: u32,
    pub step: String,
    pub percent: f32,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerConfigItem {
    pub key: String,
    pub value: String,
    pub default_value: Option<String>,
    pub data_type: String, // "string", "number", "boolean", "select"
    pub category: String,  // "General", "Gameplay", "World", "Network", "Security", "Advanced"
    pub description: String,
    pub restart_required: bool,
    pub allowed_values: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConfigDiff {
    pub key: String,
    pub old_value: String,
    pub new_value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtensionItem {
    pub file_name: String,
    pub name: String,
    pub version: Option<String>,
    pub extension_type: String, // "plugin" or "mod"
    pub enabled: bool,
    pub file_size_bytes: u64,
    pub modified_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupRecord {
    pub id: String,
    pub server_id: String,
    pub file_name: String,
    pub file_size_bytes: u64,
    pub created_at: i64,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OperationRecord {
    pub id: String,
    pub server_id: Option<String>,
    pub operation_type: String,
    pub details: String,
    pub success: bool,
    pub timestamp: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiProviderConfig {
    pub provider: String, // "openai", "gemini", "anthropic", "ollama", "openrouter", "custom"
    pub api_key: String,
    pub model: String,
    pub base_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiChatMessage {
    pub role: String, // "system", "user", "assistant", "tool"
    pub content: String,
    pub tool_calls: Option<Vec<McpToolCall>>,
    pub tool_call_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpToolCall {
    pub id: String,
    pub name: String,
    pub arguments: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpToolResult {
    pub tool_call_id: String,
    pub name: String,
    pub success: bool,
    pub output: serde_json::Value,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiChatEvent {
    pub event_type: String, // "thought" | "tool_call" | "tool_result" | "message" | "done" | "error"
    pub content: Option<String>,
    pub tool_name: Option<String>,
    pub tool_call_id: Option<String>,
    pub step_description: Option<String>,
    pub is_final: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "state", content = "data", rename_all = "snake_case")]
pub enum PortalTunnelState {
    Stopped,
    Starting,
    Connecting,
    Ready {
        public_address: String,
        relay_url: Option<String>,
    },
    Connected {
        public_address: String,
        local_port: u16,
        relay_url: Option<String>,
        last_verified_at: i64,
    },
    Stopping,
    Error {
        stage: String,
        message: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortalServerStatus {
    pub server_id: String,
    pub status: PortalTunnelState,
    pub local_port: u16,
    pub public_address: Option<String>,
    pub relay_url: Option<String>,
    pub is_running: bool,
    pub is_verified: bool,
    pub last_verified_at: Option<i64>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingCommandApproval {
    pub id: String,
    pub server_id: String,
    pub server_name: String,
    pub command: String,
    #[serde(default)]
    pub command_hash: String,
    pub explanation: String,
    pub impact: String,
    pub created_at: i64,
    pub expires_at: i64,
}

// -----------------------------------------------------------------------------
// Modpack Server Creation & Installation Models
// -----------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModpackProject {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub author: String,
    pub icon_url: Option<String>,
    pub downloads: u64,
    pub follows: u64,
    pub categories: Vec<String>,
    pub loaders: Vec<String>,
    pub game_versions: Vec<String>,
    pub latest_version: Option<String>,
    pub provider: String, // "modrinth" or "curseforge"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModpackSearchResponse {
    pub hits: Vec<ModpackProject>,
    pub total_hits: u64,
    pub offset: u32,
    pub limit: u32,
    pub provider: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModpackVersionFile {
    pub url: String,
    pub filename: String,
    pub primary: bool,
    pub size: u64,
    pub hashes: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModpackVersionInfo {
    pub id: String,
    pub name: String,
    pub version_number: String,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub date_published: String,
    pub download_url: String,
    pub filename: String,
    pub file_size: u64,
    pub files: Vec<ModpackVersionFile>,
    pub changelog: Option<String>,
    pub server_pack_available: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallModpackRequest {
    pub install_id: String,
    pub name: String,
    pub provider: String,
    pub project_id: String,
    pub version_id: String,
    pub download_url: String,
    pub port: Option<u16>,
    pub min_ram_mb: Option<u32>,
    pub max_ram_mb: Option<u32>,
    pub accept_eula: bool,
    pub java_path: Option<String>,
    pub jvm_flags: Option<String>,
    pub custom_dir: Option<String>,
    pub curseforge_api_key: Option<String>,
    pub local_archive_path: Option<String>,
    pub online_mode: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModpackInstallProgress {
    pub install_id: String,
    pub step: String,
    pub progress_percent: f32,
    pub details: String,
    pub current_file: Option<String>,
    pub files_completed: u32,
    pub total_files: u32,
    pub bytes_downloaded: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthIndex {
    #[serde(rename = "formatVersion")]
    pub format_version: u32,
    pub game: String,
    #[serde(rename = "versionId")]
    pub version_id: String,
    pub name: String,
    pub summary: Option<String>,
    pub files: Vec<ModrinthIndexFile>,
    pub dependencies: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthIndexFile {
    pub path: String,
    pub hashes: std::collections::HashMap<String, String>,
    #[serde(default)]
    pub env: Option<ModrinthFileEnv>,
    pub downloads: Vec<String>,
    #[serde(rename = "fileSize")]
    pub file_size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ModrinthFileEnv {
    #[serde(default)]
    pub client: Option<String>, // "required", "optional", "unsupported"
    #[serde(default)]
    pub server: Option<String>, // "required", "optional", "unsupported"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurseForgeManifest {
    pub minecraft: CurseForgeMinecraftInfo,
    #[serde(rename = "manifestType")]
    pub manifest_type: String,
    #[serde(rename = "manifestVersion")]
    pub manifest_version: u32,
    pub name: String,
    pub version: String,
    pub author: String,
    #[serde(default)]
    pub files: Vec<CurseForgeFileRef>,
    pub overrides: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurseForgeMinecraftInfo {
    pub version: String,
    #[serde(rename = "modLoaders", default)]
    pub mod_loaders: Vec<CurseForgeModLoaderInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurseForgeModLoaderInfo {
    pub id: String,
    pub primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurseForgeFileRef {
    #[serde(rename = "projectID")]
    pub project_id: u32,
    #[serde(rename = "fileID")]
    pub file_id: u32,
    pub required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhitelistPlayer {
    pub uuid: Option<String>,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpPlayer {
    pub uuid: Option<String>,
    pub name: String,
    pub level: Option<u8>,
    pub bypasses_player_limit: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BannedPlayer {
    pub uuid: Option<String>,
    pub name: String,
    pub created: Option<String>,
    pub source: Option<String>,
    pub expires: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BannedIp {
    pub ip: String,
    pub created: Option<String>,
    pub source: Option<String>,
    pub expires: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnownPlayer {
    pub name: String,
    pub uuid: Option<String>,
    pub is_online: bool,
    pub is_op: bool,
    pub op_level: Option<u8>,
    pub is_whitelisted: bool,
    pub is_banned: bool,
    pub ban_reason: Option<String>,
    pub last_seen: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerPlayerData {
    pub players: Vec<KnownPlayer>,
    pub whitelist: Vec<WhitelistPlayer>,
    pub ops: Vec<OpPlayer>,
    pub banned_players: Vec<BannedPlayer>,
    pub banned_ips: Vec<BannedIp>,
    pub whitelist_enabled: bool,
    pub is_server_running: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorldDetails {
    pub level_name: String,
    pub level_seed: Option<String>,
    pub total_size_mb: f64,
    pub overworld_size_mb: f64,
    pub nether_size_mb: f64,
    pub end_size_mb: f64,
    pub nether_exists: bool,
    pub end_exists: bool,
    pub is_server_running: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    pub name: String,
    pub relative_path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub modified_ms: u64,
    pub extension: Option<String>,
}

// -----------------------------------------------------------------------------
// Phase 1: Crash Watchdog, AI Triage & Cron-Style Task Chains
// -----------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerCrashEvent {
    pub server_id: String,
    pub server_name: String,
    pub exit_code: Option<i32>,
    pub timestamp: i64,
    pub log_excerpt: String,
    pub crash_report_name: Option<String>,
    pub crash_report_excerpt: Option<String>,
    pub crashes_in_window: usize,
    pub loop_guard_tripped: bool,
    pub auto_restarting: bool,
    pub suspected_mod_jar: Option<String>,
    pub suspected_config_key: Option<String>,
    pub summary: String,
    pub recommended_action: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrashTriageResult {
    pub server_id: String,
    pub server_name: String,
    pub timestamp: i64,
    pub diagnosis: String,
    pub suspected_mod_jar: Option<String>,
    pub suspected_config_key: Option<String>,
    pub recommended_action: Option<String>,
    pub is_ai_generated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TaskChainStep {
    SendCommand { command: String },
    Delay { seconds: u64 },
    StopServer,
    CreateBackup { description: Option<String> },
    StartServer,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskChain {
    pub id: String,
    pub server_id: String,
    pub name: String,
    pub cron_expr: String,
    pub enabled: bool,
    pub steps: Vec<TaskChainStep>,
    pub last_run_at: Option<i64>,
    pub last_status: Option<String>,
    pub last_error: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateTaskChainRequest {
    pub server_id: String,
    pub name: String,
    pub cron_expr: String,
    pub enabled: bool,
    pub steps: Vec<TaskChainStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskChainExecutionEvent {
    pub chain_id: String,
    pub server_id: String,
    pub chain_name: String,
    pub step_index: usize,
    pub total_steps: usize,
    pub status: String, // "running" | "success" | "failed" | "cancelled"
    pub message: String,
    pub timestamp: i64,
}

// -----------------------------------------------------------------------------
// Phase 2: Auto-Sleep / Wake-on-Join & Live Telemetry
// -----------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerTelemetryPoint {
    pub server_id: String,
    pub timestamp_ms: i64,
    pub memory_used_mb: f64,
    pub memory_allocated_mb: u32,
    pub cpu_percent: f32,
    pub tps: Option<f32>,
    pub mspt: Option<f32>,
    pub online_players: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemMemoryInfo {
    pub total_ram_mb: u64,
    pub available_ram_mb: u64,
    pub used_ram_mb: u64,
    pub cpu_cores: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SleepWakeEvent {
    pub server_id: String,
    pub server_name: String,
    pub event_type: String, // "sleeping" | "waking" | "wake_failed"
    pub trigger_player: Option<String>,
    pub port: u16,
    pub timestamp: i64,
}

// -----------------------------------------------------------------------------
// Phase 3: Embedded Axum LAN Web Dashboard & Proxy Stack Orchestration
// -----------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
pub enum WebRole {
    Viewer,
    Operator,
    Admin,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebUserPublic {
    pub id: String,
    pub username: String,
    pub role: WebRole,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebDashboardConfig {
    pub enabled: bool,
    pub bind_host: String, // "127.0.0.1" | "0.0.0.0"
    pub port: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebDashboardStatus {
    pub enabled: bool,
    pub running: bool,
    pub bind_host: String,
    pub port: u16,
    pub urls: Vec<String>,
    pub user_count: usize,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WsEventEnvelope {
    pub event: String,
    pub payload: serde_json::Value,
}

// -----------------------------------------------------------------------------
// Final Polish: Headless Tray Service, Backup Retention & GeyserMC Crossplay
// -----------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TrayCloseBehavior {
    TrayWhenActive,
    AlwaysTray,
    Ask,
}

impl Default for TrayCloseBehavior {
    fn default() -> Self {
        Self::TrayWhenActive
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackgroundServiceConfig {
    pub close_behavior: TrayCloseBehavior,
    pub start_minimized: bool,
    #[serde(default)]
    pub launch_at_login: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackgroundServiceStatus {
    pub close_behavior: TrayCloseBehavior,
    pub start_minimized: bool,
    pub launch_at_login: bool,
    pub launch_at_login_supported: bool,
    pub tray_supported: bool,
    pub active_servers_count: usize,
    pub active_sleepers_count: usize,
    pub active_tunnels_count: usize,
    pub web_dashboard_running: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PruneBackupsResult {
    pub deleted_count: usize,
    pub freed_bytes: u64,
    pub deleted_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeyserCrossplayStatus {
    pub supported: bool,
    pub support_note: String,
    pub platform_label: String,
    pub extension_folder: String,
    pub installed: bool,
    pub enabled: bool,
    pub geyser_installed: bool,
    pub floodgate_installed: bool,
    pub geyser_file: Option<String>,
    pub floodgate_file: Option<String>,
    pub bedrock_udp_port: u16,
    pub requires_restart: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_server_type_deserialization_variants() {
        // Test that both "neoforge" and "neo_forge" deserialize to ServerType::NeoForge
        let nf1: ServerType = serde_json::from_str(r#""neoforge""#).expect("Should parse 'neoforge'");
        assert_eq!(nf1, ServerType::NeoForge);

        let nf2: ServerType = serde_json::from_str(r#""neo_forge""#).expect("Should parse 'neo_forge'");
        assert_eq!(nf2, ServerType::NeoForge);

        let forge: ServerType = serde_json::from_str(r#""forge""#).expect("Should parse 'forge'");
        assert_eq!(forge, ServerType::Forge);

        let fabric: ServerType = serde_json::from_str(r#""fabric""#).expect("Should parse 'fabric'");
        assert_eq!(fabric, ServerType::Fabric);

        let paper: ServerType = serde_json::from_str(r#""paper""#).expect("Should parse 'paper'");
        assert_eq!(paper, ServerType::Paper);

        let purpur: ServerType = serde_json::from_str(r#""purpur""#).expect("Should parse 'purpur'");
        assert_eq!(purpur, ServerType::Purpur);

        let vanilla: ServerType = serde_json::from_str(r#""vanilla""#).expect("Should parse 'vanilla'");
        assert_eq!(vanilla, ServerType::Vanilla);

        let quilt: ServerType = serde_json::from_str(r#""quilt""#).expect("Should parse 'quilt'");
        assert_eq!(quilt, ServerType::Quilt);

        let velocity: ServerType =
            serde_json::from_str(r#""velocity""#).expect("Should parse 'velocity'");
        assert_eq!(velocity, ServerType::Velocity);

        let bungee: ServerType =
            serde_json::from_str(r#""bungeecord""#).expect("Should parse 'bungeecord'");
        assert_eq!(bungee, ServerType::BungeeCord);
    }

    #[test]
    fn test_task_chain_step_serde() {
        let steps = vec![
            TaskChainStep::SendCommand {
                command: "/say Restarting...".to_string(),
            },
            TaskChainStep::Delay { seconds: 60 },
            TaskChainStep::SendCommand {
                command: "/save-all".to_string(),
            },
            TaskChainStep::StopServer,
            TaskChainStep::CreateBackup {
                description: Some("Scheduled nightly backup".to_string()),
            },
            TaskChainStep::StartServer,
        ];
        let json = serde_json::to_string(&steps).unwrap();
        let parsed: Vec<TaskChainStep> = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, steps);
    }

    #[test]
    fn test_web_role_hierarchy() {
        assert!(WebRole::Admin > WebRole::Operator);
        assert!(WebRole::Operator > WebRole::Viewer);
    }
}
