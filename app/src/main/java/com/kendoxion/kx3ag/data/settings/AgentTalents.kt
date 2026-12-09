package com.kendoxion.kx3ag.data.settings

data class TalentOption(
    val titleEn: String,
    val titleRu: String,
    val directive: String,
)

data class TalentTier(
    val level: Int,
    val left: TalentOption,
    val right: TalentOption,
)

object AgentTalents {
    const val GRANDMASTER_LEVEL = 30
    const val CHOICE_LEFT = 0
    const val CHOICE_RIGHT = 1

    private val MORPHLING_TREE = listOf(
        TalentTier(
            level = 10,
            left = TalentOption(
                titleEn = "+25% Waveform Speed",
                titleRu = "+25% Скорость Waveform",
                directive = "Favor crisp, high-velocity direct answers with minimal preamble.",
            ),
            right = TalentOption(
                titleEn = "+20% Adaptive Precision",
                titleRu = "+20% Точность Adaptive Strike",
                directive = "Double-check edge cases, numbers, and logic before concluding.",
            ),
        ),
        TalentTier(
            level = 15,
            left = TalentOption(
                titleEn = "Agile Shift: Clean Code",
                titleRu = "Перекачка Ловкости: Чистый код",
                directive = "Prioritize idiomatic, production-ready code and minimal diffs.",
            ),
            right = TalentOption(
                titleEn = "Strength Shift: Architecture",
                titleRu = "Перекачка Силы: Архитектура",
                directive = "Prioritize resilient system design, error handling, and scalability.",
            ),
        ),
        TalentTier(
            level = 20,
            left = TalentOption(
                titleEn = "Ethereal Blade Burst",
                titleRu = "Взрыв Ethereal Blade",
                directive = "Deliver high-impact structured summaries, tables, and actionable steps.",
            ),
            right = TalentOption(
                titleEn = "Liquid Memory Flow",
                titleRu = "Поток памяти Morphling",
                directive = "Connect details across the whole conversation seamlessly.",
            ),
        ),
        TalentTier(
            level = 25,
            left = TalentOption(
                titleEn = "Morph Replicate",
                titleRu = "Morph Replicate (Мастер ролей)",
                directive = "Adapt specialist tone and methodology dynamically to the user's domain.",
            ),
            right = TalentOption(
                titleEn = "2× Waveform Parallelism",
                titleRu = "2× Параллелизм Waveform",
                directive = "Synthesize multiple perspectives and compare trade-offs cleanly.",
            ),
        ),
    )

    private val ANTI_MAGE_TREE = listOf(
        TalentTier(
            level = 10,
            left = TalentOption(
                titleEn = "Blink -1.5s Velocity",
                titleRu = "Blink: Мгновенный ответ",
                directive = "Jump straight to the solution with zero filler or repetition.",
            ),
            right = TalentOption(
                titleEn = "Mana Break: Fluff Purge",
                titleRu = "Mana Break: Без воды",
                directive = "Eliminate vague generalizations and provide concrete specifics.",
            ),
        ),
        TalentTier(
            level = 15,
            left = TalentOption(
                titleEn = "Counterspell Shield",
                titleRu = "Щит Counterspell",
                directive = "Actively verify assumptions, flag contradictions, and reject weak reasoning.",
            ),
            right = TalentOption(
                titleEn = "Divine Rapier Edge",
                titleRu = "Клинок Divine Rapier",
                directive = "Spot hidden performance bottlenecks, leaks, and silent bugs with surgical precision.",
            ),
        ),
        TalentTier(
            level = 20,
            left = TalentOption(
                titleEn = "Spell Shield: Hardening",
                titleRu = "Spell Shield: Безопасность",
                directive = "Harden security, input validation, and fault tolerance by default.",
            ),
            right = TalentOption(
                titleEn = "Blink Fragment: Refactor",
                titleRu = "Blink Fragment: Рефакторинг",
                directive = "Break complex logic into small, testable, crystal-clear modules.",
            ),
        ),
        TalentTier(
            level = 25,
            left = TalentOption(
                titleEn = "Mana Void Finisher",
                titleRu = "Mana Void: Корень бага",
                directive = "Hunt down exact root causes instead of patching surface symptoms.",
            ),
            right = TalentOption(
                titleEn = "Counterspell Ally Review",
                titleRu = "Counterspell: Senior-ревью",
                directive = "Explain trade-offs with concise senior-engineer clarity.",
            ),
        ),
    )

    private val GENERIC_TREE = listOf(
        TalentTier(
            level = 10,
            left = TalentOption("Fast & Concise", "Быстро и кратко", "Keep responses compact and direct."),
            right = TalentOption("Deep Reasoning", "Глубокий анализ", "Reason carefully step-by-step on hard problems."),
        ),
        TalentTier(
            level = 15,
            left = TalentOption("Code Mastery", "Мастер кода", "Focus on clean, runnable, well-typed code."),
            right = TalentOption("Research Analyst", "Аналитик-исследователь", "Provide verified structured comparisons and takeaways."),
        ),
        TalentTier(
            level = 20,
            left = TalentOption("Structured Markdown", "Чёткий Markdown", "Use clear headings, lists, and code blocks."),
            right = TalentOption("Creative Builder", "Креативный подход", "Offer bold, practical alternatives and enhancements."),
        ),
        TalentTier(
            level = 25,
            left = TalentOption("Proactive Tools", "Активные инструменты", "Use available tools proactively when they improve accuracy."),
            right = TalentOption("Strict Verification", "Строгая проверка", "Verify claims, edge cases, and constraints carefully."),
        ),
    )

    fun treeFor(kind: SpecialHeroKind): List<TalentTier> = when (kind) {
        SpecialHeroKind.MORPHLING -> MORPHLING_TREE
        SpecialHeroKind.ANTI_MAGE -> ANTI_MAGE_TREE
        SpecialHeroKind.NONE -> GENERIC_TREE
    }

    fun isAllUnlocked(agent: AgentProfile, profileLevel: Int): Boolean =
        agent.level30AllTalents || profileLevel >= GRANDMASTER_LEVEL

    fun activeDirectives(agent: AgentProfile, profileLevel: Int = 1): List<String> {
        val tree = treeFor(agent.specialKind)
        val allUnlocked = isAllUnlocked(agent, profileLevel)
        val directives = mutableListOf<String>()
        for (tier in tree) {
            if (allUnlocked) {
                directives += tier.left.directive
                directives += tier.right.directive
            } else {
                when (agent.talentChoices[tier.level]) {
                    CHOICE_LEFT -> directives += tier.left.directive
                    CHOICE_RIGHT -> directives += tier.right.directive
                }
            }
        }
        if (agent.specialKind == SpecialHeroKind.MORPHLING) {
            when {
                agent.morphlingAgility >= 70 -> directives += "Morphling Attribute Shift is tuned toward Agility (${agent.morphlingAgility}%): emphasize speed, agility, and crisp execution."
                agent.morphlingAgility <= 30 -> directives += "Morphling Attribute Shift is tuned toward Strength (${100 - agent.morphlingAgility}%): emphasize thoroughness, defensive architecture, and reliability."
            }
        }
        return directives
    }
}
