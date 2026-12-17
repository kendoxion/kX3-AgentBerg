package com.kendoxion.kx3ag.feature.chat

import com.kendoxion.kx3ag.ui.components.AnimatedIcon
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.window.PopupProperties
import androidx.compose.ui.window.Popup
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.runtime.mutableIntStateOf
import android.net.Uri
import android.os.SystemClock
import androidx.compose.runtime.mutableLongStateOf
import androidx.annotation.StringRes
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.content.MediaType
import androidx.compose.foundation.content.ReceiveContentListener
import androidx.compose.foundation.content.consume
import androidx.compose.foundation.content.contentReceiver
import androidx.compose.foundation.content.hasMediaType
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.KeyboardActionHandler
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.input.delete
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Arrow_upward
import com.composables.icons.materialsymbols.rounded.Attach_file
import com.composables.icons.materialsymbols.rounded.Build
import com.composables.icons.materialsymbols.rounded.Check
import com.composables.icons.materialsymbols.rounded.Check_circle
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Mic
import com.composables.icons.materialsymbols.rounded.Pause
import com.composables.icons.materialsymbols.rounded.Play_arrow
import com.composables.icons.materialsymbols.rounded.Rocket_launch
import com.composables.icons.materialsymbols.rounded.Warning
import com.composables.icons.materialsymbols.roundedfilled.Stop
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.conversation.GoalState
import com.kendoxion.kx3ag.conversation.GoalStatus
import com.kendoxion.kx3ag.data.attachments.Attachment
import com.kendoxion.kx3ag.ui.text.QuoteMarks
import com.kendoxion.kx3ag.ui.haptics.clickHaptics
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import com.kendoxion.kx3ag.voice.DictationState
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.height

private val InlineShape = RoundedCornerShape(percent = 50)
private val StackedShape = RoundedCornerShape(28.dp)
private val SUGGESTIONS_GAP = 8.dp
private const val MAX_VISIBLE_LINES = 8
private const val SENT_FADE_MS = 160

