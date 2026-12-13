use crate::models::{
    BackupRecord, OperationRecord, ServerProfile, ServerType, TaskChain, TaskChainStep, WebRole,
    WebUserPublic,
};
use anyhow::{Result, anyhow};
use rusqlite::{Connection, Row, params};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone)]
pub struct StoredWebUser {
    pub id: String,
    pub username: String,
    pub password_hash: String,
    pub salt: String,
    pub role: WebRole,
    pub created_at: i64,
}

#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
}

impl Database {
    pub fn new(db_path: PathBuf) -> Result<Self> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        let conn = Connection::open(&db_path)
            .map_err(|e| anyhow!("Failed to open SQLite database at {:?}: {}", db_path, e))?;

        let db = Database {
            conn: Arc::new(Mutex::new(conn)),
        };

        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap();

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA busy_timeout = 5000;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS servers (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                server_type TEXT NOT NULL,
                minecraft_version TEXT NOT NULL,
                java_path TEXT,
                min_ram_mb INTEGER NOT NULL,
                max_ram_mb INTEGER NOT NULL,
                jvm_flags TEXT NOT NULL,
                server_dir TEXT NOT NULL,
                jar_file TEXT NOT NULL,
                port INTEGER NOT NULL,
                eula_accepted INTEGER NOT NULL DEFAULT 0,
                autostart INTEGER NOT NULL DEFAULT 0,
                group_id TEXT,
                group_name TEXT,
                stack_role TEXT,
                auto_restart INTEGER NOT NULL DEFAULT 1,
                auto_sleep_enabled INTEGER NOT NULL DEFAULT 0,
                auto_sleep_idle_minutes INTEGER NOT NULL DEFAULT 15,
                sleep_motd TEXT,
                backup_retention_max_count INTEGER DEFAULT 10,
                backup_retention_max_days INTEGER DEFAULT 30,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS backups (
                id TEXT PRIMARY KEY,
                server_id TEXT NOT NULL,
                file_name TEXT NOT NULL,
                file_size_bytes INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                description TEXT NOT NULL,
                FOREIGN KEY(server_id) REFERENCES servers(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS operation_history (
                id TEXT PRIMARY KEY,
                server_id TEXT,
                operation_type TEXT NOT NULL,
                details TEXT NOT NULL,
                success INTEGER NOT NULL,
                timestamp INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS task_chains (
                id TEXT PRIMARY KEY,
                server_id TEXT NOT NULL,
                name TEXT NOT NULL,
                cron_expr TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                steps_json TEXT NOT NULL,
                last_run_at INTEGER,
                last_status TEXT,
                last_error TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                FOREIGN KEY(server_id) REFERENCES servers(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS web_users (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                role TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );
            ",
        )?;

        // Safe incremental column migrations for pre-existing databases
        let mut existing_cols = HashSet::new();
        {
            let mut stmt = conn.prepare("PRAGMA table_info(servers)")?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
            for col in rows {
                existing_cols.insert(col?);
            }
        }

        let additions = [
            ("group_id", "TEXT"),
            ("group_name", "TEXT"),
            ("stack_role", "TEXT"),
            ("auto_restart", "INTEGER NOT NULL DEFAULT 1"),
            ("auto_sleep_enabled", "INTEGER NOT NULL DEFAULT 0"),
            ("auto_sleep_idle_minutes", "INTEGER NOT NULL DEFAULT 15"),
            ("sleep_motd", "TEXT"),
            ("backup_retention_max_count", "INTEGER DEFAULT 10"),
            ("backup_retention_max_days", "INTEGER DEFAULT 30"),
        ];

        for (col_name, col_def) in additions {
            if !existing_cols.contains(col_name) {
                conn.execute(
                    &format!("ALTER TABLE servers ADD COLUMN {} {}", col_name, col_def),
                    [],
                )?;
            }
        }

        Ok(())
    }

    fn row_to_server_profile(row: &Row<'_>) -> rusqlite::Result<ServerProfile> {
        let type_str: String = row.get(2)?;
        let server_type: ServerType =
            serde_json::from_str(&format!("\"{}\"", type_str)).unwrap_or(ServerType::Paper);
        let idle_raw: i64 = row.get(18)?;
        let auto_sleep_idle_minutes = idle_raw.clamp(1, 1440) as u16;

        Ok(ServerProfile {
            id: row.get(0)?,
            name: row.get(1)?,
            server_type,
            minecraft_version: row.get(3)?,
            java_path: row.get(4)?,
            min_ram_mb: row.get(5)?,
            max_ram_mb: row.get(6)?,
            jvm_flags: row.get(7)?,
            server_dir: row.get(8)?,
            jar_file: row.get(9)?,
            port: row.get(10)?,
            eula_accepted: row.get::<_, i32>(11)? != 0,
            autostart: row.get::<_, i32>(12)? != 0,
            group_id: row.get(13)?,
            group_name: row.get(14)?,
            stack_role: row.get(15)?,
            auto_restart: row.get::<_, i32>(16)? != 0,
            auto_sleep_enabled: row.get::<_, i32>(17)? != 0,
            auto_sleep_idle_minutes,
            sleep_motd: row.get(19)?,
            backup_retention_max_count: row.get::<_, Option<i64>>(20)?.map(|v| v.max(0) as u32),
            backup_retention_max_days: row.get::<_, Option<i64>>(21)?.map(|v| v.max(0) as u32),
            created_at: row.get(22)?,
            updated_at: row.get(23)?,
        })
    }

    pub fn insert_server(&self, profile: &ServerProfile) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let server_type_str = serde_json::to_string(&profile.server_type)?
            .trim_matches('"')
            .to_string();

        conn.execute(
            "INSERT INTO servers (
                id, name, server_type, minecraft_version, java_path,
                min_ram_mb, max_ram_mb, jvm_flags, server_dir, jar_file,
                port, eula_accepted, autostart, group_id, group_name, stack_role,
                auto_restart, auto_sleep_enabled, auto_sleep_idle_minutes, sleep_motd,
                backup_retention_max_count, backup_retention_max_days,
                created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24)",
            params![
                profile.id,
                profile.name,
                server_type_str,
                profile.minecraft_version,
                profile.java_path,
                profile.min_ram_mb,
                profile.max_ram_mb,
                profile.jvm_flags,
                profile.server_dir,
                profile.jar_file,
                profile.port,
                if profile.eula_accepted { 1 } else { 0 },
                if profile.autostart { 1 } else { 0 },
                profile.group_id,
                profile.group_name,
                profile.stack_role,
                if profile.auto_restart { 1 } else { 0 },
                if profile.auto_sleep_enabled { 1 } else { 0 },
                profile.auto_sleep_idle_minutes as i64,
                profile.sleep_motd,
                profile.backup_retention_max_count.map(|v| v as i64),
                profile.backup_retention_max_days.map(|v| v as i64),
                profile.created_at,
                profile.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn update_server(&self, profile: &ServerProfile) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let server_type_str = serde_json::to_string(&profile.server_type)?
            .trim_matches('"')
            .to_string();

        conn.execute(
            "UPDATE servers SET
                name = ?2,
                server_type = ?3,
                minecraft_version = ?4,
                java_path = ?5,
                min_ram_mb = ?6,
                max_ram_mb = ?7,
                jvm_flags = ?8,
                jar_file = ?9,
                port = ?10,
                eula_accepted = ?11,
                autostart = ?12,
                group_id = ?13,
                group_name = ?14,
                stack_role = ?15,
                auto_restart = ?16,
                auto_sleep_enabled = ?17,
                auto_sleep_idle_minutes = ?18,
                sleep_motd = ?19,
                backup_retention_max_count = ?20,
                backup_retention_max_days = ?21,
                updated_at = ?22
            WHERE id = ?1",
            params![
                profile.id,
                profile.name,
                server_type_str,
                profile.minecraft_version,
                profile.java_path,
                profile.min_ram_mb,
                profile.max_ram_mb,
                profile.jvm_flags,
                profile.jar_file,
                profile.port,
                if profile.eula_accepted { 1 } else { 0 },
                if profile.autostart { 1 } else { 0 },
                profile.group_id,
                profile.group_name,
                profile.stack_role,
                if profile.auto_restart { 1 } else { 0 },
                if profile.auto_sleep_enabled { 1 } else { 0 },
                profile.auto_sleep_idle_minutes as i64,
                profile.sleep_motd,
                profile.backup_retention_max_count.map(|v| v as i64),
                profile.backup_retention_max_days.map(|v| v as i64),
                profile.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn delete_server(&self, server_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM servers WHERE id = ?1", params![server_id])?;
        conn.execute(
            "DELETE FROM backups WHERE server_id = ?1",
            params![server_id],
        )?;
        Ok(())
    }

    pub fn get_server(&self, server_id: &str) -> Result<Option<ServerProfile>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, server_type, minecraft_version, java_path,
                    min_ram_mb, max_ram_mb, jvm_flags, server_dir, jar_file,
                    port, eula_accepted, autostart, group_id, group_name, stack_role,
                    auto_restart, auto_sleep_enabled, auto_sleep_idle_minutes, sleep_motd,
                    backup_retention_max_count, backup_retention_max_days,
                    created_at, updated_at
             FROM servers WHERE id = ?1",
        )?;

        let mut rows = stmt.query_map(params![server_id], Self::row_to_server_profile)?;
        if let Some(row) = rows.next() {
            Ok(Some(row?))
        } else {
            Ok(None)
        }
    }

    pub fn list_servers(&self) -> Result<Vec<ServerProfile>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, server_type, minecraft_version, java_path,
                    min_ram_mb, max_ram_mb, jvm_flags, server_dir, jar_file,
                    port, eula_accepted, autostart, group_id, group_name, stack_role,
                    auto_restart, auto_sleep_enabled, auto_sleep_idle_minutes, sleep_motd,
                    backup_retention_max_count, backup_retention_max_days,
                    created_at, updated_at
             FROM servers ORDER BY created_at DESC",
        )?;

        let rows = stmt.query_map([], Self::row_to_server_profile)?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }

    pub fn list_servers_by_group(&self, group_id: &str) -> Result<Vec<ServerProfile>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, server_type, minecraft_version, java_path,
                    min_ram_mb, max_ram_mb, jvm_flags, server_dir, jar_file,
                    port, eula_accepted, autostart, group_id, group_name, stack_role,
                    auto_restart, auto_sleep_enabled, auto_sleep_idle_minutes, sleep_motd,
                    backup_retention_max_count, backup_retention_max_days,
                    created_at, updated_at
             FROM servers WHERE group_id = ?1 ORDER BY created_at ASC",
        )?;

        let rows = stmt.query_map(params![group_id], Self::row_to_server_profile)?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }

    pub fn insert_backup(&self, record: &BackupRecord) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO backups (id, server_id, file_name, file_size_bytes, created_at, description)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                record.id,
                record.server_id,
                record.file_name,
                record.file_size_bytes as i64,
                record.created_at,
                record.description,
            ],
        )?;
        Ok(())
    }

    pub fn list_backups(&self, server_id: &str) -> Result<Vec<BackupRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, server_id, file_name, file_size_bytes, created_at, description
             FROM backups WHERE server_id = ?1 ORDER BY created_at DESC",
        )?;

        let rows = stmt.query_map(params![server_id], |row| {
            Ok(BackupRecord {
                id: row.get(0)?,
                server_id: row.get(1)?,
                file_name: row.get(2)?,
                file_size_bytes: row.get::<_, i64>(3)? as u64,
                created_at: row.get(4)?,
                description: row.get(5)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }

    pub fn delete_backup(&self, backup_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM backups WHERE id = ?1", params![backup_id])?;
        Ok(())
    }

    pub fn record_operation(
        &self,
        server_id: Option<&str>,
        operation_type: &str,
        details: &str,
        success: bool,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().timestamp();

        conn.execute(
            "INSERT INTO operation_history (id, server_id, operation_type, details, success, timestamp)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                id,
                server_id,
                operation_type,
                details,
                if success { 1 } else { 0 },
                now
            ],
        )?;
        Ok(())
    }

    pub fn list_operations(&self, server_id: Option<&str>) -> Result<Vec<OperationRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut list = Vec::new();

        if let Some(sid) = server_id {
            let mut stmt = conn.prepare(
                "SELECT id, server_id, operation_type, details, success, timestamp
                 FROM operation_history WHERE server_id = ?1 ORDER BY timestamp DESC LIMIT 100",
            )?;
            let rows = stmt.query_map(params![sid], |row| {
                Ok(OperationRecord {
                    id: row.get(0)?,
                    server_id: row.get(1)?,
                    operation_type: row.get(2)?,
                    details: row.get(3)?,
                    success: row.get::<_, i32>(4)? != 0,
                    timestamp: row.get(5)?,
                })
            })?;
            for r in rows {
                list.push(r?);
            }
        } else {
            let mut stmt = conn.prepare(
                "SELECT id, server_id, operation_type, details, success, timestamp
                 FROM operation_history ORDER BY timestamp DESC LIMIT 100",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok(OperationRecord {
                    id: row.get(0)?,
                    server_id: row.get(1)?,
                    operation_type: row.get(2)?,
                    details: row.get(3)?,
                    success: row.get::<_, i32>(4)? != 0,
                    timestamp: row.get(5)?,
                })
            })?;
            for r in rows {
                list.push(r?);
            }
        }

        Ok(list)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT value FROM settings WHERE key = ?1")?;
        let mut rows = stmt.query(params![key])?;
        if let Some(row) = rows.next()? {
            Ok(Some(row.get(0)?))
        } else {
            Ok(None)
        }
    }

    // -------------------------------------------------------------------------
    // Task Chains CRUD
    // -------------------------------------------------------------------------

    fn row_to_task_chain(row: &Row<'_>) -> rusqlite::Result<TaskChain> {
        let steps_json: String = row.get(5)?;
        let steps: Vec<TaskChainStep> = serde_json::from_str(&steps_json).unwrap_or_default();

        Ok(TaskChain {
            id: row.get(0)?,
            server_id: row.get(1)?,
            name: row.get(2)?,
            cron_expr: row.get(3)?,
            enabled: row.get::<_, i32>(4)? != 0,
            steps,
            last_run_at: row.get(6)?,
            last_status: row.get(7)?,
            last_error: row.get(8)?,
            created_at: row.get(9)?,
            updated_at: row.get(10)?,
        })
    }

    pub fn insert_task_chain(&self, chain: &TaskChain) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let steps_json = serde_json::to_string(&chain.steps)?;
        conn.execute(
            "INSERT INTO task_chains (
                id, server_id, name, cron_expr, enabled, steps_json,
                last_run_at, last_status, last_error, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                chain.id,
                chain.server_id,
                chain.name,
                chain.cron_expr,
                if chain.enabled { 1 } else { 0 },
                steps_json,
                chain.last_run_at,
                chain.last_status,
                chain.last_error,
                chain.created_at,
                chain.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn update_task_chain(&self, chain: &TaskChain) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let steps_json = serde_json::to_string(&chain.steps)?;
        conn.execute(
            "UPDATE task_chains SET
                name = ?2,
                cron_expr = ?3,
                enabled = ?4,
                steps_json = ?5,
                updated_at = ?6
             WHERE id = ?1",
            params![
                chain.id,
                chain.name,
                chain.cron_expr,
                if chain.enabled { 1 } else { 0 },
                steps_json,
                chain.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn update_task_chain_run_status(
        &self,
        chain_id: &str,
        last_run_at: i64,
        last_status: &str,
        last_error: Option<&str>,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE task_chains SET last_run_at = ?2, last_status = ?3, last_error = ?4 WHERE id = ?1",
            params![chain_id, last_run_at, last_status, last_error],
        )?;
        Ok(())
    }

    pub fn delete_task_chain(&self, chain_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM task_chains WHERE id = ?1", params![chain_id])?;
        Ok(())
    }

    pub fn get_task_chain(&self, chain_id: &str) -> Result<Option<TaskChain>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, server_id, name, cron_expr, enabled, steps_json,
                    last_run_at, last_status, last_error, created_at, updated_at
             FROM task_chains WHERE id = ?1",
        )?;
        let mut rows = stmt.query_map(params![chain_id], Self::row_to_task_chain)?;
        if let Some(row) = rows.next() {
            Ok(Some(row?))
        } else {
            Ok(None)
        }
    }

    pub fn list_task_chains(&self, server_id: &str) -> Result<Vec<TaskChain>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, server_id, name, cron_expr, enabled, steps_json,
                    last_run_at, last_status, last_error, created_at, updated_at
             FROM task_chains WHERE server_id = ?1 ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map(params![server_id], Self::row_to_task_chain)?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }

    pub fn list_all_enabled_task_chains(&self) -> Result<Vec<TaskChain>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, server_id, name, cron_expr, enabled, steps_json,
                    last_run_at, last_status, last_error, created_at, updated_at
             FROM task_chains WHERE enabled = 1 ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map([], Self::row_to_task_chain)?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }

    // -------------------------------------------------------------------------
    // Web Dashboard RBAC Users CRUD
    // -------------------------------------------------------------------------

    fn row_to_stored_web_user(row: &Row<'_>) -> rusqlite::Result<StoredWebUser> {
        let role_str: String = row.get(4)?;
        let role = match role_str.as_str() {
            "admin" => WebRole::Admin,
            "operator" => WebRole::Operator,
            _ => WebRole::Viewer,
        };
        Ok(StoredWebUser {
            id: row.get(0)?,
            username: row.get(1)?,
            password_hash: row.get(2)?,
            salt: row.get(3)?,
            role,
            created_at: row.get(5)?,
        })
    }

    pub fn insert_web_user(
        &self,
        id: &str,
        username: &str,
        password_hash: &str,
        salt: &str,
        role: WebRole,
        created_at: i64,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let role_str = match role {
            WebRole::Admin => "admin",
            WebRole::Operator => "operator",
            WebRole::Viewer => "viewer",
        };
        conn.execute(
            "INSERT INTO web_users (id, username, password_hash, salt, role, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, username, password_hash, salt, role_str, created_at],
        )?;
        Ok(())
    }

    pub fn get_web_user_by_username(&self, username: &str) -> Result<Option<StoredWebUser>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, username, password_hash, salt, role, created_at
             FROM web_users WHERE LOWER(username) = LOWER(?1)",
        )?;
        let mut rows = stmt.query_map(params![username], Self::row_to_stored_web_user)?;
        if let Some(row) = rows.next() {
            Ok(Some(row?))
        } else {
            Ok(None)
        }
    }

    pub fn list_web_users(&self) -> Result<Vec<WebUserPublic>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, username, password_hash, salt, role, created_at
             FROM web_users ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map([], Self::row_to_stored_web_user)?;
        let mut list = Vec::new();
        for r in rows {
            let u = r?;
            list.push(WebUserPublic {
                id: u.id,
                username: u.username,
                role: u.role,
                created_at: u.created_at,
            });
        }
        Ok(list)
    }

    pub fn update_web_user_role(&self, user_id: &str, role: WebRole) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let role_str = match role {
            WebRole::Admin => "admin",
            WebRole::Operator => "operator",
            WebRole::Viewer => "viewer",
        };
        conn.execute(
            "UPDATE web_users SET role = ?2 WHERE id = ?1",
            params![user_id, role_str],
        )?;
        Ok(())
    }

    pub fn update_web_user_password(
        &self,
        user_id: &str,
        password_hash: &str,
        salt: &str,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE web_users SET password_hash = ?2, salt = ?3 WHERE id = ?1",
            params![user_id, password_hash, salt],
        )?;
        Ok(())
    }

    pub fn delete_web_user(&self, user_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM web_users WHERE id = ?1", params![user_id])?;
        Ok(())
    }

    pub fn count_web_users(&self) -> Result<usize> {
        let conn = self.conn.lock().unwrap();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM web_users", [], |r| r.get(0))?;
        Ok(count as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_database_migration_and_task_chain_crud() {
        let dir = std::env::temp_dir().join(format!("mcset_db_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("mcset.sqlite");

        // Simulate a legacy DB schema missing new server columns
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch(
                "CREATE TABLE servers (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    server_type TEXT NOT NULL,
                    minecraft_version TEXT NOT NULL,
                    java_path TEXT,
                    min_ram_mb INTEGER NOT NULL,
                    max_ram_mb INTEGER NOT NULL,
                    jvm_flags TEXT NOT NULL,
                    server_dir TEXT NOT NULL,
                    jar_file TEXT NOT NULL,
                    port INTEGER NOT NULL,
                    eula_accepted INTEGER NOT NULL DEFAULT 0,
                    autostart INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL
                );
                INSERT INTO servers (id, name, server_type, minecraft_version, java_path, min_ram_mb, max_ram_mb, jvm_flags, server_dir, jar_file, port, eula_accepted, autostart, created_at, updated_at)
                VALUES ('srv1', 'Legacy', 'paper', '1.21.4', NULL, 1024, 2048, '-XX:+UseG1GC', '/tmp/s', 'paper.jar', 25565, 1, 0, 100, 100);",
            ).unwrap();
        }

        let db = Database::new(db_path).unwrap();
        let srv = db.get_server("srv1").unwrap().unwrap();
        assert_eq!(srv.name, "Legacy");
        assert!(srv.auto_restart);
        assert!(!srv.auto_sleep_enabled);
        assert_eq!(srv.auto_sleep_idle_minutes, 15);
        assert_eq!(srv.backup_retention_max_count, Some(10));
        assert_eq!(srv.backup_retention_max_days, Some(30));

        let chain = TaskChain {
            id: "chain-1".to_string(),
            server_id: "srv1".to_string(),
            name: "Nightly Backup & Restart".to_string(),
            cron_expr: "0 4 * * *".to_string(),
            enabled: true,
            steps: vec![
                TaskChainStep::SendCommand {
                    command: "/say Restarting...".to_string(),
                },
                TaskChainStep::Delay { seconds: 60 },
                TaskChainStep::CreateBackup {
                    description: Some("Pre-restart backup".to_string()),
                },
            ],
            last_run_at: None,
            last_status: None,
            last_error: None,
            created_at: 200,
            updated_at: 200,
        };
        db.insert_task_chain(&chain).unwrap();
        let listed = db.list_task_chains("srv1").unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].steps.len(), 3);

        db.insert_web_user("u1", "admin", "hash", "salt", WebRole::Admin, 100)
            .unwrap();
        assert_eq!(db.count_web_users().unwrap(), 1);
        assert_eq!(
            db.get_web_user_by_username("ADMIN").unwrap().unwrap().role,
            WebRole::Admin
        );

        let mut updated_srv = db.get_server("srv1").unwrap().unwrap();
        updated_srv.autostart = true;
        db.update_server(&updated_srv).unwrap();
        assert!(db.get_server("srv1").unwrap().unwrap().autostart);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
