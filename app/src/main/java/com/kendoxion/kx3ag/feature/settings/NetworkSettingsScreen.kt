package com.kendoxion.kx3ag.feature.settings

import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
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
import com.composables.icons.materialsymbols.rounded.Content_paste
import com.composables.icons.materialsymbols.rounded.Dns
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Key
import com.composables.icons.materialsymbols.rounded.Network_check
import com.composables.icons.materialsymbols.rounded.Search
import com.composables.icons.materialsymbols.rounded.Shield_lock
import com.composables.icons.materialsymbols.rounded.Sync
import com.composables.icons.materialsymbols.rounded.Terminal
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.BuildConfig
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.CloudBackendSettings
import com.kendoxion.kx3ag.data.settings.EngineMode
import com.kendoxion.kx3ag.data.settings.EngineModeSwitcher
import com.kendoxion.kx3ag.data.settings.ModeSwitchResult
import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.data.settings.NetworkSettings
import com.kendoxion.kx3ag.data.settings.SearchBackend
import com.kendoxion.kx3ag.net.DohUrl
import com.kendoxion.kx3ag.net.GatewayStatusReport
import com.kendoxion.kx3ag.net.Kx3GatewayClient
import com.kendoxion.kx3ag.net.SetupDeepLink
import com.kendoxion.kx3ag.net.SetupDeepLinkApplier
import com.kendoxion.kx3ag.net.SetupDeepLinkPayload
import com.kendoxion.kx3ag.net.SetupLinkResult
import com.kendoxion.kx3ag.net.UpstreamModelHealth
import com.kendoxion.kx3ag.ui.components.FormField
import com.kendoxion.kx3ag.ui.components.SaveAction
import com.kendoxion.kx3ag.ui.components.SectionHeader
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.components.SetupDeepLinkConfirmDialog
import com.kendoxion.kx3ag.ui.components.stringRes
import kotlinx.coroutines.launch
import java.net.URI
import java.text.NumberFormat

private enum class UpstreamStatusFilter { ALL, WORKING, FAILED, UNCONFIGURED }

