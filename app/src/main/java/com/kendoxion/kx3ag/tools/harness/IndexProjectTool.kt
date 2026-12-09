package com.kendoxion.kx3ag.tools.harness

import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.system.files.DeviceFiles
import com.kendoxion.kx3ag.tools.Tool
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.booleanProperty
import com.kendoxion.kx3ag.tools.files.fileScopeNote
import com.kendoxion.kx3ag.tools.integerProperty
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalBoolean
import com.kendoxion.kx3ag.tools.optionalInt
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File

/**
 * Project Indexing tool: builds a structural map of a codebase/workspace (languages,
 * key manifests, file tree, and extracted top-level classes/functions/symbols) and
 * optionally caches `.kx3-index.json` inside the indexed project directory.
 */
class IndexProjectTool(private val files: DeviceFiles) : Tool {
    override val spec = ToolSpec(
        name = NAME,
        description = "Indexes a project folder into a compact structural map: languages, entrypoints/manifests, " +
            "file tree, and top-level classes/functions/symbols. Saves .kx3-index.json for fast follow-up navigation.",
        parameters = objectSchema(required = emptyList()) {
            stringProperty("path", "Project folder path (defaults to workspace root)")
            integerProperty("max_files", "Maximum files to index (10..500, default 150)", minimum = 10, maximum = MAX_FILES_CAP)
            booleanProperty("save_cache", "Write .kx3-index.json inside the project folder (default true)")
        },
    )

    override fun promptNote(settings: ToolSettings) = fileScopeNote(files, settings)

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val root = files.resolve(arguments.optionalString("path").orEmpty())
        val maxFiles = (arguments.optionalInt("max_files") ?: DEFAULT_MAX_FILES).coerceIn(10, MAX_FILES_CAP)
        val saveCache = arguments.optionalBoolean("save_cache") ?: true

        // Enforce DeviceFiles access check on root folder
        files.list(root, settings.access.files)

        val indexed = mutableListOf<IndexedFile>()
        val langCounts = linkedMapOf<String, Int>()
        val manifests = mutableListOf<String>()
        var totalLines = 0
        var truncated = false

