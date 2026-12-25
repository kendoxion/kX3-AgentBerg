use crate::antigravity::AntigravityEngine;
use crate::db::{now_ms, sha256_hex, Database, ProjectExtensionsConfig};
use crate::error::{AppError, AppResult};
use crate::git;
use crate::llm::{self, HarnessCoordinator};
use crate::mcp::McpManager;
use crate::pty::PtyManager;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path as AxumPath, Query, State as AxumState};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use kx3_remote_protocol::{
    build_pairing_uri, AskUserAnswer, CreateThreadRequest, PairRequest, PairTokenResponse,
    RemoteCommand, RemoteEvent, RemoteHealthResponse, RemoteHostStatus, ResolveApprovalRequest,
    SendMessageRequest, DEFAULT_REMOTE_PORT, PROTOCOL_VERSION,
};
use parking_lot::Mutex;
use qrcode::render::svg;
use qrcode::QrCode;
use serde::Deserialize;
use serde_json::{json, Value};
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use tauri::AppHandle;
use tokio::sync::{broadcast, oneshot};
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

struct ActiveServerHandle {
    bind_mode: String,
    port: u16,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

struct PairingState {
    pin: String,
    expires_at: i64,
    host_fingerprint: String,
}

pub struct RemoteServerManager {
    db: Arc<Database>,
    pty: Arc<PtyManager>,
    harness: Arc<HarnessCoordinator>,
    mcp: Arc<McpManager>,
    antigravity: Arc<AntigravityEngine>,
    app_handle: Mutex<Option<AppHandle>>,
    event_tx: broadcast::Sender<RemoteEvent>,
    active: Mutex<Option<ActiveServerHandle>>,
    pairing: Mutex<PairingState>,
    connected_clients: Arc<AtomicUsize>,
}

impl RemoteServerManager {
    pub fn new(
        db: Arc<Database>,
        pty: Arc<PtyManager>,
        harness: Arc<HarnessCoordinator>,
        mcp: Arc<McpManager>,
        antigravity: Arc<AntigravityEngine>,
        event_tx: broadcast::Sender<RemoteEvent>,
    ) -> Self {
        let host_fp = sha256_hex(&format!(
            "kx3-host-{}",
            std::env::var("COMPUTERNAME")
                .or_else(|_| std::env::var("HOSTNAME"))
                .unwrap_or_else(|_| "kx3".into())
        ))
        .chars()
        .take(12)
        .collect::<String>();

        let pin = generate_6_digit_pin();
        let expires_at = now_ms() + 10 * 60 * 1000;

        Self {
            db,
            pty,
            harness,
            mcp,
            antigravity,
            app_handle: Mutex::new(None),
            event_tx,
            active: Mutex::new(None),
            pairing: Mutex::new(PairingState {
                pin,
                expires_at,
                host_fingerprint: host_fp,
            }),
            connected_clients: Arc::new(AtomicUsize::new(0)),
        }
    }

    pub fn set_app_handle(&self, app: AppHandle) {
        *self.app_handle.lock() = Some(app);
    }

    pub fn event_sender(&self) -> broadcast::Sender<RemoteEvent> {
        self.event_tx.clone()
    }

    pub fn rotate_pairing_pin(&self) -> (String, i64) {
        let pin = generate_6_digit_pin();
        let expires_at = now_ms() + 10 * 60 * 1000;
        let mut guard = self.pairing.lock();
        guard.pin = pin.clone();
        guard.expires_at = expires_at;
        (pin, expires_at)
    }

