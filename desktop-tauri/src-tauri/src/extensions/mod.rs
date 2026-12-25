use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillItem {
    pub id: String,
    pub name: String,
    pub description: String,
    pub source: String, // "kx3" | "workspace" | "plugin" | "antigravity"
    pub plugin_id: Option<String>,
    pub path: String,
    pub enabled: bool,
    pub editable: bool,
    pub content_preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillDetail {
    pub item: SkillItem,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginItem {
    pub id: String,
    pub name: String,
    pub description: String,
    pub version: Option<String>,
    pub author: Option<String>,
    pub homepage: Option<String>,
    pub repository: Option<String>,
    pub suggested_prompts: Vec<String>,
    pub source: String, // "kx3" | "workspace" | "antigravity"
    pub path: String,
    pub enabled: bool,
    pub removable: bool,
    pub skill_names: Vec<String>,
    pub mcp_server_names: Vec<String>,
    pub rule_files: Vec<String>,
    pub has_hooks: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketplaceItem {
    pub id: String,
    pub name: String,
    pub kind: String, // "mcp" | "plugin" | "skill"
    pub category: String,
    pub description: String,
    pub aliases: Vec<String>,
    pub transport: Option<String>, // "stdio" | "http"
    pub command: Option<String>,
    pub args: Vec<String>,
    pub url: Option<String>,
    pub env_keys: Vec<String>,
    pub needs_workspace_arg: bool,
    pub homepage: Option<String>,
    pub skill_markdown: Option<String>,
    pub installed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionsStateFile {
    #[serde(default)]
    pub disabled_skills: HashSet<String>,
    #[serde(default)]
    pub disabled_plugins: HashSet<String>,
    #[serde(default)]
    pub disabled_mcp_servers: HashSet<String>,
    #[serde(default)]
    pub auto_connect_mcp_servers: HashSet<String>,
    #[serde(default = "default_true")]
    pub auto_connect_on_prompt: bool,
    #[serde(default = "default_true")]
    pub sync_antigravity: bool,
}

fn default_true() -> bool {
    true
}

impl Default for ExtensionsStateFile {
    fn default() -> Self {
        Self {
            disabled_skills: HashSet::new(),
            disabled_plugins: HashSet::new(),
            disabled_mcp_servers: HashSet::new(),
            auto_connect_mcp_servers: HashSet::new(),
            auto_connect_on_prompt: true,
            sync_antigravity: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityImportReport {
    pub imported_mcp_servers: usize,
    pub discovered_plugins: usize,
    pub discovered_skills: usize,
    pub message: String,
}

pub fn kx3_base_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("AgentKX3-Tauri")
}

pub fn kx3_skills_dir() -> PathBuf {
    kx3_base_dir().join("skills")
}

pub fn kx3_plugins_dir() -> PathBuf {
    kx3_base_dir().join("plugins")
}

pub fn kx3_mcp_config_path() -> PathBuf {
    kx3_base_dir().join("mcp_config.json")
}

pub fn kx3_active_runtime_mcp_path() -> PathBuf {
    kx3_base_dir().join("active_mcp_runtime.json")
}

pub fn extensions_state_path() -> PathBuf {
    kx3_base_dir().join("extensions_state.json")
}

pub fn antigravity_config_dir() -> Option<PathBuf> {
    dirs::home_dir().map(|h| h.join(".gemini").join("config"))
}

pub fn antigravity_root_dir() -> Option<PathBuf> {
    dirs::home_dir().map(|h| h.join(".gemini").join("antigravity"))
}

pub fn antigravity_user_skills_dir() -> Option<PathBuf> {
    dirs::home_dir().map(|h| h.join(".gemini").join("skills"))
}

pub fn load_extensions_state() -> ExtensionsStateFile {
    let p = extensions_state_path();
    if let Ok(raw) = std::fs::read_to_string(&p) {
        if let Ok(parsed) = serde_json::from_str::<ExtensionsStateFile>(&raw) {
            return parsed;
        }
    }
    ExtensionsStateFile::default()
}

pub fn save_extensions_state(state: &ExtensionsStateFile) -> AppResult<()> {
    let p = extensions_state_path();
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let body = serde_json::to_string_pretty(state)?;
    std::fs::write(&p, body)?;
    Ok(())
}

pub fn set_sync_antigravity(enabled: bool) -> AppResult<ExtensionsStateFile> {
    let mut st = load_extensions_state();
    st.sync_antigravity = enabled;
    save_extensions_state(&st)?;
    Ok(st)
}

pub fn sanitize_slug(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            out.push(ch);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    out.trim_matches('-').to_string()
}

/// Parses YAML frontmatter (`--- ... ---`) from a SKILL.md file (matching Antigravity spec).
pub fn parse_skill_frontmatter(raw: &str, fallback_name: &str) -> (String, String, String) {
    let trimmed = raw.trim_start_matches('\u{feff}');
    if let Some(rest) = trimmed.strip_prefix("---") {
        if let Some(end_idx) = rest.find("\n---") {
            let fm = &rest[..end_idx];
            let body = rest[end_idx + 4..].trim().to_string();
            let mut name = String::new();
            let mut desc_lines: Vec<String> = Vec::new();
            let mut in_desc_block = false;

            for line in fm.lines() {
                let l = line.trim_end();
                if in_desc_block {
                    if l.starts_with(' ') || l.starts_with('\t') {
                        let part = l.trim();
                        if !part.is_empty() {
                            desc_lines.push(part.to_string());
                        }
                        continue;
                    } else {
                        in_desc_block = false;
                    }
                }
                if let Some((k, v)) = l.split_once(':') {
                    let key = k.trim().to_lowercase();
                    let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
                    if key == "name" && !val.is_empty() {
                        name = val;
                    } else if key == "description" {
                        if val == ">-" || val == ">" || val == "|" || val == "|-" || val.is_empty() {
                            in_desc_block = true;
                        } else {
                            desc_lines.push(val);
                        }
                    }
                }
            }
            let final_name = if name.is_empty() {
                fallback_name.to_string()
            } else {
                name
            };
            let final_desc = if desc_lines.is_empty() {
                first_meaningful_line(&body)
            } else {
                desc_lines.join(" ")
            };
            return (final_name, final_desc, body);
        }
    }
    (
        fallback_name.to_string(),
        first_meaningful_line(trimmed),
        trimmed.trim().to_string(),
    )
}

fn first_meaningful_line(body: &str) -> String {
    body.lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && !l.starts_with('#'))
        .unwrap_or("Custom agent skill")
        .chars()
        .take(180)
        .collect()
}

fn workspace_custom_roots(workspace: Option<&str>) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let Some(ws) = workspace.filter(|s| !s.trim().is_empty()) else {
        return roots;
    };
    let mut cur = Path::new(ws);
    for _ in 0..8 {
        for name in [".kx3", ".agents", ".agent"] {
            let cand = cur.join(name);
            if cand.is_dir() {
                roots.push(cand);
            }
        }
        if cur.join(".git").exists() {
            break;
        }
        match cur.parent() {
            Some(p) if p != cur => cur = p,
            _ => break,
        }
    }
    roots
}

fn load_antigravity_disabled_plugins() -> HashSet<String> {
    let mut out = HashSet::new();
    if let Some(cfg_dir) = antigravity_config_dir() {
        let cfg_path = cfg_dir.join("config.json");
        if let Ok(raw) = std::fs::read_to_string(&cfg_path) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                if let Some(obj) = val.get("plugins").and_then(|v| v.as_object()) {
                    for (k, v) in obj {
                        if v.get("enabled").and_then(|e| e.as_bool()) == Some(false) {
                            out.insert(k.clone());
                        }
                    }
                }
            }
        }
    }
    out
}

fn extract_mcp_names_from_file(path: &Path) -> Vec<String> {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return vec![];
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return vec![];
    };
    val.get("mcpServers")
        .and_then(|v| v.as_object())
        .map(|obj| obj.keys().cloned().collect())
        .unwrap_or_default()
}

fn scan_plugins_dir(
    dir: &Path,
    source: &str,
    removable: bool,
    state: &ExtensionsStateFile,
    agy_disabled: &HashSet<String>,
    seen: &mut HashSet<String>,
    out: &mut Vec<PluginItem>,
) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let dir_name = entry.file_name().to_string_lossy().to_string();
        let manifest_path = [
            p.join("plugin.json"),
            p.join(".antigravity-plugin").join("plugin.json"),
            p.join(".claude-plugin").join("plugin.json"),
            p.join(".gemini-plugin").join("plugin.json"),
        ]
        .into_iter()
        .find(|m| m.is_file());

        let Some(manifest_path) = manifest_path else {
            continue;
        };
        if !seen.insert(dir_name.clone()) {
            continue;
        }

        let manifest: Value = std::fs::read_to_string(&manifest_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| json!({}));

        let name = manifest
            .get("displayName")
            .or_else(|| manifest.get("name"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&dir_name)
            .to_string();
        let description = manifest
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("Antigravity-compatible plugin bundle")
            .to_string();
        let version = manifest.get("version").and_then(|v| v.as_str()).map(String::from);
        let author = manifest.get("author").and_then(|v| {
            v.as_str()
                .map(String::from)
                .or_else(|| v.get("name").and_then(|n| n.as_str()).map(String::from))
        });
        let homepage = manifest.get("homepage").and_then(|v| v.as_str()).map(String::from);
        let repository = manifest.get("repository").and_then(|v| {
            v.as_str()
                .map(String::from)
                .or_else(|| v.get("url").and_then(|u| u.as_str()).map(String::from))
        });
        let suggested_prompts: Vec<String> = manifest
            .get("suggestedPrompts")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
            .unwrap_or_default();

        let manifest_disabled = manifest
            .get("disabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let enabled = if state.disabled_plugins.contains(&dir_name) {
            false
        } else if source == "antigravity" && agy_disabled.contains(&dir_name) {
            false
        } else {
            !manifest_disabled
        };

        let mut skill_names = Vec::new();
        let skills_dir = p.join("skills");
        if let Ok(s_entries) = std::fs::read_dir(&skills_dir) {
            for se in s_entries.flatten() {
                let sp = se.path();
                if sp.is_dir() && sp.join("SKILL.md").is_file() {
                    skill_names.push(se.file_name().to_string_lossy().to_string());
                }
            }
        }
        skill_names.sort();

        let mcp_server_names = extract_mcp_names_from_file(&p.join("mcp_config.json"));

        let mut rule_files = Vec::new();
        let rules_dir = p.join("rules");
        if let Ok(r_entries) = std::fs::read_dir(&rules_dir) {
            for re in r_entries.flatten() {
                let rp = re.path();
                if rp.is_file() {
                    rule_files.push(re.file_name().to_string_lossy().to_string());
                }
            }
        }
        let has_hooks = p.join("hooks.json").is_file();

        out.push(PluginItem {
            id: dir_name,
            name,
            description,
            version,
            author,
            homepage,
            repository,
            suggested_prompts,
            source: source.to_string(),
            path: p.to_string_lossy().to_string(),
            enabled,
            removable,
            skill_names,
            mcp_server_names,
            rule_files,
            has_hooks,
        });
    }
}

