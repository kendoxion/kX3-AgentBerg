package com.kendoxion.kx3ag.feature.chat

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Block
import com.composables.icons.materialsymbols.rounded.Cancel
import com.composables.icons.materialsymbols.rounded.Check_circle
import com.composables.icons.materialsymbols.rounded.Code
import com.composables.icons.materialsymbols.rounded.Content_copy
import com.composables.icons.materialsymbols.rounded.Error
import com.composables.icons.materialsymbols.rounded.Expand_less
import com.composables.icons.materialsymbols.rounded.Expand_more
import com.composables.icons.materialsymbols.rounded.Handyman
import com.composables.icons.materialsymbols.rounded.Neurology
import com.composables.icons.materialsymbols.rounded.Shield_question
import com.composables.icons.materialsymbols.rounded.Terminal
import com.composables.icons.materialsymbols.rounded.Undo
import com.composables.icons.materialsymbols.rounded.Verified_user
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.changes.DiffKind
import com.kendoxion.kx3ag.data.changes.LineDiff
import com.kendoxion.kx3ag.system.control.PhoneSay
import com.kendoxion.kx3ag.tools.ReadScreenTool
import com.kendoxion.kx3ag.tools.ShowChartTool
import com.kendoxion.kx3ag.tools.ShowDiagramTool
import com.kendoxion.kx3ag.tools.files.EditFileTool
import com.kendoxion.kx3ag.tools.files.ListFilesTool
import com.kendoxion.kx3ag.tools.files.ReadFileTool
import com.kendoxion.kx3ag.tools.files.SendFilesTool
import com.kendoxion.kx3ag.tools.files.WriteFileTool
import com.kendoxion.kx3ag.tools.optionalArray
import com.kendoxion.kx3ag.tools.optionalInt
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.phone.PhoneActionTool
import com.kendoxion.kx3ag.tools.phone.PhoneHandoffTool
import com.kendoxion.kx3ag.tools.phone.PhoneScreenTool
import com.kendoxion.kx3ag.tools.phone.PhoneScreenshotTool
import com.kendoxion.kx3ag.tools.system.RunCommandTool
import com.kendoxion.kx3ag.tools.system.RunPythonTool
import com.kendoxion.kx3ag.tools.weather.WeatherTool
import com.kendoxion.kx3ag.tools.web.ReadWebpageTool
import com.kendoxion.kx3ag.tools.web.SearchResults
import com.kendoxion.kx3ag.tools.web.WebSearchTool
import com.kendoxion.kx3ag.ui.components.ExpandableBlock
import com.kendoxion.kx3ag.ui.components.ToolCatalog
import com.kendoxion.kx3ag.ui.components.copyText
import com.kendoxion.kx3ag.ui.text.UiText
import com.kendoxion.kx3ag.ui.text.asString
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.net.URI

@Composable
fun WorkBlock(
    work: ReplyPart.Work,
    modifier: Modifier = Modifier,
    elapsedMs: Long? = null,
    onOpenChanges: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val steps = work.steps
    val calls = work.calls
    val current = calls.firstOrNull { it.status == ToolStatus.AWAITING_APPROVAL } ?: calls.firstOrNull { it.status == ToolStatus.RUNNING }
    val single = steps.singleOrNull()
    val isThinking = (steps.lastOrNull() as? WorkStep.Thought)?.isStreaming == true
    val title = when {
        current != null -> ToolLook.of(current).titleText()
        isThinking -> stringResource(R.string.chat_reasoning_streaming)
        single is WorkStep.Call -> ToolLook.of(single.call).titleText()
        else -> workSummary(work).asString()
    }

    val toolCountText = if (calls.isNotEmpty()) pluralStringResource(R.plurals.chat_work_tools_badge, calls.size, calls.size) else null
    val elapsedText = elapsedMs?.takeIf { it > 0L }?.let(ReplyMetaFormat::duration)?.asString()
    val badgeText = listOfNotNull(toolCountText, elapsedText).joinToString(" · ").ifBlank { null }

    ExpandableBlock(
        title = title,
        modifier = modifier,
        isActive = current != null || isThinking,
        badge = badgeText,
        trailing = trailing,
        leading = {
            when {
                current != null -> StatusMark(current.status)
                isThinking -> PulseDot(MaterialTheme.colorScheme.primary)
                calls.any { it.status == ToolStatus.ERROR } -> StatusMark(ToolStatus.ERROR)
                calls.isNotEmpty() && calls.all { it.status == ToolStatus.DONE } -> StatusMark(ToolStatus.DONE)
                single is WorkStep.Call -> StepIcon(ToolLook.of(single.call).icon)
                steps.any { it is WorkStep.Thought } -> StepIcon(MaterialSymbols.Rounded.Neurology)
                else -> StepIcon(MaterialSymbols.Rounded.Handyman)
            }
        },
    ) {
        if (single != null) {
            StepDetails(single, onOpenChanges)
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                steps.forEachIndexed { index, step ->
                    key(index) { StepRow(step, onOpenChanges) }
                }
            }
        }
    }
}

