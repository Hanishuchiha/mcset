use crate::models::{ConfigDiff, ServerConfigItem};
use crate::security::SecurityPolicy;
use anyhow::Result;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct PropertyDefinition {
    pub key: &'static str,
    pub data_type: &'static str,
    pub category: &'static str,
    pub description: &'static str,
    pub default_val: &'static str,
    pub restart_required: bool,
    pub allowed_values: Option<&'static [&'static str]>,
}

pub const KNOWN_PROPERTIES: &[PropertyDefinition] = &[
    PropertyDefinition {
        key: "motd",
        data_type: "string",
        category: "General",
        description: "Server message displayed in the multiplayer server list.",
        default_val: "A Minecraft Server",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "server-port",
        data_type: "number",
        category: "Network",
        description: "The network port the server listens on (default 25565).",
        default_val: "25565",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "max-players",
        data_type: "number",
        category: "General",
        description: "Maximum number of simultaneous players permitted on the server.",
        default_val: "20",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "gamemode",
        data_type: "select",
        category: "Gameplay",
        description: "Default game mode for new players entering the world.",
        default_val: "survival",
        restart_required: false,
        allowed_values: Some(&["survival", "creative", "adventure", "spectator"]),
    },
    PropertyDefinition {
        key: "difficulty",
        data_type: "select",
        category: "Gameplay",
        description: "The world difficulty determining hostile mob damage and hunger depletion.",
        default_val: "easy",
        restart_required: false,
        allowed_values: Some(&["peaceful", "easy", "normal", "hard"]),
    },
    PropertyDefinition {
        key: "pvp",
        data_type: "boolean",
        category: "Gameplay",
        description: "Enable or disable player versus player combat.",
        default_val: "true",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "hardcore",
        data_type: "boolean",
        category: "Gameplay",
        description: "Permanent death mode: players are set to spectator upon dying.",
        default_val: "false",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "online-mode",
        data_type: "boolean",
        category: "Security",
        description: "Authenticates players with official Mojang account servers. Highly recommended.",
        default_val: "true",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "white-list",
        data_type: "boolean",
        category: "Security",
        description: "When enabled, only players in whitelist.json can join.",
        default_val: "false",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "enforce-whitelist",
        data_type: "boolean",
        category: "Security",
        description: "Kicks connected players immediately if they are removed from the whitelist.",
        default_val: "false",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "view-distance",
        data_type: "number",
        category: "World",
        description: "Render distance sent to clients in chunks (range: 3 - 32).",
        default_val: "10",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "simulation-distance",
        data_type: "number",
        category: "World",
        description: "The distance around players where entities tick and crops grow (chunks).",
        default_val: "10",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "allow-flight",
        data_type: "boolean",
        category: "Gameplay",
        description: "Allows players to fly in Survival mode (required for some modded packs / jetpacks).",
        default_val: "false",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "spawn-monsters",
        data_type: "boolean",
        category: "World",
        description: "Controls whether hostile monsters can spawn naturally.",
        default_val: "true",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "spawn-animals",
        data_type: "boolean",
        category: "World",
        description: "Controls whether passive animals can spawn naturally.",
        default_val: "true",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "spawn-protection",
        data_type: "number",
        category: "World",
        description: "Radius in blocks of the protected world spawn zone where non-ops cannot build.",
        default_val: "16",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "level-name",
        data_type: "string",
        category: "World",
        description: "Name of the world directory folder.",
        default_val: "world",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "level-seed",
        data_type: "string",
        category: "World",
        description: "World generation seed. Leave empty for a random seed.",
        default_val: "",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "enable-command-block",
        data_type: "boolean",
        category: "Gameplay",
        description: "Enables execution of command blocks in game.",
        default_val: "false",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "network-compression-threshold",
        data_type: "number",
        category: "Network",
        description: "Packet size threshold in bytes before compression is applied.",
        default_val: "256",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "level-type",
        data_type: "select",
        category: "World",
        description: "World preset determining terrain generation style.",
        default_val: "minecraft:normal",
        restart_required: true,
        allowed_values: Some(&[
            "minecraft:normal",
            "minecraft:flat",
            "minecraft:large_biomes",
            "minecraft:amplified",
            "minecraft:single_biome_surface",
        ]),
    },
    PropertyDefinition {
        key: "allow-nether",
        data_type: "boolean",
        category: "World",
        description: "Allows players to travel to and generate the Nether dimension.",
        default_val: "true",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "spawn-npcs",
        data_type: "boolean",
        category: "World",
        description: "Controls whether villagers and wandering traders can spawn.",
        default_val: "true",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "force-gamemode",
        data_type: "boolean",
        category: "Gameplay",
        description: "Forces players back into the default server gamemode when they join.",
        default_val: "false",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "max-tick-time",
        data_type: "number",
        category: "Gameplay",
        description: "Max ms a single tick may take before watchdog stops the server (-1 disables watchdog kills for heavy modpacks).",
        default_val: "60000",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "player-idle-timeout",
        data_type: "number",
        category: "General",
        description: "Minutes before idle players are kicked (0 disables idle kick).",
        default_val: "0",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "pause-when-empty-seconds",
        data_type: "number",
        category: "General",
        description: "Minecraft 1.21.2+ option: seconds with zero players before pausing server ticks (0 disables).",
        default_val: "60",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "enable-status",
        data_type: "boolean",
        category: "Network",
        description: "Shows the server as online in the multiplayer server list ping.",
        default_val: "true",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "hide-online-players",
        data_type: "boolean",
        category: "Security",
        description: "Hides player names in multiplayer ping tooltips for privacy.",
        default_val: "false",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "enforce-secure-profile",
        data_type: "boolean",
        category: "Security",
        description: "Requires Mojang-signed public chat keys (disable for certain chat plugins, proxies, or Geyser compatibility).",
        default_val: "true",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "resource-pack",
        data_type: "string",
        category: "General",
        description: "Direct HTTPS download URL for a server resource pack pushed to joining players.",
        default_val: "",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "require-resource-pack",
        data_type: "boolean",
        category: "General",
        description: "Disconnects players who decline downloading the configured server resource pack.",
        default_val: "false",
        restart_required: false,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "sync-chunk-writes",
        data_type: "boolean",
        category: "World",
        description: "Flushes chunk writes synchronously to disk on every save (disable only if NVMe/SSD I/O stalls).",
        default_val: "true",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "enable-rcon",
        data_type: "boolean",
        category: "Network",
        description: "Enables remote RCON console access over TCP.",
        default_val: "false",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "rcon.port",
        data_type: "number",
        category: "Network",
        description: "TCP port for RCON connections (default 25575).",
        default_val: "25575",
        restart_required: true,
        allowed_values: None,
    },
    PropertyDefinition {
        key: "rcon.password",
        data_type: "string",
        category: "Security",
        description: "Password protecting remote RCON access (leave empty if RCON is disabled).",
        default_val: "",
        restart_required: true,
        allowed_values: None,
    },
];

