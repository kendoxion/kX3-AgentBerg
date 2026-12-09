package com.kendoxion.kx3ag.tools.harness

import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.system.files.DeviceFiles
import com.kendoxion.kx3ag.tools.Tool
import com.kendoxion.kx3ag.tools.ToolArgumentException
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.files.fileScopeNote
import com.kendoxion.kx3ag.tools.integerProperty
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalArray
import com.kendoxion.kx3ag.tools.optionalInt
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.requireString
import com.kendoxion.kx3ag.tools.stringArrayProperty
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import java.io.File
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

/**
 * Persistent PROGRESS.md manager for long-horizon autonomous sessions.
 * Keeps goal, numbered checklist steps, status markers, and timestamped execution logs
 * on disk so context compaction or multi-chat work never loses track of progress.
 */
class ProgressTrackerTool(private val files: DeviceFiles) : Tool {
    override val spec = ToolSpec(
        name = NAME,
        description = "Manages persistent PROGRESS.md inside a project or workspace folder " +
            "(actions: 'read', 'init', 'update_step', 'log') so multi-step plans survive context compaction and restarts.",
        parameters = objectSchema(required = listOf("action")) {
            stringProperty("action", "One of: 'read', 'init', 'update_step', 'log'")
            stringProperty("path", "Optional project folder path (defaults to workspace root; PROGRESS.md is stored inside)")
            stringProperty("goal", "Project or task goal for 'init'")
            stringArrayProperty("steps", "Ordered list of step titles for 'init'")
            integerProperty("step_number", "1-based step index for 'update_step'", minimum = 1, maximum = 100)
            stringProperty("status", "Step status for 'update_step': 'done', 'in_progress', 'blocked', or 'pending'")
            stringProperty("note", "Log message or status note for 'update_step' or 'log'")
        },
    )

    override fun promptNote(settings: ToolSettings) = fileScopeNote(files, settings)

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val action = arguments.requireString("action").lowercase()
        val baseDir = files.resolve(arguments.optionalString("path").orEmpty())
        val progressFile = if (baseDir.name.equals(PROGRESS_FILENAME, ignoreCase = true)) {
            baseDir
        } else {
            File(baseDir, PROGRESS_FILENAME)
        }

        when (action) {
            "read" -> {
                if (!progressFile.isFile) {
                    return@withContext ToolOutcome("${progressFile.path} does not exist yet. Call progress_tracker(action='init', goal=..., steps=[...]) to create it.")
                }
                val text = files.withLocalCopy(progressFile, settings.access.files, MAX_BYTES) { it.readText() }
                ToolOutcome(text.take(MAX_CHARS))
            }
            "init" -> {
                val goal = arguments.requireString("goal")
                val steps = arguments.optionalArray("steps")
                    .mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf(String::isNotEmpty) }
                if (steps.isEmpty()) {
                    throw ToolArgumentException("'init' requires a non-empty 'steps' array")
                }
                val content = buildString {
                    append("# PROGRESS\n\n")
                    append("**Goal:** ").append(goal).append('\n')
                    append("**Updated:** ").append(timestamp()).append("\n\n")
                    append("## Steps\n")
                    steps.forEachIndexed { idx, title ->
                        val marker = if (idx == 0) "[~]" else "[ ]"
                        append("${idx + 1}. - $marker $title\n")
                    }
                    append("\n## Log\n")
                    append("- [${timestamp()}] Initialized plan with ${steps.size} steps.\n")
                }
                files.write(progressFile, settings.access.files, content.encodeToByteArray(), append = false)
                ToolOutcome("Created ${progressFile.path} with ${steps.size} steps.")
            }
            "update_step" -> {
                if (!progressFile.isFile) {
                    throw ToolArgumentException("${progressFile.path} does not exist. Initialize it first with action='init'.")
                }
                val stepNum = arguments.optionalInt("step_number")
                    ?: throw ToolArgumentException("'update_step' requires integer 'step_number' (1-based)")
                val status = arguments.requireString("status").lowercase()
                val marker = when (status) {
                    "done", "complete", "completed" -> "[x]"
                    "in_progress", "active", "working" -> "[~]"
                    "blocked", "failed" -> "[!]"
                    "pending", "todo" -> "[ ]"
                    else -> throw ToolArgumentException("Unknown status '$status'. Use done, in_progress, blocked, or pending.")
                }
                val note = arguments.optionalString("note")
                val current = files.withLocalCopy(progressFile, settings.access.files, MAX_BYTES) { it.readText() }
                val lines = current.lines().toMutableList()
                val prefix = "$stepNum. - "
                val idx = lines.indexOfFirst { it.trimStart().startsWith(prefix) }
                if (idx < 0) {
                    throw ToolArgumentException("Step #$stepNum not found in ${progressFile.name}")
                }
                lines[idx] = lines[idx].replaceFirst(MARKER_REGEX, marker)
                val updatedIdx = lines.indexOfFirst { it.startsWith("**Updated:**") }
                if (updatedIdx >= 0) lines[updatedIdx] = "**Updated:** ${timestamp()}"
                if (note != null) {
                    lines += "- [${timestamp()}] Step #$stepNum → $status: $note"
                }
                val nextText = lines.joinToString("\n").trimEnd() + "\n"
                files.write(progressFile, settings.access.files, nextText.encodeToByteArray(), append = false)
                ToolOutcome("Updated step #$stepNum to $status in ${progressFile.path}.")
            }
            "log" -> {
                val note = arguments.requireString("note")
                val entry = "- [${timestamp()}] $note\n"
                if (!progressFile.isFile) {
                    val fresh = "# PROGRESS\n\n**Updated:** ${timestamp()}\n\n## Log\n$entry"
                    files.write(progressFile, settings.access.files, fresh.encodeToByteArray(), append = false)
                } else {
                    files.write(progressFile, settings.access.files, entry.encodeToByteArray(), append = true)
                }
                ToolOutcome("Logged entry to ${progressFile.path}.")
            }
            else -> throw ToolArgumentException("Unknown action '$action'. Use 'read', 'init', 'update_step', or 'log'.")
        }
    }

    private fun timestamp(): String = ZonedDateTime.now().format(TIME_FORMAT)

    companion object {
        const val NAME = "progress_tracker"
        const val PROGRESS_FILENAME = "PROGRESS.md"
        private const val MAX_BYTES = 512L * 1024
        private const val MAX_CHARS = 16_000
        private val MARKER_REGEX = Regex("""\[[ x~!]]""")
        private val TIME_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
    }
}