    pub fn status(&self) -> RemoteHostStatus {
        let settings = self.db.get_settings().unwrap_or_default();
        let active_guard = self.active.lock();
        let (running, bind_mode, port) = match active_guard.as_ref() {
            Some(a) => (true, a.bind_mode.clone(), a.port),
            None => (
                false,
                settings.devices.remote_bind_mode.clone(),
                if settings.devices.remote_port == 0 {
                    DEFAULT_REMOTE_PORT
                } else {
                    settings.devices.remote_port
                },
            ),
        };
        drop(active_guard);

        let lan_addresses = detect_lan_ips();
        let preferred_host = if bind_mode == "localhost" {
            "127.0.0.1".to_string()
        } else {
            lan_addresses
                .first()
                .cloned()
                .unwrap_or_else(|| "127.0.0.1".to_string())
        };

        let (pin, expires_at, fp) = {
            let mut p = self.pairing.lock();
            if p.expires_at <= now_ms() {
                p.pin = generate_6_digit_pin();
                p.expires_at = now_ms() + 10 * 60 * 1000;
            }
            (p.pin.clone(), p.expires_at, p.host_fingerprint.clone())
        };

        let pairing_uri = build_pairing_uri(&preferred_host, port, &pin, &fp);
        let qr_svg = render_qr_svg(&pairing_uri);
        let paired_devices = self.db.list_remote_devices().unwrap_or_default();
        let relay = settings.devices.remote_relay_url.trim();

        RemoteHostStatus {
            running,
            bind_mode,
            port,
            host_name: settings.devices.device_name,
            host_fingerprint: fp,
            lan_addresses,
            relay_url: if relay.is_empty() {
                None
            } else {
                Some(relay.to_string())
            },
            pairing_pin: pin,
            pairing_uri,
            pairing_expires_at: expires_at,
            qr_svg,
            connected_clients: self.connected_clients.load(Ordering::Relaxed),
            paired_devices,
        }
    }

    pub fn stop(&self) {
        if let Some(mut handle) = self.active.lock().take() {
            if let Some(tx) = handle.shutdown_tx.take() {
                let _ = tx.send(());
            }
        }
    }

    /// Start (or restart) the embedded Axum + WebSocket remote daemon on the requested interface and port.
    /// Passing `port = 0` lets the OS allocate an ephemeral port (ideal for tests).
    pub async fn start(
        self: &Arc<Self>,
        bind_mode: &str,
        port: u16,
    ) -> AppResult<SocketAddr> {
        self.stop();
        if bind_mode == "off" {
            return Err(AppError::msg("Remote bind mode is off"));
        }

        let ip: [u8; 4] = if bind_mode == "lan" {
            [0, 0, 0, 0]
        } else {
            [127, 0, 0, 1]
        };
        let addr = SocketAddr::from((ip, port));
        let listener = tokio::net::TcpListener::bind(addr)
            .await
            .map_err(|e| AppError::msg(format!("Failed to bind KX3 Remote server on {addr}: {e}")))?;
        let bound_addr = listener
            .local_addr()
            .map_err(|e| AppError::msg(format!("local_addr failed: {e}")))?;

        let router = build_router(Arc::clone(self));
        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

        *self.active.lock() = Some(ActiveServerHandle {
            bind_mode: bind_mode.to_string(),
            port: bound_addr.port(),
            shutdown_tx: Some(shutdown_tx),
        });

        tokio::spawn(async move {
            let server = axum::serve(listener, router).with_graceful_shutdown(async move {
                let _ = shutdown_rx.await;
            });
            let _ = server.await;
        });

        Ok(bound_addr)
    }

    fn verify_bearer(&self, headers: &HeaderMap) -> Result<String, StatusCode> {
        let raw = headers
            .get("authorization")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.strip_prefix("Bearer "))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or(StatusCode::UNAUTHORIZED)?;
        self.verify_raw_token(raw)
    }

    fn verify_raw_token(&self, token: &str) -> Result<String, StatusCode> {
        let hash = sha256_hex(token.trim());
        match self.db.verify_remote_token_hash(&hash) {
            Ok(Some(device_id)) => Ok(device_id),
            _ => Err(StatusCode::UNAUTHORIZED),
        }
    }

    fn build_bootstrap_json(&self) -> Value {
        let settings = self.db.get_settings().unwrap_or_default();
        let projects = self.db.list_projects().unwrap_or_default();
        let threads = self.db.list_threads(false).unwrap_or_default();
        let tasks = self.antigravity.list_tasks();
        let subagents = self.db.list_subagent_runs(None).unwrap_or_default();
        let pending_questions = self.antigravity.list_pending_questions(None);
        json!({
            "protocolVersion": PROTOCOL_VERSION,
            "version": env!("CARGO_PKG_VERSION"),
            "hostName": settings.devices.device_name,
            "activeProviderId": settings.active_provider_id,
            "activeModelId": settings.active_model_id,
            "orchestratorMode": settings.chat.orchestrator_mode,
            "projects": projects,
            "threads": threads,
            "tasks": tasks,
            "subagents": subagents,
            "pendingQuestions": pending_questions,
        })
    }

