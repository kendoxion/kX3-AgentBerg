package com.kendoxion.kx3ag.feature.multitool

import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Bug_report
import com.composables.icons.materialsymbols.rounded.Chevron_right
import com.composables.icons.materialsymbols.rounded.Code
import com.composables.icons.materialsymbols.rounded.Dns
import com.composables.icons.materialsymbols.rounded.Key
import com.composables.icons.materialsymbols.rounded.Network_check
import com.composables.icons.materialsymbols.rounded.Neurology
import com.composables.icons.materialsymbols.rounded.Rocket_launch
import com.composables.icons.materialsymbols.rounded.Schedule
import com.composables.icons.materialsymbols.rounded.Send
import com.composables.icons.materialsymbols.rounded.Terminal
import com.composables.icons.materialsymbols.rounded.Web_asset
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.system.shell.LinuxInstallPhase
import com.kendoxion.kx3ag.tools.multitool.LogcatTool
import com.kendoxion.kx3ag.tools.multitool.NetDiagTool
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Composable
fun MultitoolHubScreen(
    onBack: () -> Unit,
    onOpenLocalModels: () -> Unit,
    onOpenTerminal: () -> Unit,
    onOpenWebSandbox: () -> Unit,
    onOpenSsh: () -> Unit,
    onOpenTelegram: () -> Unit,
    onOpenAutomations: () -> Unit,
    onOpenSetupWizard: () -> Unit,
) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val statusColors = LocalStatusColors.current

    val localModels by container.localModels.models.collectAsStateWithLifecycle()
    val runtime by container.localEngine.runtime.collectAsStateWithLifecycle()
    val linuxState by container.shellAccess.linux.bootstrapState.collectAsStateWithLifecycle()
    val artifacts by container.artifacts.artifacts.collectAsStateWithLifecycle()
    val sshProfiles by container.sshManager.profiles.collectAsStateWithLifecycle()
    val tgStatus by container.telegramBridge.status.collectAsStateWithLifecycle()
    val automations by container.automations.tasks.collectAsStateWithLifecycle()
    val ghToken by container.githubTokens.token.collectAsStateWithLifecycle()

    var showGithubSheet by remember { mutableStateOf(false) }
    var diagSheetTitle by remember { mutableStateOf<String?>(null) }
    var diagSheetBody by remember { mutableStateOf("") }

    LaunchedEffect(Unit) { container.localEngine.probeHardware() }

    SettingsScaffold(title = stringResource(R.string.mt_hub_title), onBack = onBack) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding() + 8.dp, bottom = 36.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            item {
                Text(
                    stringResource(R.string.mt_hub_subtitle),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = 4.dp),
                )
            }

            item {
                HubTileCard(
                    icon = MaterialSymbols.Rounded.Neurology,
                    title = stringResource(R.string.local_models_title),
                    subtitle = "${localModels.size} GGUF • ${if (runtime.vulkanAvailable) "Vulkan GPU" else "KleidiAI CPU"}",
                    highlight = localModels.isNotEmpty(),
                    onClick = onOpenLocalModels,
                )
            }

            item {
                val linuxReady = linuxState.phase == LinuxInstallPhase.READY
                HubTileCard(
                    icon = MaterialSymbols.Rounded.Terminal,
                    title = stringResource(R.string.mt_terminal_title),
                    subtitle = if (linuxReady) "Alpine Linux PTY ready • ${linuxState.installedPacks.size} packs" else "Native PTY (Linux / Sandbox / Root)",
                    highlight = linuxReady,
                    onClick = onOpenTerminal,
                )
            }

            item {
                HubTileCard(
                    icon = MaterialSymbols.Rounded.Web_asset,
                    title = stringResource(R.string.mt_web_sandbox_title),
                    subtitle = "${artifacts.size} HTML/JS artifacts • Live WebView & localhost preview",
                    highlight = artifacts.isNotEmpty(),
                    onClick = onOpenWebSandbox,
                )
            }

            item {
                HubTileCard(
                    icon = MaterialSymbols.Rounded.Dns,
                    title = stringResource(R.string.mt_ssh_title),
                    subtitle = "${sshProfiles.size} remote SSH/VPS server(s) saved",
                    highlight = sshProfiles.isNotEmpty(),
                    onClick = onOpenSsh,
                )
            }

            item {
                HubTileCard(
                    icon = MaterialSymbols.Rounded.Send,
                    title = stringResource(R.string.mt_telegram_title),
                    subtitle = if (tgStatus.running) "ONLINE • ${tgStatus.messagesHandled} messages handled" else "Remote control InvokerKX3 from Telegram",
                    highlight = tgStatus.running,
                    onClick = onOpenTelegram,
                )
            }

            item {
                val enabledCount = automations.count { it.enabled }
                HubTileCard(
                    icon = MaterialSymbols.Rounded.Schedule,
                    title = stringResource(R.string.mt_auto_title),
                    subtitle = "$enabledCount / ${automations.size} active scheduled tasks",
                    highlight = enabledCount > 0,
                    onClick = onOpenAutomations,
                )
            }

            item {
                HubTileCard(
                    icon = MaterialSymbols.Rounded.Code,
                    title = stringResource(R.string.mt_github_title),
                    subtitle = if (ghToken.isNotBlank()) "GitHub PAT configured • API & PR/Issue tools ready" else "Set GitHub token for issues, PRs & CI inspection",
                    highlight = ghToken.isNotBlank(),
                    onClick = { showGithubSheet = true },
                )
            }

            item {
                Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.mt_quick_diag_title), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilledTonalButton(
                                onClick = {
                                    diagSheetTitle = "Network & LAN Diagnostics"
                                    diagSheetBody = "Probing interfaces & DNS..."
                                    scope.launch {
                                        val tool = NetDiagTool()
                                        val lan = tool.execute(buildJsonObject { put("action", "lan_info") }, ToolSettings()).content
                                        val dns = tool.execute(buildJsonObject { put("action", "dns"); put("host", "huggingface.co") }, ToolSettings()).content
                                        val tls = tool.execute(buildJsonObject { put("action", "tls_cert"); put("host", "api.github.com") }, ToolSettings()).content
                                        diagSheetBody = "$lan\n\n$dns\n\n$tls"
                                    }
                                },
                                modifier = Modifier.weight(1f),
                            ) {
                                Icon(MaterialSymbols.Rounded.Network_check, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.size(6.dp))
                                Text("Net / TLS", maxLines = 1)
                            }
                            OutlinedButton(
                                onClick = {
                                    diagSheetTitle = "Android Logcat (Last 80)"
                                    diagSheetBody = "Reading logcat..."
                                    scope.launch {
                                        val tool = LogcatTool(container.shellAccess)
                                        val out = tool.execute(buildJsonObject { put("lines", 80); put("priority", "W") }, container.settings.current().tools)
                                        diagSheetBody = out.content
                                    }
                                },
                                modifier = Modifier.weight(1f),
                            ) {
                                Icon(MaterialSymbols.Rounded.Bug_report, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.size(6.dp))
                                Text("Logcat", maxLines = 1)
                            }
                        }
                    }
                }
            }

            item {
                HubTileCard(
                    icon = MaterialSymbols.Rounded.Rocket_launch,
                    title = stringResource(R.string.setup_v9_settings_row_title),
                    subtitle = stringResource(R.string.setup_v9_settings_row_subtitle),
                    highlight = false,
                    onClick = onOpenSetupWizard,
                )
            }
        }
    }

    if (showGithubSheet) {
        AppBottomSheet(onDismissRequest = { showGithubSheet = false }) {
            var tokenInput by remember(ghToken) { mutableStateOf(ghToken) }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(stringResource(R.string.mt_github_title), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(stringResource(R.string.mt_github_subtitle), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedTextField(
                    value = tokenInput,
                    onValueChange = { tokenInput = it },
                    label = { Text("GitHub Personal Access Token") },
                    placeholder = { Text("ghp_... / github_pat_...") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = {
                        container.githubTokens.save(tokenInput)
                        showGithubSheet = false
                        Toast.makeText(context, R.string.settings_saved, Toast.LENGTH_SHORT).show()
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(MaterialSymbols.Rounded.Key, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.size(6.dp))
                    Text(stringResource(R.string.settings_save))
                }
                Spacer(Modifier.height(10.dp))
            }
        }
    }

    diagSheetTitle?.let { title ->
        AppBottomSheet(onDismissRequest = { diagSheetTitle = null }) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 12.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surfaceContainerLowest) {
                    Text(
                        diagSheetBody,
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                        modifier = Modifier.fillMaxWidth().padding(12.dp),
                    )
                }
                Spacer(Modifier.height(10.dp))
            }
        }
    }
}

@Composable
private fun HubTileCard(
    icon: ImageVector,
    title: String,
    subtitle: String,
    highlight: Boolean,
    onClick: () -> Unit,
) {
    val statusColors = LocalStatusColors.current
    Kx3GlassSurface(onClick = onClick, shape = RoundedCornerShape(20.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(
                icon,
                contentDescription = null,
                tint = if (highlight) statusColors.success else MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(24.dp),
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Icon(MaterialSymbols.Rounded.Chevron_right, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
        }
    }
}
