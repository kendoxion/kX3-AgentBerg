package com.kendoxion.kx3ag.feature.settings

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedListItem
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Add
import com.composables.icons.materialsymbols.rounded.Arrow_downward
import com.composables.icons.materialsymbols.rounded.Arrow_upward
import com.composables.icons.materialsymbols.rounded.Autorenew
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Key
import com.composables.icons.materialsymbols.rounded.Neurology
import com.composables.icons.materialsymbols.roundedfilled.Check_circle
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AppSettings
import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.feature.chat.ModelDisplayName
import com.kendoxion.kx3ag.feature.models.ModelPickerSheet
import com.kendoxion.kx3ag.ui.components.SectionHeader
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.components.ShapeBadge
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.components.groupedListColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.launch

@Composable
fun ModelsScreen(
    onBack: () -> Unit,
    onEditProvider: (providerId: String?) -> Unit,
    onOpenLocalModels: (() -> Unit)? = null,
) {
    val viewModel = appViewModel { SettingsViewModel(it.settings) }
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    var pickingFallback by rememberSaveable { mutableStateOf(false) }

    val updateChain: (List<ModelSelection>) -> Unit = { next ->
        scope.launch { container.settings.updateFallbackChain(next) }
    }

    if (pickingFallback) {
        val current = settings
        ModelPickerSheet(
            model = current?.activeSelection,
            agentId = null,
            onSelectModel = { picked ->
                val existing = current?.fallbackChain.orEmpty()
                updateChain(existing + picked)
                pickingFallback = false
            },
            onSelectAgent = {},
            onDismiss = { pickingFallback = false },
        )
    }

    SettingsScaffold(stringResource(R.string.settings_models), onBack) { padding ->
        val current = settings ?: return@SettingsScaffold
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding() + 8.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(ListItemDefaults.SegmentedGap),
        ) {
            item(key = "models-guide-banner") {
                ModelsQuickGuideCard()
            }
            if (onOpenLocalModels != null) {
                item(key = "models-local-ai-card") {
                    val localCount by container.localModels.models.collectAsStateWithLifecycle()
                    Surface(
                        onClick = onOpenLocalModels,
                        shape = RoundedCornerShape(18.dp),
                        color = MaterialTheme.colorScheme.surfaceContainerHigh,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.55f)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Icon(MaterialSymbols.Rounded.Neurology, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(stringResource(R.string.local_models_title), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                                Text(
                                    if (localCount.isEmpty()) stringResource(R.string.local_settings_banner_empty)
                                    else stringResource(R.string.local_settings_banner_count, localCount.size),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }
            item { SectionHeader(stringResource(R.string.settings_section_providers)) }
            providerItems(current, onEditProvider)
            item(key = "fallback-header") {
                SectionHeader(stringResource(R.string.models_fallback_section))
            }
            item(key = "fallback-caption") {
                SectionCaption(stringResource(R.string.models_fallback_caption))
            }
            fallbackChainItems(
                settings = current,
                onMove = { from, to ->
                    val list = current.fallbackChain.toMutableList()
                    if (from in list.indices && to in list.indices) {
                        val moved = list.removeAt(from)
                        list.add(to, moved)
                        updateChain(list)
                    }
                },
                onRemove = { idx ->
                    updateChain(current.fallbackChain.filterIndexed { i, _ -> i != idx })
                },
                onAdd = { pickingFallback = true },
            )
        }
    }
}

@Composable
private fun ModelsQuickGuideCard() {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.42f)),
        modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.Top,
            modifier = Modifier.padding(14.dp),
        ) {
            Icon(
                imageVector = MaterialSymbols.Rounded.Key,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.padding(top = 2.dp).size(22.dp),
            )
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = stringResource(R.string.models_guide_title),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    text = stringResource(R.string.models_guide_body),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    text = stringResource(R.string.models_guide_examples),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.primary,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

private fun LazyListScope.providerItems(settings: AppSettings, onEditProvider: (String?) -> Unit) {
    val count = settings.providers.size + 1
    itemsIndexed(settings.providers, key = { _, provider -> provider.id }) { index, provider ->
        val isActive = settings.activeSelection?.providerId == provider.id
        val remembered = settings.rememberedModels[provider.id]?.modelId
        val keyCount = provider.allApiKeys().size
        val subtitle = buildString {
            append(remembered ?: provider.baseUrl)
            if (keyCount > 1) append(" · $keyCount keys")
        }
        SegmentedListItem(
            onClick = { onEditProvider(provider.id) },
            shapes = ListItemDefaults.segmentedShapes(index, count),
            colors = groupedListColors(),
            leadingContent = { ShapeBadge(MaterialSymbols.Rounded.Hub) },
            supportingContent = {
                Text(
                    subtitle,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            },
            trailingContent = if (isActive) {
                { Icon(MaterialSymbols.RoundedFilled.Check_circle, contentDescription = stringResource(R.string.settings_provider_active), tint = MaterialTheme.colorScheme.primary) }
            } else {
                null
            },
        ) { Text(provider.name, style = MaterialTheme.typography.titleMediumEmphasized) }
    }
    item(key = "add-provider") {
        SegmentedListItem(
            onClick = { onEditProvider(null) },
            shapes = ListItemDefaults.segmentedShapes(count - 1, count),
            colors = groupedListColors(),
            leadingContent = {
                ShapeBadge(
                    MaterialSymbols.Rounded.Add,
                    containerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                    contentColor = MaterialTheme.colorScheme.onSurface,
                )
            },
        ) { Text(stringResource(R.string.settings_add_provider), style = MaterialTheme.typography.titleMediumEmphasized) }
    }
}

private fun LazyListScope.fallbackChainItems(
    settings: AppSettings,
    onMove: (Int, Int) -> Unit,
    onRemove: (Int) -> Unit,
    onAdd: () -> Unit,
) {
    val chain = settings.fallbackChain
    val total = chain.size + 1
    itemsIndexed(chain, key = { _, sel -> "fb:${sel.providerId}:${sel.modelId}" }) { index, sel ->
        val providerName = settings.provider(sel.providerId)?.name ?: sel.providerId
        SegmentedListItem(
            onClick = {},
            shapes = ListItemDefaults.segmentedShapes(index, total),
            colors = groupedListColors(),
            leadingContent = { ShapeBadge(MaterialSymbols.Rounded.Autorenew) },
            supportingContent = {
                Text(
                    "#${index + 1} · $providerName",
                    fontFamily = TacticalMonoFont,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            },
            trailingContent = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (index > 0) {
                        IconButton(onClick = { onMove(index, index - 1) }, modifier = Modifier.size(34.dp)) {
                            Icon(MaterialSymbols.Rounded.Arrow_upward, contentDescription = null, modifier = Modifier.size(18.dp))
                        }
                    }
                    if (index < chain.lastIndex) {
                        IconButton(onClick = { onMove(index, index + 1) }, modifier = Modifier.size(34.dp)) {
                            Icon(MaterialSymbols.Rounded.Arrow_downward, contentDescription = null, modifier = Modifier.size(18.dp))
                        }
                    }
                    IconButton(onClick = { onRemove(index) }, modifier = Modifier.size(34.dp)) {
                        Icon(MaterialSymbols.Rounded.Close, contentDescription = stringResource(R.string.common_close), modifier = Modifier.size(18.dp))
                    }
                }
            },
        ) {
            Text(
                ModelDisplayName.short(sel.modelId),
                style = MaterialTheme.typography.titleMediumEmphasized,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
    item(key = "add-fallback") {
        SegmentedListItem(
            onClick = onAdd,
            shapes = ListItemDefaults.segmentedShapes(total - 1, total),
            colors = groupedListColors(),
            leadingContent = {
                ShapeBadge(
                    MaterialSymbols.Rounded.Add,
                    containerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                    contentColor = MaterialTheme.colorScheme.onSurface,
                )
            },
            supportingContent = if (chain.isEmpty()) {
                { Text(stringResource(R.string.models_fallback_empty)) }
            } else {
                null
            },
        ) { Text(stringResource(R.string.models_fallback_add), style = MaterialTheme.typography.titleMediumEmphasized) }
    }
}
