use ignore::WalkBuilder;
use rayon::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::env;
use std::fs;
use std::io::{self, BufRead, Write};
use std::net::{SocketAddr, TcpStream};
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Serialize)]
struct IndexedFile {
    path: String,
    rel_path: String,
    size: u64,
}

#[derive(Serialize)]
struct HashedLine {
    line: usize,
    hash: String,
    text: String,
}

#[derive(Serialize)]
struct SearchHit {
    file: String,
    line: usize,
    text: String,
}

#[derive(Serialize)]
struct OutlineSymbol {
    kind: String,
    name: String,
    line: usize,
}

#[derive(Serialize)]
struct RepoMapResult {
    root: String,
    total_files: usize,
    included_files: usize,
    text: String,
}

#[derive(Deserialize)]
struct RpcRequest {
    id: serde_json::Value,
    method: String,
    #[serde(default)]
    params: serde_json::Value,
}

#[derive(Serialize)]
struct RpcResponse {
    id: serde_json::Value,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Deserialize)]
struct RpcEndpointFile {
    #[serde(default = "default_host")]
    host: String,
    port: u16,
}

fn default_host() -> String {
    "127.0.0.1".to_string()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RpcLauncherFile {
    exec_path: Option<String>,
    app_path: Option<String>,
    is_packaged: Option<bool>,
    cli_js: Option<String>,
}

fn line_sha256_short(line_text: &str) -> String {
    let trimmed = line_text.trim_end_matches('\r');
    let hash = Sha256::digest(trimmed.as_bytes());
    format!("{:02x}{:02x}", hash[0], hash[1])
}

fn cmd_index(root: &Path, max_files: usize) -> Result<Vec<IndexedFile>, String> {
    if !root.exists() {
        return Err(format!("Path does not exist: {}", root.display()));
    }
    let mut paths: Vec<PathBuf> = Vec::new();
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .build();

    for entry in walker.flatten() {
        if paths.len() >= max_files {
            break;
        }
        let p = entry.path();
        if p.is_file() {
            let s = p.to_string_lossy();
            if s.contains(".git\\") || s.contains(".git/") || s.contains("node_modules") {
                continue;
            }
            paths.push(p.to_path_buf());
        }
    }

    let mut out: Vec<IndexedFile> = paths
        .par_iter()
        .filter_map(|p| {
            let meta = fs::metadata(p).ok()?;
            let rel = p
                .strip_prefix(root)
                .unwrap_or(p)
                .to_string_lossy()
                .replace('\\', "/");
            Some(IndexedFile {
                path: p.to_string_lossy().to_string(),
                rel_path: rel,
                size: meta.len(),
            })
        })
        .collect();
    out.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    Ok(out)
}

fn cmd_hash_file(file: &Path) -> Result<Vec<HashedLine>, String> {
    let text = fs::read_to_string(file).map_err(|e| format!("read failed: {}", e))?;
    let lines: Vec<&str> = text.split('\n').collect();
    let out: Vec<HashedLine> = lines
        .par_iter()
        .enumerate()
        .map(|(idx, line)| HashedLine {
            line: idx + 1,
            hash: line_sha256_short(line),
            text: line.trim_end_matches('\r').to_string(),
        })
        .collect();
    Ok(out)
}

fn cmd_search(root: &Path, pattern: &str, max_hits: usize) -> Result<Vec<SearchHit>, String> {
    let re = Regex::new(pattern).map_err(|e| format!("invalid regex: {}", e))?;
    let files = cmd_index(root, 20_000)?;
    let hits: Vec<SearchHit> = files
        .par_iter()
        .flat_map_iter(|f| {
            let mut local = Vec::new();
            if f.size > 2 * 1024 * 1024 {
                return local;
            }
            if let Ok(content) = fs::read_to_string(&f.path) {
                for (idx, line) in content.lines().enumerate() {
                    if re.is_match(line) {
                        local.push(SearchHit {
                            file: f.rel_path.clone(),
                            line: idx + 1,
                            text: line.chars().take(240).collect(),
                        });
                        if local.len() >= 40 {
                            break;
                        }
                    }
                }
            }
            local
        })
        .collect();
    Ok(hits.into_iter().take(max_hits).collect())
}

fn cmd_outline(file: &Path) -> Result<Vec<OutlineSymbol>, String> {
    let content = fs::read_to_string(file).map_err(|e| format!("read failed: {}", e))?;
    let patterns = [
        ("function", Regex::new(r"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:fn|function|def|func)\s+([A-Za-z_][A-Za-z0-9_]*)").unwrap()),
        ("class", Regex::new(r"^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:class|struct|interface|enum|trait|type)\s+([A-Za-z_][A-Za-z0-9_]*)").unwrap()),
        ("const", Regex::new(r"^\s*export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::|=)").unwrap()),
    ];

    let mut out = Vec::new();
    for (idx, line) in content.lines().enumerate() {
        for (kind, re) in &patterns {
            if let Some(caps) = re.captures(line) {
                if let Some(name) = caps.get(1) {
                    out.push(OutlineSymbol {
                        kind: (*kind).to_string(),
                        name: name.as_str().to_string(),
                        line: idx + 1,
                    });
                    break;
                }
            }
        }
    }
    Ok(out)
}

fn is_manifest_name(rel: &str) -> bool {
    let base = rel.rsplit('/').next().unwrap_or(rel);
    matches!(
        base,
        "package.json"
            | "Cargo.toml"
            | "tsconfig.json"
            | "pyproject.toml"
            | "go.mod"
            | "AGENTS.md"
            | "README.md"
            | "electron-builder.yml"
            | "vite.config.ts"
            | "wrangler.jsonc"
            | "Dockerfile"
    )
}

fn is_code_ext(rel: &str) -> bool {
    let ext = rel.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "ts" | "tsx" | "js" | "jsx" | "rs" | "py" | "go" | "kt" | "java" | "c" | "cpp" | "h" | "hpp" | "cs" | "lua"
    )
}

