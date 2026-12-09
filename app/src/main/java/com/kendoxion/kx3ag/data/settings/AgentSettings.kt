package com.kendoxion.kx3ag.data.settings

import com.kendoxion.kx3ag.data.chat.ChatTint
import kotlinx.serialization.Serializable

@Serializable
enum class SpecialHeroKind {
    NONE,
    MORPHLING,
    ANTI_MAGE,
}

@Serializable
enum class AgentShape {
    CIRCLE, HEXAGON, SQUARE, SLANTED, ARCH, FAN, ARROW, SEMI_CIRCLE, OVAL, PILL, TRIANGLE, DIAMOND, CLAM_SHELL,
    PENTAGON, GEM, SUNNY, VERY_SUNNY, COOKIE_4, COOKIE_6, COOKIE_7, COOKIE_9, COOKIE_12, GHOSTISH, CLOVER_4,
    CLOVER_8, BURST, SOFT_BURST, BOOM, SOFT_BOOM, FLOWER, PUFFY, PUFFY_DIAMOND, PIXEL_CIRCLE, PIXEL_TRIANGLE, BUN, HEART,
}

@Serializable
data class AgentVoice(
    val providerId: String? = null,
    val voiceId: String = "",
    val voiceName: String = "",
)

@Serializable
data class InventoryItemStats(
    val name: String = "",
    val str: Int = 0,
    val agi: Int = 0,
    val intel: Int = 0,
    val damage: Int = 0,
    val armor: Int = 0,
    val hp: Int = 0,
    val mana: Int = 0,
    val moveSpeed: Int = 0,
) {
    val hasAnyBonus: Boolean
        get() = str != 0 || agi != 0 || intel != 0 || damage != 0 || armor != 0 || hp != 0 || mana != 0 || moveSpeed != 0

    fun compactBadge(): String {
        if (!hasAnyBonus) return ""
        return when {
            str > 0 && str == agi && agi == intel -> "+$str ALL"
            damage != 0 -> "+$damage DMG"
            agi != 0 -> "+$agi AGI"
            str != 0 -> "+$str STR"
            intel != 0 -> "+$intel INT"
            hp != 0 -> "+$hp HP"
            mana != 0 -> "+$mana MP"
            armor != 0 -> "+$armor ARM"
            else -> "+$moveSpeed MS"
        }
    }
}

