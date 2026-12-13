use crate::database::Database;
use crate::models::{WebDashboardConfig, WebDashboardStatus, WebRole, WebUserPublic};
use crate::telemetry::TelemetryHub;
use anyhow::{Result, anyhow};
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{Request, State, WebSocketUpgrade};
use axum::http::{HeaderMap, Method, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Header, Validation, decode, encode};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::future::Future;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use subtle::ConstantTimeEq;
use tauri::AppHandle;
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;
use tower_http::cors::{Any, CorsLayer};

pub type WebInvokeHandler = Arc<
    dyn Fn(String, serde_json::Value) -> Pin<Box<dyn Future<Output = Result<serde_json::Value, String>> + Send>>
        + Send
        + Sync,
>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JwtClaims {
    pub sub: String,
    pub username: String,
    pub role: WebRole,
    pub exp: usize,
    pub iat: usize,
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct LoginResponse {
    pub token: String,
    pub user: WebUserPublic,
}

#[derive(Debug, Deserialize)]
pub struct InvokeRequest {
    pub command: String,
    #[serde(default)]
    pub args: serde_json::Value,
}

#[derive(Debug, Serialize)]
pub struct InvokeResponse {
    pub ok: bool,
    pub data: Option<serde_json::Value>,
    pub error: Option<String>,
}

#[derive(Clone)]
struct ServerInnerState {
    db: Database,
    telemetry: TelemetryHub,
    app: AppHandle,
    jwt_secret: String,
    bind_host: String,
    invoke_handler: WebInvokeHandler,
}

#[derive(Clone)]
pub struct WebDashboardManager {
    db: Database,
    telemetry: TelemetryHub,
    active_cancel: Arc<Mutex<Option<CancellationToken>>>,
    last_error: Arc<Mutex<Option<String>>>,
    bound_config: Arc<Mutex<Option<WebDashboardConfig>>>,
}

impl WebDashboardManager {
    pub fn new(db: Database, telemetry: TelemetryHub) -> Self {
        Self {
            db,
            telemetry,
            active_cancel: Arc::new(Mutex::new(None)),
            last_error: Arc::new(Mutex::new(None)),
            bound_config: Arc::new(Mutex::new(None)),
        }
    }

    pub fn load_config(&self) -> WebDashboardConfig {
        let enabled = self
            .db
            .get_setting("web_dashboard_enabled")
            .ok()
            .flatten()
            .map(|v| v == "true" || v == "1")
            .unwrap_or(false);
        let bind_host = self
            .db
            .get_setting("web_dashboard_bind_host")
            .ok()
            .flatten()
            .filter(|s| s == "127.0.0.1" || s == "0.0.0.0")
            .unwrap_or_else(|| "127.0.0.1".to_string());
        let port = self
            .db
            .get_setting("web_dashboard_port")
            .ok()
            .flatten()
            .and_then(|s| s.parse::<u16>().ok())
            .filter(|p| *p >= 1024)
            .unwrap_or(8765);

        WebDashboardConfig {
            enabled,
            bind_host,
            port,
        }
    }

    pub fn save_config(&self, cfg: &WebDashboardConfig) -> Result<()> {
        if cfg.port < 1024 {
            return Err(anyhow!("Web dashboard port must be between 1024 and 65535"));
        }
        if cfg.bind_host != "127.0.0.1" && cfg.bind_host != "0.0.0.0" {
            return Err(anyhow!("Bind host must be '127.0.0.1' or '0.0.0.0'"));
        }
        self.db.set_setting(
            "web_dashboard_enabled",
            if cfg.enabled { "true" } else { "false" },
        )?;
        self.db
            .set_setting("web_dashboard_bind_host", &cfg.bind_host)?;
        self.db
            .set_setting("web_dashboard_port", &cfg.port.to_string())?;
        Ok(())
    }

    pub fn get_or_create_jwt_secret(&self) -> Result<String> {
        if let Some(secret) = self.db.get_setting("web_dashboard_jwt_secret")? {
            if secret.len() >= 32 {
                return Ok(secret);
            }
        }
        let mut bytes = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut bytes);
        let secret = hex::encode(bytes);
        self.db.set_setting("web_dashboard_jwt_secret", &secret)?;
        Ok(secret)
    }

    pub fn stop(&self) {
        if let Some(tok) = self.active_cancel.lock().unwrap().take() {
            tok.cancel();
        }
        *self.bound_config.lock().unwrap() = None;
    }

    pub fn is_running(&self) -> bool {
        self.active_cancel.lock().unwrap().is_some()
    }

    pub fn status(&self, lan_ip: Option<&str>) -> WebDashboardStatus {
        let cfg = self.load_config();
        let active_cfg = self.bound_config.lock().unwrap().clone().unwrap_or_else(|| cfg.clone());
        let running = self.is_running();
        let mut urls = Vec::new();
        if running {
            urls.push(format!("http://127.0.0.1:{}", active_cfg.port));
            if active_cfg.bind_host == "0.0.0.0" {
                if let Some(lan) = lan_ip {
                    urls.push(format!("http://{}:{}", lan, active_cfg.port));
                }
            }
        }

        WebDashboardStatus {
            enabled: cfg.enabled,
            running,
            bind_host: cfg.bind_host,
            port: cfg.port,
            urls,
            user_count: self.db.count_web_users().unwrap_or(0),
            last_error: self.last_error.lock().unwrap().clone(),
        }
    }

    pub async fn start_if_enabled(&self, app: AppHandle, invoke_handler: WebInvokeHandler) {
        let cfg = self.load_config();
        if !cfg.enabled {
            self.stop();
            return;
        }
        if let Err(err) = self.start(cfg, app, invoke_handler).await {
            log::error!("[WebDashboard] Failed to start embedded axum server: {}", err);
            *self.last_error.lock().unwrap() = Some(err.to_string());
        }
    }

    pub async fn start(
        &self,
        cfg: WebDashboardConfig,
        app: AppHandle,
        invoke_handler: WebInvokeHandler,
    ) -> Result<()> {
        self.stop();
        *self.last_error.lock().unwrap() = None;

        if cfg.port < 1024 {
            return Err(anyhow!("Port must be >= 1024"));
        }

        let addr_str = format!("{}:{}", cfg.bind_host, cfg.port);
        let addr: SocketAddr = addr_str
            .parse()
            .map_err(|e| anyhow!("Invalid bind address '{}': {}", addr_str, e))?;

        let listener = TcpListener::bind(addr)
            .await
            .map_err(|e| anyhow!("Failed binding LAN dashboard on {}: {}", addr, e))?;

        let jwt_secret = self.get_or_create_jwt_secret()?;
        let state = ServerInnerState {
            db: self.db.clone(),
            telemetry: self.telemetry.clone(),
            app,
            jwt_secret,
            bind_host: cfg.bind_host.clone(),
            invoke_handler,
        };

        let protected_api = Router::new()
            .route("/auth/me", get(auth_me_handler))
            .route("/invoke", post(invoke_handler_route))
            .layer(middleware::from_fn_with_state(state.clone(), jwt_auth_middleware));

        let cors = CorsLayer::new()
            .allow_origin(Any)
            .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
            .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE]);

        let router = Router::new()
            .route("/api/health", get(|| async { Json(serde_json::json!({ "ok": true })) }))
            .route("/api/auth/status", get(auth_status_handler))
            .route("/api/auth/local-session", post(local_session_handler))
            .route("/api/auth/setup", post(setup_admin_handler))
            .route("/api/auth/login", post(login_handler))
            .route("/api/ws", get(ws_handler))
            .nest("/api", protected_api)
            .fallback(static_asset_handler)
            .layer(cors)
            .with_state(state);

        let cancel = CancellationToken::new();
        {
            *self.active_cancel.lock().unwrap() = Some(cancel.clone());
            *self.bound_config.lock().unwrap() = Some(cfg.clone());
        }

        let last_err = self.last_error.clone();
        let active_cancel = self.active_cancel.clone();
        let bound_cfg = self.bound_config.clone();

        tokio::spawn(async move {
            log::info!("[WebDashboard] Embedded axum server listening on http://{}", addr);
            let server = axum::serve(listener, router).with_graceful_shutdown(async move {
                cancel.cancelled().await;
            });

            if let Err(err) = server.await {
                log::error!("[WebDashboard] Server error: {}", err);
                *last_err.lock().unwrap() = Some(err.to_string());
            }

            *active_cancel.lock().unwrap() = None;
            *bound_cfg.lock().unwrap() = None;
        });

        Ok(())
    }
}

