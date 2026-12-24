use crate::db::now_ms;
use crate::error::{AppError, AppResult};
use crate::extensions::sanitize_slug;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::PathBuf;
#[cfg(not(windows))]
use std::process::Command;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredOAuthToken {
    pub server_name: String,
    pub resource_url: String,
    pub access_token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    #[serde(default = "default_bearer")]
    pub token_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope: Option<String>,
    pub client_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_secret: Option<String>,
    pub token_endpoint: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub authorization_endpoint: Option<String>,
    pub updated_at: i64,
}

fn default_bearer() -> String {
    "Bearer".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct TokenStoreFile {
    #[serde(default)]
    tokens: HashMap<String, StoredOAuthToken>,
}

#[derive(Debug, Clone)]
pub struct DiscoveredOAuthMetadata {
    pub resource: String,
    pub authorization_endpoint: String,
    pub token_endpoint: String,
    pub registration_endpoint: Option<String>,
    pub scopes: Option<String>,
}

pub fn oauth_tokens_path() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("AgentKX3-Tauri")
        .join("mcp_oauth_tokens.json")
}

fn load_store() -> TokenStoreFile {
    std::fs::read_to_string(oauth_tokens_path())
        .ok()
        .and_then(|s| serde_json::from_str::<TokenStoreFile>(&s).ok())
        .unwrap_or_default()
}

fn save_store(store: &TokenStoreFile) -> AppResult<()> {
    let path = oauth_tokens_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&path, serde_json::to_string_pretty(store)?)?;
    Ok(())
}

pub fn has_stored_token(server_name: &str, url: Option<&str>) -> bool {
    get_stored_access_token_sync(server_name, url).is_some()
}

pub fn get_stored_access_token_sync(server_name: &str, url: Option<&str>) -> Option<String> {
    let store = load_store();
    let slug = sanitize_slug(server_name);
    if let Some(t) = store.tokens.get(&slug).or_else(|| store.tokens.get(server_name)) {
        return Some(t.access_token.clone());
    }
    if let Some(u) = url {
        let norm = normalize_url_key(u);
        return store
            .tokens
            .values()
            .find(|t| normalize_url_key(&t.resource_url) == norm)
            .map(|t| t.access_token.clone());
    }
    None
}

pub fn clear_token(server_name: &str, url: Option<&str>) -> AppResult<()> {
    let mut store = load_store();
    let slug = sanitize_slug(server_name);
    store.tokens.remove(&slug);
    store.tokens.remove(server_name);
    if let Some(u) = url {
        let norm = normalize_url_key(u);
        store
            .tokens
            .retain(|_, v| normalize_url_key(&v.resource_url) != norm);
    }
    save_store(&store)
}

fn normalize_url_key(url: &str) -> String {
    url.trim().trim_end_matches('/').to_lowercase()
}

/// Returns a valid OAuth access token for this MCP server, refreshing automatically if near expiry.
pub async fn get_valid_access_token(server_name: &str, url: &str) -> Option<String> {
    let store = load_store();
    let slug = sanitize_slug(server_name);
    let norm = normalize_url_key(url);
    let token = store
        .tokens
        .get(&slug)
        .or_else(|| store.tokens.get(server_name))
        .or_else(|| {
            store
                .tokens
                .values()
                .find(|t| normalize_url_key(&t.resource_url) == norm)
        })
        .cloned()?;

    let now = now_ms();
    let is_expiring = token
        .expires_at_ms
        .map(|exp| exp <= now + 60_000)
        .unwrap_or(false);

    if !is_expiring {
        return Some(token.access_token);
    }

    if let Some(ref refresh) = token.refresh_token {
        if let Ok(refreshed) = refresh_access_token(&token, refresh).await {
            let mut next_store = load_store();
            next_store.tokens.insert(slug, refreshed.clone());
            let _ = save_store(&next_store);
            return Some(refreshed.access_token);
        }
    }

    // Fall back to existing token so server can return 401 and prompt re-auth if actually expired
    Some(token.access_token)
}

