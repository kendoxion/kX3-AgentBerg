package com.kendoxion.kx3ag.feature.models

import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Image
import com.composables.icons.materialsymbols.rounded.Layers
import com.composables.icons.materialsymbols.rounded.Neurology
import com.composables.icons.materialsymbols.rounded.Refresh
import com.composables.icons.materialsymbols.rounded.Visibility
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.llm.models.ModelVendor
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.components.SearchField
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.components.bottomEdgeFade
import com.kendoxion.kx3ag.ui.components.iconRes
import com.kendoxion.kx3ag.ui.haptics.clickHaptics
import com.kendoxion.kx3ag.ui.text.asString
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont

private enum class PickerTab(@StringRes val label: Int) {
    MODEL(R.string.picker_tab_model),
    AGENTS(R.string.picker_tab_agents),
}

@Composable
fun ModelPickerSheet(
    model: ModelSelection?,
    agentId: String?,
    onSelectModel: (ModelSelection) -> Unit,
    onSelectAgent: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val viewModel = appViewModel(key = "model-picker") { ModelPickerViewModel(model?.providerId, it.settings, it.modelCatalog) }
    val agents by viewModel.agents.collectAsStateWithLifecycle()
    val showsAgents by viewModel.showsAgents.collectAsStateWithLifecycle()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var tab by rememberSaveable { mutableStateOf(PickerTab.MODEL) }
    val modelListState = rememberLazyListState()

    AppBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
        modifier = Modifier.clickHaptics(),
    ) {
        Column(Modifier.fillMaxWidth().fillMaxHeight(SHEET_HEIGHT_FRACTION)) {
            if (showsAgents) PickerTabs(tab, onSelect = { tab = it })
            when (if (showsAgents) tab else PickerTab.MODEL) {
                PickerTab.MODEL -> ModelTab(viewModel, model, onSelectModel, onDismiss, modelListState)
                PickerTab.AGENTS -> AgentList(
                    agents,
                    selectedId = agentId,
                    onPick = { onSelectAgent(it.id) },
                    modifier = Modifier.weight(1f).bottomEdgeFade(color = MaterialTheme.colorScheme.surfaceContainerLow, underNavigationBar = false),
                )
            }
        }
    }
}

