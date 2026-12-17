package com.kendoxion.kx3ag.conversation

import com.kendoxion.kx3ag.tools.SecretRedactor
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import java.io.File

@Serializable
enum class GoalStatus { RUNNING, PAUSED, DONE, BLOCKED, STOPPED }

@Serializable
enum class GoalVerdict { DONE, CONTINUE, BLOCKED }

@Serializable
data class GoalJudgment(
    val verdict: GoalVerdict,
    val reason: String = "",
    val completedMilestones: List<String> = emptyList(),
)

@Serializable
data class GoalState(
    val chatId: String,
    val goal: String,
    val maxTurns: Int = GoalLoop.DEFAULT_MAX_TURNS,
    val currentTurn: Int = 0,
    val verifyCommand: String = "",
    val milestones: List<String> = emptyList(),
    val completedMilestones: List<String> = emptyList(),
    val keepImproving: Boolean = false,
    val status: GoalStatus = GoalStatus.RUNNING,
    val lastVerdict: GoalVerdict? = null,
    val lastReason: String = "",
    val lastVerifyExitCode: Int? = null,
    val lastVerifyOutput: String = "",
    val updatedAt: Long = 0L,
) {
    val isActive: Boolean get() = status == GoalStatus.RUNNING
    val isResumable: Boolean get() = status == GoalStatus.PAUSED || status == GoalStatus.BLOCKED
    val completedCount: Int get() = if (milestones.isEmpty()) completedMilestones.size else completedMilestones.count { done ->
        milestones.any { it.equals(done, ignoreCase = true) || done.contains(it, ignoreCase = true) || it.contains(done, ignoreCase = true) }
    }.coerceAtMost(milestones.size)
}

/**
 * Pure-Kotlin state machine and judge parser for InvokerKX3's autonomous `/goal` loop.
 * Coordinates multi-turn goal execution, optional shell verification gates, milestone tracking,
 * max-turn bounds (1..25), keepImproving mode, and Pause/Resume lifecycle transitions.
 */
object GoalLoop {
    const val MIN_TURNS = 1
    const val MAX_TURNS = 25
    const val DEFAULT_MAX_TURNS = 8
    private const val RESUME_EXTRA_TURNS = 4
    private const val VERIFY_SNIPPET_CHARS = 1_200

    private val VERDICT_TAG_REGEX = Regex(
        """\[?\bGOAL_VERDICT\s*:\s*(DONE|CONTINUE|BLOCKED)(?:\s*\|\s*([^\r\n\]]+))?\]?""",
        RegexOption.IGNORE_CASE,
    )
    private val CHECKED_ITEM_REGEX = Regex("""^\s*[-*]\s*\[[xX]]\s+(.+)$""", RegexOption.MULTILINE)
    private val UNCHECKED_ITEM_REGEX = Regex("""^\s*[-*]\s*\[\s]\s+(.+)$""", RegexOption.MULTILINE)

    fun start(
        chatId: String,
        goal: String,
        maxTurns: Int = DEFAULT_MAX_TURNS,
        verifyCommand: String = "",
        milestones: List<String> = emptyList(),
        keepImproving: Boolean = false,
        now: Long = System.currentTimeMillis(),
    ): GoalState {
        val cleanMilestones = milestones.map(String::trim).filter(String::isNotEmpty).distinct()
        return GoalState(
            chatId = chatId,
            goal = goal.trim(),
            maxTurns = maxTurns.coerceIn(MIN_TURNS, MAX_TURNS),
            currentTurn = 0,
            verifyCommand = verifyCommand.trim(),
            milestones = cleanMilestones,
            completedMilestones = emptyList(),
            keepImproving = keepImproving,
            status = GoalStatus.RUNNING,
            lastVerdict = null,
            lastReason = "",
            lastVerifyExitCode = null,
            lastVerifyOutput = "",
            updatedAt = now,
        )
    }

    fun pause(state: GoalState, now: Long = System.currentTimeMillis()): GoalState =
        if (state.status == GoalStatus.RUNNING) state.copy(status = GoalStatus.PAUSED, updatedAt = now) else state

    fun resume(state: GoalState, now: Long = System.currentTimeMillis()): GoalState {
        if (state.status == GoalStatus.DONE || state.status == GoalStatus.STOPPED) return state
        val bumpedMax = if (state.currentTurn >= state.maxTurns) {
            (state.maxTurns + RESUME_EXTRA_TURNS).coerceAtMost(MAX_TURNS)
        } else {
            state.maxTurns
        }
        return state.copy(
            status = GoalStatus.RUNNING,
            maxTurns = bumpedMax,
            updatedAt = now,
        )
    }