async fn refresh_access_token(
    existing: &StoredOAuthToken,
    refresh_token: &str,
) -> AppResult<StoredOAuthToken> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()?;
    let mut form = vec![
        ("grant_type", "refresh_token".to_string()),
        ("refresh_token", refresh_token.to_string()),
        ("client_id", existing.client_id.clone()),
    ];
    if let Some(ref secret) = existing.client_secret {
        form.push(("client_secret", secret.clone()));
    }
    let resp = client.post(&existing.token_endpoint).form(&form).send().await?;
    if !resp.status().is_success() {
        return Err(AppError::msg(format!(
            "OAuth token refresh failed with HTTP {}",
            resp.status().as_u16()
        )));
    }
    let body: Value = resp.json().await?;
    let access_token = body
        .get("access_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::msg("OAuth refresh response missing access_token"))?
        .to_string();
    let next_refresh = body
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .or_else(|| existing.refresh_token.clone());
    let expires_at_ms = body
        .get("expires_in")
        .and_then(|v| v.as_i64())
        .map(|secs| now_ms() + secs * 1000);

    Ok(StoredOAuthToken {
        access_token,
        refresh_token: next_refresh,
        expires_at_ms,
        updated_at: now_ms(),
        ..existing.clone()
    })
}

/// Generates PKCE S256 (verifier, challenge) pair per RFC 7636.
pub fn generate_pkce_s256() -> (String, String) {
    let raw = format!(
        "{}{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let verifier = raw.chars().take(64).collect::<String>();
    let digest = Sha256::digest(verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(digest);
    (verifier, challenge)
}

/// Extracts a quoted parameter from an HTTP `WWW-Authenticate` header (RFC 9728).
pub fn parse_www_authenticate_param(header: &str, key: &str) -> Option<String> {
    let needle = format!("{key}=");
    let lower = header.to_lowercase();
    let idx = lower.find(&needle.to_lowercase())?;
    let rest = &header[idx + needle.len()..];
    if let Some(after_quote) = rest.strip_prefix('"') {
        let end = after_quote.find('"')?;
        return Some(after_quote[..end].to_string());
    }
    let end = rest
        .find(|c: char| c == ',' || c.is_whitespace())
        .unwrap_or(rest.len());
    let val = rest[..end].trim();
    if val.is_empty() {
        None
    } else {
        Some(val.to_string())
    }
}

fn origin_of(url: &tauri::Url) -> String {
    match url.port() {
        Some(p) => format!("{}://{}:{}", url.scheme(), url.host_str().unwrap_or(""), p),
        None => format!("{}://{}", url.scheme(), url.host_str().unwrap_or("")),
    }
}

fn url_encode_component(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            other => format!("%{other:02X}"),
        })
        .collect()
}

fn url_decode_component(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
        } else if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(v) = u8::from_str_radix(hex, 16) {
                    out.push(v);
                    i += 3;
                    continue;
                }
            }
            out.push(bytes[i]);
            i += 1;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).to_string()
}

pub fn parse_query_params(target: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Some((_, q)) = target.split_once('?') else {
        return map;
    };
    for pair in q.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        map.insert(url_decode_component(k), url_decode_component(v));
    }
    map
}

