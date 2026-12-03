use std::cmp::Ordering;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering as AtomicOrdering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Result, anyhow};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use crate::portal_manager::ensure_executable_permissions;
use crate::security::SecurityPolicy;

pub const CURRENT_APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const GITHUB_REPO_OWNER: &str = "Hanishuchiha";
pub const GITHUB_REPO_NAME: &str = "mcset";
const MAX_UPDATE_BYTES: u64 = 512 * 1024 * 1024; // 512 MB safety cap

pub fn github_latest_release_url() -> String {
    format!(
        "https://api.github.com/repos/{}/{}/releases/latest",
        GITHUB_REPO_OWNER, GITHUB_REPO_NAME
    )
}

pub fn github_releases_list_url() -> String {
    format!(
        "https://api.github.com/repos/{}/{}/releases?per_page=10",
        GITHUB_REPO_OWNER, GITHUB_REPO_NAME
    )
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SemVer {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
    pub pre: Option<String>,
}

impl SemVer {
    pub fn parse(raw: &str) -> Result<Self> {
        let trimmed = raw.trim().trim_start_matches(['v', 'V']);
        if trimmed.is_empty() {
            return Err(anyhow!("Empty version string"));
        }
        let no_build = trimmed.split('+').next().unwrap_or(trimmed);
        let (core, pre) = match no_build.split_once('-') {
            Some((c, p)) if !p.is_empty() => (c, Some(p.to_string())),
            Some((c, _)) => (c, None),
            None => (no_build, None),
        };

        let parts: Vec<&str> = core.split('.').collect();
        if parts.is_empty() || parts.len() > 3 {
            return Err(anyhow!("Invalid semantic version format: '{}'", raw));
        }

        let major = parts[0]
            .parse::<u64>()
            .map_err(|_| anyhow!("Invalid major version in '{}'", raw))?;
        let minor = if parts.len() >= 2 {
            parts[1]
                .parse::<u64>()
                .map_err(|_| anyhow!("Invalid minor version in '{}'", raw))?
        } else {
            0
        };
        let patch = if parts.len() >= 3 {
            parts[2]
                .parse::<u64>()
                .map_err(|_| anyhow!("Invalid patch version in '{}'", raw))?
        } else {
            0
        };

        Ok(Self {
            major,
            minor,
            patch,
            pre,
        })
    }
}

impl Ord for SemVer {
    fn cmp(&self, other: &Self) -> Ordering {
        match self.major.cmp(&other.major) {
            Ordering::Equal => {}
            ord => return ord,
        }
        match self.minor.cmp(&other.minor) {
            Ordering::Equal => {}
            ord => return ord,
        }
        match self.patch.cmp(&other.patch) {
            Ordering::Equal => {}
            ord => return ord,
        }

        match (&self.pre, &other.pre) {
            (None, None) => Ordering::Equal,
            (None, Some(_)) => Ordering::Greater, // stable > prerelease
            (Some(_), None) => Ordering::Less,
            (Some(a), Some(b)) => {
                let a_parts: Vec<&str> = a.split('.').collect();
                let b_parts: Vec<&str> = b.split('.').collect();
                for (ap, bp) in a_parts.iter().zip(b_parts.iter()) {
                    let ord = match (ap.parse::<u64>(), bp.parse::<u64>()) {
                        (Ok(an), Ok(bn)) => an.cmp(&bn),
                        _ => ap.cmp(bp),
                    };
                    if ord != Ordering::Equal {
                        return ord;
                    }
                }
                a_parts.len().cmp(&b_parts.len())
            }
        }
    }
}

impl PartialOrd for SemVer {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AppInstallKind {
    WindowsInstaller,
    WindowsPortable,
    MacosBundle,
    LinuxAppimage,
    LinuxPackage,
}

impl AppInstallKind {
    pub fn display_label(&self) -> &'static str {
        match self {
            AppInstallKind::WindowsInstaller => "Installed Desktop App",
            AppInstallKind::WindowsPortable => "Portable Executable",
            AppInstallKind::MacosBundle => "macOS App Bundle",
            AppInstallKind::LinuxAppimage => "Linux AppImage",
            AppInstallKind::LinuxPackage => "Linux Package",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UpdatePackageKind {
    WindowsSetupExe,
    WindowsMsi,
    WindowsPortableExe,
    MacosDmg,
    MacosAppArchive,
    LinuxAppimage,
    LinuxDeb,
    LinuxRpm,
}

impl UpdatePackageKind {
    pub fn display_label(&self) -> &'static str {
        match self {
            UpdatePackageKind::WindowsSetupExe => "Windows Setup Installer (.exe)",
            UpdatePackageKind::WindowsMsi => "Windows MSI Installer (.msi)",
            UpdatePackageKind::WindowsPortableExe => "Windows Portable (.exe)",
            UpdatePackageKind::MacosDmg => "macOS Disk Image (.dmg)",
            UpdatePackageKind::MacosAppArchive => "macOS App Archive (.app.tar.gz)",
            UpdatePackageKind::LinuxAppimage => "Linux AppImage (.AppImage)",
            UpdatePackageKind::LinuxDeb => "Debian / Ubuntu Package (.deb)",
            UpdatePackageKind::LinuxRpm => "Fedora / RedHat Package (.rpm)",
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GitHubReleaseAsset {
    pub name: String,
    pub size: u64,
    pub browser_download_url: String,
    #[serde(default)]
    pub digest: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GitHubReleasePayload {
    pub tag_name: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    pub html_url: String,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    pub assets: Vec<GitHubReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUpdateAsset {
    pub name: String,
    pub download_url: String,
    pub size_bytes: u64,
    pub package_kind: UpdatePackageKind,
    pub package_label: String,
    pub sha256_digest: Option<String>,
    pub checksum_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub release_name: String,
    pub release_notes: String,
    pub release_url: String,
    pub published_at: Option<String>,
    pub update_available: bool,
    pub install_kind: AppInstallKind,
    pub install_kind_label: String,
    pub asset: Option<AppUpdateAsset>,
    pub downloaded_path: Option<String>,
    pub verified_sha256: bool,
    pub status_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUpdateProgress {
    pub version: String,
    pub step: String,
    pub percent: u32,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUpdateDownloadResult {
    pub version: String,
    pub file_path: String,
    pub size_bytes: u64,
    pub verified_sha256: bool,
    pub computed_sha256: String,
    pub package_kind: UpdatePackageKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUpdateInstallResult {
    pub launched: bool,
    pub will_exit_app: bool,
    pub action: String,
    pub message: String,
    pub staged_path: String,
}

/// Detects whether the current app is running as an installed app, portable exe, AppImage, etc.
pub fn detect_install_kind_for(
    os: &str,
    exe_path: Option<&Path>,
    appimage_env: Option<&str>,
) -> AppInstallKind {
    match os {
        "windows" => {
            if let Some(exe) = exe_path {
                if let Some(parent) = exe.parent() {
                    if parent.join("uninstall.exe").is_file()
                        || parent.join("Uninstall.exe").is_file()
                    {
                        return AppInstallKind::WindowsInstaller;
                    }
                }
                let lower = exe.to_string_lossy().to_ascii_lowercase();
                if lower.contains(r"\program files\")
                    || lower.contains(r"\program files (x86)\")
                    || lower.contains(r"\appdata\local\mcset\")
                    || lower.contains(r"\appdata\local\programs\mcset\")
                {
                    return AppInstallKind::WindowsInstaller;
                }
            }
            AppInstallKind::WindowsPortable
        }
        "macos" => AppInstallKind::MacosBundle,
        "linux" => {
            if appimage_env.is_some_and(|v| !v.trim().is_empty()) {
                AppInstallKind::LinuxAppimage
            } else {
                AppInstallKind::LinuxPackage
            }
        }
        _ => AppInstallKind::LinuxPackage,
    }
}

pub fn current_install_kind() -> AppInstallKind {
    let exe = std::env::current_exe().ok();
    let appimage = std::env::var("APPIMAGE").ok();
    detect_install_kind_for(std::env::consts::OS, exe.as_deref(), appimage.as_deref())
}

fn detect_linux_pkg_hint() -> Option<&'static str> {
    #[cfg(target_os = "linux")]
    {
        if Path::new("/etc/debian_version").exists() {
            return Some("deb");
        }
        if Path::new("/etc/fedora-release").exists() || Path::new("/etc/redhat-release").exists() {
            return Some("rpm");
        }
    }
    None
}

/// Normalizes a SHA-256 string (with optional `sha256:` prefix) into lowercase 64-hex string.
pub fn parse_sha256_digest(raw: &str) -> Option<String> {
    let cleaned = raw
        .trim()
        .strip_prefix("sha256:")
        .or_else(|| raw.trim().strip_prefix("SHA256:"))
        .unwrap_or(raw.trim());
    let token = cleaned.split_whitespace().next().unwrap_or("");
    if token.len() == 64 && token.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(token.to_ascii_lowercase())
    } else {
        None
    }
}

/// Extracts SHA-256 checksum for `asset_name` from a `checksums.txt` or `.sha256` payload.
pub fn extract_sha256_from_checksum_text(content: &str, asset_name: &str) -> Option<String> {
    let lines: Vec<&str> = content.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    // Single-hash `.sha256` file without filenames or matching filename
    if lines.len() == 1 {
        let parts: Vec<&str> = lines[0].split_whitespace().collect();
        if let Some(hash) = parts.first().and_then(|p| parse_sha256_digest(p)) {
            if parts.len() == 1 || parts.last().is_some_and(|n| n.ends_with(asset_name)) {
                return Some(hash);
            }
        }
    }

    for line in lines {
        let mut parts = line.split_whitespace();
        let Some(first) = parts.next() else { continue };
        let Some(hash) = parse_sha256_digest(first) else { continue };
        if let Some(file_part) = parts.last() {
            let trimmed_name = file_part.trim_start_matches('*');
            if trimmed_name == asset_name || trimmed_name.ends_with(&format!("/{}", asset_name)) {
                return Some(hash);
            }
        }
    }
    None
}

fn asset_matches_arch(lower_name: &str, arch: &str) -> bool {
    let is_arm = lower_name.contains("arm64") || lower_name.contains("aarch64");
    let is_x64 = lower_name.contains("x64")
        || lower_name.contains("x86_64")
        || lower_name.contains("amd64");

    match arch {
        "x86_64" => {
            if is_arm {
                return false;
            }
            is_x64 || lower_name == "mcset.exe"
        }
        "aarch64" => {
            if is_x64 {
                return false;
            }
            is_arm || lower_name.contains("universal")
        }
        _ => false,
    }
}

fn is_ignored_asset(lower_name: &str) -> bool {
    lower_name.ends_with(".sha256")
        || lower_name.ends_with(".sig")
        || lower_name.ends_with(".asc")
        || lower_name.ends_with(".txt")
        || lower_name.ends_with(".json")
        || lower_name.contains("source")
        || lower_name.ends_with(".nsis.zip")
}

/// Selects the highest-priority compatible release asset for `(os, arch, install_kind)`.
pub fn select_release_asset(
    assets: &[GitHubReleaseAsset],
    os: &str,
    arch: &str,
    install_kind: AppInstallKind,
    linux_pkg_hint: Option<&str>,
) -> Option<AppUpdateAsset> {
    let find_checksum_url = |asset_name: &str| -> Option<String> {
        let sidecar_name = format!("{}.sha256", asset_name).to_ascii_lowercase();
        assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase() == sidecar_name)
            .or_else(|| {
                assets.iter().find(|a| {
                    let ln = a.name.to_ascii_lowercase();
                    ln == "checksums.txt" || ln == "sha256sums" || ln == "sha256sums.txt"
                })
            })
            .filter(|a| SecurityPolicy::validate_download_url(&a.browser_download_url).is_ok())
            .map(|a| a.browser_download_url.clone())
    };

    let mut ranked: Vec<(u8, &GitHubReleaseAsset, UpdatePackageKind)> = Vec::new();

    for asset in assets {
        let lower = asset.name.to_ascii_lowercase();
        if is_ignored_asset(&lower) {
            continue;
        }
        if SecurityPolicy::validate_download_url(&asset.browser_download_url).is_err() {
            continue;
        }
        if !asset_matches_arch(&lower, arch) {
            continue;
        }

        match os {
            "windows" => {
                let kind_rank = if lower.ends_with("-setup.exe")
                    || (lower.ends_with(".exe") && lower.contains("setup"))
                {
                    let rank = if install_kind == AppInstallKind::WindowsPortable {
                        1
                    } else {
                        0
                    };
                    Some((rank, UpdatePackageKind::WindowsSetupExe))
                } else if lower.ends_with(".msi") {
                    let rank = if install_kind == AppInstallKind::WindowsPortable {
                        2
                    } else {
                        1
                    };
                    Some((rank, UpdatePackageKind::WindowsMsi))
                } else if lower == "mcset.exe"
                    || (lower.ends_with(".exe") && !lower.contains("uninstall"))
                {
                    let rank = if install_kind == AppInstallKind::WindowsPortable {
                        0
                    } else {
                        2
                    };
                    Some((rank, UpdatePackageKind::WindowsPortableExe))
                } else {
                    None
                };

                if let Some((rank, kind)) = kind_rank {
                    ranked.push((rank, asset, kind));
                }
            }
            "macos" => {
                if lower.ends_with(".dmg") {
                    ranked.push((0, asset, UpdatePackageKind::MacosDmg));
                } else if lower.ends_with(".app.tar.gz") {
                    ranked.push((1, asset, UpdatePackageKind::MacosAppArchive));
                }
            }
            "linux" => {
                let kind_rank = if lower.ends_with(".appimage") {
                    let rank = if install_kind == AppInstallKind::LinuxAppimage {
                        0
                    } else if linux_pkg_hint.is_none() {
                        0
                    } else {
                        1
                    };
                    Some((rank, UpdatePackageKind::LinuxAppimage))
                } else if lower.ends_with(".deb") {
                    let rank = if install_kind == AppInstallKind::LinuxAppimage {
                        1
                    } else if linux_pkg_hint == Some("deb") {
                        0
                    } else {
                        2
                    };
                    Some((rank, UpdatePackageKind::LinuxDeb))
                } else if lower.ends_with(".rpm") {
                    let rank = if install_kind == AppInstallKind::LinuxAppimage {
                        2
                    } else if linux_pkg_hint == Some("rpm") {
                        0
                    } else {
                        3
                    };
                    Some((rank, UpdatePackageKind::LinuxRpm))
                } else {
                    None
                };

                if let Some((rank, kind)) = kind_rank {
                    ranked.push((rank, asset, kind));
                }
            }
            _ => {}
        }
    }

    ranked.sort_by_key(|(rank, _, _)| *rank);
    ranked.into_iter().next().map(|(_, asset, package_kind)| {
        let sha256_digest = asset
            .digest
            .as_deref()
            .and_then(parse_sha256_digest);
        let checksum_url = find_checksum_url(&asset.name);
        AppUpdateAsset {
            name: asset.name.clone(),
            download_url: asset.browser_download_url.clone(),
            size_bytes: asset.size,
            package_label: package_kind.display_label().to_string(),
            package_kind,
            sha256_digest,
            checksum_url,
        }
    })
}

fn sanitize_update_filename(name: &str) -> Result<String> {
    let trimmed = name.trim();
    SecurityPolicy::validate_file_name(trimmed)?;
    if trimmed.is_empty() {
        return Err(anyhow!("Update asset filename cannot be empty"));
    }
    Ok(trimmed.to_string())
}

fn sanitize_version_dir(version: &str) -> String {
    let clean: String = version
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if clean.is_empty() || clean == "." || clean == ".." {
        "latest".to_string()
    } else {
        clean
    }
}

fn compute_file_sha256(path: &Path) -> Result<String> {
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 65536];
    loop {
        let count = file.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn validate_redirect_url(url: &reqwest::Url) -> Result<()> {
    if url.scheme() != "https" {
        return Err(anyhow!("Redirected update URL is not HTTPS: {}", url));
    }
    SecurityPolicy::validate_download_url(url.as_str())
}

fn build_update_http_client() -> Result<reqwest::Client> {
    let redirect_policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 5 {
            attempt.error("Too many redirects while downloading update")
        } else if let Err(e) = validate_redirect_url(attempt.url()) {
            attempt.error(e)
        } else {
            attempt.follow()
        }
    });

    reqwest::Client::builder()
        .user_agent(format!("MCSet/{}", CURRENT_APP_VERSION))
        .timeout(Duration::from_secs(300))
        .connect_timeout(Duration::from_secs(15))
        .redirect(redirect_policy)
        .build()
        .map_err(|e| anyhow!("Failed to initialize updater HTTP client: {}", e))
}

#[derive(Clone)]
pub struct AppUpdaterManager {
    data_dir: PathBuf,
    cancel_flag: Arc<AtomicBool>,
    is_downloading: Arc<Mutex<bool>>,
}

impl AppUpdaterManager {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            cancel_flag: Arc::new(AtomicBool::new(false)),
            is_downloading: Arc::new(Mutex::new(false)),
        }
    }

    pub fn updates_root(&self) -> PathBuf {
        self.data_dir.join("updates")
    }

    pub fn cancel_download(&self) {
        self.cancel_flag.store(true, AtomicOrdering::SeqCst);
    }

    pub fn cached_asset_path(&self, version: &str, filename: &str) -> Result<PathBuf> {
        let safe_name = sanitize_update_filename(filename)?;
        let version_dir = sanitize_version_dir(version);
        Ok(self.updates_root().join(version_dir).join(safe_name))
    }

    /// Evaluates a fetched `GitHubReleasePayload` against current runtime version/platform.
    pub fn evaluate_release_payload(
        &self,
        release: &GitHubReleasePayload,
    ) -> Result<AppUpdateInfo> {
        let current = SemVer::parse(CURRENT_APP_VERSION)?;
        let latest = SemVer::parse(&release.tag_name)?;
        let update_available = latest > current;
        let install_kind = current_install_kind();
        let asset = select_release_asset(
            &release.assets,
            std::env::consts::OS,
            std::env::consts::ARCH,
            install_kind,
            detect_linux_pkg_hint(),
        );

        let mut downloaded_path = None;
        let mut verified_sha256 = false;
        if let Some(ref sel) = asset {
            if let Ok(candidate) = self.cached_asset_path(&release.tag_name, &sel.name) {
                if candidate.is_file() {
                    if let Some(ref expected) = sel.sha256_digest {
                        if let Ok(actual) = compute_file_sha256(&candidate) {
                            if actual.eq_ignore_ascii_case(expected) {
                                downloaded_path = Some(candidate.to_string_lossy().to_string());
                                verified_sha256 = true;
                            }
                        }
                    } else if sel.size_bytes == 0
                        || fs::metadata(&candidate)
                            .map(|m| m.len() == sel.size_bytes)
                            .unwrap_or(false)
                    {
                        downloaded_path = Some(candidate.to_string_lossy().to_string());
                    }
                }
            }
        }

        let latest_norm = release.tag_name.trim().trim_start_matches(['v', 'V']);
        Ok(AppUpdateInfo {
            current_version: format!("v{}", CURRENT_APP_VERSION),
            latest_version: format!("v{}", latest_norm),
            release_name: release
                .name
                .clone()
                .filter(|n| !n.trim().is_empty())
                .unwrap_or_else(|| format!("MCSet v{}", latest_norm)),
            release_notes: release.body.clone().unwrap_or_default(),
            release_url: release.html_url.clone(),
            published_at: release.published_at.clone(),
            update_available,
            install_kind,
            install_kind_label: install_kind.display_label().to_string(),
            asset,
            downloaded_path,
            verified_sha256,
            status_note: None,
        })
    }

    /// Queries GitHub Releases for the latest stable MCSet release.
    pub async fn check_for_update(&self) -> Result<AppUpdateInfo> {
        let client = build_update_http_client()?;
        let latest_url = github_latest_release_url();

        let resp = client
            .get(&latest_url)
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
            .map_err(|e| anyhow!("Unable to reach GitHub Releases: {}", e))?;

        let status = resp.status();
        let release_opt: Option<GitHubReleasePayload> = if status.is_success() {
            Some(
                resp.json::<GitHubReleasePayload>()
                    .await
                    .map_err(|e| anyhow!("Invalid GitHub release payload: {}", e))?,
            )
        } else if status.as_u16() == 404 {
            // Check releases list as fallback (or return clean empty state if repo has no releases yet)
            let list_resp = client
                .get(github_releases_list_url())
                .header("Accept", "application/vnd.github+json")
                .send()
                .await
                .map_err(|e| anyhow!("Unable to reach GitHub Releases: {}", e))?;
            if list_resp.status().is_success() {
                let list = list_resp
                    .json::<Vec<GitHubReleasePayload>>()
                    .await
                    .unwrap_or_default();
                list.into_iter().find(|r| !r.draft && !r.prerelease)
            } else if list_resp.status().as_u16() == 404 {
                None
            } else {
                return Err(anyhow!(
                    "GitHub Releases returned HTTP {}",
                    list_resp.status()
                ));
            }
        } else {
            return Err(anyhow!("GitHub Releases returned HTTP {}", status));
        };

        let Some(release) = release_opt else {
            let install_kind = current_install_kind();
            return Ok(AppUpdateInfo {
                current_version: format!("v{}", CURRENT_APP_VERSION),
                latest_version: format!("v{}", CURRENT_APP_VERSION),
                release_name: format!("MCSet v{}", CURRENT_APP_VERSION),
                release_notes: String::new(),
                release_url: format!(
                    "https://github.com/{}/{}/releases",
                    GITHUB_REPO_OWNER, GITHUB_REPO_NAME
                ),
                published_at: None,
                update_available: false,
                install_kind,
                install_kind_label: install_kind.display_label().to_string(),
                asset: None,
                downloaded_path: None,
                verified_sha256: false,
                status_note: Some(
                    "No published GitHub release was found yet (the repository may be private or have no public tags)."
                        .to_string(),
                ),
            });
        };

        self.evaluate_release_payload(&release)
    }

    async fn resolve_checksum_if_needed(
        &self,
        client: &reqwest::Client,
        asset: &AppUpdateAsset,
    ) -> Option<String> {
        if let Some(ref d) = asset.sha256_digest {
            return Some(d.clone());
        }
        let checksum_url = asset.checksum_url.as_ref()?;
        if SecurityPolicy::validate_download_url(checksum_url).is_err() {
            return None;
        }
        let resp = client.get(checksum_url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let text = resp.text().await.ok()?;
        extract_sha256_from_checksum_text(&text, &asset.name)
    }

    fn emit_progress(app: &AppHandle, progress: AppUpdateProgress) {
        let _ = app.emit("app-update-progress", &progress);
    }

    /// Downloads the update package into `<data_dir>/updates/<version>/` with progress events & SHA-256 verification.
    pub async fn download_update(
        &self,
        app: &AppHandle,
        version: &str,
        asset: &AppUpdateAsset,
    ) -> Result<AppUpdateDownloadResult> {
        SecurityPolicy::validate_download_url(&asset.download_url)?;
        let safe_name = sanitize_update_filename(&asset.name)?;
        let target_path = self.cached_asset_path(version, &safe_name)?;

        {
            let mut active = self.is_downloading.lock().unwrap();
            if *active {
                return Err(anyhow!("An update download is already in progress."));
            }
            *active = true;
        }
        self.cancel_flag.store(false, AtomicOrdering::SeqCst);

        struct DownloadGuard(Arc<Mutex<bool>>);
        impl Drop for DownloadGuard {
            fn drop(&mut self) {
                *self.0.lock().unwrap() = false;
            }
        }
        let _guard = DownloadGuard(self.is_downloading.clone());

        let updates_root = self.updates_root();
        let target_dir = target_path
            .parent()
            .ok_or_else(|| anyhow!("Invalid update target path"))?
            .to_path_buf();

        // Remove older staged update directories so disk usage stays bounded
        if updates_root.is_dir() {
            if let Ok(entries) = fs::read_dir(&updates_root) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_dir() && p != target_dir {
                        let _ = fs::remove_dir_all(&p);
                    }
                }
            }
        }
        fs::create_dir_all(&target_dir)?;

        let client = build_update_http_client()?;
        let expected_sha256 = self.resolve_checksum_if_needed(&client, asset).await;

        // Reuse already downloaded verified package if present
        if target_path.is_file() {
            if let Some(ref expected) = expected_sha256 {
                if let Ok(existing_hash) = compute_file_sha256(&target_path) {
                    if existing_hash.eq_ignore_ascii_case(expected) {
                        let meta = fs::metadata(&target_path)?;
                        Self::emit_progress(
                            app,
                            AppUpdateProgress {
                                version: version.to_string(),
                                step: "ready".to_string(),
                                percent: 100,
                                downloaded_bytes: meta.len(),
                                total_bytes: Some(meta.len()),
                                message: "Verified update package ready to install.".to_string(),
                            },
                        );
                        return Ok(AppUpdateDownloadResult {
                            version: version.to_string(),
                            file_path: target_path.to_string_lossy().to_string(),
                            size_bytes: meta.len(),
                            verified_sha256: true,
                            computed_sha256: existing_hash,
                            package_kind: asset.package_kind.clone(),
                        });
                    }
                }
            }
        }

        Self::emit_progress(
            app,
            AppUpdateProgress {
                version: version.to_string(),
                step: "downloading".to_string(),
                percent: 0,
                downloaded_bytes: 0,
                total_bytes: if asset.size_bytes > 0 {
                    Some(asset.size_bytes)
                } else {
                    None
                },
                message: format!("Connecting to GitHub to download {}...", safe_name),
            },
        );

        let resp = client
            .get(&asset.download_url)
            .send()
            .await
            .map_err(|e| anyhow!("Failed to download update: {}", e))?;

        if !resp.status().is_success() {
            return Err(anyhow!(
                "Update download failed with HTTP {}",
                resp.status()
            ));
        }

        let total_bytes = resp
            .content_length()
            .or(if asset.size_bytes > 0 {
                Some(asset.size_bytes)
            } else {
                None
            });

        if let Some(len) = total_bytes {
            if len > MAX_UPDATE_BYTES {
                return Err(anyhow!(
                    "Update payload ({} bytes) exceeds 512 MB safety ceiling.",
                    len
                ));
            }
        }

        let part_path = target_dir.join(format!("{}.{}.part", safe_name, uuid::Uuid::new_v4()));
        let mut part_file = fs::File::create(&part_path)?;
        let mut hasher = Sha256::new();
        let mut downloaded_bytes: u64 = 0;
        let mut last_reported_percent: u32 = 0;

        let mut stream = resp.bytes_stream();
        while let Some(chunk_res) = stream.next().await {
            if self.cancel_flag.load(AtomicOrdering::SeqCst) {
                drop(part_file);
                let _ = fs::remove_file(&part_path);
                Self::emit_progress(
                    app,
                    AppUpdateProgress {
                        version: version.to_string(),
                        step: "cancelled".to_string(),
                        percent: 0,
                        downloaded_bytes,
                        total_bytes,
                        message: "Update download cancelled.".to_string(),
                    },
                );
                return Err(anyhow!("Update download cancelled by user."));
            }

            let chunk = match chunk_res {
                Ok(c) => c,
                Err(e) => {
                    drop(part_file);
                    let _ = fs::remove_file(&part_path);
                    return Err(anyhow!("Network error during update download: {}", e));
                }
            };

            downloaded_bytes += chunk.len() as u64;
            if downloaded_bytes > MAX_UPDATE_BYTES {
                drop(part_file);
                let _ = fs::remove_file(&part_path);
                return Err(anyhow!("Update download exceeded 512 MB safety limit."));
            }

            part_file.write_all(&chunk)?;
            hasher.update(&chunk);

            let percent = match total_bytes {
                Some(total) if total > 0 => ((downloaded_bytes * 100) / total).min(99) as u32,
                _ => 0,
            };

            if percent != last_reported_percent || downloaded_bytes == total_bytes.unwrap_or(0) {
                last_reported_percent = percent;
                Self::emit_progress(
                    app,
                    AppUpdateProgress {
                        version: version.to_string(),
                        step: "downloading".to_string(),
                        percent,
                        downloaded_bytes,
                        total_bytes,
                        message: format!("Downloading {} ({}%)", safe_name, percent),
                    },
                );
            }
        }

        part_file.flush()?;
        drop(part_file);

        Self::emit_progress(
            app,
            AppUpdateProgress {
                version: version.to_string(),
                step: "verifying".to_string(),
                percent: 99,
                downloaded_bytes,
                total_bytes,
                message: "Verifying downloaded update package...".to_string(),
            },
        );

        let computed_hash = format!("{:x}", hasher.finalize());
        let verified_sha256 = if let Some(ref expected) = expected_sha256 {
            if !computed_hash.eq_ignore_ascii_case(expected) {
                let _ = fs::remove_file(&part_path);
                return Err(anyhow!(
                    "Security error: update checksum verification failed (expected {}, got {}). Download removed.",
                    expected,
                    computed_hash
                ));
            }
            true
        } else {
            false
        };

        ensure_executable_permissions(&part_path)?;

        if target_path.exists() {
            let _ = fs::remove_file(&target_path);
        }
        fs::rename(&part_path, &target_path)?;

        Self::emit_progress(
            app,
            AppUpdateProgress {
                version: version.to_string(),
                step: "ready".to_string(),
                percent: 100,
                downloaded_bytes,
                total_bytes: Some(downloaded_bytes),
                message: if verified_sha256 {
                    "Update downloaded and SHA-256 verified.".to_string()
                } else {
                    "Update downloaded and ready to install.".to_string()
                },
            },
        );

        Ok(AppUpdateDownloadResult {
            version: version.to_string(),
            file_path: target_path.to_string_lossy().to_string(),
            size_bytes: downloaded_bytes,
            verified_sha256,
            computed_sha256: computed_hash,
            package_kind: asset.package_kind.clone(),
        })
    }

    /// Launches the staged installer or schedules clean portable self-replacement on app exit.
    pub fn install_staged_update(
        &self,
        staged_file_path: &str,
        package_kind: UpdatePackageKind,
        expected_sha256: Option<&str>,
    ) -> Result<AppUpdateInstallResult> {
        let updates_root = self.updates_root();
        fs::create_dir_all(&updates_root)?;
        let staged = SecurityPolicy::validate_path_within_root(
            &updates_root,
            Path::new(staged_file_path),
        )?;

        if !staged.is_file() {
            return Err(anyhow!("Staged update file does not exist anymore."));
        }

        if let Some(expected) = expected_sha256.and_then(parse_sha256_digest) {
            let actual = compute_file_sha256(&staged)?;
            if !actual.eq_ignore_ascii_case(&expected) {
                let _ = fs::remove_file(&staged);
                return Err(anyhow!(
                    "Security error: staged update failed SHA-256 verification before install."
                ));
            }
        }

        self.execute_platform_install(&staged, package_kind)
    }

    #[cfg(target_os = "windows")]
    fn spawn_hidden_powershell(ps_script: &str, envs: &[(&str, &std::ffi::OsStr)]) -> Result<()> {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        const DETACHED_PROCESS: u32 = 0x00000008;

        let mut cmd = Command::new("powershell");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            ps_script,
        ]);
        for (k, v) in envs {
            cmd.env(k, v);
        }
        cmd.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS);
        cmd.spawn()?;
        Ok(())
    }

    #[cfg(target_os = "windows")]
    fn execute_platform_install(
        &self,
        staged: &Path,
        package_kind: UpdatePackageKind,
    ) -> Result<AppUpdateInstallResult> {
        use std::ffi::OsStr;

        let pid = std::process::id().to_string();

        match package_kind {
            UpdatePackageKind::WindowsSetupExe | UpdatePackageKind::WindowsMsi => {
                // Wait for MCSet to exit cleanly before launching the normal graphical installer
                let ps_script = if package_kind == UpdatePackageKind::WindowsSetupExe {
                    concat!(
                        "$p = [int]$env:MCSET_UPDATER_PID; ",
                        "try { Wait-Process -Id $p -Timeout 15 -ErrorAction SilentlyContinue } catch {}; ",
                        "Start-Sleep -Milliseconds 350; ",
                        "Start-Process -FilePath $env:MCSET_INSTALLER_PATH"
                    )
                } else {
                    concat!(
                        "$p = [int]$env:MCSET_UPDATER_PID; ",
                        "try { Wait-Process -Id $p -Timeout 15 -ErrorAction SilentlyContinue } catch {}; ",
                        "Start-Sleep -Milliseconds 350; ",
                        "Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', $env:MCSET_INSTALLER_PATH)"
                    )
                };

                Self::spawn_hidden_powershell(
                    ps_script,
                    &[
                        ("MCSET_UPDATER_PID", OsStr::new(&pid)),
                        ("MCSET_INSTALLER_PATH", staged.as_os_str()),
                    ],
                )
                .map_err(|e| anyhow!("Failed to launch Windows installer: {}", e))?;

                Ok(AppUpdateInstallResult {
                    launched: true,
                    will_exit_app: true,
                    action: "launching_installer".to_string(),
                    message: if package_kind == UpdatePackageKind::WindowsSetupExe {
                        "Closing MCSet and launching installer wizard...".to_string()
                    } else {
                        "Closing MCSet and launching Windows MSI installer...".to_string()
                    },
                    staged_path: staged.to_string_lossy().to_string(),
                })
            }
            UpdatePackageKind::WindowsPortableExe => {
                let current_exe = std::env::current_exe()
                    .map_err(|e| anyhow!("Cannot determine current executable path: {}", e))?;

                // Swap portable mcset.exe safely with backup rollback once process exits, then relaunch
                let ps_script = concat!(
                    "$p = [int]$env:MCSET_UPDATER_PID; ",
                    "try { Wait-Process -Id $p -Timeout 15 -ErrorAction SilentlyContinue } catch {}; ",
                    "Start-Sleep -Milliseconds 350; ",
                    "$old = $env:MCSET_UPDATER_OLD; ",
                    "$new = $env:MCSET_UPDATER_NEW; ",
                    "$bak = \"$old.bak\"; ",
                    "try { ",
                    "  if (Test-Path -LiteralPath $bak) { Remove-Item -LiteralPath $bak -Force -ErrorAction SilentlyContinue }; ",
                    "  if (Test-Path -LiteralPath $old) { Move-Item -LiteralPath $old -Destination $bak -Force }; ",
                    "  Copy-Item -LiteralPath $new -Destination $old -Force; ",
                    "  Remove-Item -LiteralPath $bak -Force -ErrorAction SilentlyContinue; ",
                    "  Remove-Item -LiteralPath $new -Force -ErrorAction SilentlyContinue; ",
                    "  Start-Process -FilePath $old ",
                    "} catch { ",
                    "  if ((Test-Path -LiteralPath $bak) -and -not (Test-Path -LiteralPath $old)) { ",
                    "    Move-Item -LiteralPath $bak -Destination $old -Force -ErrorAction SilentlyContinue ",
                    "  }; ",
                    "  Start-Process -FilePath $new -ErrorAction SilentlyContinue ",
                    "}"
                );

                Self::spawn_hidden_powershell(
                    ps_script,
                    &[
                        ("MCSET_UPDATER_PID", OsStr::new(&pid)),
                        ("MCSET_UPDATER_OLD", current_exe.as_os_str()),
                        ("MCSET_UPDATER_NEW", staged.as_os_str()),
                    ],
                )
                .map_err(|e| anyhow!("Failed to start portable self-update helper: {}", e))?;

                Ok(AppUpdateInstallResult {
                    launched: true,
                    will_exit_app: true,
                    action: "swapping_portable".to_string(),
                    message: "Applying portable update and restarting MCSet...".to_string(),
                    staged_path: staged.to_string_lossy().to_string(),
                })
            }
            _ => Err(anyhow!(
                "Unsupported package format for Windows: {:?}",
                package_kind
            )),
        }
    }

    #[cfg(target_os = "macos")]
    fn execute_platform_install(
        &self,
        staged: &Path,
        package_kind: UpdatePackageKind,
    ) -> Result<AppUpdateInstallResult> {
        let target = match package_kind {
            UpdatePackageKind::MacosDmg => staged.to_path_buf(),
            _ => staged
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(|| staged.to_path_buf()),
        };

        Command::new("open")
            .arg(&target)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| anyhow!("Failed to open macOS update package: {}", e))?;

        Ok(AppUpdateInstallResult {
            launched: true,
            will_exit_app: false,
            action: "opened_package".to_string(),
            message: if package_kind == UpdatePackageKind::MacosDmg {
                "Opened the macOS disk image. Drag MCSet to Applications to complete installation."
                    .to_string()
            } else {
                "Opened the folder containing the downloaded macOS update archive.".to_string()
            },
            staged_path: staged.to_string_lossy().to_string(),
        })
    }

    #[cfg(target_os = "linux")]
    fn execute_platform_install(
        &self,
        staged: &Path,
        package_kind: UpdatePackageKind,
    ) -> Result<AppUpdateInstallResult> {
        if package_kind == UpdatePackageKind::LinuxAppimage {
            let _ = ensure_executable_permissions(staged);
            if let Ok(appimage_target) = std::env::var("APPIMAGE") {
                let target_path = PathBuf::from(&appimage_target);
                if target_path.is_file() {
                    let pid = std::process::id().to_string();
                    let script = concat!(
                        "while kill -0 \"$MCSET_UPDATER_PID\" 2>/dev/null; do sleep 0.2; done; ",
                        "cp -f \"$MCSET_UPDATER_NEW\" \"$MCSET_UPDATER_OLD\" && ",
                        "chmod +x \"$MCSET_UPDATER_OLD\" && ",
                        "rm -f \"$MCSET_UPDATER_NEW\" && ",
                        "nohup \"$MCSET_UPDATER_OLD\" >/dev/null 2>&1 &"
                    );
                    if Command::new("sh")
                        .args(["-c", script])
                        .env("MCSET_UPDATER_PID", &pid)
                        .env("MCSET_UPDATER_OLD", &target_path)
                        .env("MCSET_UPDATER_NEW", staged)
                        .stdin(Stdio::null())
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .spawn()
                        .is_ok()
                    {
                        return Ok(AppUpdateInstallResult {
                            launched: true,
                            will_exit_app: true,
                            action: "swapping_portable".to_string(),
                            message: "Updating AppImage and relaunching MCSet...".to_string(),
                            staged_path: staged.to_string_lossy().to_string(),
                        });
                    }
                }
            }
        }

        let open_target = if package_kind == UpdatePackageKind::LinuxDeb
            || package_kind == UpdatePackageKind::LinuxRpm
        {
            staged.to_path_buf()
        } else {
            staged
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(|| staged.to_path_buf())
        };

        Command::new("xdg-open")
            .arg(&open_target)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| anyhow!("Failed to open Linux update package: {}", e))?;

        Ok(AppUpdateInstallResult {
            launched: true,
            will_exit_app: false,
            action: "opened_package".to_string(),
            message: format!(
                "Update downloaded to {}. Complete installation with your package manager.",
                staged.display()
            ),
            staged_path: staged.to_string_lossy().to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_assets_v020() -> Vec<GitHubReleaseAsset> {
        vec![
            GitHubReleaseAsset {
                name: "mcset_0.2.0_x64-setup.exe".into(),
                size: 5_000_000,
                browser_download_url: "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/mcset_0.2.0_x64-setup.exe".into(),
                digest: Some("sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".into()),
            },
            GitHubReleaseAsset {
                name: "mcset_0.2.0_x64_en-US.msi".into(),
                size: 7_000_000,
                browser_download_url: "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/mcset_0.2.0_x64_en-US.msi".into(),
                digest: None,
            },
            GitHubReleaseAsset {
                name: "mcset.exe".into(),
                size: 20_000_000,
                browser_download_url: "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/mcset.exe".into(),
                digest: Some("sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb".into()),
            },
            GitHubReleaseAsset {
                name: "mcset_0.2.0_aarch64.dmg".into(),
                size: 7_500_000,
                browser_download_url: "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/mcset_0.2.0_aarch64.dmg".into(),
                digest: None,
            },
            GitHubReleaseAsset {
                name: "mcset_0.2.0_amd64.AppImage".into(),
                size: 88_000_000,
                browser_download_url: "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/mcset_0.2.0_amd64.AppImage".into(),
                digest: None,
            },
            GitHubReleaseAsset {
                name: "mcset_0.2.0_amd64.deb".into(),
                size: 9_000_000,
                browser_download_url: "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/mcset_0.2.0_amd64.deb".into(),
                digest: None,
            },
            GitHubReleaseAsset {
                name: "mcset-0.2.0-1.x86_64.rpm".into(),
                size: 9_100_000,
                browser_download_url: "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/mcset-0.2.0-1.x86_64.rpm".into(),
                digest: None,
            },
            GitHubReleaseAsset {
                name: "checksums.txt".into(),
                size: 512,
                browser_download_url: "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/checksums.txt".into(),
                digest: None,
            },
        ]
    }

    #[test]
    fn test_semver_comparison_numeric_and_prerelease() {
        let v010 = SemVer::parse("0.1.0").unwrap();
        let v011 = SemVer::parse("v0.1.1").unwrap();
        let v020 = SemVer::parse("v0.2.0").unwrap();
        let v010_beta = SemVer::parse("v0.1.0-beta.2").unwrap();
        let v010_beta10 = SemVer::parse("v0.1.0-beta.10").unwrap();
        let v010_v10 = SemVer::parse("0.10.0").unwrap();

        assert!(v011 > v010);
        assert!(v020 > v011);
        assert!(v010 > v010_beta); // stable > prerelease
        assert!(v010_beta10 > v010_beta); // numeric prerelease comparison
        assert!(v010_v10 > v020);
        assert_eq!(SemVer::parse("V1.2").unwrap(), SemVer::parse("1.2.0").unwrap());
        assert!(SemVer::parse("").is_err());
        assert!(SemVer::parse("not-a-version").is_err());
    }

    #[test]
    fn test_asset_selection_windows_installer_vs_portable() {
        let assets = sample_assets_v020();

        let installed = select_release_asset(
            &assets,
            "windows",
            "x86_64",
            AppInstallKind::WindowsInstaller,
            None,
        )
        .expect("Windows installed should select setup exe");
        assert_eq!(installed.name, "mcset_0.2.0_x64-setup.exe");
        assert_eq!(installed.package_kind, UpdatePackageKind::WindowsSetupExe);
        assert_eq!(
            installed.sha256_digest.as_deref(),
            Some("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        );
        assert!(installed.checksum_url.as_deref().unwrap().ends_with("checksums.txt"));

        let portable = select_release_asset(
            &assets,
            "windows",
            "x86_64",
            AppInstallKind::WindowsPortable,
            None,
        )
        .expect("Windows portable should select mcset.exe");
        assert_eq!(portable.name, "mcset.exe");
        assert_eq!(portable.package_kind, UpdatePackageKind::WindowsPortableExe);
        assert_eq!(
            portable.sha256_digest.as_deref(),
            Some("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
        );

        let versioned_portable_only = vec![GitHubReleaseAsset {
            name: "mcset_0.2.0_x64.exe".into(),
            size: 20_000_000,
            browser_download_url: "https://github.com/Hanishuchiha/mcset/releases/download/v0.2.0/mcset_0.2.0_x64.exe".into(),
            digest: None,
        }];
        let fallback_portable = select_release_asset(
            &versioned_portable_only,
            "windows",
            "x86_64",
            AppInstallKind::WindowsPortable,
            None,
        )
        .expect("Versioned portable exe should match");
        assert_eq!(fallback_portable.package_kind, UpdatePackageKind::WindowsPortableExe);
    }

    #[test]
    fn test_asset_selection_macos_and_linux() {
        let assets = sample_assets_v020();

        let mac_arm =
            select_release_asset(&assets, "macos", "aarch64", AppInstallKind::MacosBundle, None)
                .expect("macOS arm64 dmg should match");
        assert_eq!(mac_arm.name, "mcset_0.2.0_aarch64.dmg");
        assert_eq!(mac_arm.package_kind, UpdatePackageKind::MacosDmg);

        // Intel Mac artifact does not exist in sample -> returns None honestly
        let mac_intel =
            select_release_asset(&assets, "macos", "x86_64", AppInstallKind::MacosBundle, None);
        assert!(mac_intel.is_none());

        let linux_deb =
            select_release_asset(&assets, "linux", "x86_64", AppInstallKind::LinuxPackage, Some("deb"))
                .expect("Debian linux should pick .deb");
        assert_eq!(linux_deb.name, "mcset_0.2.0_amd64.deb");
        assert_eq!(linux_deb.package_kind, UpdatePackageKind::LinuxDeb);

        let linux_appimage =
            select_release_asset(&assets, "linux", "x86_64", AppInstallKind::LinuxAppimage, Some("deb"))
                .expect("AppImage runtime should pick .AppImage");
        assert_eq!(linux_appimage.name, "mcset_0.2.0_amd64.AppImage");
        assert_eq!(linux_appimage.package_kind, UpdatePackageKind::LinuxAppimage);
    }

    #[test]
    fn test_asset_selection_rejects_untrusted_download_url() {
        let evil_assets = vec![GitHubReleaseAsset {
            name: "mcset.exe".into(),
            size: 1000,
            browser_download_url: "https://evil-attacker.example.com/mcset.exe".into(),
            digest: None,
        }];
        let chosen = select_release_asset(
            &evil_assets,
            "windows",
            "x86_64",
            AppInstallKind::WindowsPortable,
            None,
        );
        assert!(chosen.is_none(), "Untrusted download host must be rejected");
    }

    #[test]
    fn test_detect_install_kind_and_checksum_parsing() {
        assert_eq!(
            detect_install_kind_for(
                "windows",
                Some(Path::new(r"C:\Program Files\mcset\mcset.exe")),
                None
            ),
            AppInstallKind::WindowsInstaller
        );
        assert_eq!(
            detect_install_kind_for(
                "windows",
                Some(Path::new(r"D:\PortableApps\MCSet\mcset.exe")),
                None
            ),
            AppInstallKind::WindowsPortable
        );
        assert_eq!(
            detect_install_kind_for("linux", Some(Path::new("/usr/bin/mcset")), Some("/tmp/mcset.AppImage")),
            AppInstallKind::LinuxAppimage
        );

        let checksums = "\
aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  mcset_0.2.0_x64-setup.exe\n\
BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB *mcset.exe\n";
        assert_eq!(
            extract_sha256_from_checksum_text(checksums, "mcset.exe").as_deref(),
            Some("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
        );
        assert_eq!(
            extract_sha256_from_checksum_text(checksums, "missing.exe"),
            None
        );
    }

    #[test]
    fn test_evaluate_release_payload_newer_vs_same_version() {
        let temp_dir =
            std::env::temp_dir().join(format!("mcset_upd_test_{}", uuid::Uuid::new_v4()));
        let manager = AppUpdaterManager::new(temp_dir.clone());

        let newer = GitHubReleasePayload {
            tag_name: "v99.0.0".into(),
            name: Some("MCSet v99.0.0".into()),
            body: Some("- Added feature".into()),
            html_url: "https://github.com/Hanishuchiha/mcset/releases/tag/v99.0.0".into(),
            published_at: Some("2026-12-03T00:00:00Z".into()),
            draft: false,
            prerelease: false,
            assets: sample_assets_v020(),
        };
        let info = manager.evaluate_release_payload(&newer).unwrap();
        assert!(info.update_available);
        assert_eq!(info.latest_version, "v99.0.0");

        let current = GitHubReleasePayload {
            tag_name: format!("v{}", CURRENT_APP_VERSION),
            ..newer
        };
        let same_info = manager.evaluate_release_payload(&current).unwrap();
        assert!(!same_info.update_available);

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
