package com.kendoxion.kx3ag.tools.multitool

import com.kendoxion.kx3ag.artifacts.ArtifactStore
import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.net.HttpClientProvider
import com.kendoxion.kx3ag.tools.SecretRedactor
import com.kendoxion.kx3ag.tools.Tool
import com.kendoxion.kx3ag.tools.ToolContext
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.requireString
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import okhttp3.Request

/**
 * Saves an interactive HTML/CSS/JS/SVG artifact so the user can preview and interact with it
 * live inside InvokerKX3's Web Artifacts Sandbox.
 */
class RenderArtifactTool(
    private val store: ArtifactStore,
) : Tool {
    override val defaultPermission = ToolPermission.AUTO

    override val spec = ToolSpec(
        name = NAME,
        description = "Create a live interactive HTML/CSS/JS/SVG web artifact (dashboard, app, calculator, diagram, game) viewable directly in InvokerKX3's sandboxed WebView.",
        parameters = objectSchema(required = listOf("title", "html")) {
            stringProperty("title", "Short title for the artifact")
            stringProperty("html", "Complete HTML/CSS/JS or SVG markup to render in the sandbox")
            stringProperty("kind", "Optional type: html, svg, dashboard, app (default html)")
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome =
        execute(arguments, settings, ToolContext(""))

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings, context: ToolContext): ToolOutcome {
        val title = arguments.requireString("title")
        val html = arguments.requireString("html")
        val kind = arguments.optionalString("kind") ?: "html"
        val saved = store.save(title = title, html = html, kind = kind, chatId = context.chatId)
        return ToolOutcome(
            "Saved live web artifact '${saved.title}' (id=${saved.id}, ${saved.html.length} chars). " +
                "User can open it interactively in Multitool -> Artifacts & Browser.",
        )
    }

    companion object {
        const val NAME = "render_artifact"
    }
}

/**
 * Embedded Agent Browser tool: inspects live websites and localhost workspace dev servers,
 * extracts title/links/text, and loads URLs directly into InvokerKX3's interactive WebView browser.
 */
class AgentBrowserTool(
    private val httpClients: HttpClientProvider,
    private val artifactStore: ArtifactStore,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) : Tool {
    override val defaultPermission = ToolPermission.AUTO

    override val spec = ToolSpec(
        name = NAME,
        description = "Open and inspect a web page or local dev server (including http://127.0.0.1:PORT / localhost), extract title, links, and text, and stage it for live preview in the built-in Browser.",
        parameters = objectSchema(required = listOf("url")) {
            stringProperty("url", "Full http:// or https:// URL to open and inspect")
            stringProperty("action", "Optional: inspect (default) or stage_only")
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val rawUrl = arguments.requireString("url")
        val url = if (rawUrl.startsWith("http://", ignoreCase = true) || rawUrl.startsWith("https://", ignoreCase = true)) {
            rawUrl
        } else {
            "https://$rawUrl"
        }
        val action = arguments.optionalString("action")?.lowercase() ?: "inspect"
        artifactStore.setBrowserUrl(url)
        if (action == "stage_only") {
            return@withContext ToolOutcome("Loaded $url into InvokerKX3 Embedded Browser.")
        }
        val redact = isRedactionEnabled()
        try {
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", "InvokerKX3-Browser/10.0 (Android; Mobile)")
                .get()
                .build()
            httpClients.current().newCall(req).execute().use { resp ->
                val body = resp.body.string().take(120_000)
                val title = TITLE_REGEX.find(body)?.groupValues?.getOrNull(1)?.trim().orEmpty()
                val links = LINK_REGEX.findAll(body)
                    .map { it.groupValues[1].trim() }
                    .filter { it.isNotBlank() && !it.startsWith("javascript:", ignoreCase = true) }
                    .distinct()
                    .take(15)
                    .toList()
                val visibleText = body
                    .replace(SCRIPT_STYLE_REGEX, " ")
                    .replace(TAG_REGEX, " ")
                    .replace(WHITESPACE_REGEX, " ")
                    .trim()
                    .take(5000)
                val out = buildString {
                    appendLine("HTTP ${resp.code} — $url")
                    if (title.isNotEmpty()) appendLine("Title: $title")
                    if (links.isNotEmpty()) {
                        appendLine("Links (${links.size}):")
                        links.forEach { appendLine("  - $it") }
                    }
                    appendLine("---")
                    append(visibleText.ifBlank { "(empty body or client-rendered SPA — open in Multitool -> Embedded Browser for live JS rendering)" })
                }
                ToolOutcome(SecretRedactor.redact(out, redact))
            }
        } catch (e: Exception) {
            ToolOutcome.error("web_browser failed for $url: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    companion object {
        const val NAME = "web_browser"
        private val TITLE_REGEX = Regex("""<title[^>]*>(.*?)</title>""", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))
        private val LINK_REGEX = Regex("""href=["']([^"']+)["']""", RegexOption.IGNORE_CASE)
        private val SCRIPT_STYLE_REGEX = Regex("""<(script|style|noscript)[^>]*>.*?</\1>""", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))
        private val TAG_REGEX = Regex("""<[^>]+>""")
        private val WHITESPACE_REGEX = Regex("""\s+""")
    }
}