@Composable
fun ChatInput(
    text: String,
    onTextChange: (String) -> Unit,
    isStreaming: Boolean,
    canSend: Boolean,
    onSend: () -> Unit,
    onStop: () -> Unit,
    modifier: Modifier = Modifier,
    attachments: List<Attachment> = emptyList(),
    isImporting: Boolean = false,
    onAttach: (() -> Unit)? = null,
    attachIcon: ImageVector = MaterialSymbols.Rounded.Attach_file,
    attachMenu: (@Composable ColumnScope.(close: () -> Unit) -> Unit)? = null,
    onRemoveAttachment: (Attachment) -> Unit = {},
    onPasteImages: ((List<Uri>) -> Unit)? = null,
    dictation: DictationControls? = null,
    focusRequester: FocusRequester = remember { FocusRequester() },
    onLetterTyped: (Offset) -> Unit = {},
    steerable: Boolean = false,
    skills: List<SlashEntry> = emptyList(),
    queue: QueueControls? = null,
    enterToSend: Boolean = false,
) {
    val haptics = rememberHaptics()
    val slashMatches = SlashCommands.matches(text, skills)
    val dictationState = dictation?.state ?: DictationState.Idle
    val isDictating = dictationState != DictationState.Idle
    val steering = steerable && isStreaming && canSend && !isDictating
    val action = when {
        isStreaming && !steering -> ComposerAction.STOP
        dictationState is DictationState.Recording -> ComposerAction.FINISH_DICTATION
        canSend || dictation == null || dictationState == DictationState.Transcribing -> ComposerAction.SEND
        else -> ComposerAction.DICTATE
    }
    var wrappedAt by remember { mutableStateOf<Int?>(null) }
    val settledAt = ComposerStacking.settle(wrappedAt, text)
    if (settledAt != wrappedAt) wrappedAt = settledAt
    val stacked = ComposerStacking.isStacked(settledAt, text) && !isDictating
    var sentText by remember { mutableStateOf<String?>(null) }
    var focused by remember { mutableStateOf(false) }
    var attachOpen by remember { mutableStateOf(false) }
    var attachClosedAt by remember { mutableLongStateOf(0L) }
    val leading: (() -> Unit)? = when {
        isDictating -> dictation?.onCancel
        attachMenu != null -> ({
            if (attachOpen) {
                attachOpen = false
            } else if (SystemClock.uptimeMillis() - attachClosedAt > REOPEN_GUARD_MS) {
                attachOpen = true
            }
        })
        else -> onAttach
    }

    val leadingButton = @Composable {
        leading?.let { click ->
            Box {
                LeadingButton(isDictating, attachIcon, click, open = attachMenu != null && attachOpen)
                if (attachMenu != null) {
                    DropdownMenu(
                        expanded = attachOpen && !isDictating,
                        onDismissRequest = {
                            attachOpen = false
                            attachClosedAt = SystemClock.uptimeMillis()
                        },
                        modifier = Modifier.clickHaptics(),
                        properties = PopupProperties(focusable = false),
                    ) {
                        attachMenu { attachOpen = false }
                    }
                }
            }
        }
    }
    val actionButton = @Composable {
        if (steering) {
            StopButton(onClick = { haptics.confirm(); onStop() })
            Spacer(Modifier.width(SIDE_BUTTON_GAP))
            QueueSteerPill(
                onClick = {
                    haptics.confirm()
                    sentText = QuoteMarks.plain(text).ifBlank { null }
                    onSend()
                },
            )
        } else {
            ActionButton(
                action = action,
                enabled = action != ComposerAction.SEND || (canSend && !isDictating),
                onClick = {
                    haptics.confirm()
                    when (action) {
                        ComposerAction.STOP -> onStop()
                        ComposerAction.SEND -> {
                            sentText = QuoteMarks.plain(text).ifBlank { null }
                            onSend()
                        }
                        ComposerAction.DICTATE -> dictation?.onStart?.invoke()
                        ComposerAction.FINISH_DICTATION -> dictation?.onFinish?.invoke()
                    }
                },
            )
        }
    }
    val field = @Composable { fieldModifier: Modifier ->
        if (isDictating && dictation != null) {
            DictationStrip(dictationState, onDismissError = dictation.onDismissError, modifier = fieldModifier)
        } else {
            Box(fieldModifier) {
                MessageField(
                    text = text,
                    onTextChange = onTextChange,
                    focusRequester = focusRequester,
                    onLineCount = { lines, laidOut -> wrappedAt = ComposerStacking.wrappedAfter(wrappedAt, laidOut, lines) },
                    onLetterTyped = onLetterTyped,
                    onPasteImages = onPasteImages,
                    enterToSend = enterToSend,
                    canSend = canSend && !isDictating,
                    onSend = {
                        haptics.confirm()
                        sentText = QuoteMarks.plain(text).ifBlank { null }
                        onSend()
                    },
                    modifier = Modifier.fillMaxWidth().onFocusChanged { focused = it.isFocused },
                )
                sentText?.let { SentTextFade(it, onFaded = { sentText = null }) }
            }
        }
    }

    var composerWidth by remember { mutableIntStateOf(0) }
    val scheme = MaterialTheme.colorScheme
    val composerFill = if (scheme.isDarkScheme) scheme.surfaceContainerLow else scheme.surfaceContainerHigh
    val composerBorderColor by animateColorAsState(
        targetValue = if (focused) scheme.primary.copy(alpha = 0.68f) else scheme.outlineVariant.copy(alpha = 0.72f),
        label = "composer-border",
    )
    val composerBorderWidth by animateDpAsState(
        targetValue = if (focused) 1.35.dp else 1.dp,
        label = "composer-border-width",
    )
    Box(modifier.fillMaxWidth().onSizeChanged { composerWidth = it.width }) {
        Kx3GlassSurface(
            shape = if (stacked || attachments.isNotEmpty() || isImporting || queue?.items?.isNotEmpty() == true) StackedShape else InlineShape,
            color = composerFill,
            border = BorderStroke(composerBorderWidth, composerBorderColor),
            chrome = true,
            shadowElevation = if (focused) 10.dp else 4.dp,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(COMPOSER_INSET).animateContentSize()) {
                if (queue != null && queue.items.isNotEmpty()) QueueStrip(queue)
                if (attachments.isNotEmpty() || isImporting) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 6.dp, top = 6.dp, end = 6.dp, bottom = 4.dp)) {
                        AttachmentStrip(attachments, onRemove = onRemoveAttachment, modifier = Modifier.weight(1f, fill = false))
                        if (isImporting) CircularProgressIndicator(Modifier.padding(start = 8.dp).size(20.dp), strokeWidth = 2.dp)
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (!stacked) leadingButton()
                    field(Modifier.weight(1f).padding(start = if (stacked || leading == null) FIELD_SIDE_INSET else 0.dp, end = if (stacked) FIELD_SIDE_INSET else 4.dp))
                    if (!stacked) actionButton()
                }
                if (stacked) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        leadingButton()
                        Spacer(Modifier.weight(1f))
                        actionButton()
                    }
                }
            }
        }
        if (slashMatches.isNotEmpty() && composerWidth > 0) {
            val density = LocalDensity.current
            val positioner = remember(density) { AboveAnchorPositioner(with(density) { SUGGESTIONS_GAP.roundToPx() }) }
            Popup(popupPositionProvider = positioner, properties = PopupProperties(focusable = false)) {
                SlashSuggestions(
                    slashMatches,
                    onPick = { onTextChange(SlashCommands.insertion(it)) },
                    modifier = Modifier.width(with(density) { composerWidth.toDp() }),
                )
            }
        }
    }
}