@Composable
fun NetworkSettingsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    var network by remember { mutableStateOf<NetworkSettings?>(null) }
    var saved by remember { mutableStateOf<NetworkSettings?>(null) }
    var cloud by remember { mutableStateOf(CloudBackendSettings()) }
    var showBackendStatus by remember { mutableStateOf(true) }
    var accessKeyInput by remember { mutableStateOf("") }
    var setupLinkInput by remember { mutableStateOf("") }
    var pendingSetupPayload by remember { mutableStateOf<SetupDeepLinkPayload?>(null) }
    var pendingSetupTargetMode by remember { mutableStateOf(EngineMode.GOD_MODE) }
    var applyingSetupLink by remember { mutableStateOf(false) }
    var connecting by remember { mutableStateOf(false) }

    val inspectSetupLink: (String) -> Unit = { raw ->
        when (val parsed = SetupDeepLink.parse(raw, allowDebugHttp = BuildConfig.DEBUG)) {
            is SetupLinkResult.Invalid -> {
                Toast.makeText(context, parsed.error.stringRes(), Toast.LENGTH_LONG).show()
            }
            is SetupLinkResult.Valid -> {
                scope.launch {
                    val currentSettings = container.settings.current()
                    val hasLocalByok = currentSettings.providers.any {
                        it.id != CloudBackendSettings.MANAGED_PROVIDER_ID && it.apiKey.isNotBlank()
                    }
                    pendingSetupTargetMode = if (hasLocalByok) EngineMode.HYBRID else EngineMode.GOD_MODE
                    pendingSetupPayload = parsed.payload
                }
            }
        }
    }

    // Live Backend Control Center state
    var statusReport by remember { mutableStateOf<GatewayStatusReport?>(null) }
    var gatewayLatencyMs by remember { mutableStateOf<Long?>(null) }
    var statusError by remember { mutableStateOf<String?>(null) }
    var upstreamModels by remember { mutableStateOf<List<UpstreamModelHealth>>(emptyList()) }
    var loadingStatus by remember { mutableStateOf(false) }
    var probingModels by remember { mutableStateOf(false) }
    var statusFilter by rememberSaveable { mutableStateOf(UpstreamStatusFilter.ALL) }
    var providerFilter by rememberSaveable { mutableStateOf("all") }

    suspend fun <T> withRefreshedCloudToken(
        currentCloud: CloudBackendSettings,
        call: suspend (token: String) -> T,
    ): T {
        return try {
            call(currentCloud.accessToken)
        } catch (err: Exception) {
            val isUnauthorized = err.message?.contains("HTTP 401") == true
            if (!isUnauthorized || currentCloud.refreshToken.isBlank()) throw err
            val refreshedToken = container.gateway.refreshAccessToken(
                currentCloud.normalizedBaseUrl,
                currentCloud.refreshToken,
            )
            val updatedCloud = currentCloud.copy(accessToken = refreshedToken)
            container.settings.updateCloud { it.copy(accessToken = refreshedToken) }
            container.settings.upsertProvider(Kx3GatewayClient.managedProvider(updatedCloud.normalizedBaseUrl, refreshedToken))
            cloud = updatedCloud
            call(refreshedToken)
        }
    }

    val refreshStatus: () -> Unit = {
        val currentCloud = cloud
        if (currentCloud.isConnected && !loadingStatus) {
            loadingStatus = true
            statusError = null
            scope.launch {
                runCatching {
                    withRefreshedCloudToken(currentCloud) { token ->
                        container.gateway.fetchStatus(currentCloud.normalizedBaseUrl, token)
                    }
                }.onSuccess { (report, latency) ->
                    statusReport = report
                    gatewayLatencyMs = latency
                    if (upstreamModels.isEmpty() || upstreamModels.all { it.status == "ready" || it.status == "unconfigured" }) {
                        upstreamModels = report.models
                    }
                    cloud = cloud.copy(
                        dailyTokensUsed = report.user.dailyTokensUsed,
                        dailyTokenQuota = report.user.dailyTokenQuota,
                        rpmLimit = report.user.rpmLimit,
                    )
                }.onFailure { err ->
                    statusError = err.message ?: "Offline"
                }
                loadingStatus = false
            }
        }
    }

    val runLiveProbe: () -> Unit = {
        val currentCloud = cloud
        if (currentCloud.isConnected && !probingModels) {
            probingModels = true
            statusError = null
            scope.launch {
                runCatching {
                    withRefreshedCloudToken(currentCloud) { token ->
                        container.gateway.probeUpstreamModels(currentCloud.normalizedBaseUrl, token)
                    }
                }.onSuccess { probe ->
                    upstreamModels = probe.models
                    Toast.makeText(
                        context,
                        context.getString(R.string.backend_probe_done_toast, probe.workingCount, probe.failedCount),
                        Toast.LENGTH_SHORT,
                    ).show()
                }.onFailure { err ->
                    statusError = err.message ?: "Probe failed"
                    Toast.makeText(context, statusError, Toast.LENGTH_LONG).show()
                }
                probingModels = false
            }
        }
    }

    LaunchedEffect(Unit) {
        val current = container.settings.current()
        saved = current.network
        network = current.network
        cloud = current.cloud
        showBackendStatus = current.ui.showBackendStatus
        if (current.cloud.isConnected) {
            loadingStatus = true
            runCatching {
                withRefreshedCloudToken(current.cloud) { token ->
                    container.gateway.fetchStatus(current.cloud.normalizedBaseUrl, token)
                }
            }.onSuccess { (report, latency) ->
                statusReport = report
                gatewayLatencyMs = latency
                upstreamModels = report.models
            }.onFailure { err ->
                statusError = err.message ?: "Offline"
            }
            loadingStatus = false
        }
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
        val url = (if (cloud.autoBaseUrl) CloudBackendSettings.DEFAULT_GATEWAY_URL else cloud.baseUrl).trim()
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
                    runCatching {
                        container.gateway.fetchStatus(updated.normalizedBaseUrl, updated.accessToken)
                    }.onSuccess { (report, latency) ->
                        statusReport = report
                        gatewayLatencyMs = latency
                        upstreamModels = report.models
                        statusError = null
                    }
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
            statusReport = null
            upstreamModels = emptyList()
            gatewayLatencyMs = null
            statusError = null
            Toast.makeText(context, context.getString(R.string.cloud_backend_disconnected_toast), Toast.LENGTH_SHORT).show()
        }
    }

    pendingSetupPayload?.let { payload ->
        val existingDomain = cloud.takeIf { it.isConnected }?.normalizedBaseUrl?.let { url ->
            runCatching { URI(url).host }.getOrNull() ?: url
        }
        SetupDeepLinkConfirmDialog(
            payload = payload,
            existingConnectedDomain = existingDomain,
            targetMode = pendingSetupTargetMode,
            applying = applyingSetupLink,
            onConfirm = {
                if (applyingSetupLink) return@SetupDeepLinkConfirmDialog
                applyingSetupLink = true
                scope.launch {
                    runCatching {
                        SetupDeepLinkApplier.apply(
                            payload = payload,
                            settings = container.settings,
                            gateway = container.gateway,
                        )
                    }.onSuccess { outcome ->
                        pendingSetupPayload = null
                        setupLinkInput = ""
                        accessKeyInput = ""
                        cloud = container.settings.current().cloud
                        if (outcome.statusReport != null) {
                            statusReport = outcome.statusReport
                            gatewayLatencyMs = outcome.latencyMs
                            upstreamModels = outcome.statusReport.models
                            statusError = null
                        } else if (outcome.pingOk) {
                            gatewayLatencyMs = outcome.latencyMs
                            statusError = null
                        } else {
                            statusError = outcome.statusError ?: "Offline"
                        }
                        val modeLabel = context.getString(
                            if (outcome.mode == EngineMode.HYBRID) R.string.engine_mode_hybrid_short
                            else R.string.engine_mode_god_short,
                        )
                        val msg = if (outcome.pingOk && outcome.latencyMs != null) {
                            context.getString(R.string.setup_link_applied_ping_ok, modeLabel, outcome.latencyMs)
                        } else {
                            context.getString(R.string.setup_link_applied_ping_warn, modeLabel)
                        }
                        Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
                    }.onFailure { err ->
                        Toast.makeText(
                            context,
                            err.message ?: context.getString(R.string.cloud_backend_failed_toast),
                            Toast.LENGTH_LONG,
                        ).show()
                    }
                    applyingSetupLink = false
                }
            },
            onDismiss = { pendingSetupPayload = null },
        )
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
                        icon = MaterialSymbols.Rounded.Network_check,
                        title = stringResource(R.string.appearance_show_backend_status),
                        summary = stringResource(R.string.appearance_show_backend_status_summary),
                        checked = showBackendStatus,
                        onCheckedChange = { enabled ->
                            showBackendStatus = enabled
                            scope.launch { container.settings.updateInterface { it.copy(showBackendStatus = enabled) } }
                        },
                        shape = shape,
                    )
                }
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
                    // Arcane Obsidian & Gold Quick Setup Card (kx3://setup Deep Link / QR + manual paste with HMAC-SHA256 check)
                    Surface(
                        shape = shape,
                        color = MaterialTheme.colorScheme.surfaceContainerHigh,
                        border = BorderStroke(1.dp, Color(0xFFD4A843).copy(alpha = 0.55f)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.padding(16.dp),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = Color(0xFFD4A843).copy(alpha = 0.16f),
                                    border = BorderStroke(1.dp, Color(0xFFD4A843).copy(alpha = 0.5f)),
                                    modifier = Modifier.size(36.dp),
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = MaterialSymbols.Rounded.Terminal,
                                            contentDescription = null,
                                            tint = Color(0xFFF0C75E),
                                            modifier = Modifier.size(20.dp),
                                        )
                                    }
                                }
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        text = stringResource(R.string.cloud_quick_setup_title),
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold,
                                        color = MaterialTheme.colorScheme.onSurface,
                                    )
                                    Text(
                                        text = stringResource(R.string.cloud_quick_setup_badge),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = Color(0xFFD4A843),
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                }
                            }
                            Text(
                                text = stringResource(R.string.cloud_quick_setup_instruction),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            FormField(
                                value = setupLinkInput,
                                onValueChange = { setupLinkInput = it },
                                label = stringResource(R.string.setup_link_input_label),
                                placeholder = stringResource(R.string.setup_link_input_placeholder),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                OutlinedButton(
                                    onClick = {
                                        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                        val clipText = cm?.primaryClip?.takeIf { it.itemCount > 0 }
                                            ?.getItemAt(0)?.coerceToText(context)?.toString()?.trim().orEmpty()
                                        if (clipText.isBlank()) {
                                            Toast.makeText(context, R.string.setup_link_clipboard_empty, Toast.LENGTH_SHORT).show()
                                        } else {
                                            setupLinkInput = clipText
                                            inspectSetupLink(clipText)
                                        }
                                    },
                                    border = BorderStroke(1.dp, Color(0xFFD4A843).copy(alpha = 0.55f)),
                                    shape = RoundedCornerShape(12.dp),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Icon(
                                        imageVector = MaterialSymbols.Rounded.Content_paste,
                                        contentDescription = null,
                                        tint = Color(0xFFD4A843),
                                        modifier = Modifier.size(16.dp),
                                    )
                                    Text(
                                        text = stringResource(R.string.cloud_quick_setup_paste_btn),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.padding(start = 6.dp),
                                    )
                                }
                                Button(
                                    onClick = {
                                        if (setupLinkInput.isNotBlank()) {
                                            inspectSetupLink(setupLinkInput)
                                        } else {
                                            Toast.makeText(context, R.string.setup_link_scan_camera_hint, Toast.LENGTH_LONG).show()
                                        }
                                    },
                                    shape = RoundedCornerShape(12.dp),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Icon(
                                        imageVector = MaterialSymbols.Rounded.Key,
                                        contentDescription = null,
                                        modifier = Modifier.size(16.dp),
                                    )
                                    Text(
                                        text = stringResource(
                                            if (setupLinkInput.isNotBlank()) R.string.setup_link_verify_btn
                                            else R.string.cloud_quick_setup_scan_btn,
                                        ),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.padding(start = 6.dp),
                                    )
                                }
                            }
                        }
                    }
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
                        Text(
                            text = stringResource(R.string.cloud_backend_url_heading),
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(bottom = 4.dp),
                        )
                        // Auto / Manual Base URL selector
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                        ) {
                            FilterChip(
                                selected = cloud.autoBaseUrl,
                                onClick = {
                                    val next = cloud.copy(autoBaseUrl = true, baseUrl = CloudBackendSettings.DEFAULT_GATEWAY_URL)
                                    cloud = next
                                    scope.launch { container.settings.updateCloud { it.copy(autoBaseUrl = true, baseUrl = CloudBackendSettings.DEFAULT_GATEWAY_URL) } }
                                },
                                label = { Text(stringResource(R.string.base_url_mode_auto), fontWeight = FontWeight.Bold) },
                                modifier = Modifier.weight(1f),
                            )
                            FilterChip(
                                selected = !cloud.autoBaseUrl,
                                onClick = {
                                    val next = cloud.copy(autoBaseUrl = false)
                                    cloud = next
                                    scope.launch { container.settings.updateCloud { it.copy(autoBaseUrl = false) } }
                                },
                                label = { Text(stringResource(R.string.base_url_mode_manual), fontWeight = FontWeight.Bold) },
                                modifier = Modifier.weight(1f),
                            )
                        }
                        if (cloud.autoBaseUrl) {
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = MaterialTheme.colorScheme.surfaceContainerHighest.copy(alpha = 0.7f),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.45f)),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        text = stringResource(R.string.base_url_auto_badge),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.primary,
                                        fontWeight = FontWeight.Bold,
                                    )
                                    Text(
                                        text = CloudBackendSettings.DEFAULT_GATEWAY_URL,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurface,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                            Text(
                                text = stringResource(R.string.cloud_backend_url_hint),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(top = 4.dp, start = 4.dp, end = 4.dp),
                            )
                        } else {
                            FormField(
                                value = cloud.baseUrl,
                                onValueChange = { value ->
                                    if (SetupDeepLink.looksLikeSetupLink(value)) {
                                        setupLinkInput = value.trim()
                                        inspectSetupLink(value)
                                    } else {
                                        cloud = cloud.copy(baseUrl = value)
                                    }
                                },
                                label = stringResource(R.string.cloud_backend_url),
                                placeholder = stringResource(R.string.cloud_backend_url_placeholder_example),
                                supportingText = stringResource(R.string.cloud_backend_url_hint),
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        Text(
                            text = stringResource(R.string.cloud_backend_key_heading),
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(top = 12.dp, bottom = 2.dp),
                        )
                        FormField(
                            value = accessKeyInput,
                            onValueChange = { value ->
                                if (SetupDeepLink.looksLikeSetupLink(value)) {
                                    setupLinkInput = value.trim()
                                    inspectSetupLink(value)
                                } else {
                                    accessKeyInput = value
                                }
                            },
                            label = stringResource(R.string.cloud_backend_access_key),
                            placeholder = stringResource(R.string.cloud_backend_access_key_placeholder),
                            supportingText = stringResource(R.string.cloud_backend_key_hint),
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                        ) {
                            Button(
                                onClick = connectBackend,
                                enabled = !connecting && (cloud.autoBaseUrl || cloud.baseUrl.isNotBlank()) && accessKeyInput.isNotBlank(),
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

            // Full Backend Control Center & Upstream Models Monitor
            if (cloud.isConnected) {
                SectionHeader(stringResource(R.string.backend_control_section))
                BackendControlCenterCard(
                    report = statusReport,
                    latencyMs = gatewayLatencyMs,
                    error = statusError,
                    loading = loadingStatus,
                    probing = probingModels,
                    models = upstreamModels,
                    statusFilter = statusFilter,
                    providerFilter = providerFilter,
                    onStatusFilter = { statusFilter = it },
                    onProviderFilter = { providerFilter = it },
                    onRefresh = refreshStatus,
                    onProbeAll = runLiveProbe,
                    onSelectModel = { modelId ->
                        scope.launch {
                            val currentCloud = cloud
                            if (currentCloud.isConnected) {
                                container.settings.upsertProvider(
                                    Kx3GatewayClient.managedProvider(currentCloud.normalizedBaseUrl, currentCloud.accessToken),
                                )
                            }
                            container.settings.setActiveSelection(
                                ModelSelection(CloudBackendSettings.MANAGED_PROVIDER_ID, modelId),
                            )
                            Toast.makeText(
                                context,
                                context.getString(R.string.backend_model_selected_toast, modelId),
                                Toast.LENGTH_SHORT,
                            ).show()
                        }
                    },
                )
            }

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

            SectionHeader(stringResource(R.string.network_privacy_section))
            CardGroup {
                card { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Shield_lock,
                        title = stringResource(R.string.network_secret_redactor_title),
                        summary = stringResource(R.string.network_secret_redactor_summary),
                        checked = current.secretRedactionEnabled,
                        onCheckedChange = { enabled ->
                            val updated = current.copy(secretRedactionEnabled = enabled)
                            network = updated
                            saved = saved?.copy(secretRedactionEnabled = enabled)
                            scope.launch { container.settings.updateNetwork(updated) }
                        },
                        shape = shape,
                    )
                }
            }
        }
    }
}