    async fn dispatch_command(&self, cmd: RemoteCommand) -> RemoteEvent {
        match cmd {
            RemoteCommand::Ping { nonce } => RemoteEvent::Pong {
                nonce,
                ts: now_ms(),
            },
            RemoteCommand::RequestSnapshot => RemoteEvent::HostSnapshot {
                payload: self.build_bootstrap_json(),
            },
            RemoteCommand::CreateThread { project_id, title } => {
                match self
                    .db
                    .create_thread(project_id, title, None, None, None, None, None, None)
                {
                    Ok(t) => RemoteEvent::CommandAck {
                        ok: true,
                        action: "create_thread".into(),
                        detail: Some(t.id),
                    },
                    Err(e) => RemoteEvent::CommandAck {
                        ok: false,
                        action: "create_thread".into(),
                        detail: Some(e.to_string()),
                    },
                }
            }
            RemoteCommand::SendMessage { thread_id, content } => {
                if let Some(app) = self.app_handle.lock().clone() {
                    let db = Arc::clone(&self.db);
                    let harness = Arc::clone(&self.harness);
                    let mcp = Arc::clone(&self.mcp);
                    let ag = Arc::clone(&self.antigravity);
                    let tid = thread_id.clone();
                    tokio::spawn(async move {
                        let _ = llm::run_chat_turn(
                            app,
                            db,
                            harness,
                            mcp,
                            Some(ag),
                            tid,
                            content,
                            Vec::new(),
                        )
                        .await;
                    });
                    RemoteEvent::CommandAck {
                        ok: true,
                        action: "send_message".into(),
                        detail: Some(thread_id),
                    }
                } else {
                    RemoteEvent::CommandAck {
                        ok: false,
                        action: "send_message".into(),
                        detail: Some("Headless test host has no Tauri AppHandle".into()),
                    }
                }
            }
            RemoteCommand::StopRun { thread_id } => {
                self.harness.cancel(&thread_id);
                RemoteEvent::CommandAck {
                    ok: true,
                    action: "stop_run".into(),
                    detail: Some(thread_id),
                }
            }
            RemoteCommand::CompactThread { thread_id } => {
                match self.db.compact_thread_messages(&thread_id, 6) {
                    Ok((removed, remaining)) => RemoteEvent::CommandAck {
                        ok: true,
                        action: "compact_thread".into(),
                        detail: Some(format!("removed={removed}, remaining={remaining}")),
                    },
                    Err(e) => RemoteEvent::CommandAck {
                        ok: false,
                        action: "compact_thread".into(),
                        detail: Some(e.to_string()),
                    },
                }
            }
            RemoteCommand::ResolveApproval {
                approval_id,
                approved,
            } => {
                let ok = self.harness.resolve_approval(&approval_id, approved);
                RemoteEvent::CommandAck {
                    ok,
                    action: "resolve_approval".into(),
                    detail: Some(approval_id),
                }
            }
            RemoteCommand::AnswerAskUser { request_id, answer } => {
                let app = self.app_handle.lock().clone();
                let ok = self
                    .antigravity
                    .answer_ask_user(app.as_ref(), &request_id, answer);
                RemoteEvent::CommandAck {
                    ok,
                    action: "answer_ask_user".into(),
                    detail: Some(request_id),
                }
            }
            RemoteCommand::ApproveArtifact {
                thread_id,
                artifact_name,
            } => {
                let app = self.app_handle.lock().clone();
                match self
                    .antigravity
                    .approve_artifact(app.as_ref(), &thread_id, &artifact_name)
                {
                    Ok(a) => RemoteEvent::CommandAck {
                        ok: true,
                        action: "approve_artifact".into(),
                        detail: Some(a.name),
                    },
                    Err(e) => RemoteEvent::CommandAck {
                        ok: false,
                        action: "approve_artifact".into(),
                        detail: Some(e.to_string()),
                    },
                }
            }
            RemoteCommand::PtySpawn { cwd, cols, rows } => {
                if let Some(app) = self.app_handle.lock().clone() {
                    match self.pty.spawn(app, cwd, None, cols, rows) {
                        Ok(res) => RemoteEvent::CommandAck {
                            ok: true,
                            action: "pty_spawn".into(),
                            detail: Some(res.session_id),
                        },
                        Err(e) => RemoteEvent::CommandAck {
                            ok: false,
                            action: "pty_spawn".into(),
                            detail: Some(e.to_string()),
                        },
                    }
                } else {
                    RemoteEvent::CommandAck {
                        ok: false,
                        action: "pty_spawn".into(),
                        detail: Some("No AppHandle".into()),
                    }
                }
            }
            RemoteCommand::PtyWrite { session_id, data } => {
                let res = self.pty.write(&session_id, &data);
                RemoteEvent::CommandAck {
                    ok: res.is_ok(),
                    action: "pty_write".into(),
                    detail: res.err().map(|e| e.to_string()),
                }
            }
            RemoteCommand::PtyResize {
                session_id,
                cols,
                rows,
            } => {
                let res = self.pty.resize(&session_id, cols, rows);
                RemoteEvent::CommandAck {
                    ok: res.is_ok(),
                    action: "pty_resize".into(),
                    detail: res.err().map(|e| e.to_string()),
                }
            }
            RemoteCommand::PtyKill { session_id } => {
                let res = self.pty.kill(&session_id);
                RemoteEvent::CommandAck {
                    ok: res.is_ok(),
                    action: "pty_kill".into(),
                    detail: res.err().map(|e| e.to_string()),
                }
            }
            RemoteCommand::SetOrchestratorMode { mode } => {
                let mut settings = self.db.get_settings().unwrap_or_default();
                settings.chat.orchestrator_mode = mode.clone();
                let ok = self.db.save_settings(&settings).is_ok();
                RemoteEvent::CommandAck {
                    ok,
                    action: "set_orchestrator_mode".into(),
                    detail: Some(mode),
                }
            }
            RemoteCommand::SetProjectSkills {
                project_id,
                skill_mode,
                enabled_skills,
                disabled_skills,
                auto_mcp_servers,
            } => {
                let cfg = ProjectExtensionsConfig {
                    project_id: project_id.clone(),
                    skill_mode,
                    enabled_skills,
                    disabled_skills,
                    auto_mcp_servers,
                    updated_at: now_ms(),
                };
                let ok = self.db.save_project_extensions(cfg).is_ok();
                RemoteEvent::CommandAck {
                    ok,
                    action: "set_project_skills".into(),
                    detail: Some(project_id),
                }
            }
            RemoteCommand::SwitchProject { project_id } => RemoteEvent::CommandAck {
                ok: true,
                action: "switch_project".into(),
                detail: project_id,
            },
            RemoteCommand::RunSlashCommand { thread_id, command } => {
                if command.trim() == "/compact" {
                    let res = self.db.compact_thread_messages(&thread_id, 6);
                    RemoteEvent::CommandAck {
                        ok: res.is_ok(),
                        action: "run_slash_command".into(),
                        detail: Some("/compact".into()),
                    }
                } else {
                    RemoteEvent::CommandAck {
                        ok: true,
                        action: "run_slash_command".into(),
                        detail: Some(command),
                    }
                }
            }
        }
    }
}