pub struct ConfigManager;

impl ConfigManager {
    /// Reads and parses `server.properties` into rich `ServerConfigItem` models
    pub fn read_config(server_dir: &Path) -> Result<Vec<ServerConfigItem>> {
        let prop_path = server_dir.join("server.properties");
        let validated = SecurityPolicy::validate_path_within_root(server_dir, &prop_path)?;

        let mut current_map: BTreeMap<String, String> = BTreeMap::new();

        if validated.exists() {
            let content = fs::read_to_string(&validated)?;
            for line in content.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with('!') {
                    continue;
                }
                if let Some(pos) = trimmed.find('=') {
                    let key = trimmed[..pos].trim().to_string();
                    let val = trimmed[pos + 1..].trim().to_string();
                    current_map.insert(key, val);
                }
            }
        }

        let mut items = Vec::new();

        // 1. Populate known properties first with full metadata
        for def in KNOWN_PROPERTIES {
            let val = current_map
                .remove(def.key)
                .unwrap_or_else(|| def.default_val.to_string());

            items.push(ServerConfigItem {
                key: def.key.to_string(),
                value: val,
                default_value: Some(def.default_val.to_string()),
                data_type: def.data_type.to_string(),
                category: def.category.to_string(),
                description: def.description.to_string(),
                restart_required: def.restart_required,
                allowed_values: def
                    .allowed_values
                    .map(|v| v.iter().map(|s| s.to_string()).collect()),
            });
        }

        // 2. Add any remaining custom or mod-added properties
        for (key, val) in current_map {
            let data_type = if val == "true" || val == "false" {
                "boolean"
            } else if val.chars().all(|c| c.is_ascii_digit()) {
                "number"
            } else {
                "string"
            };

            items.push(ServerConfigItem {
                key,
                value: val,
                default_value: None,
                data_type: data_type.to_string(),
                category: "Custom".to_string(),
                description: "Custom or server-specific property".to_string(),
                restart_required: true,
                allowed_values: None,
            });
        }

