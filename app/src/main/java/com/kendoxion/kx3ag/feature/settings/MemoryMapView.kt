package com.kendoxion.kx3ag.feature.settings

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Edit
import com.composables.icons.materialsymbols.rounded.Folder
import com.composables.icons.materialsymbols.rounded.Refresh
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.db.MemoryEntity
import com.kendoxion.kx3ag.data.db.MemoryTier
import com.kendoxion.kx3ag.data.memory.MemoryFolderColors
import com.kendoxion.kx3ag.data.memory.MemoryMeta
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

private data class ClusterLayout(
    val folder: String,
    val color: Color,
    val center: Offset,
    val radius: Float,
    val nodes: List<NodeLayout>,
)

private data class NodeLayout(
    val memory: MemoryEntity,
    val meta: MemoryMeta,
    val position: Offset,
    val color: Color,
    val isTriggerOnly: Boolean,
)

/**
 * Interactive zoomable & pannable Memory Map rendered with pure Jetpack Compose Canvas.
 * Displays colored folder clusters, hub-to-memory spokes, trigger-only rings, and a tap-to-inspect card.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MemoryMapView(
    memories: List<MemoryEntity>,
    metadata: Map<String, MemoryMeta>,
    onEdit: (MemoryDraft) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val ungroupedLabel = stringResource(R.string.memory_folder_general)
    var scale by remember { mutableFloatStateOf(1f) }
    var pan by remember { mutableStateOf(Offset.Zero) }
    var canvasSize by remember { mutableStateOf(IntSize.Zero) }
    var inspectedId by remember { mutableStateOf<String?>(null) }
    val textMeasurer = rememberTextMeasurer()

    val clusters = remember(memories, metadata, canvasSize, ungroupedLabel) {
        layoutClusters(memories, metadata, canvasSize, ungroupedLabel)
    }
    val allNodes = remember(clusters) { clusters.flatMap { it.nodes } }
    val inspected = remember(allNodes, inspectedId) { allNodes.firstOrNull { it.memory.id == inspectedId } }

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(scheme.background),
    ) {
        if (memories.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
                Text(
                    text = stringResource(R.string.memory_map_empty),
                    style = MaterialTheme.typography.bodyLarge,
                    color = scheme.onSurfaceVariant,
                )
            }
            return
        }

        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .onSizeChanged { canvasSize = it }
                .pointerInput(Unit) {
                    detectTransformGestures { _, gesturePan, gestureZoom, _ ->
                        scale = (scale * gestureZoom).coerceIn(0.55f, 3.0f)
                        pan += gesturePan
                    }
                }
                .pointerInput(allNodes, scale, pan, canvasSize) {
                    detectTapGestures { tap ->
                        val center = Offset(canvasSize.width / 2f, canvasSize.height / 2f)
                        val worldTap = (tap - center - pan) / scale + center
                        val hit = allNodes.minByOrNull { node ->
                            hypot(node.position.x - worldTap.x, node.position.y - worldTap.y)
                        }
                        inspectedId = if (hit != null && hypot(hit.position.x - worldTap.x, hit.position.y - worldTap.y) <= HIT_RADIUS_PX / scale) {
                            hit.memory.id
                        } else {
                            null
                        }
                    }
                },
        ) {
            val viewCenter = Offset(size.width / 2f, size.height / 2f)
            fun toScreen(world: Offset): Offset = (world - viewCenter) * scale + viewCenter + pan

            // Subtle OLED tactical dot grid
            val gridStep = 48f * scale
            if (gridStep >= 18f) {
                val dotColor = scheme.outlineVariant.copy(alpha = 0.22f)
                val startX = ((pan.x % gridStep) + gridStep) % gridStep
                val startY = ((pan.y % gridStep) + gridStep) % gridStep
                var x = startX
                while (x < size.width) {
                    var y = startY
                    while (y < size.height) {
                        drawCircle(dotColor, radius = 1.5f, center = Offset(x, y))
                        y += gridStep
                    }
                    x += gridStep
                }
            }

            // Cluster halos & connecting lines
            clusters.forEach { cluster ->
                val cPos = toScreen(cluster.center)
                val cRad = cluster.radius * scale
                drawCircle(
                    color = cluster.color.copy(alpha = 0.08f),
                    radius = cRad,
                    center = cPos,
                )
                drawCircle(
                    color = cluster.color.copy(alpha = 0.30f),
                    radius = cRad,
                    center = cPos,
                    style = Stroke(width = 1.5f),
                )

                // Folder title near top of cluster halo
                val folderLayout = textMeasurer.measure(
                    text = cluster.folder.take(18),
                    style = TextStyle(
                        color = cluster.color,
                        fontSize = (11f * scale.coerceIn(0.8f, 1.35f)).sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = TacticalMonoFont,
                    ),
                )
                drawText(
                    textLayoutResult = folderLayout,
                    topLeft = Offset(
                        x = cPos.x - folderLayout.size.width / 2f,
                        y = cPos.y - cRad - folderLayout.size.height - 6f,
                    ),
                )

                // Hub node + spokes
                drawCircle(cluster.color.copy(alpha = 0.55f), radius = 6f * scale, center = cPos)
                cluster.nodes.forEach { node ->
                    val nPos = toScreen(node.position)
                    drawLine(
                        color = cluster.color.copy(alpha = 0.35f),
                        start = cPos,
                        end = nPos,
                        strokeWidth = 1.5f,
                    )
                }
            }

            // Memory nodes
            allNodes.forEach { node ->
                val pos = toScreen(node.position)
                val selected = node.memory.id == inspectedId
                val nodeRadius = (if (node.memory.tier == MemoryTier.INSTANT) 13f else 10f) * scale.coerceIn(0.75f, 1.8f)

                if (selected) {
                    drawCircle(
                        color = node.color.copy(alpha = 0.28f),
                        radius = nodeRadius + 10f,
                        center = pos,
                    )
                }
                if (node.isTriggerOnly) {
                    drawCircle(
                        color = Color(0xFFF5B841),
                        radius = nodeRadius + 4.5f,
                        center = pos,
                        style = Stroke(
                            width = 2f,
                            pathEffect = PathEffect.dashPathEffect(floatArrayOf(6f, 4f)),
                        ),
                    )
                }
                drawCircle(
                    color = if (selected) node.color else node.color.copy(alpha = 0.85f),
                    radius = nodeRadius,
                    center = pos,
                )
                drawCircle(
                    color = scheme.background,
                    radius = nodeRadius * 0.42f,
                    center = pos,
                )

                val labelResult = textMeasurer.measure(
                    text = node.memory.title.take(16),
                    style = TextStyle(
                        color = if (selected) scheme.onSurface else scheme.onSurfaceVariant,
                        fontSize = (10f * scale.coerceIn(0.8f, 1.25f)).sp,
                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                    ),
                )
                drawText(
                    textLayoutResult = labelResult,
                    topLeft = Offset(
                        x = pos.x - labelResult.size.width / 2f,
                        y = pos.y + nodeRadius + 4f,
                    ),
                )
            }
        }

        // Top HUD: Legend + Reset Zoom
        Row(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Surface(
                shape = CircleShape,
                color = scheme.surfaceContainer.copy(alpha = 0.9f),
                border = BorderStroke(1.dp, scheme.outlineVariant.copy(alpha = 0.55f)),
            ) {
                Text(
                    text = "${(scale * 100).toInt()}%",
                    fontFamily = TacticalMonoFont,
                    fontSize = 11.sp,
                    color = scheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                )
            }
            Surface(
                onClick = {
                    scale = 1f
                    pan = Offset.Zero
                },
                shape = CircleShape,
                color = scheme.surfaceContainer.copy(alpha = 0.9f),
                border = BorderStroke(1.dp, scheme.outlineVariant.copy(alpha = 0.55f)),
            ) {
                Icon(
                    MaterialSymbols.Rounded.Refresh,
                    contentDescription = stringResource(R.string.memory_map_reset),
                    tint = scheme.primary,
                    modifier = Modifier.padding(7.dp).size(16.dp),
                )
            }
        }

        // Bottom Tap-to-Inspect Card
        inspected?.let { node ->
            Kx3GlassSurface(
                shape = RoundedCornerShape(22.dp),
                color = scheme.surfaceContainer,
                accentBorder = node.color.copy(alpha = 0.65f),
                chrome = true,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .padding(16.dp),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Box(Modifier.size(10.dp).clip(CircleShape).background(node.color))
                        Text(
                            text = node.memory.title,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        IconButton(onClick = { inspectedId = null }, modifier = Modifier.size(30.dp)) {
                            Icon(MaterialSymbols.Rounded.Close, contentDescription = stringResource(R.string.common_close), modifier = Modifier.size(16.dp))
                        }
                    }
                    Text(
                        text = node.memory.content,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 4,
                        overflow = TextOverflow.Ellipsis,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        if (node.meta.cleanFolder.isNotEmpty()) {
                            Surface(shape = CircleShape, color = node.color.copy(alpha = 0.16f)) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Icon(MaterialSymbols.Rounded.Folder, contentDescription = null, tint = node.color, modifier = Modifier.size(12.dp))
                                    Text(node.meta.cleanFolder, style = MaterialTheme.typography.labelSmall, color = node.color)
                                }
                            }
                        }
                        node.meta.cleanTriggers.forEach { kw ->
                            Surface(shape = CircleShape, color = Color(0xFFF5B841).copy(alpha = 0.16f)) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    Icon(MaterialSymbols.Rounded.Bolt, contentDescription = null, tint = Color(0xFFF5B841), modifier = Modifier.size(12.dp))
                                    Text(kw, fontFamily = TacticalMonoFont, fontSize = 10.sp, color = Color(0xFFF5B841))
                                }
                            }
                        }
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        TextButton(
                            onClick = {
                                onEdit(
                                    MemoryDraft(
                                        id = node.memory.id,
                                        tier = node.memory.tier,
                                        title = node.memory.title,
                                        content = node.memory.content,
                                        folder = node.meta.cleanFolder,
                                        folderColorHex = node.meta.folderColorHex,
                                        triggerKeywordsText = node.meta.cleanTriggers.joinToString(", "),
                                    ),
                                )
                            },
                        ) {
                            Icon(MaterialSymbols.Rounded.Edit, contentDescription = null, modifier = Modifier.size(15.dp))
                            Text(stringResource(R.string.memory_edit), modifier = Modifier.padding(start = 5.dp))
                        }
                    }
                }
            }
        }
    }
}

private fun layoutClusters(
    memories: List<MemoryEntity>,
    metadata: Map<String, MemoryMeta>,
    canvasSize: IntSize,
    defaultFolder: String,
): List<ClusterLayout> {
    if (memories.isEmpty() || canvasSize.width == 0 || canvasSize.height == 0) return emptyList()
    val grouped = memories.groupBy { mem ->
        metadata[mem.id]?.cleanFolder?.takeIf { it.isNotEmpty() } ?: defaultFolder
    }
    val cx = canvasSize.width / 2f
    val cy = canvasSize.height / 2f
    val clusterCount = grouped.size
    val macroRadius = if (clusterCount <= 1) 0f else (minOf(canvasSize.width, canvasSize.height) * 0.30f).coerceAtLeast(150f)

    return grouped.entries.mapIndexed { clusterIdx, (folderName, items) ->
        val angle = (2.0 * PI * clusterIdx / clusterCount.coerceAtLeast(1)) - PI / 2.0
        val clusterCenter = Offset(
            x = cx + (macroRadius * cos(angle)).toFloat(),
            y = cy + (macroRadius * sin(angle)).toFloat(),
        )
        val explicitColor = items.firstNotNullOfOrNull { metadata[it.id]?.folderColorHex }
        val color = Color(MemoryFolderColors.colorForFolder(folderName, explicitColor))
        val orbitRadius = (64f + items.size * 10f).coerceIn(72f, 155f)
        val nodes = items.mapIndexed { nodeIdx, mem ->
            val meta = metadata[mem.id] ?: MemoryMeta()
            val nAngle = (2.0 * PI * nodeIdx / items.size.coerceAtLeast(1)) - PI / 2.0
            val dist = if (items.size == 1) orbitRadius * 0.45f else orbitRadius * 0.72f
            val pos = Offset(
                x = clusterCenter.x + (dist * cos(nAngle)).toFloat(),
                y = clusterCenter.y + (dist * sin(nAngle)).toFloat(),
            )
            NodeLayout(
                memory = mem,
                meta = meta,
                position = pos,
                color = color,
                isTriggerOnly = meta.isTriggerOnly,
            )
        }
        ClusterLayout(
            folder = folderName,
            color = color,
            center = clusterCenter,
            radius = orbitRadius,
            nodes = nodes,
        )
    }
}

private const val HIT_RADIUS_PX = 42f