@Composable
private fun BoxScope.SentTextFade(text: String, onFaded: () -> Unit) {
    val alpha = remember(text) { Animatable(1f) }
    val colors = MaterialTheme.colorScheme
    LaunchedEffect(text) {
        alpha.animateTo(0f, tween(SENT_FADE_MS))
        onFaded()
    }
    Box(
        Modifier
            .matchParentSize()
            .graphicsLayer { this.alpha = alpha.value }
            .background(if (colors.isDarkScheme) colors.surfaceContainerLow else colors.surfaceContainerHigh),
        contentAlignment = Alignment.CenterStart,
    ) {
        Text(
            text,
            style = MaterialTheme.typography.bodyLarge,
            color = colors.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(vertical = FIELD_VERTICAL_INSET),
        )
    }
}

@Composable
private fun StopButton(onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    FilledIconButton(
        onClick = onClick,
        shape = CircleShape,
        colors = IconButtonDefaults.filledIconButtonColors(
            containerColor = scheme.error,
            contentColor = scheme.onError,
        ),
        modifier = Modifier.size(ACTION_SIZE),
    ) {
        Icon(MaterialSymbols.RoundedFilled.Stop, contentDescription = stringResource(R.string.chat_stop))
    }
}

/**
 * Sage-tinted Queue / Steer pill shown alongside Stop while assistant is streaming and user types.
 */
@Composable
private fun QueueSteerPill(onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = scheme.primaryContainer,
        contentColor = scheme.onPrimaryContainer,
        border = BorderStroke(1.dp, scheme.primary.copy(alpha = 0.55f)),
        modifier = Modifier.height(ACTION_SIZE),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier.padding(horizontal = 12.dp),
        ) {
            Icon(
                imageVector = MaterialSymbols.Rounded.Arrow_upward,
                contentDescription = stringResource(R.string.chat_queue_steer),
                modifier = Modifier.size(16.dp),
            )
            Text(
                text = stringResource(R.string.chat_queue_steer),
                style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold),
                maxLines = 1,
            )
        }
    }
}

/**
 * Floating Active Task / Goal telemetry pill docked cleanly above the composer while streaming.
 */