@Composable
private fun StepRow(step: WorkStep, onOpenChanges: (() -> Unit)?) {
    when (step) {
        is WorkStep.Thought -> ReasoningBlock(step.text, step.isStreaming)
        is WorkStep.Call -> ToolStep(step.call, onOpenChanges)
    }
}

@Composable
private fun StepDetails(step: WorkStep, onOpenChanges: (() -> Unit)?) {
    when (step) {
        is WorkStep.Thought -> ReasoningText(step.text)
        is WorkStep.Call -> ToolDetails(step.call, onOpenChanges)
    }
}

@Composable
private fun ToolStep(call: ToolCallUi, onOpenChanges: (() -> Unit)?) {
    val look = ToolLook.of(call)
    val receiptBadge = when {
        call.name == RunCommandTool.NAME || call.name == RunPythonTool.NAME ->
            parseExitCode(call)?.let { code -> "EXIT $code" }
        call.status == ToolStatus.ERROR -> "ERR"
        else -> null
    }
    ExpandableBlock(
        title = look.titleText(),
        isActive = call.status == ToolStatus.RUNNING,
        badge = receiptBadge,
        leading = { StatusMark(call.status) },
    ) { ToolDetails(call, onOpenChanges) }
}

@Composable
private fun ToolDetails(call: ToolCallUi, onOpenChanges: (() -> Unit)?) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        when (call.name) {
            EditFileTool.NAME, WriteFileTool.NAME -> {
                FileEditDiffReceiptCard(call, onOpenChanges)
                val viewedImages = call.attachments.filter { it.forModel && it.isImage }
                if (viewedImages.isNotEmpty()) AttachmentStrip(viewedImages)
                if (call.status == ToolStatus.ERROR && !call.result.isNullOrBlank()) {
                    Detail(label = stringResource(R.string.chat_tool_result), text = ToolLook.readableResult(call))
                }
            }
            RunCommandTool.NAME, RunPythonTool.NAME -> {
                CommandReceiptCard(call)
                val viewedImages = call.attachments.filter { it.forModel && it.isImage }
                if (viewedImages.isNotEmpty()) AttachmentStrip(viewedImages)
            }
            else -> {
                val arguments = readableArguments(call.arguments)
                if (arguments.isNotEmpty()) Detail(label = stringResource(R.string.chat_tool_arguments), text = arguments)
                val viewedImages = call.attachments.filter { it.forModel && it.isImage }
                if (viewedImages.isNotEmpty()) AttachmentStrip(viewedImages)
                when {
                    call.result != null -> Detail(label = stringResource(R.string.chat_tool_result), text = ToolLook.readableResult(call))
                    call.status == ToolStatus.CANCELLED -> Detail(
                        label = stringResource(R.string.chat_tool_result),
                        text = stringResource(R.string.chat_tool_cancelled_result),
                    )
                    call.status == ToolStatus.DENIED -> Detail(
                        label = stringResource(R.string.chat_tool_result),
                        text = stringResource(R.string.chat_tool_denied_result),
                    )
                }
            }
        }
    }
}