pub fn list_plugins(workspace: Option<&str>) -> Vec<PluginItem> {
    let state = load_extensions_state();
    let agy_disabled = load_antigravity_disabled_plugins();
    let mut seen = HashSet::new();
    let mut out = Vec::new();

    // 1. Workspace plugins (.kx3/plugins, .agents/plugins, .agent/plugins)
    for root in workspace_custom_roots(workspace) {
        scan_plugins_dir(
            &root.join("plugins"),
            "workspace",
            true,
            &state,
            &agy_disabled,
            &mut seen,
            &mut out,
        );
    }

    // 2. KX3 Code local plugins
    scan_plugins_dir(
        &kx3_plugins_dir(),
        "kx3",
        true,
        &state,
        &agy_disabled,
        &mut seen,
        &mut out,
    );

    // 3. Antigravity plugins (read-only discovery when sync enabled)
    if state.sync_antigravity {
        if let Some(cfg_dir) = antigravity_config_dir() {
            scan_plugins_dir(
                &cfg_dir.join("plugins"),
                "antigravity",
                false,
                &state,
                &agy_disabled,
                &mut seen,
                &mut out,
            );
        }
    }

    out.sort_by(|a, b| {
        b.enabled
            .cmp(&a.enabled)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    out
}

fn scan_skills_dir(
    dir: &Path,
    source: &str,
    plugin_id: Option<&str>,
    editable: bool,
    state: &ExtensionsStateFile,
    seen: &mut HashSet<String>,
    out: &mut Vec<SkillItem>,
) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let skill_file = p.join("SKILL.md");
        if !skill_file.is_file() {
            continue;
        }
        let dir_name = entry.file_name().to_string_lossy().to_string();
        let Ok(raw) = std::fs::read_to_string(&skill_file) else {
            continue;
        };
        let (name, description, body) = parse_skill_frontmatter(&raw, &dir_name);
        let id = sanitize_slug(&name);
        let id = if id.is_empty() { dir_name.clone() } else { id };
        if !seen.insert(id.clone()) {
            continue;
        }
        let enabled = !state.disabled_skills.contains(&id);
        let preview: String = body.chars().take(240).collect();

        out.push(SkillItem {
            id,
            name,
            description,
            source: source.to_string(),
            plugin_id: plugin_id.map(String::from),
            path: skill_file.to_string_lossy().to_string(),
            enabled,
            editable,
            content_preview: preview,
        });
    }
}