@Composable
internal fun ActiveTaskPill(
    label: String,
    stepBadge: String?,
    onStop: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Kx3GlassSurface(
        shape = CircleShape,
        color = scheme.surfaceContainer,
        accentBorder = scheme.primary.copy(alpha = 0.45f),
        chrome = true,
        modifier = modifier.fillMaxWidth().padding(bottom = 6.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 12.dp, end = 6.dp, top = 5.dp, bottom = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            CircularProgressIndicator(
                modifier = Modifier.size(14.dp),
                strokeWidth = 2.dp,
                color = scheme.primary,
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                color = scheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            if (!stepBadge.isNullOrBlank()) {
                Text(
                    text = stepBadge,
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontFamily = TacticalMonoFont,
                        fontWeight = FontWeight.SemiBold,
                    ),
                    color = scheme.primary,
                )
            }
            Surface(
                onClick = onStop,
                shape = CircleShape,
                color = scheme.errorContainer,
                contentColor = scheme.onErrorContainer,
            ) {
                Text(
                    text = stringResource(R.string.chat_stop),
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                )
            }
        }
    }
}

/**
 * Floating Goal Progress Pill docked cleanly above `ChatInput`:
 * shows live turn progress (`Goal 3/8`), milestone progress (`2/4`), status badge,
 * and 1-tap Pause / Resume / Stop controls.
 */
@Composable
internal fun GoalProgressPill(
    goal: GoalState,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onStop: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val statusColors = LocalStatusColors.current
    val accent = when (goal.status) {
        GoalStatus.RUNNING -> scheme.primary
        GoalStatus.PAUSED -> statusColors.warning
        GoalStatus.DONE -> statusColors.success
        GoalStatus.BLOCKED -> scheme.error
        GoalStatus.STOPPED -> scheme.outline
    }
    val turnDisplay = if (goal.status == GoalStatus.RUNNING) (goal.currentTurn + 1).coerceAtMost(goal.maxTurns) else goal.currentTurn
    val milestonesBadge = if (goal.milestones.isNotEmpty()) " · ${goal.completedCount}/${goal.milestones.size}" else ""
    val headerMono = stringResource(R.string.goal_pill_turns, turnDisplay, goal.maxTurns) + milestonesBadge

    Kx3GlassSurface(
        shape = RoundedCornerShape(18.dp),
        color = scheme.surfaceContainer,
        accentBorder = accent.copy(alpha = 0.5f),
        chrome = true,
        modifier = modifier.fillMaxWidth().padding(bottom = 6.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 12.dp, end = 6.dp, top = 7.dp, bottom = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            when (goal.status) {
                GoalStatus.RUNNING -> CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    strokeWidth = 2.dp,
                    color = accent,
                )
                GoalStatus.DONE -> Icon(
                    MaterialSymbols.Rounded.Check_circle,
                    contentDescription = null,
                    tint = accent,
                    modifier = Modifier.size(18.dp),
                )
                GoalStatus.PAUSED -> Icon(
                    MaterialSymbols.Rounded.Pause,
                    contentDescription = null,
                    tint = accent,
                    modifier = Modifier.size(18.dp),
                )
                GoalStatus.BLOCKED, GoalStatus.STOPPED -> Icon(
                    MaterialSymbols.Rounded.Warning,
                    contentDescription = null,
                    tint = accent,
                    modifier = Modifier.size(18.dp),
                )
            }

            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = headerMono,
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontFamily = TacticalMonoFont,
                            fontWeight = FontWeight.Bold,
                        ),
                        color = accent,
                        maxLines = 1,
                    )
                    val statusTag = when (goal.status) {
                        GoalStatus.RUNNING -> stringResource(R.string.goal_status_running)
                        GoalStatus.PAUSED -> stringResource(R.string.goal_status_paused)
                        GoalStatus.DONE -> stringResource(R.string.goal_status_done)
                        GoalStatus.BLOCKED -> stringResource(R.string.goal_status_blocked)
                        GoalStatus.STOPPED -> stringResource(R.string.goal_status_stopped)
                    }
                    Surface(
                        shape = CircleShape,
                        color = accent.copy(alpha = 0.16f),
                    ) {
                        Text(
                            text = statusTag,
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = accent,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp),
                        )
                    }
                }
                Text(
                    text = goal.lastReason.ifBlank { goal.goal },
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            when (goal.status) {
                GoalStatus.RUNNING -> {
                    IconButton(onClick = onPause, modifier = Modifier.size(34.dp)) {
                        Icon(MaterialSymbols.Rounded.Pause, contentDescription = stringResource(R.string.goal_action_pause), tint = statusColors.warning, modifier = Modifier.size(18.dp))
                    }
                    IconButton(onClick = onStop, modifier = Modifier.size(34.dp)) {
                        Icon(MaterialSymbols.RoundedFilled.Stop, contentDescription = stringResource(R.string.chat_stop), tint = scheme.error, modifier = Modifier.size(18.dp))
                    }
                }
                GoalStatus.PAUSED, GoalStatus.BLOCKED -> {
                    Surface(
                        onClick = onResume,
                        shape = CircleShape,
                        color = scheme.primaryContainer,
                        contentColor = scheme.onPrimaryContainer,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(3.dp),
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                        ) {
                            Icon(MaterialSymbols.Rounded.Play_arrow, contentDescription = null, modifier = Modifier.size(14.dp))
                            Text(stringResource(R.string.goal_action_resume), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                        }
                    }
                    IconButton(onClick = onStop, modifier = Modifier.size(34.dp)) {
                        Icon(MaterialSymbols.Rounded.Close, contentDescription = stringResource(R.string.common_close), tint = scheme.onSurfaceVariant, modifier = Modifier.size(17.dp))
                    }
                }
                GoalStatus.DONE, GoalStatus.STOPPED -> {
                    IconButton(onClick = onDismiss, modifier = Modifier.size(34.dp)) {
                        Icon(MaterialSymbols.Rounded.Close, contentDescription = stringResource(R.string.common_close), tint = scheme.onSurfaceVariant, modifier = Modifier.size(17.dp))
                    }
                }
            }
        }
    }
}