/**
 * Structured File Edit Diff Preview card with + green / - red syntax lines, line numbers,
 * and 1-tap Review / Undo shortcut into ChangesReview.
 */
@Composable
private fun FileEditDiffReceiptCard(
    call: ToolCallUi,
    onOpenChanges: (() -> Unit)?,
) {
    val scheme = MaterialTheme.colorScheme
    val path = call.arguments.optionalString("path").orEmpty()
    val diffLines = remember(call.id, call.arguments) {
        if (call.name == EditFileTool.NAME) {
            val oldText = call.arguments.optionalString("old_string")
                ?: call.arguments.optionalString("old_text")
                ?: call.arguments.optionalString("target")
                ?: ""
            val newText = call.arguments.optionalString("new_string")
                ?: call.arguments.optionalString("new_text")
                ?: call.arguments.optionalString("replacement")
                ?: ""
            LineDiff.compute(LineDiff.splitLines(oldText), LineDiff.splitLines(newText))
        } else {
            val content = call.arguments.optionalString("content").orEmpty()
            LineDiff.compute(emptyList(), LineDiff.splitLines(content))
        }
    }
    val counts = remember(diffLines) { LineDiff.counts(diffLines) }
    val previewLines = remember(diffLines) { diffLines.take(MAX_INLINE_DIFF_LINES) }

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = scheme.surfaceContainerLowest,
        border = BorderStroke(1.dp, scheme.outlineVariant.copy(alpha = 0.6f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(scheme.surfaceContainer)
                    .padding(horizontal = 10.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(MaterialSymbols.Rounded.Code, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(14.dp))
                Text(
                    text = path.substringAfterLast('/').ifBlank { path },
                    style = MaterialTheme.typography.labelMedium.copy(
                        fontFamily = TacticalMonoFont,
                        fontWeight = FontWeight.SemiBold,
                    ),
                    color = scheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                DiffStat(counts.added, counts.removed)
                if (onOpenChanges != null) {
                    Surface(
                        onClick = onOpenChanges,
                        shape = CircleShape,
                        color = scheme.primaryContainer.copy(alpha = 0.85f),
                        contentColor = scheme.onPrimaryContainer,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(3.dp),
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                        ) {
                            Icon(MaterialSymbols.Rounded.Undo, contentDescription = null, modifier = Modifier.size(12.dp))
                            Text(
                                text = stringResource(R.string.chat_tool_review_undo),
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                }
            }

            if (previewLines.isNotEmpty()) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState())
                        .padding(vertical = 6.dp),
                ) {
                    previewLines.forEach { line ->
                        val bg = when (line.kind) {
                            DiffKind.ADDED -> DiffColors.addedBackground()
                            DiffKind.REMOVED -> DiffColors.removedBackground()
                            DiffKind.SAME -> Color.Transparent
                        }
                        val prefix = when (line.kind) {
                            DiffKind.ADDED -> "+"
                            DiffKind.REMOVED -> "-"
                            DiffKind.SAME -> " "
                        }
                        val fg = when (line.kind) {
                            DiffKind.ADDED -> DiffColors.added()
                            DiffKind.REMOVED -> DiffColors.removed()
                            DiffKind.SAME -> scheme.onSurfaceVariant
                        }
                        val lineNo = (line.newNumber ?: line.oldNumber)?.toString()?.padStart(3, ' ') ?: "   "
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(bg)
                                .padding(horizontal = 8.dp, vertical = 1.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = lineNo,
                                style = MaterialTheme.typography.bodySmall.copy(
                                    fontFamily = TacticalMonoFont,
                                    fontSize = 10.5.sp,
                                    fontFeatureSettings = "tnum",
                                ),
                                color = scheme.onSurfaceVariant.copy(alpha = 0.55f),
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = "$prefix ${line.text}",
                                style = MaterialTheme.typography.bodySmall.copy(
                                    fontFamily = TacticalMonoFont,
                                    fontSize = 11.sp,
                                ),
                                color = fg,
                                maxLines = 1,
                            )
                        }
                    }
                    if (diffLines.size > MAX_INLINE_DIFF_LINES) {
                        Text(
                            text = stringResource(R.string.chat_diff_more_lines, diffLines.size - MAX_INLINE_DIFF_LINES),
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                            color = scheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                        )
                    }
                }
            }
        }
    }
}

