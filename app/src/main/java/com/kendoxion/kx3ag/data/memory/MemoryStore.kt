package com.kendoxion.kx3ag.data.memory

import android.util.Log
import com.kendoxion.kx3ag.data.db.MemoryDao
import com.kendoxion.kx3ag.data.db.MemoryEntity
import com.kendoxion.kx3ag.data.db.MemoryTier
import com.kendoxion.kx3ag.data.settings.MemorySettings
import com.kendoxion.kx3ag.llm.EmbeddingClient
import com.kendoxion.kx3ag.llm.EmbeddingPurpose
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlin.random.Random

data class MemorySearchResult(val matches: List<RankedMemory<MemoryEntity>>, val semantic: Boolean, val warning: String?)

class MemoryStore(
    private val dao: MemoryDao,
    private val embeddings: EmbeddingClient,
    private val memorySettings: Flow<MemorySettings>,
    private val clock: () -> Long = System::currentTimeMillis,
    private val metaStore: MemoryMetaStore? = null,
) {
    private val emptyMeta = MutableStateFlow<Map<String, MemoryMeta>>(emptyMap())

    val all: Flow<List<MemoryEntity>> = dao.observeAll()

    val metadata: StateFlow<Map<String, MemoryMeta>> = metaStore?.metadata ?: emptyMeta.asStateFlow()

    fun metaOf(id: String): MemoryMeta = metaStore?.get(id) ?: MemoryMeta()

    fun setMeta(id: String, meta: MemoryMeta) {
        metaStore?.set(id, meta)
    }

    fun metaSnapshot(): Map<String, MemoryMeta> = metaStore?.snapshot().orEmpty()

    fun mergeMetadata(incoming: Map<String, MemoryMeta>) {
        metaStore?.mergeAll(incoming)
    }

    suspend fun instant(): List<MemoryEntity> = dao.listTier(MemoryTier.INSTANT)

    suspend fun relevantMemories(latestUserText: String): List<MemoryEntity> {
        val meta = metaStore?.snapshot().orEmpty()
        if (meta.isEmpty()) return instant()
        return MemoryTriggerMatcher.selectForTurn(dao.observeAll().first(), meta, latestUserText)
    }

    suspend fun get(id: String): MemoryEntity? = dao.get(id.trim().lowercase())

    suspend fun save(tier: MemoryTier, title: String, content: String): MemoryEntity {
        val now = clock()
        val memory = validated(MemoryEntity(newId(), tier, title.trim(), content.trim(), now, now))
        if (tier == MemoryTier.INSTANT) checkInstantRoom()
        dao.upsert(memory)
        return memory
    }

    suspend fun update(id: String, title: String? = null, content: String? = null, tier: MemoryTier? = null): MemoryEntity? {
        val existing = get(id) ?: return null
        val changed = validated(
            existing.copy(
                title = title?.trim() ?: existing.title,
                content = content?.trim() ?: existing.content,
                tier = tier ?: existing.tier,
                updatedAt = clock(),
            ),
        )
        if (changed.tier == MemoryTier.INSTANT && existing.tier != MemoryTier.INSTANT) checkInstantRoom()
        val textChanged = changed.title != existing.title || changed.content != existing.content
        dao.upsert(if (textChanged) changed.copy(embedding = null, embeddingModel = null) else changed)
        return changed
    }

    suspend fun delete(id: String): Boolean {
        val clean = id.trim().lowercase()
        metaStore?.remove(clean)
        return dao.delete(clean) > 0
    }

    suspend fun probeEmbeddings(settings: MemorySettings): Int =
        embeddings.embed(listOf(PROBE_TEXT), EmbeddingPurpose.QUERY, settings).single().size

    suspend fun search(query: String, limit: Int, tiers: Set<MemoryTier> = setOf(MemoryTier.LONG_TERM)): MemorySearchResult {
        val candidates = tiers.flatMap { dao.listTier(it) }
        if (candidates.isEmpty()) return MemorySearchResult(emptyList(), semantic = false, warning = null)
        val settings = memorySettings.first()
        val lexical = { memory: MemoryEntity -> MemoryRanking.lexical(query, memory.title, memory.content) }
        if (!settings.embeddingsReady) {
            return MemorySearchResult(MemoryRanking.rank(candidates, limit, lexical), semantic = false, warning = null)
        }
        return try {
            val embedded = withEmbeddings(candidates, settings)
            val queryVector = embeddings.embed(listOf(query), EmbeddingPurpose.QUERY, settings).single()
            val vectors = embedded.associate { it.id to it.embedding?.let(VectorCodec::decode) }
            val semantic = { memory: MemoryEntity -> vectors[memory.id]?.let { MemoryRanking.cosine(queryVector, it) } }
            MemorySearchResult(MemoryRanking.rank(embedded, limit, lexical, semantic), semantic = true, warning = null)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Semantic memory search failed, falling back to keywords", e)
            val warning = "Semantic search is unavailable (${e.message ?: e.javaClass.simpleName}), matched by keywords instead."
            MemorySearchResult(MemoryRanking.rank(candidates, limit, lexical), semantic = false, warning = warning)
        }
    }

    private suspend fun withEmbeddings(memories: List<MemoryEntity>, settings: MemorySettings): List<MemoryEntity> {
        val stale = memories.filter { it.embedding == null || it.embeddingModel != settings.embeddingSignature }
        if (stale.isEmpty()) return memories
        val vectors = embeddings.embed(stale.map(::embeddingText), EmbeddingPurpose.DOCUMENT, settings)
        val refreshed = stale.zip(vectors).associate { (memory, vector) ->
            memory.id to memory.copy(embedding = VectorCodec.encode(vector), embeddingModel = settings.embeddingSignature)
        }
        refreshed.values.forEach { dao.upsert(it) }
        return memories.map { refreshed[it.id] ?: it }
    }

    private suspend fun checkInstantRoom() {
        check(dao.listTier(MemoryTier.INSTANT).size < MAX_INSTANT) {
            "Instant memory is full ($MAX_INSTANT entries). Merge or delete entries, or save this one as long-term."
        }
    }

    private fun validated(memory: MemoryEntity): MemoryEntity {
        require(memory.title.isNotEmpty()) { "Memory title must not be empty" }
        require(memory.content.isNotEmpty()) { "Memory content must not be empty" }
        require(memory.title.length <= MAX_TITLE) { "Memory title is longer than $MAX_TITLE characters" }
        val maxContent = if (memory.tier == MemoryTier.INSTANT) MAX_INSTANT_CONTENT else MAX_CONTENT
        require(memory.content.length <= maxContent) { "Memory content is longer than $maxContent characters for this tier" }
        return memory
    }

    private suspend fun newId(): String {
        repeat(ID_ATTEMPTS) {
            val id = (1..ID_LENGTH).map { ID_ALPHABET[Random.nextInt(ID_ALPHABET.length)] }.joinToString("")
            if (dao.get(id) == null) return id
        }
        error("Could not allocate a memory id")
    }

    private fun embeddingText(memory: MemoryEntity) = "${memory.title}\n${memory.content}"

    companion object {
        const val MAX_INSTANT = 60
        const val MAX_TITLE = 120
        const val MAX_INSTANT_CONTENT = 600
        const val MAX_CONTENT = 4_000
        private const val TAG = "MemoryStore"
        private const val PROBE_TEXT = "ping"
        private const val ID_LENGTH = 5
        private const val ID_ATTEMPTS = 20
        private const val ID_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"
    }
}
