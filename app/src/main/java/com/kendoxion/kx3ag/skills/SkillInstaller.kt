package com.kendoxion.kx3ag.skills

import com.kendoxion.kx3ag.net.HttpClientProvider
import com.kendoxion.kx3ag.net.executeCancellable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.io.IOException

class SkillInstaller(private val httpClients: HttpClientProvider, private val store: SkillStore) {
    suspend fun fromLink(link: String): List<String> {
        val bundles = when (val source = SkillSource.parse(link) ?: throw SkillInstallException(SkillInstallFailure.INVALID_LINK)) {
            is SkillSource.GitHubRepo -> repositoryBundles(source).filter { it.isUnder(source.path) }
            is SkillSource.SingleFile -> {
                val stem = source.url.substringAfterLast('/').substringBeforeLast('.', "").takeIf { it.isNotBlank() }
                listOfNotNull(SkillArchive.single(String(download(source.url)), fallbackName = stem))
            }
            is SkillSource.Archive -> {
                val bytes = download(source.url)
                SkillArchive.bundles(bytes, stripRoot = false)
            }
        }
        return install(bundles)
    }

    suspend fun fromHit(hit: SkillHit): String {
        val source = SkillSource.parse(hit.source) as? SkillSource.GitHubRepo ?: throw SkillInstallException(SkillInstallFailure.INVALID_LINK)
        val bundle = repositoryBundles(source).firstOrNull { it.name == hit.skillId || it.directory == hit.skillId }
            ?: throw SkillInstallException(SkillInstallFailure.NO_SKILLS)
        return install(listOf(bundle)).single()
    }

    suspend fun fromFile(fileName: String, content: ByteArray): List<String> {
        val isArchive = fileName.endsWith(".zip", ignoreCase = true) || content.startsWithZipMagic()
        val bundles = if (isArchive) {
            SkillArchive.bundles(content, stripRoot = false)
        } else {
            val stem = fileName.substringAfterLast('/').substringBeforeLast('.', "").takeIf { it.isNotBlank() }
            listOfNotNull(SkillArchive.single(String(content), fallbackName = stem))
        }
        return install(bundles)
    }

    private suspend fun repositoryBundles(source: SkillSource.GitHubRepo): List<SkillBundle> =
        withContext(Dispatchers.Default) {
            var lastError: SkillInstallException? = null
            for (url in source.candidateZipUrls) {
                try {
                    val bytes = download(url)
                    return@withContext SkillArchive.bundles(bytes, stripRoot = true)
                } catch (e: SkillInstallException) {
                    if (e.failure == SkillInstallFailure.TOO_LARGE) throw e
                    lastError = e
                }
            }
            throw lastError ?: SkillInstallException(SkillInstallFailure.DOWNLOAD_FAILED)
        }

    private suspend fun install(bundles: List<SkillBundle>): List<String> {
        if (bundles.isEmpty()) throw SkillInstallException(SkillInstallFailure.NO_SKILLS)
        return withContext(Dispatchers.IO) { bundles.map { bundle -> bundle.also(store::install).name } }
    }

    private suspend fun download(url: String): ByteArray = withContext(Dispatchers.IO) {
        val request = try {
            Request.Builder()
                .url(url)
                .header("User-Agent", "InvokerKX3/1.0")
                .build()
        } catch (e: IllegalArgumentException) {
            throw SkillInstallException(SkillInstallFailure.INVALID_LINK)
        }
        try {
            httpClients.current().newCall(request).executeCancellable { response ->
                if (!response.isSuccessful) throw SkillInstallException(SkillInstallFailure.DOWNLOAD_FAILED)
                response.body.byteStream().readUpTo(SkillArchive.MAX_ARCHIVE_BYTES) ?: throw SkillInstallException(SkillInstallFailure.TOO_LARGE)
            }
        } catch (e: IOException) {
            throw SkillInstallException(SkillInstallFailure.DOWNLOAD_FAILED)
        }
    }

    private fun SkillBundle.isUnder(prefix: String?): Boolean = prefix == null || path == prefix || path.startsWith("$prefix/")

    private fun ByteArray.startsWithZipMagic(): Boolean = size > 1 && this[0] == ZIP_FIRST_BYTE && this[1] == ZIP_SECOND_BYTE

    private companion object {
        const val ZIP_FIRST_BYTE = 'P'.code.toByte()
        const val ZIP_SECOND_BYTE = 'K'.code.toByte()
    }
}