/**
 * Structured Command / Python Receipt Card with exit-code pill, Verification badge for test/build/lint
 * commands, and collapsible monospace stdout/stderr with 1-tap Copy.
 */
@Composable
private fun CommandReceiptCard(call: ToolCallUi) {
    val scheme = MaterialTheme.colorScheme
    val statusColors = LocalStatusColors.current
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val isPython = call.name == RunPythonTool.NAME
    val commandText = remember(call.arguments, isPython) {
        if (isPython) call.arguments.optionalString("code").orEmpty()
        else call.arguments.optionalString("command").orEmpty()
    }
    val outputText = remember(call.result, call.status) {
        when {
            call.result != null -> ToolLook.readableResult(call)
            call.status == ToolStatus.CANCELLED -> null
            call.status == ToolStatus.DENIED -> null
            else -> null
        }
    }
    val exitCode = remember(call.result, call.status) { parseExitCode(call) }
    val isVerification = remember(commandText) { isVerificationCommand(commandText) }
    val succeeded = call.status == ToolStatus.DONE && (exitCode == null || exitCode == 0)
    val failed = call.status == ToolStatus.ERROR || (exitCode != null && exitCode != 0)
    var outputExpanded by rememberSaveable(call.id) { mutableStateOf(failed || (outputText?.lines()?.size ?: 0) <= 8) }

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = scheme.surfaceContainerLowest,
        border = BorderStroke(
            1.dp,
            when {
                failed -> scheme.error.copy(alpha = 0.5f)
                isVerification && succeeded -> statusColors.success.copy(alpha = 0.5f)
                else -> scheme.outlineVariant.copy(alpha = 0.6f)
            },
        ),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            // Command / Python Header Bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(scheme.surfaceContainer)
                    .padding(start = 10.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Icon(
                    imageVector = if (isPython) MaterialSymbols.Rounded.Code else MaterialSymbols.Rounded.Terminal,
                    contentDescription = null,
                    tint = scheme.primary,
                    modifier = Modifier.size(14.dp),
                )
                Text(
                    text = if (isPython) "python3" else "$ ${commandText.lineSequence().firstOrNull().orEmpty()}",
                    style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont),
                    color = scheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (isVerification && (succeeded || failed)) {
                    val badgeColor = if (succeeded) statusColors.success else scheme.error
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(3.dp),
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(badgeColor.copy(alpha = 0.16f))
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    ) {
                        Icon(
                            imageVector = if (succeeded) MaterialSymbols.Rounded.Verified_user else MaterialSymbols.Rounded.Error,
                            contentDescription = null,
                            tint = badgeColor,
                            modifier = Modifier.size(11.dp),
                        )
                        Text(
                            text = stringResource(if (succeeded) R.string.chat_verify_pass else R.string.chat_verify_fail),
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontFamily = TacticalMonoFont,
                                fontSize = 9.5.sp,
                                fontWeight = FontWeight.Bold,
                            ),
                            color = badgeColor,
                        )
                    }
                }
                if (exitCode != null) {
                    val codeColor = if (exitCode == 0) statusColors.success else scheme.error
                    Text(
                        text = "EXIT $exitCode",
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontFamily = TacticalMonoFont,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                        ),
                        color = codeColor,
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(codeColor.copy(alpha = 0.16f))
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                }
                if (!outputText.isNullOrBlank()) {
                    IconButton(
                        onClick = { scope.launch { clipboard.copyText(outputText) } },
                        modifier = Modifier.size(28.dp),
                    ) {
                        Icon(
                            MaterialSymbols.Rounded.Content_copy,
                            contentDescription = stringResource(R.string.chat_copy),
                            tint = scheme.onSurfaceVariant,
                            modifier = Modifier.size(14.dp),
                        )
                    }
                }
            }

            if (isPython && commandText.isNotBlank()) {
                Text(
                    text = commandText.take(600),
                    style = MaterialTheme.typography.bodySmall.copy(
                        fontFamily = TacticalMonoFont,
                        fontSize = 11.sp,
                    ),
                    color = scheme.onSurface.copy(alpha = 0.85f),
                    maxLines = 6,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                )
            }

            if (!outputText.isNullOrBlank()) {
                val lineCount = outputText.lines().size
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { outputExpanded = !outputExpanded }
                        .padding(horizontal = 10.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = stringResource(R.string.chat_receipt_output_lines, lineCount),
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                        color = scheme.onSurfaceVariant,
                    )
                    Icon(
                        imageVector = if (outputExpanded) MaterialSymbols.Rounded.Expand_less else MaterialSymbols.Rounded.Expand_more,
                        contentDescription = null,
                        tint = scheme.onSurfaceVariant,
                        modifier = Modifier.size(16.dp),
                    )
                }
                if (outputExpanded) {
                    Text(
                        text = outputText,
                        style = MaterialTheme.typography.bodySmall.copy(
                            fontFamily = TacticalMonoFont,
                            fontSize = 11.sp,
                        ),
                        color = if (failed) scheme.error else scheme.onSurfaceVariant,
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(scheme.surfaceContainerLow.copy(alpha = 0.6f))
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                    )
                }
            }
        }
    }
}

