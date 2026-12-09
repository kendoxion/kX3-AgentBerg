package com.kendoxion.kx3ag.tools.harness

import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.system.files.DeviceFiles
import com.kendoxion.kx3ag.system.files.FileAccessException
import com.kendoxion.kx3ag.tools.Tool
import com.kendoxion.kx3ag.tools.ToolArgumentException
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.booleanProperty
import com.kendoxion.kx3ag.tools.files.fileScopeNote
import com.kendoxion.kx3ag.tools.integerProperty
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalBoolean
import com.kendoxion.kx3ag.tools.optionalInt
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.requireString
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import java.io.File

/**
 * Autonomous coding-agent harness search tool: recursively searches text/code files
 * within the allowed DeviceFiles scope and returns path:line:snippet matches.
 */
class GrepFilesTool(private val files: DeviceFiles) : Tool {
    override val spec = ToolSpec(
        name = NAME,
        description = "Searches files in the workspace or a project folder for text or regex patterns, " +
            "returning matching file paths, line numbers, and line snippets. Skips binary files and build directories.",
        parameters = objectSchema(required = listOf("pattern")) {
            stringProperty("pattern", "Text or regular expression to search for")
            stringProperty("path", "Folder or file path to search (defaults to workspace root)")
            booleanProperty("regex", "Treat pattern as a regular expression (default false)")
            booleanProperty("ignore_case", "Case-insensitive matching (default true)")
            stringProperty("extension", "Optional file extension filter without dot, e.g. 'kt', 'py', 'ts', 'md'")
            integerProperty("max_results", "Maximum matching lines to return (1..200, default 50)", minimum = 1, maximum = MAX_ALLOWED_RESULTS)
        },
    )

    override fun promptNote(settings: ToolSettings) = fileScopeNote(files, settings)

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val pattern = arguments.requireString("pattern")
        val target = files.resolve(arguments.optionalString("path").orEmpty())
        val useRegex = arguments.optionalBoolean("regex") ?: false
        val ignoreCase = arguments.optionalBoolean("ignore_case") ?: true
        val extFilter = arguments.optionalString("extension")?.trimStart('.')?.lowercase()
        val maxResults = (arguments.optionalInt("max_results") ?: DEFAULT_MAX_RESULTS).coerceIn(1, MAX_ALLOWED_RESULTS)

        val matcher: (String) -> Boolean = if (useRegex) {
            val regex = try {
                val options = if (ignoreCase) setOf(RegexOption.IGNORE_CASE) else emptySet()
                Regex(pattern, options)
            } catch (e: Exception) {
                throw ToolArgumentException("Invalid regular expression '$pattern': ${e.message}")
            }
            { line -> regex.containsMatchIn(line) }
        } else {
            { line -> line.contains(pattern, ignoreCase = ignoreCase) }
        }

        val matches = mutableListOf<String>()
        var filesScanned = 0
        var truncated = false

        if (target.isFile) {
            // Enforce DeviceFiles scope check via withLocalCopy
            files.withLocalCopy(target, settings.access.files, MAX_FILE_BYTES) { local ->
                filesScanned++
                scanFile(local, local.name, matcher, maxResults, matches)
            }
        } else {
            // Enforce DeviceFiles scope check on root directory via files.list
            files.list(target, settings.access.files)
            val queue = ArrayDeque<File>()
            queue.add(target)

            while (queue.isNotEmpty() && matches.size < maxResults && filesScanned < MAX_FILES_SCANNED) {
                val dir = queue.removeFirst()
                val children = dir.listFiles()?.sortedBy { it.name.lowercase() } ?: continue
                for (child in children) {
                    if (child.isDirectory) {
                        if (child.name !in IGNORED_DIRS && !child.name.startsWith(".")) {
                            queue.add(child)
                        }
                    } else if (child.isFile) {
                        if (filesScanned >= MAX_FILES_SCANNED) {
                            truncated = true
                            break
                        }
                        if (extFilter != null && !child.extension.equals(extFilter, ignoreCase = true)) continue
                        if (child.length() == 0L || child.length() > MAX_FILE_BYTES) continue
                        filesScanned++
                        val rel = runCatching { child.relativeTo(target).invariantSeparatorsPath }.getOrElse { child.name }
                        val hitLimit = scanFile(child, rel, matcher, maxResults, matches)
                        if (hitLimit) {
                            truncated = true
                            break
                        }
                    }
                }
            }
        }

        if (matches.isEmpty()) {
            return@withContext ToolOutcome("No matches for \"$pattern\" in ${target.path} ($filesScanned files scanned).")
        }

        val header = buildString {
            append("Found ${matches.size} match(es) for \"$pattern\" across $filesScanned file(s)")
            if (truncated) append(" (truncated at limit)")
            append(":")
        }
        ToolOutcome((listOf(header) + matches).joinToString("\n"))
    }

    private fun scanFile(
        file: File,
        displayPath: String,
        matcher: (String) -> Boolean,
        maxResults: Int,
        out: MutableList<String>,
    ): Boolean {
        val bytes = try {
            file.readBytes()
        } catch (_: Exception) {
            return false
        }
        if (bytes.take(BINARY_SNIFF_BYTES).any { it == 0.toByte() }) return false
        val text = bytes.decodeToString()
        var lineNumber = 0
        for (line in text.lineSequence()) {
            lineNumber++
            if (matcher(line)) {
                val snippet = line.trim().take(MAX_SNIPPET_CHARS)
                out += "$displayPath:$lineNumber: $snippet"
                if (out.size >= maxResults) return true
            }
        }
        return false
    }

    companion object {
        const val NAME = "grep_files"
        private const val DEFAULT_MAX_RESULTS = 50
        private const val MAX_ALLOWED_RESULTS = 200
        private const val MAX_FILES_SCANNED = 500
        private const val MAX_FILE_BYTES = 512L * 1024
        private const val BINARY_SNIFF_BYTES = 2048
        private const val MAX_SNIPPET_CHARS = 180
        private val IGNORED_DIRS = setOf(".git", "node_modules", "build", ".gradle", "__pycache__", ".venv", "dist")
    }
}
