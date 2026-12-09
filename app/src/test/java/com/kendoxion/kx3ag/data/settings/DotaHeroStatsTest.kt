package com.kendoxion.kx3ag.data.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DotaHeroStatsTest {
    @Test
    fun `official Liquipedia Dota 2 level scaling increases HP, Mana, Armor, and Attributes from Lv 1 to Lv 30`() {
        val am = AgentProfile.antiMage().withInventorySlot(0, "") // naked hero check
        val lv1 = DotaHeroStats.compute(am, level = 1)
        val lv30 = DotaHeroStats.compute(am, level = 30)

        assertEquals(21, lv1.totalStr)
        assertEquals(25, lv1.totalAgi)
        assertEquals(12, lv1.totalInt)
        assertEquals(120 + 21 * 22, lv1.maxHp) // 582
        assertEquals(75 + 12 * 12, lv1.maxMana) // 219
        assertEquals(315, lv1.moveSpeed)

        // Lv 30 includes 29 levels of growth + 7 attribute bonus levels (+14 all)
        assertTrue(lv30.totalStr > lv1.totalStr + 50)
        assertTrue(lv30.totalAgi > lv1.totalAgi + 80)
        assertTrue(lv30.maxHp > lv1.maxHp + 1100)
        assertTrue(lv30.maxMana > lv1.maxMana + 700)
        assertTrue(lv30.armor > lv1.armor + 12.0)
    }

    @Test
    fun `morphling live attribute shift trades HP for Damage and Armor cleanly`() {
        val baseMorph = AgentProfile.morphling().withInventorySlot(0, "")
        val neutral = DotaHeroStats.compute(baseMorph.withMorphlingAgility(50), level = 15)
        val fullAgi = DotaHeroStats.compute(baseMorph.withMorphlingAgility(95), level = 15)
        val fullStr = DotaHeroStats.compute(baseMorph.withMorphlingAgility(5), level = 15)

        assertTrue(fullStr.maxHp > neutral.maxHp + 500)
        assertTrue(fullStr.hpRegen > neutral.hpRegen + 2.0)
        assertTrue(fullAgi.totalAgi > neutral.totalAgi + 20)
        assertTrue(fullAgi.attackDamage > neutral.attackDamage + 20)
        assertTrue(fullAgi.armor > neutral.armor + 3.0)
        assertTrue(fullAgi.maxHp < neutral.maxHp)
    }

    @Test
    fun `custom editable 6-slot item attributes sum dynamically into hero HUD stats`() {
        val nakedAm = AgentProfile.antiMage().withInventorySlot(0, "")
        val before = DotaHeroStats.compute(nakedAm, level = 10)

        val equippedAm = nakedAm
            .withInventorySlot(0, AgentProfile.ITEM_DIVINE_RAPIER) // +350 DMG
            .withInventorySlot(1, "/data/user/0/custom_skadi.png")
            .withInventorySlotStats(
                1,
                InventoryItemStats(name = "Custom Skadi", str = 25, agi = 25, intel = 25, hp = 250, mana = 250, armor = 5, moveSpeed = 30),
            )

        val after = DotaHeroStats.compute(equippedAm, level = 10)
        assertEquals(before.totalStr + 25, after.totalStr)
        assertEquals(before.totalAgi + 25, after.totalAgi)
        assertEquals(before.totalInt + 25, after.totalInt)
        assertEquals(before.maxHp + 25 * 22 + 250, after.maxHp)
        assertEquals(before.maxMana + 25 * 12 + 250, after.maxMana)
        assertEquals(350 + 25, after.bonusDamage)
        assertEquals(before.moveSpeed + 30, after.moveSpeed)
        assertTrue(after.armor > before.armor + 8.5)
    }

    @Test
    fun `anti-mage counterspell toggle boosts magic resistance`() {
        val am = AgentProfile.antiMage()
        val off = DotaHeroStats.compute(am, level = 12, counterspellActive = false)
        val on = DotaHeroStats.compute(am, level = 12, counterspellActive = true)
        assertTrue(off.magicResPct >= 50)
        assertTrue(on.magicResPct > off.magicResPct)
    }
}
