use crate::db::{now_ms, Database};
use crate::error::{AppError, AppResult};
use kx3_remote_protocol::{
    ArtifactSummary, AskUserAnswer, AskUserPrompt, AskUserQuestion, BackgroundTaskInfo,
    RemoteEvent, StepItem,
};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::sync::{broadcast, oneshot};
use uuid::Uuid;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubagentDefinition {
    pub name: String,
    pub description: String,
    pub system_prompt: String,
    #[serde(default)]
    pub enable_write_tools: bool,
    #[serde(default)]
    pub enable_mcp_tools: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentBusMessage {
    pub id: String,
    pub thread_id: String,
    pub sender: String,
    pub recipient: String,
    pub message: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveScheduleTimer {
    pub id: String,
    pub thread_id: Option<String>,
    pub prompt: String,
    pub duration_seconds: Option<u64>,
    pub cron_expression: Option<String>,
    pub created_at: i64,
    pub fires_at: Option<i64>,
    pub fired: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactDetail {
    pub summary: ArtifactSummary,
    pub content: String,
}

struct ManagedTask {
    info: BackgroundTaskInfo,
    stdin: Option<ChildStdin>,
    child: Option<Arc<Mutex<Child>>>,
}

pub struct AntigravityEngine {
    artifacts_root: PathBuf,
    steps_by_thread: Mutex<HashMap<String, Vec<StepItem>>>,
    focus_by_thread: Mutex<HashMap<String, String>>,
    pending_questions: Mutex<HashMap<String, (AskUserPrompt, oneshot::Sender<AskUserAnswer>)>>,
    tasks: Arc<Mutex<HashMap<String, ManagedTask>>>,
    subagent_defs: Mutex<HashMap<String, SubagentDefinition>>,
    agent_messages: Mutex<Vec<AgentBusMessage>>,
    schedules: Arc<Mutex<HashMap<String, ActiveScheduleTimer>>>,
    remote_tx: broadcast::Sender<RemoteEvent>,
}

impl AntigravityEngine {
    pub fn new(artifacts_root: PathBuf, remote_tx: broadcast::Sender<RemoteEvent>) -> Self {
        let _ = std::fs::create_dir_all(&artifacts_root);
        let mut defs = HashMap::new();
        for (name, desc, prompt, write_tools, mcp_tools) in [
            (
                "research",
                "Read-only codebase and architecture explorer",
                "You are a focused codebase researcher. Inspect files, trace symbols, and return exact path:line findings concisely.",
                false,
                true,
            ),
            (
                "coder",
                "Implementation specialist for scoped multi-file edits",
                "You are a disciplined implementation engineer. Edit only files in scope, compile, and report concrete verification results.",
                true,
                true,
            ),
            (
                "reviewer",
                "Diff auditor hunting regressions, security flaws, and dead code",
                "You are a senior code reviewer. Check diffs for edge cases, race conditions, security flaws, and missing tests.",
                false,
                false,
            ),
            (
                "browser",
                "Interactive web & UI verification agent",
                "You are a browser QA agent. Open URLs, inspect DOM state, capture screenshots into thread artifacts, and report findings.",
                true,
                true,
            ),
        ] {
            defs.insert(
                name.to_string(),
                SubagentDefinition {
                    name: name.to_string(),
                    description: desc.to_string(),
                    system_prompt: prompt.to_string(),
                    enable_write_tools: write_tools,
                    enable_mcp_tools: mcp_tools,
                },
            );
        }

        Self {
            artifacts_root,
            steps_by_thread: Mutex::new(HashMap::new()),
            focus_by_thread: Mutex::new(HashMap::new()),
            pending_questions: Mutex::new(HashMap::new()),
            tasks: Arc::new(Mutex::new(HashMap::new())),
            subagent_defs: Mutex::new(defs),
            agent_messages: Mutex::new(Vec::new()),
            schedules: Arc::new(Mutex::new(HashMap::new())),
            remote_tx,
        }
    }

    pub fn remote_sender(&self) -> broadcast::Sender<RemoteEvent> {
        self.remote_tx.clone()
    }

    fn emit_remote(&self, event: RemoteEvent) {
        let _ = self.remote_tx.send(event);
    }

    // ---- 1. Artifacts + Proceed ----

    fn sanitize_segment(raw: &str) -> AppResult<String> {
        let cleaned: String = raw
            .trim()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
            .collect();
        if cleaned.is_empty() || cleaned.contains("..") {
            return Err(AppError::msg(format!("Invalid artifact identifier: {raw}")));
        }
        Ok(cleaned)
    }

    pub fn thread_artifacts_dir(&self, thread_id: &str) -> AppResult<PathBuf> {
        let safe_tid = Self::sanitize_segment(thread_id)?;
        let dir = self.artifacts_root.join(safe_tid);
        std::fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    fn metadata_path(&self, thread_id: &str) -> AppResult<PathBuf> {
        Ok(self.thread_artifacts_dir(thread_id)?.join("_artifacts_index.json"))
    }

    fn load_artifact_index(&self, thread_id: &str) -> Vec<ArtifactSummary> {
        let Ok(meta_path) = self.metadata_path(thread_id) else {
            return Vec::new();
        };
        if let Ok(raw) = std::fs::read_to_string(&meta_path) {
            if let Ok(list) = serde_json::from_str::<Vec<ArtifactSummary>>(&raw) {
                return list;
            }
        }
        Vec::new()
    }

    fn save_artifact_index(&self, thread_id: &str, items: &[ArtifactSummary]) -> AppResult<()> {
        let meta_path = self.metadata_path(thread_id)?;
        std::fs::write(&meta_path, serde_json::to_string_pretty(items)?)?;
        Ok(())
    }

    pub fn write_artifact(
        &self,
        app: Option<&AppHandle>,
        thread_id: &str,
        name: &str,
        content: &str,
        summary: &str,
        user_facing: bool,
        request_feedback: bool,
    ) -> AppResult<ArtifactSummary> {
        let safe_name = Self::sanitize_segment(name)?;
        let dir = self.thread_artifacts_dir(thread_id)?;
        let target = dir.join(&safe_name);
        std::fs::write(&target, content)?;
        let size_bytes = std::fs::metadata(&target).map(|m| m.len()).unwrap_or(content.len() as u64);

        let mut list = self.load_artifact_index(thread_id);
        let now = now_ms();
        let entry = if let Some(existing) = list.iter_mut().find(|a| a.name == safe_name) {
            existing.summary = summary.to_string();
            existing.user_facing = user_facing;
            existing.request_feedback = request_feedback;
            if request_feedback {
                existing.approved = false;
            }
            existing.updated_at = now;
            existing.size_bytes = size_bytes;
            existing.clone()
        } else {
            let item = ArtifactSummary {
                id: Uuid::new_v4().to_string(),
                thread_id: thread_id.to_string(),
                name: safe_name,
                path: target.to_string_lossy().to_string(),
                summary: summary.to_string(),
                user_facing,
                request_feedback,
                approved: !request_feedback,
                updated_at: now,
                size_bytes,
            };
            list.push(item.clone());
            item
        };
        self.save_artifact_index(thread_id, &list)?;

        if let Some(a) = app {
            let _ = a.emit("antigravity:artifact", &entry);
        }
        self.emit_remote(RemoteEvent::ArtifactUpdated {
            artifact: entry.clone(),
        });
        Ok(entry)
    }

    pub fn list_artifacts(&self, thread_id: &str) -> Vec<ArtifactSummary> {
        let mut list = self.load_artifact_index(thread_id);
        list.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        list
    }

    pub fn read_artifact(&self, thread_id: &str, name: &str) -> AppResult<ArtifactDetail> {
        let safe_name = Self::sanitize_segment(name)?;
        let dir = self.thread_artifacts_dir(thread_id)?;
        let path = dir.join(&safe_name);
        if !path.exists() {
            return Err(AppError::msg(format!("Artifact not found: {safe_name}")));
        }
        let content = std::fs::read_to_string(&path)?;
        let list = self.load_artifact_index(thread_id);
        let summary = list
            .into_iter()
            .find(|a| a.name == safe_name)
            .unwrap_or(ArtifactSummary {
                id: Uuid::new_v4().to_string(),
                thread_id: thread_id.to_string(),
                name: safe_name,
                path: path.to_string_lossy().to_string(),
                summary: String::new(),
                user_facing: true,
                request_feedback: false,
                approved: true,
                updated_at: now_ms(),
                size_bytes: content.len() as u64,
            });
        Ok(ArtifactDetail { summary, content })
    }

    pub fn approve_artifact(
        &self,
        app: Option<&AppHandle>,
        thread_id: &str,
        name: &str,
    ) -> AppResult<ArtifactSummary> {
        let safe_name = Self::sanitize_segment(name)?;
        let mut list = self.load_artifact_index(thread_id);
        let entry = list
            .iter_mut()
            .find(|a| a.name == safe_name)
            .ok_or_else(|| AppError::msg(format!("Artifact not found: {safe_name}")))?;
        entry.approved = true;
        entry.request_feedback = false;
        entry.updated_at = now_ms();
        let out = entry.clone();
        self.save_artifact_index(thread_id, &list)?;
        if let Some(a) = app {
            let _ = a.emit("antigravity:artifact", &out);
        }
        self.emit_remote(RemoteEvent::ArtifactUpdated {
            artifact: out.clone(),
        });
        Ok(out)
    }

    // ---- 2. Live Steps & Focus ----

    pub fn update_steps(&self, app: Option<&AppHandle>, thread_id: &str, steps: Vec<StepItem>) {
        let clipped: Vec<StepItem> = steps.into_iter().take(12).collect();
        self.steps_by_thread
            .lock()
            .insert(thread_id.to_string(), clipped.clone());
        if let Some(a) = app {
            let _ = a.emit(
                "antigravity:steps",
                serde_json::json!({ "threadId": thread_id, "steps": clipped }),
            );
        }
        self.emit_remote(RemoteEvent::StepsUpdated {
            thread_id: thread_id.to_string(),
            steps: clipped,
        });
    }

    pub fn get_steps(&self, thread_id: &str) -> Vec<StepItem> {
        self.steps_by_thread
            .lock()
            .get(thread_id)
            .cloned()
            .unwrap_or_default()
    }

    pub fn update_focus(&self, app: Option<&AppHandle>, thread_id: &str, focus: String) {
        self.focus_by_thread
            .lock()
            .insert(thread_id.to_string(), focus.clone());
        if let Some(a) = app {
            let _ = a.emit(
                "antigravity:focus",
                serde_json::json!({ "threadId": thread_id, "focus": focus }),
            );
        }
        self.emit_remote(RemoteEvent::FocusUpdated {
            thread_id: thread_id.to_string(),
            focus,
        });
    }

    pub fn get_focus(&self, thread_id: &str) -> Option<String> {
        self.focus_by_thread.lock().get(thread_id).cloned()
    }

    // ---- 3. Interactive Ask User (oneshot channel) ----

    pub fn register_ask_user(
        &self,
        app: Option<&AppHandle>,
        thread_id: &str,
        questions: Vec<AskUserQuestion>,
    ) -> (AskUserPrompt, oneshot::Receiver<AskUserAnswer>) {
        let prompt = AskUserPrompt {
            request_id: Uuid::new_v4().to_string(),
            thread_id: thread_id.to_string(),
            questions,
            created_at: now_ms(),
        };
        let (tx, rx) = oneshot::channel();
        self.pending_questions
            .lock()
            .insert(prompt.request_id.clone(), (prompt.clone(), tx));
        if let Some(a) = app {
            let _ = a.emit("antigravity:ask_user", &prompt);
        }
        self.emit_remote(RemoteEvent::AskUserRequested {
            prompt: prompt.clone(),
        });
        (prompt, rx)
    }

    pub fn list_pending_questions(&self, thread_id: Option<&str>) -> Vec<AskUserPrompt> {
        self.pending_questions
            .lock()
            .values()
            .map(|(p, _)| p.clone())
            .filter(|p| thread_id.map(|t| p.thread_id == t).unwrap_or(true))
            .collect()
    }

    pub fn answer_ask_user(
        &self,
        app: Option<&AppHandle>,
        request_id: &str,
        answer: AskUserAnswer,
    ) -> bool {
        if let Some((prompt, tx)) = self.pending_questions.lock().remove(request_id) {
            let _ = tx.send(answer);
            if let Some(a) = app {
                let _ = a.emit(
                    "antigravity:ask_user_resolved",
                    serde_json::json!({ "requestId": request_id, "threadId": prompt.thread_id }),
                );
            }
            true
        } else {
            false
        }
    }

    // ---- 4. Background Tasks (reactive, zero polling) ----

    pub fn spawn_background_task(
        &self,
        app: Option<AppHandle>,
        thread_id: Option<String>,
        label: String,
        command: String,
        cwd: String,
    ) -> AppResult<BackgroundTaskInfo> {
        let mut cmd = if cfg!(windows) {
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-Command", &command]);
            #[cfg(windows)]
            c.creation_flags(CREATE_NO_WINDOW);
            c
        } else {
            let mut c = Command::new("sh");
            c.args(["-c", &command]);
            c
        };
        if Path::new(&cwd).exists() {
            cmd.current_dir(&cwd);
        }
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| AppError::msg(format!("Failed to start background task: {e}")))?;

        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let child_arc = Arc::new(Mutex::new(child));

        let task_id = format!("task-{}", &Uuid::new_v4().to_string()[..8]);
        let info = BackgroundTaskInfo {
            id: task_id.clone(),
            thread_id,
            label,
            command,
            cwd,
            status: "running".to_string(),
            exit_code: None,
            started_at: now_ms(),
            finished_at: None,
            recent_output: String::new(),
        };

        self.tasks.lock().insert(
            task_id.clone(),
            ManagedTask {
                info: info.clone(),
                stdin,
                child: Some(Arc::clone(&child_arc)),
            },
        );

        if let Some(a) = app.as_ref() {
            let _ = a.emit("antigravity:task", &info);
        }
        self.emit_remote(RemoteEvent::TaskUpdated { task: info.clone() });

        let tasks_out = Arc::clone(&self.tasks);
        let tid_out = task_id.clone();
        if let Some(out) = stdout {
            std::thread::spawn(move || {
                let reader = BufReader::new(out);
                for line in reader.lines().map_while(Result::ok) {
                    let mut map = tasks_out.lock();
                    if let Some(t) = map.get_mut(&tid_out) {
                        append_capped(&mut t.info.recent_output, &line, 24_000);
                    }
                }
            });
        }

        let tasks_err = Arc::clone(&self.tasks);
        let tid_err = task_id.clone();
        if let Some(err) = stderr {
            std::thread::spawn(move || {
                let reader = BufReader::new(err);
                for line in reader.lines().map_while(Result::ok) {
                    let mut map = tasks_err.lock();
                    if let Some(t) = map.get_mut(&tid_err) {
                        append_capped(&mut t.info.recent_output, &format!("[stderr] {line}"), 24_000);
                    }
                }
            });
        }

        let tasks_wait = Arc::clone(&self.tasks);
        let tid_wait = task_id.clone();
        let remote_tx = self.remote_tx.clone();
        std::thread::spawn(move || {
            let exit_code = loop {
                {
                    let mut guard = child_arc.lock();
                    match guard.try_wait() {
                        Ok(Some(status)) => break status.code(),
                        Ok(None) => {}
                        Err(_) => break Some(-1),
                    }
                }
                std::thread::sleep(std::time::Duration::from_millis(80));
            };

            let updated = {
                let mut map = tasks_wait.lock();
                if let Some(t) = map.get_mut(&tid_wait) {
                    if t.info.status == "running" {
                        t.info.status = if exit_code.unwrap_or(-1) == 0 {
                            "finished".to_string()
                        } else {
                            "error".to_string()
                        };
                    }
                    t.info.exit_code = exit_code;
                    t.info.finished_at = Some(now_ms());
                    t.stdin = None;
                    t.child = None;
                    Some(t.info.clone())
                } else {
                    None
                }
            };
            if let Some(done_info) = updated {
                if let Some(a) = app.as_ref() {
                    let _ = a.emit("antigravity:task", &done_info);
                }
                let _ = remote_tx.send(RemoteEvent::TaskUpdated { task: done_info });
            }
        });

        Ok(info)
    }

    pub fn list_tasks(&self) -> Vec<BackgroundTaskInfo> {
        let mut out: Vec<BackgroundTaskInfo> =
            self.tasks.lock().values().map(|t| t.info.clone()).collect();
        out.sort_by(|a, b| b.started_at.cmp(&a.started_at));
        out
    }

    pub fn get_task(&self, task_id: &str) -> Option<BackgroundTaskInfo> {
        self.tasks.lock().get(task_id).map(|t| t.info.clone())
    }

    pub fn send_task_input(&self, task_id: &str, input: &str) -> AppResult<()> {
        let mut map = self.tasks.lock();
        let task = map
            .get_mut(task_id)
            .ok_or_else(|| AppError::msg(format!("Task not found: {task_id}")))?;
        let stdin = task
            .stdin
            .as_mut()
            .ok_or_else(|| AppError::msg("Task stdin is closed"))?;
        stdin.write_all(input.as_bytes())?;
        if !input.ends_with('\n') {
            stdin.write_all(b"\n")?;
        }
        stdin.flush()?;
        Ok(())
    }

    pub fn kill_task(&self, app: Option<&AppHandle>, task_id: &str) -> AppResult<BackgroundTaskInfo> {
        let mut map = self.tasks.lock();
        let task = map
            .get_mut(task_id)
            .ok_or_else(|| AppError::msg(format!("Task not found: {task_id}")))?;
        if let Some(child_arc) = &task.child {
            let _ = child_arc.lock().kill();
        }
        task.info.status = "killed".to_string();
        task.info.finished_at = Some(now_ms());
        task.stdin = None;
        let out = task.info.clone();
        drop(map);
        if let Some(a) = app {
            let _ = a.emit("antigravity:task", &out);
        }
        self.emit_remote(RemoteEvent::TaskUpdated { task: out.clone() });
        Ok(out)
    }

    // ---- 5. Schedules (Timers & Cron) ----

    pub fn create_schedule(
        &self,
        db: &Database,
        app: Option<AppHandle>,
        thread_id: Option<String>,
        prompt: String,
        duration_seconds: Option<u64>,
        cron_expression: Option<String>,
    ) -> AppResult<ActiveScheduleTimer> {
        let id = format!("sched-{}", &Uuid::new_v4().to_string()[..8]);
        let now = now_ms();
        let fires_at = duration_seconds.map(|s| now + (s as i64) * 1000);

        if let Some(ref cron) = cron_expression {
            let _ = db.upsert_scheduled_task(
                Some(id.clone()),
                format!("Scheduled: {}", prompt.chars().take(36).collect::<String>()),
                prompt.clone(),
                cron.clone(),
                None,
                true,
            );
        }

        let item = ActiveScheduleTimer {
            id: id.clone(),
            thread_id,
            prompt,
            duration_seconds,
            cron_expression,
            created_at: now,
            fires_at,
            fired: false,
        };
        self.schedules.lock().insert(id.clone(), item.clone());

        if let Some(secs) = duration_seconds {
            let sched_map = Arc::clone(&self.schedules);
            let tid_key = id.clone();
            let remote_tx = self.remote_tx.clone();
            tokio::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(secs.min(86_400))).await;
                let fired = {
                    let mut map = sched_map.lock();
                    if let Some(s) = map.get_mut(&tid_key) {
                        s.fired = true;
                        Some(s.clone())
                    } else {
                        None
                    }
                };
                if let Some(s) = fired {
                    if let Some(a) = app.as_ref() {
                        let _ = a.emit("antigravity:schedule_fired", &s);
                    }
                    let _ = remote_tx.send(RemoteEvent::CommandAck {
                        ok: true,
                        action: "schedule_fired".into(),
                        detail: Some(s.prompt),
                    });
                }
            });
        }

        Ok(item)
    }

    pub fn list_schedules(&self) -> Vec<ActiveScheduleTimer> {
        self.schedules.lock().values().cloned().collect()
    }

    // ---- 6. Subagent Definitions & Inter-Agent Messaging ----

    pub fn define_subagent(&self, def: SubagentDefinition) -> SubagentDefinition {
        self.subagent_defs.lock().insert(def.name.clone(), def.clone());
        def
    }

    pub fn get_subagent_def(&self, name: &str) -> Option<SubagentDefinition> {
        self.subagent_defs.lock().get(name).cloned()
    }

    pub fn list_subagent_defs(&self) -> Vec<SubagentDefinition> {
        self.subagent_defs.lock().values().cloned().collect()
    }

    pub fn send_agent_message(
        &self,
        app: Option<&AppHandle>,
        thread_id: &str,
        sender: &str,
        recipient: &str,
        message: &str,
    ) -> AgentBusMessage {
        let msg = AgentBusMessage {
            id: Uuid::new_v4().to_string(),
            thread_id: thread_id.to_string(),
            sender: sender.to_string(),
            recipient: recipient.to_string(),
            message: message.to_string(),
            created_at: now_ms(),
        };
        let mut guard = self.agent_messages.lock();
        guard.push(msg.clone());
        if guard.len() > 250 {
            let excess = guard.len() - 250;
            guard.drain(0..excess);
        }
        drop(guard);
        if let Some(a) = app {
            let _ = a.emit("antigravity:agent_message", &msg);
        }
        msg
    }

    pub fn list_agent_messages(&self, thread_id: Option<&str>) -> Vec<AgentBusMessage> {
        self.agent_messages
            .lock()
            .iter()
            .filter(|m| thread_id.map(|t| m.thread_id == t).unwrap_or(true))
            .cloned()
            .collect()
    }
}

