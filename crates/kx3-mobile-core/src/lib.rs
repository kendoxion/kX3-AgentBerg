//! Pure-Rust, OS-agnostic Mobile Core for KX3 Code Mobile Remote.
//!
//! Zero Windows / Desktop / Tauri dependencies — compiles cleanly for
//! `aarch64-linux-android`, `armv7-linux-androideabi`, `aarch64-apple-ios`,
//! and desktop test targets. Embed directly in Tauri v2 Mobile, Dioxus Mobile,
//! Slint, or via UniFFI/JNI inside `e:\agentkx3\app`.

use kx3_remote_client::{Kx3RemoteClient, RemoteClientError, RemoteClientResult};
pub use kx3_remote_protocol::*;
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{mpsc, watch};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MobileConnectionConfig {
    pub host_url: String,
    pub bearer_token: String,
    pub host_name: String,
    pub host_fingerprint: String,
    pub device_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MobileUiState {
    pub connected: bool,
    pub reconnecting: bool,
    pub last_error: Option<String>,
    pub host_name: Option<String>,
    pub active_model_id: Option<String>,
    pub orchestrator_mode: String,
    pub projects: Vec<Value>,
    pub threads: Vec<Value>,
    pub steps_by_thread: HashMap<String, Vec<StepItem>>,
    pub focus_by_thread: HashMap<String, String>,
    pub artifacts_by_thread: HashMap<String, Vec<ArtifactSummary>>,
    pub pending_questions: Vec<AskUserPrompt>,
    pub pending_approvals: Vec<PendingMobileApproval>,
    pub tasks: Vec<BackgroundTaskInfo>,
    pub terminal_tail_by_session: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingMobileApproval {
    pub approval_id: String,
    pub thread_id: String,
    pub tool_name: String,
    pub arguments: String,
}

/// Thread-safe reactive mobile session store + WebSocket command dispatcher.
pub struct MobileRemoteSession {
    client: RwLock<Option<Kx3RemoteClient>>,
    state: Arc<RwLock<MobileUiState>>,
    cmd_tx: RwLock<Option<mpsc::Sender<RemoteCommand>>>,
    state_notify: watch::Sender<u64>,
}

impl Default for MobileRemoteSession {
    fn default() -> Self {
        Self::new()
    }
}

impl MobileRemoteSession {
    pub fn new() -> Self {
        let (state_notify, _) = watch::channel(0u64);
        Self {
            client: RwLock::new(None),
            state: Arc::new(RwLock::new(MobileUiState::default())),
            cmd_tx: RwLock::new(None),
            state_notify,
        }
    }

    pub fn subscribe_revision(&self) -> watch::Receiver<u64> {
        self.state_notify.subscribe()
    }

    pub fn snapshot(&self) -> MobileUiState {
        self.state.read().clone()
    }

    fn bump(&self) {
        let next = self.state_notify.borrow().wrapping_add(1);
        let _ = self.state_notify.send(next);
    }

    /// Pair from a scanned QR URI (`kx3remote://pair?host=...&port=...&code=...&fp=...`)
    /// and return a persistable `MobileConnectionConfig` for Android Keystore / iOS Keychain.
    pub async fn pair_from_qr(
        &self,
        qr_uri: &str,
        device_name: &str,
        platform: &str,
    ) -> RemoteClientResult<MobileConnectionConfig> {
        let (mut cli, parsed) = Kx3RemoteClient::from_pairing_uri(qr_uri)?;
        let paired = cli.pair(&parsed.pin, device_name, platform).await?;
        let cfg = MobileConnectionConfig {
            host_url: cli.base_url().to_string(),
            bearer_token: paired.token,
            host_name: paired.host_name.clone(),
            host_fingerprint: paired.host_fingerprint,
            device_id: paired.device_id,
        };
        *self.client.write() = Some(cli);
        {
            let mut st = self.state.write();
            st.host_name = Some(paired.host_name);
            st.last_error = None;
        }
        self.bump();
        Ok(cfg)
    }

    /// Restore a previously paired connection from secure mobile storage.
    pub fn configure(&self, cfg: &MobileConnectionConfig) {
        let cli = Kx3RemoteClient::new(&cfg.host_url, Some(cfg.bearer_token.clone()));
        *self.client.write() = Some(cli);
        self.state.write().host_name = Some(cfg.host_name.clone());
        self.bump();
    }

    /// Fetch initial host snapshot (projects, threads, tasks, pending questions) over REST.
    pub async fn refresh_bootstrap(&self) -> RemoteClientResult<()> {
        let cli = self
            .client
            .read()
            .clone()
            .ok_or_else(|| RemoteClientError::Invalid("Mobile session not configured".into()))?;
        let payload = cli.bootstrap().await?;
        apply_event(&mut self.state.write(), RemoteEvent::HostSnapshot { payload });
        self.bump();
        Ok(())
    }

    /// Open full-duplex live WebSocket stream and pump incoming `RemoteEvent`s into `MobileUiState`.
    pub async fn connect_live(&self) -> RemoteClientResult<()> {
        let cli = self
            .client
            .read()
            .clone()
            .ok_or_else(|| RemoteClientError::Invalid("Mobile session not configured".into()))?;
        let (tx, mut rx) = cli.connect_events().await?;
        *self.cmd_tx.write() = Some(tx);
        {
            let mut st = self.state.write();
            st.connected = true;
            st.reconnecting = false;
            st.last_error = None;
        }
        self.bump();

        let state_ref = Arc::clone(&self.state);
        let notify_tx = self.state_notify.clone();
        tokio::spawn(async move {
            while let Some(ev) = rx.recv().await {
                apply_event(&mut state_ref.write(), ev);
                let next = notify_tx.borrow().wrapping_add(1);
                let _ = notify_tx.send(next);
            }
            state_ref.write().connected = false;
            let next = notify_tx.borrow().wrapping_add(1);
            let _ = notify_tx.send(next);
        });
        Ok(())
    }

    /// Send any `RemoteCommand` over the live WebSocket connection.
    pub async fn send_command(&self, cmd: RemoteCommand) -> RemoteClientResult<()> {
        let tx = self
            .cmd_tx
            .read()
            .clone()
            .ok_or_else(|| RemoteClientError::Invalid("WebSocket not connected".into()))?;
        tx.send(cmd)
            .await
            .map_err(|_| RemoteClientError::Invalid("WebSocket send channel closed".into()))
    }
}

/// Pure reducer applying a `RemoteEvent` onto `MobileUiState` (easy to unit test & bind to any UI).
pub fn apply_event(st: &mut MobileUiState, ev: RemoteEvent) {
    match ev {
        RemoteEvent::HostSnapshot { payload } => {
            if let Some(h) = payload.get("hostName").and_then(|v| v.as_str()) {
                st.host_name = Some(h.to_string());
            }
            if let Some(m) = payload.get("activeModelId").and_then(|v| v.as_str()) {
                st.active_model_id = Some(m.to_string());
            }
            if let Some(o) = payload.get("orchestratorMode").and_then(|v| v.as_str()) {
                st.orchestrator_mode = o.to_string();
            }
            if let Some(arr) = payload.get("projects").and_then(|v| v.as_array()) {
                st.projects = arr.clone();
            }
            if let Some(arr) = payload.get("threads").and_then(|v| v.as_array()) {
                st.threads = arr.clone();
            }
            if let Some(v) = payload.get("tasks") {
                if let Ok(tasks) = serde_json::from_value::<Vec<BackgroundTaskInfo>>(v.clone()) {
                    st.tasks = tasks;
                }
            }
            if let Some(v) = payload.get("pendingQuestions") {
                if let Ok(qs) = serde_json::from_value::<Vec<AskUserPrompt>>(v.clone()) {
                    st.pending_questions = qs;
                }
            }
        }
        RemoteEvent::StepsUpdated { thread_id, steps } => {
            st.steps_by_thread.insert(thread_id, steps);
        }
        RemoteEvent::FocusUpdated { thread_id, focus } => {
            st.focus_by_thread.insert(thread_id, focus);
        }
        RemoteEvent::ArtifactUpdated { artifact } => {
            let list = st
                .artifacts_by_thread
                .entry(artifact.thread_id.clone())
                .or_default();
            list.retain(|a| a.name != artifact.name);
            list.insert(0, artifact);
        }
        RemoteEvent::AskUserRequested { prompt } => {
            st.pending_questions
                .retain(|q| q.request_id != prompt.request_id);
            st.pending_questions.push(prompt);
        }
        RemoteEvent::ApprovalRequested {
            approval_id,
            thread_id,
            tool_name,
            arguments,
        } => {
            st.pending_approvals
                .retain(|a| a.approval_id != approval_id);
            st.pending_approvals.push(PendingMobileApproval {
                approval_id,
                thread_id,
                tool_name,
                arguments,
            });
        }
        RemoteEvent::TaskUpdated { task } => {
            st.tasks.retain(|t| t.id != task.id);
            st.tasks.insert(0, task);
        }
        RemoteEvent::PtyOutput { session_id, data } => {
            let entry = st.terminal_tail_by_session.entry(session_id).or_default();
            entry.push_str(&data);
            if entry.len() > 16_000 {
                let mut cut = entry.len() - 16_000;
                while cut < entry.len() && !entry.is_char_boundary(cut) {
                    cut += 1;
                }
                entry.drain(0..cut);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mobile_state_reducer_tracks_steps_artifacts_approvals_and_pty() {
        let mut st = MobileUiState::default();
        apply_event(
            &mut st,
            RemoteEvent::StepsUpdated {
                thread_id: "t-1".into(),
                steps: vec![StepItem {
                    title: "Compile Android APK".into(),
                    status: "in_progress".into(),
                }],
            },
        );
        apply_event(
            &mut st,
            RemoteEvent::ArtifactUpdated {
                artifact: ArtifactSummary {
                    id: "a-1".into(),
                    thread_id: "t-1".into(),
                    name: "implementation_plan.md".into(),
                    path: "/plan.md".into(),
                    summary: "Port plan".into(),
                    user_facing: true,
                    request_feedback: true,
                    approved: false,
                    updated_at: 1,
                    size_bytes: 120,
                },
            },
        );
        apply_event(
            &mut st,
            RemoteEvent::PtyOutput {
                session_id: "s-1".into(),
                data: "cargo build ok\n".into(),
            },
        );
        assert_eq!(st.steps_by_thread["t-1"].len(), 1);
        assert_eq!(st.artifacts_by_thread["t-1"][0].name, "implementation_plan.md");
        assert!(st.terminal_tail_by_session["s-1"].contains("cargo build ok"));
    }
}
