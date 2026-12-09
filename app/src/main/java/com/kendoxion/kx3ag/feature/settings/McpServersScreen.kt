package com.kendoxion.kx3ag.feature.settings

import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SegmentedListItem
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Add
import com.composables.icons.materialsymbols.rounded.Check_circle
import com.composables.icons.materialsymbols.rounded.Edit
import com.composables.icons.materialsymbols.rounded.Expand_more
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Sync
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.McpServer
import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.mcp.McpAuthKind
import com.kendoxion.kx3ag.mcp.McpPluginCatalog
import com.kendoxion.kx3ag.mcp.McpPluginCategory
import com.kendoxion.kx3ag.mcp.McpPluginEntry
import com.kendoxion.kx3ag.mcp.McpServerState
import com.kendoxion.kx3ag.mcp.McpTool
import com.kendoxion.kx3ag.ui.components.McpServerBadge
import com.kendoxion.kx3ag.ui.components.SearchField
import com.kendoxion.kx3ag.ui.components.SectionHeader
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.components.ShapeBadge
import com.kendoxion.kx3ag.ui.components.ToolCatalog
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.components.groupedListColors
import com.kendoxion.kx3ag.ui.components.rememberSectionFolds
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import com.kendoxion.kx3ag.ui.text.asString
import com.kendoxion.kx3ag.ui.theme.LayoutMotion
import kotlinx.coroutines.launch