fn build_router(mgr: Arc<RemoteServerManager>) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/remote", get(mobile_web_console))
        .route("/api/v1/health", get(api_health))
        .route("/api/v1/pair/exchange", post(api_pair_exchange))
        .route("/api/v1/bootstrap", get(api_bootstrap))
        .route("/api/v1/threads", get(api_list_threads).post(api_create_thread))
        .route("/api/v1/threads/:id/messages", get(api_list_messages))
        .route("/api/v1/threads/:id/send", post(api_send_message))
        .route("/api/v1/threads/:id/stop", post(api_stop_run))
        .route("/api/v1/threads/:id/compact", post(api_compact_thread))
        .route("/api/v1/approvals/:id", post(api_resolve_approval))
        .route("/api/v1/ask-user/:id", post(api_answer_ask_user))
        .route("/api/v1/artifacts/:thread_id", get(api_list_artifacts))
        .route(
            "/api/v1/artifacts/:thread_id/:name/approve",
            post(api_approve_artifact),
        )
        .route("/api/v1/git/summary", get(api_git_summary))
        .route("/api/v1/git/diff", get(api_git_diff))
        .route("/api/v1/subagents", get(api_list_subagents))
        .route("/api/v1/tasks", get(api_list_tasks))
        .route("/api/v1/ws", get(api_ws_upgrade))
        .layer(cors)
        .with_state(mgr)
}

