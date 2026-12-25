use futures_util::{SinkExt, StreamExt};
pub use kx3_remote_protocol::*;
use reqwest::Client;
use serde_json::Value;
use std::time::Duration;
use thiserror::Error;
use tokio::sync::mpsc;
use tokio_tungstenite::{connect_async, tungstenite::Message};

#[derive(Debug, Error)]
pub enum RemoteClientError {
    #[error("HTTP error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("WebSocket error: {0}")]
    Ws(#[from] tokio_tungstenite::tungstenite::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Server returned HTTP {status}: {body}")]
    Api { status: u16, body: String },
    #[error("{0}")]
    Invalid(String),
}

pub type RemoteClientResult<T> = Result<T, RemoteClientError>;

/// Reusable async Rust SDK for controlling a KX3 Code Desktop host from Mobile (Android/iOS/Tauri Mobile) or CLI.
#[derive(Debug, Clone)]
pub struct Kx3RemoteClient {
    base_url: String,
    token: Option<String>,
    http: Client,
}

impl Kx3RemoteClient {
    pub fn new(base_url: impl Into<String>, token: Option<String>) -> Self {
        let base = base_url.into().trim_end_matches('/').to_string();
        let http = Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .expect("reqwest client");
        Self {
            base_url: base,
            token,
            http,
        }
    }

    /// Construct client directly from a scanned QR pairing URI (`kx3remote://pair?...`).
    pub fn from_pairing_uri(uri: &str) -> RemoteClientResult<(Self, ParsedPairingUri)> {
        let parsed = parse_pairing_uri(uri).map_err(RemoteClientError::Invalid)?;
        let base = format!("http://{}:{}", parsed.host, parsed.port);
        Ok((Self::new(base, None), parsed))
    }

    pub fn set_token(&mut self, token: impl Into<String>) {
        self.token = Some(token.into());
    }

