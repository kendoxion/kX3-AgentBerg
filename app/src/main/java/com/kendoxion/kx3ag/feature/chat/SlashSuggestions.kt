package com.kendoxion.kx3ag.feature.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.PopupPositionProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.skills.Skill
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont

class SlashEntry(val name: String, val description: String)

object SlashCommands {
    private const val PREFIX = "/"
    private const val MAX_SUGGESTIONS = 7
    const val GOAL = "goal"
    const val DOCTOR = "doctor"
    const val CAVEMAN = "caveman"
    const val CLEAR = "clear"
    const val COMPACT = "compact"
    const val REVERT = "revert"
    const val PROJECT = "project"
    const val PLAN = "plan"
    const val DEBUG = "debug"
    const val HARNESS = "harness"
    const val CREATOR = "creator"
    const val SEARCH = "search"
    const val DEEP = "deep"
    const val CODE = "code"
    const val SUMMARY = "summary"
    const val TRANSLATE = "translate"

    fun matches(text: String, entries: List<SlashEntry>): List<SlashEntry> {
        if (!text.startsWith(PREFIX) || text.any(Char::isWhitespace)) return emptyList()
        val typed = text.drop(1).lowercase()
        return entries.filter { it.name.startsWith(typed) }.take(MAX_SUGGESTIONS)
    }

    fun insertion(entry: SlashEntry): String = "$PREFIX${entry.name} "

    fun builtin(text: String): String? = text.trim()
        .takeIf { it.startsWith(PREFIX) }
        ?.drop(1)
        ?.lowercase()
        ?.takeIf { it == COMPACT || it == REVERT || it == PROJECT || it == DOCTOR || it == CLEAR || it == CAVEMAN || it == GOAL }

    fun cavemanArgFromCommand(text: String): String? {
        val trimmed = text.trim()
        if (!trimmed.startsWith("$PREFIX$CAVEMAN ", ignoreCase = true)) return null
        return trimmed.substringAfter(' ').trim().lowercase().takeIf { it.isNotEmpty() }
    }

    fun projectNameFromCommand(text: String): String? {
        val trimmed = text.trim()
        if (!trimmed.startsWith("$PREFIX$PROJECT ")) return null
        return trimmed.substringAfter(' ').trim().takeIf { it.isNotEmpty() }
    }

    fun expandPrompt(text: String): String {
        val trimmed = text.trim()
        if (!trimmed.startsWith(PREFIX)) return text
        val space = trimmed.indexOf(' ')
        if (space <= 1) return text
        val cmd = trimmed.substring(1, space).lowercase()
        val body = trimmed.substring(space + 1).trim()
        if (body.isEmpty()) return text
        return when (cmd) {
            GOAL -> "Enter Autonomous Goal Mode: work iteratively toward the objective below, break it into concrete milestones using todo_write, verify each milestone with tools/tests before declaring completion, and summarize verified evidence.\n\nGoal: $body"
            PLAN -> "Enter Plan Mode (read-only planning before any edits): " +
                "1) Inspect the workspace with index_project, grep_files, and read_file (do NOT modify files yet), " +
                "2) Write an ordered, verifiable step-by-step plan using todo_write and progress_tracker(action='init'), " +
                "3) Present risks, affected files, and wait for user approval before implementing.\n\nGoal: $body"
            DEBUG -> "Enter Auto Debugger Mode: " +
                "1) Analyze the error/stack trace using auto_debug and inspect recent changes with git_diff, " +
                "2) Identify the verified root cause before editing, " +
                "3) Apply the minimal fix and verify with tests/commands.\n\nIssue: $body"
            HARNESS -> "Enter Autonomous Agent Harness Mode (Plan → Inspect → Execute → Verify): " +
                "1) Index & plan with index_project, todo_write, and progress_tracker, " +
                "2) Inspect workspace/code or APIs with grep_files, git_diff, read_file, http_request, run_command or run_python, " +
                "3) Diagnose failures with auto_debug and verify every edit/result before finishing, 4) Report verified output clearly.\n\nTask: $body"
            CREATOR -> "Enter Creator Mode: design a clean, reusable SKILL.md workflow and hot-install it with create_skill " +
                "(with accurate trigger description, step-by-step instructions, and optional helper file) for: $body"
            SEARCH -> "Search the web for current, verified information with clickable sources: $body"
            DEEP -> "Perform a deep, structured multi-source analysis with citations and key takeaways on: $body"
            CODE -> "Provide clean, production-ready code with brief explanation and edge-case handling for: $body"
            SUMMARY -> "Summarize concisely into clear bullet points and key action items:\n\n$body"
            TRANSLATE -> "Translate naturally while preserving tone, formatting, and terminology:\n\n$body"
            else -> text
        }
    }
}

