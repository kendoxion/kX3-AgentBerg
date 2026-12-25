use crate::error::AppResult;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelIconRequest {
    pub model_id: String,
    pub provider_format: Option<String>,
    pub base_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelIconResult {
    pub model_id: String,
    pub slug: String,
    pub data_url: Option<String>,
    pub source: String, // "cache" | "lobehub" | "simpleicons" | "favicon" | "none"
    pub cached: bool,
}

pub fn icon_cache_dir() -> PathBuf {
    let dir = dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("AgentKX3-Tauri")
        .join("model-icons");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

/// Maps any model ID / provider format / base URL to canonical vendor slugs
/// compatible with `@lobehub/icons-static-svg` and `simpleicons.org`.
pub fn infer_model_vendor_slug(
    model_id: &str,
    provider_format: Option<&str>,
    base_url: Option<&str>,
) -> (String, Vec<String>) {
    let raw = model_id.trim().to_lowercase();
    let mut candidates: Vec<String> = Vec::new();

    // 1. Check explicit `vendor/model` prefix first (e.g. OpenRouter: `moonshotai/kimi-k2`, `x-ai/grok-4`)
    let (prefix_part, model_part) = if let Some((left, right)) = raw.split_once('/') {
        (Some(left.trim()), right.trim())
    } else {
        (None, raw.as_str())
    };

    let mut push_uniq = |s: &str| {
        let clean: String = s
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
            .collect();
        if !clean.is_empty() && !candidates.iter().any(|x| x == &clean) {
            candidates.push(clean);
        }
    };

    // 2. Model family heuristics (ordered most-specific first)
    let checks: &[(&[&str], &[&str])] = &[
        (&["claude", "anthropic", "fable"], &["claude", "anthropic"]),
        (&["gpt-", "o1-", "o1", "o3-", "o3", "o4-", "chatgpt", "codex", "astra", "sol", "terra", "luna", "openai"], &["openai"]),
        (&["gemini"], &["gemini", "google"]),
        (&["gemma"], &["gemma", "google"]),
        (&["deepseek"], &["deepseek"]),
        (&["qwen", "qwq", "wanx", "tongyi"], &["qwen", "alibaba"]),
        (&["grok", "x-ai", "xai"], &["grok", "xai"]),
        (&["llama", "meta-llama"], &["meta", "ollama"]),
        (&["mistral", "mixtral", "codestral", "pixtral", "ministral", "devstral"], &["mistral"]),
        (&["kimi", "moonshot"], &["kimi", "moonshot"]),
        (&["glm", "chatglm", "zhipu", "zai"], &["zhipu", "chatglm"]),
        (&["minimax", "abab"], &["minimax"]),
        (&["command-r", "command-", "cohere", "aya"], &["cohere"]),
        (&["sonar", "perplexity", "pplx"], &["perplexity"]),
        (&["nemotron", "nvidia"], &["nvidia"]),
        (&["phi-", "phi3", "phi4", "wizardlm"], &["microsoft"]),
        (&["yi-", "01-ai", "01ai"], &["yi"]),
        (&["doubao", "seed-", "bytedance"], &["doubao", "bytedance"]),
        (&["step-", "stepfun"], &["stepfun"]),
        (&["baichuan"], &["baichuan"]),
        (&["internlm", "internvl"], &["internlm"]),
        (&["nova-", "titan-", "bedrock"], &["bedrock", "aws"]),
        (&["jamba", "ai21"], &["ai21"]),
        (&["reka"], &["reka"]),
        (&["flux", "bfl"], &["flux"]),
        (&["hunyuan", "tencent"], &["hunyuan", "tencent"]),
        (&["ernie", "wenxin", "baidu"], &["wenxin", "baidu"]),
        (&["spark", "xfyun"], &["spark"]),
        (&["xiaomi", "mimo"], &["xiaomi"]),
        (&["groq"], &["groq"]),
        (&["openrouter"], &["openrouter"]),
        (&["together"], &["together"]),
        (&["fireworks"], &["fireworks"]),
        (&["huggingface", "hf-"], &["huggingface"]),
        (&["ollama"], &["ollama"]),
    ];

    for (needles, slugs) in checks {
        if needles.iter().any(|n| model_part.contains(n) || raw.contains(n)) {
            for s in *slugs {
                push_uniq(s);
            }
            break;
        }
    }

    if let Some(pref) = prefix_part {
        let normalized_pref = match pref {
            "x-ai" => "xai",
            "meta-llama" => "meta",
            "moonshotai" => "moonshot",
            "z-ai" | "thudm" => "zhipu",
            "01-ai" => "yi",
            "mistralai" => "mistral",
            "nousresearch" => "nousresearch",
            "google" => "gemini",
            "amazon" => "aws",
            other => other,
        };
        push_uniq(normalized_pref);
    }

    // 3. Fallback to provider format / base_url host
    if let Some(fmt) = provider_format {
        match fmt.to_uppercase().as_str() {
            "CODEX_CLI" | "OPENAI" | "OPENAI_RESPONSES" => push_uniq("openai"),
            "CLAUDE_CLI" | "ANTHROPIC" => {
                push_uniq("claude");
                push_uniq("anthropic");
            }
            "GEMINI" => push_uniq("gemini"),
            "DEEPSEEK" => push_uniq("deepseek"),
            "PERPLEXITY" => push_uniq("perplexity"),
            "LOCAL_OPENAI" => push_uniq("ollama"),
            _ => {}
        }
    }

    if let Some(url) = base_url {
        let u = url.to_lowercase();
        if u.contains("openrouter.ai") {
            push_uniq("openrouter");
        } else if u.contains("groq.com") {
            push_uniq("groq");
        } else if u.contains("together.xyz") {
            push_uniq("together");
        } else if u.contains("fireworks.ai") {
            push_uniq("fireworks");
        } else if u.contains("moonshot.") {
            push_uniq("moonshot");
        } else if u.contains("bigmodel.cn") || u.contains("z.ai") {
            push_uniq("zhipu");
        } else if u.contains("x.ai") {
            push_uniq("xai");
        } else if u.contains("mistral.ai") {
            push_uniq("mistral");
        } else if u.contains("11434") || u.contains("ollama") {
            push_uniq("ollama");
        }
    }

    drop(push_uniq);
    if candidates.is_empty() {
        let fallback_tok: String = model_part
            .split(|c: char| !c.is_ascii_alphanumeric())
            .find(|t| t.len() >= 2)
            .unwrap_or("model")
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
            .collect();
        if !fallback_tok.is_empty() {
            candidates.push(fallback_tok);
        } else {
            candidates.push("model".to_string());
        }
    }

    let primary = candidates[0].clone();
    (primary, candidates)
}

/// Validates downloaded icon payload by magic bytes / SVG XML tag (rejects HTML error pages).
pub fn detect_valid_icon_mime(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.len() < 16 || bytes.len() > 1_500_000 {
        return None;
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some(("image/png", "png"));
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(("image/webp", "webp"));
    }
    if bytes.starts_with(&[0x00, 0x00, 0x01, 0x00]) {
        return Some(("image/x-icon", "ico"));
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some(("image/jpeg", "jpg"));
    }
    if let Ok(text) = std::str::from_utf8(bytes) {
        let head = text.trim_start_matches('\u{feff}').trim_start();
        let low_head: String = head.chars().take(512).collect::<String>().to_lowercase();
        if (low_head.starts_with("<svg") || (low_head.starts_with("<?xml") && low_head.contains("<svg")))
            && !low_head.contains("<html")
            && !low_head.contains("<!doctype html")
        {
            return Some(("image/svg+xml", "svg"));
        }
    }
    None
}

fn read_cached_icon(cache_dir: &Path, slug: &str) -> Option<(String, String)> {
    for (ext, mime) in [
        ("svg", "image/svg+xml"),
        ("png", "image/png"),
        ("webp", "image/webp"),
        ("ico", "image/x-icon"),
        ("jpg", "image/jpeg"),
    ] {
        let p = cache_dir.join(format!("{slug}.{ext}"));
        if let Ok(bytes) = std::fs::read(&p) {
            if !bytes.is_empty() {
                let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                return Some((format!("data:{mime};base64,{b64}"), "cache".to_string()));
            }
        }
    }
    None
}

fn is_negatively_cached(cache_dir: &Path, slug: &str) -> bool {
    let miss_path = cache_dir.join(format!("{slug}.miss"));
    if let Ok(meta) = std::fs::metadata(&miss_path) {
        if let Ok(modified) = meta.modified() {
            let age = SystemTime::now()
                .duration_since(modified)
                .unwrap_or(Duration::from_secs(999_999));
            return age < Duration::from_secs(24 * 3600);
        }
    }
    false
}

fn write_negative_cache(cache_dir: &Path, slug: &str) {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let _ = std::fs::write(cache_dir.join(format!("{slug}.miss")), ts.to_string());
}

fn extract_domain_favicon_url(base_url: Option<&str>) -> Option<String> {
    let raw = base_url?.trim();
    if raw.is_empty() || raw.contains("localhost") || raw.contains("127.0.0.1") {
        return None;
    }
    let rest = raw
        .strip_prefix("https://")
        .or_else(|| raw.strip_prefix("http://"))?;
    let host = rest.split('/').next()?.split(':').next()?.trim();
    if host.is_empty() || !host.contains('.') {
        return None;
    }
    // Strip common `api.` subdomain for brand favicon lookup
    let root_host = host.strip_prefix("api.").unwrap_or(host);
    Some(format!("https://{root_host}/favicon.ico"))
}

pub async fn resolve_model_icon_in_dir(
    cache_dir: &Path,
    req: &ModelIconRequest,
) -> ModelIconResult {
    let _ = std::fs::create_dir_all(cache_dir);
    let (primary_slug, slugs) = infer_model_vendor_slug(
        &req.model_id,
        req.provider_format.as_deref(),
        req.base_url.as_deref(),
    );

    // 1. Check disk cache across candidate slugs
    for s in &slugs {
        if let Some((data_url, source)) = read_cached_icon(cache_dir, s) {
            return ModelIconResult {
                model_id: req.model_id.clone(),
                slug: s.clone(),
                data_url: Some(data_url),
                source,
                cached: true,
            };
        }
    }

    if is_negatively_cached(cache_dir, &primary_slug) {
        return ModelIconResult {
            model_id: req.model_id.clone(),
            slug: primary_slug,
            data_url: None,
            source: "none".into(),
            cached: true,
        };
    }

    // 2. Live online icon auto-search chain with strict 4s timeout
    let Ok(client) = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(4))
        .user_agent("KX3-Code/22.0")
        .build()
    else {
        return ModelIconResult {
            model_id: req.model_id.clone(),
            slug: primary_slug,
            data_url: None,
            source: "none".into(),
            cached: false,
        };
    };

    let mut urls: Vec<(String, String, &'static str)> = Vec::new();
    for s in slugs.iter().take(2) {
        urls.push((
            s.clone(),
            format!("https://unpkg.com/@lobehub/icons-static-svg@latest/icons/{s}-color.svg"),
            "lobehub",
        ));
        urls.push((
            s.clone(),
            format!("https://unpkg.com/@lobehub/icons-static-svg@latest/icons/{s}.svg"),
            "lobehub",
        ));
        urls.push((
            s.clone(),
            format!("https://cdn.simpleicons.org/{s}/ffffff"),
            "simpleicons",
        ));
    }
    if let Some(fav) = extract_domain_favicon_url(req.base_url.as_deref()) {
        urls.push((primary_slug.clone(), fav, "favicon"));
    }

    for (slug, url, source) in urls {
        if let Ok(resp) = client.get(&url).send().await {
            if resp.status().is_success() {
                if let Ok(bytes) = resp.bytes().await {
                    if let Some((mime, ext)) = detect_valid_icon_mime(&bytes) {
                        let cache_file = cache_dir.join(format!("{slug}.{ext}"));
                        let _ = std::fs::write(&cache_file, &bytes);
                        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                        return ModelIconResult {
                            model_id: req.model_id.clone(),
                            slug,
                            data_url: Some(format!("data:{mime};base64,{b64}")),
                            source: source.to_string(),
                            cached: false,
                        };
                    }
                }
            }
        }
    }

    write_negative_cache(cache_dir, &primary_slug);
    ModelIconResult {
        model_id: req.model_id.clone(),
        slug: primary_slug,
        data_url: None,
        source: "none".into(),
        cached: false,
    }
}

pub async fn resolve_model_icon(req: &ModelIconRequest) -> ModelIconResult {
    resolve_model_icon_in_dir(&icon_cache_dir(), req).await
}

pub fn clear_icon_cache() -> AppResult<usize> {
    let dir = icon_cache_dir();
    let mut removed = 0usize;
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            if entry.path().is_file() && std::fs::remove_file(entry.path()).is_ok() {
                removed += 1;
            }
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn infers_vendor_slugs_across_model_families() {
        assert_eq!(infer_model_vendor_slug("gpt-6.3-astra", None, None).0, "openai");
        assert_eq!(infer_model_vendor_slug("claude-opus-5-5", None, None).0, "claude");
        assert_eq!(infer_model_vendor_slug("moonshotai/kimi-k2-thinking", None, None).0, "kimi");
        assert_eq!(infer_model_vendor_slug("z-ai/glm-5-plus", None, None).0, "zhipu");
        assert_eq!(infer_model_vendor_slug("x-ai/grok-4", None, None).0, "grok");
        assert_eq!(infer_model_vendor_slug("nvidia/llama-3.3-nemotron", None, None).0, "meta");
        assert_eq!(infer_model_vendor_slug("nvidia/nemotron-4-340b", None, None).0, "nvidia");
        assert_eq!(infer_model_vendor_slug("qwen/qwen3-coder-480b", None, None).0, "qwen");
        assert_eq!(
            infer_model_vendor_slug("custom-local-7b", Some("LOCAL_OPENAI"), Some("http://127.0.0.1:11434/v1")).0,
            "ollama"
        );
    }

    #[tokio::test]
    async fn validates_magic_bytes_and_reads_disk_cache() {
        let valid_svg = b"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><circle cx=\"12\" cy=\"12\" r=\"10\"/></svg>";
        assert_eq!(detect_valid_icon_mime(valid_svg), Some(("image/svg+xml", "svg")));
        assert_eq!(detect_valid_icon_mime(b"<!DOCTYPE html><html>404</html>"), None);

        let tmp = std::env::temp_dir().join(format!("kx3_icon_cache_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(tmp.join("kimi.svg"), valid_svg).unwrap();

        let res = resolve_model_icon_in_dir(
            &tmp,
            &ModelIconRequest {
                model_id: "moonshotai/kimi-k2".into(),
                provider_format: Some("OPENAI".into()),
                base_url: Some("https://openrouter.ai/api/v1".into()),
            },
        )
        .await;
        assert!(res.cached);
        assert_eq!(res.slug, "kimi");
        assert_eq!(res.source, "cache");
        assert!(res
            .data_url
            .as_deref()
            .unwrap_or("")
            .starts_with("data:image/svg+xml;base64,"));

        let _ = std::fs::remove_dir_all(tmp);
    }
}
