package com.kendoxion.kx3ag.feature.home

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream

object HeroMediaStorage {
    private const val LOBBY_DIR = "lobby"
    private const val INVENTORY_DIR = "inventory"
    private const val MAX_LOBBY_DIM = 1440
    private const val MAX_SLOT_DIM = 384

    suspend fun saveLobbyBackground(context: Context, uri: Uri): String? = withContext(Dispatchers.IO) {
        val dir = File(context.filesDir, LOBBY_DIR).apply { mkdirs() }
        val target = File(dir, "lobby_bg_${System.currentTimeMillis()}.png")
        val saved = decodeAndSavePng(context, uri, target, MAX_LOBBY_DIM)
        if (saved != null) {
            dir.listFiles()?.filter { it.absolutePath != target.absolutePath }?.forEach { runCatching { it.delete() } }
        }
        saved
    }

    suspend fun clearLobbyBackground(context: Context) = withContext(Dispatchers.IO) {
        File(context.filesDir, LOBBY_DIR).listFiles()?.forEach { runCatching { it.delete() } }
    }

    suspend fun saveInventorySlotImage(context: Context, agentId: String, slotIndex: Int, uri: Uri): String? = withContext(Dispatchers.IO) {
        val safeAgent = agentId.replace(Regex("[^A-Za-z0-9_-]"), "_")
        val dir = File(context.filesDir, INVENTORY_DIR).apply { mkdirs() }
        val prefix = "${safeAgent}_slot_${slotIndex}_"
        val target = File(dir, "${prefix}${System.currentTimeMillis()}.png")
        val saved = decodeAndSavePng(context, uri, target, MAX_SLOT_DIM)
        if (saved != null) {
            dir.listFiles()?.filter { it.name.startsWith(prefix) && it.absolutePath != target.absolutePath }?.forEach { runCatching { it.delete() } }
        }
        saved
    }

    private fun decodeAndSavePng(context: Context, uri: Uri, target: File, maxDim: Int): String? {
        val decoded = decodeWithImageDecoder(context, uri, maxDim)
            ?: decodeWithBitmapFactory(context, uri, maxDim)
            ?: return null

        val softwareBitmap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && decoded.config == Bitmap.Config.HARDWARE) {
            decoded.copy(Bitmap.Config.ARGB_8888, false).also { decoded.recycle() }
        } else {
            decoded
        }
        val finalBitmap = scaleDownIfNeeded(softwareBitmap, maxDim)
        return try {
            FileOutputStream(target).use { out ->
                val ok = finalBitmap.compress(Bitmap.CompressFormat.PNG, 92, out)
                if (!ok) return null
            }
            if (target.exists() && target.length() > 0L) target.absolutePath else null
        } catch (_: Exception) {
            runCatching { target.delete() }
            null
        } finally {
            if (finalBitmap !== softwareBitmap) finalBitmap.recycle()
            softwareBitmap.recycle()
        }
    }

    private fun decodeWithImageDecoder(context: Context, uri: Uri, maxDim: Int): Bitmap? {
        val direct = runCatching {
            val source = ImageDecoder.createSource(context.contentResolver, uri)
            decodeImageSource(source, maxDim)
        }.getOrNull()
        if (direct != null) return direct

        // Fallback for non-seekable cloud / third-party ContentProviders (Google Photos, Telegram, etc.)
        return runCatching {
            val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return@runCatching null
            if (bytes.isEmpty()) return@runCatching null
            val temp = File.createTempFile("kx3_decode_", ".img", context.cacheDir)
            try {
                temp.writeBytes(bytes)
                decodeImageSource(ImageDecoder.createSource(temp), maxDim)
            } finally {
                runCatching { temp.delete() }
            }
        }.getOrNull()
    }

    private fun decodeImageSource(source: ImageDecoder.Source, maxDim: Int): Bitmap =
        ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            decoder.isMutableRequired = false
            val w = info.size.width
            val h = info.size.height
            val maxSide = maxOf(w, h)
            if (maxSide > maxDim && maxSide > 0) {
                val ratio = maxDim.toFloat() / maxSide.toFloat()
                decoder.setTargetSize(
                    (w * ratio).toInt().coerceAtLeast(1),
                    (h * ratio).toInt().coerceAtLeast(1),
                )
            }
        }

    private fun decodeWithBitmapFactory(context: Context, uri: Uri, maxDim: Int): Bitmap? {
        return runCatching {
            val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return@runCatching null
            if (bytes.isEmpty()) return@runCatching null
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@runCatching null
            var sample = 1
            var w = bounds.outWidth
            var h = bounds.outHeight
            while (w / 2 >= maxDim || h / 2 >= maxDim) {
                sample *= 2
                w /= 2
                h /= 2
            }
            val opts = BitmapFactory.Options().apply {
                inSampleSize = sample
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
        }.getOrNull()
    }

    private fun scaleDownIfNeeded(bitmap: Bitmap, maxDim: Int): Bitmap {
        val maxSide = maxOf(bitmap.width, bitmap.height)
        if (maxSide <= maxDim) return bitmap
        val ratio = maxDim.toFloat() / maxSide.toFloat()
        val targetW = (bitmap.width * ratio).toInt().coerceAtLeast(1)
        val targetH = (bitmap.height * ratio).toInt().coerceAtLeast(1)
        return Bitmap.createScaledBitmap(bitmap, targetW, targetH, true)
    }
}

@Composable
fun rememberLocalImageBitmap(path: String): ImageBitmap? {
    val bitmap by produceState<ImageBitmap?>(initialValue = null, key1 = path) {
        if (path.isBlank() || path.startsWith("builtin:")) {
            value = null
            return@produceState
        }
        value = withContext(Dispatchers.IO) {
            val file = File(path)
            if (!file.exists() || file.length() == 0L) return@withContext null
            runCatching {
                BitmapFactory.decodeFile(file.absolutePath)?.asImageBitmap()
            }.getOrNull()
        }
    }
    return bitmap
}
