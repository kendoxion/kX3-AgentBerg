package com.kendoxion.kx3ag.feature.home

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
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
        // Clean old lobby backgrounds before writing a fresh stamped file (ensures Compose cache invalidates)
        dir.listFiles()?.forEach { runCatching { it.delete() } }
        val target = File(dir, "lobby_bg_${System.currentTimeMillis()}.png")
        decodeAndSavePng(context, uri, target, MAX_LOBBY_DIM)
    }

    suspend fun clearLobbyBackground(context: Context) = withContext(Dispatchers.IO) {
        File(context.filesDir, LOBBY_DIR).listFiles()?.forEach { runCatching { it.delete() } }
    }

    suspend fun saveInventorySlotImage(context: Context, agentId: String, slotIndex: Int, uri: Uri): String? = withContext(Dispatchers.IO) {
        val safeAgent = agentId.replace(Regex("[^A-Za-z0-9_-]"), "_")
        val dir = File(context.filesDir, INVENTORY_DIR).apply { mkdirs() }
        val prefix = "${safeAgent}_slot_${slotIndex}_"
        dir.listFiles()?.filter { it.name.startsWith(prefix) }?.forEach { runCatching { it.delete() } }
        val target = File(dir, "${prefix}${System.currentTimeMillis()}.png")
        decodeAndSavePng(context, uri, target, MAX_SLOT_DIM)
    }

    private fun decodeAndSavePng(context: Context, uri: Uri, target: File, maxDim: Int): String? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { stream ->
            BitmapFactory.decodeStream(stream, null, bounds)
        } ?: return null
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        var sample = 1
        var w = bounds.outWidth
        var h = bounds.outHeight
        while (w / 2 >= maxDim || h / 2 >= maxDim) {
            sample *= 2
            w /= 2
            h /= 2
        }

        val decodeOpts = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded = context.contentResolver.openInputStream(uri)?.use { stream ->
            BitmapFactory.decodeStream(stream, null, decodeOpts)
        } ?: return null

        val finalBitmap = scaleDownIfNeeded(decoded, maxDim)
        return try {
            FileOutputStream(target).use { out ->
                finalBitmap.compress(Bitmap.CompressFormat.PNG, 92, out)
            }
            target.absolutePath
        } catch (_: Exception) {
            null
        } finally {
            if (finalBitmap !== decoded) finalBitmap.recycle()
            decoded.recycle()
        }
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
            if (!file.exists()) return@withContext null
            runCatching { BitmapFactory.decodeFile(file.absolutePath)?.asImageBitmap() }.getOrNull()
        }
    }
    return bitmap
}
