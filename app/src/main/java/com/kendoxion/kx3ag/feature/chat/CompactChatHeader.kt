package com.kendoxion.kx3ag.feature.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Arrow_back
import com.composables.icons.materialsymbols.rounded.Arrow_drop_down
import com.composables.icons.materialsymbols.rounded.Tune
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.ChatExecutionMode
import com.kendoxion.kx3ag.data.settings.ContextDisplay
import com.kendoxion.kx3ag.llm.models.ReasoningEffort
import com.kendoxion.kx3ag.ui.components.ChatBadge
import com.kendoxion.kx3ag.ui.components.GhostIcon
import com.kendoxion.kx3ag.ui.components.VendorGlyph
import com.kendoxion.kx3ag.ui.components.badgeShape
import com.kendoxion.kx3ag.ui.haptics.clickHaptics
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont

@Composable
internal fun compactHeaderHeight(): Dp = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + COMPACT_HEADER_HEIGHT

@Composable
internal fun CompactChatHeader(
    title: String,
    state: ChatUiState,
    topInset: Dp,
    onBack: () -> Unit,
    actions: ChatMenuActions,
    modifier: Modifier = Modifier,
) {
    Box(modifier.fillMaxWidth().headerFade(MaterialTheme.colorScheme.background)) {
        HeaderDecorationLayer(state.decoration, Modifier.matchParentSize())
        CompactHeaderRow(title, state, topInset, onBack, actions)
    }
}

@Composable
private fun CompactHeaderRow(
    title: String,
    state: ChatUiState,
    topInset: Dp,
    onBack: () -> Unit,
    actions: ChatMenuActions,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier
            .fillMaxWidth()
            .padding(top = topInset + 4.dp, bottom = 4.dp)
            .height(COMPACT_HEADER_ROW_HEIGHT)
            .padding(horizontal = SIDE_PADDING),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(SIDE_GAP),
    ) {
        HeaderCircle(onClick = onBack) {
            Icon(
                MaterialSymbols.Rounded.Arrow_back,
                contentDescription = stringResource(R.string.common_back),
                tint = scheme.onSurface,
                modifier = Modifier.size(20.dp),
            )
        }

        Column(
            modifier = Modifier.weight(1f),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(INCOGNITO_MARK_GAP),
            ) {
                if (state.incognito) IncognitoMark()
                if (state.executionMode != ChatExecutionMode.CHAT) {
                    val modeTag = when (state.executionMode) {
                        ChatExecutionMode.CODE -> stringResource(R.string.home_mode_code).uppercase()
                        ChatExecutionMode.PLAN -> stringResource(R.string.chat_mode_plan).uppercase()
                        ChatExecutionMode.CHAT -> ""
                    }
                    Text(
                        text = modeTag,
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontFamily = TacticalMonoFont,
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.Bold,
                        ),
                        color = if (state.executionMode == ChatExecutionMode.PLAN) scheme.tertiary else scheme.primary,
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(
                                (if (state.executionMode == ChatExecutionMode.PLAN) scheme.tertiaryContainer else scheme.primaryContainer)
                                    .copy(alpha = 0.85f),
                            )
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    )
                }
                Text(
                    title,
                    style = MaterialTheme.typography.titleSmallEmphasized,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .weight(1f, fill = false)
                        .then(if (state.isStarted) Modifier.renameOnLongPress(actions.rename) else Modifier),
                )
            }
            HeaderModelAndContextPill(
                state = state,
                onPickModel = actions.pickModel,
                onOpenContext = actions.openContext,
            )
        }

        val openOptions = actions.openOptions
        when {
            openOptions != null -> HeaderCircle(
                onClick = openOptions,
                accent = if (state.executionMode != ChatExecutionMode.CHAT || state.incognito) scheme.primary else null,
            ) {
                Icon(
                    MaterialSymbols.Rounded.Tune,
                    contentDescription = stringResource(R.string.chat_options_title),
                    tint = if (state.executionMode != ChatExecutionMode.CHAT || state.incognito) scheme.primary else scheme.onSurface,
                    modifier = Modifier.size(20.dp),
                )
            }
            state.isStarted -> HeaderAvatar(state, actions)
            else -> Spacer(Modifier.size(HEADER_BUTTON))
        }
    }
}

@Composable
internal fun IncognitoMark() {
    Icon(
        GhostIcon,
        contentDescription = stringResource(R.string.incognito_title),
        tint = MaterialTheme.colorScheme.primary,
        modifier = Modifier.size(INCOGNITO_MARK_SIZE),
    )
}