pub fn list_skills(workspace: Option<&str>) -> Vec<SkillItem> {
    let state = load_extensions_state();
    let mut seen = HashSet::new();
    let mut out = Vec::new();

    // Priority 1: Workspace skills (.kx3/skills, .agents/skills, .agent/skills)
    for root in workspace_custom_roots(workspace) {
        scan_skills_dir(&root.join("skills"), "workspace", None, true, &state, &mut seen, &mut out);
    }

    // Priority 2: KX3 Code global skills
    scan_skills_dir(&kx3_skills_dir(), "kx3", None, true, &state, &mut seen, &mut out);

    // Priority 3: Skills bundled inside enabled plugins
    let plugins = list_plugins(workspace);
    for pl in &plugins {
        if !pl.enabled {
            continue;
        }
        let skills_dir = Path::new(&pl.path).join("skills");
        let editable = pl.source != "antigravity";
        scan_skills_dir(
            &skills_dir,
            "plugin",
            Some(&pl.id),
            editable,
            &state,
            &mut seen,
            &mut out,
        );
    }

    // Priority 4: Antigravity global & builtin skills (read-only)
    if state.sync_antigravity {
        if let Some(user_skills) = antigravity_user_skills_dir() {
            scan_skills_dir(&user_skills, "antigravity", None, false, &state, &mut seen, &mut out);
        }
        if let Some(cfg) = antigravity_config_dir() {
            scan_skills_dir(&cfg.join("skills"), "antigravity", None, false, &state, &mut seen, &mut out);
        }
        if let Some(agy) = antigravity_root_dir() {
            scan_skills_dir(
                &agy.join("builtin").join("skills"),
                "antigravity",
                None,
                false,
                &state,
                &mut seen,
                &mut out,
            );
        }
    }

    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

pub fn read_skill(skill_id_or_name: &str, workspace: Option<&str>) -> AppResult<SkillDetail> {
    let needle = skill_id_or_name.trim().trim_start_matches('$').to_lowercase();
    let skills = list_skills(workspace);
    let item = skills
        .into_iter()
        .find(|s| s.id.to_lowercase() == needle || s.name.to_lowercase() == needle)
        .ok_or_else(|| AppError::msg(format!("Skill '{skill_id_or_name}' not found")))?;
    let content = std::fs::read_to_string(&item.path)?;
    Ok(SkillDetail { item, content })
}

pub fn create_or_update_skill(
    name: &str,
    description: &str,
    body: &str,
    scope: &str,
    workspace: Option<&str>,
) -> AppResult<SkillItem> {
    let slug = sanitize_slug(name);
    if slug.is_empty() {
        return Err(AppError::msg("Skill name must contain letters or digits."));
    }
    let root = if scope == "workspace" {
        let ws = workspace
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| AppError::msg("No active workspace selected for workspace-scoped skill."))?;
        PathBuf::from(ws).join(".agents").join("skills").join(&slug)
    } else {
        kx3_skills_dir().join(&slug)
    };
    std::fs::create_dir_all(&root)?;

    let skill_md = if body.trim_start().starts_with("---") {
        body.to_string()
    } else {
        format!(
            "---\nname: {}\ndescription: >-\n  {}\n---\n\n{}\n",
            slug,
            description.trim().replace('\n', " "),
            body.trim()
        )
    };
    let path = root.join("SKILL.md");
    std::fs::write(&path, &skill_md)?;

    // Ensure it is enabled
    let mut st = load_extensions_state();
    st.disabled_skills.remove(&slug);
    let _ = save_extensions_state(&st);

    let (parsed_name, parsed_desc, parsed_body) = parse_skill_frontmatter(&skill_md, &slug);
    Ok(SkillItem {
        id: slug,
        name: parsed_name,
        description: parsed_desc,
        source: if scope == "workspace" { "workspace".into() } else { "kx3".into() },
        plugin_id: None,
        path: path.to_string_lossy().to_string(),
        enabled: true,
        editable: true,
        content_preview: parsed_body.chars().take(240).collect(),
    })
}

