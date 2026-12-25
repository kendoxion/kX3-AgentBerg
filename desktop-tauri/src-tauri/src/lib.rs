pub mod antigravity;
pub mod cli_providers;
pub mod commands;
pub mod db;
pub mod error;
pub mod extensions;
pub mod extras_store;
pub mod git;
pub mod kx3_engine;
pub mod llm;
pub mod mcp;
pub mod model_icons;
pub mod pty;
pub mod remote;
pub mod settings;
pub mod updater;

use antigravity::AntigravityEngine;
use commands::AppState;
use db::Database;
use llm::HarnessCoordinator;
use mcp::McpManager;
use pty::PtyManager;
use remote::RemoteServerManager;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::RunEvent;
use tokio::sync::broadcast;

fn resolve_app_data_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("AgentKX3-Tauri")
}

fn resolve_db_path() -> PathBuf {
    resolve_app_data_dir().join("agentkx3.db")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db = Arc::new(Database::open(resolve_db_path()).expect("Failed to initialize SQLite database"));
    let (remote_tx, _) = broadcast::channel(256);
    let pty = Arc::new(PtyManager::new());
    pty.set_remote_sender(remote_tx.clone());
    let harness = Arc::new(HarnessCoordinator::new());
    let mcp = Arc::new(McpManager::new());
    let antigravity = Arc::new(AntigravityEngine::new(
        resolve_app_data_dir().join("artifacts"),
        remote_tx.clone(),
    ));
    let remote = Arc::new(RemoteServerManager::new(
        Arc::clone(&db),
        Arc::clone(&pty),
        Arc::clone(&harness),
        Arc::clone(&mcp),
        Arc::clone(&antigravity),
        remote_tx,
    ));

    let pty_shutdown = Arc::clone(&pty);
    let mcp_shutdown = Arc::clone(&mcp);
    let remote_shutdown = Arc::clone(&remote);
    let remote_setup = Arc::clone(&remote);
    let db_setup = Arc::clone(&db);

    let app = tauri::Builder::default()
        .setup(move |app| {
            remote_setup.set_app_handle(app.handle().clone());
            if let Ok(settings) = db_setup.get_settings() {
                if settings.devices.allow_mobile_connect && settings.devices.remote_bind_mode != "off" {
                    let mgr = Arc::clone(&remote_setup);
                    let mode = settings.devices.remote_bind_mode.clone();
                    let port = settings.devices.remote_port;
                    tauri::async_runtime::spawn(async move {
                        let _ = mgr.start(&mode, port).await;
                    });
                }
            }
            Ok(())
        })
        .manage(AppState {
            db,
            pty,
            harness,
            mcp,
            antigravity,
            remote,
        })
        .invoke_handler(tauri::generate_handler![
            commands::settings_get,
            commands::settings_save,
            commands::settings_restore_defaults,
            commands::settings_import_legacy_kx3,
            commands::projects_list,
            commands::projects_pick_and_add,
            commands::projects_add_path,
            commands::projects_remove,
            commands::projects_update,
            commands::threads_list,
            commands::threads_create,
            commands::threads_update,
            commands::threads_delete,
            commands::threads_messages,
            commands::threads_search,
            commands::chat_send,
            commands::chat_cancel,
            commands::chat_resolve_approval,
            commands::llm_list_models,
            commands::llm_test_provider,
            commands::cli_probe_all,
            commands::cli_probe_one,
            commands::cli_install,
            commands::cli_start_signin,
            commands::cli_signout,
            commands::chat_pick_attachments,
            commands::chat_save_clipboard_image,
            commands::fs_list_dir,
            commands::fs_read_file,
            commands::revisions_list,
            commands::revisions_rollback,
            commands::git_summary,
            commands::git_diff,
            commands::git_commit,
            commands::git_create_worktree,
            commands::git_remove_worktree,
            commands::pty_spawn,
            commands::pty_write,
            commands::pty_resize,
            commands::pty_kill,
            commands::snapshots_list,
            commands::snapshots_create,
            commands::snapshots_delete,
            commands::scheduled_tasks_list,
            commands::scheduled_tasks_upsert,
            commands::scheduled_tasks_delete,
            commands::scheduled_tasks_run_now,
            commands::memories_list,
            commands::memories_save,
            commands::memories_delete,
            commands::system_diagnostics,
            commands::system_usage_stats,
            commands::maintenance_vacuum_db,
            commands::maintenance_clear_archived,
            commands::shell_open_in_explorer,
            // Antigravity-style Skills, Plugins, Marketplace & Live MCP Server Engine
            commands::skills_list,
            commands::skills_read,
            commands::skills_save,
            commands::skills_toggle,
            commands::skills_delete,
            commands::plugins_list,
            commands::plugins_toggle,
            commands::plugins_install,
            commands::plugins_uninstall,
            commands::marketplace_list,
            commands::extensions_get_state,
            commands::extensions_set_sync_antigravity,
            commands::extensions_import_antigravity,
            commands::mcp_list_servers,
            commands::mcp_upsert_server,
            commands::mcp_remove_server,
            commands::mcp_toggle_server,
            commands::mcp_connect_server,
            commands::mcp_disconnect_server,
            commands::mcp_oauth_signin,
            commands::mcp_oauth_signout,
            commands::mcp_set_http_auth,
            commands::mcp_set_auto_connect,
            commands::mcp_set_auto_connect_on_prompt,
            commands::mcp_reconnect_saved,
            commands::mcp_auto_connect,
            commands::mcp_call_tool,
            commands::mcp_read_raw_config,
            commands::mcp_save_raw_config,
            // GitHub Releases Auto-Updater (Restart to update)
            commands::updater_check,
            commands::updater_download,
            commands::updater_restart_and_apply,
            commands::shell_open_url,
            // T3 Code Full Parity: @file search, image preview, Secrets Vault, Workflows, GitHub PRs & Issues
            commands::fs_search_files,
            commands::fs_read_file_data_url,
            commands::secrets_list,
            commands::secrets_upsert,
            commands::secrets_delete,
            commands::workflows_list,
            commands::workflows_upsert,
            commands::workflows_delete,
            commands::workflows_run,
            commands::github_repo_feed,
            // KX3 v20 Full Parity: Per-project Skills/MCP, Compaction, Subagents, Hooks, SSH & Gateway
            commands::project_extensions_get,
            commands::project_extensions_list,
            commands::project_extensions_save,
            commands::thread_compact,
            commands::subagents_list,
            commands::hooks_list,
            commands::hooks_upsert,
            commands::hooks_delete,
            commands::ssh_list_profiles,
            commands::gateway_check_health,
            // Native embedded WebView2 Browser Preview + App Zoom
            commands::browser_preview_sync,
            commands::browser_preview_eval,
            commands::browser_preview_close,
            commands::app_set_zoom,
            // KX3 v21 Antigravity Engine (Artifacts + Proceed, Live Steps/Focus, AskUser, Background Tasks, Schedules, Swarm)
            commands::antigravity_list_artifacts,
            commands::antigravity_read_artifact,
            commands::antigravity_write_artifact,
            commands::antigravity_approve_artifact,
            commands::antigravity_get_steps,
            commands::antigravity_get_focus,
            commands::antigravity_list_pending_questions,
            commands::antigravity_answer_question,
            commands::antigravity_list_tasks,
            commands::antigravity_spawn_task,
            commands::antigravity_task_send_input,
            commands::antigravity_kill_task,
            commands::antigravity_list_schedules,
            commands::antigravity_create_schedule,
            commands::antigravity_list_subagent_defs,
            commands::antigravity_list_agent_messages,
            // KX3 v21 Rust Mobile Remote Server + Pairing
            commands::remote_status,
            commands::remote_start,
            commands::remote_stop,
            commands::remote_rotate_pin,
            commands::remote_revoke_device,
            commands::remote_delete_device,
            // KX3 v22 Model Auto-Icon Resolver & Universal Tier List Studio
            commands::model_icon_resolve,
            commands::model_icons_resolve_batch,
            commands::model_icons_clear_cache,
            commands::tier_lists_list,
            commands::tier_lists_upsert,
            commands::tier_lists_delete,
            commands::tier_lists_pick_images,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Agent KX3 Tauri application");

    app.run(move |_handle, event| {
        if let RunEvent::Exit = event {
            remote_shutdown.stop();
            pty_shutdown.kill_all();
            tauri::async_runtime::block_on(mcp_shutdown.disconnect_all());
        }
    });
}