internal fun parseExitCode(call: ToolCallUi): Int? {
    val raw = call.result ?: return null
    val match = EXIT_CODE_REGEX.find(raw)
    if (match != null) return match.groupValues[1].toIntOrNull()
    return when (call.status) {
        ToolStatus.DONE -> 0
        ToolStatus.ERROR -> 1
        else -> null
    }
}

internal fun isVerificationCommand(command: String): Boolean = VERIFY_COMMAND_REGEX.containsMatchIn(command.lowercase())

private val EXIT_CODE_REGEX = Regex("""(?:exit(?:\s+code|\s+status)?|exited with(?:\s+code)?)\s*[:=]?\s*(-?\d+)""", RegexOption.IGNORE_CASE)
private val VERIFY_COMMAND_REGEX = Regex("""\b(pytest|unittest|gradlew?|mvn|npm\s+(?:run\s+)?(?:test|lint|build|typecheck)|yarn\s+(?:test|lint|build)|pnpm\s+(?:test|lint|build)|cargo\s+(?:test|check|clippy)|go\s+test|jest|vitest|ruff|mypy|flake8|eslint|tsc|ktlint)\b""")
private const val MAX_INLINE_DIFF_LINES = 24

private fun workSummary(work: ReplyPart.Work): UiText {
    val calls = work.calls
    if (calls.isEmpty()) return UiText.Resource(R.string.chat_reasoning)
    val actions = UiText.Plural(R.plurals.chat_tool_group_actions, calls.size, listOf(calls.size))
    val base = if (work.steps.any { it is WorkStep.Thought }) UiText.Resource(R.string.chat_work_with_reasoning, listOf(actions)) else actions
    val failed = calls.count { it.status == ToolStatus.ERROR }
    return if (failed == 0) base else UiText.Resource(R.string.chat_tool_group_with_failures, listOf(base, failed))
}