pub fn toggle_skill(skill_id: &str, enabled: bool) -> AppResult<()> {
    let mut st = load_extensions_state();
    if enabled {
        st.disabled_skills.remove(skill_id);
    } else {
        st.disabled_skills.insert(skill_id.to_string());
    }
    save_extensions_state(&st)
}

pub fn delete_skill(skill_id: &str, workspace: Option<&str>) -> AppResult<()> {
    let skills = list_skills(workspace);
    let item = skills
        .into_iter()
        .find(|s| s.id == skill_id)
        .ok_or_else(|| AppError::msg("Skill not found"))?;
    if !item.editable || item.source == "antigravity" {
        return Err(AppError::msg(
            "Antigravity read-only skills cannot be deleted from disk; toggle them off instead.",
        ));
    }
    let p = Path::new(&item.path);
    if let Some(parent) = p.parent() {
        std::fs::remove_dir_all(parent)?;
    }
    Ok(())
}

pub fn toggle_plugin(plugin_id: &str, enabled: bool) -> AppResult<()> {
    let mut st = load_extensions_state();
    if enabled {
        st.disabled_plugins.remove(plugin_id);
    } else {
        st.disabled_plugins.insert(plugin_id.to_string());
    }
    save_extensions_state(&st)
}

pub fn uninstall_plugin(plugin_id: &str) -> AppResult<()> {
    let target = kx3_plugins_dir().join(plugin_id);
    if target.is_dir() {
        std::fs::remove_dir_all(&target)?;
    } else {
        // Antigravity plugin: disable in KX3 state without modifying ~/.gemini
        let mut st = load_extensions_state();
        st.disabled_plugins.insert(plugin_id.to_string());
        save_extensions_state(&st)?;
    }
    Ok(())
}

