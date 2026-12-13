use crate::database::Database;
use crate::models::{BackupRecord, PruneBackupsResult, ServerProfile};
use crate::security::SecurityPolicy;
use anyhow::{Result, anyhow};
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

pub struct BackupManager;

impl BackupManager {
    /// Creates a zip backup of the server directory, excluding `backups/` and cache files
    pub fn create_backup(
        server_dir: &Path,
        server_id: &str,
        description: &str,
    ) -> Result<BackupRecord> {
        let backup_dir = server_dir.join("backups");
        std::fs::create_dir_all(&backup_dir)?;

        let timestamp = chrono::Utc::now().timestamp();
        let file_name = format!(
            "backup_{}_{}.zip",
            chrono::Utc::now().format("%Y%m%d_%H%M%S"),
            &uuid::Uuid::new_v4().to_string()[..8]
        );
        let zip_path = backup_dir.join(&file_name);

        let file = File::create(&zip_path)?;
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .unix_permissions(0o755);

        let mut buffer = Vec::new();

        for entry in WalkDir::new(server_dir) {
            let entry = entry?;
            let path = entry.path();

            // Skip backups folder itself to avoid recursion
            if path.starts_with(&backup_dir) {
                continue;
            }

            // Skip temporary files and large cache directories
            let file_name_str = path.file_name().unwrap_or_default().to_string_lossy();
            if file_name_str.starts_with('.')
                || file_name_str == "cache"
                || file_name_str.ends_with(".tmp")
            {
                continue;
            }

            let relative_path = path.strip_prefix(server_dir)?;
            let relative_str = relative_path.to_string_lossy().replace('\\', "/");

            if relative_str.is_empty() {
                continue;
            }

            if path.is_dir() {
                zip.add_directory(&relative_str, options)?;
            } else if path.is_file() {
                zip.start_file(&relative_str, options)?;
                let mut f = File::open(path)?;
                buffer.clear();
                f.read_to_end(&mut buffer)?;
                zip.write_all(&buffer)?;
            }
        }

        zip.finish()?;

        let file_size = std::fs::metadata(&zip_path)?.len();

        Ok(BackupRecord {
            id: uuid::Uuid::new_v4().to_string(),
            server_id: server_id.to_string(),
            file_name,
            file_size_bytes: file_size,
            created_at: timestamp,
            description: description.to_string(),
        })
    }

    /// Restores a backup zip into the server directory
    pub fn restore_backup(server_dir: &Path, file_name: &str) -> Result<()> {
        SecurityPolicy::validate_file_name(file_name)?;
        let backup_path = server_dir.join("backups").join(file_name);
        let validated_zip = SecurityPolicy::validate_path_within_root(server_dir, &backup_path)?;

        if !validated_zip.exists() {
            return Err(anyhow!("Backup file not found: {:?}", file_name));
        }

        let file = File::open(&validated_zip)?;
        let mut archive = ZipArchive::new(file)?;

        for i in 0..archive.len() {
            let mut file = archive.by_index(i)?;
            let outpath = match file.enclosed_name() {
                Some(path) => server_dir.join(path),
                None => continue,
            };

            // Extra security check for zip slip vulnerability
            SecurityPolicy::validate_path_within_root(server_dir, &outpath)?;

            if file.is_dir() {
                std::fs::create_dir_all(&outpath)?;
            } else {
                if let Some(p) = outpath.parent() {
                    if !p.exists() {
                        std::fs::create_dir_all(p)?;
                    }
                }
                let mut outfile = File::create(&outpath)?;
                std::io::copy(&mut file, &mut outfile)?;
            }
        }

        Ok(())
    }

    /// Deletes a backup file
    pub fn delete_backup(server_dir: &Path, file_name: &str) -> Result<()> {
        SecurityPolicy::validate_file_name(file_name)?;
        let backup_path = server_dir.join("backups").join(file_name);
        let validated = SecurityPolicy::validate_path_within_root(server_dir, &backup_path)?;
        if validated.exists() {
            std::fs::remove_file(validated)?;
        }
        Ok(())
    }