@Composable
private fun PulseDot(color: Color) {
    val transition = rememberInfiniteTransition(label = "work-pulse")
    val alpha by transition.animateFloat(
        initialValue = 0.35f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(900, easing = LinearEasing), RepeatMode.Reverse),
        label = "pulse-alpha",
    )
    Box(contentAlignment = Alignment.Center, modifier = Modifier.size(StepIconSize)) {
        Box(
            modifier = Modifier
                .size(12.dp)
                .graphicsLayer { this.alpha = (1f - alpha) * 0.45f }
                .clip(CircleShape)
                .background(color),
        )
        Box(
            modifier = Modifier
                .size(7.dp)
                .graphicsLayer { this.alpha = alpha }
                .clip(CircleShape)
                .background(color),
        )
    }
}

@Composable
private fun StepIcon(icon: ImageVector) {
    Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(StepIconSize))
}

@Composable
private fun StatusMark(status: ToolStatus) {
    val scheme = MaterialTheme.colorScheme
    val statusColors = LocalStatusColors.current
    when (status) {
        ToolStatus.AWAITING_APPROVAL -> Icon(
            MaterialSymbols.Rounded.Shield_question,
            contentDescription = stringResource(R.string.chat_tool_status_awaiting),
            tint = statusColors.warning,
            modifier = Modifier.size(StepIconSize),
        )
        ToolStatus.RUNNING -> PulseDot(scheme.primary)
        ToolStatus.DONE -> Icon(
            MaterialSymbols.Rounded.Check_circle,
            contentDescription = stringResource(R.string.chat_tool_status_done),
            tint = statusColors.success,
            modifier = Modifier.size(StepIconSize),
        )
        ToolStatus.ERROR -> Icon(
            MaterialSymbols.Rounded.Error,
            contentDescription = stringResource(R.string.chat_tool_status_error),
            tint = scheme.error,
            modifier = Modifier.size(StepIconSize),
        )
        ToolStatus.DENIED -> Icon(
            MaterialSymbols.Rounded.Block,
            contentDescription = stringResource(R.string.chat_tool_status_denied),
            tint = scheme.onSurfaceVariant,
            modifier = Modifier.size(StepIconSize),
        )
        ToolStatus.CANCELLED -> Icon(
            MaterialSymbols.Rounded.Cancel,
            contentDescription = stringResource(R.string.chat_tool_status_cancelled),
            tint = scheme.onSurfaceVariant,
            modifier = Modifier.size(StepIconSize),
        )
    }
}

