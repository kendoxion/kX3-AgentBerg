package com.kendoxion.kx3ag.data.memory

import com.kendoxion.kx3ag.data.db.MemoryEntity
import com.kendoxion.kx3ag.data.db.MemoryTier
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import java.io.File

@Serializable
data class MemoryMeta(
    val folder: String = "",
    val folderColorHex: Long? = null,
    val triggerKeywords: List<String> = emptyList(),
) {
    val cleanFolder: String get() = folder.trim()

    val cleanTriggers: List<String>
        get() = triggerKeywords.map(String::trim).filter(String::isNotEmpty).distinct()

    val isTriggerOnly: Boolean get() = cleanTriggers.isNotEmpty()

    val isEmpty: Boolean get() = cleanFolder.isEmpty() && folderColorHex == null && cleanTriggers.isEmpty()

    fun matchesText(text: String): Boolean {
        val triggers = cleanTriggers
        if (triggers.isEmpty()) return true
        if (text.isBlank()) return false
        val haystack = text.lowercase()
        return triggers.any { kw ->
            val needle = kw.lowercase()
            if (needle.all { it.isLetterOrDigit() || it == '_' }) {
                Regex("""(?<![\p{L}\p{N}_])${Regex.escape(needle)}(?![\p{L}\p{N}_])""").containsMatchIn(haystack)
            } else {
                haystack.contains(needle)
            }
        }
    }
}

object MemoryFolderColors {
    val PALETTE: List<Long> = listOf(
        0xFF83D69FL, // Sage Emerald
        0xFF60A5FAL, // Ice Blue
        0xFFA78BFAL, // Violet Pulse
        0xFFF5B841L, // Arcane Gold
        0xFFF472B6L, // Rose Quartz
        0xFF34D399L, // Mint Matrix
        0xFFFB923CL, // Amber Ember
        0xFF38BDF8L, // Cyan Horizon
    )

    fun colorForFolder(folder: String, explicitHex: Long?): Long {
        if (explicitHex != null) return (explicitHex and 0x00FFFFFFL) or 0xFF000000L
        if (folder.isBlank()) return PALETTE[0]
        val idx = (folder.lowercase().hashCode() and 0x7FFFFFFF) % PALETTE.size
        return PALETTE[idx]
    }
}

/**
 * Pure-Kotlin trigger-keyword filter:
 * - Non-trigger INSTANT memories always load into the system prompt.
 * - Trigger-only memories (whether INSTANT or LONG_TERM) load ONLY when at least one
 *   trigger keyword matches the latest user message, saving context tokens otherwise.
 */
object MemoryTriggerMatcher {
    fun selectForTurn(
        allMemories: List<MemoryEntity>,
        metadata: Map<String, MemoryMeta>,
        latestUserText: String,
    ): List<MemoryEntity> {
        val selected = LinkedHashMap<String, MemoryEntity>()
        for (memory in allMemories) {
            val meta = metadata[memory.id] ?: MemoryMeta()
            val include = when {
                meta.isTriggerOnly -> meta.matchesText(latestUserText)
                memory.tier == MemoryTier.INSTANT -> true
                else -> false
            }
            if (include) selected[memory.id] = memory
        }
        return selected.values.toList()
    }

    fun parseTriggerInput(raw: String): List<String> = raw
        .split(',', ';', '\n')
        .map(String::trim)
        .filter(String::isNotEmpty)
        .distinct()
}

/**
 * Lightweight atomic JSON sidecar storing colored folder & trigger-word metadata per memory ID,
 * preserving Room DB v12 schema stability while giving reactive metadata across MemoryStore & Memory Map.
 */
class MemoryMetaStore(private val file: File) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val serializer = MapSerializer(String.serializer(), MemoryMeta.serializer())
    private val lock = Any()
    private val _metadata = MutableStateFlow(load())

    val metadata: StateFlow<Map<String, MemoryMeta>> = _metadata.asStateFlow()

    fun get(id: String): MemoryMeta = _metadata.value[id] ?: MemoryMeta()

    fun set(id: String, meta: MemoryMeta) = synchronized(lock) {
        val cleaned = MemoryMeta(
            folder = meta.cleanFolder,
            folderColorHex = meta.folderColorHex,
            triggerKeywords = meta.cleanTriggers,
        )
        val next = if (cleaned.isEmpty) _metadata.value - id else _metadata.value + (id to cleaned)
        _metadata.value = next
        persist(next)
    }

    fun remove(id: String) = synchronized(lock) {
        if (id !in _metadata.value) return
        val next = _metadata.value - id
        _metadata.value = next
        persist(next)
    }

    fun snapshot(): Map<String, MemoryMeta> = _metadata.value

    fun mergeAll(incoming: Map<String, MemoryMeta>) = synchronized(lock) {
        if (incoming.isEmpty()) return
        val next = _metadata.value + incoming.filterValues { !it.isEmpty }
        _metadata.value = next
        persist(next)
    }

    private fun load(): Map<String, MemoryMeta> = runCatching {
        if (!file.exists()) return emptyMap()
        json.decodeFromString(serializer, file.readText())
    }.getOrDefault(emptyMap())

    private fun persist(map: Map<String, MemoryMeta>) {
        runCatching {
            file.parentFile?.mkdirs()
            val tmp = File(file.parentFile, "${file.name}.tmp")
            tmp.writeText(json.encodeToString(serializer, map))
            if (!tmp.renameTo(file)) {
                file.writeText(json.encodeToString(serializer, map))
                tmp.delete()
            }
        }
    }
}