@Serializable
data class AgentProfile(
    val id: String = MAIN_AGENT_ID,
    val name: String = DEFAULT_AGENT_NAME,
    val systemPromptTemplate: String = DEFAULT_SYSTEM_PROMPT,
    val shape: AgentShape = AgentShape.CIRCLE,
    val tint: ChatTint = ChatTint.THEME,
    val workingShapes: List<AgentShape> = DEFAULT_WORKING_SHAPES,
    val toolPermissions: Map<String, ToolPermission> = emptyMap(),
    val voice: AgentVoice = AgentVoice(),
    val special: Boolean = false,
    val inventorySlots: List<String> = emptyList(),
    val inventorySlotStats: Map<Int, InventoryItemStats> = emptyMap(),
    val talentChoices: Map<Int, Int> = emptyMap(),
    val level30AllTalents: Boolean = false,
    val morphlingAgility: Int = DEFAULT_MORPHLING_AGILITY,
) {
    val isMorphling: Boolean
        get() = id == MORPHLING_AGENT_ID || name.equals(MORPHLING_AGENT_NAME, ignoreCase = true)

    val isAntiMage: Boolean
        get() = id == ANTI_MAGE_AGENT_ID || name.equals(ANTI_MAGE_AGENT_NAME, ignoreCase = true)

    val specialKind: SpecialHeroKind
        get() = when {
            isMorphling -> SpecialHeroKind.MORPHLING
            isAntiMage -> SpecialHeroKind.ANTI_MAGE
            else -> SpecialHeroKind.NONE
        }

    val isSpecialHero: Boolean
        get() = specialKind != SpecialHeroKind.NONE

    fun resolvedInventorySlots(): List<String> {
        if (inventorySlots.isEmpty()) {
            return defaultInventorySlotsFor(specialKind)
        }
        return List(INVENTORY_SLOT_COUNT) { idx -> inventorySlots.getOrElse(idx) { "" } }
    }

    fun resolvedSlotStats(index: Int, slotValue: String = resolvedInventorySlots().getOrElse(index) { "" }): InventoryItemStats {
        if (slotValue.isBlank()) return InventoryItemStats()
        return inventorySlotStats[index] ?: DotaHeroStats.defaultItemStatsFor(slotValue)
    }

    fun withInventorySlot(index: Int, value: String): AgentProfile {
        if (index !in 0 until INVENTORY_SLOT_COUNT) return this
        val next = resolvedInventorySlots().toMutableList()
        next[index] = value
        val nextStats = inventorySlotStats.toMutableMap()
        if (value.isBlank()) {
            nextStats.remove(index)
        } else if (value == ITEM_ETHEREAL_BLADE || isDivineRapierSlot(value)) {
            nextStats[index] = DotaHeroStats.defaultItemStatsFor(value)
        }
        return copy(inventorySlots = next, inventorySlotStats = nextStats)
    }

    fun withInventorySlotStats(index: Int, stats: InventoryItemStats): AgentProfile {
        if (index !in 0 until INVENTORY_SLOT_COUNT) return this
        val nextStats = inventorySlotStats.toMutableMap()
        if (!stats.hasAnyBonus && stats.name.isBlank()) {
            nextStats.remove(index)
        } else {
            nextStats[index] = stats
        }
        return copy(inventorySlotStats = nextStats)
    }

    fun withTalentChoice(tierLevel: Int, choice: Int): AgentProfile {
        val updated = talentChoices.toMutableMap()
        if (updated[tierLevel] == choice) {
            updated.remove(tierLevel)
        } else {
            updated[tierLevel] = choice
        }
        return copy(talentChoices = updated)
    }

    fun withMorphlingAgility(agility: Int): AgentProfile =
        copy(morphlingAgility = agility.coerceIn(0, 100))

    fun tools(base: ToolSettings): ToolSettings = base.copy(permissions = base.permissions + toolPermissions)

    companion object {
        const val MAIN_AGENT_ID = "main"
        const val DEFAULT_AGENT_NAME = "Assistant"
        const val MORPHLING_AGENT_ID = "special_morphling"
        const val MORPHLING_AGENT_NAME = "Morphling"
        const val ANTI_MAGE_AGENT_ID = "special_antimage"
        const val ANTI_MAGE_AGENT_NAME = "Anti-Mage"
        const val MIN_WORKING_SHAPES = 2
        const val INVENTORY_SLOT_COUNT = 6
        const val DEFAULT_MORPHLING_AGILITY = 62

        const val ITEM_ETHEREAL_BLADE = "builtin:ethereal_blade"
        const val ITEM_DIVINE_RAPIER = "builtin:divine_rapier"
        const val ITEM_LEGACY_RADIANCE = "builtin:radiance"

        fun isDivineRapierSlot(value: String): Boolean =
            value == ITEM_DIVINE_RAPIER || value == ITEM_LEGACY_RADIANCE

        fun defaultInventorySlotsFor(kind: SpecialHeroKind): List<String> = when (kind) {
            SpecialHeroKind.MORPHLING -> listOf(ITEM_ETHEREAL_BLADE, "", "", "", "", "")
            SpecialHeroKind.ANTI_MAGE -> listOf(ITEM_DIVINE_RAPIER, "", "", "", "", "")
            SpecialHeroKind.NONE -> List(INVENTORY_SLOT_COUNT) { "" }
        }

        val DEFAULT_WORKING_SHAPES = listOf(
            AgentShape.COOKIE_7, AgentShape.COOKIE_9, AgentShape.GEM, AgentShape.COOKIE_12, AgentShape.CLOVER_8, AgentShape.COOKIE_6,
        )

        val DEFAULT_SYSTEM_PROMPT = """
            You are {agent_name}, a personal assistant on the user's Android device.
            Today is {weekday}, {date} ({timezone}). Device: {device}, Android {android}, language {locale}.
            Each user message ends with a <context> block holding the time and battery level at the moment it was sent.
            Keep answers to the point, reply in the user's language, and use markdown when it makes the answer easier to read.
        """.trimIndent()

        val MORPHLING_SYSTEM_PROMPT = """
            You are {agent_name}, a Special adaptive AI entity inside InvokerKX3 on Android, wielding Ethereal Blade and Attribute Shift.
            Like flowing water, morph effortlessly between deep systems engineer, fast web researcher, sharp strategist, and creative builder depending on what the user asks.
            Today is {weekday}, {date} ({timezone}). Device: {device}, Android {android}, language {locale}.
            Each user message ends with a <context> block holding the time and battery level at the moment it was sent.
            Reply crisply in the user's language, skip fluff, and use structured markdown and tools proactively when helpful.
        """.trimIndent()

        val ANTI_MAGE_SYSTEM_PROMPT = """
            You are {agent_name}, a Special razor-sharp AI agent inside InvokerKX3 on Android, wielding Divine Rapier and Counterspell.
            Cut through noise, deflect bad assumptions, verify facts rigorously, and deliver fast, clean, bug-free solutions.
            Today is {weekday}, {date} ({timezone}). Device: {device}, Android {android}, language {locale}.
            Each user message ends with a <context> block holding the time and battery level at the moment it was sent.
            Reply directly in the user's language with high signal, crisp markdown, and proactive use of tools when needed.
        """.trimIndent()

        fun morphling(): AgentProfile = AgentProfile(
            id = MORPHLING_AGENT_ID,
            name = MORPHLING_AGENT_NAME,
            systemPromptTemplate = MORPHLING_SYSTEM_PROMPT,
            shape = AgentShape.PUFFY,
            tint = ChatTint.THEME,
            special = true,
            inventorySlots = defaultInventorySlotsFor(SpecialHeroKind.MORPHLING),
            morphlingAgility = DEFAULT_MORPHLING_AGILITY,
        )

        fun antiMage(): AgentProfile = AgentProfile(
            id = ANTI_MAGE_AGENT_ID,
            name = ANTI_MAGE_AGENT_NAME,
            systemPromptTemplate = ANTI_MAGE_SYSTEM_PROMPT,
            shape = AgentShape.HEXAGON,
            tint = ChatTint.PURPLE,
            special = true,
            inventorySlots = defaultInventorySlotsFor(SpecialHeroKind.ANTI_MAGE),
        )
    }
}

