package com.kendoxion.kx3ag.feature.models

import androidx.annotation.StringRes
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Image
import com.composables.icons.materialsymbols.rounded.Neurology
import com.composables.icons.materialsymbols.rounded.Visibility
import com.composables.icons.materialsymbols.roundedfilled.Check_circle
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.llm.models.ModelPrice
import com.kendoxion.kx3ag.llm.models.ReasoningEffort
import com.kendoxion.kx3ag.ui.components.VendorBadge
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import java.util.Locale
import kotlin.math.roundToInt

@Composable
internal fun ModelList(
    rows: List<ModelRow>,
    selectedId: String?,
    onPick: (ModelRow) -> Unit,
    modifier: Modifier = Modifier,
    listState: LazyListState = rememberLazyListState(),
    selectedProviderId: String? = null,
    showProviderTag: Boolean = false,
) {
    val ordered = remember(rows, selectedId, selectedProviderId) {
        rows.sortedBy { row -> !row.isSameSelection(selectedId, selectedProviderId) }
    }
    if (ordered.isEmpty()) {
        Box(modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.TopCenter) {
            Text(stringResource(R.string.model_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        return
    }
    LazyColumn(
        state = listState,
        modifier = modifier,
        contentPadding = PickerListPadding,
        verticalArrangement = Arrangement.spacedBy(SEGMENT_GAP),
    ) {
        itemsIndexed(ordered, key = { _, row -> "${row.providerId}:${row.info.id}" }) { index, row ->
            ModelRowItem(
                row = row,
                isSelected = row.isSameSelection(selectedId, selectedProviderId),
                showProviderTag = showProviderTag,
                index = index,
                count = ordered.size,
                onClick = { onPick(row) },
            )
        }
    }
}

private fun ModelRow.isSameSelection(selectedId: String?, selectedProviderId: String?): Boolean {
    if (selectedId == null || info.id != selectedId) return false
    return selectedProviderId.isNullOrEmpty() || providerId.isEmpty() || providerId == selectedProviderId
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ModelRowItem(
    row: ModelRow,
    isSelected: Boolean,
    showProviderTag: Boolean,
    index: Int,
    count: Int,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val interactionSource = remember { MutableInteractionSource() }
    val isPressed by interactionSource.collectIsPressedAsState()

    val outer = 22.dp
    val inner = 6.dp
    val topRadius by animateDpAsState(
        targetValue = if (isPressed || isSelected || index == 0) outer else inner,
        animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
        label = "modelRowTop",
    )
    val bottomRadius by animateDpAsState(
        targetValue = if (isPressed || isSelected || index == count - 1) outer else inner,
        animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
        label = "modelRowBottom",
    )
    val shape = RoundedCornerShape(
        topStart = topRadius,
        topEnd = topRadius,
        bottomStart = bottomRadius,
        bottomEnd = bottomRadius,
    )
    val containerColor = if (isSelected) {
        colors.primaryContainer.copy(alpha = 0.28f)
    } else {
        colors.surfaceContainer
    }
    val borderColor = if (isSelected) {
        colors.primary.copy(alpha = 0.55f)
    } else {
        colors.outlineVariant.copy(alpha = 0.45f)
    }

    val contextTokens = row.effectiveContextLength
    val contextLabel = contextTokens?.let(::formatContext)
    val isMillionContext = (contextTokens ?: 0) >= MILLION

    Kx3GlassSurface(
        shape = shape,
        color = containerColor,
        border = BorderStroke(1.dp, borderColor),
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .clickable(interactionSource = interactionSource, indication = null, onClick = onClick),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            VendorBadge(
                row.family,
                containerColor = if (isSelected) colors.primary else colors.surfaceContainerHighest,
                contentColor = if (isSelected) colors.onPrimary else colors.onSurface,
            )

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = row.info.displayName,
                        style = MaterialTheme.typography.titleMediumEmphasized,
                        color = if (isSelected) colors.onSurface else colors.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    contextLabel?.let { ctx ->
                        ContextPill(
                            text = ctx,
                            highlight = isMillionContext,
                        )
                    }
                }

                val showId = row.info.displayName != row.info.id
                if (showId || (showProviderTag && row.providerName.isNotBlank())) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        if (showId) {
                            Text(
                                text = row.info.id,
                                fontFamily = TacticalMonoFont,
                                fontSize = 11.sp,
                                color = colors.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false),
                            )
                        }
                        if (showProviderTag && row.providerName.isNotBlank()) {
                            MicroMetaPill(
                                text = row.providerName,
                                containerColor = colors.surfaceContainerHighest.copy(alpha = 0.85f),
                                contentColor = colors.onSurfaceVariant,
                            )
                        }
                    }
                }

                CapabilitiesAndMetaRow(row)
            }

            if (isSelected) {
                Icon(
                    MaterialSymbols.RoundedFilled.Check_circle,
                    contentDescription = null,
                    tint = colors.primary,
                    modifier = Modifier.size(22.dp),
                )
            }
        }
    }
}

