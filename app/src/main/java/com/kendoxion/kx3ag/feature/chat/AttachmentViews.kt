package com.kendoxion.kx3ag.feature.chat

import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Description
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.attachments.Attachment
import com.kendoxion.kx3ag.feature.chat.lightbox.LocalLightbox
import com.kendoxion.kx3ag.feature.chat.lightbox.rememberFileOpener
import com.kendoxion.kx3ag.ui.files.openFile
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont

@Composable
fun AttachmentStrip(attachments: List<Attachment>, modifier: Modifier = Modifier, onRemove: ((Attachment) -> Unit)? = null) {
    val scheme = MaterialTheme.colorScheme
    Row(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier.horizontalScroll(rememberScrollState()),
    ) {
        val store = (LocalContext.current.applicationContext as App).container.attachments
        val openInApp = rememberFileOpener()
        val images = attachments.filter { it.isImage }
        attachments.forEach { attachment ->
            Box {
                if (attachment.isImage) ImageThumb(attachment, images)
                else FilePill(attachment, onClick = { openInApp(store.viewable(attachment)) })
                onRemove?.let { remove ->
                    Surface(
                        onClick = { remove(attachment) },
                        shape = CircleShape,
                        color = scheme.surfaceContainerLowest.copy(alpha = 0.9f),
                        contentColor = scheme.onSurface,
                        border = BorderStroke(1.dp, scheme.outlineVariant.copy(alpha = 0.7f)),
                        modifier = Modifier.align(Alignment.TopEnd).padding(2.dp).size(REMOVE_BUTTON_SIZE),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                MaterialSymbols.Rounded.Close,
                                contentDescription = stringResource(R.string.chat_attachment_remove, attachment.name),
                                modifier = Modifier.size(13.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ImageThumb(attachment: Attachment, gallery: List<Attachment>) {
    val shape = RoundedCornerShape(14.dp)
    AttachmentImage(
        attachment = attachment,
        modifier = Modifier
            .size(THUMB_SIZE)
            .clip(shape)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.65f), shape),
        gallery = gallery,
    )
}

@Composable
fun AttachmentImage(
    attachment: Attachment,
    modifier: Modifier = Modifier,
    contentScale: ContentScale = ContentScale.Crop,
    gallery: List<Attachment> = listOf(attachment),
) {
    val context = LocalContext.current
    val store = (context.applicationContext as App).container.attachments
    val lightbox = LocalLightbox.current
    AsyncImage(
        model = store.file(attachment),
        contentDescription = attachment.name,
        contentScale = contentScale,
        modifier = modifier.clickable {
            if (lightbox != null) lightbox.show(gallery.map(store::viewable), gallery.indexOf(attachment)) else context.openAttachment(attachment)
        },
    )
}

fun Context.openAttachment(attachment: Attachment) = openFile((applicationContext as App).container.attachments.viewable(attachment))

@Composable
fun FilePill(attachment: Attachment, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val ext = attachment.name.substringAfterLast('.', "").uppercase().take(4)
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(14.dp),
        color = scheme.surfaceContainerHigh,
        border = BorderStroke(1.dp, scheme.outlineVariant.copy(alpha = 0.6f)),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp),
            modifier = Modifier.padding(start = 8.dp, end = 12.dp, top = 7.dp, bottom = 7.dp),
        ) {
            if (ext.isNotBlank()) {
                Text(
                    text = ext,
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontFamily = TacticalMonoFont,
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                    ),
                    color = scheme.onPrimaryContainer,
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(scheme.primaryContainer)
                        .padding(horizontal = 5.dp, vertical = 2.dp),
                )
            } else {
                Icon(MaterialSymbols.Rounded.Description, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(16.dp))
            }
            Text(
                attachment.name,
                style = MaterialTheme.typography.labelMedium,
                color = scheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.widthIn(max = MAX_FILE_NAME_WIDTH),
            )
        }
    }
}

private val THUMB_SIZE = 68.dp
private val REMOVE_BUTTON_SIZE = 21.dp
private val MAX_FILE_NAME_WIDTH = 176.dp
