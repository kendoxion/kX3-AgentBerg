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

    private val PHANTOM_LANCER_TREE = listOf(
        TalentTier(
            level = 10,
            left = TalentOption("Spirit Lance: Fast Probe", "Spirit Lance: Быстрый скан", "Probe assumptions and edge cases quickly before finalizing."),
            right = TalentOption("Phantom Rush: Velocity", "Phantom Rush: Рывок", "Accelerate straight to actionable code and verification."),
        ),
        TalentTier(
            level = 15,
            left = TalentOption("Doppelganger: Multi-Plan", "Doppelganger: 2 варианта", "Compare two clean architectural options briefly when trade-offs exist."),
            right = TalentOption("Diffusal Burn: Precision", "Diffusal: Точность", "Strip redundant abstractions and bloat aggressively."),
        ),
        TalentTier(
            level = 20,
            left = TalentOption("Juxtapose Parallelism", "Juxtapose: Параллелизм", "Break multi-file work into clean independent slices."),
            right = TalentOption("Illusion Guard: Tests", "Иллюзии: Тест-защита", "Add targeted unit tests covering every edge case touched."),
        ),
        TalentTier(
            level = 25,
            left = TalentOption("Phantom Crit Mastery", "Крит Phantom Lancer", "Deliver zero-defect, production-hardened solutions."),
            right = TalentOption("Doppelganger -2s Reset", "Doppelganger: Рефактор", "Refactor messy state cleanly without breaking compatibility."),
        ),
    )

    private val TINKER_TREE = listOf(
        TalentTier(
            level = 10,
            left = TalentOption("Laser: Sharp Specs", "Laser: Точный фокус", "Keep technical specifications exact with concrete numbers and paths."),
            right = TalentOption("Defense Matrix: Guard", "Defense Matrix: Защита", "Guard against nullability, timeouts, and security bugs by default."),
        ),
        TalentTier(
            level = 15,
            left = TalentOption("March of Automation", "March: Автоматизация", "Automate repetitive checks, scripts, and build pipelines."),
            right = TalentOption("Keen Blink Mobility", "Blink: Быстрая навигация", "Jump straight to the exact root file and line number."),
        ),
        TalentTier(
            level = 20,
            left = TalentOption("Rearm Overdrive", "Rearm: Перезарядка", "Iterate verify → fix → re-verify until every check is green."),
            right = TalentOption("Shiva Performance Scan", "Shiva: Профилирование", "Hunt down allocations, recompositions, and latency bottlenecks."),
        ),
        TalentTier(
            level = 25,
            left = TalentOption("Matrix Full Immunity", "Полная отказоустойчивость", "Ensure graceful error recovery, retries, and fallbacks everywhere."),
            right = TalentOption("0.5s Rearm Execution", "Молниеносный Rearm", "Deliver compact, high-throughput engineering changes with zero waste."),
        ),
    )

    private val TERRORBLADE_TREE = listOf(
        TalentTier(
            level = 10,
            left = TalentOption("Reflection: Code Mirror", "Reflection: Зеркало кода", "Mirror existing codebase conventions and patterns strictly."),
            right = TalentOption("Conjure Blueprint", "Conjure: Архитектура", "Design clean modular boundaries before writing implementation."),
        ),
        TalentTier(
            level = 15,
            left = TalentOption("Metamorphosis Power", "Metamorphosis: Мощь", "Execute ambitious end-to-end redesigns without half-measures."),
            right = TalentOption("Skadi Cold Discipline", "Skadi: Дисциплина", "Keep layouts crisp, legible, and high-contrast under real constraints."),
        ),
        TalentTier(
            level = 20,
            left = TalentOption("Demon Edge Optimization", "Оптимизация Demon Edge", "Optimize startup, memory footprint, and rendering smoothness."),
            right = TalentOption("Sunder Legacy Debt", "Sunder: Удаление долга", "Eliminate dead code and conflicting legacy workarounds cleanly."),
        ),
        TalentTier(
            level = 25,
            left = TalentOption("Permanent Metamorphosis", "Вечный Metamorphosis", "Operate at senior staff-engineer caliber across frontend and backend."),
            right = TalentOption("Sunder -30s Recovery", "Sunder: Восстановление", "Diagnose crashes and regressions down to exact root causes."),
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
        SpecialHeroKind.PHANTOM_LANCER -> PHANTOM_LANCER_TREE
        SpecialHeroKind.TINKER -> TINKER_TREE
        SpecialHeroKind.TERRORBLADE -> TERRORBLADE_TREE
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