    fun stop(state: GoalState, now: Long = System.currentTimeMillis()): GoalState =
        state.copy(status = GoalStatus.STOPPED, updatedAt = now)

    fun advance(
        state: GoalState,
        judgment: GoalJudgment,
        verifyExitCode: Int? = null,
        verifyOutput: String = "",
        now: Long = System.currentTimeMillis(),
    ): GoalState {
        if (state.status != GoalStatus.RUNNING) return state

        val nextTurn = state.currentTurn + 1
        val mergedCompleted = (state.completedMilestones + judgment.completedMilestones.map(String::trim).filter(String::isNotEmpty)).distinct()
        val verifyFailed = verifyExitCode != null && verifyExitCode != 0
        val effectiveVerdict = when {
            verifyFailed && judgment.verdict == GoalVerdict.DONE -> GoalVerdict.CONTINUE
            else -> judgment.verdict
        }
        val effectiveReason = when {
            verifyFailed && judgment.reason.isBlank() -> "Verification command exited with code $verifyExitCode"
            verifyFailed && judgment.verdict == GoalVerdict.DONE -> "Verification failed (exit $verifyExitCode); continuing"
            else -> judgment.reason.trim()
        }

        val hitLimit = nextTurn >= state.maxTurns
        val nextStatus = when {
            effectiveVerdict == GoalVerdict.BLOCKED -> GoalStatus.BLOCKED
            effectiveVerdict == GoalVerdict.DONE && (!state.keepImproving || hitLimit) -> GoalStatus.DONE
            effectiveVerdict == GoalVerdict.DONE && state.keepImproving -> GoalStatus.RUNNING
            hitLimit -> if (verifyExitCode == 0 && !verifyFailed) GoalStatus.DONE else GoalStatus.BLOCKED
            else -> GoalStatus.RUNNING
        }
        val finalReason = when {
            hitLimit && nextStatus == GoalStatus.BLOCKED && effectiveVerdict != GoalVerdict.BLOCKED ->
                "Reached max turn limit ($nextTurn/${state.maxTurns})" + if (effectiveReason.isNotBlank()) ": $effectiveReason" else ""
            else -> effectiveReason
        }

        return state.copy(
            currentTurn = nextTurn,
            completedMilestones = mergedCompleted,
            status = nextStatus,
            lastVerdict = effectiveVerdict,
            lastReason = finalReason,
            lastVerifyExitCode = verifyExitCode,
            lastVerifyOutput = verifyOutput.take(VERIFY_SNIPPET_CHARS),
            updatedAt = now,
        )
    }

    fun parseJudgment(assistantText: String, verifyExitCode: Int? = null): GoalJudgment {
        val completed = CHECKED_ITEM_REGEX.findAll(assistantText)
            .map { it.groupValues[1].trim() }
            .filter(String::isNotEmpty)
            .distinct()
            .toList()
        val hasUnchecked = UNCHECKED_ITEM_REGEX.containsMatchIn(assistantText)

        val explicit = VERDICT_TAG_REGEX.findAll(assistantText).lastOrNull()
        if (explicit != null) {
            val rawVerdict = explicit.groupValues[1].uppercase()
            val verdict = when (rawVerdict) {
                "DONE" -> GoalVerdict.DONE
                "BLOCKED" -> GoalVerdict.BLOCKED
                else -> GoalVerdict.CONTINUE
            }
            val reason = explicit.groupValues.getOrNull(2)?.trim().orEmpty()
            return GoalJudgment(verdict = verdict, reason = reason, completedMilestones = completed)
        }

        return when {
            verifyExitCode != null && verifyExitCode != 0 -> GoalJudgment(
                verdict = GoalVerdict.CONTINUE,
                reason = "Verification failed (exit $verifyExitCode)",
                completedMilestones = completed,
            )
            verifyExitCode == 0 && !hasUnchecked -> GoalJudgment(
                verdict = GoalVerdict.DONE,
                reason = "Verification passed (exit 0)",
                completedMilestones = completed,
            )
            hasUnchecked -> GoalJudgment(
                verdict = GoalVerdict.CONTINUE,
                reason = "Remaining milestones unchecked",
                completedMilestones = completed,
            )
            else -> GoalJudgment(
                verdict = GoalVerdict.DONE,
                reason = "Turn completed",
                completedMilestones = completed,
            )
        }
    }

