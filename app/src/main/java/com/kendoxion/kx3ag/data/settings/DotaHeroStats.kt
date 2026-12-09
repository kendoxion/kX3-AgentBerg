package com.kendoxion.kx3ag.data.settings

import androidx.compose.runtime.Immutable
import kotlin.math.floor
import kotlin.math.roundToInt

enum class PrimaryAttribute { STRENGTH, AGILITY, INTELLIGENCE, UNIVERSAL }

@Immutable
data class DotaBaseHeroSpec(
    val primary: PrimaryAttribute,
    val baseStr: Double,
    val strGain: Double,
    val baseAgi: Double,
    val agiGain: Double,
    val baseInt: Double,
    val intGain: Double,
    val baseDamageAvg: Double,
    val baseArmor: Double,
    val baseMoveSpeed: Int,
    val baseHp: Int = 120,
    val baseHpRegen: Double = 0.25,
    val baseMana: Int = 75,
    val baseManaRegen: Double = 0.5,
    val baseMagicResPct: Double = 25.0,
)

@Immutable
data class ComputedHeroStats(
    val level: Int,
    val primary: PrimaryAttribute,
    val baseStr: Int,
    val bonusStr: Int,
    val baseAgi: Int,
    val bonusAgi: Int,
    val baseInt: Int,
    val bonusInt: Int,
    val maxHp: Int,
    val hpRegen: Double,
    val maxMana: Int,
    val manaRegen: Double,
    val attackDamage: Int,
    val bonusDamage: Int,
    val attackSpeed: Int,
    val armor: Double,
    val magicResPct: Int,
    val moveSpeed: Int,
    val shiftedPoints: Int,
    val signatureBuffActive: Boolean = false,
) {
    val totalStr: Int get() = (baseStr + bonusStr).coerceAtLeast(1)
    val totalAgi: Int get() = (baseAgi + bonusAgi).coerceAtLeast(1)
    val totalInt: Int get() = (baseInt + bonusInt).coerceAtLeast(1)
}

/**
 * Official Dota 2 Patch (7.41d–7.42a Liquipedia) hero attribute & derived stat engine
 * for all 5 built-in Special Heroes (Morphling, Anti-Mage, Phantom Lancer, Tinker, Terrorblade)
 * plus custom Invoker agents.
 */
object DotaHeroStats {
    private val ATTRIBUTE_BONUS_LEVELS = intArrayOf(17, 19, 21, 22, 23, 24, 26)

    val MORPHLING_SPEC = DotaBaseHeroSpec(
        primary = PrimaryAttribute.AGILITY,
        baseStr = 16.0, strGain = 2.8,
        baseAgi = 33.0, agiGain = 4.2,
        baseInt = 19.0, intGain = 2.0,
        baseDamageAvg = 16.0, baseArmor = -2.0, baseMoveSpeed = 285,
        baseHpRegen = 0.25, baseManaRegen = 0.5,
    )

    val ANTI_MAGE_SPEC = DotaBaseHeroSpec(
        primary = PrimaryAttribute.AGILITY,
        baseStr = 21.0, strGain = 1.6,
        baseAgi = 25.0, agiGain = 2.8,
        baseInt = 12.0, intGain = 1.8,
        baseDamageAvg = 31.0, baseArmor = 1.0, baseMoveSpeed = 315,
        baseHpRegen = 0.75, baseManaRegen = 0.0,
    )

    // Liquipedia Patch 7.42: STR 21 (+2.2), AGI 26 (+3.2), INT 21 (+1.8), Armor 4.33 total -> 0.0 base, MS 285
    val PHANTOM_LANCER_SPEC = DotaBaseHeroSpec(
        primary = PrimaryAttribute.AGILITY,
        baseStr = 21.0, strGain = 2.2,
        baseAgi = 26.0, agiGain = 3.2,
        baseInt = 21.0, intGain = 1.8,
        baseDamageAvg = 28.0, baseArmor = 0.0, baseMoveSpeed = 285,
        baseHpRegen = 1.5, baseManaRegen = 0.5,
    )

    // Liquipedia Patch 7.42: Primary INT, STR 20 (+2.3), AGI 17 (+1.4), INT 30 (+3.3), Base Armor 2, MS 305
    val TINKER_SPEC = DotaBaseHeroSpec(
        primary = PrimaryAttribute.INTELLIGENCE,
        baseStr = 20.0, strGain = 2.3,
        baseAgi = 17.0, agiGain = 1.4,
        baseInt = 30.0, intGain = 3.3,
        baseDamageAvg = 25.0, baseArmor = 2.0, baseMoveSpeed = 305,
        baseHpRegen = 0.25, baseManaRegen = 0.75,
    )