@Composable
private fun HeaderModelAndContextPill(
    state: ChatUiState,
    onPickModel: () -> Unit,
    onOpenContext: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val statusColors = LocalStatusColors.current
    val meter = state.context.takeIf { state.isStarted && state.contextDisplay != ContextDisplay.MENU }
    val model = state.modelName?.let(ModelDisplayName::short) ?: stringResource(R.string.chat_change_model)
    val effort = state.selection?.reasoningEffort
    val hasReasoning = effort != null && effort != ReasoningEffort.NONE

    Kx3GlassSurface(
        shape = CircleShape,
        color = scheme.surfaceContainerLow,
        chrome = true,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
                modifier = Modifier
                    .weight(1f, fill = false)
                    .clip(CircleShape)
                    .clickable(onClick = onPickModel)
                    .padding(start = 6.dp, end = 4.dp, top = 2.dp, bottom = 2.dp),
            ) {
                VendorGlyph(state.modelFamily, size = MODEL_GLYPH, tint = scheme.primary)
                Text(
                    text = model,
                    style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                    color = scheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                if (hasReasoning) {
                    Box(
                        modifier = Modifier
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(statusColors.warning),
                    )
                }
                Icon(
                    MaterialSymbols.Rounded.Arrow_drop_down,
                    contentDescription = stringResource(R.string.chat_change_model),
                    tint = scheme.onSurfaceVariant,
                    modifier = Modifier.size(16.dp),
                )
            }

            if (meter != null) {
                val description = meter.description()
                Box(
                    modifier = Modifier
                        .size(width = 1.dp, height = 12.dp)
                        .background(scheme.outlineVariant.copy(alpha = 0.7f)),
                )
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .clickable(onClick = onOpenContext)
                        .semantics { contentDescription = description }
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    ContextRing(meter.fraction, SUBTITLE_RING)
                    if (state.contextDisplay == ContextDisplay.NUMBERS) {
                        Text(
                            text = meter.tokenLabel(),
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontFamily = TacticalMonoFont,
                                fontSize = 10.sp,
                                fontFeatureSettings = "tnum",
                            ),
                            color = scheme.onSurfaceVariant,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun HeaderAvatar(state: ChatUiState, actions: ChatMenuActions) {
    var open by rememberSaveable { mutableStateOf(false) }
    Box {
        Box(
            Modifier
                .size(HEADER_BUTTON)
                .clip(state.look.badgeShape())
                .combinedClickable(
                    onClickLabel = stringResource(R.string.chat_more_options),
                    onLongClickLabel = stringResource(R.string.chat_look_title),
                    onLongClick = actions.look,
                    onClick = { open = true },
                ),
            contentAlignment = Alignment.Center,
        ) {
            ChatBadge(state.look, size = AVATAR_SIZE)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Modifier.clickHaptics()) {
            ChatMenuItems(state, actions) { open = false }
        }
    }
}

@Composable
internal fun Modifier.renameOnLongPress(rename: () -> Unit): Modifier = this
    .clip(MaterialTheme.shapes.small)
    .combinedClickable(onLongClickLabel = stringResource(R.string.home_rename), onLongClick = rename, onClick = {})

@Composable
private fun HeaderCircle(
    onClick: () -> Unit,
    accent: Color? = null,
    content: @Composable () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    Kx3GlassSurface(
        onClick = onClick,
        shape = CircleShape,
        color = colors.surfaceContainerLow,
        accentBorder = accent,
        chrome = true,
        modifier = Modifier.size(HEADER_BUTTON),
    ) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.size(HEADER_BUTTON)) { content() }
    }
}

private fun Modifier.headerFade(color: Color): Modifier = drawBehind {
    val total = size.height + FADE_HEIGHT.toPx()
    drawRect(
        brush = Brush.verticalGradient(
            colorStops = arrayOf(
                0f to color.copy(alpha = TOP_ALPHA),
                size.height / total to color.copy(alpha = BAND_ALPHA),
                1f to color.copy(alpha = 0f),
            ),
            startY = 0f,
            endY = total,
        ),
        size = Size(size.width, total),
    )
}

private val COMPACT_HEADER_HEIGHT = 66.dp
private val COMPACT_HEADER_ROW_HEIGHT = 58.dp
private val HEADER_BUTTON = 42.dp
private val AVATAR_SIZE = 38.dp
private val SIDE_PADDING = 10.dp
private val SIDE_GAP = 6.dp
private val MODEL_GLYPH = 13.dp
private val SUBTITLE_RING = 12.dp
private val FADE_HEIGHT = 24.dp
private val INCOGNITO_MARK_SIZE = 16.dp
private val INCOGNITO_MARK_GAP = 5.dp
private const val TOP_ALPHA = 0.96f
private const val BAND_ALPHA = 0.86f
