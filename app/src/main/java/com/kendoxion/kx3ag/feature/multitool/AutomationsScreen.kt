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
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Add
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Play_arrow
import com.composables.icons.materialsymbols.rounded.Schedule
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.automation.AutomationKind
import com.kendoxion.kx3ag.automation.ScheduledAutomation
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.components.CheckSwitch
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.launch

@Composable
fun AutomationsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val tasks by container.automations.tasks.collectAsStateWithLifecycle()

    var creating by remember { mutableStateOf(false) }
    var runningId by remember { mutableStateOf<String?>(null) }

    SettingsScaffold(
        title = stringResource(R.string.mt_auto_title),
        onBack = onBack,
        actions = {
            IconButton(onClick = { creating = true }) {
                Icon(MaterialSymbols.Rounded.Add, contentDescription = stringResource(R.string.mt_auto_add))
            }
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding() + 8.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (tasks.isEmpty()) {
                item {
                    Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
                        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(stringResource(R.string.mt_auto_empty_title), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            Text(stringResource(R.string.mt_auto_empty_body), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Button(onClick = { creating = true }) {
                                Icon(MaterialSymbols.Rounded.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.size(6.dp))
                                Text(stringResource(R.string.mt_auto_add))
                            }
                        }
                    }
                }
            } else {
                items(tasks, key = { it.id }) { task ->
                    Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Icon(MaterialSymbols.Rounded.Schedule, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                Column(Modifier.weight(1f)) {
                                    Text(task.name, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        "${task.kind.name} • every ${task.intervalMinutes}m" + if (task.lastStatus.isNotBlank()) " • ${task.lastStatus}" else "",
                                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                CheckSwitch(
                                    checked = task.enabled,
                                    onCheckedChange = { container.automations.toggle(task.id, it) },
                                )
                            }
                            Text(
                                task.payload,
                                style = MaterialTheme.typography.bodySmall.copy(fontFamily = TacticalMonoFont),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                            if (task.lastOutput.isNotBlank()) {
                                Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surfaceContainerLowest) {
                                    Text(
                                        task.lastOutput.take(300),
                                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                        modifier = Modifier.fillMaxWidth().padding(8.dp),
                                        maxLines = 4,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                FilledTonalButton(
                                    onClick = {
                                        runningId = task.id
                                        scope.launch {
                                            runCatching { container.automations.runNow(task.id) }
                                                .onSuccess { res -> Toast.makeText(context, "${res.name}: ${res.lastStatus}", Toast.LENGTH_SHORT).show() }
                                                .onFailure { err -> Toast.makeText(context, err.message ?: "Run failed", Toast.LENGTH_LONG).show() }
                                            runningId = null
                                        }
                                    },
                                    enabled = runningId == null,
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Icon(MaterialSymbols.Rounded.Play_arrow, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.size(4.dp))
                                    Text(stringResource(R.string.mt_run_now))
                                }
                                IconButton(onClick = { container.automations.delete(task.id) }) {
                                    Icon(MaterialSymbols.Rounded.Delete, contentDescription = null, tint = MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (creating) {
        AppBottomSheet(onDismissRequest = { creating = false }) {
            var name by remember { mutableStateOf("") }
            var kind by remember { mutableStateOf(AutomationKind.SHELL) }
            var payload by remember { mutableStateOf("") }
            var interval by remember { mutableStateOf("60") }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 12.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(stringResource(R.string.mt_auto_add), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text(stringResource(R.string.mt_auto_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
                    val kinds = listOf(AutomationKind.SHELL to "Linux / Shell", AutomationKind.AI_PROMPT to "AI Prompt")
                    kinds.forEachIndexed { idx, (k, label) ->
                        val checked = kind == k
                        ToggleButton(
                            checked = checked,
                            onCheckedChange = { if (!checked) kind = k },
                            modifier = Modifier.weight(1f),
                            shapes = if (idx == 0) ButtonGroupDefaults.connectedLeadingButtonShapes()
                            else ButtonGroupDefaults.connectedTrailingButtonShapes(),
                            contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp),
                        ) {
                            Text(label, style = MaterialTheme.typography.labelMedium)
                        }
                    }
                }
                OutlinedTextField(
                    value = payload,
                    onValueChange = { payload = it },
                    label = { Text(if (kind == AutomationKind.SHELL) stringResource(R.string.mt_ssh_command_label) else stringResource(R.string.mt_auto_prompt_label)) },
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = interval,
                    onValueChange = { interval = it },
                    label = { Text(stringResource(R.string.mt_auto_interval_label)) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = {
                        container.automations.upsert(
                            ScheduledAutomation(
                                name = name,
                                kind = kind,
                                payload = payload,
                                intervalMinutes = interval.toIntOrNull() ?: 60,
                            ),
                        )
                        creating = false
                    },
                    enabled = name.isNotBlank() && payload.isNotBlank(),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(stringResource(R.string.settings_save))
                }
                Spacer(Modifier.height(10.dp))
            }
        }
    }
}