@Composable
fun McpServersScreen(onBack: () -> Unit, onEditServer: (serverId: String?) -> Unit) {
    val viewModel = appViewModel { SettingsViewModel(it.settings) }
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val toolbox = container.mcp
    val scope = rememberCoroutineScope()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val states by toolbox.states.collectAsStateWithLifecycle()
    val collapsed = rememberSectionFolds()
    val modes = rememberToolModes()
    var activeTab by rememberSaveable { mutableIntStateOf(0) } // 0 = Installed, 1 = Plugin Manager
    var query by rememberSaveable { mutableStateOf("") }
    var category by rememberSaveable { mutableStateOf(McpPluginCategory.ALL) }
    var freeOnly by rememberSaveable { mutableStateOf(false) }
    val isRussian = LocalConfiguration.current.locales[0]?.language == "ru"

    SettingsScaffold(
        title = stringResource(R.string.settings_mcp),
        onBack = onBack,
        actions = {
            IconButton(onClick = { settings?.tools?.mcpServers?.forEach { toolbox.reload(it.id) } }, shapes = IconButtonDefaults.shapes()) {
                Icon(MaterialSymbols.Rounded.Sync, contentDescription = stringResource(R.string.mcp_reconnect))
            }
        },
    ) { padding ->
        val tools = settings?.tools ?: return@SettingsScaffold
        val installedUrls = remember(tools.mcpServers) {
            tools.mcpServers.map { it.url.trim().trimEnd('/').lowercase() }.toSet()
        }
        val filteredPlugins = remember(query, category, freeOnly) {
            McpPluginCatalog.filter(query, category, freeOnly)
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding() + 6.dp, bottom = 36.dp),
            verticalArrangement = Arrangement.spacedBy(GROUP_GAP),
        ) {
            item(key = "mcp-tabs") {
                McpTopTabs(
                    activeTab = activeTab,
                    installedCount = tools.mcpServers.size,
                    catalogCount = McpPluginCatalog.entries.size,
                    onSelect = { activeTab = it },
                )
            }

            if (activeTab == 0) {
                item(key = "installed-header") {
                    Column {
                        SectionHeader(stringResource(R.string.mcp_section_servers), topPadding = 4.dp)
                        Text(
                            stringResource(R.string.mcp_servers_hint),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(start = 12.dp, end = 12.dp),
                        )
                    }
                }
                items(tools.mcpServers, key = { it.id }) { server ->
                    val state = states[server.id]
                    ServerGroup(
                        server = server,
                        state = state,
                        toolSettings = tools,
                        open = !collapsed.isOpen(server.id),
                        modes = modes,
                        onToggle = { collapsed.toggle(server.id) },
                        onEdit = { onEditServer(server.id) },
                        onChange = { tool, permission -> viewModel.updateTools { it.withPermission(tool.spec.name, permission) } },
                    )
                }
                item(key = "browse-plugin-manager-cta") {
                    SegmentedListItem(
                        onClick = { activeTab = 1 },
                        shapes = ListItemDefaults.segmentedShapes(0, 2),
                        colors = groupedListColors(),
                        leadingContent = {
                            ShapeBadge(
                                MaterialSymbols.Rounded.Hub,
                                containerColor = MaterialTheme.colorScheme.primaryContainer,
                                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                            )
                        },
                        supportingContent = { Text(stringResource(R.string.mcp_plugin_manager_cta_summary)) },
                    ) { Text(stringResource(R.string.mcp_plugin_manager_title), style = MaterialTheme.typography.titleMediumEmphasized) }
                }
                item(key = "add-mcp-server") {
                    SegmentedListItem(
                        onClick = { onEditServer(null) },
                        shapes = ListItemDefaults.segmentedShapes(1, 2),
                        colors = groupedListColors(),
                        leadingContent = {
                            ShapeBadge(
                                MaterialSymbols.Rounded.Add,
                                containerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                                contentColor = MaterialTheme.colorScheme.onSurface,
                            )
                        },
                    ) { Text(stringResource(R.string.mcp_add_server), style = MaterialTheme.typography.titleMediumEmphasized) }
                }
            } else {
                item(key = "plugin-search") {
                    SearchField(
                        query = query,
                        onQueryChange = { query = it },
                        placeholder = stringResource(R.string.mcp_plugin_search_hint),
                    )
                }
                item(key = "plugin-filters") {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                    ) {
                        FilterChip(
                            selected = freeOnly,
                            onClick = { freeOnly = !freeOnly },
                            label = { Text(stringResource(R.string.mcp_filter_free_only)) },
                        )
                        McpPluginCategory.entries.forEach { cat ->
                            FilterChip(
                                selected = category == cat,
                                onClick = { category = cat },
                                label = { Text(stringResource(cat.labelRes)) },
                            )
                        }
                    }
                }
                if (filteredPlugins.isEmpty()) {
                    item(key = "plugin-empty") {
                        Text(
                            text = stringResource(R.string.mcp_plugin_empty),
                            style = MaterialTheme.typography.bodyLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(16.dp),
                        )
                    }
                } else {
                    items(filteredPlugins, key = { "catalog_${it.id}" }) { plugin ->
                        val normalized = plugin.url.trim().trimEnd('/').lowercase()
                        val existing = tools.mcpServers.firstOrNull { it.url.trim().trimEnd('/').lowercase() == normalized }
                        PluginCatalogCard(
                            plugin = plugin,
                            isRussian = isRussian,
                            installed = existing != null || normalized in installedUrls,
                            onInstall = {
                                if (existing != null) {
                                    onEditServer(existing.id)
                                } else {
                                    val newServer = plugin.toMcpServer()
                                    scope.launch {
                                        container.settings.updateTools { it.copy(mcpServers = it.mcpServers + newServer) }
                                        toolbox.reload(newServer.id)
                                        Toast.makeText(
                                            context,
                                            context.getString(R.string.mcp_plugin_installed_toast, plugin.name),
                                            Toast.LENGTH_SHORT,
                                        ).show()
                                        if (plugin.auth != McpAuthKind.FREE_NO_AUTH) {
                                            onEditServer(newServer.id)
                                        }
                                    }
                                }
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun McpTopTabs(
    activeTab: Int,
    installedCount: Int,
    catalogCount: Int,
    onSelect: (Int) -> Unit,
) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
        McpTabPill(
            label = stringResource(R.string.mcp_tab_installed, installedCount),
            selected = activeTab == 0,
            onClick = { onSelect(0) },
            modifier = Modifier.weight(1f),
        )
        McpTabPill(
            label = stringResource(R.string.mcp_tab_catalog, catalogCount),
            selected = activeTab == 1,
            onClick = { onSelect(1) },
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun McpTabPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MaterialTheme.colorScheme
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (selected) colors.primaryContainer else colors.surfaceContainer,
        border = BorderStroke(
            width = if (selected) 1.5.dp else 1.dp,
            color = if (selected) colors.primary.copy(alpha = 0.72f) else colors.outlineVariant.copy(alpha = 0.55f),
        ),
        modifier = modifier,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            color = if (selected) colors.onPrimaryContainer else colors.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 11.dp),
        )
    }
}

@Composable
private fun PluginCatalogCard(
    plugin: McpPluginEntry,
    isRussian: Boolean,
    installed: Boolean,
    onInstall: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val authColor = when (plugin.auth) {
        McpAuthKind.FREE_NO_AUTH -> colors.secondary
        McpAuthKind.BEARER_TOKEN -> colors.primary
        McpAuthKind.OAUTH -> colors.tertiary
    }
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = colors.surfaceContainer,
        border = BorderStroke(
            width = 1.dp,
            color = if (installed) colors.primary.copy(alpha = 0.55f) else colors.outlineVariant.copy(alpha = 0.55f),
        ),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = plugin.name,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = colors.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = stringResource(plugin.category.labelRes),
                            style = MaterialTheme.typography.labelSmall,
                            color = colors.onSurfaceVariant,
                        )
                        Text(
                            text = stringResource(plugin.auth.labelRes),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = authColor,
                        )
                    }
                }
                if (installed) {
                    OutlinedButton(
                        onClick = onInstall,
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                        shape = CircleShape,
                    ) {
                        Icon(MaterialSymbols.Rounded.Check_circle, contentDescription = null, modifier = Modifier.size(16.dp))
                        Text(
                            text = stringResource(R.string.mcp_plugin_installed_btn),
                            modifier = Modifier.padding(start = 5.dp),
                            style = MaterialTheme.typography.labelMedium,
                        )
                    }
                } else {
                    Button(
                        onClick = onInstall,
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                        shape = CircleShape,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = colors.primary,
                            contentColor = colors.onPrimary,
                        ),
                    ) {
                        Text(stringResource(R.string.mcp_plugin_install_btn), style = MaterialTheme.typography.labelMedium)
                    }
                }
            }
            Text(
                text = plugin.summary(isRussian),
                style = MaterialTheme.typography.bodySmall,
                color = colors.onSurfaceVariant,
            )
        }
    }
}

