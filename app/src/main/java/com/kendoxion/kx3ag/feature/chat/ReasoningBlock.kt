package com.kendoxion.kx3ag.feature.chat

import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Neurology
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.ui.components.ExpandableBlock

@Composable
fun ReasoningBlock(reasoning: String, isStreaming: Boolean) {
    val lineCount = reasoning.lines().size
    ExpandableBlock(
        title = stringResource(if (isStreaming) R.string.chat_reasoning_streaming else R.string.chat_reasoning),
        isActive = isStreaming,
        badge = if (!isStreaming && reasoning.isNotBlank()) "${lineCount}L" else null,
        leading = {
            Icon(
                MaterialSymbols.Rounded.Neurology,
                contentDescription = null,
                tint = if (isStreaming) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(StepIconSize),
            )
        },
    ) {
        ReasoningText(reasoning)
    }
}

@Composable
fun ReasoningText(reasoning: String) {
    Text(
        reasoning,
        style = MaterialTheme.typography.bodySmall.copy(lineHeight = 18.sp),
        color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.88f),
    )
}