// -----------------------------------------------------------------------------
// Password Hashing (CSPRNG Salt + Stretched SHA-256 + Constant-Time Eq) & JWT
// -----------------------------------------------------------------------------

pub fn hash_password_salted(password: &str) -> (String, String) {
    let mut salt_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt_bytes);
    let salt = hex::encode(salt_bytes);
    let digest = stretch_password_digest(&salt, password);
    (digest, salt)
}

pub fn verify_password_salted(password: &str, salt: &str, stored_hex: &str) -> bool {
    let candidate = stretch_password_digest(salt, password);
    let a = candidate.as_bytes();
    let b = stored_hex.as_bytes();
    a.len() == b.len() && bool::from(a.ct_eq(b))
}

fn stretch_password_digest(salt: &str, password: &str) -> String {
    let mut hash = {
        let mut hasher = Sha256::new();
        hasher.update(salt.as_bytes());
        hasher.update(b":mcset:");
        hasher.update(password.as_bytes());
        hasher.finalize().to_vec()
    };
    for _ in 0..10_000 {
        let mut hasher = Sha256::new();
        hasher.update(&hash);
        hasher.update(salt.as_bytes());
        hash = hasher.finalize().to_vec();
    }
    hex::encode(hash)
}

pub fn issue_jwt(user_id: &str, username: &str, role: WebRole, secret: &str) -> Result<String> {
    let now = chrono::Utc::now().timestamp() as usize;
    let claims = JwtClaims {
        sub: user_id.to_string(),
        username: username.to_string(),
        role,
        iat: now,
        exp: now + 24 * 3600,
    };
    encode(
        &Header::new(Algorithm::HS256),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
    .map_err(|e| anyhow!("Failed signing JWT: {}", e))
}

pub fn verify_jwt(token: &str, secret: &str) -> Result<JwtClaims> {
    let mut validation = Validation::new(Algorithm::HS256);
    validation.validate_exp = true;
    decode::<JwtClaims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &validation,
    )
    .map(|data| data.claims)
    .map_err(|e| anyhow!("Invalid or expired token: {}", e))
}