async fn mobile_web_console() -> Html<&'static str> {
    Html(
        r#"<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>KX3 Remote Mobile Console</title>
<style>body{margin:0;background:#050b16;color:#e6f4ff;font-family:system-ui,sans-serif;padding:16px}
.card{background:#0b172b;border:1px solid rgba(56,189,248,.22);border-radius:14px;padding:14px;margin-bottom:12px}
input,button{border-radius:10px;border:1px solid rgba(56,189,248,.3);background:#071120;color:#fff;padding:10px 12px;font-size:14px}
button{background:#0284c7;border:none;font-weight:600;cursor:pointer}pre{background:#030711;padding:10px;border-radius:10px;overflow:auto;font-size:12px;max-height:260px}</style>
</head><body><h2 style="margin:0 0 12px;color:#38bdf8">KX3 Code — Mobile Remote</h2>
<div class="card"><div style="display:flex;gap:8px;flex-wrap:wrap">
<input id="pin" placeholder="6-digit PIN" style="width:130px"><input id="dev" value="Phone Browser" style="flex:1">
<button onclick="pair()">Pair</button></div><div id="st" style="margin-top:8px;font-size:12px;color:#7dd3fc">Ready</div></div>
<div class="card"><button onclick="loadBoot()">Refresh State</button><pre id="out">Pair to inspect threads, artifacts, and live events.</pre></div>
<script>
let tok=localStorage.getItem('kx3_remote_tok')||'';
async function pair(){
  const r=await fetch('/api/v1/pair/exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:pin.value.trim(),deviceName:dev.value.trim(),platform:'web'})});
  const d=await r.json(); if(!r.ok){st.textContent='Error: '+JSON.stringify(d);return;}
  tok=d.token; localStorage.setItem('kx3_remote_tok',tok); st.textContent='Paired to '+d.hostName; loadBoot(); connectWs();
}
async function loadBoot(){
  if(!tok)return; const r=await fetch('/api/v1/bootstrap',{headers:{Authorization:'Bearer '+tok}});
  out.textContent=JSON.stringify(await r.json(),null,2);
}
function connectWs(){
  if(!tok)return; const p=location.protocol==='https:'?'wss:':'ws:';
  const ws=new WebSocket(p+'//'+location.host+'/api/v1/ws?token='+encodeURIComponent(tok));
  ws.onmessage=e=>{st.textContent='WS event: '+e.data.slice(0,120);};
}
if(tok){loadBoot();connectWs();}
</script></body></html>"#,
    )
}

async fn api_health(AxumState(mgr): AxumState<Arc<RemoteServerManager>>) -> Json<RemoteHealthResponse> {
    let settings = mgr.db.get_settings().unwrap_or_default();
    let fp = mgr.pairing.lock().host_fingerprint.clone();
    Json(RemoteHealthResponse {
        ok: true,
        app: "KX3 Code".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        protocol_version: PROTOCOL_VERSION,
        host_name: settings.devices.device_name,
        host_fingerprint: fp,
    })
}

async fn api_pair_exchange(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    Json(req): Json<PairRequest>,
) -> Result<Json<PairTokenResponse>, (StatusCode, Json<Value>)> {
    let (valid, fp) = {
        let p = mgr.pairing.lock();
        let ok = p.expires_at > now_ms() && constant_time_eq(p.pin.as_bytes(), req.pin.trim().as_bytes());
        (ok, p.host_fingerprint.clone())
    };
    if !valid {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Invalid or expired pairing PIN" })),
        ));
    }

    let raw_token = format!(
        "kx3r_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let token_hash = sha256_hex(&raw_token);
    let device_id = Uuid::new_v4().to_string();
    let device_name = if req.device_name.trim().is_empty() {
        "Mobile Remote".to_string()
    } else {
        req.device_name.trim().to_string()
    };

    let dev = mgr
        .db
        .insert_remote_device(&device_id, &device_name, &req.platform, &token_hash)
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": e.to_string() })),
            )
        })?;

    // Immediately rotate the one-time pairing PIN after successful exchange
    mgr.rotate_pairing_pin();

    let host_name = mgr
        .db
        .get_settings()
        .map(|s| s.devices.device_name)
        .unwrap_or_else(|_| "KX3-Host".into());

    Ok(Json(PairTokenResponse {
        device_id: dev.id,
        device_name: dev.name,
        token: raw_token,
        host_name,
        host_fingerprint: fp,
        protocol_version: PROTOCOL_VERSION,
        created_at: dev.created_at,
    }))
}