@Composable
private fun PickerTabs(selected: PickerTab, onSelect: (PickerTab) -> Unit) {
    val colors = MaterialTheme.colorScheme
    Kx3GlassSurface(
        shape = CircleShape,
        chrome = true,
        color = colors.surfaceContainer,
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .padding(bottom = 10.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            PickerTab.entries.forEach { tab ->
                val isSelected = tab == selected
                Surface(
                    onClick = { onSelect(tab) },
                    shape = CircleShape,
                    color = if (isSelected) colors.primaryContainer else Color.Transparent,
                    border = if (isSelected) BorderStroke(1.dp, colors.primary.copy(alpha = 0.4f)) else null,
                    modifier = Modifier.weight(1f),
                ) {
                    Row(
                        modifier = Modifier.padding(vertical = 9.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = stringResource(tab.label),
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Medium,
                            color = if (isSelected) colors.onPrimaryContainer else colors.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ColumnScope.ModelTab(
    viewModel: ModelPickerViewModel,
    current: ModelSelection?,
    onSelect: (ModelSelection) -> Unit,
    onDismiss: () -> Unit,
    listState: LazyListState,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val query by viewModel.queryText.collectAsStateWithLifecycle()
    val capabilities by viewModel.activeCapabilities.collectAsStateWithLifecycle()
    val vendor by viewModel.activeVendor.collectAsStateWithLifecycle()
    val currentHere = when {
        state.allProvidersSelected -> current
        current?.providerId == state.providerId -> current
        else -> state.remembered
    }
    val hasActiveFilters = capabilities.isNotEmpty() || vendor != null || query.isNotBlank()
    val colors = MaterialTheme.colorScheme

    // Top Provider / Vendor filter strip
    if (state.providers.size > 1) {
        ChipRow {
            ProviderFilterChip(
                label = stringResource(R.string.model_provider_all),
                selected = state.allProvidersSelected,
                leadingIcon = MaterialSymbols.Rounded.Hub,
                onClick = viewModel::selectAllProviders,
            )
            state.providers.forEach { provider ->
                ProviderFilterChip(
                    label = provider.name,
                    selected = !state.allProvidersSelected && provider.id == state.providerId,
                    onClick = { viewModel.selectProvider(provider.id) },
                )
            }
        }
    } else if (state.vendors.size > 1) {
        ChipRow {
            ProviderFilterChip(
                label = stringResource(R.string.model_provider_all),
                selected = vendor == null,
                leadingIcon = MaterialSymbols.Rounded.Hub,
                onClick = viewModel::clearVendor,
            )
            state.vendors.forEach { item ->
                VendorChip(item, item == vendor) { viewModel.toggle(item) }
            }
        }
    }

    // Search + Refresh + Clear Filters
    SearchField(
        query = query,
        onQueryChange = viewModel::search,
        placeholder = stringResource(R.string.model_search),
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
        actions = {
            if (state.totalCount > 0) {
                Surface(
                    shape = CircleShape,
                    color = colors.surfaceContainerHighest.copy(alpha = 0.7f),
                ) {
                    Text(
                        text = if (state.rows.size != state.totalCount) "${state.rows.size}/${state.totalCount}" else state.totalCount.toString(),
                        fontFamily = TacticalMonoFont,
                        fontSize = 11.sp,
                        color = colors.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                    )
                }
            }
            if (hasActiveFilters) {
                IconButton(onClick = viewModel::clearFilters) {
                    Icon(MaterialSymbols.Rounded.Close, contentDescription = stringResource(R.string.model_filter_clear))
                }
            }
            if (state.isRefreshing) {
                LoadingIndicator(Modifier.size(40.dp))
            } else {
                IconButton(onClick = viewModel::refresh) {
                    Icon(MaterialSymbols.Rounded.Refresh, contentDescription = stringResource(R.string.model_refresh))
                }
            }
        },
    )

    // Always-visible Capability filter pills + Vendor pills (when providers > 1)
    ChipRow {
        CapabilityChip(
            selected = CapabilityFilter.REASONING in capabilities,
            icon = MaterialSymbols.Rounded.Neurology,
            label = R.string.model_filter_reasoning,
            onClick = { viewModel.toggle(CapabilityFilter.REASONING) },
        )
        CapabilityChip(
            selected = CapabilityFilter.VISION in capabilities,
            icon = MaterialSymbols.Rounded.Visibility,
            label = R.string.model_filter_vision,
            onClick = { viewModel.toggle(CapabilityFilter.VISION) },
        )
        CapabilityChip(
            selected = CapabilityFilter.CONTEXT_1M in capabilities,
            icon = MaterialSymbols.Rounded.Layers,
            label = R.string.model_filter_context_1m,
            onClick = { viewModel.toggle(CapabilityFilter.CONTEXT_1M) },
        )
        CapabilityChip(
            selected = CapabilityFilter.IMAGES in capabilities,
            icon = MaterialSymbols.Rounded.Image,
            label = R.string.model_filter_images,
            onClick = { viewModel.toggle(CapabilityFilter.IMAGES) },
        )
        if (state.providers.size > 1 && state.vendors.size > 1) {
            VerticalDivider(
                Modifier
                    .padding(vertical = 8.dp)
                    .size(width = 1.dp, height = 24.dp)
                    .align(Alignment.CenterVertically),
            )
            state.vendors.forEach { item ->
                VendorChip(item, item == vendor) { viewModel.toggle(item) }
            }
        }
    }

    state.error?.let {
        Text(
            it.asString(),
            color = colors.error,
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.padding(horizontal = 24.dp, vertical = 4.dp),
        )
    }

    currentHere?.let { selection ->
        val traits = viewModel.traitsOf(selection)
        if (traits.reasoning) {
            Kx3GlassSurface(
                shape = RoundedCornerShape(18.dp),
                color = colors.surfaceContainer,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 6.dp),
            ) {
                ReasoningPicker(
                    efforts = traits.reasoningEfforts,
                    selected = selection.reasoningEffort,
                    onSelect = { onSelect(selection.copy(reasoningEffort = it)) },
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                )
            }
        }
    }

    Spacer(Modifier.size(2.dp))

    ModelList(
        rows = state.rows,
        selectedId = currentHere?.modelId,
        selectedProviderId = currentHere?.providerId,
        showProviderTag = state.allProvidersSelected,
        onPick = { row ->
            onSelect(viewModel.selection(row, current))
            onDismiss()
        },
        modifier = Modifier
            .weight(1f)
            .bottomEdgeFade(color = colors.surfaceContainerLow, underNavigationBar = false),
        listState = listState,
    )
}

@Composable
internal fun PickerHeader(label: String, isRefreshing: Boolean, onRefresh: (() -> Unit)?) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .padding(start = 24.dp, end = 12.dp),
    ) {
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f),
        )
        if (isRefreshing) {
            LoadingIndicator(Modifier.size(40.dp))
        } else if (onRefresh != null) {
            IconButton(onClick = onRefresh, shapes = IconButtonDefaults.shapes()) {
                Icon(MaterialSymbols.Rounded.Refresh, contentDescription = stringResource(R.string.model_refresh))
            }
        }
    }
}

@Composable
internal fun ChipRow(content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 16.dp),
        content = content,
    )
}

