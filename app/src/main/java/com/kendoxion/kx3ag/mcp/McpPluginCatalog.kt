package com.kendoxion.kx3ag.mcp

import androidx.annotation.StringRes
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.McpServer
import java.util.UUID

enum class McpPluginCategory(@StringRes val labelRes: Int) {
    ALL(R.string.mcp_cat_all),
    DEV(R.string.mcp_cat_dev),
    SEARCH(R.string.mcp_cat_search),
    DOCS(R.string.mcp_cat_docs),
    PRODUCTIVITY(R.string.mcp_cat_productivity),
    CLOUD(R.string.mcp_cat_cloud),
}

enum class McpAuthKind(@StringRes val labelRes: Int) {
    FREE_NO_AUTH(R.string.mcp_auth_free),
    BEARER_TOKEN(R.string.mcp_auth_token),
    OAUTH(R.string.mcp_auth_oauth),
}

data class McpPluginEntry(
    val id: String,
    val name: String,
    val url: String,
    val category: McpPluginCategory,
    val auth: McpAuthKind,
    val summaryEn: String,
    val summaryRu: String,
    val tags: List<String>,
) {
    fun summary(isRussian: Boolean): String = if (isRussian) summaryRu else summaryEn

    fun toMcpServer(): McpServer = McpServer(
        id = "plugin_${id}_${UUID.randomUUID().toString().take(8)}",
        name = name,
        url = url,
        enabled = true,
    )
}

