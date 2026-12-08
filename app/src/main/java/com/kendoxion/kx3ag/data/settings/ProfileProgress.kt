package com.kendoxion.kx3ag.data.settings

import kotlinx.serialization.Serializable
import kotlin.math.roundToLong

@Serializable
data class ProfileProgress(
    val totalRequests: Long = 0L,
    val totalXp: Long = 0L,
) {
    fun recordRequest(xpGain: Long = DotaLevelCurve.XP_PER_REQUEST): ProfileProgress = copy(
        totalRequests = (totalRequests + 1L).coerceAtLeast(0L),
        totalXp = (totalXp + xpGain.coerceAtLeast(0L)).coerceAtLeast(0L),
    )

    fun status(): ProfileStatus = DotaLevelCurve.evaluate(totalRequests, totalXp)
}

enum class DotaTier(
    val minLevel: Int,
    val maxLevel: Int,
    val accentHex: Long,
    val secondaryHex: Long,
) {
    BRONZE(minLevel = 1, maxLevel = 5, accentHex = 0xFFCD7F32, secondaryHex = 0xFFF0B27A),
    SILVER(minLevel = 6, maxLevel = 11, accentHex = 0xFF9ACBD0, secondaryHex = 0xFFD9F0F3),
    GOLD(minLevel = 12, maxLevel = 17, accentHex = 0xFFE8B923, secondaryHex = 0xFFFFE57F),
    PLATINUM(minLevel = 18, maxLevel = 24, accentHex = 0xFF5FA8FF, secondaryHex = 0xFFB3D8FF),
    MASTER(minLevel = 25, maxLevel = 29, accentHex = 0xFFB06BF5, secondaryHex = 0xFFFF6B6B),
    GRANDMASTER(minLevel = 30, maxLevel = 30, accentHex = 0xFFFF5A36, secondaryHex = 0xFFFFD166);

    companion object {
        fun forLevel(level: Int): DotaTier {
            val clamped = level.coerceIn(DotaLevelCurve.MIN_LEVEL, DotaLevelCurve.MAX_LEVEL)
            return entries.first { clamped in it.minLevel..it.maxLevel }
        }
    }
}

data class ProfileStatus(
    val level: Int,
    val tier: DotaTier,
    val totalRequests: Long,
    val totalXp: Long,
    val xpInCurrentLevel: Long,
    val xpRequiredForNextLevel: Long,
    val progressFraction: Float,
    val isMaxLevel: Boolean,
    val nextTier: DotaTier?,
    val levelsUntilNextTier: Int,
)

/**
 * Dota Plus-inspired hero progression (Levels 1..30) powered by user requests.
 *
 * - Every sent user request grants [XP_PER_REQUEST] (500 XP).
 * - Levels 1..17 -> 18 (Bronze, Silver, Gold): fast, generous early curve.
 * - Levels 18..24 -> 25 (Platinum): +50% XP requirement scaling (1.50x).
 * - Levels 25..29 -> 30 (Master -> Grandmaster): +75% XP requirement scaling (1.75x).
 */
object DotaLevelCurve {
    const val MIN_LEVEL = 1
    const val MAX_LEVEL = 30
    const val XP_PER_REQUEST = 500L

    private const val BASE_START_XP = 500L
    private const val BASE_STEP_XP = 100L
    private const val PLATINUM_MULTIPLIER = 1.50
    private const val MASTER_TO_GRANDMASTER_MULTIPLIER = 1.75

    fun baseXpForLevel(level: Int): Long {
        require(level in MIN_LEVEL until MAX_LEVEL) { "Level must be in $MIN_LEVEL..${MAX_LEVEL - 1}" }
        return BASE_START_XP + (level - 1).toLong() * BASE_STEP_XP
    }

    fun xpToNextLevel(level: Int): Long {
        if (level >= MAX_LEVEL) return 0L
        val clamped = level.coerceIn(MIN_LEVEL, MAX_LEVEL - 1)
        val base = baseXpForLevel(clamped)
        return when {
            clamped < 18 -> base
            clamped < 25 -> (base * PLATINUM_MULTIPLIER).roundToLong()
            else -> (base * MASTER_TO_GRANDMASTER_MULTIPLIER).roundToLong()
        }
    }

    fun totalXpForLevel(targetLevel: Int): Long {
        val clamped = targetLevel.coerceIn(MIN_LEVEL, MAX_LEVEL)
        var sum = 0L
        for (lvl in MIN_LEVEL until clamped) {
            sum += xpToNextLevel(lvl)
        }
        return sum
    }

    fun evaluate(totalRequests: Long, totalXp: Long): ProfileStatus {
        val safeRequests = totalRequests.coerceAtLeast(0L)
        val safeXp = totalXp.coerceAtLeast(0L)
        var level = MIN_LEVEL
        var remaining = safeXp
        while (level < MAX_LEVEL) {
            val needed = xpToNextLevel(level)
            if (remaining < needed) break
            remaining -= needed
            level++
        }
        val tier = DotaTier.forLevel(level)
        val isMax = level >= MAX_LEVEL
        val required = if (isMax) xpToNextLevel(MAX_LEVEL - 1) else xpToNextLevel(level)
        val xpInLevel = if (isMax) required else remaining
        val fraction = if (isMax || required <= 0L) 1f else (xpInLevel.toFloat() / required.toFloat()).coerceIn(0f, 1f)
        val nextTier = DotaTier.entries.getOrNull(tier.ordinal + 1)
        val levelsToNext = nextTier?.let { (it.minLevel - level).coerceAtLeast(0) } ?: 0
        return ProfileStatus(
            level = level,
            tier = tier,
            totalRequests = safeRequests,
            totalXp = safeXp,
            xpInCurrentLevel = xpInLevel,
            xpRequiredForNextLevel = required,
            progressFraction = fraction,
            isMaxLevel = isMax,
            nextTier = nextTier,
            levelsUntilNextTier = levelsToNext,
        )
    }
}