/// Strict RBAC allowlist mapping Tauri commands callable via LAN `/api/invoke` to minimum required role.
/// Desktop-only / credential-sensitive / update commands return `None` and are denied remotely.
pub fn required_role_for_command(cmd: &str) -> Option<WebRole> {
    match cmd {
        // Viewer (Read-only inspection)
        "list_servers"
        | "get_server"
        | "get_server_status"
        | "get_server_logs"
        | "get_telemetry_history"
        | "get_system_memory_info"
        | "get_server_config"
        | "list_extensions"
        | "list_backups"
        | "list_operations"
        | "list_task_chains"
        | "get_latest_crash"
        | "get_latest_triage"
        | "get_portal_status"
        | "get_portal_logs"
        | "get_network_addresses"
        | "get_server_player_data"
        | "get_world_info"
        | "list_server_dir"
        | "read_text_file"
        | "read_raw_config"
        | "detect_java_runtimes"
        | "get_minecraft_versions"
        | "get_minecraft_required_java"
        | "get_geyser_status"
        | "get_background_service_status" => Some(WebRole::Viewer),

        // Operator (Lifecycle, console, backups, sleep/wake, task chain execution, stack controls)
        "start_server"
        | "stop_server"
        | "restart_server"
        | "send_console_command"
        | "trigger_tps_probe"
        | "put_server_to_sleep"
        | "wake_server_from_sleep"
        | "start_server_stack"
        | "stop_server_stack"
        | "disable_mod_and_restart"
        | "toggle_extension"
        | "create_backup"
        | "run_task_chain_now"
        | "toggle_task_chain"
        | "prune_server_backups"
        | "start_portal_tunnel"
        | "stop_portal_tunnel"
        | "verify_portal_connectivity"
        | "toggle_server_whitelist"
        | "add_server_whitelist"
        | "remove_server_whitelist"
        | "kick_server_player" => Some(WebRole::Operator),

        // Admin (Config edits, server creation/deletion, task chain authoring, player bans/ops, file mutations)
        "create_server"
        | "update_server_profile"
        | "delete_server"
        | "update_server_group"
        | "propose_server_config"
        | "apply_server_config"
        | "write_raw_config"
        | "remove_extension"
        | "install_modrinth_extension"
        | "restore_backup"
        | "delete_backup"
        | "update_backup_retention"
        | "toggle_geyser_crossplay"
        | "create_task_chain"
        | "update_task_chain"
        | "delete_task_chain"
        | "save_text_file"
        | "delete_server_path"
        | "create_server_folder"
        | "add_server_op"
        | "remove_server_op"
        | "ban_server_player"
        | "unban_server_player"
        | "reset_dimension" => Some(WebRole::Admin),

        // Explicit default deny for desktop-only/auth/API-key/updater commands
        _ => None,
    }
}