@Composable
private fun Detail(label: String, text: String) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
        Text(
            text,
            style = MaterialTheme.typography.bodySmall.copy(fontFamily = TacticalMonoFont),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

internal val StepIconSize = 16.dp

internal fun readableArguments(arguments: JsonObject): String = arguments.entries.joinToString("\n") { (key, value) ->
    "$key: ${(value as? JsonPrimitive)?.content ?: value.toString()}"
}

@Composable
private fun ToolLook.titleText(): String = title.asString().trim()

internal fun ToolCallUi.title(): UiText = ToolLook.of(this).title

private data class ToolLook(val icon: ImageVector, val title: UiText) {
    companion object {
        private const val MAX_RESULT_CHARS = 3_000
        private const val COMMAND_PREVIEW_CHARS = 48
        private val json = Json { ignoreUnknownKeys = true }

        fun of(call: ToolCallUi): ToolLook {
            val running = call.status == ToolStatus.RUNNING || call.status == ToolStatus.AWAITING_APPROVAL
            val args = call.arguments
            val title = when (call.name) {
                WebSearchTool.NAME -> UiText.Resource(
                    if (running) R.string.chat_tool_searching else R.string.chat_tool_search,
                    listOf(quoted(args.optionalString("query"))),
                )
                ReadWebpageTool.NAME -> UiText.Resource(
                    if (running) R.string.chat_tool_reading_page else R.string.chat_tool_page,
                    listOf(args.optionalString("url")?.let(::hostOf).orEmpty()),
                )
                WeatherTool.NAME -> UiText.Resource(R.string.chat_tool_weather, listOf(args.optionalString("location").orEmpty()))
                ReadScreenTool.NAME -> UiText.Resource(if (running) R.string.chat_tool_reading_screen else R.string.chat_tool_screen)
                PhoneScreenTool.NAME -> UiText.Resource(if (running) R.string.chat_tool_looking_phone else R.string.chat_tool_looked_phone)
                PhoneScreenshotTool.NAME -> UiText.Resource(if (running) R.string.chat_tool_shooting_phone else R.string.chat_tool_shot_phone)
                PhoneActionTool.NAME -> UiText.Resource(R.string.chat_tool_phone_action, listOf(phoneStep(args)))
                PhoneHandoffTool.NAME -> UiText.Resource(R.string.chat_tool_phone_handoff, listOf(args.optionalString("reason").orEmpty()))
                RunCommandTool.NAME -> UiText.Resource(
                    if (running) R.string.chat_tool_running_command else R.string.chat_tool_command,
                    listOf(args.optionalString("command")?.lineSequence()?.first()?.take(COMMAND_PREVIEW_CHARS).orEmpty()),
                )
                ShowChartTool.NAME -> UiText.Resource(R.string.chat_tool_chart, listOf(args.optionalString("title").orEmpty()))
                ShowDiagramTool.NAME -> UiText.Resource(R.string.chat_tool_diagram, listOf(args.optionalString("title").orEmpty()))
                RunPythonTool.NAME -> UiText.Resource(if (running) R.string.chat_tool_running_python else R.string.chat_tool_python)
                ListFilesTool.NAME -> UiText.Resource(R.string.chat_tool_list_files, listOf(fileName(args.optionalString("path"))))
                ReadFileTool.NAME -> UiText.Resource(
                    if (running) R.string.chat_tool_reading_file else R.string.chat_tool_file,
                    listOf(fileName(args.optionalString("path"))),
                )
                WriteFileTool.NAME -> UiText.Resource(
                    if (running) R.string.chat_tool_writing_file else R.string.chat_tool_wrote_file,
                    listOf(fileName(args.optionalString("path"))),
                )
                EditFileTool.NAME -> UiText.Resource(
                    if (running) R.string.chat_tool_editing_file else R.string.chat_tool_edited_file,
                    listOf(fileName(args.optionalString("path"))),
                )
                SendFilesTool.NAME -> UiText.Plural(R.plurals.chat_tool_sent_files, args.optionalArray("paths").size, listOf(args.optionalArray("paths").size))
                else -> ToolCatalog.of(call.name).title
            }
            return ToolLook(ToolCatalog.of(call.name).icon, title)
        }

        fun readableResult(call: ToolCallUi): String {
            val raw = call.result.orEmpty()
            val search = if (call.name == WebSearchTool.NAME) runCatching { json.decodeFromString(SearchResults.serializer(), raw) }.getOrNull() else null
            val text = search?.results?.joinToString("\n") { "• ${it.title}\n  ${it.url}" } ?: raw
            return if (text.length > MAX_RESULT_CHARS) text.take(MAX_RESULT_CHARS) + "…" else text
        }

        private fun phoneStep(args: JsonObject): String = PhoneSay.clean(args.optionalString("say")) ?: listOfNotNull(
            args.optionalString("action")?.replace('_', ' '),
            args.optionalString("app") ?: args.optionalString("key") ?: args.optionalString("direction"),
            args.optionalInt("element")?.let { "#$it" },
            args.optionalString("text")?.let { "\"${it.take(COMMAND_PREVIEW_CHARS)}\"" },
        ).joinToString(" ")

        private fun quoted(value: String?): UiText = value?.let { UiText.Resource(R.string.chat_tool_quoted, listOf(it)) } ?: UiText.Raw("")

        private fun fileName(path: String?): String = path?.trimEnd('/')?.substringAfterLast('/')?.ifEmpty { path }.orEmpty()

        private fun hostOf(url: String) = runCatching { URI(url).host?.removePrefix("www.") }.getOrNull() ?: url
    }
}
