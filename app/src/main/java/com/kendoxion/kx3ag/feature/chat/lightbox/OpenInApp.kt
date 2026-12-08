package com.kendoxion.kx3ag.feature.chat.lightbox

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import com.kendoxion.kx3ag.data.files.ViewableFile
import com.kendoxion.kx3ag.ui.files.openFile

fun Lightbox?.open(context: Context, file: ViewableFile) = when {
    this != null && file.isImage -> show(listOf(file), 0)
    this != null && DocumentFormats.isViewable(file) -> showDocument(file)
    else -> context.openFile(file)
}

@Composable
fun rememberFileOpener(): (ViewableFile) -> Unit {
    val context = LocalContext.current
    val lightbox = LocalLightbox.current
    return remember(context, lightbox) { { file -> lightbox.open(context, file) } }
}