async fn auth_status_handler(State(state): State<ServerInnerState>) -> Response {
    let user_count = state.db.count_web_users().unwrap_or(0);
    let is_localhost_only = state.bind_host == "127.0.0.1";
    Json(serde_json::json!({
        "ok": true,
        "bind_host": state.bind_host,
        "user_count": user_count,
        "needs_setup": user_count == 0,
        "local_auto_login": is_localhost_only && user_count == 0,
    }))
    .into_response()
}

async fn local_session_handler(State(state): State<ServerInnerState>) -> Response {
    let user_count = state.db.count_web_users().unwrap_or(0);
    if state.bind_host != "127.0.0.1" || user_count > 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({
                "error": "Passwordless local session is only enabled when bound to 127.0.0.1 with 0 configured accounts"
            })),
        )
            .into_response();
    }

    match issue_jwt("local-admin", "local", WebRole::Admin, &state.jwt_secret) {
        Ok(token) => Json(LoginResponse {
            token,
            user: WebUserPublic {
                id: "local-admin".to_string(),
                username: "local".to_string(),
                role: WebRole::Admin,
                created_at: chrono::Utc::now().timestamp(),
            },
        })
        .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn setup_admin_handler(
    State(state): State<ServerInnerState>,
    Json(req): Json<LoginRequest>,
) -> Response {
    let user_count = state.db.count_web_users().unwrap_or(0);
    if user_count > 0 {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({
                "error": "An account already exists. Please sign in with your credentials."
            })),
        )
            .into_response();
    }

    let username = req.username.trim();
    if username.len() < 2 || username.len() > 32 {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Username must be 2–32 characters" })),
        )
            .into_response();
    }
    if req.password.len() < 6 {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Password must be at least 6 characters" })),
        )
            .into_response();
    }

    let id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now().timestamp();
    let (hash, salt) = hash_password_salted(&req.password);
    if let Err(e) = state
        .db
        .insert_web_user(&id, username, &hash, &salt, WebRole::Admin, now)
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response();
    }

    match issue_jwt(&id, username, WebRole::Admin, &state.jwt_secret) {
        Ok(token) => Json(LoginResponse {
            token,
            user: WebUserPublic {
                id,
                username: username.to_string(),
                role: WebRole::Admin,
                created_at: now,
            },
        })
        .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn login_handler(
    State(state): State<ServerInnerState>,
    Json(req): Json<LoginRequest>,
) -> Response {
    let username = req.username.trim();
    if username.is_empty() || req.password.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Username and password are required" })),
        )
            .into_response();
    }

    let user_opt = match state.db.get_web_user_by_username(username) {
        Ok(u) => u,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": e.to_string() })),
            )
                .into_response();
        }
    };

    let Some(user) = user_opt else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Invalid username or password" })),
        )
            .into_response();
    };

    if !verify_password_salted(&req.password, &user.salt, &user.password_hash) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Invalid username or password" })),
        )
            .into_response();
    }

    match issue_jwt(&user.id, &user.username, user.role, &state.jwt_secret) {
        Ok(token) => Json(LoginResponse {
            token,
            user: WebUserPublic {
                id: user.id,
                username: user.username,
                role: user.role,
                created_at: user.created_at,
            },
        })
        .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn jwt_auth_middleware(
    State(state): State<ServerInnerState>,
    headers: HeaderMap,
    mut request: Request,
    next: Next,
) -> Response {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(|s| s.trim());

    let Some(tok) = token else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Missing Authorization Bearer token" })),
        )
            .into_response();
    };

    match verify_jwt(tok, &state.jwt_secret) {
        Ok(claims) => {
            request.extensions_mut().insert(claims);
            next.run(request).await
        }
        Err(_) => (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Invalid or expired session token" })),
        )
            .into_response(),
    }
}

