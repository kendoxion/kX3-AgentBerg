use ignore::WalkBuilder;
use rayon::prelude::*;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};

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

fn line_blake3_short(line_text: &str) -> String {
    let trimmed = line_text.trim_end_matches('\r');
    let hash = blake3::hash(trimmed.as_bytes()).to_hex();
    hash.as_str()[..4].to_string()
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
            hash: line_blake3_short(line),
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
        other => Err(format!("Unknown method: {}", other)),
    };

    match res {
        Ok(val) => RpcResponse { id: req.id, ok: true, result: Some(val), error: None },
        Err(err) => RpcResponse { id: req.id, ok: false, result: None, error: Some(err) },
    }
}

fn main() {
    let args: Vec<String> = env::args().collect();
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

    let cmd = args.get(1).map(|s| s.as_str()).unwrap_or("help");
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
        _ => Ok(serde_json::json!({
            "name": "kx3-core",
            "version": env!("CARGO_PKG_VERSION"),
            "commands": ["index <dir> [max]", "hash_file <path>", "search <dir> <regex>", "outline <path>", "--stdio"]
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