/// Discovers OAuth 2.1 endpoints for an MCP Streamable HTTP server using RFC 9728 + RFC 8414.
pub async fn discover_oauth_metadata(
    client: &reqwest::Client,
    mcp_url: &str,
) -> AppResult<DiscoveredOAuthMetadata> {
    let parsed_mcp = tauri::Url::parse(mcp_url)
        .map_err(|e| AppError::msg(format!("Invalid MCP URL '{mcp_url}': {e}")))?;
    let mcp_origin = origin_of(&parsed_mcp);
    let mcp_path = parsed_mcp.path().trim_end_matches('/');

    // 1. Probe MCP endpoint to capture WWW-Authenticate resource_metadata & scope hints
    let mut prm_candidates: Vec<String> = Vec::new();
    let mut hinted_scope: Option<String> = None;

    let probe_body = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": { "name": "KX3 Code", "version": env!("CARGO_PKG_VERSION") }
        }
    });
    if let Ok(resp) = client
        .post(mcp_url)
        .header("Accept", "application/json, text/event-stream")
        .json(&probe_body)
        .send()
        .await
    {
        if let Some(www) = resp
            .headers()
            .get("www-authenticate")
            .and_then(|v| v.to_str().ok())
        {
            if let Some(rm) = parse_www_authenticate_param(www, "resource_metadata") {
                prm_candidates.push(rm);
            }
            if let Some(sc) = parse_www_authenticate_param(www, "scope") {
                hinted_scope = Some(sc);
            }
        }
    }

    // Standard RFC 9728 well-known locations
    if !mcp_path.is_empty() && mcp_path != "/" {
        prm_candidates.push(format!(
            "{mcp_origin}/.well-known/oauth-protected-resource{mcp_path}"
        ));
    }
    prm_candidates.push(format!("{mcp_origin}/.well-known/oauth-protected-resource"));

    let mut auth_server_bases: Vec<String> = Vec::new();
    let mut resource = mcp_url.to_string();

    for cand in prm_candidates {
        if let Ok(r) = client.get(&cand).send().await {
            if r.status().is_success() {
                if let Ok(val) = r.json::<Value>().await {
                    if let Some(res) = val.get("resource").and_then(|v| v.as_str()) {
                        resource = res.to_string();
                    }
                    if hinted_scope.is_none() {
                        if let Some(arr) = val.get("scopes_supported").and_then(|v| v.as_array()) {
                            let list: Vec<&str> = arr.iter().filter_map(|x| x.as_str()).collect();
                            if !list.is_empty() {
                                hinted_scope = Some(list.join(" "));
                            }
                        }
                    }
                    if let Some(arr) = val.get("authorization_servers").and_then(|v| v.as_array()) {
                        for srv in arr.iter().filter_map(|x| x.as_str()) {
                            auth_server_bases.push(srv.trim_end_matches('/').to_string());
                        }
                    }
                    if !auth_server_bases.is_empty() {
                        break;
                    }
                }
            }
        }
    }

    if auth_server_bases.is_empty() {
        auth_server_bases.push(mcp_origin.clone());
    }

    // 2. Fetch RFC 8414 Authorization Server Metadata / OpenID Configuration
    let mut as_urls: Vec<String> = Vec::new();
    for base in &auth_server_bases {
        if let Ok(u) = tauri::Url::parse(base) {
            let as_origin = origin_of(&u);
            let as_path = u.path().trim_end_matches('/');
            if !as_path.is_empty() && as_path != "/" {
                as_urls.push(format!(
                    "{as_origin}/.well-known/oauth-authorization-server{as_path}"
                ));
                as_urls.push(format!(
                    "{as_origin}/.well-known/openid-configuration{as_path}"
                ));
            }
            as_urls.push(format!("{base}/.well-known/oauth-authorization-server"));
            as_urls.push(format!("{base}/.well-known/openid-configuration"));
            as_urls.push(format!("{as_origin}/.well-known/oauth-authorization-server"));
        }
    }

    for meta_url in as_urls {
        if let Ok(r) = client.get(&meta_url).send().await {
            if r.status().is_success() {
                if let Ok(val) = r.json::<Value>().await {
                    let auth_ep = val
                        .get("authorization_endpoint")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let tok_ep = val
                        .get("token_endpoint")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    if let (Some(authorization_endpoint), Some(token_endpoint)) = (auth_ep, tok_ep)
                    {
                        let registration_endpoint = val
                            .get("registration_endpoint")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        if hinted_scope.is_none() {
                            if let Some(arr) = val.get("scopes_supported").and_then(|v| v.as_array())
                            {
                                let list: Vec<&str> =
                                    arr.iter().filter_map(|x| x.as_str()).collect();
                                if !list.is_empty() {
                                    hinted_scope = Some(list.join(" "));
                                }
                            }
                        }
                        return Ok(DiscoveredOAuthMetadata {
                            resource,
                            authorization_endpoint,
                            token_endpoint,
                            registration_endpoint,
                            scopes: hinted_scope,
                        });
                    }
                }
            }
        }
    }

    Err(AppError::msg(format!(
        "Could not discover OAuth metadata (.well-known/oauth-protected-resource or oauth-authorization-server) for {mcp_url}"
    )))
}

async fn register_dynamic_client(
    client: &reqwest::Client,
    registration_endpoint: &str,
    redirect_uri: &str,
) -> AppResult<(String, Option<String>)> {
    let payload = json!({
        "client_name": "KX3 Code",
        "client_uri": "https://github.com/kendoxion/kX3-AgentBerg",
        "redirect_uris": [redirect_uri],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none"
    });

    let resp = client.post(registration_endpoint).json(&payload).send().await?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();

    let parsed: Value = if status.is_success() {
        serde_json::from_str(&text)
            .map_err(|e| AppError::msg(format!("DCR response not JSON: {e}")))?
    } else {
        // Retry with client_secret_post for servers that require confidential clients
        let payload2 = json!({
            "client_name": "KX3 Code",
            "redirect_uris": [redirect_uri],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "client_secret_post"
        });
        let resp2 = client.post(registration_endpoint).json(&payload2).send().await?;
        if !resp2.status().is_success() {
            let t2 = resp2.text().await.unwrap_or_default();
            return Err(AppError::msg(format!(
                "OAuth Dynamic Client Registration failed (HTTP {}): {}",
                status.as_u16(),
                if t2.is_empty() { text } else { t2 }
                    .chars()
                    .take(220)
                    .collect::<String>()
            )));
        }
        resp2.json().await?
    };

    let client_id = parsed
        .get("client_id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::msg("OAuth DCR response missing client_id"))?
        .to_string();
    let client_secret = parsed
        .get("client_secret")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    Ok((client_id, client_secret))
}

pub fn open_system_browser(url: &str) -> AppResult<()> {
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;

        #[link(name = "shell32")]
        extern "system" {
            fn ShellExecuteW(
                hwnd: *mut std::ffi::c_void,
                lp_operation: *const u16,
                lp_file: *const u16,
                lp_parameters: *const u16,
                lp_directory: *const u16,
                n_show_cmd: i32,
            ) -> isize;
        }

        let op: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let file: Vec<u16> = OsStr::new(url).encode_wide().chain(Some(0)).collect();
        let rc = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                op.as_ptr(),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1, // SW_SHOWNORMAL
            )
        };
        if rc <= 32 {
            return Err(AppError::msg(format!(
                "Failed to open URL in browser (ShellExecuteW code {rc})."
            )));
        }
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(url).spawn()?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open").arg(url).spawn()?;
    }
    Ok(())
}

