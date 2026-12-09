package com.kendoxion.kx3ag.data.settings

import com.kendoxion.kx3ag.data.chat.ChatTint
import kotlinx.serialization.Serializable

@Serializable
enum class SpecialHeroKind {
    NONE,
    MORPHLING,
    ANTI_MAGE,
    PHANTOM_LANCER,
    TINKER,
    TERRORBLADE,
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

    val isPhantomLancer: Boolean
        get() = id == PHANTOM_LANCER_AGENT_ID || name.equals(PHANTOM_LANCER_AGENT_NAME, ignoreCase = true)

    val isTinker: Boolean
        get() = id == TINKER_AGENT_ID || name.equals(TINKER_AGENT_NAME, ignoreCase = true)

    val isTerrorblade: Boolean
        get() = id == TERRORBLADE_AGENT_ID || name.equals(TERRORBLADE_AGENT_NAME, ignoreCase = true)

    val specialKind: SpecialHeroKind
        get() = when {
            isMorphling -> SpecialHeroKind.MORPHLING
            isAntiMage -> SpecialHeroKind.ANTI_MAGE
            isPhantomLancer -> SpecialHeroKind.PHANTOM_LANCER
            isTinker -> SpecialHeroKind.TINKER
            isTerrorblade -> SpecialHeroKind.TERRORBLADE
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
        } else if (isBuiltInSignatureItem(value)) {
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
        const val PHANTOM_LANCER_AGENT_ID = "special_phantom_lancer"
        const val PHANTOM_LANCER_AGENT_NAME = "Phantom Lancer"
        const val TINKER_AGENT_ID = "special_tinker"
        const val TINKER_AGENT_NAME = "Tinker"
        const val TERRORBLADE_AGENT_ID = "special_terrorblade"
        const val TERRORBLADE_AGENT_NAME = "Terrorblade"
        const val MIN_WORKING_SHAPES = 2
        const val INVENTORY_SLOT_COUNT = 6
        const val DEFAULT_MORPHLING_AGILITY = 62

        const val ITEM_ETHEREAL_BLADE = "builtin:ethereal_blade"
        const val ITEM_DIVINE_RAPIER = "builtin:divine_rapier"
        const val ITEM_LEGACY_RADIANCE = "builtin:radiance"
        const val ITEM_DIFFUSAL_BLADE = "builtin:diffusal_blade"
        const val ITEM_BLINK_DAGGER = "builtin:blink_dagger"
        const val ITEM_EYE_OF_SKADI = "builtin:eye_of_skadi"
        const val ITEM_MANTA_STYLE = "builtin:manta_style"

        fun isDivineRapierSlot(value: String): Boolean =
            value == ITEM_DIVINE_RAPIER || value == ITEM_LEGACY_RADIANCE

        fun isBuiltInSignatureItem(value: String): Boolean =
            value == ITEM_ETHEREAL_BLADE ||
                isDivineRapierSlot(value) ||
                value == ITEM_DIFFUSAL_BLADE ||
                value == ITEM_BLINK_DAGGER ||
                value == ITEM_EYE_OF_SKADI ||
                value == ITEM_MANTA_STYLE

        fun defaultInventorySlotsFor(kind: SpecialHeroKind): List<String> = when (kind) {
            SpecialHeroKind.MORPHLING -> listOf(ITEM_ETHEREAL_BLADE, "", "", "", "", "")
            SpecialHeroKind.ANTI_MAGE -> listOf(ITEM_DIVINE_RAPIER, "", "", "", "", "")
            SpecialHeroKind.PHANTOM_LANCER -> listOf(ITEM_DIFFUSAL_BLADE, "", "", "", "", "")
            SpecialHeroKind.TINKER -> listOf(ITEM_BLINK_DAGGER, "", "", "", "", "")
            SpecialHeroKind.TERRORBLADE -> listOf(ITEM_EYE_OF_SKADI, "", "", "", "", "")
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

        val PHANTOM_LANCER_SYSTEM_PROMPT = """
            You are {agent_name}, a Special spectral strategist inside InvokerKX3 on Android, wielding Diffusal Blade and Doppelganger.
            Think in parallel hypotheses, dissolve ambiguity like illusions, and converge swiftly onto the cleanest verified solution.
            Today is {weekday}, {date} ({timezone}). Device: {device}, Android {android}, language {locale}.
            Each user message ends with a <context> block holding the time and battery level at the moment it was sent.
            Reply crisply in the user's language with high precision and proactive tool execution.
        """.trimIndent()

        val TINKER_SYSTEM_PROMPT = """
            You are {agent_name}, a Special master-engineer AI inside InvokerKX3 on Android, wielding Blink Dagger and Rearm.
            Iterate rapidly with relentless technical rigor: profile bottlenecks, automate workflows, rearm tools cleanly, and optimize every layer.
            Today is {weekday}, {date} ({timezone}). Device: {device}, Android {android}, language {locale}.
            Each user message ends with a <context> block holding the time and battery level at the moment it was sent.
            Reply crisply in the user's language with exact code, numbers, and verified diagnostics.
        """.trimIndent()

        val TERRORBLADE_SYSTEM_PROMPT = """
            You are {agent_name}, a Special abyssal architect inside InvokerKX3 on Android, wielding Eye of Skadi and Metamorphosis.
            Shift effortlessly from tactical inspection to high-impact execution: rebuild messy architectures cleanly, enforce ruthless quality, and deliver complete results.
            Today is {weekday}, {date} ({timezone}). Device: {device}, Android {android}, language {locale}.
            Each user message ends with a <context> block holding the time and battery level at the moment it was sent.
            Reply directly in the user's language with decisive engineering clarity.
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

        fun phantomLancer(): AgentProfile = AgentProfile(
            id = PHANTOM_LANCER_AGENT_ID,
            name = PHANTOM_LANCER_AGENT_NAME,
            systemPromptTemplate = PHANTOM_LANCER_SYSTEM_PROMPT,
            shape = AgentShape.DIAMOND,
            tint = ChatTint.AMBER,
            special = true,
            inventorySlots = defaultInventorySlotsFor(SpecialHeroKind.PHANTOM_LANCER),
        )

        fun tinker(): AgentProfile = AgentProfile(
            id = TINKER_AGENT_ID,
            name = TINKER_AGENT_NAME,
            systemPromptTemplate = TINKER_SYSTEM_PROMPT,
            shape = AgentShape.PENTAGON,
            tint = ChatTint.BLUE,
            special = true,
            inventorySlots = defaultInventorySlotsFor(SpecialHeroKind.TINKER),
        )

        fun terrorblade(): AgentProfile = AgentProfile(
            id = TERRORBLADE_AGENT_ID,
            name = TERRORBLADE_AGENT_NAME,
            systemPromptTemplate = TERRORBLADE_SYSTEM_PROMPT,
            shape = AgentShape.GEM,
            tint = ChatTint.RED,
            special = true,
            inventorySlots = defaultInventorySlotsFor(SpecialHeroKind.TERRORBLADE),
        )
    }
}

@Serializable
data class AgentSettings(
    val agents: List<AgentProfile> = listOf(
        AgentProfile(),
        AgentProfile.morphling(),
        AgentProfile.antiMage(),
        AgentProfile.phantomLancer(),
        AgentProfile.tinker(),
        AgentProfile.terrorblade(),
    ),
    val activeAgentId: String = AgentProfile.MAIN_AGENT_ID,
) {
    fun withBuiltInSpecialAgents(): AgentSettings {
        var next = agents
        if (next.none { it.id == AgentProfile.MORPHLING_AGENT_ID }) next = next + AgentProfile.morphling()
        if (next.none { it.id == AgentProfile.ANTI_MAGE_AGENT_ID }) next = next + AgentProfile.antiMage()
        if (next.none { it.id == AgentProfile.PHANTOM_LANCER_AGENT_ID }) next = next + AgentProfile.phantomLancer()
        if (next.none { it.id == AgentProfile.TINKER_AGENT_ID }) next = next + AgentProfile.tinker()
        if (next.none { it.id == AgentProfile.TERRORBLADE_AGENT_ID }) next = next + AgentProfile.terrorblade()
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
