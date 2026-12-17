package com.kendoxion.kx3ag.feature.settings

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Chat
import com.composables.icons.materialsymbols.rounded.Download
import com.composables.icons.materialsymbols.rounded.Extension
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Neurology
import com.composables.icons.materialsymbols.rounded.Settings
import com.composables.icons.materialsymbols.rounded.Shield_lock
import com.composables.icons.materialsymbols.rounded.Sports_esports
import com.composables.icons.materialsymbols.rounded.Storage
import com.composables.icons.materialsymbols.rounded.Upload_file
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.backup.BackupOptions
import com.kendoxion.kx3ag.data.backup.Kx3BackupManager
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.components.CheckSwitch
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import kotlinx.coroutines.launch

/**
 * Streaming 1-file Backup & Restore sheet (`.kx3backup.zip` via Android SAF)
 * with per-section toggles and default-ON API key/secret stripping.
 */
@Composable
internal fun BackupRestoreSheet(onDismiss: () -> Unit) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    var options by remember { mutableStateOf(BackupOptions()) }
    var busy by remember { mutableStateOf(false) }

    val exportLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/zip"),
    ) { uri ->
        if (uri != null && !busy) {
            busy = true
            scope.launch {
                runCatching {
                    val out = context.contentResolver.openOutputStream(uri)
                        ?: error("Could not open target file")
                    out.use { stream -> container.backupManager.exportTo(stream, options) }
                }.onSuccess { manifest ->
                    Toast.makeText(
                        context,
                        context.getString(R.string.backup_export_success, manifest.sections.size),
                        Toast.LENGTH_LONG,
                    ).show()
                    onDismiss()
                }.onFailure { err ->
                    Toast.makeText(
                        context,
                        err.message ?: context.getString(R.string.backup_failed),
                        Toast.LENGTH_LONG,
                    ).show()
                }
                busy = false
            }
        }
    }

    val importLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri != null && !busy) {
            busy = true
            scope.launch {
                runCatching {
                    val input = context.contentResolver.openInputStream(uri)
                        ?: error("Could not open backup archive")
                    input.use { stream -> container.backupManager.importFrom(stream, options) }
                }.onSuccess { summary ->
                    Toast.makeText(
                        context,
                        context.getString(
                            R.string.backup_import_success,
                            summary.chatsRestored,
                            summary.memoriesRestored,
                            summary.skillsRestored,
                        ),
                        Toast.LENGTH_LONG,
                    ).show()
                    onDismiss()
                }.onFailure { err ->
                    Toast.makeText(
                        context,
                        err.message ?: context.getString(R.string.backup_failed),
                        Toast.LENGTH_LONG,
                    ).show()
                }
                busy = false
            }
        }
    }

    AppBottomSheet(
        onDismissRequest = { if (!busy) onDismiss() },
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(MaterialSymbols.Rounded.Storage, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Column {
                    Text(
                        text = stringResource(R.string.backup_sheet_title),
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = stringResource(R.string.backup_sheet_subtitle),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            // Safety toggle: Strip API Keys & Secrets (ON by default)
            Kx3GlassSurface(
                shape = RoundedCornerShape(18.dp),
                color = MaterialTheme.colorScheme.surfaceContainer,
                accentBorder = MaterialTheme.colorScheme.primary.copy(alpha = 0.45f),
                modifier = Modifier.fillMaxWidth(),
            ) {
                BackupToggleRow(
                    icon = MaterialSymbols.Rounded.Shield_lock,
                    title = stringResource(R.string.backup_strip_keys_title),
                    subtitle = stringResource(R.string.backup_strip_keys_summary),
                    checked = options.stripApiKeys,
                    onCheckedChange = { options = options.copy(stripApiKeys = it) },
                )
            }

            // Selectable sections
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                BackupSectionItem(
                    icon = MaterialSymbols.Rounded.Chat,
                    title = stringResource(R.string.backup_section_chats),
                    checked = options.includeChats,
                    onCheckedChange = { options = options.copy(includeChats = it) },
                    index = 0,
                    count = 6,
                )
                BackupSectionItem(
                    icon = MaterialSymbols.Rounded.Settings,
                    title = stringResource(R.string.backup_section_settings),
                    checked = options.includeSettings,
                    onCheckedChange = { options = options.copy(includeSettings = it) },
                    index = 1,
                    count = 6,
                )
                BackupSectionItem(
                    icon = MaterialSymbols.Rounded.Sports_esports,
                    title = stringResource(R.string.backup_section_profile),
                    checked = options.includeProfile,
                    onCheckedChange = { options = options.copy(includeProfile = it) },
                    index = 2,
                    count = 6,
                )
                BackupSectionItem(
                    icon = MaterialSymbols.Rounded.Neurology,
                    title = stringResource(R.string.backup_section_memories),
                    checked = options.includeMemories,
                    onCheckedChange = { options = options.copy(includeMemories = it) },
                    index = 3,
                    count = 6,
                )
                BackupSectionItem(
                    icon = MaterialSymbols.Rounded.Extension,
                    title = stringResource(R.string.backup_section_skills),
                    checked = options.includeSkills,
                    onCheckedChange = { options = options.copy(includeSkills = it) },
                    index = 4,
                    count = 6,
                )
                BackupSectionItem(
                    icon = MaterialSymbols.Rounded.Hub,
                    title = stringResource(R.string.backup_section_mcp),
                    checked = options.includeMcpServers,
                    onCheckedChange = { options = options.copy(includeMcpServers = it) },
                    index = 5,
                    count = 6,
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                OutlinedButton(
                    onClick = { importLauncher.launch(arrayOf("application/zip", "application/octet-stream", "*/*")) },
                    enabled = !busy && options.hasAnySection,
                    modifier = Modifier.weight(1f),
                ) {
                    if (busy) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                    } else {
                        Icon(MaterialSymbols.Rounded.Upload_file, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text(stringResource(R.string.backup_restore_btn), modifier = Modifier.padding(start = 6.dp))
                    }
                }
                Button(
                    onClick = { exportLauncher.launch(Kx3BackupManager.DEFAULT_FILE_NAME) },
                    enabled = !busy && options.hasAnySection,
                    modifier = Modifier.weight(1f),
                ) {
                    if (busy) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                    } else {
                        Icon(MaterialSymbols.Rounded.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text(stringResource(R.string.backup_export_btn), modifier = Modifier.padding(start = 6.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun BackupSectionItem(
    icon: ImageVector,
    title: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    index: Int,
    count: Int,
) {
    ExpressiveSegment(
        index = index,
        count = count,
        onClick = { onCheckedChange(!checked) },
    ) {
        BackupToggleRow(
            icon = icon,
            title = title,
            subtitle = null,
            checked = checked,
            onCheckedChange = onCheckedChange,
        )
    }
}

@Composable
private fun BackupToggleRow(
    icon: ImageVector,
    title: String,
    subtitle: String?,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            if (subtitle != null) {
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        CheckSwitch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
