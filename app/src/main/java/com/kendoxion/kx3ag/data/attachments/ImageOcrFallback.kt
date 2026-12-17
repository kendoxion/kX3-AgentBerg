package com.kendoxion.kx3ag.data.attachments

import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Log
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.resume

/**
 * On-device ML Kit OCR fallback for image attachments sent to non-vision LLM models.
 * Automatically extracts visible text from screenshots/photos and caches results per attachment ID
 * so multi-turn conversations remain fast without re-running OCR on every turn.
 */
object ImageOcrFallback {
    private const val TAG = "ImageOcrFallback"
    private const val MAX_OCR_CHARS = 8_000
    private val cache = ConcurrentHashMap<String, String>()

    suspend fun extractFallbackText(
        context: Context,
        attachmentId: String,
        file: File,
        fileName: String,
    ): String {
        cache[attachmentId]?.let { return it }
        val result = withContext(Dispatchers.IO) {
            val dims = readDimensions(file)
            val extracted = runCatching { recognizeText(context, file) }
                .onFailure { Log.w(TAG, "On-device OCR failed for $fileName", it) }
                .getOrNull()
            formatFallback(fileName, extracted, dims?.first, dims?.second)
        }
        cache[attachmentId] = result
        return result
    }

    fun invalidate(attachmentId: String) {
        cache.remove(attachmentId)
    }

    internal fun formatFallback(
        fileName: String,
        extractedText: String?,
        width: Int? = null,
        height: Int? = null,
    ): String {
        val cleaned = extractedText
            ?.lines()
            ?.map(String::trimEnd)
            ?.joinToString("\n")
            ?.trim()
            ?.take(MAX_OCR_CHARS)
            .orEmpty()
        val dimNote = if (width != null && height != null && width > 0 && height > 0) " (${width}x${height})" else ""
        return if (cleaned.isNotEmpty()) {
            "[Extracted screenshot text from \"$fileName\"$dimNote — non-vision model OCR fallback]\n$cleaned"
        } else {
            "[Attached image \"$fileName\"$dimNote — active model does not support vision and no readable text was detected via on-device OCR.]"
        }
    }

    private fun readDimensions(file: File): Pair<Int, Int>? = runCatching {
        val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, opts)
        if (opts.outWidth > 0 && opts.outHeight > 0) opts.outWidth to opts.outHeight else null
    }.getOrNull()

    private suspend fun recognizeText(context: Context, file: File): String? {
        val image = InputImage.fromFilePath(context, Uri.fromFile(file))
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        return try {
            suspendCancellableCoroutine { cont ->
                recognizer.process(image)
                    .addOnSuccessListener { visionText ->
                        if (cont.isActive) cont.resume(visionText.text)
                    }
                    .addOnFailureListener {
                        if (cont.isActive) cont.resume(null)
                    }
            }
        } finally {
            runCatching { recognizer.close() }
        }
    }
}
