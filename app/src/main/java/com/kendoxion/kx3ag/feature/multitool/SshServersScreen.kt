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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Add
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Dns
import com.composables.icons.materialsymbols.rounded.Play_arrow
import com.composables.icons.materialsymbols.rounded.Terminal
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.ssh.SshProfile
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.launch

@Composable
fun SshServersScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val profiles by container.sshManager.profiles.collectAsStateWithLifecycle()

    var editing by remember { mutableStateOf<SshProfile?>(null) }
    var runningServer by remember { mutableStateOf<SshProfile?>(null) }
    var quickCommand by rememberSaveable { mutableStateOf("uname -a && df -h") }
    var quickOutput by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    SettingsScaffold(
        title = stringResource(R.string.mt_ssh_title),
        onBack = onBack,
        actions = {
            IconButton(onClick = { editing = SshProfile() }) {
                Icon(MaterialSymbols.Rounded.Add, contentDescription = stringResource(R.string.mt_ssh_add))
            }
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding() + 8.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (profiles.isEmpty()) {
                item {
                    Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
                        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(stringResource(R.string.mt_ssh_empty_title), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            Text(stringResource(R.string.mt_ssh_empty_body), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Button(onClick = { editing = SshProfile() }) {
                                Icon(MaterialSymbols.Rounded.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.size(6.dp))
                                Text(stringResource(R.string.mt_ssh_add))
                            }
                        }
                    }
                }
            } else {
                items(profiles, key = { it.id }) { profile ->
                    Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Icon(MaterialSymbols.Rounded.Dns, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                Column(Modifier.weight(1f)) {
                                    Text(profile.name, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        "${profile.username}@${profile.host}:${profile.port}",
                                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                IconButton(onClick = { container.sshManager.delete(profile.id) }) {
                                    Icon(MaterialSymbols.Rounded.Delete, contentDescription = null, tint = MaterialTheme.colorScheme.error)
                                }
                            }
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                FilledTonalButton(
                                    onClick = {
                                        runningServer = profile
                                        quickOutput = ""
                                    },
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Icon(MaterialSymbols.Rounded.Terminal, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.size(6.dp))
                                    Text(stringResource(R.string.mt_ssh_run_cmd))
                                }
                                OutlinedButton(onClick = { editing = profile }) {
                                    Text(stringResource(R.string.mt_edit_btn))
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    editing?.let { initial ->
        AppBottomSheet(onDismissRequest = { editing = null }) {
            var name by remember(initial.id) { mutableStateOf(initial.name) }
            var host by remember(initial.id) { mutableStateOf(initial.host) }
            var port by remember(initial.id) { mutableStateOf(initial.port.toString()) }
            var username by remember(initial.id) { mutableStateOf(initial.username) }
            var password by remember(initial.id) { mutableStateOf(initial.password) }
            var keyPem by remember(initial.id) { mutableStateOf(initial.privateKeyPem) }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 12.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(stringResource(R.string.mt_ssh_add), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text(stringResource(R.string.mt_ssh_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = host, onValueChange = { host = it }, label = { Text("Host / IP") }, singleLine = true, modifier = Modifier.weight(2f))
                    OutlinedTextField(value = port, onValueChange = { port = it }, label = { Text("Port") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                }
                OutlinedTextField(value = username, onValueChange = { username = it }, label = { Text("Username") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Password (optional)") }, singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = keyPem, onValueChange = { keyPem = it }, label = { Text("Private Key PEM (optional)") }, maxLines = 4, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = {
                        container.sshManager.upsert(
                            initial.copy(
                                name = name,
                                host = host,
                                port = port.toIntOrNull() ?: 22,
                                username = username,
                                password = password,
                                privateKeyPem = keyPem,
                            ),
                        )
                        editing = null
                        Toast.makeText(context, R.string.settings_saved, Toast.LENGTH_SHORT).show()
                    },
                    enabled = host.isNotBlank() && username.isNotBlank(),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(stringResource(R.string.settings_save))
                }
                Spacer(Modifier.height(10.dp))
            }
        }
    }

    runningServer?.let { server ->
        AppBottomSheet(onDismissRequest = { runningServer = null }) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 12.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text("${server.name} (${server.username}@${server.host})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                OutlinedTextField(
                    value = quickCommand,
                    onValueChange = { quickCommand = it },
                    label = { Text(stringResource(R.string.mt_ssh_command_label)) },
                    textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = TacticalMonoFont),
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = {
                        busy = true
                        scope.launch {
                            runCatching { container.sshManager.execOnProfile(server, quickCommand) }
                                .onSuccess { res ->
                                    quickOutput = "EXIT ${res.exitCode} (${res.durationMs} ms)\n${res.stdout}\n${res.stderr}".trim()
                                }
                                .onFailure { err ->
                                    quickOutput = "ERROR: ${err.message ?: err.javaClass.simpleName}"
                                }
                            busy = false
                        }
                    },
                    enabled = !busy && quickCommand.isNotBlank(),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    if (busy) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                    else Icon(MaterialSymbols.Rounded.Play_arrow, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.size(6.dp))
                    Text(stringResource(R.string.mt_run_now))
                }
                if (quickOutput.isNotBlank()) {
                    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surfaceContainerLowest) {
                        Text(
                            quickOutput,
                            style = MaterialTheme.typography.bodySmall.copy(fontFamily = TacticalMonoFont),
                            modifier = Modifier.fillMaxWidth().padding(12.dp),
                        )
                    }
                }
                Spacer(Modifier.height(12.dp))
            }
        }
    }
}