/// Curated Antigravity-style Marketplace of MCP servers, Plugins, and Skill bundles.
pub fn marketplace_catalog(workspace: Option<&str>) -> Vec<MarketplaceItem> {
    let installed_plugins: HashSet<String> = list_plugins(workspace)
        .into_iter()
        .map(|p| p.id.to_lowercase())
        .collect();
    let installed_skills: HashSet<String> = list_skills(workspace)
        .into_iter()
        .map(|s| s.id.to_lowercase())
        .collect();
    let installed_mcps: HashSet<String> = extract_mcp_names_from_file(&kx3_mcp_config_path())
        .into_iter()
        .map(|s| s.to_lowercase())
        .collect();

    let mut items = vec![
        MarketplaceItem {
            id: "context7".into(),
            name: "Context7 Docs".into(),
            kind: "mcp".into(),
            category: "Documentation".into(),
            description: "Up-to-date library & framework docs and code examples via Streamable HTTP MCP.".into(),
            aliases: vec!["context7".into(), "контекст7".into(), "контекст 7".into(), "docs".into(), "доки".into()],
            transport: Some("http".into()),
            command: None,
            args: vec![],
            url: Some("https://mcp.context7.com/mcp".into()),
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://context7.com".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "filesystem".into(),
            name: "Filesystem MCP".into(),
            kind: "mcp".into(),
            category: "Core".into(),
            description: "Official Anthropic MCP server for structured directory listing, reading, searching, and editing.".into(),
            aliases: vec!["filesystem".into(), "fs".into(), "файлы".into(), "файлсистем".into(), "файловая система".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "@modelcontextprotocol/server-filesystem".into()],
            url: None,
            env_keys: vec![],
            needs_workspace_arg: true,
            homepage: Some("https://github.com/modelcontextprotocol/servers".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "memory".into(),
            name: "Knowledge Graph Memory".into(),
            kind: "mcp".into(),
            category: "Core".into(),
            description: "Persistent entity-relation knowledge graph memory server across sessions.".into(),
            aliases: vec!["memory".into(), "память".into(), "мемори".into(), "graph memory".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "@modelcontextprotocol/server-memory".into()],
            url: None,
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/modelcontextprotocol/servers".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "sequential-thinking".into(),
            name: "Sequential Thinking".into(),
            kind: "mcp".into(),
            category: "Reasoning".into(),
            description: "Dynamic multi-step reflective problem-solving and hypothesis branching tool.".into(),
            aliases: vec!["sequential-thinking".into(), "thinking".into(), "sequential".into(), "мышление".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "@modelcontextprotocol/server-sequential-thinking".into()],
            url: None,
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/modelcontextprotocol/servers".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "playwright".into(),
            name: "Playwright Browser MCP".into(),
            kind: "mcp".into(),
            category: "Browser & QA".into(),
            description: "Full browser automation, screenshots, DOM snapshots, and network debugging via Playwright.".into(),
            aliases: vec!["playwright".into(), "плейврайт".into(), "браузер".into(), "browser".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "@playwright/mcp@latest".into()],
            url: None,
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/microsoft/playwright-mcp".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "fetch".into(),
            name: "Web Fetch MCP".into(),
            kind: "mcp".into(),
            category: "Web".into(),
            description: "Fetch web pages and convert HTML to clean Markdown for LLM consumption.".into(),
            aliases: vec!["fetch".into(), "фетч".into(), "веб".into(), "web fetch".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "@kazuph/mcp-fetch".into()],
            url: None,
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/modelcontextprotocol/servers".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "github".into(),
            name: "GitHub MCP".into(),
            kind: "mcp".into(),
            category: "Developer Tools".into(),
            description: "Manage repos, PRs, issues, code search, and releases via GitHub API.".into(),
            aliases: vec!["github".into(), "гитхаб".into(), "гит хаб".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "@modelcontextprotocol/server-github".into()],
            url: None,
            env_keys: vec!["GITHUB_PERSONAL_ACCESS_TOKEN".into()],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/github/github-mcp-server".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "firecrawl".into(),
            name: "Firecrawl Research MCP".into(),
            kind: "mcp".into(),
            category: "Web".into(),
            description: "Deep web scraping, site mapping, crawling, and search with structured Markdown output.".into(),
            aliases: vec!["firecrawl".into(), "файркраул".into(), "скрапинг".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "firecrawl-mcp".into()],
            url: None,
            env_keys: vec!["FIRECRAWL_API_KEY".into()],
            needs_workspace_arg: false,
            homepage: Some("https://firecrawl.dev".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "chrome-devtools".into(),
            name: "Chrome DevTools MCP".into(),
            kind: "mcp".into(),
            category: "Browser & QA".into(),
            description: "Inspect live Chrome tabs, console logs, network waterfall, performance traces, and DOM.".into(),
            aliases: vec!["chrome-devtools".into(), "devtools".into(), "chrome".into(), "девтулз".into(), "хром".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "chrome-devtools-mcp@latest".into()],
            url: None,
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/ChromeDevTools/chrome-devtools-mcp".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "sqlite".into(),
            name: "SQLite MCP".into(),
            kind: "mcp".into(),
            category: "Databases".into(),
            description: "Inspect schemas, run SQL queries, and analyze local SQLite databases.".into(),
            aliases: vec!["sqlite".into(), "скулайт".into(), "бд".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "@modelcontextprotocol/server-sqlite".into()],
            url: None,
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/modelcontextprotocol/servers".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "postgres".into(),
            name: "PostgreSQL MCP".into(),
            kind: "mcp".into(),
            category: "Databases".into(),
            description: "Read-only schema inspection and SQL querying against PostgreSQL databases.".into(),
            aliases: vec!["postgres".into(), "postgresql".into(), "постгрес".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "@modelcontextprotocol/server-postgres".into()],
            url: None,
            env_keys: vec!["POSTGRES_CONNECTION_STRING".into()],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/modelcontextprotocol/servers".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "brave-search".into(),
            name: "Brave Web Search".into(),
            kind: "mcp".into(),
            category: "Web".into(),
            description: "Real-time web and local search powered by the Brave Search API.".into(),
            aliases: vec!["brave".into(), "brave-search".into(), "поиск".into(), "брейв".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "@modelcontextprotocol/server-brave-search".into()],
            url: None,
            env_keys: vec!["BRAVE_API_KEY".into()],
            needs_workspace_arg: false,
            homepage: Some("https://brave.com/search/api/".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "figma".into(),
            name: "Figma Remote MCP".into(),
            kind: "mcp".into(),
            category: "Design".into(),
            description: "Read Figma frames, variables, screenshots, and design tokens via official Figma MCP.".into(),
            aliases: vec!["figma".into(), "фигма".into()],
            transport: Some("http".into()),
            command: None,
            args: vec![],
            url: Some("https://mcp.figma.com/mcp".into()),
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://www.figma.com".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "cloudflare".into(),
            name: "Cloudflare Docs MCP".into(),
            kind: "mcp".into(),
            category: "Cloud".into(),
            description: "Official Cloudflare Workers, Durable Objects, R2, D1, and KV documentation MCP.".into(),
            aliases: vec!["cloudflare".into(), "клаудфлер".into(), "workers".into()],
            transport: Some("http".into()),
            command: None,
            args: vec![],
            url: Some("https://docs.mcp.cloudflare.com/mcp".into()),
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://developers.cloudflare.com".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "supabase".into(),
            name: "Supabase MCP".into(),
            kind: "mcp".into(),
            category: "Databases".into(),
            description: "Manage Supabase Postgres tables, auth, edge functions, and migrations.".into(),
            aliases: vec!["supabase".into(), "супабейс".into()],
            transport: Some("stdio".into()),
            command: Some("npx".into()),
            args: vec!["-y".into(), "@supabase/mcp-server-supabase@latest".into()],
            url: None,
            env_keys: vec!["SUPABASE_ACCESS_TOKEN".into()],
            needs_workspace_arg: false,
            homepage: Some("https://supabase.com".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "notion".into(),
            name: "Notion MCP".into(),
            kind: "mcp".into(),
            category: "Productivity".into(),
            description: "Search, read, and edit Notion pages and databases directly from KX3 Code.".into(),
            aliases: vec!["notion".into(), "ноушен".into(), "ноушн".into()],
            transport: Some("http".into()),
            command: None,
            args: vec![],
            url: Some("https://mcp.notion.com/mcp".into()),
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://notion.so".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "linear".into(),
            name: "Linear MCP".into(),
            kind: "mcp".into(),
            category: "Productivity".into(),
            description: "Track issues, cycles, projects, and sprints in Linear via official Streamable HTTP MCP.".into(),
            aliases: vec!["linear".into(), "линеар".into()],
            transport: Some("http".into()),
            command: None,
            args: vec![],
            url: Some("https://mcp.linear.app/mcp".into()),
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://linear.app".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "stripe".into(),
            name: "Stripe MCP".into(),
            kind: "mcp".into(),
            category: "Business".into(),
            description: "Official Stripe MCP server for products, customers, invoices, and API docs.".into(),
            aliases: vec!["stripe".into(), "страйп".into()],
            transport: Some("http".into()),
            command: None,
            args: vec![],
            url: Some("https://mcp.stripe.com".into()),
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://stripe.com".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "blender".into(),
            name: "Blender 3D MCP".into(),
            kind: "mcp".into(),
            category: "3D & Creative".into(),
            description: "Control local Blender scene via bpy, create 3D meshes, materials, and exports.".into(),
            aliases: vec!["blender".into(), "blender-mcp".into(), "блендер".into()],
            transport: Some("stdio".into()),
            command: Some("uvx".into()),
            args: vec!["blender-mcp".into()],
            url: None,
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/ahujasid/blender-mcp".into()),
            skill_markdown: None,
            installed: false,
        },
        MarketplaceItem {
            id: "kx3-engineering-kit".into(),
            name: "KX3 Engineering Pack".into(),
            kind: "plugin".into(),
            category: "Workflows".into(),
            description: "Antigravity-style plugin bundle: systematic-debugging, verification-before-completion, and surgical-patch skills.".into(),
            aliases: vec!["engineering".into(), "superpowers".into(), "debugging".into()],
            transport: None,
            command: None,
            args: vec![],
            url: None,
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/kendoxion/kX3-AgentBerg".into()),
            skill_markdown: Some("---\nname: systematic-debugging\ndescription: >-\n  Root-cause debugging workflow: reproduce, gather evidence, isolate hypotheses, verify fix.\n---\n\n# Systematic Debugging\n\n1. Reproduce the failure with exact command output.\n2. Inspect the failing layer and stack trace before proposing any edit.\n3. Form at most 3 ranked hypotheses backed by evidence.\n4. Apply the minimal surgical fix and re-run verification commands.\n".into()),
            installed: false,
        },
        MarketplaceItem {
            id: "kx3-ui-craft".into(),
            name: "KX3 UI Craft Pack".into(),
            kind: "plugin".into(),
            category: "Design".into(),
            description: "High-craft dark UI design system skill enforcing clean visual hierarchy, accessible contrast, and zero generic AI slop.".into(),
            aliases: vec!["ui-craft".into(), "frontend-design".into(), "impeccable".into()],
            transport: None,
            command: None,
            args: vec![],
            url: None,
            env_keys: vec![],
            needs_workspace_arg: false,
            homepage: Some("https://github.com/kendoxion/kX3-AgentBerg".into()),
            skill_markdown: Some("---\nname: kx3-ui-craft\ndescription: >-\n  Precision UI design guidelines for dark engineering workstations and desktop interfaces.\n---\n\n# KX3 UI Craft\n\n- Maintain crisp 1px borders, clear typography hierarchy, tabular numerals for telemetry, and clean spacing.\n- Never add decorative 3D noise or unrequested gradients behind functional workspaces.\n- Verify keyboard focus states, compact density, and responsive overflow handling.\n".into()),
            installed: false,
        },
    ];

    for item in &mut items {
        let low = item.id.to_lowercase();
        item.installed = installed_plugins.contains(&low)
            || installed_mcps.contains(&low)
            || installed_skills.contains(&low);
    }

    items
}

pub fn find_marketplace_preset(query: &str, workspace: Option<&str>) -> Option<MarketplaceItem> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return None;
    }
    let catalog = marketplace_catalog(workspace);
    // Exact ID or alias match first
    if let Some(m) = catalog.iter().find(|it| {
        it.id.to_lowercase() == q
            || it.name.to_lowercase() == q
            || it.aliases.iter().any(|a| a.to_lowercase() == q)
    }) {
        return Some(m.clone());
    }
    // Substring match against aliases or id (longest alias wins to avoid accidental short hits)
    let mut best: Option<(usize, MarketplaceItem)> = None;
    for it in catalog {
        for alias in &it.aliases {
            let al = alias.to_lowercase();
            if al.len() >= 2 && (q.contains(&al) || al.contains(&q)) {
                let score = al.len();
                if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
                    best = Some((score, it.clone()));
                }
            }
        }
    }
    best.map(|(_, it)| it)
}

/// Installs a Marketplace Plugin/MCP bundle into KX3 Code's local `plugins/` directory.
pub fn install_marketplace_plugin(
    preset_id: &str,
    workspace: Option<&str>,
) -> AppResult<PluginItem> {
    let preset = find_marketplace_preset(preset_id, workspace)
        .ok_or_else(|| AppError::msg(format!("Marketplace item '{preset_id}' not found")))?;

    let plugin_dir = kx3_plugins_dir().join(&preset.id);
    std::fs::create_dir_all(&plugin_dir)?;

    let manifest = json!({
        "name": preset.id,
        "displayName": preset.name,
        "description": preset.description,
        "version": "1.0.0",
        "author": "KX3 Marketplace",
        "homepage": preset.homepage,
        "suggestedPrompts": [
            format!("Use {} to inspect and assist on this project", preset.name)
        ]
    });
    std::fs::write(
        plugin_dir.join("plugin.json"),
        serde_json::to_string_pretty(&manifest)?,
    )?;

    if let Some(ref skill_md) = preset.skill_markdown {
        let skill_dir = plugin_dir.join("skills").join(&preset.id);
        std::fs::create_dir_all(&skill_dir)?;
        std::fs::write(skill_dir.join("SKILL.md"), skill_md)?;
    }

    if let Some(ref transport) = preset.transport {
        let server_cfg = if transport == "http" {
            json!({
                "url": preset.url.clone().unwrap_or_default()
            })
        } else {
            let mut args = preset.args.clone();
            if preset.needs_workspace_arg {
                if let Some(ws) = workspace.filter(|s| !s.trim().is_empty()) {
                    args.push(ws.to_string());
                } else if let Some(home) = dirs::home_dir() {
                    args.push(home.to_string_lossy().to_string());
                }
            }
            json!({
                "command": preset.command.clone().unwrap_or_else(|| "npx".into()),
                "args": args,
                "env": {}
            })
        };
        let mcp_json = json!({
            "mcpServers": {
                preset.id.clone(): server_cfg
            }
        });
        std::fs::write(
            plugin_dir.join("mcp_config.json"),
            serde_json::to_string_pretty(&mcp_json)?,
        )?;
    }

    let mut st = load_extensions_state();
    st.disabled_plugins.remove(&preset.id);
    st.disabled_mcp_servers.remove(&preset.id);
    let _ = save_extensions_state(&st);

    list_plugins(workspace)
        .into_iter()
        .find(|p| p.id == preset.id)
        .ok_or_else(|| AppError::msg("Plugin installed but could not be reloaded"))
}

/// Copies Antigravity's global `mcp_config.json` entries into KX3 Code's local `mcp_config.json`
/// (read-only on ~/.gemini, non-destructive merge into KX3 Code) and ensures sync is enabled.
pub fn import_from_antigravity(workspace: Option<&str>) -> AppResult<AntigravityImportReport> {
    let mut st = load_extensions_state();
    st.sync_antigravity = true;
    save_extensions_state(&st)?;

    let kx3_path = kx3_mcp_config_path();
    let mut kx3_root: Value = std::fs::read_to_string(&kx3_path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({ "mcpServers": {} }));

    if !kx3_root.get("mcpServers").map(|v| v.is_object()).unwrap_or(false) {
        kx3_root["mcpServers"] = json!({});
    }

    let mut imported_mcps = 0usize;
    let mut agy_sources = Vec::new();
    if let Some(cfg) = antigravity_config_dir() {
        agy_sources.push(cfg.join("mcp_config.json"));
    }
    if let Some(agy) = antigravity_root_dir() {
        agy_sources.push(agy.join("mcp_config.json"));
    }

    if let Some(target_map) = kx3_root.get_mut("mcpServers").and_then(|v| v.as_object_mut()) {
        for src_path in agy_sources {
            if let Ok(raw) = std::fs::read_to_string(&src_path) {
                if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                    if let Some(src_map) = val.get("mcpServers").and_then(|v| v.as_object()) {
                        for (k, v) in src_map {
                            if !target_map.contains_key(k) {
                                target_map.insert(k.clone(), v.clone());
                                imported_mcps += 1;
                            }
                        }
                    }
                }
            }
        }
    }

    if let Some(parent) = kx3_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&kx3_path, serde_json::to_string_pretty(&kx3_root)?)?;

    let plugins = list_plugins(workspace);
    let skills = list_skills(workspace);
    let agy_plugins = plugins.iter().filter(|p| p.source == "antigravity").count();
    let agy_skills = skills.iter().filter(|s| s.source == "antigravity" || s.source == "plugin").count();

    Ok(AntigravityImportReport {
        imported_mcp_servers: imported_mcps,
        discovered_plugins: agy_plugins,
        discovered_skills: agy_skills,
        message: format!(
            "Synced with Antigravity: {imported_mcps} MCP servers imported, {agy_plugins} plugins and {agy_skills} skills available."
        ),
    })
}

