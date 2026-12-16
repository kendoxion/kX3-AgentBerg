import type { McpServerConfig } from "../types/settings";

export type McpPluginCategory = "ALL" | "MEDIA" | "DEV" | "SEARCH" | "DOCS" | "PRODUCTIVITY" | "CLOUD";
export type McpAuthKind = "FREE_NO_AUTH" | "BEARER_TOKEN" | "OAUTH";

export interface McpPluginEntry {
  id: string;
  name: string;
  url: string;
  category: Exclude<McpPluginCategory, "ALL">;
  auth: McpAuthKind;
  summaryEn: string;
  summaryRu: string;
  tags: string[];
}

export const MCP_PLUGIN_CATALOG: McpPluginEntry[] = [
  {
    id: "higgsfield",
    name: "Higgsfield AI",
    url: "https://mcp.higgsfield.ai/mcp",
    category: "MEDIA",
    auth: "OAUTH",
    summaryEn: "Generate cinematic images & videos (Soul, Seedance, Kling, Wan), consistent characters, and manage Higgsfield jobs via OAuth 2.1.",
    summaryRu: "Генерация изображений и видео (Soul, Seedance, Kling, Wan), персонажи и управление задачами Higgsfield через OAuth 2.1.",
    tags: ["higgsfield", "image", "video", "media", "soul", "kling", "seedance", "wan", "oauth"],
  },
  {
    id: "context7",
    name: "Context7 Docs",
    url: "https://mcp.context7.com/mcp",
    category: "DOCS",
    auth: "FREE_NO_AUTH",
    summaryEn: "Live version-accurate docs and code snippets for any library or SDK.",
    summaryRu: "Актуальная документация и примеры кода для любых библиотек и SDK.",
    tags: ["docs", "code", "kotlin", "react", "free"],
  },
  {
    id: "deepwiki",
    name: "DeepWiki",
    url: "https://mcp.deepwiki.com/mcp",
    category: "DOCS",
    auth: "FREE_NO_AUTH",
    summaryEn: "Explore architecture and ask questions across any public GitHub repository.",
    summaryRu: "Изучение архитектуры и вопросы по любому публичному репозиторию GitHub.",
    tags: ["github", "wiki", "repo", "architecture", "free"],
  },
  {
    id: "cloudflare_docs",
    name: "Cloudflare Docs",
    url: "https://docs.mcp.cloudflare.com/mcp",
    category: "CLOUD",
    auth: "FREE_NO_AUTH",
    summaryEn: "Official Cloudflare Workers, D1, KV, R2, and Wrangler documentation.",
    summaryRu: "Официальная документация Cloudflare Workers, D1, KV, R2 и Wrangler.",
    tags: ["cloudflare", "workers", "d1", "kv", "free"],
  },
  {
    id: "web_fetch",
    name: "Fetch Web Reader",
    url: "https://remote.mcpservers.org/fetch/mcp",
    category: "SEARCH",
    auth: "FREE_NO_AUTH",
    summaryEn: "Fetch web pages cleanly as structured Markdown for deep reading.",
    summaryRu: "Загрузка веб-страниц в чистом Markdown для анализа без лишнего шума.",
    tags: ["web", "fetch", "markdown", "scraper", "free"],
  },
  {
    id: "sequential_thinking",
    name: "Sequential Thinking",
    url: "https://remote.mcpservers.org/sequentialthinking/mcp",
    category: "DOCS",
    auth: "FREE_NO_AUTH",
    summaryEn: "Dynamic reflective multi-step reasoning tool for hard tasks.",
    summaryRu: "Пошаговое структурированное рассуждение для сложных задач и отладки.",
    tags: ["reasoning", "planning", "thinking", "free"],
  },
  {
    id: "github",
    name: "GitHub MCP",
    url: "https://api.githubcopilot.com/mcp/",
    category: "DEV",
    auth: "BEARER_TOKEN",
    summaryEn: "Search code, create issues, inspect pull requests, and trigger workflows.",
    summaryRu: "Поиск кода, issues, pull request и управление репозиториями GitHub.",
    tags: ["git", "github", "pr", "issues", "code"],
  },
  {
    id: "cloudflare_bindings",
    name: "Cloudflare Workers Control",
    url: "https://bindings.mcp.cloudflare.com/mcp",
    category: "CLOUD",
    auth: "OAUTH",
    summaryEn: "Inspect and manage Cloudflare Workers, KV namespaces, D1 databases, and R2.",
    summaryRu: "Управление Cloudflare Workers, базами D1, KV и R2 прямо из чата.",
    tags: ["cloudflare", "deploy", "d1", "kv", "backend"],
  },
  {
    id: "exa",
    name: "Exa Neural Search",
    url: "https://mcp.exa.ai/mcp",
    category: "SEARCH",
    auth: "BEARER_TOKEN",
    summaryEn: "High-signal semantic web, research paper, and developer search.",
    summaryRu: "Семантический веб-поиск по статьям, документации и свежим источникам.",
    tags: ["search", "web", "research", "ai"],
  },
  {
    id: "tavily",
    name: "Tavily Search",
    url: "https://mcp.tavily.com/mcp/",
    category: "SEARCH",
    auth: "BEARER_TOKEN",
    summaryEn: "Fast real-time web search and structured content extraction for AI agents.",
    summaryRu: "Быстрый поиск в реальном времени и извлечение контента для агентов.",
    tags: ["search", "web", "news", "extract"],
  },
  {
    id: "firecrawl",
    name: "Firecrawl",
    url: "https://mcp.firecrawl.dev/v2/mcp",
    category: "SEARCH",
    auth: "BEARER_TOKEN",
    summaryEn: "Crawl entire websites, extract structured JSON, and parse JS-rendered pages (auto-uses Firecrawl CLI auth).",
    summaryRu: "Краулинг сайтов, парсинг JS-страниц и извлечение JSON (автоматически подхватывает авторизацию Firecrawl CLI).",
    tags: ["crawl", "scrape", "web", "json", "firecrawl"],
  },
  {
    id: "linear",
    name: "Linear",
    url: "https://mcp.linear.app/mcp",
    category: "PRODUCTIVITY",
    auth: "OAUTH",
    summaryEn: "Track issues, project roadmaps, sprints, and comments via OAuth.",
    summaryRu: "Задачи, спринты, дорожные карты и комментарии в Linear через OAuth.",
    tags: ["tasks", "tracker", "issues", "team"],
  },
  {
    id: "notion",
    name: "Notion",
    url: "https://mcp.notion.com/mcp",
    category: "PRODUCTIVITY",
    auth: "OAUTH",
    summaryEn: "Search, read, and create Notion pages and databases seamlessly.",
    summaryRu: "Поиск, чтение и создание страниц и баз данных Notion прямо из чата.",
    tags: ["notes", "wiki", "docs", "productivity"],
  },
  {
    id: "supabase",
    name: "Supabase",
    url: "https://mcp.supabase.com/mcp",
    category: "CLOUD",
    auth: "OAUTH",
    summaryEn: "Query Postgres databases, inspect logs, and manage Edge Functions.",
    summaryRu: "SQL-запросы к Postgres, логи и управление Edge Functions в Supabase.",
    tags: ["postgres", "sql", "database", "backend"],
  },
  {
    id: "sentry",
    name: "Sentry",
    url: "https://mcp.sentry.dev/mcp",
    category: "DEV",
    auth: "OAUTH",
    summaryEn: "Inspect live production crash reports, stack traces, and release regressions.",
    summaryRu: "Анализ продакшн-крашей, стектрейсов и регрессий релизов в Sentry.",
    tags: ["errors", "crashes", "debug", "monitoring"],
  },
];

export function filterMcpCatalog(
  query: string,
  category: McpPluginCategory = "ALL",
  freeOnly = false,
): McpPluginEntry[] {
  const q = query.trim().toLowerCase();
  return MCP_PLUGIN_CATALOG.filter((entry) => {
    if (category !== "ALL" && entry.category !== category) return false;
    if (freeOnly && entry.auth !== "FREE_NO_AUTH") return false;
    if (!q) return true;
    return (
      entry.name.toLowerCase().includes(q) ||
      entry.summaryEn.toLowerCase().includes(q) ||
      entry.summaryRu.toLowerCase().includes(q) ||
      entry.url.toLowerCase().includes(q) ||
      entry.tags.some((t) => t.includes(q))
    );
  });
}

export function catalogEntryToServerConfig(entry: McpPluginEntry): McpServerConfig {
  return {
    id: `plugin_${entry.id}_${Math.random().toString(36).slice(2, 10)}`,
    name: entry.name,
    transport: "streamable_http",
    url: entry.url,
    apiKey: "",
    headers: [],
    enabled: true,
  };
}
