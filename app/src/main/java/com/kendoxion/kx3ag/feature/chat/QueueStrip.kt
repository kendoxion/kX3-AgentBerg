package com.kendoxion.kx3ag.feature.chat

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Schedule
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.conversation.QueuedMessage
import com.kendoxion.kx3ag.ui.text.QuoteMarks
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont

class QueueControls(
    val items: List<QueuedMessage>,
    val onEdit: (QueuedMessage) -> Unit,
    val onCancel: (QueuedMessage) -> Unit,
)

@Composable
fun QueueStrip(controls: QueueControls, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    Column(
        modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        controls.items.forEachIndexed { index, message ->
            key(message.id) {
                Surface(
                    onClick = { controls.onEdit(message) },
                    shape = RoundedCornerShape(14.dp),
                    color = colors.surfaceContainerHigh,
                    border = BorderStroke(1.dp, colors.outlineVariant.copy(alpha = 0.6f)),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.padding(start = 10.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                    ) {
                        Icon(
                            MaterialSymbols.Rounded.Schedule,
                            contentDescription = null,
                            tint = colors.primary,
                            modifier = Modifier.size(15.dp),
                        )
                        Text(
                            text = "#${index + 1}",
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontFamily = TacticalMonoFont,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                            ),
                            color = colors.primary,
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(colors.primary.copy(alpha = 0.14f))
                                .padding(horizontal = 6.dp, vertical = 1.dp),
                        )
                        Text(
                            QuoteMarks.plain(message.text).ifBlank { message.attachments.joinToString { it.name } },
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f).padding(vertical = 4.dp),
                        )
                        IconButton(onClick = { controls.onCancel(message) }, modifier = Modifier.size(BUTTON_SIZE)) {
                            Icon(
                                MaterialSymbols.Rounded.Close,
                                contentDescription = stringResource(R.string.chat_queue_remove),
                                tint = colors.onSurfaceVariant,
                                modifier = Modifier.size(ICON_SIZE),
                            )
                        }
                    }
                }
            }
        }
    }
}

private val ICON_SIZE = 16.dp
private val BUTTON_SIZE = 32.dp