async fn auth_me_handler(request: Request) -> Response {
    if let Some(claims) = request.extensions().get::<JwtClaims>() {
        Json(serde_json::json!({
            "id": claims.sub,
            "username": claims.username,
            "role": claims.role,
        }))
        .into_response()
    } else {
        StatusCode::UNAUTHORIZED.into_response()
    }
}

async fn invoke_handler_route(
    State(state): State<ServerInnerState>,
    claims: axum::Extension<JwtClaims>,
    Json(req): Json<InvokeRequest>,
) -> Response {
    let Some(required_role) = required_role_for_command(&req.command) else {
        return (
            StatusCode::FORBIDDEN,
            Json(InvokeResponse {
                ok: false,
                data: None,
                error: Some(format!(
                    "Command '{}' is restricted to local desktop access",
                    req.command
                )),
            }),
        )
            .into_response();
    };

    if claims.role < required_role {
        return (
            StatusCode::FORBIDDEN,
            Json(InvokeResponse {
                ok: false,
                data: None,
                error: Some(format!(
                    "Insufficient permissions: '{}' requires {:?} role (signed in as {:?})",
                    req.command, required_role, claims.role
                )),
            }),
        )
            .into_response();
    }

    match (state.invoke_handler)(req.command, req.args).await {
        Ok(data) => Json(InvokeResponse {
            ok: true,
            data: Some(data),
            error: None,
        })
        .into_response(),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(InvokeResponse {
                ok: false,
                data: None,
                error: Some(err),
            }),
        )
            .into_response(),
    }
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<ServerInnerState>,
    uri: Uri,
) -> Response {
    let query_token = uri.query().and_then(|q| {
        q.split('&')
            .filter_map(|kv| kv.split_once('='))
            .find(|(k, _)| *k == "token")
            .map(|(_, v)| v.to_string())
    });

    ws.on_upgrade(move |socket| handle_ws_connection(socket, state, query_token))
}

