package com.kendoxion.kx3ag.data.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AgentTalentsTest {
    @Test
    fun `withBuiltInSpecialAgents adds all 5 special Dota heroes without clobbering existing`() {
        val legacy = AgentSettings(agents = listOf(AgentProfile(id = "main", name = "Custom")))
        val upgraded = legacy.withBuiltInSpecialAgents()

        assertEquals(6, upgraded.agents.size)
        assertEquals("Custom", upgraded.find("main")?.name)
        val morph = upgraded.find(AgentProfile.MORPHLING_AGENT_ID)!!
        val am = upgraded.find(AgentProfile.ANTI_MAGE_AGENT_ID)!!
        val pl = upgraded.find(AgentProfile.PHANTOM_LANCER_AGENT_ID)!!
        val tinker = upgraded.find(AgentProfile.TINKER_AGENT_ID)!!
        val tb = upgraded.find(AgentProfile.TERRORBLADE_AGENT_ID)!!
        assertEquals(SpecialHeroKind.MORPHLING, morph.specialKind)
        assertEquals(SpecialHeroKind.ANTI_MAGE, am.specialKind)
        assertEquals(SpecialHeroKind.PHANTOM_LANCER, pl.specialKind)
        assertEquals(SpecialHeroKind.TINKER, tinker.specialKind)
        assertEquals(SpecialHeroKind.TERRORBLADE, tb.specialKind)
        assertEquals(AgentProfile.ITEM_ETHEREAL_BLADE, morph.resolvedInventorySlots()[0])
        assertEquals(AgentProfile.ITEM_DIVINE_RAPIER, am.resolvedInventorySlots()[0])
        assertEquals(AgentProfile.ITEM_DIFFUSAL_BLADE, pl.resolvedInventorySlots()[0])
        assertEquals(AgentProfile.ITEM_BLINK_DAGGER, tinker.resolvedInventorySlots()[0])
        assertEquals(AgentProfile.ITEM_EYE_OF_SKADI, tb.resolvedInventorySlots()[0])
        assertTrue(AgentProfile.isDivineRapierSlot(AgentProfile.ITEM_DIVINE_RAPIER))
        assertTrue(AgentProfile.isDivineRapierSlot(AgentProfile.ITEM_LEGACY_RADIANCE))
        assertEquals(6, morph.resolvedInventorySlots().size)
        assertEquals(6, pl.resolvedInventorySlots().size)
        assertEquals(6, tinker.resolvedInventorySlots().size)
        assertEquals(6, tb.resolvedInventorySlots().size)
        assertEquals(4, AgentTalents.treeFor(SpecialHeroKind.PHANTOM_LANCER).size)
        assertEquals(4, AgentTalents.treeFor(SpecialHeroKind.TINKER).size)
        assertEquals(4, AgentTalents.treeFor(SpecialHeroKind.TERRORBLADE).size)
    }

    @Test
    fun `clearing signature slot persists six empty slots without reverting`() {
        val am = AgentProfile.antiMage().withInventorySlot(0, "")
        assertEquals(6, am.inventorySlots.size)
        assertEquals("", am.resolvedInventorySlots()[0])

        val equipped = am.withInventorySlot(3, "/data/user/0/custom_item.png")
        assertEquals("/data/user/0/custom_item.png", equipped.resolvedInventorySlots()[3])
    }

    @Test
    fun `talents toggle left-right per tier and unlock all 8 at level 30`() {
        var am = AgentProfile.antiMage()
        assertTrue(AgentTalents.activeDirectives(am, profileLevel = 5).isEmpty())

        am = am.withTalentChoice(10, AgentTalents.CHOICE_LEFT)
            .withTalentChoice(15, AgentTalents.CHOICE_RIGHT)
        val picked = AgentTalents.activeDirectives(am, profileLevel = 15)
        assertEquals(2, picked.size)
        assertFalse(AgentTalents.isAllUnlocked(am, profileLevel = 29))

        // At Profile Lv. 30, all 8 branches unlock automatically
        assertTrue(AgentTalents.isAllUnlocked(am, profileLevel = 30))
        assertEquals(8, AgentTalents.activeDirectives(am, profileLevel = 30).size)

        // Manual Lv.30 override also unlocks all 8
        val manual30 = am.copy(level30AllTalents = true)
        assertEquals(8, AgentTalents.activeDirectives(manual30, profileLevel = 1).size)
    }

    @Test
    fun `morphling attribute shift influences directives at extremes`() {
        val agile = AgentProfile.morphling().withMorphlingAgility(85)
        val strong = AgentProfile.morphling().withMorphlingAgility(15)
        assertTrue(AgentTalents.activeDirectives(agile, 1).any { it.contains("Agility") })
        assertTrue(AgentTalents.activeDirectives(strong, 1).any { it.contains("Strength") })
    }
}
