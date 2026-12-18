package com.kendoxion.kx3ag.data.updates

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.kendoxion.kx3ag.net.HttpClientProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.io.File
import java.io.IOException

/** Downloads a release APK into the app cache and hands it to the system package installer. */
object ApkInstaller {
    sealed interface Result {
        data object Launched : Result
        data object NeedsPermission : Result
        data class Failed(val message: String) : Result
    }

    suspend fun downloadAndInstall(
        context: Context,
        http: HttpClientProvider,
        apkUrl: String,
        onProgress: (Float) -> Unit,
    ): Result = withContext(Dispatchers.IO) {
        if (!apkUrl.startsWith("https://")) return@withContext Result.Failed("Untrusted URL")
        val file = try {
            download(context, http, apkUrl, onProgress)
        } catch (e: IOException) {
            return@withContext Result.Failed(e.message ?: "Download failed")
        }
        install(context, file)
    }

    private fun download(context: Context, http: HttpClientProvider, url: String, onProgress: (Float) -> Unit): File {
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val target = File(dir, "kx3-update.apk")
        val request = Request.Builder().url(url).build()
        http.current().newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("HTTP ${response.code}")
            val body = response.body
            val total = body.contentLength()
            var received = 0L
            body.byteStream().use { input ->
                target.outputStream().use { output ->
                    val buffer = ByteArray(BUFFER_SIZE)
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        output.write(buffer, 0, n)
                        received += n
                        if (total > 0) onProgress(received.toFloat() / total)
                    }
                }
            }
            if (total > 0 && received != total) throw IOException("Download incomplete")
        }
        return target
    }

    fun install(context: Context, file: File): Result {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val settings = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            return try {
                context.startActivity(settings)
                Result.NeedsPermission
            } catch (e: android.content.ActivityNotFoundException) {
                Result.Failed(e.message ?: "No settings screen")
            }
        }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            Result.Launched
        } catch (e: android.content.ActivityNotFoundException) {
            Result.Failed(e.message ?: "No installer")
        }
    }

    private const val BUFFER_SIZE = 64 * 1024
}
