use crate::error::{AppError, AppResult};
use kx3_remote_protocol::RemoteEvent;
use parking_lot::Mutex;
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::sync::broadcast;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyDataEvent {
    pub session_id: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyExitEvent {
    pub session_id: String,
    pub exit_code: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PtySpawnResult {
    pub session_id: String,
    pub shell: String,
    pub cwd: String,
}

struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

#[derive(Default)]
pub struct PtyManager {
    sessions: Arc<Mutex<HashMap<String, PtySession>>>,
    remote_tx: Arc<Mutex<Option<broadcast::Sender<RemoteEvent>>>>,
}

impl PtyManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_remote_sender(&self, tx: broadcast::Sender<RemoteEvent>) {
        *self.remote_tx.lock() = Some(tx);
    }

    fn resolve_shell(requested: Option<&str>) -> (String, Vec<String>) {
        let req = requested.unwrap_or("pwsh").to_lowercase();
        #[cfg(windows)]
        {
            match req.as_str() {
                "cmd" => ("cmd.exe".into(), vec![]),
                "wsl" => ("wsl.exe".into(), vec![]),
                "bash" => {
                    for p in [
                        r"C:\Program Files\Git\bin\bash.exe",
                        r"C:\Program Files (x86)\Git\bin\bash.exe",
                    ] {
                        if std::path::Path::new(p).exists() {
                            return (p.into(), vec!["--login".into(), "-i".into()]);
                        }
                    }
                    ("powershell.exe".into(), vec!["-NoLogo".into()])
                }
                "powershell" => ("powershell.exe".into(), vec!["-NoLogo".into()]),
                _ => {
                    if which_exists("pwsh.exe") {
                        ("pwsh.exe".into(), vec!["-NoLogo".into()])
                    } else {
                        ("powershell.exe".into(), vec!["-NoLogo".into()])
                    }
                }
            }
        }
        #[cfg(not(windows))]
        {
            let _ = req;
            let sh = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".into());
            (sh, vec!["-i".into()])
        }
    }

    pub fn spawn(
        &self,
        app: AppHandle,
        cwd: Option<String>,
        shell: Option<String>,
        cols: u16,
        rows: u16,
    ) -> AppResult<PtySpawnResult> {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(4),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AppError::msg(format!("openpty failed: {e}")))?;

        let (shell_bin, shell_args) = Self::resolve_shell(shell.as_deref());
        let working_dir = cwd
            .filter(|d| std::path::Path::new(d).exists())
            .unwrap_or_else(|| {
                std::env::current_dir()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|_| ".".into())
            });

        let mut cmd = CommandBuilder::new(&shell_bin);
        for a in &shell_args {
            cmd.arg(a);
        }
        cmd.cwd(&working_dir);
        cmd.env("TERM", "xterm-256color");

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| AppError::msg(format!("spawn shell '{shell_bin}' failed: {e}")))?;
        drop(pair.slave);

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| AppError::msg(format!("pty clone reader failed: {e}")))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| AppError::msg(format!("pty take writer failed: {e}")))?;

        let session_id = Uuid::new_v4().to_string();
        let sid_clone = session_id.clone();
        let sessions_ref = Arc::clone(&self.sessions);
        let remote_ref = Arc::clone(&self.remote_tx);

        self.sessions.lock().insert(
            session_id.clone(),
            PtySession {
                master: pair.master,
                writer,
                child,
            },
        );

        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let text = String::from_utf8_lossy(&buf[..n]).to_string();
                        if let Some(tx) = remote_ref.lock().as_ref() {
                            let _ = tx.send(RemoteEvent::PtyOutput {
                                session_id: sid_clone.clone(),
                                data: text.clone(),
                            });
                        }
                        let _ = app.emit(
                            "pty:data",
                            PtyDataEvent {
                                session_id: sid_clone.clone(),
                                data: text,
                            },
                        );
                    }
                    Err(_) => break,
                }
            }
            let exit_code = sessions_ref
                .lock()
                .get_mut(&sid_clone)
                .and_then(|s| s.child.try_wait().ok().flatten())
                .map(|st| st.exit_code());
            if let Some(tx) = remote_ref.lock().as_ref() {
                let _ = tx.send(RemoteEvent::PtyExit {
                    session_id: sid_clone.clone(),
                    exit_code: exit_code.map(|c| c as i32).unwrap_or(0),
                });
            }
            let _ = app.emit(
                "pty:exit",
                PtyExitEvent {
                    session_id: sid_clone,
                    exit_code,
                },
            );
        });

        let short_shell = std::path::Path::new(&shell_bin)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&shell_bin)
            .to_string();

        Ok(PtySpawnResult {
            session_id,
            shell: short_shell,
            cwd: working_dir,
        })
    }

    pub fn write(&self, session_id: &str, data: &str) -> AppResult<()> {
        let mut map = self.sessions.lock();
        let session = map
            .get_mut(session_id)
            .ok_or_else(|| AppError::msg("PTY session not found"))?;
        session.writer.write_all(data.as_bytes())?;
        session.writer.flush()?;
        Ok(())
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> AppResult<()> {
        let map = self.sessions.lock();
        let session = map
            .get(session_id)
            .ok_or_else(|| AppError::msg("PTY session not found"))?;
        session
            .master
            .resize(PtySize {
                rows: rows.max(4),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AppError::msg(format!("pty resize failed: {e}")))
    }

    pub fn kill(&self, session_id: &str) -> AppResult<()> {
        if let Some(mut session) = self.sessions.lock().remove(session_id) {
            let _ = session.child.kill();
        }
        Ok(())
    }

    pub fn kill_all(&self) {
        let mut map = self.sessions.lock();
        for (_, mut session) in map.drain() {
            let _ = session.child.kill();
        }
    }
}

pub fn which_exists(bin: &str) -> bool {
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            if dir.join(bin).exists() {
                return true;
            }
        }
    }
    false
}
