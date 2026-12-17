package com.kendoxion.kx3ag.feature.files

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Arrow_back
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Code
import com.composables.icons.materialsymbols.rounded.Edit
import com.composables.icons.materialsymbols.rounded.File_save
import com.composables.icons.materialsymbols.rounded.Search
import com.composables.icons.materialsymbols.rounded.Visibility
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.changes.ChangeSource
import com.kendoxion.kx3ag.ui.components.SearchField
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

internal data class OpenEditorTab(
    val file: File,
    val content: String,
    val originalContent: String,
) {
    val isDirty: Boolean get() = content != originalContent
}

/**
 * Full-screen tabbed Obsidian Code Viewer & Editor for Code Studio:
 * - Multi-tab strip with dirty indicators
 * - Line-numbered syntax-colored viewer (`CodeTokenColors` + `CodeSyntaxHighlighter`)
 * - Toggleable inline edit mode (`BasicTextField` in `TacticalMonoFont`)
 * - In-file search with match counter
 * - Save with `FileHistory` snapshot (when a chat exists) + atomic UTF-8 write
 */
@Composable
internal fun StudioCodeEditorOverlay(
    tabs: List<OpenEditorTab>,
    activePath: String?,
    onSelectTab: (String) -> Unit,
    onCloseTab: (String) -> Unit,
    onUpdateContent: (String, String) -> Unit,
    onMarkSaved: (String, String) -> Unit,
    onCloseAll: () -> Unit,
) {
    BackHandler(onBack = onCloseAll)
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val scheme = MaterialTheme.colorScheme
    val dark = CodeTokenColors.isDarkSurface(scheme.surface)
    val activeTab = tabs.firstOrNull { it.file.path == activePath } ?: tabs.firstOrNull()
    var editMode by remember { mutableStateOf(false) }
    var searchOpen by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }

    LaunchedEffect(activeTab?.file?.path) {
        searchQuery = ""
    }

    if (activeTab == null) return

    val lines = remember(activeTab.content) { activeTab.content.split('\n') }
    val matchCount = remember(activeTab.content, searchQuery) {
        if (searchQuery.isBlank()) 0
        else Regex(Regex.escape(searchQuery), RegexOption.IGNORE_CASE).findAll(activeTab.content).count()
    }

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = scheme.background,
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding(),
        ) {
            // Top Studio Editor Bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(scheme.surfaceContainerLow)
                    .padding(horizontal = 6.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                IconButton(onClick = onCloseAll) {
                    Icon(MaterialSymbols.Rounded.Arrow_back, contentDescription = stringResource(R.string.common_back))
                }
                Column(Modifier.weight(1f)) {
                    Text(
                        text = activeTab.file.name,
                        style = MaterialTheme.typography.titleSmall.copy(
                            fontFamily = TacticalMonoFont,
                            fontWeight = FontWeight.Bold,
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = "${lines.size} lines" + if (activeTab.isDirty) " · modified" else "",
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                        color = if (activeTab.isDirty) scheme.primary else scheme.onSurfaceVariant,
                    )
                }
                IconButton(onClick = { searchOpen = !searchOpen }) {
                    Icon(
                        MaterialSymbols.Rounded.Search,
                        contentDescription = stringResource(R.string.studio_editor_search),
                        tint = if (searchOpen) scheme.primary else scheme.onSurfaceVariant,
                    )
                }
                IconButton(onClick = { editMode = !editMode }) {
                    Icon(
                        imageVector = if (editMode) MaterialSymbols.Rounded.Visibility else MaterialSymbols.Rounded.Edit,
                        contentDescription = stringResource(if (editMode) R.string.studio_editor_view_mode else R.string.studio_editor_edit_mode),
                        tint = if (editMode) scheme.primary else scheme.onSurfaceVariant,
                    )
                }
                IconButton(
                    enabled = activeTab.isDirty && !saving,
                    onClick = {
                        saving = true
                        scope.launch {
                            val saved = runCatching {
                                val fileScope = container.settings.current().tools.access.files
                                val latestChatId = container.chats.observeSummaries().first().firstOrNull()?.id
                                val source = latestChatId?.let { ChangeSource(it, "studio-edit-${System.currentTimeMillis()}") }
                                container.fileHistory.recording(source, activeTab.file, fileScope) {
                                    withContext(Dispatchers.IO) {
                                        activeTab.file.writeText(activeTab.content)
                                    }
                                }
                            }
                            saving = false
                            if (saved.isSuccess) {
                                onMarkSaved(activeTab.file.path, activeTab.content)
                                Toast.makeText(context, R.string.studio_editor_saved, Toast.LENGTH_SHORT).show()
                            } else {
                                Toast.makeText(context, R.string.studio_editor_save_failed, Toast.LENGTH_SHORT).show()
                            }
                        }
                    },
                ) {
                    Icon(
                        MaterialSymbols.Rounded.File_save,
                        contentDescription = stringResource(R.string.settings_save),
                        tint = if (activeTab.isDirty) scheme.primary else scheme.onSurfaceVariant.copy(alpha = 0.4f),
                    )
                }
            }

            // Open File Tabs Strip
            if (tabs.size > 1) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(scheme.surfaceContainerLowest)
                        .horizontalScroll(rememberScrollState())
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    tabs.forEach { tab ->
                        val isActive = tab.file.path == activeTab.file.path
                        Surface(
                            onClick = { onSelectTab(tab.file.path) },
                            shape = RoundedCornerShape(10.dp),
                            color = if (isActive) scheme.primaryContainer else scheme.surfaceContainerLow,
                            border = BorderStroke(
                                1.dp,
                                if (isActive) scheme.primary.copy(alpha = 0.6f) else scheme.outlineVariant.copy(alpha = 0.5f),
                            ),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                modifier = Modifier.padding(start = 10.dp, end = 6.dp, top = 5.dp, bottom = 5.dp),
                            ) {
                                Icon(
                                    MaterialSymbols.Rounded.Code,
                                    contentDescription = null,
                                    tint = if (isActive) scheme.onPrimaryContainer else scheme.onSurfaceVariant,
                                    modifier = Modifier.size(13.dp),
                                )
                                Text(
                                    text = if (tab.isDirty) "${tab.file.name} •" else tab.file.name,
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                    color = if (isActive) scheme.onPrimaryContainer else scheme.onSurface,
                                    maxLines = 1,
                                )
                                Icon(
                                    MaterialSymbols.Rounded.Close,
                                    contentDescription = stringResource(R.string.common_close),
                                    tint = if (isActive) scheme.onPrimaryContainer else scheme.onSurfaceVariant,
                                    modifier = Modifier
                                        .size(15.dp)
                                        .clip(CircleShape)
                                        .clickable { onCloseTab(tab.file.path) },
                                )
                            }
                        }
                    }
                }
            }

            // Optional In-File Search Bar
            if (searchOpen) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(scheme.surfaceContainerLow)
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    SearchField(
                        query = searchQuery,
                        onQueryChange = { searchQuery = it },
                        placeholder = stringResource(R.string.studio_editor_search_hint),
                        modifier = Modifier.weight(1f),
                    )
                    if (searchQuery.isNotBlank()) {
                        Text(
                            text = "$matchCount",
                            style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold),
                            color = scheme.primary,
                        )
                    }
                }
            }

            // Code Content Area (Syntax Viewer or Editable Buffer)
            if (editMode) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .background(scheme.surfaceContainerLowest)
                        .verticalScroll(rememberScrollState())
                        .horizontalScroll(rememberScrollState())
                        .padding(14.dp),
                ) {
                    BasicTextField(
                        value = activeTab.content,
                        onValueChange = { onUpdateContent(activeTab.file.path, it) },
                        textStyle = MaterialTheme.typography.bodySmall.copy(
                            fontFamily = TacticalMonoFont,
                            fontSize = 12.5.sp,
                            lineHeight = 19.sp,
                            color = scheme.onSurface,
                        ),
                        cursorBrush = SolidColor(scheme.primary),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            } else {
                val gutterWidth = remember(lines.size) {
                    (lines.size.toString().length.coerceAtLeast(2) * 8 + 14).dp
                }
                val hScroll = rememberScrollState()
                LazyColumn(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .background(scheme.surfaceContainerLowest),
                ) {
                    itemsIndexed(lines) { index, lineText ->
                        val highlighted = remember(lineText, dark, scheme.onSurface, searchQuery) {
                            CodeSyntaxHighlighter.highlightLine(lineText, dark, scheme.onSurface, searchQuery)
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 8.dp, vertical = 1.dp),
                            verticalAlignment = Alignment.Top,
                        ) {
                            Text(
                                text = (index + 1).toString().padStart(3, ' '),
                                style = MaterialTheme.typography.bodySmall.copy(
                                    fontFamily = TacticalMonoFont,
                                    fontSize = 11.sp,
                                    lineHeight = 18.sp,
                                    fontFeatureSettings = "tnum",
                                ),
                                color = scheme.onSurfaceVariant.copy(alpha = 0.45f),
                                modifier = Modifier.width(gutterWidth),
                            )
                            Text(
                                text = highlighted,
                                style = MaterialTheme.typography.bodySmall.copy(
                                    fontFamily = TacticalMonoFont,
                                    fontSize = 12.sp,
                                    lineHeight = 18.sp,
                                ),
                                softWrap = false,
                                modifier = Modifier
                                    .weight(1f)
                                    .horizontalScroll(hScroll),
                            )
                        }
                    }
                }
            }
        }
    }
}