    /// Prunes backups exceeding `backup_retention_max_count` (newest-first) or `backup_retention_max_days`.
    /// Passing `0` or `None` for either threshold disables that constraint cleanly.
    pub fn prune_backups(
        db: &Database,
        profile: &ServerProfile,
        now_ts: i64,
        protect_backup_id: Option<&str>,
    ) -> Result<PruneBackupsResult> {
        let max_count = profile.backup_retention_max_count.filter(|c| *c > 0);
        let max_days = profile.backup_retention_max_days.filter(|d| *d > 0);
        if max_count.is_none() && max_days.is_none() {
            return Ok(PruneBackupsResult {
                deleted_count: 0,
                freed_bytes: 0,
                deleted_files: Vec::new(),
            });
        }

        let backups = db.list_backups(&profile.id)?;
        let raw_dir = profile
            .server_dir
            .strip_prefix(r"\\?\")
            .unwrap_or(&profile.server_dir);
        let server_dir = Path::new(raw_dir);

        let mut deleted_files = Vec::new();
        let mut freed_bytes = 0u64;

        for (idx, rec) in backups.into_iter().enumerate() {
            if protect_backup_id == Some(rec.id.as_str()) {
                continue;
            }
            if protect_backup_id.is_some() && idx == 0 {
                continue;
            }

            let exceeds_count = max_count.map(|limit| idx >= limit as usize).unwrap_or(false);
            let exceeds_age = max_days
                .map(|days| now_ts.saturating_sub(rec.created_at) > (days as i64) * 86_400)
                .unwrap_or(false);

            if !exceeds_count && !exceeds_age {
                continue;
            }

            let mut disk_size = rec.file_size_bytes;
            if server_dir.exists() {
                if let Ok(validated_zip) = SecurityPolicy::validate_path_within_root(
                    server_dir,
                    &server_dir.join("backups").join(&rec.file_name),
                ) {
                    if validated_zip.exists() {
                        if let Ok(meta) = std::fs::metadata(&validated_zip) {
                            disk_size = meta.len();
                        }
                        std::fs::remove_file(validated_zip)?;
                    }
                }
            }

            db.delete_backup(&rec.id)?;
            freed_bytes = freed_bytes.saturating_add(disk_size);
            deleted_files.push(rec.file_name);
        }

        let deleted_count = deleted_files.len();
        if deleted_count > 0 {
            let _ = db.record_operation(
                Some(&profile.id),
                "prune_backups",
                &format!(
                    "Pruned {} old backup(s), freed {:.2} MB",
                    deleted_count,
                    freed_bytes as f64 / 1_048_576.0
                ),
                true,
            );
        }

        Ok(PruneBackupsResult {
            deleted_count,
            freed_bytes,
            deleted_files,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::ServerType;

    #[test]
    fn test_backup_retention_pruning_by_count_and_age() {
        let dir = std::env::temp_dir().join(format!("mcset_bk_prune_{}", uuid::Uuid::new_v4()));
        let srv_dir = dir.join("srv");
        std::fs::create_dir_all(srv_dir.join("backups")).unwrap();

        let db = Database::new(dir.join("mcset.sqlite")).unwrap();
        let profile = ServerProfile {
            id: "srv-prune".to_string(),
            name: "Prune Test".to_string(),
            server_type: ServerType::Paper,
            minecraft_version: "1.21.4".to_string(),
            java_path: None,
            min_ram_mb: 1024,
            max_ram_mb: 2048,
            jvm_flags: "-XX:+UseG1GC".to_string(),
            server_dir: srv_dir.to_string_lossy().to_string(),
            jar_file: "server.jar".to_string(),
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
            backup_retention_max_count: Some(2),
            backup_retention_max_days: Some(7),
            created_at: 1000,
            updated_at: 1000,
        };
        db.insert_server(&profile).unwrap();

        let now = 1_000_000_i64;
        // 4 backups: #0 newest (just created), #1 recent (1 day ago), #2 within 7d but exceeds max_count=2, #3 expired (10 days ago)
        let records = [
            ("bk-0", "backup_0.zip", now, 1024u64),
            ("bk-1", "backup_1.zip", now - 86_400, 2048u64),
            ("bk-2", "backup_2.zip", now - 2 * 86_400, 3072u64),
            ("bk-3", "backup_3.zip", now - 10 * 86_400, 4096u64),
        ];
        for (id, fname, ts, sz) in records {
            std::fs::write(srv_dir.join("backups").join(fname), vec![0u8; sz as usize]).unwrap();
            db.insert_backup(&BackupRecord {
                id: id.to_string(),
                server_id: profile.id.clone(),
                file_name: fname.to_string(),
                file_size_bytes: sz,
                created_at: ts,
                description: "test".to_string(),
            })
            .unwrap();
        }

        let res = BackupManager::prune_backups(&db, &profile, now, Some("bk-0")).unwrap();
        assert_eq!(res.deleted_count, 2);
        assert_eq!(res.freed_bytes, 3072 + 4096);
        assert!(!srv_dir.join("backups").join("backup_2.zip").exists());
        assert!(!srv_dir.join("backups").join("backup_3.zip").exists());
        assert!(srv_dir.join("backups").join("backup_0.zip").exists());
        assert!(srv_dir.join("backups").join("backup_1.zip").exists());
        assert_eq!(db.list_backups(&profile.id).unwrap().len(), 2);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