    // Liquipedia Patch 7.42: Primary AGI, STR 18 (+2.0), AGI 23 (+4.0), INT 19 (+1.6), Base Armor 6 (~9.83 Lv1), MS 315
    val TERRORBLADE_SPEC = DotaBaseHeroSpec(
        primary = PrimaryAttribute.AGILITY,
        baseStr = 18.0, strGain = 2.0,
        baseAgi = 23.0, agiGain = 4.0,
        baseInt = 19.0, intGain = 1.6,
        baseDamageAvg = 29.0, baseArmor = 6.0, baseMoveSpeed = 315,
        baseHpRegen = 1.5, baseManaRegen = 0.0,
    )

    val INVOKER_SPEC = DotaBaseHeroSpec(
        primary = PrimaryAttribute.UNIVERSAL,
        baseStr = 19.0, strGain = 2.4,
        baseAgi = 14.0, agiGain = 1.8,
        baseInt = 22.0, intGain = 4.0,
        baseDamageAvg = 15.0, baseArmor = 1.0, baseMoveSpeed = 285,
        baseHpRegen = 0.25, baseManaRegen = 0.5,
    )

    fun specFor(kind: SpecialHeroKind): DotaBaseHeroSpec = when (kind) {
        SpecialHeroKind.MORPHLING -> MORPHLING_SPEC
        SpecialHeroKind.ANTI_MAGE -> ANTI_MAGE_SPEC
        SpecialHeroKind.PHANTOM_LANCER -> PHANTOM_LANCER_SPEC
        SpecialHeroKind.TINKER -> TINKER_SPEC
        SpecialHeroKind.TERRORBLADE -> TERRORBLADE_SPEC
        SpecialHeroKind.NONE -> INVOKER_SPEC
    }

    fun defaultItemStatsFor(slotValue: String): InventoryItemStats = when {
        slotValue == AgentProfile.ITEM_ETHEREAL_BLADE -> InventoryItemStats(
            name = "Ethereal Blade",
            str = 25, agi = 25, intel = 25,
        )
        AgentProfile.isDivineRapierSlot(slotValue) -> InventoryItemStats(
            name = "Divine Rapier",
            damage = 350,
        )
        slotValue == AgentProfile.ITEM_DIFFUSAL_BLADE -> InventoryItemStats(
            name = "Diffusal Blade",
            agi = 15, intel = 10,
        )
        slotValue == AgentProfile.ITEM_BLINK_DAGGER -> InventoryItemStats(
            name = "Blink Dagger",
            moveSpeed = 25,
        )
        slotValue == AgentProfile.ITEM_EYE_OF_SKADI -> InventoryItemStats(
            name = "Eye of Skadi",
            str = 22, agi = 22, intel = 22, hp = 220, mana = 220,
        )
        slotValue == AgentProfile.ITEM_MANTA_STYLE -> InventoryItemStats(
            name = "Manta Style",
            str = 10, agi = 26, intel = 10, moveSpeed = 24,
        )
        else -> InventoryItemStats()
    }

