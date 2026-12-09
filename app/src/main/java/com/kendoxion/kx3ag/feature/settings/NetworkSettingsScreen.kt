package com.kendoxion.kx3ag.feature.settings

import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Autorenew
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Dns
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Key
import com.composables.icons.materialsymbols.rounded.Search
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.CloudBackendSettings
import com.kendoxion.kx3ag.data.settings.EngineMode
import com.kendoxion.kx3ag.data.settings.EngineModeSwitcher
import com.kendoxion.kx3ag.data.settings.ModeSwitchResult
import com.kendoxion.kx3ag.data.settings.NetworkSettings
import com.kendoxion.kx3ag.data.settings.SearchBackend
import com.kendoxion.kx3ag.net.DohUrl
import com.kendoxion.kx3ag.net.Kx3GatewayClient
import com.kendoxion.kx3ag.ui.components.FormField
import com.kendoxion.kx3ag.ui.components.SaveAction
import com.kendoxion.kx3ag.ui.components.SectionHeader
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import kotlinx.coroutines.launch

@Composable
fun NetworkSettingsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    var network by remember { mutableStateOf<NetworkSettings?>(null) }
    var saved by remember { mutableStateOf<NetworkSettings?>(null) }
    var cloud by remember { mutableStateOf(CloudBackendSettings()) }
    var accessKeyInput by remember { mutableStateOf("") }
    var connecting by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        val current = container.settings.current()
        saved = current.network
        network = current.network
        cloud = current.cloud
    }

    val save = network?.let { current ->
        val draft = current.copy(dohUrl = current.dohUrl.trim())
        SaveAction(isDirty = draft != saved, canSave = !current.dohEnabled || DohUrl.parse(current.dohUrl) != null) {
            scope.launch {
                container.settings.updateNetwork(draft)
                saved = draft
                onBack()
            }
        }
    }

    val switchMode: (EngineMode) -> Unit = { target ->
        scope.launch {
            when (EngineModeSwitcher.switchTo(container.settings, target)) {
                is ModeSwitchResult.Switched -> {
                    cloud = container.settings.current().cloud
                    val msg = when (target) {
                        EngineMode.GOD_MODE -> R.string.engine_mode_switched_god
                        EngineMode.HYBRID -> R.string.engine_mode_switched_hybrid
                        EngineMode.GRANDMASTER -> R.string.engine_mode_switched_grandmaster
                    }
                    Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
                }
                ModeSwitchResult.NeedsBackendSetup -> {
                    Toast.makeText(context, R.string.engine_mode_setup_needed, Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    val connectBackend: () -> Unit = {
        val url = cloud.baseUrl.trim()
        val key = accessKeyInput.trim()
        if (url.isNotBlank() && key.isNotBlank() && !connecting) {
            connecting = true
            scope.launch {
                runCatching {
                    val session = container.gateway.exchangeAccessKey(url, key)
                    val targetMode = if (cloud.mode == EngineMode.HYBRID) EngineMode.HYBRID else EngineMode.GOD_MODE
                    val updated = cloud.copy(
                        mode = targetMode,
                        enabled = true,
                        baseUrl = Kx3GatewayClient.normalizeUrl(url),
                        accessToken = session.accessToken,
                        refreshToken = session.refreshToken,
                        userLabel = session.user.label,
                        rpmLimit = session.user.rpmLimit,
                        dailyTokenQuota = session.user.dailyTokenQuota,
                        dailyTokensUsed = session.user.dailyTokensUsed,
                    )
                    container.settings.updateCloud { updated }
                    EngineModeSwitcher.switchTo(container.settings, targetMode)
                    if (updated.routeSearchThroughBackend) {
                        container.settings.updateTools { tools ->
                            tools.copy(
                                search = tools.search.copy(
                                    backend = SearchBackend.CUSTOM,
                                    custom = Kx3GatewayClient.managedSearch(updated.baseUrl, updated.accessToken),
                                ),
                            )
                        }
                    }
                    cloud = updated
                    accessKeyInput = ""
                }.onSuccess {
                    Toast.makeText(context, context.getString(R.string.cloud_backend_connected_toast), Toast.LENGTH_SHORT).show()
                }.onFailure { err ->
                    Toast.makeText(context, err.message ?: context.getString(R.string.cloud_backend_failed_toast), Toast.LENGTH_LONG).show()
                }
                connecting = false
            }
        }
    }

    val disconnectBackend: () -> Unit = {
        scope.launch {
            val previousUrl = cloud.normalizedBaseUrl
            container.settings.updateCloud {
                it.copy(mode = EngineMode.GRANDMASTER, enabled = false, accessToken = "", refreshToken = "", userLabel = "")
            }
            if (previousUrl.isNotBlank()) {
                container.settings.updateTools { tools ->
                    if (tools.search.backend == SearchBackend.CUSTOM && tools.search.custom.url.startsWith(previousUrl)) {
                        tools.copy(search = tools.search.copy(backend = SearchBackend.HTML_SCRAPE))
                    } else {
                        tools
                    }
                }
            }
            container.settings.deleteProvider(CloudBackendSettings.MANAGED_PROVIDER_ID)
            EngineModeSwitcher.switchTo(container.settings, EngineMode.GRANDMASTER)
            cloud = cloud.copy(mode = EngineMode.GRANDMASTER, enabled = false, accessToken = "", refreshToken = "", userLabel = "")
            Toast.makeText(context, context.getString(R.string.cloud_backend_disconnected_toast), Toast.LENGTH_SHORT).show()
        }
    }

    SettingsScaffold(stringResource(R.string.settings_network), onBack, save = save) { padding ->
        val current = network ?: return@SettingsScaffold
        val resolvedUrl = DohUrl.parse(current.dohUrl)
        val urlError = current.dohEnabled && current.dohUrl.isNotBlank() && resolvedUrl == null
        val activeMode = cloud.effectiveMode
        Column(Modifier.settingsPage(padding)) {
            SectionHeader(stringResource(R.string.cloud_backend_section), topPadding = 8.dp)

            EngineModeSelectorBar(
                selected = activeMode,
                onSelect = switchMode,
                modifier = Modifier.padding(bottom = 10.dp),
            )

            CardGroup {
                card { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Autorenew,
                        title = stringResource(R.string.cloud_backend_hybrid_fallback_title),
                        summary = stringResource(R.string.cloud_backend_hybrid_fallback_summary),
                        checked = cloud.hybridAutoFallback,
                        onCheckedChange = { enabled ->
                            cloud = cloud.copy(hybridAutoFallback = enabled)
                            scope.launch { container.settings.updateCloud { it.copy(hybridAutoFallback = enabled) } }
                        },
                        shape = shape,
                    )
                }
                card { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Search,
                        title = stringResource(R.string.cloud_backend_search_title),
                        summary = stringResource(R.string.cloud_backend_search_summary),
                        checked = cloud.routeSearchThroughBackend,
                        onCheckedChange = { enabled ->
                            cloud = cloud.copy(routeSearchThroughBackend = enabled)
                            scope.launch {
                                container.settings.updateCloud { it.copy(routeSearchThroughBackend = enabled) }
                                if (cloud.isConnected) {
                                    container.settings.updateTools { tools ->
                                        if (enabled) {
                                            tools.copy(
                                                search = tools.search.copy(
                                                    backend = SearchBackend.CUSTOM,
                                                    custom = Kx3GatewayClient.managedSearch(cloud.normalizedBaseUrl, cloud.accessToken),
                                                ),
                                            )
                                        } else if (tools.search.backend == SearchBackend.CUSTOM && tools.search.custom.url.startsWith(cloud.normalizedBaseUrl)) {
                                            tools.copy(search = tools.search.copy(backend = SearchBackend.HTML_SCRAPE))
                                        } else {
                                            tools
                                        }
                                    }
                                }
                            }
                        },
                        shape = shape,
                    )
                }
                card { shape ->
                    FieldsCard(shape) {
                        if (cloud.isConnected) {
                            Text(
                                text = stringResource(
                                    R.string.cloud_backend_connected_summary,
                                    cloud.userLabel.ifBlank { "owner" },
                                    cloud.dailyTokenQuota,
                                ),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.tertiary,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(bottom = 10.dp),
                            )
                        }
                        FormField(
                            value = cloud.baseUrl,
                            onValueChange = { cloud = cloud.copy(baseUrl = it) },
                            label = stringResource(R.string.cloud_backend_url),
                            placeholder = stringResource(R.string.cloud_backend_url_placeholder),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        FormField(
                            value = accessKeyInput,
                            onValueChange = { accessKeyInput = it },
                            label = stringResource(R.string.cloud_backend_access_key),
                            placeholder = stringResource(R.string.cloud_backend_access_key_placeholder),
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                        ) {
                            Button(
                                onClick = connectBackend,
                                enabled = !connecting && cloud.baseUrl.isNotBlank() && accessKeyInput.isNotBlank(),
                                shape = MaterialTheme.shapes.extraLarge,
                                contentPadding = PaddingValues(vertical = 12.dp, horizontal = 16.dp),
                                modifier = Modifier.weight(1f),
                            ) {
                                if (connecting) {
                                    CircularProgressIndicator(Modifier.size(ButtonDefaults.IconSize), strokeWidth = 2.dp)
                                } else {
                                    Text(stringResource(R.string.cloud_backend_connect))
                                }
                            }
                            if (cloud.isConnected) {
                                OutlinedButton(
                                    onClick = disconnectBackend,
                                    enabled = !connecting,
                                    shape = MaterialTheme.shapes.extraLarge,
                                    contentPadding = PaddingValues(vertical = 12.dp, horizontal = 16.dp),
                                ) {
                                    Text(stringResource(R.string.cloud_backend_disconnect))
                                }
                            }
                        }
                    }
                }
            }
            SectionCaption(stringResource(R.string.cloud_backend_hybrid_note), Modifier.padding(top = CAPTION_TOP))

            SectionHeader(stringResource(R.string.network_doh_title))
            CardGroup {
                card { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Dns,
                        title = stringResource(R.string.network_doh_title),
                        summary = stringResource(R.string.network_doh_summary),
                        checked = current.dohEnabled,
                        onCheckedChange = { network = current.copy(dohEnabled = it) },
                        shape = shape,
                    )
                }
                card { shape ->
                    FieldsCard(shape) {
                        FormField(
                            value = current.dohUrl,
                            onValueChange = { network = current.copy(dohUrl = it) },
                            label = stringResource(R.string.network_doh_server),
                            placeholder = stringResource(R.string.network_doh_server_placeholder),
                            enabled = current.dohEnabled,
                            isError = urlError,
                            supportingText = when {
                                urlError -> stringResource(R.string.network_doh_https_required)
                                resolvedUrl != null -> stringResource(R.string.network_doh_resolved, resolvedUrl)
                                else -> null
                            },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
            SectionCaption(stringResource(R.string.network_doh_bootstrap_note), Modifier.padding(top = CAPTION_TOP))
        }
    }
}

@Composable
private fun EngineModeSelectorBar(
    selected: EngineMode,
    onSelect: (EngineMode) -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = modifier.fillMaxWidth(),
    ) {
        ModeSegmentButton(
            label = stringResource(R.string.engine_mode_grandmaster_short),
            icon = MaterialSymbols.Rounded.Key,
            selected = selected == EngineMode.GRANDMASTER,
            accent = MaterialTheme.colorScheme.primary,
            onClick = { onSelect(EngineMode.GRANDMASTER) },
            modifier = Modifier.weight(1f),
        )
        ModeSegmentButton(
            label = stringResource(R.string.engine_mode_hybrid_short),
            icon = MaterialSymbols.Rounded.Hub,
            selected = selected == EngineMode.HYBRID,
            accent = MaterialTheme.colorScheme.secondary,
            onClick = { onSelect(EngineMode.HYBRID) },
            modifier = Modifier.weight(1f),
        )
        ModeSegmentButton(
            label = stringResource(R.string.engine_mode_god_short),
            icon = MaterialSymbols.Rounded.Bolt,
            selected = selected == EngineMode.GOD_MODE,
            accent = MaterialTheme.colorScheme.tertiary,
            onClick = { onSelect(EngineMode.GOD_MODE) },
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun ModeSegmentButton(
    label: String,
    icon: ImageVector,
    selected: Boolean,
    accent: androidx.compose.ui.graphics.Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(16.dp),
        color = if (selected) accent.copy(alpha = 0.16f) else MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(
            width = if (selected) 1.5.dp else 1.dp,
            color = if (selected) accent.copy(alpha = 0.72f) else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
        ),
        modifier = modifier,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(5.dp),
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 12.dp),
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = if (selected) accent else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(20.dp),
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                color = if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

private val CAPTION_TOP = 12.dp
