package com.kendoxion.kx3ag.feature.home

import androidx.annotation.StringRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Check
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.conversation.ChatActivity
import com.kendoxion.kx3ag.data.chat.ChatLook
import com.kendoxion.kx3ag.data.settings.AgentSettings
import com.kendoxion.kx3ag.feature.chat.ModelDisplayName
import com.kendoxion.kx3ag.feature.main.MainNavBarClearance
import com.kendoxion.kx3ag.feature.main.MainTab
import com.kendoxion.kx3ag.feature.main.ScrollToTopOnReselect
import com.kendoxion.kx3ag.llm.models.ModelFamily
import com.kendoxion.kx3ag.ui.avatar.AgentLook
import com.kendoxion.kx3ag.ui.components.ChatBadge
import com.kendoxion.kx3ag.ui.components.SectionHeader
import com.kendoxion.kx3ag.ui.components.ShapeBadge
import com.kendoxion.kx3ag.ui.components.VendorGlyph
import com.kendoxion.kx3ag.ui.components.WorkingBadge
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont

private const val PRESSED_SCALE = 0.985f
private const val DRAFT_SEPARATOR = " "
private val PRESS_SPEC = spring<Float>(dampingRatio = 0.68f, stiffness = 820f)
private val FirstSectionGap = 8.dp
private val SectionGap = 20.dp
private val SegmentGap = 2.dp
private val OuterCorner = 24.dp
private val InnerCorner = 6.dp

data class RowSwipes(val right: RowAction?, val left: RowAction?)