    fun compute(
        agent: AgentProfile,
        level: Int,
        counterspellActive: Boolean = false,
        signatureAbilityActive: Boolean = counterspellActive,
    ): ComputedHeroStats {
        val clampedLevel = level.coerceIn(DotaLevelCurve.MIN_LEVEL, DotaLevelCurve.MAX_LEVEL)
        val spec = specFor(agent.specialKind)
        val levelsGained = clampedLevel - 1
        val attrBonusPoints = ATTRIBUTE_BONUS_LEVELS.count { clampedLevel >= it } * 2

        var baseStr = floor(spec.baseStr + levelsGained * spec.strGain).toInt() + attrBonusPoints
        var baseAgi = floor(spec.baseAgi + levelsGained * spec.agiGain).toInt() + attrBonusPoints
        val baseInt = floor(spec.baseInt + levelsGained * spec.intGain).toInt() + attrBonusPoints

        var shiftedPoints = 0
        if (agent.specialKind == SpecialHeroKind.MORPHLING) {
            val delta = (agent.morphlingAgility.coerceIn(0, 100) - 50) / 50.0
            if (delta > 0.0) {
                val shift = ((baseStr - 1) * delta).roundToInt().coerceIn(0, (baseStr - 1).coerceAtLeast(0))
                baseStr -= shift
                baseAgi += shift
                shiftedPoints = shift
            } else if (delta < 0.0) {
                val shift = ((baseAgi - 1) * (-delta)).roundToInt().coerceIn(0, (baseAgi - 1).coerceAtLeast(0))
                baseAgi -= shift
                baseStr += shift
                shiftedPoints = -shift
            }
        }

        var itemStr = 0
        var itemAgi = 0
        var itemInt = 0
        var itemDmg = 0
        var itemArmor = 0
        var itemHp = 0
        var itemMana = 0
        var itemMs = 0

        val slots = agent.resolvedInventorySlots()
        for (idx in 0 until AgentProfile.INVENTORY_SLOT_COUNT) {
            val stats = agent.resolvedSlotStats(idx, slots[idx])
            itemStr += stats.str
            itemAgi += stats.agi
            itemInt += stats.intel
            itemDmg += stats.damage
            itemArmor += stats.armor
            itemHp += stats.hp
            itemMana += stats.mana
            itemMs += stats.moveSpeed
        }

        // Active signature hero buffs (Terrorblade Metamorphosis, Phantom Lancer Rush, Tinker Rearm/Matrix)
        val metaBonusDmg = if (agent.specialKind == SpecialHeroKind.TERRORBLADE && signatureAbilityActive) 60 else 0
        val metaMsPenalty = if (agent.specialKind == SpecialHeroKind.TERRORBLADE && signatureAbilityActive) -25 else 0
        val plRushAgi = if (agent.specialKind == SpecialHeroKind.PHANTOM_LANCER && signatureAbilityActive) 36 else 0
        val tinkerMatrixManaRegen = if (agent.specialKind == SpecialHeroKind.TINKER && signatureAbilityActive) 4.5 else 0.0
        val tinkerMatrixMr = if (agent.specialKind == SpecialHeroKind.TINKER && signatureAbilityActive) 20.0 else 0.0

        val effectiveBonusAgi = itemAgi + plRushAgi
        val totalStr = (baseStr + itemStr).coerceAtLeast(1)
        val totalAgi = (baseAgi + effectiveBonusAgi).coerceAtLeast(1)
        val totalInt = (baseInt + itemInt).coerceAtLeast(1)

        val maxHp = (spec.baseHp + totalStr * HP_PER_STR + itemHp).coerceAtLeast(120)
        val hpRegen = (spec.baseHpRegen + totalStr * HP_REGEN_PER_STR).coerceAtLeast(0.1)
        val maxMana = (spec.baseMana + totalInt * MANA_PER_INT + itemMana).coerceAtLeast(75)
        val manaRegen = (spec.baseManaRegen + totalInt * MANA_REGEN_PER_INT + tinkerMatrixManaRegen).coerceAtLeast(0.1)

        val primaryBaseDamage = when (spec.primary) {
            PrimaryAttribute.STRENGTH -> baseStr.toDouble()
            PrimaryAttribute.AGILITY -> baseAgi.toDouble()
            PrimaryAttribute.INTELLIGENCE -> baseInt.toDouble()
            PrimaryAttribute.UNIVERSAL -> (baseStr + baseAgi + baseInt) * 0.7
        }
        val primaryItemDamage = when (spec.primary) {
            PrimaryAttribute.STRENGTH -> itemStr.toDouble()
            PrimaryAttribute.AGILITY -> effectiveBonusAgi.toDouble()
            PrimaryAttribute.INTELLIGENCE -> itemInt.toDouble()
            PrimaryAttribute.UNIVERSAL -> (itemStr + effectiveBonusAgi + itemInt) * 0.7
        }
        val baseAttackDamage = (spec.baseDamageAvg + primaryBaseDamage).roundToInt()
        val bonusDamage = (primaryItemDamage + itemDmg + metaBonusDmg).roundToInt()

        val armor = spec.baseArmor + (totalAgi / 6.0) + itemArmor
        val attackSpeed = 100 + totalAgi

        val heroMagicResBonus = when (agent.specialKind) {
            SpecialHeroKind.ANTI_MAGE -> {
                val passive = when {
                    clampedLevel >= 7 -> 40.0
                    clampedLevel >= 5 -> 32.0
                    clampedLevel >= 3 -> 24.0
                    else -> 16.0
                }
                passive + if (signatureAbilityActive) 15.0 else 0.0
            }
            SpecialHeroKind.TINKER -> tinkerMatrixMr
            else -> 0.0
        }
        val intMagicRes = (totalInt * 0.001).coerceIn(0.0, 0.5)
        val combinedMagicRes = 1.0 - (1.0 - spec.baseMagicResPct / 100.0) * (1.0 - intMagicRes) * (1.0 - heroMagicResBonus / 100.0)
        val magicResPct = (combinedMagicRes * 100.0).roundToInt().coerceIn(0, 99)

        val moveSpeed = (spec.baseMoveSpeed + itemMs + metaMsPenalty).coerceIn(100, 650)

        return ComputedHeroStats(
            level = clampedLevel,
            primary = spec.primary,
            baseStr = baseStr,
            bonusStr = itemStr,
            baseAgi = baseAgi,
            bonusAgi = effectiveBonusAgi,
            baseInt = baseInt,
            bonusInt = itemInt,
            maxHp = maxHp,
            hpRegen = hpRegen,
            maxMana = maxMana,
            manaRegen = manaRegen,
            attackDamage = baseAttackDamage,
            bonusDamage = bonusDamage,
            attackSpeed = attackSpeed,
            armor = armor,
            magicResPct = magicResPct,
            moveSpeed = moveSpeed,
            shiftedPoints = shiftedPoints,
            signatureBuffActive = signatureAbilityActive,
        )
    }

    private const val HP_PER_STR = 22
    private const val HP_REGEN_PER_STR = 0.1
    private const val MANA_PER_INT = 12
    private const val MANA_REGEN_PER_INT = 0.05
}