    fun initialPrompt(state: GoalState): String = buildString {
        append("Enter Autonomous Goal Mode (turn 1/${state.maxTurns}).\n")
        append("Objective: ${state.goal}\n")
        if (state.milestones.isNotEmpty()) {
            append("\nMilestones:\n")
            state.milestones.forEach { append("- [ ] $it\n") }
        }
        if (state.verifyCommand.isNotBlank()) {
            append("\nVerification gate command (run & verify): `${state.verifyCommand}`\n")
        }
        if (state.keepImproving) {
            append("Keep improving and hardening edge cases across turns until max turns are reached.\n")
        }
        append("\nRules:\n")
        append("1) Inspect workspace, make focused verified progress, and update completed items as `- [x] <item>`.\n")
        append("2) Do not declare DONE until all milestones and verification checks pass.\n")
        append("3) End your message with one status tag on its own line: `[GOAL_VERDICT: DONE | brief summary]`, `[GOAL_VERDICT: CONTINUE | next step]`, or `[GOAL_VERDICT: BLOCKED | exact blocker]`.")
    }

    fun continuationPrompt(state: GoalState): String = buildString {
        append("Autonomous Goal Loop — Turn ${state.currentTurn + 1}/${state.maxTurns}.\n")
        append("Objective: ${state.goal}\n")
        if (state.milestones.isNotEmpty()) {
            append("Completed milestones (${state.completedCount}/${state.milestones.size}): ")
            append(state.completedMilestones.ifEmpty { listOf("none yet") }.joinToString(", "))
            append("\n")
        }
        if (state.verifyCommand.isNotBlank()) {
            val codeText = state.lastVerifyExitCode?.toString() ?: "n/a"
            append("\nLatest verification (`${state.verifyCommand}`) exit code: $codeText\n")
            if (state.lastVerifyOutput.isNotBlank()) {
                append("```\n${SecretRedactor.redact(state.lastVerifyOutput.take(800))}\n```\n")
            }
        }
        if (state.lastReason.isNotBlank()) {
            append("Previous status note: ${state.lastReason}\n")
        }
        append("\nContinue working toward the objective. Fix any verification failure first, check off completed milestones as `- [x] ...`, and end with `[GOAL_VERDICT: DONE | ...]`, `[GOAL_VERDICT: CONTINUE | ...]`, or `[GOAL_VERDICT: BLOCKED | ...]`.")
    }
}

/**
 * Lightweight persisted JSON store for per-chat `/goal` state so paused or interrupted
 * autonomous goals survive backgrounding and app restarts without requiring DB schema migrations.
 */
class GoalStore(private val file: File) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true; prettyPrint = false }
    private val serializer = MapSerializer(String.serializer(), GoalState.serializer())
    private val lock = Any()
    private val _states = MutableStateFlow(loadFromDisk())

    val states: StateFlow<Map<String, GoalState>> = _states.asStateFlow()

    fun get(chatId: String): GoalState? = _states.value[chatId]

    fun save(state: GoalState) = synchronized(lock) {
        val next = _states.value + (state.chatId to state)
        _states.value = next
        persist(next)
    }

    fun remove(chatId: String) = synchronized(lock) {
        if (chatId !in _states.value) return
        val next = _states.value - chatId
        _states.value = next
        persist(next)
    }

    private fun loadFromDisk(): Map<String, GoalState> = runCatching {
        if (!file.exists()) return emptyMap()
        val decoded = json.decodeFromString(serializer, file.readText())
        // Any goal left RUNNING across a cold process restart becomes PAUSED so the user can 1-tap Resume cleanly
        decoded.mapValues { (_, state) ->
            if (state.status == GoalStatus.RUNNING) state.copy(status = GoalStatus.PAUSED) else state
        }
    }.getOrDefault(emptyMap())

    private fun persist(map: Map<String, GoalState>) {
        runCatching {
            file.parentFile?.mkdirs()
            val tmp = File(file.parentFile, "${file.name}.tmp")
            tmp.writeText(json.encodeToString(serializer, map))
            if (!tmp.renameTo(file)) {
                file.writeText(json.encodeToString(serializer, map))
                tmp.delete()
            }
        }
    }
}
