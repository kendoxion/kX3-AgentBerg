package com.kendoxion.kx3ag.feature.multitool

import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Check_circle
import com.composables.icons.materialsymbols.rounded.Play_arrow
import com.composables.icons.materialsymbols.rounded.Send
import com.composables.icons.materialsymbols.rounded.Stop
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.telegram.TelegramBridgeService
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.launch

@Composable
fun TelegramBridgeScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val statusColors = LocalStatusColors.current

    val config by container.telegramBridge.config.collectAsStateWithLifecycle()
    val status by container.telegramBridge.status.collectAsStateWithLifecycle()

    var token by remember(config.botToken) { mutableStateOf(config.botToken) }
    var allowedIds by remember(config.allowedChatIds) { mutableStateOf(config.allowedChatIds) }
    var testing by remember { mutableStateOf(false) }

    SettingsScaffold(title = stringResource(R.string.mt_telegram_title), onBack = onBack) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding() + 8.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Icon(
                                if (status.running) MaterialSymbols.Rounded.Check_circle else MaterialSymbols.Rounded.Send,
                                contentDescription = null,
                                tint = if (status.running) statusColors.success else MaterialTheme.colorScheme.primary,
                            )
                            Column(Modifier.weight(1f)) {
                                Text(
                                    if (status.running) stringResource(R.string.mt_telegram_running)
                                    else stringResource(R.string.mt_telegram_stopped),
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                )
                                Text(
                                    buildString {
                                        if (config.botUsername.isNotBlank()) append("@${config.botUsername} • ")
                                        append("Handled: ${status.messagesHandled}")
                                    },
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                        if (status.lastError != null) {
                            Text(status.lastError!!, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    container.telegramBridge.updateConfig {
                                        it.copy(botToken = token.trim(), allowedChatIds = allowedIds.trim(), enabled = !status.running)
                                    }
                                    if (status.running) TelegramBridgeService.stop(context)
                                    else TelegramBridgeService.start(context)
                                },
                                enabled = token.isNotBlank(),
                                modifier = Modifier.weight(1f),
                            ) {
                                Icon(
                                    if (status.running) MaterialSymbols.Rounded.Stop else MaterialSymbols.Rounded.Play_arrow,
                                    contentDescription = null,
                                    modifier = Modifier.size(18.dp),
                                )
                                Spacer(Modifier.size(6.dp))
                                Text(if (status.running) stringResource(R.string.mt_telegram_stop_btn) else stringResource(R.string.mt_telegram_start_btn))
                            }
                        }
                    }
                }
            }

            item {
                Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(stringResource(R.string.mt_telegram_config_title), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                        OutlinedTextField(
                            value = token,
                            onValueChange = { token = it },
                            label = { Text(stringResource(R.string.mt_telegram_token_label)) },
                            placeholder = { Text("123456:ABC-DEF...") },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = allowedIds,
                            onValueChange = { allowedIds = it },
                            label = { Text(stringResource(R.string.mt_telegram_allowed_label)) },
                            placeholder = { Text("123456789, 987654321") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilledTonalButton(
                                onClick = {
                                    testing = true
                                    scope.launch {
                                        runCatching { container.telegramBridge.getMe(token) }
                                            .onSuccess { username ->
                                                container.telegramBridge.updateConfig {
                                                    it.copy(botToken = token.trim(), allowedChatIds = allowedIds.trim(), botUsername = username)
                                                }
                                                Toast.makeText(context, "Connected: @$username", Toast.LENGTH_LONG).show()
                                            }
                                            .onFailure { err ->
                                                Toast.makeText(context, err.message ?: "Telegram test failed", Toast.LENGTH_LONG).show()
                                            }
                                        testing = false
                                    }
                                },
                                enabled = !testing && token.isNotBlank(),
                                modifier = Modifier.weight(1f),
                            ) {
                                if (testing) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                                else Text(stringResource(R.string.mt_telegram_test_btn))
                            }
                            OutlinedButton(
                                onClick = {
                                    container.telegramBridge.updateConfig {
                                        it.copy(botToken = token.trim(), allowedChatIds = allowedIds.trim())
                                    }
                                    Toast.makeText(context, R.string.settings_saved, Toast.LENGTH_SHORT).show()
                                },
                            ) {
                                Text(stringResource(R.string.settings_save))
                            }
                        }
                    }
                }
            }

            if (status.recentLog.isNotEmpty()) {
                item {
                    Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerLowest) {
                        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Bridge Log", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                            Text(
                                status.recentLog.joinToString("\n"),
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
    }
}
