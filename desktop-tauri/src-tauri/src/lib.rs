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
pub mod pty;
pub mod settings;
pub mod updater;

use commands::AppState;
use db::Database;
use llm::HarnessCoordinator;
use mcp::McpManager;
use pty::PtyManager;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::RunEvent;

fn resolve_db_path() -> PathBuf {
    let base = dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("AgentKX3-Tauri");
    base.join("agentkx3.db")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db = Arc::new(Database::open(resolve_db_path()).expect("Failed to initialize SQLite database"));
    let pty = Arc::new(PtyManager::new());
    let harness = Arc::new(HarnessCoordinator::new());
    let mcp = Arc::new(McpManager::new());

    let pty_shutdown = Arc::clone(&pty);
    let mcp_shutdown = Arc::clone(&mcp);

    let app = tauri::Builder::default()
        .manage(AppState {
            db,
            pty,
            harness,
            mcp,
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
            // Native embedded WebView2 Browser Preview (opens ALL sites without X-Frame-Options) + App Zoom
            commands::browser_preview_sync,
            commands::browser_preview_eval,
            commands::browser_preview_close,
            commands::app_set_zoom,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Agent KX3 Tauri application");

    app.run(move |_handle, event| {
        if let RunEvent::Exit = event {
            pty_shutdown.kill_all();
            tauri::async_runtime::block_on(mcp_shutdown.disconnect_all());
        }
    });
}
