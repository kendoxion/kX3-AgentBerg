package com.kendoxion.kx3ag.local

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.kendoxion.kx3ag.llm.models.ModelInfo
import com.kendoxion.kx3ag.net.HttpClientProvider
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap

/**
 * Manages downloaded & imported on-device `.gguf` models, engine acceleration settings,
 * resumable Hugging Face HTTP downloads, and Android SAF `.gguf` file imports.
 */
class LocalModelStore(
    private val context: Context,
    private val httpClients: HttpClientProvider,
    private val scope: CoroutineScope,
    private val modelsDir: File = File(context.filesDir, MODELS_DIR),
    private val onModelReady: suspend (InstalledLocalModel) -> Unit = {},
) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true; prettyPrint = true }
    private val registryFile = File(modelsDir, REGISTRY_FILE)
    private val settingsFile = File(modelsDir, SETTINGS_FILE)
    private val activeJobs = ConcurrentHashMap<String, Job>()

    private val _models = MutableStateFlow<List<InstalledLocalModel>>(emptyList())
    val models: StateFlow<List<InstalledLocalModel>> = _models.asStateFlow()

    private val _engineSettings = MutableStateFlow(LocalEngineSettings())
    val engineSettings: StateFlow<LocalEngineSettings> = _engineSettings.asStateFlow()

    private val _downloads = MutableStateFlow<Map<String, DownloadTaskState>>(emptyMap())
    val downloads: StateFlow<Map<String, DownloadTaskState>> = _downloads.asStateFlow()

    init {
        modelsDir.mkdirs()
        loadInitialState()
    }

    private fun loadInitialState() {
        val loadedModels = runCatching {
            if (!registryFile.exists()) emptyList()
            else json.decodeFromString(LocalModelRegistrySnapshot.serializer(), registryFile.readText()).models
        }.getOrDefault(emptyList()).filter { File(it.filePath).exists() }
        _models.value = loadedModels

        val loadedSettings = runCatching {
            if (!settingsFile.exists()) LocalEngineSettings()
            else json.decodeFromString(LocalEngineSettings.serializer(), settingsFile.readText())
        }.getOrDefault(LocalEngineSettings())
        _engineSettings.value = loadedSettings
    }

    fun updateSettings(transform: (LocalEngineSettings) -> LocalEngineSettings) {
        val updated = transform(_engineSettings.value)
        _engineSettings.value = updated
        runCatching {
            modelsDir.mkdirs()
            val tmp = File(modelsDir, "$SETTINGS_FILE.tmp")
            tmp.writeText(json.encodeToString(LocalEngineSettings.serializer(), updated))
            tmp.renameTo(settingsFile)
        }
    }

    fun findById(id: String): InstalledLocalModel? = _models.value.firstOrNull { it.id == id }

    fun installedModelInfo(): List<ModelInfo> = _models.value.map { model ->
        ModelInfo(
            id = model.id,
            name = "${model.displayName} (${model.quantization})",
            contextLength = model.contextLength.coerceAtLeast(2048),
            vision = false,
            reasoning = model.thinkingCapable || model.displayName.contains("R1", ignoreCase = true) ||
                model.displayName.contains("QwQ", ignoreCase = true) ||
                model.displayName.contains("Thinking", ignoreCase = true),
            toolUse = true,
        )
    }

    fun startCuratedDownload(model: CuratedGgufModel) {
        startHuggingFaceDownload(
            repoId = model.repoId,
            fileName = model.fileName,
            displayName = model.displayName,
            downloadUrl = model.downloadUrl,
            expectedSizeBytes = model.sizeMb * 1024L * 1024L,
            thinkingCapable = model.thinkingCapable,
        )
    }

    fun startHfFileDownload(file: HfGgufFile, displayName: String? = null) {
        val label = displayName?.takeIf { it.isNotBlank() }
            ?: "${file.repoId.substringAfter('/')} ${file.quantization}".trim()
        startHuggingFaceDownload(
            repoId = file.repoId,
            fileName = file.fileName,
            displayName = label,
            downloadUrl = file.downloadUrl,
            expectedSizeBytes = file.sizeBytes,
            thinkingCapable = file.repoId.contains("R1", ignoreCase = true) || file.fileName.contains("think", ignoreCase = true),
        )
    }

    fun startHuggingFaceDownload(
        repoId: String,
        fileName: String,
        displayName: String,
        downloadUrl: String,
        expectedSizeBytes: Long = 0L,
        thinkingCapable: Boolean = false,
    ) {
        val safeFileName = sanitizeFileName(fileName)
        val key = "$repoId/$safeFileName"
        if (activeJobs[key]?.isActive == true) return

        val job = scope.launch(Dispatchers.IO) {
            modelsDir.mkdirs()
            val finalFile = File(modelsDir, safeFileName)
            val partFile = File(modelsDir, "$safeFileName.part")
            val existingOffset = if (partFile.exists()) partFile.length() else 0L

            updateDownload(
                DownloadTaskState(
                    key = key,
                    repoId = repoId,
                    fileName = safeFileName,
                    displayName = displayName,
                    downloadedBytes = existingOffset,
                    totalBytes = expectedSizeBytes,
                    status = DownloadStatus.DOWNLOADING,
                ),
            )

            try {
                val token = _engineSettings.value.hfToken.trim()
                val reqBuilder = Request.Builder()
                    .url(downloadUrl)
                    .header("User-Agent", "InvokerKX3-Android/9.0.0")
                    .apply {
                        if (token.isNotEmpty()) header("Authorization", "Bearer $token")
                        if (existingOffset > 0L) header("Range", "bytes=$existingOffset-")
                    }

                val call = httpClients.current().newCall(reqBuilder.build())
                call.execute().use { response ->
                    if (response.code == 401 || response.code == 403) {
                        throw IOException("Access denied (HTTP ${response.code}). Set your Hugging Face token in Local AI settings for gated models.")
                    }
                    if (!response.isSuccessful && response.code != 416) {
                        throw IOException("Download failed: HTTP ${response.code}")
                    }

                    val append = response.code == 206 && existingOffset > 0L
                    val contentLength = response.body.contentLength().coerceAtLeast(0L)
                    val totalBytes = when {
                        append && contentLength > 0L -> existingOffset + contentLength
                        contentLength > 0L -> contentLength
                        else -> expectedSizeBytes
                    }
                    var downloaded = if (append) existingOffset else 0L

                    val buffer = ByteArray(64 * 1024)
                    var lastTickMs = System.currentTimeMillis()
                    var bytesSinceTick = 0L

                    response.body.byteStream().use { input ->
                        FileOutputStream(partFile, append).use { output ->
                            while (true) {
                                val read = input.read(buffer)
                                if (read < 0) break
                                output.write(buffer, 0, read)
                                downloaded += read
                                bytesSinceTick += read

                                val now = System.currentTimeMillis()
                                val elapsed = now - lastTickMs
                                if (elapsed >= 250L) {
                                    val bps = (bytesSinceTick * 1000L) / elapsed.coerceAtLeast(1L)
                                    lastTickMs = now
                                    bytesSinceTick = 0L
                                    updateDownload(
                                        DownloadTaskState(
                                            key = key,
                                            repoId = repoId,
                                            fileName = safeFileName,
                                            displayName = displayName,
                                            downloadedBytes = downloaded,
                                            totalBytes = totalBytes.coerceAtLeast(downloaded),
                                            bytesPerSec = bps,
                                            status = DownloadStatus.DOWNLOADING,
                                        ),
                                    )
                                }
                            }
                            output.flush()
                        }
                    }
                }

                updateDownload(
                    DownloadTaskState(
                        key = key,
                        repoId = repoId,
                        fileName = safeFileName,
                        displayName = displayName,
                        downloadedBytes = partFile.length(),
                        totalBytes = partFile.length(),
                        status = DownloadStatus.VERIFYING,
                    ),
                )

                val meta = GgufHeaderReader.inspect(partFile)
                    ?: throw IOException("Downloaded file is not a valid GGUF model (missing GGUF header).")

                if (finalFile.exists()) finalFile.delete()
                if (!partFile.renameTo(finalFile)) {
                    partFile.copyTo(finalFile, overwrite = true)
                    partFile.delete()
                }

                val installed = InstalledLocalModel(
                    id = modelIdFor(safeFileName),
                    displayName = displayName.ifBlank { meta.name },
                    fileName = safeFileName,
                    filePath = finalFile.absolutePath,
                    sizeBytes = finalFile.length(),
                    sourceRepo = repoId,
                    quantization = meta.quantization,
                    architecture = meta.architecture,
                    contextLength = meta.contextLength,
                    addedAtMs = System.currentTimeMillis(),
                    thinkingCapable = thinkingCapable || repoId.contains("R1", ignoreCase = true),
                )
                upsertModel(installed)
                onModelReady(installed)

                updateDownload(
                    DownloadTaskState(
                        key = key,
                        repoId = repoId,
                        fileName = safeFileName,
                        displayName = displayName,
                        downloadedBytes = finalFile.length(),
                        totalBytes = finalFile.length(),
                        status = DownloadStatus.DONE,
                    ),
                )
            } catch (c: CancellationException) {
                updateDownload(
                    DownloadTaskState(
                        key = key,
                        repoId = repoId,
                        fileName = safeFileName,
                        displayName = displayName,
                        downloadedBytes = if (partFile.exists()) partFile.length() else 0L,
                        totalBytes = expectedSizeBytes,
                        status = DownloadStatus.CANCELLED,
                    ),
                )
                throw c
            } catch (e: Exception) {
                updateDownload(
                    DownloadTaskState(
                        key = key,
                        repoId = repoId,
                        fileName = safeFileName,
                        displayName = displayName,
                        downloadedBytes = if (partFile.exists()) partFile.length() else 0L,
                        totalBytes = expectedSizeBytes,
                        status = DownloadStatus.ERROR,
                        error = e.message ?: e.javaClass.simpleName,
                    ),
                )
            } finally {
                activeJobs.remove(key)
            }
        }
        activeJobs[key] = job
    }

    fun cancelDownload(key: String) {
        activeJobs.remove(key)?.cancel()
    }

    fun dismissDownload(key: String) {
        _downloads.update { it - key }
    }

    suspend fun importFromUri(uri: Uri): InstalledLocalModel = withContext(Dispatchers.IO) {
        modelsDir.mkdirs()
        val rawName = resolveDisplayName(uri) ?: "imported-${System.currentTimeMillis()}.gguf"
        val safeName = sanitizeFileName(if (rawName.lowercase().endsWith(".gguf")) rawName else "$rawName.gguf")
        val target = File(modelsDir, safeName)
        val tmp = File(modelsDir, "$safeName.import")

        try {
            context.contentResolver.openInputStream(uri)?.use { input ->
                val header = ByteArray(4)
                val headRead = input.read(header)
                if (headRead < 4 || !GgufHeaderReader.isValidMagic(header)) {
                    throw IOException("Selected file is not a valid .gguf model (invalid GGUF magic header).")
                }
                FileOutputStream(tmp).use { out ->
                    out.write(header, 0, headRead)
                    input.copyTo(out, bufferSize = 64 * 1024)
                    out.flush()
                }
            } ?: throw IOException("Could not open selected file.")

            val meta = GgufHeaderReader.inspect(tmp)
                ?: throw IOException("Could not parse GGUF header metadata.")

            if (target.exists()) target.delete()
            if (!tmp.renameTo(target)) {
                tmp.copyTo(target, overwrite = true)
                tmp.delete()
            }

            val installed = InstalledLocalModel(
                id = modelIdFor(safeName),
                displayName = meta.name,
                fileName = safeName,
                filePath = target.absolutePath,
                sizeBytes = target.length(),
                sourceRepo = "local-import",
                quantization = meta.quantization,
                architecture = meta.architecture,
                contextLength = meta.contextLength,
                addedAtMs = System.currentTimeMillis(),
                thinkingCapable = safeName.contains("r1", ignoreCase = true) || safeName.contains("think", ignoreCase = true),
            )
            upsertModel(installed)
            onModelReady(installed)
            installed
        } catch (e: Exception) {
            tmp.delete()
            throw e
        }
    }

    fun deleteModel(modelId: String) {
        val existing = _models.value.firstOrNull { it.id == modelId } ?: return
        runCatching {
            val file = File(existing.filePath)
            if (file.exists()) file.delete()
            val part = File(modelsDir, "${existing.fileName}.part")
            if (part.exists()) part.delete()
        }
        val remaining = _models.value.filterNot { it.id == modelId }
        _models.value = remaining
        persistRegistry(remaining)
    }

    private fun upsertModel(model: InstalledLocalModel) {
        val updated = (_models.value.filterNot { it.id == model.id } + model)
            .sortedByDescending { it.addedAtMs }
        _models.value = updated
        persistRegistry(updated)
    }

    private fun persistRegistry(models: List<InstalledLocalModel>) {
        runCatching {
            modelsDir.mkdirs()
            val tmp = File(modelsDir, "$REGISTRY_FILE.tmp")
            tmp.writeText(json.encodeToString(LocalModelRegistrySnapshot.serializer(), LocalModelRegistrySnapshot(models)))
            tmp.renameTo(registryFile)
        }
    }

    private fun updateDownload(state: DownloadTaskState) {
        _downloads.update { it + (state.key to state) }
    }

    private fun resolveDisplayName(uri: Uri): String? {
        runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) return cursor.getString(idx)
                }
            }
        }
        return uri.lastPathSegment?.substringAfterLast('/')
    }

    companion object {
        private const val MODELS_DIR = "local_models"
        private const val REGISTRY_FILE = "registry.json"
        private const val SETTINGS_FILE = "engine_settings.json"

        fun sanitizeFileName(raw: String): String {
            val base = raw.substringAfterLast('/').substringAfterLast('\\')
                .replace(Regex("[^A-Za-z0-9._-]"), "_")
                .trim('.')
                .ifBlank { "model.gguf" }
            return if (base.lowercase().endsWith(".gguf")) base else "$base.gguf"
        }

        fun modelIdFor(fileName: String): String =
            "local/${fileName.removeSuffix(".gguf").removeSuffix(".GGUF")}"
    }
}
