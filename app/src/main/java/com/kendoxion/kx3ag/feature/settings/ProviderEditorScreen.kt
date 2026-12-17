package com.kendoxion.kx3ag.feature.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Add
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Key
import com.composables.icons.materialsymbols.rounded.Network_check
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.ApiFormat
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.ui.components.DeleteConfirmDialog
import com.kendoxion.kx3ag.ui.components.FormField
import com.kendoxion.kx3ag.ui.components.SaveAction
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors

@Composable
fun ProviderEditorScreen(providerId: String?, onDone: () -> Unit) {
    val viewModel = appViewModel(key = "provider-$providerId") {
        ProviderEditorViewModel(providerId, it.settings, it.modelCatalog, it.applicationScope, it.chatGptAuth, it.modelCatalogClient)
    }
    val form by viewModel.form.collectAsStateWithLifecycle()
    val isDirty by viewModel.isDirty.collectAsStateWithLifecycle()
    val signIn by viewModel.signIn.collectAsStateWithLifecycle()
    val keyTest by viewModel.keyTest.collectAsStateWithLifecycle()
    var headersOpen by rememberSaveable { mutableStateOf(false) }
    var rotationOpen by rememberSaveable { mutableStateOf(false) }
    var confirmingDelete by rememberSaveable { mutableStateOf(false) }

    if (confirmingDelete) {
        DeleteConfirmDialog(
            title = stringResource(R.string.provider_delete_confirm),
            confirmLabel = stringResource(R.string.provider_delete),
            onConfirm = { viewModel.delete(onDone) },
            onDismiss = { confirmingDelete = false },
        )
    }

    SettingsScaffold(
        title = stringResource(if (form?.isNew == false) R.string.provider_title else R.string.provider_title_new),
        onBack = onDone,
        save = SaveAction(isDirty, form?.canSave == true) { viewModel.save(onDone) },
        actions = {
            if (form?.isNew == false) {
                IconButton(onClick = { confirmingDelete = true }, shapes = IconButtonDefaults.shapes()) {
                    Icon(MaterialSymbols.Rounded.Delete, contentDescription = stringResource(R.string.provider_delete))
                }
            }
        },
    ) { padding ->
        val current = form ?: return@SettingsScaffold
        val statusColors = LocalStatusColors.current
        Column(Modifier.settingsPage(padding), verticalArrangement = Arrangement.spacedBy(EDITOR_GROUP_GAP)) {
            CardGroup {
                card { shape ->
                    FormatCard(
                        formats = ApiFormat.CHAT,
                        selected = current.format,
                        hint = stringResource(R.string.provider_format_hint),
                        onSelect = { format -> viewModel.edit { it.withFormat(format) } },
                        shape = shape,
                        subscription = current.subscription,
                        onSubscription = { viewModel.edit { it.withSubscription() } },
                    )
                }
                if (current.subscription) {
                    card { shape ->
                        ChatGptSignInCard(
                            auth = current.chatGptAuth,
                            state = signIn,
                            onSignIn = viewModel::startSignIn,
                            onCancel = viewModel::cancelSignIn,
                            onSignOut = viewModel::signOut,
                            shape = shape,
                        )
                    }
                }
                card { shape ->
                    EndpointCard(
                        name = current.name,
                        onName = { value -> viewModel.edit { it.copy(name = value) } },
                        baseUrl = current.baseUrl,
                        onBaseUrl = { value -> viewModel.edit { it.copy(baseUrl = value) } },
                        baseUrlError = current.baseUrlError,
                        defaultBaseUrl = current.format.defaultBaseUrl,
                        apiKey = current.apiKey,
                        onApiKey = { value -> viewModel.edit { it.copy(apiKey = value) } },
                        shape = shape,
                        showEndpoint = !current.subscription,
                        format = current.format,
                    )
                }
                if (!current.subscription) {
                    card { shape ->
                        SettingCard(
                            icon = MaterialSymbols.Rounded.Network_check,
                            title = stringResource(R.string.provider_test_key_title),
                            summary = when (val state = keyTest) {
                                KeyTestState.Idle -> stringResource(R.string.provider_test_key_summary)
                                KeyTestState.Testing -> stringResource(R.string.provider_test_key_running)
                                is KeyTestState.Success -> stringResource(R.string.provider_test_key_ok, state.modelCount, state.latencyMs)
                                is KeyTestState.Failed -> state.reason
                            },
                            shape = shape,
                            trailing = {
                                FilledTonalButton(
                                    onClick = viewModel::testKey,
                                    enabled = keyTest != KeyTestState.Testing && current.baseUrl.isNotBlank() && current.baseUrlError == null,
                                ) {
                                    if (keyTest == KeyTestState.Testing) {
                                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                                    } else {
                                        Text(stringResource(R.string.provider_test_key_btn))
                                    }
                                }
                            },
                            badgeContent = when (keyTest) {
                                is KeyTestState.Success -> statusColors.success
                                is KeyTestState.Failed -> MaterialTheme.colorScheme.error
                                else -> MaterialTheme.colorScheme.onSurfaceVariant
                            },
                        )
                    }
                }
            }

            if (!current.subscription) {
                val maxExtras = ProviderProfile.MAX_API_KEYS - 1
                CardGroup {
                    foldCard(
                        icon = MaterialSymbols.Rounded.Key,
                        title = R.string.provider_rotation_title,
                        summary = { stringResource(R.string.provider_rotation_summary, current.extraApiKeys.size + if (current.apiKey.isNotBlank()) 1 else 0) },
                        expanded = rotationOpen || current.extraApiKeys.isNotEmpty(),
                        onToggle = { rotationOpen = !rotationOpen },
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            current.extraApiKeys.forEachIndexed { idx, keyVal ->
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    FormField(
                                        value = keyVal,
                                        onValueChange = { updated ->
                                            viewModel.edit { f ->
                                                val list = f.extraApiKeys.toMutableList()
                                                list[idx] = updated
                                                f.copy(extraApiKeys = list)
                                            }
                                        },
                                        label = stringResource(R.string.provider_rotation_key_label, idx + 2),
                                        visualTransformation = PasswordVisualTransformation(),
                                        modifier = Modifier.weight(1f),
                                    )
                                    IconButton(
                                        onClick = {
                                            viewModel.edit { f ->
                                                f.copy(extraApiKeys = f.extraApiKeys.filterIndexed { i, _ -> i != idx })
                                            }
                                        },
                                    ) {
                                        Icon(MaterialSymbols.Rounded.Close, contentDescription = stringResource(R.string.common_close))
                                    }
                                }
                            }
                            if (current.extraApiKeys.size < maxExtras) {
                                OutlinedButton(
                                    onClick = {
                                        rotationOpen = true
                                        viewModel.edit { f -> f.copy(extraApiKeys = f.extraApiKeys + "") }
                                    },
                                    modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
                                ) {
                                    Icon(MaterialSymbols.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Text(
                                        stringResource(R.string.provider_rotation_add_key),
                                        fontWeight = FontWeight.Medium,
                                        modifier = Modifier.padding(start = 6.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }

            CardGroup {
                userAgentCard(current.headers.userAgent()) { agent -> viewModel.edit { it.copy(headers = it.headers.withUserAgent(agent)) } }
                headersCard(current.headers.withoutUserAgent(), headersOpen, { headersOpen = !headersOpen }) { headers ->
                    viewModel.edit { it.copy(headers = headers.withUserAgent(it.headers.userAgent())) }
                }
            }
        }
    }
}