@Composable
fun ChatList(
    groups: List<ChatGroup>,
    activity: Map<String, ChatActivity>,
    agents: AgentSettings,
    selection: Set<String>,
    swipes: RowSwipes,
    @StringRes emptyText: Int,
    contentPadding: PaddingValues,
    onClick: (String) -> Unit,
    onLongClick: (String) -> Unit,
    onAction: (RowAction, String) -> Unit,
    onSelectRange: (anchor: String, current: String) -> Unit,
    onRangeEnd: () -> Unit,
    header: @Composable () -> Unit,
) {
    val listState = rememberLazyListState()
    ScrollToTopOnReselect(MainTab.CHATS, listState)
    val scope = rememberCoroutineScope()
    val chatIds = groups.flatMap { group -> group.chats.map { it.id } }.toSet()
    val isChat by rememberUpdatedState<(Any) -> Boolean> { key -> key in chatIds }
    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .dragToSelect(listState, scope, isSelectable = { isChat(it) }, onRange = onSelectRange, onEnd = onRangeEnd),
        contentPadding = PaddingValues(
            start = 16.dp,
            end = 16.dp,
            top = contentPadding.calculateTopPadding() + 4.dp,
            bottom = contentPadding.calculateBottomPadding() + MainNavBarClearance,
        ),
        verticalArrangement = Arrangement.spacedBy(SegmentGap),
    ) {
        item(key = "filters") { header() }
        if (groups.isEmpty()) {
            item(key = "empty") {
                Text(
                    stringResource(emptyText),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(vertical = 32.dp).fillMaxWidth(),
                    textAlign = TextAlign.Center,
                )
            }
        }
        groups.forEachIndexed { groupIndex, group ->
            item(key = "header-${group.age}") {
                SectionHeader(stringResource(group.age.label), topPadding = if (groupIndex == 0) FirstSectionGap else SectionGap)
            }
            itemsIndexed(group.chats, key = { _, entry -> entry.id }) { index, entry ->
                val topStatic = if (index == 0) OuterCorner else InnerCorner
                val bottomStatic = if (index == group.chats.lastIndex) OuterCorner else InnerCorner
                val swipeShape = RoundedCornerShape(
                    topStart = topStatic,
                    topEnd = topStatic,
                    bottomStart = bottomStatic,
                    bottomEnd = bottomStatic,
                )
                val selecting = selection.isNotEmpty()
                SwipeableRow(
                    right = swipes.right.takeUnless { selecting },
                    left = swipes.left.takeUnless { selecting },
                    shape = swipeShape,
                    onAction = { onAction(it, entry.id) },
                    modifier = Modifier.animateItem(),
                ) {
                    ChatRow(
                        entry = entry,
                        activity = activity[entry.id],
                        agentLook = AgentLook.of(agents.forChat(entry.chat.agentId)),
                        selected = entry.id in selection,
                        index = index,
                        count = group.chats.size,
                        onClick = { onClick(entry.id) },
                        onLongClick = { onLongClick(entry.id) },
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ChatRow(
    entry: ChatEntry,
    activity: ChatActivity?,
    agentLook: AgentLook,
    selected: Boolean,
    index: Int,
    count: Int,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val chat = entry.chat
    val preview = previewOf(entry)
    val modelId = chat.modelId?.takeIf { it.isNotBlank() }
    val modelFamily = remember(modelId) { modelId?.let(ModelFamily::detect) }
    val modelLabel = remember(modelId) { modelId?.let(ModelDisplayName::short) }

    val interactions = remember { MutableInteractionSource() }
    val pressed by interactions.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) PRESSED_SCALE else 1f, PRESS_SPEC, label = "rowPress")
    val rounded = pressed || selected
    val spec = MaterialTheme.motionScheme.fastSpatialSpec<Dp>()
    val topCorner by animateDpAsState(if (rounded || index == 0) OuterCorner else InnerCorner, spec, label = "rowTop")
    val bottomCorner by animateDpAsState(if (rounded || index == count - 1) OuterCorner else InnerCorner, spec, label = "rowBottom")
    val shape = RoundedCornerShape(
        topStart = topCorner.coerceAtLeast(0.dp),
        topEnd = topCorner.coerceAtLeast(0.dp),
        bottomStart = bottomCorner.coerceAtLeast(0.dp),
        bottomEnd = bottomCorner.coerceAtLeast(0.dp),
    )
    val containerColor by animateColorAsState(
        targetValue = if (selected) scheme.secondaryContainer else scheme.surfaceContainerLow,
        animationSpec = MaterialTheme.motionScheme.defaultEffectsSpec(),
        label = "rowFill",
    )

    Kx3GlassSurface(
        shape = shape,
        color = containerColor,
        accentBorder = if (selected) scheme.primary else null,
        modifier = Modifier
            .fillMaxWidth()
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(shape)
            .combinedClickable(
                interactionSource = interactions,
                indication = null,
                onClick = onClick,
                onLongClick = onLongClick,
                onLongClickLabel = stringResource(R.string.home_select),
            ),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 72.dp)
                .padding(horizontal = 14.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            when {
                selected -> ShapeBadge(icon = MaterialSymbols.Rounded.Check, size = 42.dp)
                activity != null -> WorkingBadge(activity, size = 42.dp, look = agentLook)
                else -> ChatBadge(ChatLook.of(chat.iconKey, chat.colorKey, chat.shapeKey), size = 42.dp)
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = chat.title,
                        style = MaterialTheme.typography.titleMediumEmphasized,
                        color = if (selected) scheme.onSecondaryContainer else scheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        text = RelativeTime.format(entry.sortedAt, LocalConfiguration.current.locales[0]),
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontFamily = TacticalMonoFont,
                            fontFeatureSettings = "tnum",
                        ),
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                    )
                }
                if (preview != null) {
                    Text(
                        text = preview,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                if (modelLabel != null) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(scheme.surfaceContainerHigh.copy(alpha = 0.85f))
                            .border(0.75.dp, scheme.outlineVariant.copy(alpha = 0.65f), RoundedCornerShape(8.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) {
                        VendorGlyph(family = modelFamily, size = 11.dp, tint = scheme.primary)
                        Text(
                            text = modelLabel,
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontFamily = TacticalMonoFont,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Medium,
                            ),
                            color = scheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun previewOf(entry: ChatEntry): AnnotatedString? {
    val draft = entry.draft
    if (draft == null) return entry.chat.lastMessage?.let(ChatPreview::of)?.takeIf { it.isNotEmpty() }?.let(::AnnotatedString)
    val label = stringResource(R.string.home_draft_label)
    val content = ChatPreview.of(draft.text)
    val labelColor = MaterialTheme.colorScheme.error
    return buildAnnotatedString {
        withStyle(SpanStyle(color = labelColor)) { append(label) }
        if (content.isNotEmpty()) {
            append(DRAFT_SEPARATOR)
            append(content)
        }
    }
}

@get:StringRes
val ChatAge.label: Int
    get() = when (this) {
        ChatAge.TODAY -> R.string.home_age_today
        ChatAge.YESTERDAY -> R.string.home_age_yesterday
        ChatAge.THIS_WEEK -> R.string.home_age_this_week
        ChatAge.EARLIER -> R.string.home_age_earlier
    }
