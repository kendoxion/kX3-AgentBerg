package com.kendoxion.kx3ag.feature.home

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Check_circle
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Key
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.EngineMode
import com.kendoxion.kx3ag.ui.components.AppBottomSheet

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EngineModeSheet(
    currentMode: EngineMode,
    isCloudConnected: Boolean,
    onSelect: (EngineMode) -> Unit,
    onOpenNetworkSettings: () -> Unit,
    onDismiss: () -> Unit,
) {
    AppBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = stringResource(R.string.engine_mode_sheet_title),
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                TextButton(onClick = {
                    onDismiss()
                    onOpenNetworkSettings()
                }) {
                    Text(stringResource(R.string.engine_mode_configure_backend))
                }
            }

            EngineModeOptionRow(
                mode = EngineMode.GRANDMASTER,
                selected = currentMode == EngineMode.GRANDMASTER,
                icon = MaterialSymbols.Rounded.Key,
                accent = MaterialTheme.colorScheme.primary,
                title = stringResource(R.string.engine_mode_grandmaster_short),
                description = stringResource(R.string.engine_mode_grandmaster_desc),
                needsSetup = false,
                onClick = { onSelect(EngineMode.GRANDMASTER) },
            )
            EngineModeOptionRow(
                mode = EngineMode.HYBRID,
                selected = currentMode == EngineMode.HYBRID,
                icon = MaterialSymbols.Rounded.Hub,
                accent = MaterialTheme.colorScheme.secondary,
                title = stringResource(R.string.engine_mode_hybrid_short),
                description = stringResource(R.string.engine_mode_hybrid_desc),
                needsSetup = !isCloudConnected,
                onClick = { onSelect(EngineMode.HYBRID) },
            )
            EngineModeOptionRow(
                mode = EngineMode.GOD_MODE,
                selected = currentMode == EngineMode.GOD_MODE,
                icon = MaterialSymbols.Rounded.Bolt,
                accent = MaterialTheme.colorScheme.tertiary,
                title = stringResource(R.string.engine_mode_god_short),
                description = stringResource(R.string.engine_mode_god_desc),
                needsSetup = !isCloudConnected,
                onClick = { onSelect(EngineMode.GOD_MODE) },
            )
        }
    }
}

@Composable
private fun EngineModeOptionRow(
    mode: EngineMode,
    selected: Boolean,
    icon: ImageVector,
    accent: Color,
    title: String,
    description: String,
    needsSetup: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(18.dp),
        color = if (selected) accent.copy(alpha = 0.14f) else MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(
            width = if (selected) 1.5.dp else 1.dp,
            color = if (selected) accent.copy(alpha = 0.72f) else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.55f),
        ),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(42.dp)
                    .clip(CircleShape)
                    .background(accent.copy(alpha = 0.18f)),
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = accent,
                    modifier = Modifier.size(22.dp),
                )
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                    if (needsSetup) {
                        Text(
                            text = stringResource(R.string.engine_mode_needs_setup_tag),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                Text(
                    text = description,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (selected) {
                Icon(
                    imageVector = MaterialSymbols.Rounded.Check_circle,
                    contentDescription = mode.name,
                    tint = accent,
                    modifier = Modifier.size(22.dp),
                )
            }
        }
    }
}