        Ok(items)
    }

    /// Computes diffs between current file and proposed key-value pairs
    pub fn propose_changes(
        server_dir: &Path,
        new_values: &BTreeMap<String, String>,
    ) -> Result<Vec<ConfigDiff>> {
        let current = Self::read_config(server_dir)?;
        let mut diffs = Vec::new();

        for (new_k, new_v) in new_values {
            if let Some(existing) = current.iter().find(|c| &c.key == new_k) {
                if &existing.value != new_v {
                    diffs.push(ConfigDiff {
                        key: new_k.clone(),
                        old_value: existing.value.clone(),
                        new_value: new_v.clone(),
                    });
                }
            } else {
                diffs.push(ConfigDiff {
                    key: new_k.clone(),
                    old_value: "".to_string(),
                    new_value: new_v.clone(),
                });
            }
        }

        Ok(diffs)
    }

    /// Applies updates to `server.properties`, preserving comments and unknown lines.
    /// Creates a backup file `server.properties.bak.<timestamp>` before saving!
    pub fn apply_changes(
        server_dir: &Path,
        updates: &BTreeMap<String, String>,
    ) -> Result<Vec<ConfigDiff>> {
        let prop_path = server_dir.join("server.properties");
        let validated = SecurityPolicy::validate_path_within_root(server_dir, &prop_path)?;

        let diffs = Self::propose_changes(server_dir, updates)?;
        if diffs.is_empty() {
            return Ok(diffs);
        }

        // 1. If file exists, create a backup
        if validated.exists() {
            let now = chrono::Utc::now().format("%Y%m%d_%H%M%S");
            let backup_path = server_dir.join(format!("server.properties.bak.{}", now));
            fs::copy(&validated, &backup_path)?;
        }

        // 2. Read existing content preserving order and comments
        let mut updated_lines = Vec::new();
        let mut handled_keys = std::collections::HashSet::new();

        if validated.exists() {
            let content = fs::read_to_string(&validated)?;
            for line in content.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with('!') {
                    updated_lines.push(line.to_string());
                    continue;
                }
                if let Some(pos) = trimmed.find('=') {
                    let key = trimmed[..pos].trim();
                    if let Some(new_val) = updates.get(key) {
                        updated_lines.push(format!("{}={}", key, new_val));
                        handled_keys.insert(key.to_string());
                    } else {
                        updated_lines.push(line.to_string());
                        handled_keys.insert(key.to_string());
                    }
                } else {
                    updated_lines.push(line.to_string());
                }
            }
        } else {
            updated_lines.push("# Minecraft server properties".to_string());
            updated_lines.push(format!(
                "# Edited by MCSet on {}",
                chrono::Utc::now().to_rfc3339()
            ));
        }

        // 3. Append any newly added keys not previously present
        for (k, v) in updates {
            if !handled_keys.contains(k) {
                updated_lines.push(format!("{}={}", k, v));
            }
        }

        // 4. Atomic write using temporary file
        let tmp_path = server_dir.join(".server.properties.tmp");
        let new_content = updated_lines.join("\n") + "\n";
        fs::write(&tmp_path, new_content)?;
        fs::rename(&tmp_path, &validated)?;

        Ok(diffs)
    }

    /// Reads raw config file content safely (supports top-level & nested config files like `config/paper-global.yml`)
    pub fn read_raw(server_dir: &Path, file_name: &str) -> Result<String> {
        let validated = SecurityPolicy::resolve_server_relative_path(server_dir, file_name)?;
        if !validated.exists() {
            return Ok("".to_string());
        }
        let content = fs::read_to_string(validated)?;
        Ok(content)
    }

    /// Writes raw config file content safely with atomic replacement and timestamped backup
    pub fn write_raw(server_dir: &Path, file_name: &str, content: &str) -> Result<()> {
        let validated = SecurityPolicy::resolve_server_relative_path(server_dir, file_name)?;

        if let Some(parent) = validated.parent() {
            if !parent.exists() {
                fs::create_dir_all(parent)?;
            }
        }

        let base_name = validated
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("config");
        let parent_dir = validated.parent().unwrap_or(server_dir);

        if validated.exists() {
            let now = chrono::Utc::now().format("%Y%m%d_%H%M%S");
            let backup_path = parent_dir.join(format!("{}.bak.{}", base_name, now));
            let _ = fs::copy(&validated, backup_path);
        }

        let tmp_path = parent_dir.join(format!(".{}.tmp", base_name));
        fs::write(&tmp_path, content)?;
        fs::rename(tmp_path, validated)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_config_diff_and_comments_preservation() {
        let temp_dir =
            std::env::temp_dir().join(format!("mcset_test_cfg_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).unwrap();

        let initial_props =
            "# Generated by Minecraft\nmotd=Initial Server\nserver-port=25565\npvp=true\n";
        fs::write(temp_dir.join("server.properties"), initial_props).unwrap();

        let mut updates = BTreeMap::new();
        updates.insert("motd".to_string(), "Updated Awesome Server".to_string());
        updates.insert("difficulty".to_string(), "hard".to_string());

        let diffs = ConfigManager::apply_changes(&temp_dir, &updates).unwrap();
        assert_eq!(diffs.len(), 2);

        let final_content = fs::read_to_string(temp_dir.join("server.properties")).unwrap();
        assert!(final_content.contains("# Generated by Minecraft"));
        assert!(final_content.contains("motd=Updated Awesome Server"));
        assert!(final_content.contains("server-port=25565"));
        assert!(final_content.contains("difficulty=hard"));

        // Nested safe config write & traversal rejection
        ConfigManager::write_raw(&temp_dir, "config/paper-global.yml", "proxies:\n  velocity:\n    enabled: true\n").unwrap();
        let read_nested = ConfigManager::read_raw(&temp_dir, "config/paper-global.yml").unwrap();
        assert!(read_nested.contains("velocity:"));
        assert!(ConfigManager::read_raw(&temp_dir, "../escape.yml").is_err());

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