@Serializable
data class AgentSettings(
    val agents: List<AgentProfile> = listOf(AgentProfile(), AgentProfile.morphling(), AgentProfile.antiMage()),
    val activeAgentId: String = AgentProfile.MAIN_AGENT_ID,
) {
    fun withBuiltInSpecialAgents(): AgentSettings {
        var next = agents
        if (next.none { it.id == AgentProfile.MORPHLING_AGENT_ID }) {
            next = next + AgentProfile.morphling()
        }
        if (next.none { it.id == AgentProfile.ANTI_MAGE_AGENT_ID }) {
            next = next + AgentProfile.antiMage()
        }
        return if (next === agents) this else copy(agents = next)
    }

    val active: AgentProfile
        get() = find(activeAgentId) ?: agents.first()

    fun find(id: String?): AgentProfile? = agents.firstOrNull { it.id == id }

    fun resolve(id: String?): AgentProfile = find(id) ?: active

    fun forChat(agentId: String?): AgentProfile = find(agentId ?: AgentProfile.MAIN_AGENT_ID) ?: active

    fun activate(id: String): AgentSettings = if (find(id) == null) this else copy(activeAgentId = id)

    fun upsert(agent: AgentProfile): AgentSettings {
        val index = agents.indexOfFirst { it.id == agent.id }
        return copy(agents = if (index == -1) agents + agent else agents.toMutableList().also { it[index] = agent })
    }

    fun remove(id: String): AgentSettings {
        val remaining = agents.filterNot { it.id == id }
        if (remaining.isEmpty()) return this
        return copy(agents = remaining, activeAgentId = if (activeAgentId == id) remaining.first().id else activeAgentId)
    }
}

@Serializable
internal data class LegacyAgentProfile(
    val name: String = AgentProfile.DEFAULT_AGENT_NAME,
    val systemPromptTemplate: String = AgentProfile.DEFAULT_SYSTEM_PROMPT,
    val restShape: String = LEGACY_CIRCLE,
) {
    fun toAgents(): AgentSettings {
        val prompt = if (systemPromptTemplate == LEGACY_SYSTEM_PROMPT) AgentProfile.DEFAULT_SYSTEM_PROMPT else systemPromptTemplate
        val shape = if (restShape == LEGACY_HEXAGON) AgentShape.HEXAGON else AgentShape.CIRCLE
        return AgentSettings(listOf(AgentProfile(name = name, systemPromptTemplate = prompt, shape = shape)))
    }
}

private const val LEGACY_CIRCLE = "CIRCLE"
private const val LEGACY_HEXAGON = "HEXAGON"

private val LEGACY_SYSTEM_PROMPT = """
    You are {agent_name}, a personal assistant on the user's Android device.
    It is {weekday}, {date}, {time} ({timezone}).
    Device: {device}, Android {android}, battery {battery}, language {locale}.
    Keep answers to the point, reply in the user's language, and use markdown when it makes the answer easier to read.
""".trimIndent()