async fn api_bootstrap(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    Ok(Json(mgr.build_bootstrap_json()))
}

async fn api_list_threads(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let list = mgr.db.list_threads(false).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(json!(list)))
}

async fn api_create_thread(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    Json(req): Json<CreateThreadRequest>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let t = mgr
        .db
        .create_thread(req.project_id, req.title, None, None, None, None, None, None)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(json!(t)))
}

async fn api_list_messages(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    AxumPath(thread_id): AxumPath<String>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let msgs = mgr
        .db
        .list_messages(&thread_id)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(json!(msgs)))
}

async fn api_send_message(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    AxumPath(thread_id): AxumPath<String>,
    Json(req): Json<SendMessageRequest>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let ack = mgr
        .dispatch_command(RemoteCommand::SendMessage {
            thread_id,
            content: req.content,
        })
        .await;
    Ok(Json(json!(ack)))
}

async fn api_stop_run(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    AxumPath(thread_id): AxumPath<String>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let ack = mgr
        .dispatch_command(RemoteCommand::StopRun { thread_id })
        .await;
    Ok(Json(json!(ack)))
}

async fn api_compact_thread(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    AxumPath(thread_id): AxumPath<String>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let ack = mgr
        .dispatch_command(RemoteCommand::CompactThread { thread_id })
        .await;
    Ok(Json(json!(ack)))
}

async fn api_resolve_approval(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    AxumPath(approval_id): AxumPath<String>,
    Json(req): Json<ResolveApprovalRequest>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let ack = mgr
        .dispatch_command(RemoteCommand::ResolveApproval {
            approval_id,
            approved: req.approved,
        })
        .await;
    Ok(Json(json!(ack)))
}

async fn api_answer_ask_user(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    AxumPath(request_id): AxumPath<String>,
    Json(answer): Json<AskUserAnswer>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let ack = mgr
        .dispatch_command(RemoteCommand::AnswerAskUser { request_id, answer })
        .await;
    Ok(Json(json!(ack)))
}

async fn api_list_artifacts(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    AxumPath(thread_id): AxumPath<String>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    Ok(Json(json!(mgr.antigravity.list_artifacts(&thread_id))))
}

async fn api_approve_artifact(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    AxumPath((thread_id, name)): AxumPath<(String, String)>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let ack = mgr
        .dispatch_command(RemoteCommand::ApproveArtifact {
            thread_id,
            artifact_name: name,
        })
        .await;
    Ok(Json(json!(ack)))
}

#[derive(Deserialize)]
struct PathQuery {
    path: Option<String>,
    file: Option<String>,
}

async fn api_git_summary(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    Query(q): Query<PathQuery>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let root = q
        .path
        .or_else(|| mgr.db.list_projects().ok().and_then(|v| v.first().map(|p| p.path.clone())))
        .unwrap_or_else(|| ".".to_string());
    let summary = git::get_summary(&root);
    Ok(Json(json!(summary)))
}

