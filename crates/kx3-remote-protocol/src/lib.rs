use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Wire protocol version negotiated between KX3 Code Desktop and Remote clients.
pub const PROTOCOL_VERSION: u32 = 1;

/// Default local/LAN TCP port for the embedded KX3 Remote daemon.
pub const DEFAULT_REMOTE_PORT: u16 = 47831;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteHealthResponse {
    pub ok: bool,
    pub app: String,
    pub version: String,
    pub protocol_version: u32,
    pub host_name: String,
    pub host_fingerprint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PairRequest {
    pub pin: String,
    pub device_name: String,
    #[serde(default = "default_platform")]
    pub platform: String,
}

fn default_platform() -> String {
    "mobile".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PairTokenResponse {
    pub device_id: String,
    pub device_name: String,
    pub token: String,
    pub host_name: String,
    pub host_fingerprint: String,
    pub protocol_version: u32,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDeviceInfo {
    pub id: String,
    pub name: String,
    pub platform: String,
    pub created_at: i64,
    pub last_seen_at: i64,
    pub revoked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteHostStatus {
    pub running: bool,
    pub bind_mode: String, // "off" | "localhost" | "lan"
    pub port: u16,
    pub host_name: String,
    pub host_fingerprint: String,
    pub lan_addresses: Vec<String>,
    pub relay_url: Option<String>,
    pub pairing_pin: String,
    pub pairing_uri: String,
    pub pairing_expires_at: i64,
    pub qr_svg: String,
    pub connected_clients: usize,
    pub paired_devices: Vec<RemoteDeviceInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StepItem {
    pub title: String,
    pub status: String, // "pending" | "in_progress" | "done" | "skipped" | "failed"
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactSummary {
    pub id: String,
    pub thread_id: String,
    pub name: String,
    pub path: String,
    pub summary: String,
    pub user_facing: bool,
    pub request_feedback: bool,
    pub approved: bool,
    pub updated_at: i64,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AskUserQuestion {
    pub question: String,
    pub options: Vec<String>,
    #[serde(default)]
    pub is_multi_select: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AskUserPrompt {
    pub request_id: String,
    pub thread_id: String,
    pub questions: Vec<AskUserQuestion>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AskUserAnswer {
    pub answers: Vec<Vec<String>>,
    #[serde(default)]
    pub custom_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundTaskInfo {
    pub id: String,
    pub thread_id: Option<String>,
    pub label: String,
    pub command: String,
    pub cwd: String,
    pub status: String, // "running" | "finished" | "killed" | "error"
    pub exit_code: Option<i32>,
    pub started_at: i64,
    pub finished_at: Option<i64>,
    pub recent_output: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendMessageRequest {
    pub content: String,
    #[serde(default)]
    pub attachments: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveApprovalRequest {
    pub approved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateThreadRequest {
    pub project_id: Option<String>,
    pub title: Option<String>,
}

/// Commands sent from a Mobile Remote client to the KX3 Code Desktop host over WebSocket.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RemoteCommand {
    Ping {
        nonce: u64,
    },
    RequestSnapshot,
    SendMessage {
        thread_id: String,
        content: String,
    },
    StopRun {
        thread_id: String,
    },
    CompactThread {
        thread_id: String,
    },
    CreateThread {
        project_id: Option<String>,
        title: Option<String>,
    },
    SwitchProject {
        project_id: Option<String>,
    },
    ResolveApproval {
        approval_id: String,
        approved: bool,
    },
    AnswerAskUser {
        request_id: String,
        answer: AskUserAnswer,
    },
    ApproveArtifact {
        thread_id: String,
        artifact_name: String,
    },
    PtySpawn {
        cwd: Option<String>,
        cols: u16,
        rows: u16,
    },
    PtyWrite {
        session_id: String,
        data: String,
    },
    PtyResize {
        session_id: String,
        cols: u16,
        rows: u16,
    },
    PtyKill {
        session_id: String,
    },
    RunSlashCommand {
        thread_id: String,
        command: String,
    },
    SetOrchestratorMode {
        mode: String,
    },
    SetProjectSkills {
        project_id: String,
        skill_mode: String,
        enabled_skills: Vec<String>,
        disabled_skills: Vec<String>,
        auto_mcp_servers: Vec<String>,
    },
}

/// Real-time events broadcast from KX3 Code Desktop host to all connected Remote clients.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RemoteEvent {
    Pong {
        nonce: u64,
        ts: i64,
    },
    CommandAck {
        ok: bool,
        action: String,
        detail: Option<String>,
    },
    HostSnapshot {
        payload: Value,
    },
    ChatStream {
        event: Value,
    },
    StepsUpdated {
        thread_id: String,
        steps: Vec<StepItem>,
    },
    FocusUpdated {
        thread_id: String,
        focus: String,
    },
    ArtifactUpdated {
        artifact: ArtifactSummary,
    },
    ApprovalRequested {
        approval_id: String,
        thread_id: String,
        tool_name: String,
        arguments: String,
    },
    AskUserRequested {
        prompt: AskUserPrompt,
    },
    SubagentsUpdated {
        thread_id: Option<String>,
        count: usize,
    },
    TaskUpdated {
        task: BackgroundTaskInfo,
    },
    PtyOutput {
        session_id: String,
        data: String,
    },
    PtyExit {
        session_id: String,
        exit_code: i32,
    },
    GitUpdated {
        project_path: Option<String>,
    },
    Heartbeat {
        ts: i64,
    },
}

/// Build the canonical QR pairing URI scanned by Rust Mobile Remote apps.
pub fn build_pairing_uri(host: &str, port: u16, pin: &str, fingerprint: &str) -> String {
    format!("kx3remote://pair?host={host}&port={port}&code={pin}&fp={fingerprint}&v={PROTOCOL_VERSION}")
}

/// Parse a `kx3remote://pair?...` URI on the mobile client side.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedPairingUri {
    pub host: String,
    pub port: u16,
    pub pin: String,
    pub fingerprint: String,
    pub version: u32,
}

pub fn parse_pairing_uri(uri: &str) -> Result<ParsedPairingUri, String> {
    let rest = uri
        .trim()
        .strip_prefix("kx3remote://pair?")
        .ok_or_else(|| "URI must start with kx3remote://pair?".to_string())?;
    let mut host = String::new();
    let mut port = DEFAULT_REMOTE_PORT;
    let mut pin = String::new();
    let mut fp = String::new();
    let mut version = PROTOCOL_VERSION;

    for part in rest.split('&') {
        if let Some((k, v)) = part.split_once('=') {
            match k {
                "host" => host = v.to_string(),
                "port" => {
                    port = v
                        .parse::<u16>()
                        .map_err(|_| format!("Invalid port in pairing URI: {v}"))?;
                }
                "code" | "pin" => pin = v.to_string(),
                "fp" => fp = v.to_string(),
                "v" => version = v.parse::<u32>().unwrap_or(PROTOCOL_VERSION),
                _ => {}
            }
        }
    }

    if host.is_empty() || pin.is_empty() {
        return Err("Pairing URI missing host or code".to_string());
    }

    Ok(ParsedPairingUri {
        host,
        port,
        pin,
        fingerprint: fp,
        version,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrips_pairing_uri_and_wire_enums() {
        let uri = build_pairing_uri("192.168.1.42", 47831, "839204", "ab12cd34");
        let parsed = parse_pairing_uri(&uri).expect("parse uri");
        assert_eq!(parsed.host, "192.168.1.42");
        assert_eq!(parsed.port, 47831);
        assert_eq!(parsed.pin, "839204");
        assert_eq!(parsed.fingerprint, "ab12cd34");
        assert_eq!(parsed.version, PROTOCOL_VERSION);

        let cmd = RemoteCommand::SendMessage {
            thread_id: "t-1".into(),
            content: "Build APK".into(),
        };
        let raw = serde_json::to_string(&cmd).unwrap();
        let back: RemoteCommand = serde_json::from_str(&raw).unwrap();
        match back {
            RemoteCommand::SendMessage { thread_id, content } => {
                assert_eq!(thread_id, "t-1");
                assert_eq!(content, "Build APK");
            }
            _ => panic!("unexpected variant"),
        }

        let ev = RemoteEvent::StepsUpdated {
            thread_id: "t-1".into(),
            steps: vec![StepItem {
                title: "Build release".into(),
                status: "in_progress".into(),
            }],
        };
        let ev_raw = serde_json::to_string(&ev).unwrap();
        assert!(ev_raw.contains("\"type\":\"steps_updated\""));
    }
}
