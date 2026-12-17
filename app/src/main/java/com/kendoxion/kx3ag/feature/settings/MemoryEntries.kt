package com.kendoxion.kx3ag.feature.settings

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Add
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Check
import com.composables.icons.materialsymbols.rounded.Folder
import com.composables.icons.materialsymbols.rounded.Neurology
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.db.MemoryEntity
import com.kendoxion.kx3ag.data.db.MemoryTier
import com.kendoxion.kx3ag.data.memory.MemoryFolderColors
import com.kendoxion.kx3ag.data.memory.MemoryMeta
import com.kendoxion.kx3ag.data.memory.MemoryStore
import com.kendoxion.kx3ag.ui.components.FormField
import com.kendoxion.kx3ag.ui.haptics.clickHaptics
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont

@OptIn(ExperimentalLayoutApi::class)
internal fun LazyListScope.memorySection(
    tier: MemoryTier,
    hint: @Composable () -> String,
    memories: List<MemoryEntity>,
    metadata: Map<String, MemoryMeta> = emptyMap(),
    onOpen: (MemoryDraft) -> Unit,
) {
    val count = memories.size + 1
    item(key = "hint-$tier") { SectionCaption(hint()) }
    itemsIndexed(memories, key = { _, memory -> memory.id }) { index, memory ->
        val meta = metadata[memory.id] ?: MemoryMeta()
        val folderColor = if (meta.cleanFolder.isNotEmpty() || meta.folderColorHex != null) {
            Color(MemoryFolderColors.colorForFolder(meta.cleanFolder, meta.folderColorHex))
        } else {
            null
        }
        SettingCard(
            icon = tier.icon,
            title = memory.title,
            summary = memory.content,
            summaryMaxLines = PREVIEW_LINES,
            shape = segmentShape(index, count),
            badgeContent = folderColor ?: MaterialTheme.colorScheme.onPrimaryContainer,
            below = if (meta.cleanFolder.isNotEmpty() || meta.isTriggerOnly) {
                {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        if (meta.cleanFolder.isNotEmpty()) {
                            val tint = folderColor ?: MaterialTheme.colorScheme.primary
                            Surface(
                                shape = CircleShape,
                                color = tint.copy(alpha = 0.14f),
                                border = BorderStroke(1.dp, tint.copy(alpha = 0.35f)),
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Icon(MaterialSymbols.Rounded.Folder, contentDescription = null, tint = tint, modifier = Modifier.size(12.dp))
                                    Text(meta.cleanFolder, style = MaterialTheme.typography.labelSmall, color = tint)
                                }
                            }
                        }
                        if (meta.isTriggerOnly) {
                            Surface(
                                shape = CircleShape,
                                color = Color(0xFFF5B841).copy(alpha = 0.14f),
                                border = BorderStroke(1.dp, Color(0xFFF5B841).copy(alpha = 0.35f)),
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    Icon(MaterialSymbols.Rounded.Bolt, contentDescription = null, tint = Color(0xFFF5B841), modifier = Modifier.size(12.dp))
                                    Text(
                                        text = meta.cleanTriggers.take(3).joinToString(", "),
                                        fontFamily = TacticalMonoFont,
                                        fontSize = 10.sp,
                                        color = Color(0xFFF5B841),
                                    )
                                }
                            }
                        }
                    }
                }
            } else {
                null
            },
            onClick = {
                onOpen(
                    MemoryDraft(
                        id = memory.id,
                        tier = memory.tier,
                        title = memory.title,
                        content = memory.content,
                        folder = meta.cleanFolder,
                        folderColorHex = meta.folderColorHex,
                        triggerKeywordsText = meta.cleanTriggers.joinToString(", "),
                    ),
                )
            },
        )
    }
    item(key = "add-$tier") {
        SettingCard(
            icon = MaterialSymbols.Rounded.Add,
            title = stringResource(R.string.memory_add),
            summary = stringResource(R.string.memory_empty).takeIf { memories.isEmpty() },
            shape = segmentShape(count - 1, count),
            badgeContainer = MaterialTheme.colorScheme.surfaceContainerHighest,
            badgeContent = MaterialTheme.colorScheme.onSurface,
            onClick = { onOpen(MemoryDraft(tier = tier)) },
        )
    }
}