fn cmd_repo_map(root: &Path, max_files: usize, max_bytes: usize) -> Result<RepoMapResult, String> {
    let files = cmd_index(root, max_files)?;
    let total_files = files.len();
    let fn_re = Regex::new(
        r"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:fn|function|def|func)\s+([A-Za-z_][A-Za-z0-9_]*)",
    )
    .unwrap();
    let type_re = Regex::new(
        r"^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:class|struct|interface|enum|trait|type)\s+([A-Za-z_][A-Za-z0-9_]*)",
    )
    .unwrap();

    let mut ranked: Vec<(i64, String, Vec<String>)> = files
        .par_iter()
        .filter(|f| is_manifest_name(&f.rel_path) || (is_code_ext(&f.rel_path) && f.size <= 512 * 1024))
        .map(|f| {
            let mut syms: Vec<String> = Vec::new();
            if is_code_ext(&f.rel_path) {
                if let Ok(text) = fs::read_to_string(&f.path) {
                    for line in text.lines() {
                        if let Some(c) = type_re.captures(line).or_else(|| fn_re.captures(line)) {
                            if let Some(m) = c.get(1) {
                                let name = m.as_str().to_string();
                                if !syms.contains(&name) {
                                    syms.push(name);
                                    if syms.len() >= 8 {
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            let depth = f.rel_path.matches('/').count() as i64;
            let manifest_bonus = if is_manifest_name(&f.rel_path) { 1000 } else { 0 };
            let score = manifest_bonus + (syms.len() as i64) * 12 - depth * 4;
            (score, f.rel_path.clone(), syms)
        })
        .collect();

    ranked.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));

    let budget = max_bytes.max(512).min(32_768);
    let mut text = format!("Repo Map ({} files):\n", total_files);
    let mut included = 0usize;
    for (_score, rel, syms) in ranked {
        let entry = if syms.is_empty() {
            format!("- {}\n", rel)
        } else {
            format!("- {}: {}\n", rel, syms.join(", "))
        };
        if text.len() + entry.len() > budget {
            break;
        }
        text.push_str(&entry);
        included += 1;
    }

    Ok(RepoMapResult {
        root: root.to_string_lossy().to_string(),
        total_files,
        included_files: included,
        text,
    })
}

fn dispatch_rpc(req: RpcRequest) -> RpcResponse {
    let res: Result<serde_json::Value, String> = match req.method.as_str() {
        "index" => {
            let dir = req.params.get("dir").and_then(|v| v.as_str()).unwrap_or(".");
            let max_files = req.params.get("maxFiles").and_then(|v| v.as_u64()).unwrap_or(50_000) as usize;
            cmd_index(Path::new(dir), max_files).and_then(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        }
        "hash_file" => {
            let file = req.params.get("path").and_then(|v| v.as_str()).unwrap_or("");
            cmd_hash_file(Path::new(file)).and_then(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        }
        "search" => {
            let dir = req.params.get("dir").and_then(|v| v.as_str()).unwrap_or(".");
            let pattern = req.params.get("pattern").and_then(|v| v.as_str()).unwrap_or("");
            let max_hits = req.params.get("maxHits").and_then(|v| v.as_u64()).unwrap_or(200) as usize;
            cmd_search(Path::new(dir), pattern, max_hits).and_then(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        }
        "outline" => {
            let file = req.params.get("path").and_then(|v| v.as_str()).unwrap_or("");
            cmd_outline(Path::new(file)).and_then(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        }
        "repo_map" => {
            let dir = req.params.get("dir").and_then(|v| v.as_str()).unwrap_or(".");
            let max_files = req.params.get("maxFiles").and_then(|v| v.as_u64()).unwrap_or(4_000) as usize;
            let max_bytes = req.params.get("maxBytes").and_then(|v| v.as_u64()).unwrap_or(4_096) as usize;
            cmd_repo_map(Path::new(dir), max_files, max_bytes).and_then(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        }
        other => Err(format!("Unknown method: {}", other)),
    };

    match res {
        Ok(val) => RpcResponse { id: req.id, ok: true, result: Some(val), error: None },
        Err(err) => RpcResponse { id: req.id, ok: false, result: None, error: Some(err) },
    }
}

// ============================================================================
// Autonomous Standalone KX3 CLI Launcher & Doctor (Double-click `kx3-core.exe`)
// ============================================================================

fn candidate_user_data_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(explicit) = env::var("KX3_USER_DATA") {
        if !explicit.trim().is_empty() {
            dirs.push(PathBuf::from(explicit));
        }
    }
    if let Ok(appdata) = env::var("APPDATA") {
        dirs.push(PathBuf::from(&appdata).join("invokerkx3-desktop"));
        dirs.push(PathBuf::from(&appdata).join("InvokerKX3"));
    }
    if let Ok(home) = env::var("USERPROFILE").or_else(|_| env::var("HOME")) {
        dirs.push(PathBuf::from(&home).join("AppData").join("Roaming").join("invokerkx3-desktop"));
        dirs.push(PathBuf::from(&home).join("AppData").join("Roaming").join("InvokerKX3"));
        dirs.push(PathBuf::from(&home).join(".config").join("InvokerKX3"));
    }
    dirs
}

fn find_live_rpc() -> Option<(PathBuf, String, u16)> {
    for dir in candidate_user_data_dirs() {
        let ep_file = dir.join("rpc-endpoint.json");
        let tok_file = dir.join("rpc-token");
        if !ep_file.exists() || !tok_file.exists() {
            continue;
        }
        if let Ok(raw) = fs::read_to_string(&ep_file) {
            if let Ok(ep) = serde_json::from_str::<RpcEndpointFile>(&raw) {
                let addr_str = format!("{}:{}", ep.host, ep.port);
                if let Ok(addr) = addr_str.parse::<SocketAddr>() {
                    if TcpStream::connect_timeout(&addr, Duration::from_millis(120)).is_ok() {
                        return Some((dir, ep.host, ep.port));
                    }
                }
            }
        }
    }
    None
}

fn read_launcher_meta() -> Option<(PathBuf, RpcLauncherFile)> {
    for dir in candidate_user_data_dirs() {
        let f = dir.join("rpc-launcher.json");
        if let Ok(raw) = fs::read_to_string(&f) {
            if let Ok(meta) = serde_json::from_str::<RpcLauncherFile>(&raw) {
                return Some((dir, meta));
            }
        }
    }
    None
}

fn resolve_desktop_exe() -> Option<(PathBuf, Option<PathBuf>)> {
    // 1. Check relative to kx3-core.exe itself:
    //    Packaged: <app>\resources\resources\bin\kx3-core.exe -> <app>\InvokerKX3.exe
    //    Dev:      <repo>\desktop\resources\bin\kx3-core.exe -> <repo>\desktop\release\win-unpacked\InvokerKX3.exe
    if let Ok(exe) = env::current_exe() {
        if let Some(bin_dir) = exe.parent() {
            let packaged_root = bin_dir
                .parent()
                .and_then(|p| p.parent())
                .and_then(|p| p.parent());
            if let Some(root) = packaged_root {
                let cand = root.join("InvokerKX3.exe");
                if cand.is_file() {
                    return Some((cand, None));
                }
            }
            if let Some(desktop_dir) = bin_dir.parent().and_then(|p| p.parent()) {
                let unpacked = desktop_dir.join("release").join("win-unpacked").join("InvokerKX3.exe");
                if unpacked.is_file() {
                    return Some((unpacked, None));
                }
            }
        }
    }

    // 2. Check rpc-launcher.json written by InvokerKX3 Desktop
    if let Some((_ud, meta)) = read_launcher_meta() {
        if let Some(ep) = meta.exec_path {
            let p = PathBuf::from(&ep);
            if p.is_file() {
                if meta.is_packaged.unwrap_or(true) {
                    return Some((p, None));
                }
                let app_path = meta.app_path.map(PathBuf::from);
                return Some((p, app_path));
            }
        }
    }
    None
}

fn resolve_cli_js() -> Option<(PathBuf, PathBuf)> {
    // 1. Check rpc-launcher.json
    if let Some((ud, meta)) = read_launcher_meta() {
        if let Some(cli) = meta.cli_js {
            let p = PathBuf::from(cli);
            if p.is_file() {
                return Some((ud, p));
            }
        }
    }
    // 2. Check userData/bin/kx3Tui.cjs
    for dir in candidate_user_data_dirs() {
        let cjs = dir.join("bin").join("kx3Tui.cjs");
        if cjs.is_file() {
            return Some((dir, cjs));
        }
    }
    // 3. Check dev dist-electron relative to kx3-core.exe
    if let Ok(exe) = env::current_exe() {
        if let Some(desktop_dir) = exe.parent().and_then(|p| p.parent()).and_then(|p| p.parent()) {
            let dev_js = desktop_dir.join("dist-electron").join("electron").join("cli").join("kx3Tui.js");
            if dev_js.is_file() {
                let ud = candidate_user_data_dirs().into_iter().next().unwrap_or_else(|| desktop_dir.to_path_buf());
                return Some((ud, dev_js));
            }
        }
    }
    None
}

fn has_node_in_path() -> bool {
    Command::new("node")
        .arg("-v")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

fn is_admin_windows() -> bool {
    #[cfg(target_os = "windows")]
    {
        Command::new("net")
            .arg("session")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

fn pause_on_error() {
    eprint!("\nPress Enter to close...");
    let _ = io::stderr().flush();
    let mut line = String::new();
    let _ = io::stdin().read_line(&mut line);
}

fn ensure_headless_daemon() -> Option<(PathBuf, String, u16)> {
    if let Some(live) = find_live_rpc() {
        return Some(live);
    }
    let (desktop_exe, dev_app_path) = resolve_desktop_exe()?;
    eprintln!("\x1b[38;2;107;80;255m◆\x1b[0m Starting autonomous KX3 headless engine...");
    let mut cmd = Command::new(&desktop_exe);
    if let Some(app_dir) = dev_app_path {
        cmd.arg(app_dir);
    }
    cmd.arg("--headless")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
        // Prevents child daemon from inheriting caller stdout/stderr pipes or blocking piped CLI commands!
        cmd.creation_flags(0x0000_0008 | 0x0000_0200 | 0x0800_0000);
    }
    if cmd.spawn().is_err() {
        return None;
    }

    let deadline = Instant::now() + Duration::from_secs(12);
    while Instant::now() < deadline {
        if let Some(live) = find_live_rpc() {
            return Some(live);
        }
        thread::sleep(Duration::from_millis(120));
    }
    None
}

fn launch_autonomous_cli(pass_args: &[String], interactive_window: bool) -> i32 {
    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("cmd.exe").args(["/c", "chcp 65001 >nul"]).status();
        if interactive_window {
            let _ = Command::new("cmd.exe").args(["/c", "mode con: cols=136 lines=40 2>nul"]).status();
        }
    }

    let live = ensure_headless_daemon();
    let user_data = match &live {
        Some((ud, _, _)) => ud.clone(),
        None => {
            eprintln!("\x1b[38;2;255;87;125m✗ Could not start or locate InvokerKX3 RPC engine.\x1b[0m");
            eprintln!("  Launch InvokerKX3.exe once so it initializes %APPDATA%\\invokerkx3-desktop.");
            if interactive_window {
                pause_on_error();
            }
            return 1;
        }
    };

    let cli_js = match resolve_cli_js() {
        Some((_ud, p)) => p,
        None => {
            eprintln!("\x1b[38;2;255;87;125m✗ Could not locate kx3Tui.cjs / kx3Tui.js entrypoint.\x1b[0m");
            if interactive_window {
                pause_on_error();
            }
            return 1;
        }
    };

    let mut proc_cmd = if has_node_in_path() {
        let mut c = Command::new("node");
        c.arg(&cli_js);
        c
    } else if let Some((desktop_exe, _)) = resolve_desktop_exe() {
        let mut c = Command::new(desktop_exe);
        c.env("ELECTRON_RUN_AS_NODE", "1").arg(&cli_js);
        c
    } else {
        eprintln!("\x1b[38;2;255;87;125m✗ Neither node.exe nor InvokerKX3.exe found to execute CLI.\x1b[0m");
        if interactive_window {
            pause_on_error();
        }
        return 1;
    };

    proc_cmd
        .args(pass_args)
        .env("KX3_USER_DATA", &user_data)
        .env("FORCE_COLOR", "3")
        .env("COLORTERM", "truecolor")
        .env("TERM", "xterm-256color")
        .stdin(Stdio::inherit())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit());

    match proc_cmd.status() {
        Ok(st) => {
            let code = st.code().unwrap_or(0);
            if code != 0 && interactive_window {
                pause_on_error();
            }
            code
        }
        Err(err) => {
            eprintln!("\x1b[38;2;255;87;125m✗ Failed to launch KX3 TUI: {}\x1b[0m", err);
            if interactive_window {
                pause_on_error();
            }
            1
        }
    }
}

fn cmd_doctor() -> serde_json::Value {
    let live = find_live_rpc();
    let desktop = resolve_desktop_exe();
    let cli = resolve_cli_js();
    serde_json::json!({
        "name": "kx3-core",
        "version": env!("CARGO_PKG_VERSION"),
        "admin": is_admin_windows(),
        "nodeInPath": has_node_in_path(),
        "rpcLive": live.as_ref().map(|(_, h, p)| format!("http://{}:{}", h, p)),
        "desktopExe": desktop.as_ref().map(|(p, _)| p.to_string_lossy().to_string()),
        "cliEntry": cli.as_ref().map(|(_, p)| p.to_string_lossy().to_string()),
    })
}

fn main() {
    let args: Vec<String> = env::args().collect();

    // 1. Desktop JSON-RPC stdio sidecar mode (100% preserved)
    if args.get(1).map(|s| s.as_str()) == Some("--stdio") {
        let stdin = io::stdin();
        let mut stdout = io::stdout();
        for line in stdin.lock().lines().flatten() {
            if line.trim().is_empty() {
                continue;
            }
            let resp = match serde_json::from_str::<RpcRequest>(&line) {
                Ok(req) => dispatch_rpc(req),
                Err(e) => RpcResponse {
                    id: serde_json::Value::Null,
                    ok: false,
                    result: None,
                    error: Some(format!("Invalid JSON-RPC request: {}", e)),
                },
            };
            if let Ok(out) = serde_json::to_string(&resp) {
                let _ = writeln!(stdout, "{}", out);
                let _ = stdout.flush();
            }
        }
        return;
    }

    // 2. Direct launch with NO args (e.g. double-clicking kx3-core.exe) or `tui`/`cli`/`run`/`models`
    if args.len() == 1 {
        let code = launch_autonomous_cli(&[], true);
        std::process::exit(code);
    }

    let cmd = args[1].as_str();
    match cmd {
        "tui" | "cli" => {
            let code = launch_autonomous_cli(&args[2..], true);
            std::process::exit(code);
        }
        "run" | "models" => {
            let code = launch_autonomous_cli(&args[1..], false);
            std::process::exit(code);
        }
        "admin" => {
            #[cfg(target_os = "windows")]
            {
                if let Ok(self_exe) = env::current_exe() {
                    let ps = format!(
                        "Start-Process -FilePath '{}' -Verb RunAs",
                        self_exe.to_string_lossy().replace('\'', "''")
                    );
                    let _ = Command::new("powershell.exe")
                        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
                        .status();
                }
            }
            return;
        }
        "doctor" => {
            println!("{}", serde_json::to_string_pretty(&cmd_doctor()).unwrap_or_default());
            return;
        }
        _ => {}
    }

    // 3. Fast native accelerator CLI commands (used by NativeCoreBridge & scripts)
    let result: Result<serde_json::Value, String> = match cmd {
        "index" => {
            let dir = args.get(2).map(|s| s.as_str()).unwrap_or(".");
            let max_files = args.get(3).and_then(|s| s.parse::<usize>().ok()).unwrap_or(50_000);
            cmd_index(Path::new(dir), max_files).and_then(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        }
        "hash_file" => {
            let file = args.get(2).map(|s| s.as_str()).unwrap_or("");
            cmd_hash_file(Path::new(file)).and_then(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        }
        "search" => {
            let dir = args.get(2).map(|s| s.as_str()).unwrap_or(".");
            let pattern = args.get(3).map(|s| s.as_str()).unwrap_or("");
            cmd_search(Path::new(dir), pattern, 200).and_then(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        }
        "outline" => {
            let file = args.get(2).map(|s| s.as_str()).unwrap_or("");
            cmd_outline(Path::new(file)).and_then(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        }
        "repo_map" => {
            let dir = args.get(2).map(|s| s.as_str()).unwrap_or(".");
            let max_files = args.get(3).and_then(|s| s.parse::<usize>().ok()).unwrap_or(4_000);
            let max_bytes = args.get(4).and_then(|s| s.parse::<usize>().ok()).unwrap_or(4_096);
            cmd_repo_map(Path::new(dir), max_files, max_bytes).and_then(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        }
        _ => Ok(serde_json::json!({
            "name": "kx3-core",
            "version": env!("CARGO_PKG_VERSION"),
            "commands": [
                "(no args) — Launch autonomous KX3 Codex Crush TUI",
                "admin — Relaunch elevated as Administrator",
                "doctor — Check RPC, Node, Desktop & Admin status",
                "run <prompt> — One-shot headless Codex run",
                "models — List cached/live models",
                "index <dir> [max]",
                "hash_file <path>",
                "search <dir> <regex>",
                "outline <path>",
                "--stdio"
            ]
        })),
    };

    match result {
        Ok(val) => println!("{}", serde_json::to_string(&val).unwrap_or_default()),
        Err(err) => {
            eprintln!("{}", err);
            std::process::exit(1);
        }
    }
}
