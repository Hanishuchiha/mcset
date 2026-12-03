use anyhow::{Result, anyhow};
use sha2::{Digest, Sha256};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::Notify;
use url::Url;

const OPENROUTER_AUTH_URL: &str = "https://openrouter.ai/auth";
const OPENROUTER_KEYS_EXCHANGE_URL: &str = "https://openrouter.ai/api/v1/auth/keys";
const OPENROUTER_MODELS_URL: &str = "https://openrouter.ai/api/v1/models";
const OAUTH_TIMEOUT_SECS: u64 = 180;

pub const DEFAULT_OPENROUTER_MODEL: &str = "google/gemma-4-31b-it:free";

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct OpenRouterFreeModel {
    pub id: String,
    pub name: String,
    pub context_length: u64,
}

/// Replaces empty or retired OpenRouter free model IDs with the current recommended default.
pub fn normalize_openrouter_model(model: &str) -> String {
    let trimmed = model.trim();
    if trimmed.is_empty()
        || matches!(
            trimmed,
            "gpt-4o-mini"
                | "google/gemini-2.0-flash-exp:free"
                | "meta-llama/llama-3.3-70b-instruct:free"
        )
    {
        DEFAULT_OPENROUTER_MODEL.to_string()
    } else {
        trimmed.to_string()
    }
}

/// Fetches currently live free OpenRouter models that support MCP tool calling.
pub async fn fetch_live_free_models() -> Result<Vec<OpenRouterFreeModel>> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()?;

    let resp = client
        .get(OPENROUTER_MODELS_URL)
        .header("User-Agent", "MCSet/0.1.0")
        .send()
        .await
        .map_err(|e| anyhow!("Failed to fetch OpenRouter models: {}", e))?;

    if !resp.status().is_success() {
        return Err(anyhow!("OpenRouter models API returned HTTP {}", resp.status()));
    }

    let payload: serde_json::Value = resp.json().await?;
    let items = payload
        .get("data")
        .and_then(|v| v.as_array())
        .ok_or_else(|| anyhow!("Unexpected OpenRouter models payload"))?;

    let mut models = Vec::new();
    for item in items {
        let Some(id) = item.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        if !(id.ends_with(":free") || id == "openrouter/free") {
            continue;
        }
        // Exclude constrained tool-only models that cannot produce chat replies
        if id == "scaledown/toolcall:free" {
            continue;
        }
        let supports_tools = item
            .get("supported_parameters")
            .and_then(|v| v.as_array())
            .map(|arr| arr.iter().any(|p| p.as_str() == Some("tools")))
            .unwrap_or(false);
        if !supports_tools {
            continue;
        }

        let name = item
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(id)
            .to_string();
        let context_length = item
            .get("context_length")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);

        models.push(OpenRouterFreeModel {
            id: id.to_string(),
            name,
            context_length,
        });
    }

    let priority = |id: &str| -> u8 {
        match id {
            "google/gemma-4-31b-it:free" => 0,
            "google/gemma-4-26b-a4b-it:free" => 1,
            "nvidia/nemotron-3.5-lightning:free" => 2,
            "baidu/ernie-5.5-flash-preview:free" => 3,
            "openrouter/free" => 4,
            "nvidia/nemotron-3.5-super-vl:free" => 5,
            _ => 10,
        }
    };
    models.sort_by_key(|m| (priority(&m.id), m.name.clone()));

    Ok(models)
}