    pub fn token(&self) -> Option<&str> {
        self.token.as_deref()
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    fn auth_header(&self) -> RemoteClientResult<String> {
        let tok = self
            .token
            .as_deref()
            .filter(|t| !t.trim().is_empty())
            .ok_or_else(|| RemoteClientError::Invalid("No Bearer token set — call pair() first".into()))?;
        Ok(format!("Bearer {tok}"))
    }

    async fn parse_json<T: serde::de::DeserializeOwned>(resp: reqwest::Response) -> RemoteClientResult<T> {
        let status = resp.status().as_u16();
        if status >= 400 {
            let body = resp.text().await.unwrap_or_default();
            return Err(RemoteClientError::Api { status, body });
        }
        Ok(resp.json::<T>().await?)
    }

    pub async fn health(&self) -> RemoteClientResult<RemoteHealthResponse> {
        let resp = self
            .http
            .get(format!("{}/api/v1/health", self.base_url))
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    /// Exchange a one-time 6-digit PIN for a persistent Bearer token and store it on this client.
    pub async fn pair(
        &mut self,
        pin: impl Into<String>,
        device_name: impl Into<String>,
        platform: impl Into<String>,
    ) -> RemoteClientResult<PairTokenResponse> {
        let body = PairRequest {
            pin: pin.into(),
            device_name: device_name.into(),
            platform: platform.into(),
        };
        let resp = self
            .http
            .post(format!("{}/api/v1/pair/exchange", self.base_url))
            .json(&body)
            .send()
            .await?;
        let paired: PairTokenResponse = Self::parse_json(resp).await?;
        self.token = Some(paired.token.clone());
        Ok(paired)
    }

    pub async fn bootstrap(&self) -> RemoteClientResult<Value> {
        let resp = self
            .http
            .get(format!("{}/api/v1/bootstrap", self.base_url))
            .header("Authorization", self.auth_header()?)
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    pub async fn list_threads(&self) -> RemoteClientResult<Value> {
        let resp = self
            .http
            .get(format!("{}/api/v1/threads", self.base_url))
            .header("Authorization", self.auth_header()?)
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    pub async fn create_thread(
        &self,
        project_id: Option<String>,
        title: Option<String>,
    ) -> RemoteClientResult<Value> {
        let resp = self
            .http
            .post(format!("{}/api/v1/threads", self.base_url))
            .header("Authorization", self.auth_header()?)
            .json(&CreateThreadRequest { project_id, title })
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    pub async fn list_messages(&self, thread_id: &str) -> RemoteClientResult<Value> {
        let resp = self
            .http
            .get(format!("{}/api/v1/threads/{thread_id}/messages", self.base_url))
            .header("Authorization", self.auth_header()?)
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    pub async fn send_message(&self, thread_id: &str, content: impl Into<String>) -> RemoteClientResult<Value> {
        let resp = self
            .http
            .post(format!("{}/api/v1/threads/{thread_id}/send", self.base_url))
            .header("Authorization", self.auth_header()?)
            .json(&SendMessageRequest {
                content: content.into(),
                attachments: Vec::new(),
            })
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    pub async fn stop_run(&self, thread_id: &str) -> RemoteClientResult<Value> {
        let resp = self
            .http
            .post(format!("{}/api/v1/threads/{thread_id}/stop", self.base_url))
            .header("Authorization", self.auth_header()?)
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    pub async fn compact_thread(&self, thread_id: &str) -> RemoteClientResult<Value> {
        let resp = self
            .http
            .post(format!("{}/api/v1/threads/{thread_id}/compact", self.base_url))
            .header("Authorization", self.auth_header()?)
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    pub async fn resolve_approval(&self, approval_id: &str, approved: bool) -> RemoteClientResult<Value> {
        let resp = self
            .http
            .post(format!("{}/api/v1/approvals/{approval_id}", self.base_url))
            .header("Authorization", self.auth_header()?)
            .json(&ResolveApprovalRequest { approved })
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    pub async fn answer_ask_user(
        &self,
        request_id: &str,
        answer: AskUserAnswer,
    ) -> RemoteClientResult<Value> {
        let resp = self
            .http
            .post(format!("{}/api/v1/ask-user/{request_id}", self.base_url))
            .header("Authorization", self.auth_header()?)
            .json(&answer)
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    pub async fn list_artifacts(&self, thread_id: &str) -> RemoteClientResult<Vec<ArtifactSummary>> {
        let resp = self
            .http
            .get(format!("{}/api/v1/artifacts/{thread_id}", self.base_url))
            .header("Authorization", self.auth_header()?)
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    pub async fn list_tasks(&self) -> RemoteClientResult<Vec<BackgroundTaskInfo>> {
        let resp = self
            .http
            .get(format!("{}/api/v1/tasks", self.base_url))
            .header("Authorization", self.auth_header()?)
            .send()
            .await?;
        Self::parse_json(resp).await
    }

    /// Open a full-duplex WebSocket event/command stream to the KX3 Code host.
    /// Returns `(command_tx, event_rx)` so any mobile UI framework can drive state reactively.
    pub async fn connect_events(
        &self,
    ) -> RemoteClientResult<(mpsc::Sender<RemoteCommand>, mpsc::Receiver<RemoteEvent>)> {
        let tok = self
            .token
            .as_deref()
            .filter(|t| !t.trim().is_empty())
            .ok_or_else(|| RemoteClientError::Invalid("No Bearer token set — call pair() first".into()))?;

        let ws_base = if let Some(rest) = self.base_url.strip_prefix("https://") {
            format!("wss://{rest}")
        } else if let Some(rest) = self.base_url.strip_prefix("http://") {
            format!("ws://{rest}")
        } else {
            format!("ws://{}", self.base_url)
        };
        let ws_url = format!("{ws_base}/api/v1/ws?token={tok}");

        let (ws_stream, _) = connect_async(&ws_url).await?;
        let (mut ws_write, mut ws_read) = ws_stream.split();

        let (cmd_tx, mut cmd_rx) = mpsc::channel::<RemoteCommand>(64);
        let (ev_tx, ev_rx) = mpsc::channel::<RemoteEvent>(128);

        tokio::spawn(async move {
            while let Some(cmd) = cmd_rx.recv().await {
                if let Ok(json) = serde_json::to_string(&cmd) {
                    if ws_write.send(Message::Text(json)).await.is_err() {
                        break;
                    }
                }
            }
            let _ = ws_write.close().await;
        });

        tokio::spawn(async move {
            while let Some(Ok(msg)) = ws_read.next().await {
                if let Message::Text(txt) = msg {
                    if let Ok(ev) = serde_json::from_str::<RemoteEvent>(&txt) {
                        if ev_tx.send(ev).await.is_err() {
                            break;
                        }
                    }
                }
            }
        });

        Ok((cmd_tx, ev_rx))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constructs_client_from_pairing_uri() {
        let uri = build_pairing_uri("10.0.0.5", 47831, "123456", "deadbeef");
        let (client, parsed) = Kx3RemoteClient::from_pairing_uri(&uri).expect("client");
        assert_eq!(client.base_url(), "http://10.0.0.5:47831");
        assert_eq!(parsed.pin, "123456");
    }
}