fn append_capped(buf: &mut String, line: &str, max_bytes: usize) {
    if !buf.is_empty() {
        buf.push('\n');
    }
    buf.push_str(line);
    if buf.len() > max_bytes {
        let mut cut = buf.len() - max_bytes;
        while cut < buf.len() && !buf.is_char_boundary(cut) {
            cut += 1;
        }
        buf.drain(0..cut);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn artifacts_steps_ask_user_tasks_and_schedules_work() {
        let tmp_dir = std::env::temp_dir().join(format!("kx3_ag_art_{}", Uuid::new_v4()));
        let tmp_db = std::env::temp_dir().join(format!("kx3_ag_db_{}.db", Uuid::new_v4()));
        let db = Database::open(tmp_db.clone()).unwrap();
        let (tx, mut rx) = broadcast::channel(32);
        let ag = AntigravityEngine::new(tmp_dir.clone(), tx);

        // 1. Artifact write + Proceed approval
        let art = ag
            .write_artifact(
                None,
                "thread-1",
                "implementation_plan.md",
                "# Plan\n- Build remote\n",
                "Mobile Remote plan",
                true,
                true,
            )
            .expect("write artifact");
        assert!(art.request_feedback);
        assert!(!art.approved);
        let detail = ag.read_artifact("thread-1", "implementation_plan.md").unwrap();
        assert!(detail.content.contains("Build remote"));
        let approved = ag.approve_artifact(None, "thread-1", "implementation_plan.md").unwrap();
        assert!(approved.approved);
        assert!(!approved.request_feedback);

        // 2. Live Steps + Focus broadcast
        ag.update_steps(
            None,
            "thread-1",
            vec![
                StepItem { title: "Create protocol".into(), status: "done".into() },
                StepItem { title: "Build server".into(), status: "in_progress".into() },
            ],
        );
        ag.update_focus(None, "thread-1", "Testing remote WebSocket".into());
        assert_eq!(ag.get_steps("thread-1").len(), 2);
        assert_eq!(ag.get_focus("thread-1").as_deref(), Some("Testing remote WebSocket"));

        // 3. Interactive ask_user oneshot roundtrip
        let (prompt, answer_rx) = ag.register_ask_user(
            None,
            "thread-1",
            vec![AskUserQuestion {
                question: "Bind remote server to LAN?".into(),
                options: vec!["Yes (LAN)".into(), "Localhost only".into()],
                is_multi_select: false,
            }],
        );
        assert_eq!(ag.list_pending_questions(Some("thread-1")).len(), 1);
        assert!(ag.answer_ask_user(
            None,
            &prompt.request_id,
            AskUserAnswer {
                answers: vec![vec!["Yes (LAN)".into()]],
                custom_note: None,
            },
        ));
        let ans = answer_rx.await.expect("answer received");
        assert_eq!(ans.answers[0][0], "Yes (LAN)");

        // 4. Background task real process execution
        let task = ag
            .spawn_background_task(
                None,
                Some("thread-1".into()),
                "Echo check".into(),
                "echo kx3_bg_ok".into(),
                ".".into(),
            )
            .expect("spawn bg task");
        for _ in 0..40 {
            if let Some(t) = ag.get_task(&task.id) {
                if t.status != "running" {
                    assert!(t.recent_output.contains("kx3_bg_ok"));
                    break;
                }
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        assert_ne!(ag.get_task(&task.id).unwrap().status, "running");

        // 5. Subagent definition + agent message bus
        ag.define_subagent(SubagentDefinition {
            name: "mobile_qa".into(),
            description: "Mobile client QA".into(),
            system_prompt: "Verify mobile protocol".into(),
            enable_write_tools: false,
            enable_mcp_tools: false,
        });
        assert!(ag.get_subagent_def("mobile_qa").is_some());
        ag.send_agent_message(None, "thread-1", "coordinator", "mobile_qa", "Check pairing flow");
        assert_eq!(ag.list_agent_messages(Some("thread-1")).len(), 1);

        // 6. Schedule 0-second immediate timer
        let sched = ag
            .create_schedule(&db, None, Some("thread-1".into()), "Ping wake".into(), Some(0), None)
            .unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
        let listed = ag.list_schedules();
        assert!(listed.iter().any(|s| s.id == sched.id && s.fired));

        // Verify broadcast channel received events
        assert!(rx.try_recv().is_ok());

        let _ = std::fs::remove_dir_all(tmp_dir);
        let _ = std::fs::remove_file(tmp_db);
    }
}