/// Encodes arbitrary bytes using unpadded URL-safe Base64 (RFC 4648 §5 / RFC 7636).
pub fn base64url_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::with_capacity((input.len() * 4).div_ceil(3));
    let mut i = 0;
    while i < input.len() {
        let b0 = input[i] as u32;
        let b1 = if i + 1 < input.len() { input[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < input.len() { input[i + 2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if i + 1 < input.len() {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        }
        if i + 2 < input.len() {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        }
        i += 3;
    }
    out
}

/// Generates a (code_verifier, code_challenge) pair using S256 PKCE.
pub fn generate_pkce_pair() -> (String, String) {
    let verifier = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let digest = Sha256::digest(verifier.as_bytes());
    let challenge = base64url_encode(&digest);
    (verifier, challenge)
}

/// Builds the OpenRouter browser authorization URL.
pub fn build_auth_url(callback_url: &str, code_challenge: &str) -> Result<String> {
    let mut url = Url::parse(OPENROUTER_AUTH_URL)?;
    url.query_pairs_mut()
        .append_pair("callback_url", callback_url)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256");
    Ok(url.to_string())
}

#[derive(Debug, PartialEq, Eq)]
enum CallbackParseResult {
    Ignore,
    Code(String),
    Error(String),
}

fn parse_http_callback(request_text: &str) -> CallbackParseResult {
    let first_line = match request_text.lines().next() {
        Some(line) => line,
        None => return CallbackParseResult::Ignore,
    };
    let mut parts = first_line.split_whitespace();
    let _method = parts.next();
    let target = match parts.next() {
        Some(t) => t,
        None => return CallbackParseResult::Ignore,
    };

    let parsed = match Url::parse(&format!("http://localhost{}", target)) {
        Ok(u) => u,
        Err(_) => return CallbackParseResult::Ignore,
    };

    if parsed.path() != "/callback" {
        return CallbackParseResult::Ignore;
    }

    let mut code: Option<String> = None;
    let mut error: Option<String> = None;
    let mut error_desc: Option<String> = None;

    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            "code" if !v.trim().is_empty() => code = Some(v.into_owned()),
            "error" => error = Some(v.into_owned()),
            "error_description" => error_desc = Some(v.into_owned()),
            _ => {}
        }
    }

    if let Some(err) = error {
        let msg = error_desc.unwrap_or(err);
        return CallbackParseResult::Error(msg);
    }

    match code {
        Some(c) => CallbackParseResult::Code(c),
        None => CallbackParseResult::Error("Missing authorization code in callback".to_string()),
    }
}

fn build_html_response(status: &str, title: &str, message: &str, is_success: bool) -> String {
    let accent = if is_success { "#10b981" } else { "#f43f5e" };
    let body = format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>{title}</title>
  <style>
    body {{
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #09090b;
      color: #f4f4f5;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }}
    .card {{
      max-width: 420px;
      padding: 32px;
      border-radius: 16px;
      background: #18181b;
      border: 1px solid #27272a;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0,0,0,0.5);
    }}
    .badge {{
      display: inline-block;
      padding: 6px 12px;
      border-radius: 9999px;
      font-size: 12px;
      font-weight: 600;
      background: {accent}22;
      color: {accent};
      border: 1px solid {accent}55;
      margin-bottom: 16px;
    }}
    h1 {{ font-size: 20px; margin: 0 0 10px; }}
    p {{ font-size: 14px; color: #a1a1aa; line-height: 1.5; margin: 0; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">MCSet AI Technician</div>
    <h1>{title}</h1>
    <p>{message}</p>
  </div>
</body>
</html>"#
    );

    format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
}

pub struct OpenRouterOAuthManager {
    active_cancel: Mutex<Option<Arc<Notify>>>,
}

impl OpenRouterOAuthManager {
    pub fn new() -> Self {
        Self {
            active_cancel: Mutex::new(None),
        }
    }

    /// Cancels any currently waiting OAuth callback listener.
    pub fn cancel(&self) {
        if let Some(notify) = self.active_cancel.lock().unwrap().take() {
            notify.notify_waiters();
        }
    }

    /// Runs the full OpenRouter OAuth PKCE flow and returns the issued API key.
    pub async fn connect<F>(&self, open_browser: F) -> Result<String>
    where
        F: FnOnce(&str) -> Result<()>,
    {
        let cancel_notify = Arc::new(Notify::new());
        {
            let mut guard = self.active_cancel.lock().unwrap();
            if let Some(prev) = guard.replace(cancel_notify.clone()) {
                prev.notify_waiters();
            }
        }

        let result = self.run_flow(open_browser, cancel_notify.clone()).await;

        // Clear active handle if it still belongs to this flow
        let mut guard = self.active_cancel.lock().unwrap();
        if guard.as_ref().is_some_and(|n| Arc::ptr_eq(n, &cancel_notify)) {
            *guard = None;
        }

        result
    }

    async fn run_flow<F>(&self, open_browser: F, cancel_notify: Arc<Notify>) -> Result<String>
    where
        F: FnOnce(&str) -> Result<()>,
    {
        let listener_v4 = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| anyhow!("Failed to start local OAuth callback listener: {}", e))?;
        let port = listener_v4.local_addr()?.port();
        // Best-effort IPv6 loopback listener on the same port in case the browser resolves `localhost` to `::1`
        let listener_v6 = TcpListener::bind(("::1", port)).await.ok();
        let callback_url = format!("http://localhost:{}/callback", port);

        let (code_verifier, code_challenge) = generate_pkce_pair();
        let auth_url = build_auth_url(&callback_url, &code_challenge)?;

        open_browser(&auth_url)?;

        let deadline = tokio::time::Instant::now() + Duration::from_secs(OAUTH_TIMEOUT_SECS);
        let auth_code = loop {
            let accept_res = tokio::select! {
                _ = cancel_notify.notified() => {
                    return Err(anyhow!("OpenRouter sign-in was cancelled."));
                }
                _ = tokio::time::sleep_until(deadline) => {
                    return Err(anyhow!("Timed out waiting for OpenRouter sign-in in your browser."));
                }
                res = listener_v4.accept() => res,
                res = async {
                    match &listener_v6 {
                        Some(l) => l.accept().await,
                        None => std::future::pending().await,
                    }
                } => res,
            };

            let (mut socket, _) = accept_res?;
            let mut buf = [0u8; 8192];
            let n = match tokio::time::timeout(Duration::from_secs(5), socket.read(&mut buf)).await
            {
                Ok(Ok(n)) if n > 0 => n,
                _ => continue,
            };

            let req_text = String::from_utf8_lossy(&buf[..n]);
            match parse_http_callback(&req_text) {
                CallbackParseResult::Ignore => {
                    let resp = "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                    let _ = socket.write_all(resp.as_bytes()).await;
                    let _ = socket.shutdown().await;
                }
                CallbackParseResult::Error(err_msg) => {
                    let resp = build_html_response(
                        "400 Bad Request",
                        "OpenRouter Connection Failed",
                        "Authorization was denied or incomplete. You can close this tab and try again in MCSet.",
                        false,
                    );
                    let _ = socket.write_all(resp.as_bytes()).await;
                    let _ = socket.shutdown().await;
                    return Err(anyhow!("OpenRouter authorization failed: {}", err_msg));
                }
                CallbackParseResult::Code(code) => {
                    let resp = build_html_response(
                        "200 OK",
                        "Connected to OpenRouter",
                        "Your OpenRouter account is now linked to MCSet. You can close this tab and return to the app.",
                        true,
                    );
                    let _ = socket.write_all(resp.as_bytes()).await;
                    let _ = socket.shutdown().await;
                    break code;
                }
            }
        };

        // Exchange authorization code for a user-scoped OpenRouter API key
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()?;

        let exchange_res = client
            .post(OPENROUTER_KEYS_EXCHANGE_URL)
            .json(&serde_json::json!({
                "code": auth_code,
                "code_verifier": code_verifier,
                "code_challenge_method": "S256",
            }))
            .send()
            .await
            .map_err(|e| anyhow!("Failed to contact OpenRouter token exchange endpoint: {}", e))?;

        let status = exchange_res.status();
        let body_text = exchange_res.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(anyhow!(
                "OpenRouter key exchange failed (HTTP {}): {}",
                status,
                body_text
            ));
        }

        let payload: serde_json::Value = serde_json::from_str(&body_text)
            .map_err(|e| anyhow!("Invalid JSON from OpenRouter key exchange: {}", e))?;

        let api_key = payload
            .get("key")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| anyhow!("OpenRouter response did not contain an API key"))?;

        Ok(api_key.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_base64url_encode_rfc7636_vector() {
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let digest = Sha256::digest(verifier.as_bytes());
        assert_eq!(
            base64url_encode(&digest),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn test_generate_pkce_pair() {
        let (verifier, challenge) = generate_pkce_pair();
        assert_eq!(verifier.len(), 64);
        assert!(verifier.chars().all(|c| c.is_ascii_hexdigit()));
        assert!(!challenge.contains('='));
        assert!(!challenge.contains('+'));
        assert!(!challenge.contains('/'));
        let expected = base64url_encode(&Sha256::digest(verifier.as_bytes()));
        assert_eq!(challenge, expected);
    }

    #[test]
    fn test_build_auth_url() {
        let url = build_auth_url("http://localhost:54321/callback", "abc_123-XYZ").unwrap();
        assert!(url.starts_with("https://openrouter.ai/auth?"));
        assert!(url.contains("callback_url=http%3A%2F%2Flocalhost%3A54321%2Fcallback"));
        assert!(url.contains("code_challenge=abc_123-XYZ"));
        assert!(url.contains("code_challenge_method=S256"));
    }

    #[test]
    fn test_parse_http_callback() {
        assert_eq!(
            parse_http_callback("GET /favicon.ico HTTP/1.1\r\nHost: localhost\r\n\r\n"),
            CallbackParseResult::Ignore
        );
        assert_eq!(
            parse_http_callback("GET /callback?code=auth_code_123 HTTP/1.1\r\nHost: localhost\r\n\r\n"),
            CallbackParseResult::Code("auth_code_123".to_string())
        );
        assert_eq!(
            parse_http_callback("GET /callback?error=access_denied HTTP/1.1\r\nHost: localhost\r\n\r\n"),
            CallbackParseResult::Error("access_denied".to_string())
        );
    }

    #[test]
    fn test_normalize_openrouter_model() {
        assert_eq!(normalize_openrouter_model(""), DEFAULT_OPENROUTER_MODEL);
        assert_eq!(normalize_openrouter_model("gpt-4o-mini"), DEFAULT_OPENROUTER_MODEL);
        assert_eq!(
            normalize_openrouter_model("google/gemini-2.0-flash-exp:free"),
            DEFAULT_OPENROUTER_MODEL
        );
        assert_eq!(
            normalize_openrouter_model("meta-llama/llama-3.3-70b-instruct:free"),
            DEFAULT_OPENROUTER_MODEL
        );
        assert_eq!(
            normalize_openrouter_model("nvidia/nemotron-3.5-lightning:free"),
            "nvidia/nemotron-3.5-lightning:free"
        );
    }
}
