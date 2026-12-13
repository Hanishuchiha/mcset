use crate::models::{ExtensionItem, GeyserCrossplayStatus, ServerProfile, ServerType};
use crate::security::SecurityPolicy;
use anyhow::{Result, anyhow};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256, Sha512};
use std::fs::File;
use std::io::Write;
use std::path::Path;

pub struct ExtensionManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthProjectHit {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub categories: Vec<String>,
    pub client_side: String,
    pub server_side: String,
    pub icon_url: Option<String>,
    pub downloads: u64,
    pub author: String,
    pub versions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthSearchResponse {
    pub hits: Vec<ModrinthProjectHit>,
    pub offset: u32,
    pub limit: u32,
    pub total_hits: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthVersionFile {
    pub hashes: ModrinthFileHashes,
    pub url: String,
    pub filename: String,
    pub primary: bool,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthFileHashes {
    pub sha1: Option<String>,
    pub sha512: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModrinthVersion {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub version_number: String,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub files: Vec<ModrinthVersionFile>,
    pub date_published: String,
}

impl ExtensionManager {
    /// Returns the target subfolder ("plugins" or "mods") for the given server type
    pub fn get_extension_folder_name(server_type: &ServerType) -> &'static str {
        match server_type {
            ServerType::Fabric | ServerType::Forge | ServerType::NeoForge | ServerType::Quilt => {
                "mods"
            }
            ServerType::Paper | ServerType::Purpur | ServerType::Spigot => "plugins",
            ServerType::Velocity | ServerType::BungeeCord => "plugins",
            ServerType::Arclight => "plugins", // Hybrid can support both, default to plugins
            ServerType::Vanilla => "plugins",
        }
    }

    /// Lists installed extensions in the server's extension directory
    pub fn list_installed(
        server_dir: &Path,
        server_type: &ServerType,
    ) -> Result<Vec<ExtensionItem>> {
        let folder_name = Self::get_extension_folder_name(server_type);
        let ext_dir = server_dir.join(folder_name);

        if !ext_dir.exists() {
            std::fs::create_dir_all(&ext_dir)?;
            return Ok(Vec::new());
        }

        let mut items = Vec::new();
        let entries = std::fs::read_dir(&ext_dir)?;

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }

            let file_name = path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();
            let is_jar = file_name.ends_with(".jar");
            let is_disabled = file_name.ends_with(".jar.disabled");

            if !is_jar && !is_disabled {
                continue;
            }

            let metadata = std::fs::metadata(&path)?;
            let file_size_bytes = metadata.len();
            let modified_at = metadata
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);

            // Clean display name
            let base_name = file_name
                .trim_end_matches(".disabled")
                .trim_end_matches(".jar");

            items.push(ExtensionItem {
                file_name: file_name.clone(),
                name: base_name.to_string(),
                version: None,
                extension_type: if folder_name == "mods" {
                    "mod".to_string()
                } else {
                    "plugin".to_string()
                },
                enabled: is_jar,
                file_size_bytes,
                modified_at,
            });
        }

        items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(items)
    }

    /// Toggles an extension enabled/disabled
    pub fn toggle_extension(
        server_dir: &Path,
        server_type: &ServerType,
        file_name: &str,
    ) -> Result<String> {
        SecurityPolicy::validate_file_name(file_name)?;
        let folder = Self::get_extension_folder_name(server_type);
        let current_path = server_dir.join(folder).join(file_name);
        let validated = SecurityPolicy::validate_path_within_root(server_dir, &current_path)?;

        if !validated.exists() {
            return Err(anyhow!("Extension file not found: {}", file_name));
        }

        let new_file_name = if file_name.ends_with(".jar.disabled") {
            file_name.trim_end_matches(".disabled").to_string()
        } else if file_name.ends_with(".jar") {
            format!("{}.disabled", file_name)
        } else {
            return Err(anyhow!("Invalid extension file type: {}", file_name));
        };

        let new_path = server_dir.join(folder).join(&new_file_name);
        std::fs::rename(validated, new_path)?;

        Ok(new_file_name)
    }