        val queue = ArrayDeque<File>()
        queue.add(root)
        while (queue.isNotEmpty() && indexed.size < maxFiles) {
            val dir = queue.removeFirst()
            val children = dir.listFiles()?.sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() })) ?: continue
            for (child in children) {
                if (child.isDirectory) {
                    if (child.name !in IGNORED_DIRS && !child.name.startsWith(".")) {
                        queue.add(child)
                    }
                } else if (child.isFile) {
                    if (indexed.size >= maxFiles) {
                        truncated = true
                        break
                    }
                    if (child.name == INDEX_CACHE_FILE) continue
                    val rel = runCatching { child.relativeTo(root).invariantSeparatorsPath }.getOrElse { child.name }
                    val ext = child.extension.lowercase()
                    val lang = LANGUAGE_BY_EXT[ext] ?: ext.ifEmpty { "other" }
                    langCounts[lang] = (langCounts[lang] ?: 0) + 1
                    if (child.name in KEY_MANIFESTS) manifests += rel

                    var lines = 0
                    var symbols = emptyList<String>()
                    if (child.length() in 1..MAX_SCAN_BYTES && ext in CODE_EXTENSIONS) {
                        val bytes = runCatching { child.readBytes() }.getOrNull()
                        if (bytes != null && bytes.take(BINARY_SNIFF).none { it == 0.toByte() }) {
                            val text = bytes.decodeToString()
                            lines = text.count { it == '\n' } + 1
                            totalLines += lines
                            symbols = extractSymbols(text)
                        }
                    }
                    indexed += IndexedFile(rel, lang, lines, symbols)
                }
            }
        }

        if (saveCache) {
            val cacheFile = File(root, INDEX_CACHE_FILE)
            val json = buildJsonObject {
                put("root", root.path)
                put("fileCount", indexed.size)
                put("totalLines", totalLines)
                put("manifests", buildJsonArray { manifests.forEach { add(kotlinx.serialization.json.JsonPrimitive(it)) } })
                put("files", buildJsonArray {
                    indexed.forEach { f ->
                        add(buildJsonObject {
                            put("path", f.path)
                            put("lang", f.language)
                            put("lines", f.lines)
                            if (f.symbols.isNotEmpty()) {
                                put("symbols", buildJsonArray { f.symbols.forEach { add(kotlinx.serialization.json.JsonPrimitive(it)) } })
                            }
                        })
                    }
                })
            }.toString()
            runCatching { files.write(cacheFile, settings.access.files, json.encodeToByteArray(), append = false) }
        }

        val summary = buildString {
            append("Project Index: ${root.path}\n")
            append("Files indexed: ${indexed.size}${if (truncated) " (capped at $maxFiles)" else ""} · Code LOC: $totalLines\n")
            if (langCounts.isNotEmpty()) {
                val topLangs = langCounts.entries.sortedByDescending { it.value }.take(8).joinToString { "${it.key}(${it.value})" }
                append("Languages: $topLangs\n")
            }
            if (manifests.isNotEmpty()) {
                append("Key files: ${manifests.take(12).joinToString(", ")}\n")
            }
            append("\nStructure & Symbols:\n")
            for (f in indexed.take(MAX_DISPLAY_FILES)) {
                append("- ${f.path}")
                if (f.lines > 0) append(" (${f.lines}L)")
                if (f.symbols.isNotEmpty()) append(" → ${f.symbols.take(6).joinToString(", ")}")
                append('\n')
            }
            if (indexed.size > MAX_DISPLAY_FILES) {
                append("… +${indexed.size - MAX_DISPLAY_FILES} more files (see $INDEX_CACHE_FILE or use grep_files)\n")
            }
        }
        ToolOutcome(summary.trimEnd())
    }

    private fun extractSymbols(text: String): List<String> {
        val out = linkedSetOf<String>()
        for (line in text.lineSequence()) {
            val trimmed = line.trim()
            if (trimmed.isEmpty() || trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.startsWith("*")) continue
            SYMBOL_REGEX.find(trimmed)?.let { m ->
                val kind = m.groupValues[1]
                val name = m.groupValues[2]
                if (name.isNotEmpty() && name !in IGNORED_SYMBOL_NAMES) {
                    out += "$kind $name"
                }
            }
            if (out.size >= MAX_SYMBOLS_PER_FILE) break
        }
        return out.toList()
    }

    private data class IndexedFile(val path: String, val language: String, val lines: Int, val symbols: List<String>)

    companion object {
        const val NAME = "index_project"
        const val INDEX_CACHE_FILE = ".kx3-index.json"
        private const val DEFAULT_MAX_FILES = 150
        private const val MAX_FILES_CAP = 500
        private const val MAX_DISPLAY_FILES = 80
        private const val MAX_SYMBOLS_PER_FILE = 10
        private const val MAX_SCAN_BYTES = 256L * 1024
        private const val BINARY_SNIFF = 1024

        private val IGNORED_DIRS = setOf(".git", "node_modules", "build", ".gradle", "__pycache__", ".venv", "dist", ".idea")
        private val KEY_MANIFESTS = setOf(
            "build.gradle.kts", "build.gradle", "settings.gradle.kts", "AndroidManifest.xml",
            "package.json", "tsconfig.json", "wrangler.jsonc", "pyproject.toml", "Cargo.toml",
            "go.mod", "Dockerfile", "README.md", "PROGRESS.md", "SKILL.md",
        )
        private val CODE_EXTENSIONS = setOf("kt", "kts", "java", "py", "ts", "tsx", "js", "jsx", "go", "rs", "c", "cpp", "h", "cs", "md")
        private val LANGUAGE_BY_EXT = mapOf(
            "kt" to "Kotlin", "kts" to "Kotlin Script", "java" to "Java", "py" to "Python",
            "ts" to "TypeScript", "tsx" to "TSX", "js" to "JavaScript", "jsx" to "JSX",
            "xml" to "XML", "json" to "JSON", "jsonc" to "JSONC", "md" to "Markdown",
            "go" to "Go", "rs" to "Rust", "sh" to "Shell", "ps1" to "PowerShell",
        )
        private val SYMBOL_REGEX = Regex(
            """^(?:public|private|internal|protected|open|abstract|sealed|data|export|default|async|suspend|override|static|\s)*\b(class|object|interface|enum|fun|def|function|struct|trait)\s+([A-Za-z_][A-Za-z0-9_]*)""",
        )
        private val IGNORED_SYMBOL_NAMES = setOf("if", "for", "while", "when", "switch", "catch", "return")
    }
}