/// Extracts explicit `$skill-name` triggers from user message text.
pub fn extract_dollar_skill_mentions(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '$' && (i == 0 || !chars[i - 1].is_alphanumeric()) {
            let start = i + 1;
            let mut end = start;
            while end < chars.len()
                && (chars[end].is_ascii_alphanumeric() || chars[end] == '-' || chars[end] == '_')
            {
                end += 1;
            }
            if end > start {
                let token: String = chars[start..end].iter().collect();
                if !out.contains(&token) {
                    out.push(token);
                }
            }
            i = end;
        } else {
            i += 1;
        }
    }
    out
}

/// Collects active Rules (`AGENTS.md` / `GEMINI.md`) from workspace and enabled plugins.
pub fn collect_active_rules(workspace: Option<&str>) -> String {
    let mut seen_paths = HashSet::new();
    let mut sections = Vec::new();

    if let Some(ws) = workspace.filter(|s| !s.trim().is_empty()) {
        let ws_path = Path::new(ws);
        for fname in ["AGENTS.md", "GEMINI.md"] {
            let p = ws_path.join(fname);
            if p.is_file() {
                if let Ok(canon) = p.canonicalize() {
                    if seen_paths.insert(canon) {
                        if let Ok(text) = std::fs::read_to_string(&p) {
                            let clipped: String = text.chars().take(4000).collect();
                            sections.push(format!("[Rule: {}]\n{}", fname, clipped.trim()));
                        }
                    }
                }
            }
        }
    }

    for pl in list_plugins(workspace) {
        if !pl.enabled || pl.rule_files.is_empty() {
            continue;
        }
        let rules_dir = Path::new(&pl.path).join("rules");
        for rf in pl.rule_files.iter().take(2) {
            let p = rules_dir.join(rf);
            if let Ok(canon) = p.canonicalize() {
                if seen_paths.insert(canon) {
                    if let Ok(text) = std::fs::read_to_string(&p) {
                        let clipped: String = text.chars().take(2500).collect();
                        sections.push(format!("[Plugin Rule: {}/{}]\n{}", pl.id, rf, clipped.trim()));
                    }
                }
            }
        }
    }

    sections.join("\n\n")
}

