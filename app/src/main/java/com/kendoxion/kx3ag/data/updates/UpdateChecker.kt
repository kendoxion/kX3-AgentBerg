package com.kendoxion.kx3ag.data.updates

import com.kendoxion.kx3ag.BuildConfig
import com.kendoxion.kx3ag.net.HttpClientProvider
import com.kendoxion.kx3ag.net.HttpStatusException
import com.kendoxion.kx3ag.net.fetchText
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okhttp3.Request
import java.io.IOException

sealed interface UpdateStatus {
    data class UpToDate(val latest: String) : UpdateStatus
    data class Available(val version: String, val pageUrl: String, val apkUrl: String?) : UpdateStatus
    data object NotPublished : UpdateStatus
    data object Unreachable : UpdateStatus
}

class UpdateChecker(
    private val http: HttpClientProvider,
    installedVersion: String,
    private val preferLiteApk: Boolean = BuildConfig.FLAVOR == "lite",
    private val customUpdateUrl: suspend () -> String? = { null },
) {
    private val installed = AppVersion.parse(installedVersion)
    private val json = Json { ignoreUnknownKeys = true }

    suspend fun check(): UpdateStatus {
        val targetUrl = customUpdateUrl()?.takeIf { it.isNotBlank() } ?: LATEST_RELEASE_URL
        val release = try {
            val request = Request.Builder().url(targetUrl).header("Accept", GITHUB_JSON).build()
            json.decodeFromString(Release.serializer(), http.current().fetchText(request))
        } catch (e: HttpStatusException) {
            return if (e.code == HTTP_NOT_FOUND) UpdateStatus.NotPublished else UpdateStatus.Unreachable
        } catch (e: IOException) {
            return UpdateStatus.Unreachable
        } catch (e: SerializationException) {
            return UpdateStatus.Unreachable
        }
        val latest = AppVersion.parse(release.tag) ?: return UpdateStatus.Unreachable
        if (installed != null && latest <= installed) return UpdateStatus.UpToDate(latest.label)
        val apkAssets = release.assets.filter { it.name.endsWith(APK_SUFFIX, ignoreCase = true) }
        val apk = (
            if (preferLiteApk) {
                apkAssets.firstOrNull { it.name.contains(LITE_MARKER, ignoreCase = true) }
            } else {
                apkAssets.firstOrNull { !it.name.contains(LITE_MARKER, ignoreCase = true) }
            } ?: apkAssets.firstOrNull()
        )?.downloadUrl
        return UpdateStatus.Available(latest.label, release.pageUrl, apk)
    }

    @Serializable
    private data class Release(
        @SerialName("tag_name") val tag: String,
        @SerialName("html_url") val pageUrl: String,
        val assets: List<Asset> = emptyList(),
    )

    @Serializable
    private data class Asset(val name: String, @SerialName("browser_download_url") val downloadUrl: String)

    companion object {
        const val REPOSITORY_URL = "https://github.com/kendoxion/kX3-AgentBerg"
        private const val LATEST_RELEASE_URL = "https://api.github.com/repos/kendoxion/kX3-AgentBerg/releases/latest"
        private const val GITHUB_JSON = "application/vnd.github+json"
        private const val HTTP_NOT_FOUND = 404
        private const val APK_SUFFIX = ".apk"
        private const val LITE_MARKER = "lite"
    }
}
