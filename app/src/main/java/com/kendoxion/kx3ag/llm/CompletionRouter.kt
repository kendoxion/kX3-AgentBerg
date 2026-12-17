package com.kendoxion.kx3ag.llm

import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.llm.models.ReasoningEffort
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import java.util.concurrent.ConcurrentHashMap

data class RouteAttempt(
    val provider: ProviderProfile,
    val modelId: String,
    val reasoningEffort: ReasoningEffort?,
    val keyIndex: Int,
    val isFallback: Boolean,
) {
    val providerWithKey: ProviderProfile
        get() {
            val keys = provider.allApiKeys()
            val selected = keys.getOrNull(keyIndex) ?: return provider
            return provider.withActiveKey(selected)
        }
}

data class RouteSwitchEvent(
    val fromProviderName: String,
    val fromModelId: String,
    val toProviderName: String,
    val toModelId: String,
    val toKeyIndex: Int,
    val isKeyRotationOnly: Boolean,
    val httpCode: Int,
)

/**
 * Tracks temporary per-key cooldowns across multi-key provider profiles so rate-limited (429/503)
 * or unauthorized (401/403) keys are automatically rotated out until cooldown expires.
 */
class KeyRotationTracker(
    private val clock: () -> Long = System::currentTimeMillis,
    private val rateLimitCooldownMs: Long = DEFAULT_RATE_LIMIT_COOLDOWN_MS,
    private val authCooldownMs: Long = DEFAULT_AUTH_COOLDOWN_MS,
) {
    private val cooldownUntil = ConcurrentHashMap<String, Long>()

    fun orderedKeyIndices(provider: ProviderProfile): List<Int> {
        val keys = provider.allApiKeys()
        if (keys.size <= 1) return listOf(0)
        val now = clock()
        val healthy = mutableListOf<Int>()
        val cooling = mutableListOf<Pair<Int, Long>>()
        for (i in keys.indices) {
            val until = cooldownUntil[slotKey(provider.id, i)] ?: 0L
            if (until <= now) healthy += i else cooling += (i to until)
        }
        return healthy + cooling.sortedBy { it.second }.map { it.first }
    }

    fun isCoolingDown(providerId: String, keyIndex: Int): Boolean {
        val until = cooldownUntil[slotKey(providerId, keyIndex)] ?: return false
        return until > clock()
    }

    fun markFailed(providerId: String, keyIndex: Int, httpCode: Int) {
        val duration = when (httpCode) {
            401, 403 -> authCooldownMs
            else -> rateLimitCooldownMs
        }
        cooldownUntil[slotKey(providerId, keyIndex)] = clock() + duration
    }

    fun markHealthy(providerId: String, keyIndex: Int) {
        cooldownUntil.remove(slotKey(providerId, keyIndex))
    }

    fun reset() = cooldownUntil.clear()

    private fun slotKey(providerId: String, keyIndex: Int): String = "$providerId#$keyIndex"

    companion object {
        const val DEFAULT_RATE_LIMIT_COOLDOWN_MS = 60_000L
        const val DEFAULT_AUTH_COOLDOWN_MS = 10 * 60_000L
        val ROTATABLE_HTTP_CODES = setOf(401, 403, 429, 503)
    }
}

/**
 * Resilient streaming router supporting:
 * 1) Automatic multi-key rotation on the same provider (HTTP 401/403/429/503 before output starts)
 * 2) Seamless ordered failover across configured `fallbackChain` models when all keys on a provider fail
 */
class CompletionRouter(
    val tracker: KeyRotationTracker = KeyRotationTracker(),
) {
    fun planAttempts(
        primary: ProviderProfile,
        primaryModelId: String,
        primaryEffort: ReasoningEffort?,
        fallbackChain: List<ModelSelection>,
        resolveProvider: (String) -> ProviderProfile?,
    ): List<RouteAttempt> {
        val attempts = mutableListOf<RouteAttempt>()
        val seenTargets = HashSet<Pair<String, String>>()

        fun addTarget(provider: ProviderProfile, modelId: String, effort: ReasoningEffort?, isFallback: Boolean) {
            if (!seenTargets.add(provider.id to modelId)) return
            val indices = tracker.orderedKeyIndices(provider)
            for (idx in indices) {
                attempts += RouteAttempt(
                    provider = provider,
                    modelId = modelId,
                    reasoningEffort = effort,
                    keyIndex = idx,
                    isFallback = isFallback,
                )
            }
        }

        addTarget(primary, primaryModelId, primaryEffort, isFallback = false)
        for (entry in fallbackChain) {
            val profile = resolveProvider(entry.providerId) ?: continue
            addTarget(profile, entry.modelId, entry.reasoningEffort, isFallback = true)
        }
        return attempts
    }

    fun streamWithResilience(
        attempts: List<RouteAttempt>,
        openStream: (RouteAttempt) -> Flow<CompletionEvent>,
        onRouteSwitched: ((RouteSwitchEvent) -> Unit)? = null,
    ): Flow<CompletionEvent> = flow {
        require(attempts.isNotEmpty()) { "CompletionRouter requires at least one route attempt" }
        var lastError: Throwable? = null
        for (index in attempts.indices) {
            val attempt = attempts[index]
            var producedOutput = false
            try {
                openStream(attempt).collect { event ->
                    if (event is CompletionEvent.ContentDelta ||
                        event is CompletionEvent.ReasoningDelta ||
                        event is CompletionEvent.ToolCallDelta ||
                        event is CompletionEvent.ImageOutput
                    ) {
                        producedOutput = true
                    }
                    emit(event)
                }
                tracker.markHealthy(attempt.provider.id, attempt.keyIndex)
                return@flow
            } catch (e: ProviderException.Http) {
                val canSwitch = !producedOutput &&
                    e.code in KeyRotationTracker.ROTATABLE_HTTP_CODES &&
                    index < attempts.lastIndex
                if (!canSwitch) throw e
                tracker.markFailed(attempt.provider.id, attempt.keyIndex, e.code)
                val next = attempts[index + 1]
                onRouteSwitched?.invoke(
                    RouteSwitchEvent(
                        fromProviderName = attempt.provider.name,
                        fromModelId = attempt.modelId,
                        toProviderName = next.provider.name,
                        toModelId = next.modelId,
                        toKeyIndex = next.keyIndex,
                        isKeyRotationOnly = next.provider.id == attempt.provider.id && next.modelId == attempt.modelId,
                        httpCode = e.code,
                    ),
                )
                lastError = e
            }
        }
        throw lastError ?: IllegalStateException("All completion routes failed")
    }
}