/// Resolves active skills for a given workspace & optional per-project custom skill binding.
pub fn filter_skills_for_project(
    skills: Vec<SkillItem>,
    project_ext: Option<&crate::db::ProjectExtensionsConfig>,
) -> Vec<SkillItem> {
    let Some(ext) = project_ext else {
        return skills.into_iter().filter(|s| s.enabled).collect();
    };
    if ext.skill_mode == "custom" {
        let allowed: HashSet<String> = ext.enabled_skills.iter().map(|s| s.to_lowercase()).collect();
        return skills
            .into_iter()
            .filter(|s| allowed.contains(&s.id.to_lowercase()) || allowed.contains(&s.name.to_lowercase()))
            .collect();
    }
    let denied: HashSet<String> = ext.disabled_skills.iter().map(|s| s.to_lowercase()).collect();
    let forced: HashSet<String> = ext.enabled_skills.iter().map(|s| s.to_lowercase()).collect();
    skills
        .into_iter()
        .filter(|s| {
            let lid = s.id.to_lowercase();
            if denied.contains(&lid) {
                return false;
            }
            s.enabled || forced.contains(&lid)
        })
        .collect()
}

/// Builds Antigravity-style progressive disclosure `<skills>` block for the system prompt,
/// filtered strictly by the active project's custom/inherit skill selection!
pub fn build_skills_prompt_block_for_project(
    workspace: Option<&str>,
    user_prompt: &str,
    project_ext: Option<&crate::db::ProjectExtensionsConfig>,
) -> String {
    let enabled = filter_skills_for_project(list_skills(workspace), project_ext);
    if enabled.is_empty() {
        return String::new();
    }

    let mode_note = match project_ext {
        Some(e) if e.skill_mode == "custom" => " (project-scoped custom selection)",
        _ => "",
    };
    let mut out = format!(
        "<skills>\nAvailable skills{mode_note} (use skill_read tool to load full SKILL.md when relevant):\n"
    );
    for sk in enabled.iter().take(45) {
        let desc: String = sk.description.chars().take(140).collect();
        out.push_str(&format!("- {} ({}): {}\n", sk.id, sk.source, desc));
    }
    if enabled.len() > 45 {
        out.push_str(&format!("... and {} more (call skill_list to search all)\n", enabled.len() - 45));
    }
    out.push_str("</skills>");

    // In custom project mode with <= 6 selected skills, or on explicit `$skill` mention, inject body cleanly
    let mentioned: HashSet<String> = extract_dollar_skill_mentions(user_prompt)
        .into_iter()
        .map(|m| m.to_lowercase())
        .collect();
    let auto_inject_project_skills = project_ext
        .map(|e| e.skill_mode == "custom" && enabled.len() <= 5)
        .unwrap_or(false);

    for sk in &enabled {
        let is_mentioned = mentioned.contains(&sk.id.to_lowercase()) || mentioned.contains(&sk.name.to_lowercase());
        if is_mentioned || auto_inject_project_skills {
            if let Ok(full) = std::fs::read_to_string(&sk.path) {
                let clipped: String = full.chars().take(10_000).collect();
                out.push_str(&format!(
                    "\n\n<activated_skill name=\"{}\">\n{}\n</activated_skill>",
                    sk.id,
                    clipped.trim()
                ));
            }
        }
    }

    out
}

