package com.kendoxion.kx3ag.feature.terminal

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Download
import com.composables.icons.materialsymbols.rounded.Package_2
import com.composables.icons.materialsymbols.rounded.Refresh
import com.composables.icons.materialsymbols.rounded.Send
import com.composables.icons.materialsymbols.rounded.Stop
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.system.shell.AccessStatus
import com.kendoxion.kx3ag.system.shell.LinuxInstallPhase
import com.kendoxion.kx3ag.system.shell.LinuxPackagePack
import com.kendoxion.kx3ag.terminal.TerminalProfile
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.launch

@Composable
fun InteractiveTerminalScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val statusColors = LocalStatusColors.current

    val termState by container.terminals.terminal.collectAsStateWithLifecycle()
    val linuxState by container.shellAccess.linux.bootstrapState.collectAsStateWithLifecycle()

    var inputLine by rememberSaveable { mutableStateOf("") }
    var showApkSheet by remember { mutableStateOf(false) }
    var customPkg by rememberSaveable { mutableStateOf("") }
    var installingCustom by remember { mutableStateOf(false) }
    val scrollState = rememberScrollState()

    LaunchedEffect(Unit) {
        if (!termState.running && termState.output.isEmpty()) {
            val profile = if (container.shellAccess.linux.status() == AccessStatus.READY) {
                TerminalProfile.LINUX
            } else {
                TerminalProfile.SANDBOX
            }
            container.terminals.startInteractive(profile)
        }
    }

    LaunchedEffect(termState.output.length) {
        scrollState.animateScrollTo(scrollState.maxValue)
    }

    fun submitLine() {
        val text = inputLine
        inputLine = ""
        container.terminals.sendInput("$text\n")
    }

    SettingsScaffold(
        title = stringResource(R.string.mt_terminal_title),
        onBack = onBack,
        actions = {
            IconButton(onClick = { showApkSheet = true }) {
                Icon(MaterialSymbols.Rounded.Package_2, contentDescription = stringResource(R.string.mt_terminal_packages))
            }
            IconButton(onClick = { container.terminals.clearOutput() }) {
                Icon(MaterialSymbols.Rounded.Delete, contentDescription = stringResource(R.string.mt_terminal_clear))
            }
            IconButton(onClick = { container.terminals.startInteractive(termState.profile) }) {
                Icon(MaterialSymbols.Rounded.Refresh, contentDescription = stringResource(R.string.mt_terminal_restart))
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(top = padding.calculateTopPadding())
                .imePadding()
                .navigationBarsPadding(),
        ) {
            // Shell switcher + live status strip
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val profiles = listOf(
                    TerminalProfile.LINUX to "Linux",
                    TerminalProfile.SANDBOX to "Sandbox",
                    TerminalProfile.ROOT to "Root",
                )
                profiles.forEachIndexed { idx, (profile, label) ->
                    val checked = termState.profile == profile
                    ToggleButton(
                        checked = checked,
                        onCheckedChange = {
                            if (!checked || !termState.running) {
                                container.terminals.startInteractive(profile)
                            }
                        },
                        modifier = Modifier.weight(1f),
                        shapes = when (idx) {
                            0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                            profiles.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                            else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                        },
                        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 6.dp),
                    ) {
                        Text(label, style = MaterialTheme.typography.labelMedium, maxLines = 1)
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(
                    Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(if (termState.running) statusColors.success else MaterialTheme.colorScheme.error),
                )
                Text(
                    text = when {
                        termState.running -> "PTY active • PID ${termState.pid} • ${termState.profile.name}"
                        termState.exitCode != null -> "Exited (${termState.exitCode})"
                        else -> "Stopped"
                    },
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                if (termState.running) {
                    IconButton(onClick = { container.terminals.stopInteractive() }, modifier = Modifier.size(28.dp)) {
                        Icon(MaterialSymbols.Rounded.Stop, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(16.dp))
                    }
                }
            }

            if (linuxState.busy) {
                LinearProgressIndicator(progress = { linuxState.progress }, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp))
            }

            // Main obsidian terminal viewport
            Surface(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                shape = RoundedCornerShape(16.dp),
                color = Color(0xFF050706),
            ) {
                Box(Modifier.fillMaxSize().padding(12.dp)) {
                    SelectionContainer {
                        Text(
                            text = buildString {
                                if (termState.error != null) {
                                    appendLine("[ERROR] ${termState.error}")
                                    appendLine("Tip: Tap the Package icon above to install Alpine Linux rootfs.")
                                }
                                append(termState.output.ifEmpty { "InvokerKX3 Native PTY ready.\nType commands below or tap quick keys.\n" })
                            },
                            style = MaterialTheme.typography.bodySmall.copy(
                                fontFamily = TacticalMonoFont,
                                fontSize = 12.sp,
                                lineHeight = 17.sp,
                                color = Color(0xFFD6EADF),
                            ),
                            modifier = Modifier.fillMaxSize().verticalScroll(scrollState),
                        )
                    }
                }
            }

            // Hardware extra-keys accessory bar (like Termux / Aether)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 12.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                val quickKeys: List<Pair<String, ByteArray>> = listOf(
                    "ESC" to byteArrayOf(0x1B),
                    "TAB" to byteArrayOf(0x09),
                    "Ctrl+C" to byteArrayOf(0x03),
                    "Ctrl+D" to byteArrayOf(0x04),
                    "Ctrl+L" to byteArrayOf(0x0C),
                    "↑" to "\u001B[A".toByteArray(),
                    "↓" to "\u001B[B".toByteArray(),
                    "|" to "|".toByteArray(),
                    "/" to "/".toByteArray(),
                    "~" to "~".toByteArray(),
                    "-" to "-".toByteArray(),
                )
                quickKeys.forEach { (label, seq) ->
                    Surface(
                        onClick = { container.terminals.sendBytes(seq) },
                        shape = RoundedCornerShape(10.dp),
                        color = MaterialTheme.colorScheme.surfaceContainerHigh,
                    ) {
                        Text(
                            label,
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold),
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                        )
                    }
                }
            }

            // Interactive command input
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedTextField(
                    value = inputLine,
                    onValueChange = { inputLine = it },
                    placeholder = { Text(stringResource(R.string.mt_terminal_input_hint), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    singleLine = true,
                    textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = TacticalMonoFont),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = { submitLine() }),
                    modifier = Modifier.weight(1f),
                )
                FilledTonalButton(onClick = ::submitLine) {
                    Icon(MaterialSymbols.Rounded.Send, contentDescription = null, modifier = Modifier.size(18.dp))
                }
            }
        }
    }

    if (showApkSheet) {
        AppBottomSheet(onDismissRequest = { showApkSheet = false }) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 12.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(stringResource(R.string.mt_terminal_packages), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    if (linuxState.phase == LinuxInstallPhase.READY) linuxState.statusLine
                    else stringResource(R.string.setup_v9_linux_not_installed),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Button(
                    onClick = {
                        scope.launch {
                            runCatching {
                                container.shellAccess.linux.install(setOf(LinuxPackagePack.BASE_CLI, LinuxPackagePack.PYTHON_DEV))
                            }.onSuccess {
                                Toast.makeText(context, R.string.setup_v9_linux_ready, Toast.LENGTH_SHORT).show()
                                container.terminals.startInteractive(TerminalProfile.LINUX)
                            }.onFailure { err ->
                                Toast.makeText(context, err.message ?: "Linux install failed", Toast.LENGTH_LONG).show()
                            }
                        }
                    },
                    enabled = !linuxState.busy,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(MaterialSymbols.Rounded.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.size(8.dp))
                    Text(stringResource(R.string.setup_v9_linux_download_btn))
                }
                OutlinedTextField(
                    value = customPkg,
                    onValueChange = { customPkg = it },
                    label = { Text(stringResource(R.string.mt_terminal_apk_label)) },
                    placeholder = { Text("ffmpeg jq htop nano") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                FilledTonalButton(
                    onClick = {
                        val pkgs = customPkg.split(Regex("\\s+")).filter(String::isNotBlank)
                        if (pkgs.isEmpty()) return@FilledTonalButton
                        installingCustom = true
                        scope.launch {
                            runCatching { container.shellAccess.linux.installRawPackages(pkgs) }
                                .onSuccess { res ->
                                    val msg = if (res.exitCode == 0) "Installed: ${pkgs.joinToString(", ")}" else "apk exit ${res.exitCode}"
                                    Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
                                    customPkg = ""
                                }
                                .onFailure { err ->
                                    Toast.makeText(context, err.message ?: "apk failed", Toast.LENGTH_LONG).show()
                                }
                            installingCustom = false
                        }
                    },
                    enabled = !installingCustom && !linuxState.busy && customPkg.isNotBlank(),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(stringResource(R.string.mt_terminal_apk_install_btn))
                }
                Spacer(Modifier.height(10.dp))
            }
        }
    }
}