/**
 * 1-tap "Execute Plan" action card shown in PLAN mode right below an architectural plan,
 * supporting Dual-Model Planning (switching to an optional configured Builder model on execute).
 */
@Composable
internal fun ExecutePlanActionCard(
    builderModelShort: String?,
    onExecutePlan: (useBuilder: Boolean) -> Unit,
    onPickBuilderModel: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Kx3GlassSurface(
        shape = RoundedCornerShape(18.dp),
        color = scheme.surfaceContainer,
        accentBorder = scheme.primary.copy(alpha = 0.5f),
        chrome = true,
        modifier = modifier.fillMaxWidth().padding(bottom = 6.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(
                MaterialSymbols.Rounded.Rocket_launch,
                contentDescription = null,
                tint = scheme.primary,
                modifier = Modifier.size(18.dp),
            )
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(
                    text = stringResource(R.string.plan_ready_title),
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurface,
                    maxLines = 1,
                )
                Text(
                    text = if (builderModelShort != null) {
                        stringResource(R.string.plan_builder_selected, builderModelShort)
                    } else {
                        stringResource(R.string.plan_ready_subtitle)
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Surface(
                onClick = onPickBuilderModel,
                shape = CircleShape,
                color = scheme.surfaceContainerHigh,
                contentColor = scheme.onSurfaceVariant,
            ) {
                Icon(
                    MaterialSymbols.Rounded.Build,
                    contentDescription = stringResource(R.string.plan_pick_builder),
                    modifier = Modifier.padding(7.dp).size(15.dp),
                )
            }
            Surface(
                onClick = { onExecutePlan(builderModelShort != null) },
                shape = CircleShape,
                color = scheme.primary,
                contentColor = scheme.onPrimary,
            ) {
                Text(
                    text = stringResource(R.string.plan_execute_btn),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                )
            }
        }
    }
}

@Composable
private fun LeadingButton(isDictating: Boolean, attachIcon: ImageVector, onClick: () -> Unit, open: Boolean) {
    val turn by animateFloatAsState(if (open) OPEN_TURN else 0f, spring(dampingRatio = 0.7f, stiffness = 420f), label = "attach-turn")
    IconButton(onClick = onClick, shapes = IconButtonDefaults.shapes()) {
        AnimatedIcon(
            if (isDictating) MaterialSymbols.Rounded.Close else attachIcon,
            contentDescription = stringResource(if (isDictating) R.string.dictation_cancel else R.string.chat_attach_file),
            modifier = Modifier.rotate(turn),
        )
    }
}

private const val OPEN_TURN = 45f
private const val REOPEN_GUARD_MS = 350L

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageField(
    text: String,
    onTextChange: (String) -> Unit,
    focusRequester: FocusRequester,
    onLineCount: (lineCount: Int, laidOutText: String) -> Unit,
    onLetterTyped: (Offset) -> Unit,
    onPasteImages: ((List<Uri>) -> Unit)?,
    enterToSend: Boolean,
    canSend: Boolean,
    onSend: () -> Unit,
    modifier: Modifier,
) {
    val colors = MaterialTheme.colorScheme
    val style = MaterialTheme.typography.bodyLarge.copy(color = colors.onSurface)
    val caret = remember { CaretTracker() }
    val field = rememberTextFieldState(text)
    val latestText by rememberUpdatedState(text)
    val latestOnTextChange by rememberUpdatedState(onTextChange)
    val latestCanSend by rememberUpdatedState(canSend)
    val latestOnSend by rememberUpdatedState(onSend)
    val reportEdits = remember {
        InputTransformation {
            val before = originalText.toString()
            if (before.contentEquals(asCharSequence())) return@InputTransformation
            if (QuoteMarks.hasQuotes(before)) {
                val broken = QuoteMarks.brokenRanges(before, asCharSequence().toString())
                if (broken == null) {
                    revertAllChanges()
                    return@InputTransformation
                }
                broken.asReversed().forEach { delete(it.first, it.last + 1) }
            }
            val edited = asCharSequence().toString()
            caret.onEdit(before, edited)
            latestOnTextChange(edited)
        }
    }
    LaunchedEffect(text) {
        if (field.text.toString() != latestText) field.setTextAndPlaceCursorAtEnd(latestText)
    }
    val scroll = rememberScrollState()
    var layoutResult by remember { mutableStateOf<TextLayoutResult?>(null) }
    val pillStyle = rememberQuotePillStyle()
    BasicTextField(
        state = field,
        inputTransformation = reportEdits,
        outputTransformation = QuotePillsOutput,
        textStyle = style,
        lineLimits = TextFieldLineLimits.MultiLine(maxHeightInLines = MAX_VISIBLE_LINES),
        scrollState = scroll,
        cursorBrush = SolidColor(colors.primary),
        keyboardOptions = KeyboardOptions(
            capitalization = KeyboardCapitalization.Sentences,
            imeAction = if (enterToSend) ImeAction.Send else ImeAction.Default,
        ),
        onKeyboardAction = if (enterToSend) {
            KeyboardActionHandler {
                if (latestCanSend) latestOnSend()
            }
        } else {
            null
        },
        onTextLayout = { layout ->
            layout()?.let { result ->
                layoutResult = result
                onLineCount(result.lineCount, result.layoutInput.text.text)
                caret.onLayout(result)?.let(onLetterTyped)
            }
        },
        modifier = modifier
            .heightIn(min = FIELD_MIN_HEIGHT)
            .focusRequester(focusRequester)
            .quoteClipboardMenu(field) { latestOnTextChange(it) }
            .then(if (onPasteImages == null) Modifier else Modifier.contentReceiver(pastedImages(onPasteImages))),
        decorator = { inner ->
            Box(contentAlignment = Alignment.CenterStart, modifier = Modifier.padding(vertical = FIELD_VERTICAL_INSET)) {
                if (field.text.isEmpty()) Text(stringResource(R.string.chat_input_placeholder), style = style, color = colors.onSurfaceVariant)
                Box(
                    Modifier
                        .onGloballyPositioned { caret.textCoordinates = it }
                        .quotePills(
                            text = { field.text },
                            layout = { layoutResult },
                            scroll = scroll,
                            style = pillStyle,
                            onRemove = { pill ->
                                field.edit { delete(pill.span.start, pill.span.end) }
                                latestOnTextChange(field.text.toString())
                            },
                        ),
                ) { inner() }
            }
        },
    )
}

@OptIn(ExperimentalFoundationApi::class)
private fun pastedImages(onImages: (List<Uri>) -> Unit) = ReceiveContentListener { content ->
    if (!content.hasMediaType(MediaType.Image)) return@ReceiveContentListener content
    val uris = mutableListOf<Uri>()
    val rest = content.consume { item -> item.uri?.let(uris::add) == true }
    if (uris.isNotEmpty()) onImages(uris)
    rest
}

private class CaretTracker {
    var textCoordinates: LayoutCoordinates? = null
    private var pendingIndex: Int? = null

    fun onEdit(before: String, after: String) {
        val prefix = before.commonPrefixWith(after).length
        val suffix = before.substring(prefix).commonSuffixWith(after.substring(prefix)).length
        pendingIndex = after.length - suffix
    }

    fun onLayout(layout: TextLayoutResult): Offset? {
        val index = pendingIndex ?: return null
        pendingIndex = null
        val coordinates = textCoordinates?.takeIf { it.isAttached } ?: return null
        val cursor = layout.getCursorRect(index.coerceIn(0, layout.layoutInput.text.length))
        return coordinates.localToRoot(cursor.center)
    }
}

private val COMPOSER_INSET = 6.dp
private val FIELD_SIDE_INSET = 12.dp
private val FIELD_VERTICAL_INSET = 12.dp
internal val FIELD_MIN_HEIGHT = 48.dp
private val ACTION_SIZE = 48.dp
private const val LIGHT_CONTAINER_LUMINANCE = 0.5f
private val ICON_ON_LIGHT = Color(0xFF1B1B21)
private val SIDE_BUTTON_GAP = 6.dp

private val ColorScheme.isDarkScheme: Boolean
    get() = surface.luminance() < LIGHT_CONTAINER_LUMINANCE

private enum class ComposerAction(val icon: ImageVector, @StringRes val description: Int) {
    SEND(MaterialSymbols.Rounded.Arrow_upward, R.string.chat_send),
    STOP(MaterialSymbols.RoundedFilled.Stop, R.string.chat_stop),
    DICTATE(MaterialSymbols.Rounded.Mic, R.string.dictation_start),
    FINISH_DICTATION(MaterialSymbols.Rounded.Check, R.string.dictation_finish),
}

@Composable
private fun ActionButton(action: ComposerAction, enabled: Boolean, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val isStop = action == ComposerAction.STOP
    val isPrimaryAction = action == ComposerAction.SEND || action == ComposerAction.FINISH_DICTATION
    val container by animateColorAsState(
        targetValue = when {
            isStop -> scheme.error
            isPrimaryAction && enabled -> scheme.primary
            else -> scheme.surfaceContainerHighest
        },
        label = "action-container",
    )
    val content by animateColorAsState(
        targetValue = when {
            isStop -> scheme.onError
            isPrimaryAction && enabled -> if (scheme.primary.luminance() > LIGHT_CONTAINER_LUMINANCE) ICON_ON_LIGHT else scheme.onPrimary
            else -> scheme.onSurfaceVariant
        },
        label = "action-content",
    )
    val corner by animateDpAsState(
        targetValue = if (isStop || (isPrimaryAction && enabled)) 24.dp else 16.dp,
        animationSpec = spring(dampingRatio = 0.78f, stiffness = 500f),
        label = "action-corner",
    )
    FilledIconButton(
        onClick = onClick,
        enabled = enabled,
        shape = RoundedCornerShape(corner.coerceAtLeast(0.dp)),
        colors = IconButtonDefaults.filledIconButtonColors(
            containerColor = container,
            contentColor = content,
            disabledContainerColor = scheme.surfaceContainerHighest,
            disabledContentColor = scheme.onSurfaceVariant,
        ),
        modifier = Modifier.size(ACTION_SIZE),
    ) {
        AnimatedIcon(action.icon, contentDescription = stringResource(action.description))
    }
}
