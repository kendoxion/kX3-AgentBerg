package com.kendoxion.kx3ag.data.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ProfileProgressTest {

    @Test
    fun `initial profile starts at level 1 bronze with zero progress`() {
        val status = ProfileProgress().status()
        assertEquals(1, status.level)
        assertEquals(DotaTier.BRONZE, status.tier)
        assertEquals(0L, status.totalRequests)
        assertEquals(0L, status.totalXp)
        assertEquals(0L, status.xpInCurrentLevel)
        assertEquals(500L, status.xpRequiredForNextLevel)
        assertEquals(0f, status.progressFraction, 0.0001f)
        assertFalse(status.isMaxLevel)
        assertEquals(DotaTier.SILVER, status.nextTier)
        assertEquals(5, status.levelsUntilNextTier)
    }

    @Test
    fun `each user request grants 500 xp and advances early levels rapidly`() {
        var progress = ProfileProgress()
        progress = progress.recordRequest()
        assertEquals(1L, progress.totalRequests)
        assertEquals(500L, progress.totalXp)
        assertEquals(2, progress.status().level)
        assertEquals(DotaTier.BRONZE, progress.status().tier)

        repeat(6) { progress = progress.recordRequest() }
        // 7 requests = 3,500 XP -> reaches Silver (Level 6)
        assertEquals(7L, progress.totalRequests)
        assertEquals(3_500L, progress.totalXp)
        assertEquals(6, progress.status().level)
        assertEquals(DotaTier.SILVER, progress.status().tier)
    }

    @Test
    fun `xp curve increases by 50 percent from tier 18 to 25 and by 75 percent from 25 to 30`() {
        // Early curve (1..17): 1.0x base
        assertEquals(DotaLevelCurve.baseXpForLevel(17), DotaLevelCurve.xpToNextLevel(17))

        // Platinum (18..24): +50% (1.50x)
        for (lvl in 18..24) {
            val expected = (DotaLevelCurve.baseXpForLevel(lvl) * 1.50).toLong()
            assertEquals("Level $lvl should apply +50% scaling", expected, DotaLevelCurve.xpToNextLevel(lvl))
        }

        // Master -> Grandmaster (25..29): +75% (1.75x)
        for (lvl in 25..29) {
            val expected = Math.round(DotaLevelCurve.baseXpForLevel(lvl) * 1.75)
            assertEquals("Level $lvl should apply +75% scaling", expected, DotaLevelCurve.xpToNextLevel(lvl))
        }
    }

    @Test
    fun `tier boundaries map accurately across all 30 levels`() {
        assertEquals(DotaTier.BRONZE, DotaTier.forLevel(1))
        assertEquals(DotaTier.BRONZE, DotaTier.forLevel(5))
        assertEquals(DotaTier.SILVER, DotaTier.forLevel(6))
        assertEquals(DotaTier.SILVER, DotaTier.forLevel(11))
        assertEquals(DotaTier.GOLD, DotaTier.forLevel(12))
        assertEquals(DotaTier.GOLD, DotaTier.forLevel(17))
        assertEquals(DotaTier.PLATINUM, DotaTier.forLevel(18))
        assertEquals(DotaTier.PLATINUM, DotaTier.forLevel(24))
        assertEquals(DotaTier.MASTER, DotaTier.forLevel(25))
        assertEquals(DotaTier.MASTER, DotaTier.forLevel(29))
        assertEquals(DotaTier.GRANDMASTER, DotaTier.forLevel(30))
    }

    @Test
    fun `reaching level 30 caps progress at 100 percent grandmaster while continuing to count requests`() {
        val xpFor30 = DotaLevelCurve.totalXpForLevel(30)
        val requestsNeeded = ((xpFor30 + DotaLevelCurve.XP_PER_REQUEST - 1) / DotaLevelCurve.XP_PER_REQUEST).toInt()
        var progress = ProfileProgress()
        repeat(requestsNeeded + 5) { progress = progress.recordRequest() }

        val status = progress.status()
        assertEquals(30, status.level)
        assertEquals(DotaTier.GRANDMASTER, status.tier)
        assertTrue(status.isMaxLevel)
        assertEquals(1f, status.progressFraction, 0.0001f)
        assertNull(status.nextTier)
        assertEquals(0, status.levelsUntilNextTier)
        assertEquals((requestsNeeded + 5).toLong(), status.totalRequests)
    }

    @Test
    fun `partial progress inside a level yields accurate progress fraction`() {
        // Level 1->2 needs 500, Level 2->3 needs 600. At 800 XP: Level 2, 300/600 = 0.5f
        val status = DotaLevelCurve.evaluate(totalRequests = 2L, totalXp = 800L)
        assertEquals(2, status.level)
        assertEquals(300L, status.xpInCurrentLevel)
        assertEquals(600L, status.xpRequiredForNextLevel)
        assertEquals(0.5f, status.progressFraction, 0.001f)
    }
}
