package com.kendoxion.kx3ag.tools.harness

import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.system.files.DeviceFiles
import com.kendoxion.kx3ag.tools.SecretRedactor
import com.kendoxion.kx3ag.tools.Tool
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.files.fileScopeNote
import com.kendoxion.kx3ag.tools.integerProperty
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalInt
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.requireString
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import java.io.File

/**
 * Auto Debugger tool: parses compiler errors & stack traces (Kotlin, Java, Gradle, Python,
 * TypeScript, JavaScript), resolves referenced files inside the allowed workspace/project,
 * and returns numbered source excerpts highlighting the exact failing line(s).
 */
class AutoDebugTool(
    private val files: DeviceFiles,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) : Tool {
    override val spec = ToolSpec(
        name = NAME,
        description = "Auto Debugger: parses an error log or stack trace (Kotlin/Java/Gradle/Python/TS/JS), " +
            "extracts failing file paths and line numbers, and loads surrounding source code snippets for fast root-cause diagnosis.",
        parameters = objectSchema(required = listOf("error_log")) {
            stringProperty("error_log", "Raw stack trace, compiler error, or test failure log")
            stringProperty("path", "Optional project root folder to resolve relative paths against")
            integerProperty("context_lines", "Lines of code to show above and below each error line (2..20, default 6)", minimum = 2, maximum = 20)
        },
    )

    override fun promptNote(settings: ToolSettings) = fileScopeNote(files, settings)

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val log = arguments.requireString("error_log")
        val baseDir = files.resolve(arguments.optionalString("path").orEmpty())
        val ctxLines = (arguments.optionalInt("context_lines") ?: DEFAULT_CONTEXT).coerceIn(2, 20)

        val headline = extractHeadline(log)
        val frames = extractFrames(log).distinct().take(MAX_FRAMES)

        val report = buildString {
            append("=== AUTO DEBUG DIAGNOSTIC ===\n")
            append("Primary error: ").append(headline).append("\n")
            if (frames.isEmpty()) {
                append("No explicit file:line frames found in error_log. Use grep_files to locate referenced symbols.\n")
                return@buildString
            }
            append("Extracted frames (${frames.size}):\n")
            for (frame in frames) {
                append("\n--- ${frame.rawPath}:${frame.line} ---\n")
                val resolved = locateFile(baseDir, frame.rawPath)
                if (resolved == null) {
                    append("(File not found inside ${baseDir.path}; search with grep_files)\n")
                    continue
                }
                val snippet = runCatching {
                    files.withLocalCopy(resolved, settings.access.files, MAX_FILE_BYTES) { local ->
                        renderExcerpt(local.readLines(), frame.line, ctxLines)
                    }
                }.getOrElse { "(Could not read ${resolved.path}: ${it.message})" }
                append("Resolved: ${resolved.path}\n")
                append(snippet).append('\n')
            }
        }
        ToolOutcome(SecretRedactor.redact(report.trimEnd(), isRedactionEnabled()))
    }

    private fun extractHeadline(log: String): String {
        val lines = log.lines().map(String::trim).filter(String::isNotEmpty)
        return lines.firstOrNull { line ->
            ERROR_HINT_KEYWORDS.any { line.contains(it, ignoreCase = true) }
        }?.take(240) ?: lines.firstOrNull()?.take(240) ?: "(empty log)"
    }

    private fun extractFrames(log: String): List<ErrorFrame> {
        val out = mutableListOf<ErrorFrame>()
        for (line in log.lineSequence()) {
            PYTHON_FRAME.find(line)?.let { m ->
                val lineNum = m.groupValues[2].toIntOrNull() ?: return@let
                out += ErrorFrame(m.groupValues[1], lineNum)
                continue
            }
            FILE_URL_FRAME.find(line)?.let { m ->
                val lineNum = m.groupValues[2].toIntOrNull() ?: return@let
                out += ErrorFrame(m.groupValues[1], lineNum)
                continue
            }
            TS_PAREN_FRAME.find(line)?.let { m ->
                val lineNum = m.groupValues[2].toIntOrNull() ?: return@let
                out += ErrorFrame(m.groupValues[1], lineNum)
                continue
            }
            GENERIC_COLON_FRAME.find(line)?.let { m ->
                val lineNum = m.groupValues[2].toIntOrNull() ?: return@let
                out += ErrorFrame(m.groupValues[1], lineNum)
            }
        }
        return out
    }

    private fun locateFile(baseDir: File, rawPath: String): File? {
        val cleaned = rawPath.removePrefix("file:///").removePrefix("file://").trim()
        val direct = files.resolve(cleaned)
        if (direct.isFile) return direct
        val underBase = File(baseDir, cleaned)
        if (underBase.isFile) return underBase.canonicalFile

        // Fallback: match by basename within baseDir (bounded BFS)
        val fileName = cleaned.substringAfterLast('/').substringAfterLast('\\')
        if (fileName.isBlank()) return null
        val queue = ArrayDeque<File>()
        if (baseDir.isDirectory) queue.add(baseDir)
        var visited = 0
        while (queue.isNotEmpty() && visited < MAX_SEARCH_FILES) {
            val dir = queue.removeFirst()
            for (child in dir.listFiles().orEmpty()) {
                if (child.isDirectory) {
                    if (child.name !in IGNORED_DIRS && !child.name.startsWith(".")) queue.add(child)
                } else if (child.isFile) {
                    visited++
                    if (child.name == fileName) return child.canonicalFile
                }
            }
        }
        return null
    }

    private fun renderExcerpt(lines: List<String>, targetLine: Int, context: Int): String {
        if (lines.isEmpty()) return "(empty file)"
        val start = (targetLine - context).coerceAtLeast(1)
        val end = (targetLine + context).coerceAtMost(lines.size)
        return buildString {
            for (n in start..end) {
                val pointer = if (n == targetLine) ">>>" else "   "
                append(String.format("%s %4d | %s\n", pointer, n, lines[n - 1]))
            }
        }.trimEnd()
    }

    private data class ErrorFrame(val rawPath: String, val line: Int)

    companion object {
        const val NAME = "auto_debug"
        private const val DEFAULT_CONTEXT = 6
        private const val MAX_FRAMES = 6
        private const val MAX_FILE_BYTES = 1024L * 1024
        private const val MAX_SEARCH_FILES = 400
        private val IGNORED_DIRS = setOf(".git", "node_modules", "build", ".gradle", "__pycache__", "dist")
        private val ERROR_HINT_KEYWORDS = listOf("Exception", "Error:", "error:", "FAILURE:", "Traceback", "AssertionError", "Unresolved reference")

        private val PYTHON_FRAME = Regex("""File "([^"]+\.py)", line (\d+)""")
        private val FILE_URL_FRAME = Regex("""file:///([^\s:()]+\.(?:kt|kts|java|ts|tsx|js|jsx|py|go|rs)):(\d+)""")
        private val TS_PAREN_FRAME = Regex("""([A-Za-z0-9_./\\-]+\.(?:ts|tsx|js|jsx|kt|java))\((\d+),\d+\)""")
        private val GENERIC_COLON_FRAME = Regex("""([A-Za-z0-9_./\\-]+\.(?:kt|kts|java|py|ts|tsx|js|jsx|go|rs|xml|json)):(\d+)""")
    }
}