@Composable
fun rememberSlashSkills(): List<SlashEntry> {
    val container = (LocalContext.current.applicationContext as App).container
    val skills by container.skills.skills.collectAsStateWithLifecycle()
    return skills.filter(Skill::enabled).map { SlashEntry(it.name, it.description) }
}

@Composable
fun rememberSlashCommands(): List<SlashEntry> = listOf(
    SlashEntry(SlashCommands.GOAL, stringResource(R.string.slash_goal_description)),
    SlashEntry(SlashCommands.DOCTOR, stringResource(R.string.slash_doctor_description)),
    SlashEntry(SlashCommands.CAVEMAN, stringResource(R.string.slash_caveman_description)),
    SlashEntry(SlashCommands.PLAN, stringResource(R.string.slash_plan_description)),
    SlashEntry(SlashCommands.COMPACT, stringResource(R.string.slash_compact_description)),
    SlashEntry(SlashCommands.CLEAR, stringResource(R.string.slash_clear_description)),
    SlashEntry(SlashCommands.DEBUG, stringResource(R.string.slash_debug_description)),
    SlashEntry(SlashCommands.HARNESS, stringResource(R.string.slash_harness_description)),
    SlashEntry(SlashCommands.CREATOR, stringResource(R.string.slash_creator_description)),
    SlashEntry(SlashCommands.PROJECT, stringResource(R.string.slash_project_description)),
    SlashEntry(SlashCommands.SEARCH, stringResource(R.string.slash_search_description)),
    SlashEntry(SlashCommands.DEEP, stringResource(R.string.slash_deep_description)),
    SlashEntry(SlashCommands.CODE, stringResource(R.string.slash_code_description)),
    SlashEntry(SlashCommands.SUMMARY, stringResource(R.string.slash_summary_description)),
    SlashEntry(SlashCommands.TRANSLATE, stringResource(R.string.slash_translate_description)),
    SlashEntry(SlashCommands.REVERT, stringResource(R.string.slash_revert_description)),
) + rememberSlashSkills()

@Composable
internal fun SlashSuggestions(matches: List<SlashEntry>, onPick: (SlashEntry) -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Kx3GlassSurface(
        shape = PanelShape,
        color = scheme.surfaceContainer,
        chrome = true,
        shadowElevation = 10.dp,
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(vertical = PANEL_VERTICAL_INSET)) {
            matches.forEach { entry ->
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = ROW_OUTER_INSET)
                        .clip(RoundedCornerShape(14.dp))
                        .clickable { onPick(entry) }
                        .padding(horizontal = ROW_HORIZONTAL_INSET, vertical = ROW_VERTICAL_INSET),
                ) {
                    Text(
                        text = "/${entry.name}",
                        style = MaterialTheme.typography.labelLarge.copy(
                            fontFamily = TacticalMonoFont,
                            fontWeight = FontWeight.Bold,
                        ),
                        color = scheme.primary,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(scheme.primaryContainer.copy(alpha = 0.72f))
                            .padding(horizontal = 8.dp, vertical = 3.dp),
                    )
                    Text(
                        entry.description,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

internal class AboveAnchorPositioner(private val gap: Int) : PopupPositionProvider {
    override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset =
        IntOffset(anchorBounds.left, (anchorBounds.top - popupContentSize.height - gap).coerceAtLeast(0))
}

private val PanelShape = RoundedCornerShape(22.dp)
private val PANEL_VERTICAL_INSET = 6.dp
private val ROW_OUTER_INSET = 6.dp
private val ROW_HORIZONTAL_INSET = 10.dp
private val ROW_VERTICAL_INSET = 8.dp
