package com.kendoxion.kx3ag.feature.chat

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.kendoxion.kx3ag.R

private val DoneOrange = Color(0xFFFF7A18)

/** Orange "Done" pill shown right above the composer when a run finishes. Tap to dismiss. */
@Composable
fun DoneBar(onDismiss: () -> Unit, modifier: Modifier = Modifier) {
    Surface(
        onClick = onDismiss,
        modifier = modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
        shape = MaterialTheme.shapes.large,
        color = DoneOrange.copy(alpha = 0.14f),
        border = BorderStroke(1.dp, DoneOrange.copy(alpha = 0.7f)),
        shadowElevation = 6.dp,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(Modifier.size(8.dp).background(DoneOrange, CircleShape)) {}
            Text(
                stringResource(R.string.chat_done),
                style = MaterialTheme.typography.labelLarge,
                color = DoneOrange,
            )
        }
    }
}