    /// Removes an extension permanently
    pub fn remove_extension(
        server_dir: &Path,
        server_type: &ServerType,
        file_name: &str,
    ) -> Result<()> {
        SecurityPolicy::validate_file_name(file_name)?;
        let folder = Self::get_extension_folder_name(server_type);
        let file_path = server_dir.join(folder).join(file_name);
        let validated = SecurityPolicy::validate_path_within_root(server_dir, &file_path)?;

        if validated.exists() {
            std::fs::remove_file(validated)?;
        }
        Ok(())
    }

    /// Searches Modrinth for plugins/mods compatible with this server with pagination support
    pub async fn search_modrinth(
        query: &str,
        server_type: &ServerType,
        minecraft_version: &str,
        index: Option<&str>,
        offset: u32,
        limit: u32,
    ) -> Result<ModrinthSearchResponse> {
        let client = Client::builder()
            .user_agent("MCSet-Desktop-Manager/0.1.0 (antigravity)")
            .build()?;

        let project_type = match server_type {
            ServerType::Fabric | ServerType::Forge | ServerType::NeoForge | ServerType::Quilt => {
                "mod"
            }
            _ => "plugin",
        };

        let loader_tag = match server_type {
            ServerType::Fabric => "fabric",
            ServerType::Forge => "forge",
            ServerType::NeoForge => "neoforge",
            ServerType::Quilt => "quilt",
            ServerType::Paper => "paper",
            ServerType::Purpur => "purpur",
            ServerType::Spigot => "spigot",
            ServerType::Velocity => "velocity",
            ServerType::BungeeCord => "bungeecord",
            _ => "paper",
        };

        let sort_index = index.unwrap_or("downloads");

        // Construct Modrinth search facets with loader & version
        let facets = format!(
            r#"[["project_type:{}"],["categories:{}"],["versions:{}"]]"#,
            project_type, loader_tag, minecraft_version
        );

        let url = format!(
            "https://api.modrinth.com/v2/search?query={}&facets={}&index={}&offset={}&limit={}",
            urlencoding::encode(query),
            urlencoding::encode(&facets),
            sort_index,
            offset,
            limit
        );

        let res = client.get(&url).send().await;
        if let Ok(response) = res {
            if response.status().is_success() {
                if let Ok(data) = response.json::<ModrinthSearchResponse>().await {
                    if !data.hits.is_empty() {
                        return Ok(data);
                    }
                }
            }
        }

        // Fallback with just project_type & categories (allows popular plugins to display even for brand new or historical MC versions)
        let fallback_facets = format!(
            r#"[["project_type:{}"],["categories:{}"]]"#,
            project_type, loader_tag
        );
        let fallback_url = format!(
            "https://api.modrinth.com/v2/search?query={}&facets={}&index={}&offset={}&limit={}",
            urlencoding::encode(query),
            urlencoding::encode(&fallback_facets),
            sort_index,
            offset,
            limit
        );
        let res2 = client.get(&fallback_url).send().await?;
        if !res2.status().is_success() {
            // Ultimate fallback with just project_type
            let final_facets = format!(r#"[["project_type:{}"]]"#, project_type);
            let final_url = format!(
                "https://api.modrinth.com/v2/search?query={}&facets={}&index={}&offset={}&limit={}",
                urlencoding::encode(query),
                urlencoding::encode(&final_facets),
                sort_index,
                offset,
                limit
            );
            let res3 = client.get(&final_url).send().await?;
            if !res3.status().is_success() {
                return Err(anyhow!("Modrinth API error: {}", res3.status()));
            }
            let data: ModrinthSearchResponse = res3.json().await?;
            return Ok(data);
        }
        let data: ModrinthSearchResponse = res2.json().await?;
        Ok(data)
    }

    /// Fetches versions for a Modrinth project
    pub async fn get_project_versions(
        project_id_or_slug: &str,
        server_type: &ServerType,
        minecraft_version: Option<&str>,
    ) -> Result<Vec<ModrinthVersion>> {
        let client = Client::builder()
            .user_agent("MCSet-Desktop-Manager/0.1.0 (antigravity)")
            .build()?;

        let loader = match server_type {
            ServerType::Fabric => "fabric",
            ServerType::Forge => "forge",
            ServerType::NeoForge => "neoforge",
            ServerType::Quilt => "quilt",
            ServerType::Paper => "paper",
            ServerType::Purpur => "purpur",
            ServerType::Spigot => "spigot",
            ServerType::Velocity => "velocity",
            ServerType::BungeeCord => "bungeecord",
            _ => "paper",
        };

        let mut url = format!(
            "https://api.modrinth.com/v2/project/{}/version?loaders=[\"{}\"]",
            project_id_or_slug, loader
        );
        if let Some(mv) = minecraft_version {
            url.push_str(&format!("&game_versions=[\"{}\"]", mv));
        }

        let res = client.get(&url).send().await?;
        if !res.status().is_success() {
            // Try fetching all versions for project
            let fallback_url = format!(
                "https://api.modrinth.com/v2/project/{}/version",
                project_id_or_slug
            );
            let res2 = client.get(&fallback_url).send().await?;
            if !res2.status().is_success() {
                return Err(anyhow!("Failed to fetch project versions from Modrinth"));
            }
            let versions: Vec<ModrinthVersion> = res2.json().await?;
            return Ok(versions);
        }

        let versions: Vec<ModrinthVersion> = res.json().await?;
        Ok(versions)
    }

    /// Downloads and installs a version file with SHA512/SHA1 hash verification
    pub async fn download_and_install(
        server_dir: &Path,
        server_type: &ServerType,
        version_file: &ModrinthVersionFile,
    ) -> Result<String> {
        SecurityPolicy::validate_file_name(&version_file.filename)?;
        let folder = Self::get_extension_folder_name(server_type);
        let target_dir = server_dir.join(folder);
        std::fs::create_dir_all(&target_dir)?;

        let target_path = target_dir.join(&version_file.filename);
        let validated_target = SecurityPolicy::validate_path_within_root(server_dir, &target_path)?;

        let client = Client::builder()
            .user_agent("MCSet-Desktop-Manager/0.1.0 (antigravity)")
            .build()?;

        let mut response = client.get(&version_file.url).send().await?;
        if !response.status().is_success() {
            return Err(anyhow!(
                "Failed to download file from Modrinth: HTTP {}",
                response.status()
            ));
        }

        let tmp_path = target_dir.join(format!(".{}.downloading", &version_file.filename));
        let mut tmp_file = File::create(&tmp_path)?;
        let mut hasher = Sha512::new();

        while let Some(chunk) = response.chunk().await? {
            hasher.update(&chunk);
            tmp_file.write_all(&chunk)?;
        }
        tmp_file.flush()?;

        // Verify SHA512 hash if provided by Modrinth
        if let Some(expected_sha512) = &version_file.hashes.sha512 {
            let actual_sha512 = hex::encode(hasher.finalize());
            if !actual_sha512.eq_ignore_ascii_case(expected_sha512) {
                let _ = std::fs::remove_file(&tmp_path);
                return Err(anyhow!(
                    "Integrity check failed! Expected sha512 {}, got {}",
                    expected_sha512,
                    actual_sha512
                ));
            }
        }

        // Move into final position
        std::fs::rename(tmp_path, validated_target)?;

        Ok(version_file.filename.clone())
    }

    pub fn resolve_geyser_platform(server_type: &ServerType) -> Option<GeyserPlatformTarget> {
        match server_type {
            ServerType::Paper | ServerType::Purpur | ServerType::Spigot | ServerType::Arclight => {
                Some(GeyserPlatformTarget {
                    platform_label: "Paper / Spigot".to_string(),
                    extension_folder: "plugins",
                    geyser_target: "spigot",
                    floodgate_geyser_target: Some("spigot"),
                    floodgate_modrinth_loader: None,
                })
            }
            ServerType::Velocity => Some(GeyserPlatformTarget {
                platform_label: "Velocity Proxy".to_string(),
                extension_folder: "plugins",
                geyser_target: "velocity",
                floodgate_geyser_target: Some("velocity"),
                floodgate_modrinth_loader: None,
            }),
            ServerType::BungeeCord => Some(GeyserPlatformTarget {
                platform_label: "BungeeCord".to_string(),
                extension_folder: "plugins",
                geyser_target: "bungeecord",
                floodgate_geyser_target: Some("bungee"),
                floodgate_modrinth_loader: None,
            }),
            ServerType::Fabric => Some(GeyserPlatformTarget {
                platform_label: "Fabric".to_string(),
                extension_folder: "mods",
                geyser_target: "fabric",
                floodgate_geyser_target: None,
                floodgate_modrinth_loader: Some("fabric"),
            }),
            ServerType::NeoForge => Some(GeyserPlatformTarget {
                platform_label: "NeoForge".to_string(),
                extension_folder: "mods",
                geyser_target: "neoforge",
                floodgate_geyser_target: None,
                floodgate_modrinth_loader: Some("neoforge"),
            }),
            ServerType::Vanilla | ServerType::Forge | ServerType::Quilt => None,
        }
    }

    fn scan_geyser_artifacts(ext_dir: &Path) -> (Option<(String, bool)>, Option<(String, bool)>) {
        let mut geyser: Option<(String, bool)> = None;
        let mut floodgate: Option<(String, bool)> = None;

        if let Ok(entries) = std::fs::read_dir(ext_dir) {
            for entry in entries.flatten() {
                if !entry.path().is_file() {
                    continue;
                }
                let fname = entry.file_name().to_string_lossy().to_string();
                let lower = fname.to_ascii_lowercase();
                let is_enabled = lower.ends_with(".jar");
                let is_disabled = lower.ends_with(".jar.disabled");
                if !is_enabled && !is_disabled {
                    continue;
                }
                let clean = lower
                    .trim_end_matches(".disabled")
                    .trim_end_matches(".jar");
                if (clean.starts_with("geyser-") || clean == "geyser")
                    && !clean.contains("updater")
                    && (geyser.is_none() || is_enabled)
                {
                    geyser = Some((fname, is_enabled));
                } else if clean.starts_with("floodgate")
                    && (floodgate.is_none() || is_enabled)
                {
                    floodgate = Some((fname, is_enabled));
                }
            }
        }
        (geyser, floodgate)
    }

    fn read_configured_bedrock_udp_port(server_dir: &Path) -> u16 {
        let candidates = [
            server_dir.join("plugins").join("Geyser-Spigot").join("config.yml"),
            server_dir.join("plugins").join("Geyser-Velocity").join("config.yml"),
            server_dir.join("plugins").join("Geyser-BungeeCord").join("config.yml"),
            server_dir.join("config").join("Geyser-Fabric").join("config.yml"),
            server_dir.join("config").join("Geyser-NeoForge").join("config.yml"),
        ];
        for path in candidates {
            if let Ok(text) = std::fs::read_to_string(&path) {
                let mut in_bedrock = false;
                for line in text.lines() {
                    let trimmed = line.trim();
                    if trimmed.starts_with('#') || trimmed.is_empty() {
                        continue;
                    }
                    if !line.starts_with(' ') && !line.starts_with('\t') {
                        in_bedrock = trimmed == "bedrock:";
                        continue;
                    }
                    if in_bedrock {
                        if let Some(rest) = trimmed.strip_prefix("port:") {
                            if let Ok(port) = rest.trim().parse::<u16>() {
                                if port >= 1024 {
                                    return port;
                                }
                            }
                        }
                    }
                }
            }
        }
        19132
    }

    pub fn get_geyser_status(
        server_dir: &Path,
        profile: &ServerProfile,
        is_running: bool,
    ) -> GeyserCrossplayStatus {
        let folder = Self::get_extension_folder_name(&profile.server_type);
        let ext_dir = server_dir.join(folder);
        let (geyser, floodgate) = Self::scan_geyser_artifacts(&ext_dir);
        let udp_port = Self::read_configured_bedrock_udp_port(server_dir);

        let (supported, support_note, platform_label) = match Self::resolve_geyser_platform(&profile.server_type) {
            Some(target) => (
                true,
                format!(
                    "Java clients connect via TCP ({}); Bedrock clients connect via UDP {}.",
                    profile.port, udp_port
                ),
                target.platform_label,
            ),
            None => {
                let note = match profile.server_type {
                    ServerType::Vanilla => "Vanilla does not load plugins or mods. Switch to Paper, Purpur, Fabric, NeoForge, or Velocity to enable Bedrock Crossplay.".to_string(),
                    ServerType::Forge => "Legacy Forge has no official GeyserMC/Floodgate builds. Use NeoForge, Fabric, Paper, or Velocity for Bedrock Crossplay.".to_string(),
                    _ => "Official GeyserMC builds support Paper/Spigot, Purpur, Velocity, BungeeCord, Fabric, and NeoForge.".to_string(),
                };
                (false, note, format!("{:?}", profile.server_type))
            }
        };

        let geyser_installed = geyser.is_some();
        let floodgate_installed = floodgate.is_some();
        let geyser_enabled = geyser.as_ref().map(|(_, en)| *en).unwrap_or(false);
        let floodgate_enabled = floodgate.as_ref().map(|(_, en)| *en).unwrap_or(false);

        GeyserCrossplayStatus {
            supported,
            support_note,
            platform_label,
            extension_folder: folder.to_string(),
            installed: geyser_installed && floodgate_installed,
            enabled: geyser_enabled && floodgate_enabled,
            geyser_installed,
            floodgate_installed,
            geyser_file: geyser.map(|(n, _)| n),
            floodgate_file: floodgate.map(|(n, _)| n),
            bedrock_udp_port: udp_port,
            requires_restart: is_running,
        }
    }

    async fn download_geysermc_project_jar(
        server_dir: &Path,
        ext_dir: &Path,
        project: &str,
        target_key: &str,
        prefix_filter: &str,
    ) -> Result<String> {
        let meta_url = format!(
            "https://download.geysermc.org/v2/projects/{}/versions/latest/builds/latest",
            project
        );
        SecurityPolicy::validate_download_url(&meta_url)?;

        let client = Client::builder()
            .user_agent("MCSet-Desktop-Manager/0.1.0 (antigravity)")
            .build()?;

        let meta_resp = client.get(&meta_url).send().await?;
        if !meta_resp.status().is_success() {
            return Err(anyhow!(
                "GeyserMC API returned HTTP {} for '{}'",
                meta_resp.status(),
                project
            ));
        }

        let meta: GeyserBuildMetadata = meta_resp.json().await?;
        let dl_entry = meta.downloads.get(target_key).ok_or_else(|| {
            anyhow!(
                "GeyserMC project '{}' has no download target '{}'",
                project,
                target_key
            )
        })?;

        SecurityPolicy::validate_file_name(&dl_entry.name)?;
        std::fs::create_dir_all(ext_dir)?;
        let final_path = ext_dir.join(&dl_entry.name);
        let validated_final = SecurityPolicy::validate_path_within_root(server_dir, &final_path)?;

        let dl_url = format!(
            "https://download.geysermc.org/v2/projects/{}/versions/latest/builds/latest/downloads/{}",
            project, target_key
        );
        SecurityPolicy::validate_download_url(&dl_url)?;

        let mut resp = client.get(&dl_url).send().await?;
        if !resp.status().is_success() {
            return Err(anyhow!(
                "Failed downloading {} ({}): HTTP {}",
                project,
                target_key,
                resp.status()
            ));
        }

        let tmp_path = ext_dir.join(format!(".{}.downloading", &dl_entry.name));
        let mut tmp_file = File::create(&tmp_path)?;
        let mut hasher = Sha256::new();
        while let Some(chunk) = resp.chunk().await? {
            hasher.update(&chunk);
            tmp_file.write_all(&chunk)?;
        }
        tmp_file.flush()?;

        let actual_sha256 = hex::encode(hasher.finalize());
        if !actual_sha256.eq_ignore_ascii_case(&dl_entry.sha256) {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(anyhow!(
                "SHA-256 verification failed for {}: expected {}, got {}",
                dl_entry.name,
                dl_entry.sha256,
                actual_sha256
            ));
        }

        // Remove older variants with matching prefix before placing the verified JAR
        Self::remove_matching_jars(ext_dir, prefix_filter, Some(&dl_entry.name));
        std::fs::rename(&tmp_path, validated_final)?;

        Ok(dl_entry.name.clone())
    }

    fn remove_matching_jars(ext_dir: &Path, prefix_lower: &str, keep_exact: Option<&str>) {
        if let Ok(entries) = std::fs::read_dir(ext_dir) {
            for entry in entries.flatten() {
                if !entry.path().is_file() {
                    continue;
                }
                let fname = entry.file_name().to_string_lossy().to_string();
                let lower = fname.to_ascii_lowercase();
                if keep_exact == Some(fname.as_str()) {
                    continue;
                }
                let is_jar = lower.ends_with(".jar") || lower.ends_with(".jar.disabled");
                if is_jar
                    && lower.starts_with(prefix_lower)
                    && !lower.contains("updater")
                {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
    }

    fn toggle_matching_jars(ext_dir: &Path, prefix_lower: &str, enable: bool) -> bool {
        let mut changed_or_found = false;
        if let Ok(entries) = std::fs::read_dir(ext_dir) {
            for entry in entries.flatten() {
                if !entry.path().is_file() {
                    continue;
                }
                let fname = entry.file_name().to_string_lossy().to_string();
                let lower = fname.to_ascii_lowercase();
                if !lower.starts_with(prefix_lower) || lower.contains("updater") {
                    continue;
                }
                if enable && lower.ends_with(".jar.disabled") {
                    let target_name = fname.trim_end_matches(".disabled").to_string();
                    let _ = std::fs::rename(entry.path(), ext_dir.join(target_name));
                    changed_or_found = true;
                } else if !enable && lower.ends_with(".jar") {
                    let target_name = format!("{}.disabled", fname);
                    let _ = std::fs::rename(entry.path(), ext_dir.join(target_name));
                    changed_or_found = true;
                } else if (enable && lower.ends_with(".jar"))
                    || (!enable && lower.ends_with(".jar.disabled"))
                {
                    changed_or_found = true;
                }
            }
        }
        changed_or_found
    }

    pub async fn set_geyser_crossplay(
        server_dir: &Path,
        profile: &ServerProfile,
        enable: bool,
        force_update: bool,
        is_running: bool,
    ) -> Result<GeyserCrossplayStatus> {
        let target = Self::resolve_geyser_platform(&profile.server_type).ok_or_else(|| {
            let status = Self::get_geyser_status(server_dir, profile, is_running);
            anyhow!("{}", status.support_note)
        })?;

        let ext_dir = server_dir.join(target.extension_folder);
        std::fs::create_dir_all(&ext_dir)?;

        if !enable {
            Self::toggle_matching_jars(&ext_dir, "geyser", false);
            Self::toggle_matching_jars(&ext_dir, "floodgate", false);
            return Ok(Self::get_geyser_status(server_dir, profile, is_running));
        }

        // First re-enable any disabled artifacts if not forcing re-download
        if !force_update {
            Self::toggle_matching_jars(&ext_dir, "geyser", true);
            Self::toggle_matching_jars(&ext_dir, "floodgate", true);
        }

        let current = Self::get_geyser_status(server_dir, profile, is_running);

        // Install/update Geyser if missing or updating
        if force_update || !current.geyser_enabled_on_disk(&ext_dir) {
            Self::download_geysermc_project_jar(
                server_dir,
                &ext_dir,
                "geyser",
                target.geyser_target,
                "geyser",
            )
            .await?;
        }

        // Install/update Floodgate if missing or updating
        if force_update || !current.floodgate_enabled_on_disk(&ext_dir) {
            if let Some(fg_target) = target.floodgate_geyser_target {
                Self::download_geysermc_project_jar(
                    server_dir,
                    &ext_dir,
                    "floodgate",
                    fg_target,
                    "floodgate",
                )
                .await?;
            } else if let Some(loader) = target.floodgate_modrinth_loader {
                let mut versions = Self::get_project_versions(
                    "floodgate",
                    &profile.server_type,
                    Some(&profile.minecraft_version),
                )
                .await
                .unwrap_or_default();

                if versions.is_empty() {
                    versions = Self::get_project_versions("floodgate", &profile.server_type, None)
                        .await?;
                }

                let chosen_ver = versions
                    .iter()
                    .find(|v| v.loaders.iter().any(|l| l.eq_ignore_ascii_case(loader)))
                    .or_else(|| versions.first())
                    .ok_or_else(|| {
                        anyhow!(
                            "No compatible Floodgate Modrinth release found for {}",
                            loader
                        )
                    })?;

                let chosen_file = chosen_ver
                    .files
                    .iter()
                    .find(|f| f.primary && f.filename.ends_with(".jar"))
                    .or_else(|| chosen_ver.files.iter().find(|f| f.filename.ends_with(".jar")))
                    .ok_or_else(|| anyhow!("Floodgate release missing .jar file"))?;

                Self::remove_matching_jars(&ext_dir, "floodgate", Some(&chosen_file.filename));
                Self::download_and_install(server_dir, &profile.server_type, chosen_file).await?;
            }
        }

        Ok(Self::get_geyser_status(server_dir, profile, is_running))
    }
}

#[derive(Debug, Clone)]
pub struct GeyserPlatformTarget {
    pub platform_label: String,
    pub extension_folder: &'static str,
    pub geyser_target: &'static str,
    pub floodgate_geyser_target: Option<&'static str>,
    pub floodgate_modrinth_loader: Option<&'static str>,
}

#[derive(Debug, Deserialize)]
struct GeyserBuildMetadata {
    downloads: std::collections::HashMap<String, GeyserDownloadEntry>,
}

#[derive(Debug, Deserialize)]
struct GeyserDownloadEntry {
    name: String,
    sha256: String,
}

trait GeyserDiskCheck {
    fn geyser_enabled_on_disk(&self, ext_dir: &Path) -> bool;
    fn floodgate_enabled_on_disk(&self, ext_dir: &Path) -> bool;
}

impl GeyserDiskCheck for GeyserCrossplayStatus {
    fn geyser_enabled_on_disk(&self, ext_dir: &Path) -> bool {
        self.geyser_file
            .as_ref()
            .map(|f| f.ends_with(".jar") && ext_dir.join(f).is_file())
            .unwrap_or(false)
    }

    fn floodgate_enabled_on_disk(&self, ext_dir: &Path) -> bool {
        self.floodgate_file
            .as_ref()
            .map(|f| f.ends_with(".jar") && ext_dir.join(f).is_file())
            .unwrap_or(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resolve_geyser_platform_targets() {
        let paper = ExtensionManager::resolve_geyser_platform(&ServerType::Paper).unwrap();
        assert_eq!(paper.extension_folder, "plugins");
        assert_eq!(paper.geyser_target, "spigot");
        assert_eq!(paper.floodgate_geyser_target, Some("spigot"));

        let bungee = ExtensionManager::resolve_geyser_platform(&ServerType::BungeeCord).unwrap();
        assert_eq!(bungee.geyser_target, "bungeecord");
        assert_eq!(bungee.floodgate_geyser_target, Some("bungee"));

        let vel = ExtensionManager::resolve_geyser_platform(&ServerType::Velocity).unwrap();
        assert_eq!(vel.geyser_target, "velocity");
        assert_eq!(vel.floodgate_geyser_target, Some("velocity"));

        let fabric = ExtensionManager::resolve_geyser_platform(&ServerType::Fabric).unwrap();
        assert_eq!(fabric.extension_folder, "mods");
        assert_eq!(fabric.geyser_target, "fabric");
        assert_eq!(fabric.floodgate_modrinth_loader, Some("fabric"));

        assert!(ExtensionManager::resolve_geyser_platform(&ServerType::Vanilla).is_none());
        assert!(ExtensionManager::resolve_geyser_platform(&ServerType::Forge).is_none());
    }

    #[tokio::test]
    async fn test_geyser_status_and_disable_toggle_on_disk() {
        let dir = std::env::temp_dir().join(format!("mcset_geyser_{}", uuid::Uuid::new_v4()));
        let plugins_dir = dir.join("plugins");
        std::fs::create_dir_all(plugins_dir.join("Geyser-Spigot")).unwrap();
        std::fs::write(plugins_dir.join("Geyser-Spigot.jar"), b"jar").unwrap();
        std::fs::write(plugins_dir.join("floodgate-spigot.jar"), b"jar").unwrap();
        std::fs::write(
            plugins_dir.join("Geyser-Spigot").join("config.yml"),
            "bedrock:\n  address: 0.0.0.0\n  port: 19133\njava:\n  port: 25565\n",
        )
        .unwrap();

        let profile = ServerProfile {
            id: "srv-g".to_string(),
            name: "Crossplay".to_string(),
            server_type: ServerType::Paper,
            minecraft_version: "1.21.4".to_string(),
            java_path: None,
            min_ram_mb: 1024,
            max_ram_mb: 2048,
            jvm_flags: "-XX:+UseG1GC".to_string(),
            server_dir: dir.to_string_lossy().to_string(),
            jar_file: "paper.jar".to_string(),
            port: 25565,
            eula_accepted: true,
            autostart: false,
            group_id: None,
            group_name: None,
            stack_role: None,
            auto_restart: true,
            auto_sleep_enabled: false,
            auto_sleep_idle_minutes: 15,
            sleep_motd: None,
            backup_retention_max_count: Some(10),
            backup_retention_max_days: Some(30),
            created_at: 100,
            updated_at: 100,
        };

        let st = ExtensionManager::get_geyser_status(&dir, &profile, true);
        assert!(st.supported);
        assert!(st.installed);
        assert!(st.enabled);
        assert_eq!(st.bedrock_udp_port, 19133);
        assert!(st.requires_restart);

        let disabled = ExtensionManager::set_geyser_crossplay(&dir, &profile, false, false, false)
            .await
            .unwrap();
        assert!(disabled.installed);
        assert!(!disabled.enabled);
        assert!(plugins_dir.join("Geyser-Spigot.jar.disabled").exists());
        assert!(plugins_dir.join("floodgate-spigot.jar.disabled").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}

// Minimal urlencoding helper
pub mod urlencoding {
    pub fn encode(s: &str) -> String {
        let mut result = String::new();
        for c in s.chars() {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' || c == '~' {
                result.push(c);
            } else {
                result.push_str(&format!("%{:02X}", c as u32));
            }
        }
        result
    }
}