@Composable
private fun ContextPill(text: String, highlight: Boolean) {
    val colors = MaterialTheme.colorScheme
    Surface(
        shape = CircleShape,
        color = if (highlight) colors.primary.copy(alpha = 0.18f) else colors.surfaceContainerHighest.copy(alpha = 0.85f),
        border = BorderStroke(
            width = 1.dp,
            color = if (highlight) colors.primary.copy(alpha = 0.5f) else colors.outlineVariant.copy(alpha = 0.45f),
        ),
    ) {
        Text(
            text = text,
            fontFamily = TacticalMonoFont,
            fontSize = 11.sp,
            fontWeight = if (highlight) FontWeight.Bold else FontWeight.SemiBold,
            color = if (highlight) colors.primary else colors.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CapabilitiesAndMetaRow(row: ModelRow) {
    val colors = MaterialTheme.colorScheme
    val traits = row.traits
    val price = row.info.pricing
    val outputLimit = row.info.details?.outputTokenLimit
    if (!traits.vision && !traits.reasoning && !traits.generatesImages && price == null && outputLimit == null) return

    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        modifier = Modifier.padding(top = 2.dp),
    ) {
        if (traits.reasoning) {
            CapabilityBadge(MaterialSymbols.Rounded.Neurology, R.string.model_filter_reasoning)
        }
        if (traits.vision) {
            CapabilityBadge(MaterialSymbols.Rounded.Visibility, R.string.model_filter_vision)
        }
        if (traits.generatesImages) {
            CapabilityBadge(MaterialSymbols.Rounded.Image, R.string.model_filter_images)
        }
        price?.let { p ->
            val formatted = formatModelPrice(p)
            val label = if (formatted == null) {
                stringResource(R.string.model_price_free)
            } else {
                stringResource(R.string.model_price_per_million, formatted)
            }
            MicroMetaPill(
                text = label,
                containerColor = if (formatted == null) colors.tertiaryContainer.copy(alpha = 0.45f) else colors.surfaceContainerHighest.copy(alpha = 0.65f),
                contentColor = if (formatted == null) colors.tertiary else colors.onSurfaceVariant,
            )
        } ?: outputLimit?.let { limit ->
            MicroMetaPill(
                text = stringResource(R.string.model_output_short, formatContext(limit)),
                containerColor = colors.surfaceContainerHighest.copy(alpha = 0.65f),
                contentColor = colors.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun CapabilityBadge(icon: ImageVector, @StringRes label: Int) {
    val colors = MaterialTheme.colorScheme
    Surface(
        shape = CircleShape,
        color = colors.primary.copy(alpha = 0.10f),
        border = BorderStroke(1.dp, colors.primary.copy(alpha = 0.22f)),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Icon(
                icon,
                contentDescription = null,
                tint = colors.primary,
                modifier = Modifier.size(CAPABILITY_ICON),
            )
            Text(
                text = stringResource(label),
                style = MaterialTheme.typography.labelSmall,
                color = colors.onSurfaceVariant,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun MicroMetaPill(text: String, containerColor: Color, contentColor: Color) {
    Surface(shape = CircleShape, color = containerColor) {
        Text(
            text = text,
            fontFamily = TacticalMonoFont,
            fontSize = 10.sp,
            color = contentColor,
            maxLines = 1,
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
        )
    }
}

@Composable
internal fun ReasoningPicker(
    efforts: List<ReasoningEffort>,
    selected: ReasoningEffort?,
    onSelect: (ReasoningEffort?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val options = listOf<ReasoningEffort?>(null) + efforts
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.model_reasoning), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween), modifier = Modifier.fillMaxWidth()) {
            options.forEachIndexed { index, effort ->
                ToggleButton(
                    checked = effort == selected,
                    onCheckedChange = { onSelect(effort) },
                    shapes = when (index) {
                        0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                        options.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                        else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                    },
                    contentPadding = PaddingValues(horizontal = 8.dp),
                    modifier = Modifier.weight(1f),
                ) { Text(stringResource(effort.label), maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
        }
    }
}

@get:StringRes
val ReasoningEffort?.label: Int
    get() = when (this) {
        null -> R.string.reasoning_default
        ReasoningEffort.NONE -> R.string.reasoning_none
        ReasoningEffort.MINIMAL -> R.string.reasoning_minimal
        ReasoningEffort.LOW -> R.string.reasoning_low
        ReasoningEffort.MEDIUM -> R.string.reasoning_medium
        ReasoningEffort.HIGH -> R.string.reasoning_high
        ReasoningEffort.XHIGH -> R.string.reasoning_xhigh
        ReasoningEffort.MAX -> R.string.reasoning_max
    }

internal fun formatContext(tokens: Int): String = when {
    tokens >= MILLION -> {
        val tenths = (tokens / (MILLION / 10.0)).roundToInt()
        if (tenths % 10 == 0) "${tenths / 10}M" else String.format(Locale.US, "%.1fM", tenths / 10.0)
    }
    tokens >= THOUSAND -> "${tokens / THOUSAND}K"
    else -> tokens.toString()
}

internal fun formatModelPrice(price: ModelPrice): String? {
    if (price.inputPerMillion <= 0.0 && price.outputPerMillion <= 0.0) return null
    return "$${formatDollar(price.inputPerMillion)}/$${formatDollar(price.outputPerMillion)}"
}

private fun formatDollar(amount: Double): String {
    if (amount <= 0.0) return "0"
    val raw = when {
        amount < 0.1 -> String.format(Locale.US, "%.3f", amount)
        amount < 10.0 -> String.format(Locale.US, "%.2f", amount)
        else -> String.format(Locale.US, "%.1f", amount)
    }
    return raw.trimEnd('0').trimEnd('.')
}

private const val THOUSAND = 1_000
private const val MILLION = 1_000_000
private val CAPABILITY_ICON = 13.dp
private val SEGMENT_GAP = 2.dp