async fn handle_ws_connection(
    mut socket: WebSocket,
    state: ServerInnerState,
    initial_token: Option<String>,
) {
    // Authenticate either via query token or initial `{ "type": "auth", "token": "..." }` frame
    let authenticated = if let Some(tok) = initial_token {
        verify_jwt(&tok, &state.jwt_secret).is_ok()
    } else {
        let auth_res = tokio::time::timeout(std::time::Duration::from_secs(5), socket.recv()).await;
        match auth_res {
            Ok(Some(Ok(Message::Text(txt)))) => serde_json::from_str::<serde_json::Value>(&txt)
                .ok()
                .and_then(|v| {
                    if v.get("type").and_then(|t| t.as_str()) == Some("auth") {
                        v.get("token").and_then(|t| t.as_str()).map(|s| s.to_string())
                    } else {
                        None
                    }
                })
                .map(|tok| verify_jwt(&tok, &state.jwt_secret).is_ok())
                .unwrap_or(false),
            _ => false,
        }
    };

    if !authenticated {
        let _ = socket
            .send(Message::Text(
                serde_json::json!({ "event": "auth-error", "payload": { "error": "Unauthorized" } })
                    .to_string(),
            ))
            .await;
        let _ = socket.close().await;
        return;
    }

    let _ = socket
        .send(Message::Text(
            serde_json::json!({ "event": "ws-ready", "payload": { "ok": true } }).to_string(),
        ))
        .await;

    let mut rx = state.telemetry.subscribe_ws();

    loop {
        tokio::select! {
            recv_evt = rx.recv() => {
                match recv_evt {
                    Ok(envelope) => {
                        if let Ok(json_str) = serde_json::to_string(&envelope) {
                            if socket.send(Message::Text(json_str)).await.is_err() {
                                break;
                            }
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
            client_msg = socket.recv() => {
                match client_msg {
                    Some(Ok(Message::Ping(p))) => {
                        let _ = socket.send(Message::Pong(p)).await;
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
        }
    }
}

async fn static_asset_handler(State(state): State<ServerInnerState>, uri: Uri) -> Response {
    let raw_path = uri.path().trim_start_matches('/');
    let rel = if raw_path.is_empty() {
        "index.html"
    } else {
        raw_path
    };

    // Guard encoded or literal path traversal across platforms
    let lower = rel.to_ascii_lowercase();
    if rel.contains("..") || rel.contains('\\') || lower.contains("%2e") || lower.contains("%5c") {
        return StatusCode::BAD_REQUEST.into_response();
    }

    let is_explicit_asset = rel.starts_with("assets/")
        || matches!(
            std::path::Path::new(rel)
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or(""),
            "js" | "mjs" | "css" | "png" | "svg" | "ico" | "woff2" | "map"
        );

    let candidates: &[&str] = if is_explicit_asset {
        &[rel]
    } else {
        &[rel, "index.html"]
    };

    for candidate_rel in candidates {
        // In release packages, prefer embedded Tauri assets so stale CWD dist/ never overrides the bundle
        if !cfg!(debug_assertions) {
            if let Some(asset) = state.app.asset_resolver().get((*candidate_rel).to_string()) {
                return ([(header::CONTENT_TYPE, asset.mime_type)], asset.bytes).into_response();
            }
        }

        for base in ["dist", "../dist"] {
            let disk_path = PathBuf::from(base).join(candidate_rel);
            if disk_path.is_file() {
                if let Ok(bytes) = tokio::fs::read(&disk_path).await {
                    let mime = guess_mime_type(candidate_rel);
                    return ([(header::CONTENT_TYPE, mime)], bytes).into_response();
                }
            }
        }

        if cfg!(debug_assertions) {
            if let Some(asset) = state.app.asset_resolver().get((*candidate_rel).to_string()) {
                return ([(header::CONTENT_TYPE, asset.mime_type)], asset.bytes).into_response();
            }
        }
    }

    if is_explicit_asset {
        return StatusCode::NOT_FOUND.into_response();
    }

    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
        "<!doctype html><html><body style='background:#030712;color:#e2e8f0;font-family:sans-serif;padding:2rem'><h2>MCSet Web Dashboard API Active</h2><p>Build the frontend with <code>npm run build</code> or launch packaged MCSet to serve the full Web UI.</p></body></html>",
    )
        .into_response()
}

fn guess_mime_type(path: &str) -> &'static str {
    if path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if path.ends_with(".js") || path.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if path.ends_with(".json") {
        "application/json"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".png") {
        "image/png"
    } else if path.ends_with(".ico") {
        "image/x-icon"
    } else if path.ends_with(".woff2") {
        "font/woff2"
    } else {
        "application/octet-stream"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_salted_password_and_constant_time_verify() {
        let (hash, salt) = hash_password_salted("SuperSecret123!");
        assert!(verify_password_salted("SuperSecret123!", &salt, &hash));
        assert!(!verify_password_salted("WrongPassword", &salt, &hash));
    }

    #[test]
    fn test_jwt_roundtrip_and_rbac_matrix() {
        let secret = "0123456789abcdef0123456789abcdef";
        let tok = issue_jwt("u-1", "alice", WebRole::Operator, secret).unwrap();
        let claims = verify_jwt(&tok, secret).unwrap();
        assert_eq!(claims.username, "alice");
        assert_eq!(claims.role, WebRole::Operator);

        assert_eq!(required_role_for_command("list_servers"), Some(WebRole::Viewer));
        assert_eq!(required_role_for_command("get_geyser_status"), Some(WebRole::Viewer));
        assert_eq!(required_role_for_command("start_server"), Some(WebRole::Operator));
        assert_eq!(required_role_for_command("prune_server_backups"), Some(WebRole::Operator));
        assert_eq!(required_role_for_command("delete_server"), Some(WebRole::Admin));
        assert_eq!(required_role_for_command("toggle_geyser_crossplay"), Some(WebRole::Admin));
        assert_eq!(required_role_for_command("minimize_to_tray"), None);
        assert_eq!(required_role_for_command("save_ai_config"), None);
        assert_eq!(required_role_for_command("create_web_user"), None);
    }
}
