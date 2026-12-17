package com.kendoxion.kx3ag.artifacts

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.util.UUID

@Serializable
data class WebArtifact(
    val id: String = "",
    val title: String = "Untitled Artifact",
    val kind: String = "html",
    val html: String = "",
    val createdAtMs: Long = 0L,
    val chatId: String = "",
)

@Serializable
private data class ArtifactIndex(
    val items: List<WebArtifact> = emptyList(),
)

/**
 * Persists interactive HTML/CSS/JS/SVG artifacts created by the agent or user
 * and prepares safe sandboxed HTML documents for live WebView rendering.
 */
class ArtifactStore(private val directory: File) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val indexFile = File(directory, "index.json")

    private val _artifacts = MutableStateFlow<List<WebArtifact>>(emptyList())
    val artifacts: StateFlow<List<WebArtifact>> = _artifacts.asStateFlow()

    private val _activeBrowserUrl = MutableStateFlow("https://example.com")
    val activeBrowserUrl: StateFlow<String> = _activeBrowserUrl.asStateFlow()

    init {
        directory.mkdirs()
        _artifacts.value = runCatching {
            if (!indexFile.exists()) emptyList()
            else json.decodeFromString(ArtifactIndex.serializer(), indexFile.readText()).items
        }.getOrDefault(emptyList())
    }

    fun save(title: String, html: String, kind: String = "html", chatId: String = ""): WebArtifact {
        directory.mkdirs()
        val artifact = WebArtifact(
            id = "art-${UUID.randomUUID().toString().take(8)}",
            title = title.trim().ifBlank { "Interactive Artifact" },
            kind = kind.trim().lowercase().ifBlank { "html" },
            html = html,
            createdAtMs = System.currentTimeMillis(),
            chatId = chatId,
        )
        runCatching { File(directory, "${artifact.id}.html").writeText(wrapForSandbox(artifact.html, artifact.title, dark = true)) }
        val updated = (listOf(artifact) + _artifacts.value).take(MAX_ARTIFACTS)
        _artifacts.value = updated
        persist(updated)
        return artifact
    }

    fun delete(id: String) {
        runCatching { File(directory, "$id.html").delete() }
        val updated = _artifacts.value.filterNot { it.id == id }
        _artifacts.value = updated
        persist(updated)
    }

    fun setBrowserUrl(url: String) {
        val clean = url.trim()
        if (clean.isNotEmpty()) _activeBrowserUrl.value = clean
    }

    private fun persist(items: List<WebArtifact>) {
        runCatching {
            directory.mkdirs()
            val tmp = File(directory, "index.json.tmp")
            tmp.writeText(json.encodeToString(ArtifactIndex.serializer(), ArtifactIndex(items)))
            tmp.renameTo(indexFile)
        }
    }

    companion object {
        private const val MAX_ARTIFACTS = 60

        fun wrapForSandbox(raw: String, title: String, dark: Boolean): String {
            val trimmed = raw.trim()
            if (trimmed.startsWith("<!DOCTYPE", ignoreCase = true) || trimmed.startsWith("<html", ignoreCase = true)) {
                return trimmed
            }
            val bg = if (dark) "#070908" else "#FAFAFA"
            val fg = if (dark) "#E8F0EC" else "#141816"
            val escapedTitle = title.replace("<", "&lt;").replace(">", "&gt;")
            return """
                <!DOCTYPE html>
                <html lang="en">
                <head>
                  <meta charset="utf-8" />
                  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                  <title>$escapedTitle</title>
                  <style>
                    * { box-sizing: border-box; }
                    body {
                      margin: 0;
                      padding: 16px;
                      background: $bg;
                      color: $fg;
                      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                      line-height: 1.5;
                    }
                    svg { max-width: 100%; height: auto; }
                  </style>
                </head>
                <body>
                $trimmed
                </body>
                </html>
            """.trimIndent()
        }
    }
}