@Composable
private fun ProviderFilterChip(
    label: String,
    selected: Boolean,
    leadingIcon: ImageVector? = null,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    FilterChip(
        selected = selected,
        onClick = onClick,
        shape = CircleShape,
        label = { Text(label, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium) },
        leadingIcon = leadingIcon?.let { icon ->
            { Icon(icon, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) }
        },
        colors = FilterChipDefaults.filterChipColors(
            containerColor = colors.surfaceContainer,
            selectedContainerColor = colors.primaryContainer,
            selectedLabelColor = colors.onPrimaryContainer,
            selectedLeadingIconColor = colors.onPrimaryContainer,
        ),
        border = FilterChipDefaults.filterChipBorder(
            enabled = true,
            selected = selected,
            borderColor = colors.outlineVariant.copy(alpha = 0.55f),
            selectedBorderColor = colors.primary.copy(alpha = 0.5f),
        ),
    )
}

@Composable
private fun CapabilityChip(selected: Boolean, icon: ImageVector, @StringRes label: Int, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    FilterChip(
        selected = selected,
        onClick = onClick,
        shape = CircleShape,
        label = { Text(stringResource(label), fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal) },
        leadingIcon = { Icon(icon, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) },
        colors = FilterChipDefaults.filterChipColors(
            containerColor = colors.surfaceContainer,
            selectedContainerColor = colors.secondaryContainer,
            selectedLabelColor = colors.onSecondaryContainer,
            selectedLeadingIconColor = colors.onSecondaryContainer,
        ),
        border = FilterChipDefaults.filterChipBorder(
            enabled = true,
            selected = selected,
            borderColor = colors.outlineVariant.copy(alpha = 0.5f),
            selectedBorderColor = colors.secondary.copy(alpha = 0.5f),
        ),
    )
}

@Composable
private fun VendorChip(vendor: ModelVendor, selected: Boolean, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    FilterChip(
        selected = selected,
        onClick = onClick,
        shape = CircleShape,
        label = { Text(vendor.displayName) },
        leadingIcon = {
            Icon(
                painterResource(vendor.iconRes),
                contentDescription = null,
                modifier = Modifier.size(FilterChipDefaults.IconSize),
            )
        },
        colors = FilterChipDefaults.filterChipColors(
            containerColor = colors.surfaceContainer,
            selectedContainerColor = colors.primaryContainer,
            selectedLabelColor = colors.onPrimaryContainer,
            selectedLeadingIconColor = colors.onPrimaryContainer,
        ),
        border = FilterChipDefaults.filterChipBorder(
            enabled = true,
            selected = selected,
            borderColor = colors.outlineVariant.copy(alpha = 0.5f),
            selectedBorderColor = colors.primary.copy(alpha = 0.5f),
        ),
    )
}

internal val PickerListPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 32.dp)

private const val SHEET_HEIGHT_FRACTION = 0.92f