@Composable
internal fun ServerGroup(
    server: McpServer,
    state: McpServerState?,
    toolSettings: ToolSettings,
    open: Boolean,
    modes: ToolModeMemory,
    onToggle: () -> Unit,
    onEdit: () -> Unit,
    onChange: (McpTool, ToolPermission) -> Unit,
) {
    val haptics = rememberHaptics()
    val tools = (state as? McpServerState.Ready)?.tools.orEmpty().takeIf { server.enabled }.orEmpty()
    val count = tools.size + 1
    val foldState = stringResource(if (open) R.string.common_expanded else R.string.common_collapsed)
    val chevron by animateFloatAsState(if (open) HALF_TURN else 0f, LayoutMotion.settle(), label = "server-chevron")
    Column(verticalArrangement = Arrangement.spacedBy(ListItemDefaults.SegmentedGap)) {
        SegmentedListItem(
            onClick = {
                if (tools.isNotEmpty()) {
                    haptics.tick()
                    onToggle()
                } else {
                    onEdit()
                }
            },
            shapes = ListItemDefaults.segmentedShapes(0, if (open) count else 1),
            colors = groupedListColors(),
            modifier = if (tools.isNotEmpty()) Modifier.semantics { stateDescription = foldState } else Modifier,
            leadingContent = { McpServerBadge(server) },
            supportingContent = { ServerStatus(server, state, toolSettings) },
            trailingContent = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onEdit, shapes = IconButtonDefaults.shapes()) {
                        Icon(MaterialSymbols.Rounded.Edit, contentDescription = stringResource(R.string.mcp_server_edit))
                    }
                    if (tools.isNotEmpty()) {
                        Icon(
                            MaterialSymbols.Rounded.Expand_more,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 8.dp).rotate(chevron),
                        )
                    }
                }
            },
        ) { Text(server.name, style = MaterialTheme.typography.titleMediumEmphasized, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        AnimatedVisibility(
            visible = open && tools.isNotEmpty(),
            enter = expandVertically(LayoutMotion.settle()) + fadeIn(),
            exit = shrinkVertically(LayoutMotion.settle()) + fadeOut(),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(ListItemDefaults.SegmentedGap)) {
                tools.forEachIndexed { index, tool ->
                    val info = ToolCatalog.of(tool)
                    ToolPermissionCard(
                        toolName = tool.spec.name,
                        icon = info.icon,
                        title = tool.displayName,
                        summary = info.summary.asString(),
                        permission = toolSettings.permission(tool.spec.name, tool.defaultPermission),
                        defaultPermission = tool.defaultPermission,
                        modes = modes,
                        shape = ListItemDefaults.segmentedShapes(index + 1, count).shape,
                        onChange = { onChange(tool, it) },
                    )
                }
            }
        }
    }
}

@Composable
private fun ServerStatus(server: McpServer, state: McpServerState?, toolSettings: ToolSettings) {
    val (text, isError) = when {
        !server.enabled -> stringResource(R.string.mcp_status_disabled) to false
        state is McpServerState.Ready -> readyStatus(state, toolSettings) to false
        state is McpServerState.Failed -> state.message to true
        state is McpServerState.NeedsSignIn -> stringResource(R.string.mcp_sign_in_needed) to true
        else -> stringResource(R.string.mcp_status_connecting) to false
    }
    Text(
        text,
        color = if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        maxLines = 2,
        overflow = TextOverflow.Ellipsis,
    )
}

@Composable
private fun readyStatus(state: McpServerState.Ready, toolSettings: ToolSettings): String {
    if (state.tools.isEmpty()) return pluralStringResource(R.plurals.mcp_server_found_tools, 0, 0)
    val on = state.tools.count { toolSettings.permission(it.spec.name, it.defaultPermission) != ToolPermission.OFF }
    return stringResource(R.string.tools_category_enabled, on, state.tools.size)
}

private val GROUP_GAP = 12.dp
private const val HALF_TURN = 180f