async fn api_git_diff(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    Query(q): Query<PathQuery>,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let root = q
        .path
        .or_else(|| mgr.db.list_projects().ok().and_then(|v| v.first().map(|p| p.path.clone())))
        .unwrap_or_else(|| ".".to_string());
    let diff = git::get_diff(&root, q.file.as_deref(), false).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(json!({ "diff": diff })))
}

async fn api_list_subagents(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    let list = mgr
        .db
        .list_subagent_runs(None)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Json(json!(list)))
}

async fn api_list_tasks(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    mgr.verify_bearer(&headers)?;
    Ok(Json(json!(mgr.antigravity.list_tasks())))
}

#[derive(Deserialize)]
struct WsQuery {
    token: Option<String>,
}

async fn api_ws_upgrade(
    AxumState(mgr): AxumState<Arc<RemoteServerManager>>,
    headers: HeaderMap,
    Query(q): Query<WsQuery>,
    ws: WebSocketUpgrade,
) -> Result<impl IntoResponse, StatusCode> {
    if let Some(tok) = q.token.as_deref() {
        mgr.verify_raw_token(tok)?;
    } else {
        mgr.verify_bearer(&headers)?;
    }
    Ok(ws.on_upgrade(move |socket| handle_ws_client(mgr, socket)))
}

async fn handle_ws_client(mgr: Arc<RemoteServerManager>, socket: WebSocket) {
    mgr.connected_clients.fetch_add(1, Ordering::Relaxed);
    let mut rx = mgr.event_tx.subscribe();
    let (mut ws_tx, mut ws_rx) = socket.split();

    let (direct_tx, mut direct_rx) = tokio::sync::mpsc::channel::<RemoteEvent>(32);
    let _ = direct_tx
        .send(RemoteEvent::HostSnapshot {
            payload: mgr.build_bootstrap_json(),
        })
        .await;

    let send_task = tokio::spawn(async move {
        loop {
            tokio::select! {
                Some(ev) = direct_rx.recv() => {
                    if let Ok(txt) = serde_json::to_string(&ev) {
                        if ws_tx.send(Message::Text(txt)).await.is_err() {
                            break;
                        }
                    }
                }
                ev = rx.recv() => {
                    match ev {
                        Ok(e) => {
                            if let Ok(txt) = serde_json::to_string(&e) {
                                if ws_tx.send(Message::Text(txt)).await.is_err() {
                                    break;
                                }
                            }
                        }
                        Err(broadcast::error::RecvError::Lagged(_)) => continue,
                        Err(broadcast::error::RecvError::Closed) => break,
                    }
                }
            }
        }
    });

    while let Some(Ok(msg)) = ws_rx.next().await {
        if let Message::Text(txt) = msg {
            if let Ok(cmd) = serde_json::from_str::<RemoteCommand>(&txt) {
                let reply = mgr.dispatch_command(cmd).await;
                let _ = direct_tx.send(reply).await;
            }
        } else if matches!(msg, Message::Close(_)) {
            break;
        }
    }

    send_task.abort();
    mgr.connected_clients.fetch_sub(1, Ordering::Relaxed);
}

fn generate_6_digit_pin() -> String {
    let bytes = Uuid::new_v4().into_bytes();
    let num = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) % 1_000_000;
    format!("{num:06}")
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn detect_lan_ips() -> Vec<String> {
    let mut out = Vec::new();
    // UDP route probe (no packet sent) reliably discovers the active Windows/Linux LAN IPv4 address
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(local) = sock.local_addr() {
                if let IpAddr::V4(v4) = local.ip() {
                    if !v4.is_loopback() {
                        out.push(v4.to_string());
                    }
                }
            }
        }
    }
    if !out.iter().any(|ip| ip == "127.0.0.1") {
        out.push("127.0.0.1".to_string());
    }
    out
}

