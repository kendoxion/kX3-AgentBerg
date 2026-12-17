package com.kendoxion.kx3ag.feature.main

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DrawerState
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Archive
import com.composables.icons.materialsymbols.rounded.Code
import com.composables.icons.materialsymbols.rounded.Create_new_folder
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Folder
import com.composables.icons.materialsymbols.rounded.Smart_toy
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.chat.look
import com.kendoxion.kx3ag.data.db.FolderEntity
import com.kendoxion.kx3ag.data.files.LibraryRoot
import com.kendoxion.kx3ag.data.settings.EngineMode
import com.kendoxion.kx3ag.data.settings.ProfileProgress
import com.kendoxion.kx3ag.feature.settings.CompactDrawerProfileHeader
import com.kendoxion.kx3ag.ui.components.FolderBadge
import com.kendoxion.kx3ag.ui.components.SectionHeader
import com.kendoxion.kx3ag.ui.components.colors
import com.kendoxion.kx3ag.ui.navigation.SlideBackHandler
import com.kendoxion.kx3ag.ui.navigation.SlideEdge
import com.kendoxion.kx3ag.ui.navigation.rememberSlideBack
import com.kendoxion.kx3ag.ui.navigation.slideBack
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

@Composable
fun ChatsDrawer(
    drawerState: DrawerState,
    folders: List<FolderEntity>,
    profile: ProfileProgress = ProfileProgress(),
    engineMode: EngineMode = EngineMode.GRANDMASTER,
    onFolder: (FolderEntity) -> Unit,
    onNewFolder: () -> Unit,
    onArchive: () -> Unit,
    onTrash: () -> Unit,
    onOpenWorkspace: (LibraryRoot) -> Unit = {},
) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    var projects by remember { mutableStateOf<List<String>>(emptyList()) }

    LaunchedEffect(drawerState.isOpen) {
        if (drawerState.isOpen) {
            projects = withContext(Dispatchers.IO) {
                val root = File(container.shellAccess.workspace, "projects")
                root.listFiles()?.filter { it.isDirectory }?.sortedByDescending { it.lastModified() }?.take(4)?.map { it.name }.orEmpty()
            }
        }
    }

    val back = rememberSlideBack()
    SlideBackHandler(enabled = drawerState.targetValue == DrawerValue.Open, back = back) {
        drawerState.close()
        back.reset()
    }

    val scheme = MaterialTheme.colorScheme
    ModalDrawerSheet(
        drawerContainerColor = scheme.surfaceContainerLowest,
        drawerContentColor = scheme.onSurface,
        modifier = Modifier.width(DRAWER_WIDTH).slideBack(back, SlideEdge.START),
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            CompactDrawerProfileHeader(
                progress = profile,
                engineMode = engineMode,
                modifier = Modifier.padding(top = 16.dp, bottom = 4.dp),
            )

            SectionHeader(stringResource(R.string.drawer_workspaces), topPadding = 10.dp)
            DrawerActionRow(
                icon = MaterialSymbols.Rounded.Smart_toy,
                label = stringResource(R.string.files_root_agent),
                accent = scheme.primary,
                badgeText = if (projects.isNotEmpty()) "${projects.size}" else null,
                onClick = { onOpenWorkspace(LibraryRoot.AGENT) },
            )
            DrawerActionRow(
                icon = MaterialSymbols.Rounded.Folder,
                label = stringResource(R.string.files_root_mine),
                accent = scheme.secondary,
                onClick = { onOpenWorkspace(LibraryRoot.MINE) },
            )
            if (projects.isNotEmpty()) {
                Column(
                    modifier = Modifier.padding(top = 2.dp, bottom = 2.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    projects.forEach { projectName ->
                        Surface(
                            onClick = { onOpenWorkspace(LibraryRoot.AGENT) },
                            shape = RoundedCornerShape(12.dp),
                            color = scheme.surfaceContainerLow,
                            border = BorderStroke(1.dp, scheme.outlineVariant.copy(alpha = 0.5f)),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(MaterialSymbols.Rounded.Code, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(15.dp))
                                Text(
                                    text = projectName,
                                    style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont),
                                    color = scheme.onSurface,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }

            SectionHeader(stringResource(R.string.home_folders), topPadding = 12.dp)
            folders.forEach { folder ->
                val tintColors = folder.look.tint.colors()
                Kx3GlassSurface(
                    onClick = { onFolder(folder) },
                    shape = RoundedCornerShape(14.dp),
                    color = scheme.surfaceContainerLow,
                    accentBorder = tintColors.content.copy(alpha = 0.25f),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        FolderBadge(folder.look, size = ICON_SIZE)
                        Text(
                            text = folder.name,
                            style = MaterialTheme.typography.labelLarge,
                            color = scheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(tintColors.content),
                        )
                    }
                }
            }

            Surface(
                onClick = onNewFolder,
                shape = RoundedCornerShape(14.dp),
                color = scheme.primaryContainer.copy(alpha = 0.28f),
                border = BorderStroke(1.dp, scheme.primary.copy(alpha = 0.35f)),
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Icon(MaterialSymbols.Rounded.Create_new_folder, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(19.dp))
                    Text(
                        text = stringResource(R.string.home_folder_new),
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = scheme.primary,
                    )
                }
            }
        }

        HorizontalDivider(color = scheme.outlineVariant.copy(alpha = 0.55f), modifier = Modifier.padding(horizontal = 16.dp))
        Column(
            modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 14.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            DrawerActionRow(
                icon = MaterialSymbols.Rounded.Archive,
                label = stringResource(R.string.home_archive),
                accent = scheme.onSurfaceVariant,
                onClick = onArchive,
            )
            DrawerActionRow(
                icon = MaterialSymbols.Rounded.Delete,
                label = stringResource(R.string.home_trash),
                accent = scheme.error,
                onClick = onTrash,
            )
        }
    }
}

@Composable
private fun DrawerActionRow(
    icon: ImageVector,
    label: String,
    accent: Color,
    onClick: () -> Unit,
    badgeText: String? = null,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(14.dp),
        color = scheme.surfaceContainerLow,
        border = BorderStroke(1.dp, scheme.outlineVariant.copy(alpha = 0.45f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(icon, contentDescription = null, tint = accent, modifier = Modifier.size(19.dp))
            Text(
                text = label,
                style = MaterialTheme.typography.labelLarge,
                color = scheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            if (badgeText != null) {
                Text(
                    text = badgeText,
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold),
                    color = accent,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(accent.copy(alpha = 0.16f))
                        .padding(horizontal = 7.dp, vertical = 2.dp),
                )
            }
        }
    }
}

private val ICON_SIZE = 28.dp
private val DRAWER_WIDTH = 304.dp