@Composable
private fun BackendControlCenterCard(
    report: GatewayStatusReport?,
    latencyMs: Long?,
    error: String?,
    loading: Boolean,
    probing: Boolean,
    models: List<UpstreamModelHealth>,
    statusFilter: UpstreamStatusFilter,
    providerFilter: String,
    onStatusFilter: (UpstreamStatusFilter) -> Unit,
    onProviderFilter: (String) -> Unit,
    onRefresh: () -> Unit,
    onProbeAll: () -> Unit,
    onSelectModel: (String) -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val isOnline = report?.online == true && error == null
    val statusColor = when {
        loading -> Color(0xFFF5B841)
        isOnline -> Color(0xFF3CE87B)
        else -> Color(0xFFFF6154)
    }
    val filteredModels = remember(models, statusFilter, providerFilter) {
        models.filter { m ->
            val stOk = when (statusFilter) {
                UpstreamStatusFilter.ALL -> true
                UpstreamStatusFilter.WORKING -> m.status == "working" || m.status == "ready"
                UpstreamStatusFilter.FAILED -> m.status == "failed"
                UpstreamStatusFilter.UNCONFIGURED -> m.status == "unconfigured"
            }
            val prOk = providerFilter == "all" || m.provider.equals(providerFilter, ignoreCase = true)
            stOk && prOk
        }
    }
    val providersAvailable = remember(models) {
        listOf("all") + models.map { it.provider }.distinct()
    }

    Surface(
        shape = RoundedCornerShape(22.dp),
        color = colors.surfaceContainer,
        border = BorderStroke(1.dp, statusColor.copy(alpha = 0.45f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // Online header row
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(Modifier.size(10.dp).clip(CircleShape).background(statusColor))
                    Column {
                        Text(
                            text = when {
                                loading -> stringResource(R.string.backend_status_checking)
                                isOnline -> stringResource(R.string.backend_status_online)
                                else -> stringResource(R.string.backend_status_offline)
                            },
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = colors.onSurface,
                        )
                        val meta = when {
                            error != null -> error
                            report != null -> buildString {
                                append("v${report.version}")
                                latencyMs?.let { append(" · ${it} ms") }
                                append(" · ${report.user.rpmLimit} RPM")
                            }
                            else -> ""
                        }
                        if (meta.isNotEmpty()) {
                            Text(
                                text = meta,
                                style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
                                color = if (error != null) colors.error else colors.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
                OutlinedButton(
                    onClick = onRefresh,
                    enabled = !loading && !probing,
                    shape = CircleShape,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Icon(MaterialSymbols.Rounded.Sync, contentDescription = null, modifier = Modifier.size(16.dp))
                }
            }

            // Daily token quota progress bar
            if (report != null && report.user.dailyTokenQuota > 0L) {
                val frac = (report.user.dailyTokensUsed.toFloat() / report.user.dailyTokenQuota.toFloat()).coerceIn(0f, 1f)
                val fmt = remember { NumberFormat.getIntegerInstance() }
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(
                            text = stringResource(R.string.backend_quota_label),
                            style = MaterialTheme.typography.labelSmall,
                            color = colors.onSurfaceVariant,
                        )
                        Text(
                            text = "${fmt.format(report.user.dailyTokensUsed)} / ${fmt.format(report.user.dailyTokenQuota)}",
                            style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
                            color = colors.onSurface,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(6.dp)
                            .clip(CircleShape)
                            .background(colors.surfaceContainerHighest),
                    ) {
                        if (frac > 0f) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(frac)
                                    .fillMaxHeight()
                                    .clip(CircleShape)
                                    .background(colors.primary),
                            )
                        }
                    }
                }
            }

            // Configured provider secret pills
            if (report != null && report.providers.isNotEmpty()) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    report.providers.forEach { (name, active) ->
                        val chipColor = if (active) Color(0xFF3CE87B) else colors.onSurfaceVariant
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(chipColor.copy(alpha = if (active) 0.14f else 0.08f))
                                .padding(horizontal = 9.dp, vertical = 4.dp),
                        ) {
                            Box(Modifier.size(6.dp).clip(CircleShape).background(chipColor))
                            Text(
                                text = name.replaceFirstChar { it.uppercase() },
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Normal,
                                color = if (active) colors.onSurface else colors.onSurfaceVariant,
                            )
                        }
                    }
                }
            }

            // Live Probe button
            Button(
                onClick = onProbeAll,
                enabled = !probing && !loading,
                shape = CircleShape,
                modifier = Modifier.fillMaxWidth(),
                contentPadding = PaddingValues(vertical = 11.dp),
            ) {
                if (probing) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = colors.onPrimary,
                    )
                    Text(
                        text = stringResource(R.string.backend_probing_models),
                        modifier = Modifier.padding(start = 8.dp),
                    )
                } else {
                    Text(stringResource(R.string.backend_probe_all_button))
                }
            }

            // Status filter row
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
            ) {
                FilterChip(
                    selected = statusFilter == UpstreamStatusFilter.ALL,
                    onClick = { onStatusFilter(UpstreamStatusFilter.ALL) },
                    label = { Text(stringResource(R.string.backend_filter_all, models.size)) },
                )
                FilterChip(
                    selected = statusFilter == UpstreamStatusFilter.WORKING,
                    onClick = { onStatusFilter(UpstreamStatusFilter.WORKING) },
                    label = {
                        Text(
                            stringResource(
                                R.string.backend_filter_working,
                                models.count { it.status == "working" || it.status == "ready" },
                            ),
                        )
                    },
                )
                FilterChip(
                    selected = statusFilter == UpstreamStatusFilter.FAILED,
                    onClick = { onStatusFilter(UpstreamStatusFilter.FAILED) },
                    label = {
                        Text(
                            stringResource(
                                R.string.backend_filter_failed,
                                models.count { it.status == "failed" },
                            ),
                        )
                    },
                )
                FilterChip(
                    selected = statusFilter == UpstreamStatusFilter.UNCONFIGURED,
                    onClick = { onStatusFilter(UpstreamStatusFilter.UNCONFIGURED) },
                    label = {
                        Text(
                            stringResource(
                                R.string.backend_filter_unconfigured,
                                models.count { it.status == "unconfigured" },
                            ),
                        )
                    },
                )
            }

            // Provider filter row
            if (providersAvailable.size > 2) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                ) {
                    providersAvailable.forEach { provider ->
                        FilterChip(
                            selected = providerFilter == provider,
                            onClick = { onProviderFilter(provider) },
                            label = {
                                Text(
                                    if (provider == "all") {
                                        stringResource(R.string.backend_provider_all)
                                    } else {
                                        provider.replaceFirstChar { it.uppercase() }
                                    },
                                )
                            },
                        )
                    }
                }
            }

            // Filtered upstream model rows
            if (filteredModels.isEmpty()) {
                Text(
                    text = stringResource(R.string.backend_models_empty_filter),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.onSurfaceVariant,
                    modifier = Modifier.padding(vertical = 6.dp),
                )
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    filteredModels.forEach { model ->
                        val dotColor = when (model.status) {
                            "working" -> Color(0xFF3CE87B)
                            "ready" -> Color(0xFF79D8F2)
                            "failed" -> Color(0xFFFF6154)
                            else -> colors.outline
                        }
                        val statusLabel = when (model.status) {
                            "working" -> model.latencyMs?.let { "OK · ${it} ms" } ?: "OK"
                            "ready" -> stringResource(R.string.backend_model_ready)
                            "failed" -> model.error?.take(52) ?: "HTTP ${model.httpStatus ?: "err"}"
                            else -> stringResource(R.string.backend_model_no_key)
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(colors.surfaceContainerHigh.copy(alpha = 0.65f))
                                .padding(horizontal = 10.dp, vertical = 9.dp),
                        ) {
                            Box(Modifier.size(8.dp).clip(CircleShape).background(dotColor))
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    text = model.id,
                                    style = MaterialTheme.typography.labelLarge,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (model.configured) colors.onSurface else colors.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = "${model.provider} · $statusLabel",
                                    style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
                                    color = if (model.status == "failed") colors.error else colors.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            if (model.status == "working" || model.status == "ready") {
                                Surface(
                                    onClick = { onSelectModel(model.id) },
                                    shape = CircleShape,
                                    color = colors.primaryContainer,
                                    contentColor = colors.onPrimaryContainer,
                                ) {
                                    Text(
                                        text = stringResource(R.string.backend_model_use_btn),
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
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
    accent: Color,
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