@Composable
internal fun MemoryEditorDialog(
    initial: MemoryDraft,
    onSubmit: (MemoryDraft, (String?) -> Unit) -> Unit,
    onDelete: (() -> Unit)?,
    onDismiss: () -> Unit,
) {
    var draft by remember(initial) { mutableStateOf(initial) }
    var error by remember(initial) { mutableStateOf<String?>(null) }
    val contentLimit = if (draft.tier == MemoryTier.INSTANT) MemoryStore.MAX_INSTANT_CONTENT else MemoryStore.MAX_CONTENT

    AlertDialog(
        modifier = Modifier.clickHaptics(),
        onDismissRequest = onDismiss,
        title = { Text(stringResource(if (initial.id == null) R.string.memory_add else R.string.memory_edit)) },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.verticalScroll(rememberScrollState()),
            ) {
                ChoicePill(TIER_CHOICES, draft.tier, { draft = draft.copy(tier = it) }, Modifier.fillMaxWidth(), fillWidth = true, height = CHOICE_HEIGHT)
                FormField(
                    value = draft.title,
                    onValueChange = { draft = draft.copy(title = it.take(MemoryStore.MAX_TITLE)); error = null },
                    label = stringResource(R.string.memory_title),
                    modifier = Modifier.fillMaxWidth(),
                )
                FormField(
                    value = draft.content,
                    onValueChange = { draft = draft.copy(content = it); error = null },
                    label = stringResource(R.string.memory_content),
                    singleLine = false,
                    isError = draft.content.length > contentLimit || error != null,
                    supportingText = error ?: "${draft.content.length} / $contentLimit",
                    modifier = Modifier.fillMaxWidth().heightIn(min = 100.dp),
                )
                FormField(
                    value = draft.folder,
                    onValueChange = { draft = draft.copy(folder = it.take(32)) },
                    label = stringResource(R.string.memory_folder_label),
                    placeholder = stringResource(R.string.memory_folder_hint),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    MemoryFolderColors.PALETTE.forEach { hex ->
                        val selected = draft.folderColorHex == hex
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .size(26.dp)
                                .clip(CircleShape)
                                .background(Color(hex))
                                .border(
                                    width = if (selected) 2.5.dp else 1.dp,
                                    color = if (selected) MaterialTheme.colorScheme.onSurface else Color.Transparent,
                                    shape = CircleShape,
                                )
                                .clickable {
                                    draft = draft.copy(folderColorHex = if (selected) null else hex)
                                },
                        ) {
                            if (selected) {
                                Icon(
                                    MaterialSymbols.Rounded.Check,
                                    contentDescription = null,
                                    tint = Color.Black,
                                    modifier = Modifier.size(14.dp),
                                )
                            }
                        }
                    }
                }
                FormField(
                    value = draft.triggerKeywordsText,
                    onValueChange = { draft = draft.copy(triggerKeywordsText = it) },
                    label = stringResource(R.string.memory_triggers_label),
                    placeholder = stringResource(R.string.memory_triggers_hint),
                    supportingText = stringResource(R.string.memory_triggers_desc),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = { onSubmit(draft) { failure -> if (failure == null) onDismiss() else error = failure } },
                enabled = draft.canSubmit && draft.content.length <= contentLimit,
            ) { Text(stringResource(R.string.settings_save)) }
        },
        dismissButton = {
            Row {
                onDelete?.let { TextButton(onClick = it) { Text(stringResource(R.string.memory_delete), color = MaterialTheme.colorScheme.error) } }
                TextButton(onClick = onDismiss) { Text(stringResource(R.string.memory_cancel)) }
            }
        },
    )
}

private val MemoryTier.icon
    get() = when (this) {
        MemoryTier.INSTANT -> MaterialSymbols.Rounded.Bolt
        MemoryTier.LONG_TERM -> MaterialSymbols.Rounded.Neurology
    }

private val TIER_CHOICES = listOf(
    Choice(MemoryTier.INSTANT, R.string.memory_tier_instant),
    Choice(MemoryTier.LONG_TERM, R.string.memory_tier_long_term),
)

private const val PREVIEW_LINES = 2
