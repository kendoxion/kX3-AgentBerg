package com.kendoxion.kx3ag.tools.harness

import com.kendoxion.kx3ag.data.changes.DiffKind
import com.kendoxion.kx3ag.data.changes.DiffRow
import com.kendoxion.kx3ag.data.changes.LineDiff
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.system.files.DeviceFiles
import com.kendoxion.kx3ag.system.shell.ShellAccess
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
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject

/**
 * Git & Smart Diff tool:
 * - mode="smart_diff": pure-Kotlin Myers diff (LineDiff) comparing two files or a file vs inline text,
 *   working on every Android device even without a git binary!
 * - mode="status" | "diff" | "log": invokes git in the chosen project directory via ShellAccess.
 */
class GitDiffTool(
    private val files: DeviceFiles,
    private val shells: ShellAccess? = null,
) : Tool {
    override val spec = ToolSpec(
        name = NAME,
        description = "Inspects Git status/log/diff or computes a pure-Kotlin Smart Myers Diff between two files " +
            "(mode: 'smart_diff', 'status', 'diff', or 'log'). Smart Diff works even without git installed.",
        parameters = objectSchema(required = emptyList()) {
            stringProperty("mode", "Operation: 'smart_diff', 'status', 'diff', or 'log' (defaults to 'smart_diff' when file_a is given, else 'status')")
            stringProperty("path", "Project folder path for git commands (defaults to workspace root)")
            stringProperty("file_a", "Original/left file path for smart_diff, or single file filter for git diff")
            stringProperty("file_b", "Modified/right file path for smart_diff")
            stringProperty("compare_text", "Optional inline text to diff against file_a in smart_diff mode")
            booleanProperty("staged", "Show staged changes (--staged) in git diff mode")
            integerProperty("limit", "Commit count for git log (1..50, default 15)", minimum = 1, maximum = 50)
        },
    )

    override fun promptNote(settings: ToolSettings) = fileScopeNote(files, settings)

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val fileA = arguments.optionalString("file_a")
        val mode = (arguments.optionalString("mode") ?: if (fileA != null) "smart_diff" else "status").lowercase()

        when (mode) {
            "smart_diff" -> runSmartDiff(arguments, settings)
            "status" -> runGitCommand(arguments, settings, "git status --short --branch")
            "diff" -> {
                val stagedFlag = if (arguments.optionalBoolean("staged") == true) "--staged " else ""
                val targetArg = fileA?.let { " -- ${shellQuote(it)}" }.orEmpty()
                runGitCommand(arguments, settings, "git diff ${stagedFlag}--stat$targetArg && echo '---' && git diff $stagedFlag$targetArg")
            }
            "log" -> {
                val count = (arguments.optionalInt("limit") ?: 15).coerceIn(1, 50)
                runGitCommand(arguments, settings, "git log -n $count --oneline --decorate")
            }
            else -> throw ToolArgumentException("Unknown mode '$mode'. Use 'smart_diff', 'status', 'diff', or 'log'.")
        }
    }

    private suspend fun runSmartDiff(arguments: JsonObject, settings: ToolSettings): ToolOutcome {
        val leftPath = arguments.optionalString("file_a")
            ?: throw ToolArgumentException("smart_diff requires 'file_a'")
        val rightPath = arguments.optionalString("file_b")
        val inlineRight = arguments.optionalString("compare_text")
        if (rightPath == null && inlineRight == null) {
            throw ToolArgumentException("smart_diff requires either 'file_b' or 'compare_text'")
        }

        val leftFile = files.resolve(leftPath)
        val leftText = files.withLocalCopy(leftFile, settings.access.files, MAX_DIFF_BYTES) { it.readText() }
        val rightLabel: String
        val rightText = if (rightPath != null) {
            val rightFile = files.resolve(rightPath)
            rightLabel = rightFile.name
            files.withLocalCopy(rightFile, settings.access.files, MAX_DIFF_BYTES) { it.readText() }
        } else {
            rightLabel = "<proposed>"
            inlineRight.orEmpty()
        }

        val diffLines = LineDiff.compute(LineDiff.splitLines(leftText), LineDiff.splitLines(rightText))
        val counts = LineDiff.counts(diffLines)
        if (counts.isEmpty) {
            return ToolOutcome("No differences between ${leftFile.name} and $rightLabel.")
        }

        val rows = LineDiff.rows(diffLines, context = 3)
        val formatted = buildString {
            append("--- ${leftFile.name}\n")
            append("+++ $rightLabel\n")
            append("Summary: +${counts.added} added, -${counts.removed} removed\n\n")
            for (row in rows) {
                when (row) {
                    is DiffRow.Collapsed -> append("@@ ... ${row.count} unchanged lines ... @@\n")
                    is DiffRow.Line -> {
                        val line = row.line
                        val prefix = when (line.kind) {
                            DiffKind.ADDED -> "+"
                            DiffKind.REMOVED -> "-"
                            DiffKind.SAME -> " "
                        }
                        val num = line.newNumber ?: line.oldNumber ?: 0
                        append(String.format("%4d %s%s\n", num, prefix, line.text))
                    }
                }
                if (length >= MAX_OUTPUT_CHARS) {
                    append("\n…[diff truncated]")
                    break
                }
            }
        }
        return ToolOutcome(formatted.trimEnd())
    }

    private suspend fun runGitCommand(arguments: JsonObject, settings: ToolSettings, gitCmd: String): ToolOutcome {
        val shellAccess = shells
            ?: return ToolOutcome.error("Shell access is unavailable for git commands; use mode='smart_diff' for built-in Kotlin diff.")
        val dir = files.resolve(arguments.optionalString("path").orEmpty())
        files.list(dir, settings.access.files)
        val shell = shellAccess.shell(settings.access.shell)
        val cmd = "cd ${shellQuote(dir.path)} && if command -v git >/dev/null 2>&1; then $gitCmd; else echo 'GIT_NOT_INSTALLED'; fi"
        val result = shell.run(cmd, timeoutMs = 15_000L)
        val combined = listOf(result.stdout, result.stderr).filter(String::isNotBlank).joinToString("\n").trim()
        if (combined.contains("GIT_NOT_INSTALLED")) {
            return ToolOutcome("git binary is not installed in this shell environment (tip: enable Termux shell or use git_diff with mode='smart_diff' for built-in Kotlin Myers diff).")
        }
        val output = combined.ifEmpty { "(no changes / empty output)" }.take(MAX_OUTPUT_CHARS)
        return if (result.exitCode == 0) ToolOutcome(output) else ToolOutcome.error("git exited ${result.exitCode}:\n$output")
    }

    private fun shellQuote(raw: String): String = "'" + raw.replace("'", "'\"'\"'") + "'"

    companion object {
        const val NAME = "git_diff"
        private const val MAX_DIFF_BYTES = 2L * 1024 * 1024
        private const val MAX_OUTPUT_CHARS = 16_000
    }
}