pub fn build_skills_prompt_block(workspace: Option<&str>, user_prompt: &str) -> String {
    build_skills_prompt_block_for_project(workspace, user_prompt, None)
}

/// Builds activated `$skill` & project-pinned skill prefix for direct CLI providers (Claude Code CLI / Codex CLI).
pub fn build_activated_skills_prefix_for_project(
    workspace: Option<&str>,
    user_prompt: &str,
    project_ext: Option<&crate::db::ProjectExtensionsConfig>,
) -> String {
    let enabled = filter_skills_for_project(list_skills(workspace), project_ext);
    let mentioned: HashSet<String> = extract_dollar_skill_mentions(user_prompt)
        .into_iter()
        .map(|m| m.to_lowercase())
        .collect();
    let project_custom_list = project_ext
        .filter(|e| e.skill_mode == "custom")
        .map(|_| enabled.clone())
        .unwrap_or_default();

    let mut blocks = Vec::new();
    let mut seen = HashSet::new();
    for sk in &enabled {
        let is_mentioned = mentioned.contains(&sk.id.to_lowercase()) || mentioned.contains(&sk.name.to_lowercase());
        if is_mentioned && seen.insert(sk.id.clone()) {
            if let Ok(full) = std::fs::read_to_string(&sk.path) {
                let clipped: String = full.chars().take(8_000).collect();
                blocks.push(format!(
                    "<activated_skill name=\"{}\">\n{}\n</activated_skill>",
                    sk.id,
                    clipped.trim()
                ));
            }
        }
    }
    if !project_custom_list.is_empty() {
        for sk in project_custom_list.iter().take(4) {
            if seen.insert(sk.id.clone()) {
                if let Ok(full) = std::fs::read_to_string(&sk.path) {
                    let clipped: String = full.chars().take(5_000).collect();
                    blocks.push(format!(
                        "<project_skill name=\"{}\">\n{}\n</project_skill>",
                        sk.id,
                        clipped.trim()
                    ));
                }
            }
        }
    }
    blocks.join("\n\n")
}

pub fn build_activated_skills_prefix(workspace: Option<&str>, user_prompt: &str) -> String {
    build_activated_skills_prefix_for_project(workspace, user_prompt, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_skill_yaml_frontmatter_and_multiline_desc() {
        let raw = "---\nname: my-cool-skill\ndescription: >-\n  First line of desc\n  second line of desc.\n---\n\n# Body\nDo step 1.\n";
        let (name, desc, body) = parse_skill_frontmatter(raw, "fallback");
        assert_eq!(name, "my-cool-skill");
        assert_eq!(desc, "First line of desc second line of desc.");
        assert!(body.contains("# Body"));
    }

    #[test]
    fn extracts_dollar_skill_mentions_cleanly() {
        let hits = extract_dollar_skill_mentions("Run $systematic-debugging and $kx3_ui_craft on $100");
        assert_eq!(hits, vec!["systematic-debugging", "kx3_ui_craft", "100"]);
    }

    #[test]
    fn resolves_marketplace_aliases_in_russian_and_english() {
        assert_eq!(
            find_marketplace_preset("контекст7", None).map(|x| x.id),
            Some("context7".into())
        );
        assert_eq!(
            find_marketplace_preset("плейврайт", None).map(|x| x.id),
            Some("playwright".into())
        );
        assert_eq!(
            find_marketplace_preset("github", None).map(|x| x.id),
            Some("github".into())
        );
    }
}