pub fn render_qr_svg(data: &str) -> String {
    match QrCode::new(data.as_bytes()) {
        Ok(code) => code
            .render::<svg::Color>()
            .min_dimensions(180, 180)
            .dark_color(svg::Color("#e0f2fe"))
            .light_color(svg::Color("#06101f"))
            .quiet_zone(true)
            .build(),
        Err(_) => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kx3_remote_client::{Kx3RemoteClient, RemoteClientError};

    #[tokio::test]
    async fn e2e_pair_bootstrap_ws_and_revoke_flow() {
        let tmp_db = std::env::temp_dir().join(format!("kx3_remote_e2e_{}.db", Uuid::new_v4()));
        let tmp_art = std::env::temp_dir().join(format!("kx3_remote_art_{}", Uuid::new_v4()));
        let db = Arc::new(Database::open(tmp_db.clone()).expect("db"));
        let pty = Arc::new(PtyManager::new());
        let harness = Arc::new(HarnessCoordinator::new());
        let mcp = Arc::new(McpManager::new());
        let (event_tx, _) = broadcast::channel(64);
        let ag = Arc::new(AntigravityEngine::new(tmp_art.clone(), event_tx.clone()));
        let server = Arc::new(RemoteServerManager::new(
            Arc::clone(&db),
            pty,
            harness,
            mcp,
            Arc::clone(&ag),
            event_tx,
        ));

        let addr = server.start("localhost", 0).await.expect("bind server");
        let status = server.status();
        assert!(status.running);
        assert!(status.qr_svg.contains("<svg"));
        assert_eq!(status.pairing_pin.len(), 6);

        let (mut client, parsed) =
            Kx3RemoteClient::from_pairing_uri(&status.pairing_uri).expect("parse uri");
        assert_eq!(parsed.port, addr.port());

        // 1. Health check
        let health = client.health().await.expect("health");
        assert!(health.ok);
        assert_eq!(health.protocol_version, PROTOCOL_VERSION);

        // 2. Pair using one-time PIN
        let paired = client
            .pair(&status.pairing_pin, "Pixel 9 Rust Remote", "android")
            .await
            .expect("pair");
        assert!(!paired.token.is_empty());

        // 3. Authenticated bootstrap + create thread
        let boot = client.bootstrap().await.expect("bootstrap");
        assert_eq!(boot["protocolVersion"], PROTOCOL_VERSION);
        let created = client
            .create_thread(None, Some("Mobile E2E Thread".into()))
            .await
            .expect("create thread");
        let tid = created["id"].as_str().expect("thread id");

        // 4. WebSocket duplex test: Ping -> Pong + live broadcast StepsUpdated
        let (cmd_tx, mut ev_rx) = client.connect_events().await.expect("connect ws");
        cmd_tx
            .send(RemoteCommand::Ping { nonce: 777 })
            .await
            .expect("send ping");
        ag.update_steps(
            None,
            tid,
            vec![kx3_remote_protocol::StepItem {
                title: "Remote step".into(),
                status: "done".into(),
            }],
        );

        let mut got_pong = false;
        let mut got_steps = false;
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(4);
        while tokio::time::Instant::now() < deadline && !(got_pong && got_steps) {
            if let Ok(Some(ev)) =
                tokio::time::timeout(std::time::Duration::from_millis(500), ev_rx.recv()).await
            {
                match ev {
                    RemoteEvent::Pong { nonce: 777, .. } => got_pong = true,
                    RemoteEvent::StepsUpdated { thread_id, .. } if thread_id == tid => {
                        got_steps = true
                    }
                    _ => {}
                }
            }
        }
        assert!(got_pong, "expected WS Pong");
        assert!(got_steps, "expected live WS StepsUpdated broadcast");

        // 5. Revoke device and prove 401 Unauthorized immediately
        assert!(db.revoke_remote_device(&paired.device_id).unwrap());
        let revoked_err = client.bootstrap().await.expect_err("must reject revoked token");
        match revoked_err {
            RemoteClientError::Api { status, .. } => assert_eq!(status, 401),
            other => panic!("expected 401 Api error, got {other:?}"),
        }

        server.stop();
        let _ = std::fs::remove_file(tmp_db);
        let _ = std::fs::remove_dir_all(tmp_art);
    }
}
