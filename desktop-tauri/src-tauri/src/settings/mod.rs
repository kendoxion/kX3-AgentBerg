use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeaderEntry {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderProfile {
    pub id: String,
    pub name: String,
    pub format: String,
    pub base_url: String,
    pub api_key: String,
    pub enabled: bool,
    pub default_model: String,
    #[serde(default)]
    pub extra_headers: Vec<HeaderEntry>,
    #[serde(default)]
    pub binary_path: String,
    #[serde(default)]
    pub home_path: String,
    #[serde(default)]
    pub launch_args: Vec<String>,
    #[serde(default = "default_true")]
    pub usage_access: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewThreadsSettings {
    pub model: Option<String>,
    pub fallback_model: Option<String>,
    pub permissions: String,
    pub workspace: String, // "current_checkout" | "new_worktree"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPreset {
    pub id: String,
    pub name: String,
    pub role: String,
    pub system_prompt: String,
    pub tint: String,
    #[serde(default)]
    pub avatar: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileProgress {
    pub total_requests: u64,
    pub total_xp: u64,
}

impl Default for ProfileProgress {
    fn default() -> Self {
        Self {
            total_requests: 0,
            total_xp: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeybindingEntry {
    pub id: String,
    pub label: String,
    pub keys: String,
    pub category: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentProfile {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub endpoint: String,
    pub enabled: bool,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavigationEntries {
    pub git: bool,
    pub connections: bool,
    pub usage: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectScript {
    pub id: String,
    pub project_id: Option<String>,
    pub name: String,
    pub command: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneralSettings {
    pub thread_notifications: String,
    pub only_when_thread_needs_you: bool,
    pub in_app_notifications: bool,
    pub connect_join_requests: bool,
    pub navigation_entries: NavigationEntries,
    pub project_grouping: bool,
    pub project_order: String,
    pub background_activity_profile: String,
    pub git_fetch_interval_sec: u32,
    #[serde(default = "default_time_format")]
    pub time_format: String,
}

fn default_time_format() -> String {
    "relative".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettings {
    pub theme_id: String,
    pub appearance_mode: String,
    pub interface_font: String,
    #[serde(default = "default_prompt_font")]
    pub prompt_font: String,
    pub code_font: String,
    pub terminal_font: String,
    pub font_size_px: f32,
    #[serde(default = "default_prompt_font_size")]
    pub prompt_font_size_px: f32,
    #[serde(default = "default_code_font_size")]
    pub code_font_size_px: f32,
    #[serde(default = "default_terminal_font_size")]
    pub terminal_font_size_px: f32,
    #[serde(default = "default_true")]
    pub word_wrap: bool,
    #[serde(default = "default_true")]
    pub separate_fonts: bool,
    #[serde(default = "default_effort_display")]
    pub effort_display: String, // "word" | "bars"
    #[serde(default)]
    pub render_math: bool,
    #[serde(default = "default_true")]
    pub panel_animations: bool,
    #[serde(default)]
    pub show_dota_sidebar_badge: bool,
    #[serde(default = "default_true")]
    pub sidebar_show_project: bool,
    #[serde(default = "default_true")]
    pub sidebar_show_hostname: bool,
    #[serde(default = "default_true")]
    pub sidebar_show_provider: bool,
    #[serde(default = "default_true")]
    pub sidebar_show_drafts: bool,
    #[serde(default = "default_thread_details_items")]
    pub thread_details_items: Vec<String>,
    #[serde(default = "default_ui_scale")]
    pub ui_scale: f64,
    #[serde(default = "default_button_density")]
    pub button_density: String, // "compact" | "comfortable" | "large"
    pub font_smoothing: bool,
    pub show_nightly_glow: bool,
    #[serde(default = "default_sidebar_backdrop")]
    pub sidebar_backdrop: String, // "morphling" | "nightly" | "off"
    #[serde(default = "default_landing_3d")]
    pub landing_3d_preset: String,
}

fn default_sidebar_backdrop() -> String {
    "morphling".to_string()
}

fn default_ui_scale() -> f64 {
    1.0
}

fn default_button_density() -> String {
    "comfortable".to_string()
}

fn default_prompt_font() -> String {
    "Inter Variable".to_string()
}

fn default_prompt_font_size() -> f32 {
    14.0
}

fn default_code_font_size() -> f32 {
    13.0
}

fn default_terminal_font_size() -> f32 {
    12.0
}

fn default_effort_display() -> String {
    "word".to_string()
}

fn default_thread_details_items() -> Vec<String> {
    vec![
        "host".into(),
        "open_explorer".into(),
        "project_scripts".into(),
        "git_branch".into(),
        "provider_model".into(),
        "reasoning_effort".into(),
        "permission_mode".into(),
        "context_usage".into(),
        "mcp_servers".into(),
        "active_skills".into(),
        "worktree_path".into(),
    ]
}

fn default_landing_3d() -> String {
    "off".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSettings {
    pub stream_mode: String,
    pub show_reasoning: bool,
    pub auto_expand_reasoning: bool,
    pub show_token_usage: bool,
    pub enter_to_send: bool,
    pub auto_title: bool,
    pub auto_compact_threshold: u32,
    #[serde(default)]
    pub model_context_windows: HashMap<String, u64>,
    #[serde(default = "default_chat_width")]
    pub chat_width: String, // "standard" | "wide" | "full"
    pub prompt_profile: String,
    pub default_harness_mode: String,
    pub default_permission_mode: String,
    pub default_reasoning_effort: String,
    #[serde(default = "default_speed_mode")]
    pub speed_mode: String,
    #[serde(default = "default_orchestrator_mode")]
    pub orchestrator_mode: String, // "standard" | "parallel_swarm" | "council_synthesis" | "coder_critic"
}

fn default_orchestrator_mode() -> String {
    "standard".to_string()
}

fn default_chat_width() -> String {
    "wide".to_string()
}

fn default_speed_mode() -> String {
    "standard".to_string()
}

/// Resolves the effective context window (in tokens) for a given model ID,
/// honoring explicit per-model overrides first and enabling 1M context for 1M-capable models.
pub fn resolve_model_context_window(
    model_id: &str,
    overrides: &HashMap<String, u64>,
) -> u64 {
    let low = model_id.trim().to_lowercase();
    if let Some(&custom) = overrides.get(model_id).or_else(|| overrides.get(&low)) {
        if custom >= 16_000 {
            return custom;
        }
    }
    if low.contains("gpt-6.3")
        || low.contains("gpt-6.2")
        || low.contains("gpt-6.1")
        || low.contains("gpt-5.4")
        || low.contains("gpt-4.1")
    {
        return 1_050_000;
    }
    if low.contains("claude-opus-5")
        || low.contains("claude-sonnet-5")
        || low.contains("claude-fable-5")
        || low.contains("claude-haiku-5")
        || low.contains("claude-opus-4-6")
        || low.contains("claude-sonnet-4-6")
        || low.contains("claude-sonnet-4-5")
        || low.contains("claude-sonnet-4")
        || low.contains("gemini-4")
        || low.contains("gemini-3")
        || low.contains("gemini-2.5")
        || low.contains("gemini-2.0")
        || low.contains("gemini-1.5")
        || low.contains("deepseek-v4")
        || low.contains("deepseek-flash")
    {
        return 1_000_000;
    }
    if low.contains("gpt-5.3") || low.contains("gpt-5.6") || low.contains("codex") {
        return 400_000;
    }
    if low.contains("gpt-6-luna") || low.contains("o3") || low.contains("o4") {
        return 256_000;
    }
    200_000
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffsSettings {
    pub layout: String,
    pub word_wrap: bool,
    pub show_line_numbers: bool,
    pub open_pull_requests_in_app: bool,
    pub auto_stage_edits: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSettings {
    pub enabled: bool,
    pub language: String,
    pub activation_mode: String,
    pub use_local_whisper: bool,
    pub speak_replies: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotsSettings {
    pub enabled: bool,
    pub auto_before_edits: bool,
    pub shortcut: String,
    pub retention_days: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadsSettings {
    pub title_instructions: String,
    pub auto_settle_after_hours: u32,
    pub default_shell: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSettings {
    pub enabled: bool,
    pub viewport: String,
    pub zoom_percent: u32,
    pub open_links_in: String,
    pub search_engine: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrustedDevice {
    pub id: String,
    pub name: String,
    pub trusted_since: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevicesSettings {
    pub device_name: String,
    pub allow_mobile_connect: bool,
    #[serde(default = "default_remote_bind_mode")]
    pub remote_bind_mode: String, // "off" | "localhost" | "lan"
    #[serde(default = "default_remote_port")]
    pub remote_port: u16,
    #[serde(default)]
    pub remote_relay_url: String,
    #[serde(default)]
    pub trusted_devices: Vec<TrustedDevice>,
}

fn default_remote_bind_mode() -> String {
    "lan".to_string()
}

fn default_remote_port() -> u16 {
    kx3_remote_protocol::DEFAULT_REMOTE_PORT
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceControlSettings {
    pub default_remote: String,
    pub auto_pull_on_open: bool,
    pub sign_commits: bool,
    pub github_token: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreesSettings {
    pub directory: String,
    pub auto_cleanup_days: u32,
    pub default_env_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharingSettings {
    pub exposure_mode: String,
    pub relay_enabled: bool,
    pub gateway_url: String,
    pub gateway_access_token: String,
    pub proxy_url: String,
    pub doh_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabsSettings {
    pub parallel_subagents: bool,
    pub xml_tool_bridge: bool,
    pub self_healing_wire: bool,
    pub experimental_diff_worker: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub general: GeneralSettings,
    pub appearance: AppearanceSettings,
    pub chat: ChatSettings,
    pub diffs: DiffsSettings,
    pub keybindings: Vec<KeybindingEntry>,
    pub voice: VoiceSettings,
    pub snapshots: SnapshotsSettings,
    pub providers: Vec<ProviderProfile>,
    #[serde(default = "default_new_threads")]
    pub new_threads: NewThreadsSettings,
    pub active_provider_id: Option<String>,
    pub active_model_id: Option<String>,
    pub agents: Vec<AgentPreset>,
    pub active_agent_id: String,
    pub threads: ThreadsSettings,
    pub browser: BrowserSettings,
    pub devices: DevicesSettings,
    pub source_control: SourceControlSettings,
    pub worktrees: WorktreesSettings,
    pub environments: Vec<EnvironmentProfile>,
    pub sharing: SharingSettings,
    pub labs: LabsSettings,
    #[serde(default)]
    pub profile: ProfileProgress,
    #[serde(default)]
    pub project_scripts: Vec<ProjectScript>,
}

fn default_new_threads() -> NewThreadsSettings {
    NewThreadsSettings {
        model: None,
        fallback_model: None,
        permissions: "full_access".to_string(),
        workspace: "current_checkout".to_string(),
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        let host = std::env::var("COMPUTERNAME")
            .or_else(|_| std::env::var("HOSTNAME"))
            .unwrap_or_else(|_| "AgentKX3-Workstation".to_string());

        Self {
            general: GeneralSettings {
                thread_notifications: "off".to_string(),
                only_when_thread_needs_you: false,
                in_app_notifications: true,
                connect_join_requests: true,
                navigation_entries: NavigationEntries {
                    git: true,
                    connections: true,
                    usage: true,
                },
                project_grouping: true,
                project_order: "last_user_message".to_string(),
                background_activity_profile: "balanced".to_string(),
                git_fetch_interval_sec: 120,
                time_format: "relative".to_string(),
            },
            appearance: AppearanceSettings {
                theme_id: "morphling-abyss".to_string(),
                appearance_mode: "dark".to_string(),
                interface_font: "Inter Variable".to_string(),
                prompt_font: "Inter Variable".to_string(),
                code_font: "Consolas".to_string(),
                terminal_font: "Consolas".to_string(),
                font_size_px: 16.0,
                prompt_font_size_px: 14.0,
                code_font_size_px: 13.0,
                terminal_font_size_px: 12.0,
                word_wrap: true,
                separate_fonts: true,
                effort_display: "word".to_string(),
                render_math: false,
                panel_animations: true,
                show_dota_sidebar_badge: false,
                sidebar_show_project: true,
                sidebar_show_hostname: true,
                sidebar_show_provider: true,
                sidebar_show_drafts: true,
                thread_details_items: default_thread_details_items(),
                ui_scale: 1.0,
                button_density: "comfortable".to_string(),
                font_smoothing: true,
                show_nightly_glow: true,
                sidebar_backdrop: "morphling".to_string(),
                landing_3d_preset: "off".to_string(),
            },
            chat: ChatSettings {
                stream_mode: "live".to_string(),
                show_reasoning: true,
                auto_expand_reasoning: false,
                show_token_usage: true,
                enter_to_send: true,
                auto_title: true,
                auto_compact_threshold: 256_000,
                model_context_windows: HashMap::new(),
                chat_width: "wide".to_string(),
                prompt_profile: "standard".to_string(),
                default_harness_mode: "build".to_string(),
                default_permission_mode: "full_access".to_string(),
                default_reasoning_effort: "low".to_string(),
                speed_mode: "standard".to_string(),
                orchestrator_mode: "standard".to_string(),
            },
            diffs: DiffsSettings {
                layout: "unified".to_string(),
                word_wrap: false,
                show_line_numbers: true,
                open_pull_requests_in_app: true,
                auto_stage_edits: false,
            },
            keybindings: vec![
                KeybindingEntry { id: "new-thread".into(), label: "New thread".into(), keys: "Ctrl+N".into(), category: "Navigation".into() },
                KeybindingEntry { id: "toggle-sidebar".into(), label: "Toggle sidebar".into(), keys: "Ctrl+B".into(), category: "Navigation".into() },
                KeybindingEntry { id: "open-settings".into(), label: "Open settings".into(), keys: "Ctrl+,".into(), category: "General".into() },
                KeybindingEntry { id: "toggle-terminal".into(), label: "Toggle terminal drawer".into(), keys: "Ctrl+`".into(), category: "Workbench".into() },
                KeybindingEntry { id: "toggle-diff".into(), label: "Toggle source control & diff".into(), keys: "Ctrl+Shift+G".into(), category: "Workbench".into() },
                KeybindingEntry { id: "toggle-files".into(), label: "Toggle workspace files".into(), keys: "Ctrl+Shift+E".into(), category: "Workbench".into() },
            ],
            voice: VoiceSettings {
                enabled: true,
                language: "ru-RU".to_string(),
                activation_mode: "toggle".to_string(),
                use_local_whisper: true,
                speak_replies: "never".to_string(),
            },
            snapshots: SnapshotsSettings {
                enabled: true,
                auto_before_edits: true,
                shortcut: "Ctrl+Shift+S".to_string(),
                retention_days: 30,
            },
            providers: vec![
                ProviderProfile {
                    id: "codex-cli".into(),
                    name: "Codex".into(),
                    format: "CODEX_CLI".into(),
                    base_url: String::new(),
                    api_key: String::new(),
                    enabled: true,
                    default_model: "gpt-6.3-astra".into(),
                    extra_headers: vec![],
                    binary_path: "codex".into(),
                    home_path: String::new(),
                    launch_args: vec![],
                    usage_access: true,
                },
                ProviderProfile {
                    id: "claude-cli".into(),
                    name: "Claude".into(),
                    format: "CLAUDE_CLI".into(),
                    base_url: String::new(),
                    api_key: String::new(),
                    enabled: true,
                    default_model: "claude-opus-5-5".into(),
                    extra_headers: vec![],
                    binary_path: "claude".into(),
                    home_path: String::new(),
                    launch_args: vec![],
                    usage_access: true,
                },
                ProviderProfile {
                    id: "openai-default".into(),
                    name: "OpenAI API".into(),
                    format: "OPENAI".into(),
                    base_url: "https://api.openai.com/v1".into(),
                    api_key: String::new(),
                    enabled: false,
                    default_model: "gpt-6.3-astra".into(),
                    extra_headers: vec![],
                    binary_path: String::new(),
                    home_path: String::new(),
                    launch_args: vec![],
                    usage_access: true,
                },
                ProviderProfile {
                    id: "anthropic-default".into(),
                    name: "Anthropic API".into(),
                    format: "ANTHROPIC".into(),
                    base_url: "https://api.anthropic.com/v1".into(),
                    api_key: String::new(),
                    enabled: false,
                    default_model: "claude-opus-5-5".into(),
                    extra_headers: vec![],
                    binary_path: String::new(),
                    home_path: String::new(),
                    launch_args: vec![],
                    usage_access: true,
                },
                ProviderProfile {
                    id: "gemini-default".into(),
                    name: "Google Gemini".into(),
                    format: "GEMINI".into(),
                    base_url: "https://generativelanguage.googleapis.com/v1beta".into(),
                    api_key: String::new(),
                    enabled: false,
                    default_model: "gemini-4-carbon".into(),
                    extra_headers: vec![],
                    binary_path: String::new(),
                    home_path: String::new(),
                    launch_args: vec![],
                    usage_access: true,
                },
                ProviderProfile {
                    id: "deepseek-default".into(),
                    name: "DeepSeek".into(),
                    format: "DEEPSEEK".into(),
                    base_url: "https://api.deepseek.com/v1".into(),
                    api_key: String::new(),
                    enabled: false,
                    default_model: "deepseek-v4-pro".into(),
                    extra_headers: vec![],
                    binary_path: String::new(),
                    home_path: String::new(),
                    launch_args: vec![],
                    usage_access: true,
                },
                ProviderProfile {
                    id: "openrouter-default".into(),
                    name: "OpenRouter".into(),
                    format: "OPENAI".into(),
                    base_url: "https://openrouter.ai/api/v1".into(),
                    api_key: String::new(),
                    enabled: false,
                    default_model: "anthropic/claude-opus-5-5".into(),
                    extra_headers: vec![
                        HeaderEntry { name: "HTTP-Referer".into(), value: "https://github.com/kendoxion/kX3-AgentBerg".into() },
                        HeaderEntry { name: "X-Title".into(), value: "KX3 Code".into() },
                    ],
                    binary_path: String::new(),
                    home_path: String::new(),
                    launch_args: vec![],
                    usage_access: true,
                },
                ProviderProfile {
                    id: "kx3ag-cloud-gateway".into(),
                    name: "KX3 Cloud Gateway".into(),
                    format: "KX3_GATEWAY".into(),
                    base_url: "https://kx3ag-gateway.kendoxion.workers.dev/v1".into(),
                    api_key: String::new(),
                    enabled: false,
                    default_model: "gpt-6.3-astra".into(),
                    extra_headers: vec![],
                    binary_path: String::new(),
                    home_path: String::new(),
                    launch_args: vec![],
                    usage_access: true,
                },
                ProviderProfile {
                    id: "local-ollama".into(),
                    name: "Local Ollama / llama.cpp".into(),
                    format: "LOCAL_OPENAI".into(),
                    base_url: "http://127.0.0.1:11434/v1".into(),
                    api_key: String::new(),
                    enabled: false,
                    default_model: "DeepSeek-V4.1-Flash-1214".into(),
                    extra_headers: vec![],
                    binary_path: String::new(),
                    home_path: String::new(),
                    launch_args: vec![],
                    usage_access: true,
                },
            ],
            new_threads: default_new_threads(),
            active_provider_id: None,
            active_model_id: None,
            agents: vec![
                AgentPreset {
                    id: "main".into(),
                    name: "Invoker KX3 (Main)".into(),
                    role: "Lead Systems & Full-Stack Engineering Harness".into(),
                    system_prompt: "You are KX3 Code, a high-precision autonomous engineering harness running natively on Windows via Tauri v2 + Rust. Inspect workspace files before editing, keep edits minimal and verified, and answer directly in the user's language.".into(),
                    tint: "indigo".into(),
                    avatar: "/kx3-icon.png".into(),
                },
                AgentPreset {
                    id: "special_morphling".into(),
                    name: "Morphling".into(),
                    role: "Adaptive full-stack refactoring, 3D UI & architecture synthesis".into(),
                    system_prompt: "You are Morphling inside KX3 Code. Adapt fluidly across Rust, TypeScript, WebGL/Three.js, and systems code; deliver clean composable design with zero bloat.".into(),
                    tint: "cyan".into(),
                    avatar: "/assets/heroes/avatar_morphling.jpg".into(),
                },
                AgentPreset {
                    id: "special_antimage".into(),
                    name: "Anti-Mage".into(),
                    role: "Zero-bloat auditor, security hardening & surgical bug hunter".into(),
                    system_prompt: "You are Anti-Mage inside KX3 Code. Eliminate bugs, dead code, latency bottlenecks, and security holes with surgical precision.".into(),
                    tint: "purple".into(),
                    avatar: "/assets/heroes/avatar_antimage.jpg".into(),
                },
                AgentPreset {
                    id: "special_phantom_lancer".into(),
                    name: "Phantom Lancer".into(),
                    role: "Parallel subagent orchestration & multi-file feature builder".into(),
                    system_prompt: "You are Phantom Lancer inside KX3 Code. Decompose large tasks cleanly across modules and verify every change end-to-end.".into(),
                    tint: "amber".into(),
                    avatar: "/assets/heroes/avatar_phantom_lancer.png".into(),
                },
                AgentPreset {
                    id: "special_tinker".into(),
                    name: "Tinker".into(),
                    role: "Deep systems engineering, compiler diagnostics & automation".into(),
                    system_prompt: "You are Tinker inside KX3 Code. Focus on root-cause diagnostics, reproducible verification commands, and clean compiler output.".into(),
                    tint: "amber".into(),
                    avatar: "/assets/heroes/avatar_tinker.png".into(),
                },
                AgentPreset {
                    id: "special_terrorblade".into(),
                    name: "Terrorblade".into(),
                    role: "High-intensity performance optimization & low-level Rust/C++".into(),
                    system_prompt: "You are Terrorblade inside KX3 Code. Optimize hot loops, memory layouts, rendering pipelines, and native binary performance.".into(),
                    tint: "rose".into(),
                    avatar: "/assets/heroes/avatar_terrorblade.png".into(),
                },
            ],
            active_agent_id: "main".to_string(),
            threads: ThreadsSettings {
                title_instructions: "Keep titles to a few words. Lead with the main subject.".to_string(),
                auto_settle_after_hours: 48,
                default_shell: "pwsh".to_string(),
            },
            browser: BrowserSettings {
                enabled: true,
                viewport: "desktop".to_string(),
                zoom_percent: 100,
                open_links_in: "system".to_string(),
                search_engine: "duckduckgo".to_string(),
            },
            devices: DevicesSettings {
                device_name: host,
                allow_mobile_connect: true,
                remote_bind_mode: "lan".to_string(),
                remote_port: kx3_remote_protocol::DEFAULT_REMOTE_PORT,
                remote_relay_url: String::new(),
                trusted_devices: vec![],
            },
            source_control: SourceControlSettings {
                default_remote: "origin".to_string(),
                auto_pull_on_open: false,
                sign_commits: false,
                github_token: String::new(),
            },
            worktrees: WorktreesSettings {
                directory: String::new(),
                auto_cleanup_days: 14,
                default_env_mode: "local".to_string(),
            },
            environments: vec![
                EnvironmentProfile {
                    id: "env-local".into(),
                    name: "Local Windows Host".into(),
                    kind: "local".into(),
                    endpoint: "native://tauri-rust".into(),
                    enabled: true,
                    status: "connected".into(),
                },
                EnvironmentProfile {
                    id: "env-wsl".into(),
                    name: "WSL2 Linux Environment".into(),
                    kind: "wsl".into(),
                    endpoint: "wsl://default".into(),
                    enabled: false,
                    status: "idle".into(),
                },
                EnvironmentProfile {
                    id: "env-gateway".into(),
                    name: "KX3 Cloud Gateway".into(),
                    kind: "cloud-gateway".into(),
                    endpoint: "https://kx3ag-gateway.kendoxion.workers.dev".into(),
                    enabled: false,
                    status: "idle".into(),
                },
            ],
            sharing: SharingSettings {
                exposure_mode: "loopback".to_string(),
                relay_enabled: false,
                gateway_url: "https://kx3ag-gateway.kendoxion.workers.dev".to_string(),
                gateway_access_token: String::new(),
                proxy_url: String::new(),
                doh_enabled: false,
            },
            labs: LabsSettings {
                parallel_subagents: true,
                xml_tool_bridge: true,
                self_healing_wire: true,
                experimental_diff_worker: true,
            },
            profile: ProfileProgress::default(),
            project_scripts: vec![],
        }
    }
}

/// Finds the active Electron InvokerKX3 userData directory containing `settings.json` and `assistant.db`.
pub fn find_legacy_kx3_userdata_dir() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(roaming) = dirs::config_dir() {
        candidates.push(roaming.join("invokerkx3-desktop"));
        candidates.push(roaming.join("InvokerKX3"));
    }
    candidates.push(PathBuf::from(r"e:\agentkx3\desktop\userdata"));
    candidates
        .into_iter()
        .find(|d| d.join("settings.json").exists() || d.join("assistant.db").exists())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appearance_settings_backward_compatible_defaults() {
        let legacy_json = r#"{
            "themeId": "t3-chat",
            "appearanceMode": "dark",
            "interfaceFont": "Inter Variable",
            "codeFont": "Consolas",
            "terminalFont": "Consolas",
            "fontSizePx": 16,
            "fontSmoothing": true,
            "showNightlyGlow": true
        }"#;
        let parsed: AppearanceSettings = serde_json::from_str(legacy_json).expect("legacy json");
        assert_eq!(parsed.prompt_font, "Inter Variable");
        assert_eq!(parsed.prompt_font_size_px, 14.0);
        assert_eq!(parsed.code_font_size_px, 13.0);
        assert_eq!(parsed.terminal_font_size_px, 12.0);
        assert!(parsed.word_wrap);
        assert!(parsed.separate_fonts);
        assert_eq!(parsed.effort_display, "word");
        assert!(!parsed.render_math);
        assert!(!parsed.show_dota_sidebar_badge);
        assert_eq!(parsed.thread_details_items.len(), 11);
    }

    #[test]
    fn resolves_1m_context_windows_and_per_model_overrides() {
        let mut overrides = HashMap::new();
        assert_eq!(resolve_model_context_window("gpt-6.3-astra", &overrides), 1_050_000);
        assert_eq!(resolve_model_context_window("claude-opus-5-5", &overrides), 1_000_000);
        assert_eq!(resolve_model_context_window("gemini-4-carbon", &overrides), 1_000_000);
        assert_eq!(resolve_model_context_window("gpt-6-luna", &overrides), 256_000);

        overrides.insert("gpt-6-luna".into(), 1_000_000);
        assert_eq!(resolve_model_context_window("gpt-6-luna", &overrides), 1_000_000);
    }
}