/// Runs the full interactive MCP OAuth 2.1 + PKCE flow in the system browser and persists the token.
pub async fn run_oauth_signin(server_name: &str, mcp_url: &str) -> AppResult<StoredOAuthToken> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(30))
        .build()?;

    let meta = discover_oauth_metadata(&client, mcp_url).await?;

    // Bind ephemeral local loopback callback server
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| AppError::msg(format!("Failed to bind local OAuth callback port: {e}")))?;
    let port = listener.local_addr()?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}/oauth/callback");

    let (client_id, client_secret) = if let Some(ref reg_ep) = meta.registration_endpoint {
        register_dynamic_client(&client, reg_ep, &redirect_uri).await?
    } else {
        ("kx3-code-desktop".to_string(), None)
    };

    let (code_verifier, code_challenge) = generate_pkce_s256();
    let state_token = Uuid::new_v4().simple().to_string();

    let sep = if meta.authorization_endpoint.contains('?') {
        '&'
    } else {
        '?'
    };
    let mut auth_url = format!(
        "{}{}response_type=code&client_id={}&redirect_uri={}&code_challenge={}&code_challenge_method=S256&state={}",
        meta.authorization_endpoint,
        sep,
        url_encode_component(&client_id),
        url_encode_component(&redirect_uri),
        url_encode_component(&code_challenge),
        url_encode_component(&state_token),
    );
    if let Some(ref sc) = meta.scopes {
        if !sc.trim().is_empty() {
            auth_url.push_str("&scope=");
            auth_url.push_str(&url_encode_component(sc.trim()));
        }
    }
    if !meta.resource.is_empty() {
        auth_url.push_str("&resource=");
        auth_url.push_str(&url_encode_component(&meta.resource));
    }

    open_system_browser(&auth_url)?;

    // Wait up to 3 minutes for the browser redirect callback
    let code = tokio::time::timeout(Duration::from_secs(180), async {
        loop {
            let (mut socket, _) = listener.accept().await?;
            let mut buf = [0u8; 8192];
            let n = socket.read(&mut buf).await.unwrap_or(0);
            if n == 0 {
                continue;
            }
            let req_str = String::from_utf8_lossy(&buf[..n]);
            let first_line = req_str.lines().next().unwrap_or("");
            let target = first_line.split_whitespace().nth(1).unwrap_or("/");
            if !target.starts_with("/oauth/callback") {
                let _ = socket
                    .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 9\r\nConnection: close\r\n\r\nNot Found")
                    .await;
                continue;
            }
            let params = parse_query_params(target);
            if let Some(err) = params.get("error") {
                let desc = params
                    .get("error_description")
                    .cloned()
                    .unwrap_or_else(|| err.clone());
                let html = format!(
                    "<!doctype html><html><body style='font-family:Inter,system-ui,sans-serif;background:#18131a;color:#f5f5f5;display:grid;place-items:center;height:100vh;margin:0'><div style='background:#221b25;border:1px solid #ef444455;border-radius:16px;padding:28px 36px;max-width:460px;text-align:center'><h2 style='margin:0 0 8px;color:#f87171'>OAuth Sign-In Failed</h2><p style='color:#9c92a3;font-size:14px'>{desc}</p></div></body></html>"
                );
                let resp = format!(
                    "HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    html.len(),
                    html
                );
                let _ = socket.write_all(resp.as_bytes()).await;
                return Err(AppError::msg(format!("OAuth error: {desc}")));
            }
            let recv_state = params.get("state").map(|s| s.as_str()).unwrap_or("");
            if recv_state != state_token {
                let _ = socket
                    .write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 14\r\nConnection: close\r\n\r\nState mismatch")
                    .await;
                return Err(AppError::msg("OAuth state mismatch (CSRF check failed)."));
            }
            let Some(auth_code) = params.get("code").filter(|c| !c.is_empty()).cloned() else {
                return Err(AppError::msg("OAuth callback missing authorization code."));
            };

            let html = format!(
                "<!doctype html><html><body style='font-family:Inter,system-ui,sans-serif;background:#18131a;color:#f5f5f5;display:grid;place-items:center;height:100vh;margin:0'><div style='background:#221b25;border:1px solid rgba(52,211,153,0.4);border-radius:16px;padding:28px 36px;max-width:460px;text-align:center'><h2 style='margin:0 0 8px;color:#34d399'>Signed in to {server_name}</h2><p style='color:#9c92a3;font-size:14px;margin:0'>KX3 Code received your OAuth token. You can close this tab now.</p></div></body></html>"
            );
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                html.len(),
                html
            );
            let _ = socket.write_all(resp.as_bytes()).await;
            return Ok(auth_code);
        }
    })
    .await
    .map_err(|_| AppError::msg("OAuth sign-in timed out after 3 minutes. Try clicking Sign in again."))??;

    // Exchange authorization code for tokens
    let mut form = vec![
        ("grant_type", "authorization_code".to_string()),
        ("code", code),
        ("redirect_uri", redirect_uri),
        ("client_id", client_id.clone()),
        ("code_verifier", code_verifier),
    ];
    if let Some(ref secret) = client_secret {
        form.push(("client_secret", secret.clone()));
    }
    if !meta.resource.is_empty() {
        form.push(("resource", meta.resource.clone()));
    }

    let tok_resp = client
        .post(&meta.token_endpoint)
        .header("Accept", "application/json")
        .form(&form)
        .send()
        .await?;
    let tok_status = tok_resp.status();
    let tok_text = tok_resp.text().await.unwrap_or_default();
    if !tok_status.is_success() {
        return Err(AppError::msg(format!(
            "OAuth token exchange failed (HTTP {}): {}",
            tok_status.as_u16(),
            tok_text.chars().take(240).collect::<String>()
        )));
    }

    let body: Value = serde_json::from_str(&tok_text)
        .map_err(|e| AppError::msg(format!("OAuth token response was not JSON: {e}")))?;
    let access_token = body
        .get("access_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::msg("OAuth token response missing access_token"))?
        .to_string();
    let refresh_token = body
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let token_type = body
        .get("token_type")
        .and_then(|v| v.as_str())
        .unwrap_or("Bearer")
        .to_string();
    let expires_at_ms = body
        .get("expires_in")
        .and_then(|v| v.as_i64())
        .map(|secs| now_ms() + secs * 1000);
    let scope = body
        .get("scope")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .or(meta.scopes);

    let stored = StoredOAuthToken {
        server_name: sanitize_slug(server_name),
        resource_url: mcp_url.to_string(),
        access_token,
        refresh_token,
        token_type,
        expires_at_ms,
        scope,
        client_id,
        client_secret,
        token_endpoint: meta.token_endpoint,
        authorization_endpoint: Some(meta.authorization_endpoint),
        updated_at: now_ms(),
    };

    let mut store = load_store();
    store.tokens.insert(stored.server_name.clone(), stored.clone());
    save_store(&store)?;

    Ok(stored)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_s256_and_www_authenticate_parsing_work() {
        let (v, c) = generate_pkce_s256();
        assert_eq!(v.len(), 64);
        assert_eq!(c.len(), 43); // 32 bytes base64url without padding
        assert!(!c.contains('='));

        let hdr = r#"Bearer realm="mcp", resource_metadata="https://mcp.firecrawl.dev/.well-known/oauth-protected-resource", scope="mcp:tools""#;
        assert_eq!(
            parse_www_authenticate_param(hdr, "resource_metadata").as_deref(),
            Some("https://mcp.firecrawl.dev/.well-known/oauth-protected-resource")
        );
        assert_eq!(
            parse_www_authenticate_param(hdr, "scope").as_deref(),
            Some("mcp:tools")
        );

        let qp = parse_query_params("/oauth/callback?code=abc%20123&state=xyz");
        assert_eq!(qp.get("code").map(|s| s.as_str()), Some("abc 123"));
        assert_eq!(qp.get("state").map(|s| s.as_str()), Some("xyz"));
    }
}