object McpPluginCatalog {
    val entries: List<McpPluginEntry> = listOf(
        McpPluginEntry(
            id = "context7",
            name = "Context7 Docs",
            url = "https://mcp.context7.com/mcp",
            category = McpPluginCategory.DOCS,
            auth = McpAuthKind.FREE_NO_AUTH,
            summaryEn = "Live version-accurate docs and code snippets for any library or SDK.",
            summaryRu = "Актуальная документация и примеры кода для любых библиотек и SDK.",
            tags = listOf("docs", "code", "kotlin", "react", "free"),
        ),
        McpPluginEntry(
            id = "deepwiki",
            name = "DeepWiki",
            url = "https://mcp.deepwiki.com/mcp",
            category = McpPluginCategory.DOCS,
            auth = McpAuthKind.FREE_NO_AUTH,
            summaryEn = "Explore architecture and ask questions across any public GitHub repository.",
            summaryRu = "Изучение архитектуры и вопросы по любому публичному репозиторию GitHub.",
            tags = listOf("github", "wiki", "repo", "architecture", "free"),
        ),
        McpPluginEntry(
            id = "cloudflare_docs",
            name = "Cloudflare Docs",
            url = "https://docs.mcp.cloudflare.com/mcp",
            category = McpPluginCategory.CLOUD,
            auth = McpAuthKind.FREE_NO_AUTH,
            summaryEn = "Official Cloudflare Workers, D1, KV, R2, and Wrangler documentation.",
            summaryRu = "Официальная документация Cloudflare Workers, D1, KV, R2 и Wrangler.",
            tags = listOf("cloudflare", "workers", "d1", "kv", "free"),
        ),
        McpPluginEntry(
            id = "web_fetch",
            name = "Fetch Web Reader",
            url = "https://remote.mcpservers.org/fetch/mcp",
            category = McpPluginCategory.SEARCH,
            auth = McpAuthKind.FREE_NO_AUTH,
            summaryEn = "Fetch web pages cleanly as structured Markdown for deep reading.",
            summaryRu = "Загрузка веб-страниц в чистом Markdown для анализа без лишнего шума.",
            tags = listOf("web", "fetch", "markdown", "scraper", "free"),
        ),
        McpPluginEntry(
            id = "sequential_thinking",
            name = "Sequential Thinking",
            url = "https://remote.mcpservers.org/sequentialthinking/mcp",
            category = McpPluginCategory.DOCS,
            auth = McpAuthKind.FREE_NO_AUTH,
            summaryEn = "Dynamic reflective multi-step reasoning tool for hard tasks.",
            summaryRu = "Пошаговое структурированное рассуждение для сложных задач и отладки.",
            tags = listOf("reasoning", "planning", "thinking", "free"),
        ),
        McpPluginEntry(
            id = "github",
            name = "GitHub MCP",
            url = "https://api.githubcopilot.com/mcp/",
            category = McpPluginCategory.DEV,
            auth = McpAuthKind.BEARER_TOKEN,
            summaryEn = "Search code, create issues, inspect pull requests, and trigger workflows.",
            summaryRu = "Поиск кода, issues, pull request и управление репозиториями GitHub.",
            tags = listOf("git", "github", "pr", "issues", "code"),
        ),
        McpPluginEntry(
            id = "cloudflare_bindings",
            name = "Cloudflare Workers Control",
            url = "https://bindings.mcp.cloudflare.com/mcp",
            category = McpPluginCategory.CLOUD,
            auth = McpAuthKind.OAUTH,
            summaryEn = "Inspect and manage Cloudflare Workers, KV namespaces, D1 databases, and R2.",
            summaryRu = "Управление Cloudflare Workers, базами D1, KV и R2 прямо из чата.",
            tags = listOf("cloudflare", "deploy", "d1", "kv", "backend"),
        ),
        McpPluginEntry(
            id = "exa",
            name = "Exa Neural Search",
            url = "https://mcp.exa.ai/mcp",
            category = McpPluginCategory.SEARCH,
            auth = McpAuthKind.BEARER_TOKEN,
            summaryEn = "High-signal semantic web, research paper, and developer search.",
            summaryRu = "Семантический веб-поиск по статьям, документации и свежим источникам.",
            tags = listOf("search", "web", "research", "ai"),
        ),
        McpPluginEntry(
            id = "tavily",
            name = "Tavily Search",
            url = "https://mcp.tavily.com/mcp/",
            category = McpPluginCategory.SEARCH,
            auth = McpAuthKind.BEARER_TOKEN,
            summaryEn = "Fast real-time web search and structured content extraction for AI agents.",
            summaryRu = "Быстрый поиск в реальном времени и извлечение контента для агентов.",
            tags = listOf("search", "web", "news", "extract"),
        ),
        McpPluginEntry(
            id = "firecrawl",
            name = "Firecrawl",
            url = "https://mcp.firecrawl.dev/mcp",
            category = McpPluginCategory.SEARCH,
            auth = McpAuthKind.BEARER_TOKEN,
            summaryEn = "Crawl entire websites, extract structured JSON, and parse JS-rendered pages.",
            summaryRu = "Краулинг сайтов, парсинг JS-страниц и извлечение данных в JSON.",
            tags = listOf("crawl", "scrape", "web", "json"),
        ),
        McpPluginEntry(
            id = "linear",
            name = "Linear",
            url = "https://mcp.linear.app/mcp",
            category = McpPluginCategory.PRODUCTIVITY,
            auth = McpAuthKind.OAUTH,
            summaryEn = "Track issues, project roadmaps, sprints, and comments via OAuth.",
            summaryRu = "Задачи, спринты, дорожные карты и комментарии в Linear через OAuth.",
            tags = listOf("tasks", "tracker", "issues", "team"),
        ),
        McpPluginEntry(
            id = "notion",
            name = "Notion",
            url = "https://mcp.notion.com/mcp",
            category = McpPluginCategory.PRODUCTIVITY,
            auth = McpAuthKind.OAUTH,
            summaryEn = "Search, read, and create Notion pages and databases seamlessly.",
            summaryRu = "Поиск, чтение и создание страниц и баз данных Notion прямо из чата.",
            tags = listOf("notes", "wiki", "docs", "productivity"),
        ),
        McpPluginEntry(
            id = "supabase",
            name = "Supabase",
            url = "https://mcp.supabase.com/mcp",
            category = McpPluginCategory.CLOUD,
            auth = McpAuthKind.OAUTH,
            summaryEn = "Query Postgres databases, inspect logs, and manage Edge Functions.",
            summaryRu = "SQL-запросы к Postgres, логи и управление Edge Functions в Supabase.",
            tags = listOf("postgres", "sql", "database", "backend"),
        ),
        McpPluginEntry(
            id = "sentry",
            name = "Sentry",
            url = "https://mcp.sentry.dev/mcp",
            category = McpPluginCategory.DEV,
            auth = McpAuthKind.OAUTH,
            summaryEn = "Inspect live production crash reports, stack traces, and release regressions.",
            summaryRu = "Анализ продакшн-крашей, стектрейсов и регрессий релизов в Sentry.",
            tags = listOf("errors", "crashes", "debug", "monitoring"),
        ),
    )

    fun filter(
        query: String,
        category: McpPluginCategory = McpPluginCategory.ALL,
        freeOnly: Boolean = false,
    ): List<McpPluginEntry> {
        val q = query.trim().lowercase()
        return entries.filter { entry ->
            val catOk = category == McpPluginCategory.ALL || entry.category == category
            val authOk = !freeOnly || entry.auth == McpAuthKind.FREE_NO_AUTH
            val textOk = q.isEmpty() ||
                entry.name.lowercase().contains(q) ||
                entry.summaryEn.lowercase().contains(q) ||
                entry.summaryRu.lowercase().contains(q) ||
                entry.url.lowercase().contains(q) ||
                entry.tags.any { it.contains(q) }
            catOk && authOk && textOk
        }
    }
}
