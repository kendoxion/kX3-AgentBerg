package com.kendoxion.kx3ag.prompt

import com.kendoxion.kx3ag.data.db.MemoryEntity
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.AgentTalents
import com.kendoxion.kx3ag.data.settings.CavemanLevel
import com.kendoxion.kx3ag.data.settings.ChatExecutionMode
import com.kendoxion.kx3ag.skills.Skill
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.util.Locale

class SystemPromptRenderer(
    private val deviceInfo: DeviceInfoProvider,
    private val now: () -> ZonedDateTime = ZonedDateTime::now,
    private val locale: () -> Locale = Locale::getDefault,
) {
    fun render(
        agent: AgentProfile,
        accessNotes: List<String> = emptyList(),
        instantMemories: List<MemoryEntity> = emptyList(),
        skills: List<Skill> = emptyList(),
        layer: String? = null,
        profileLevel: Int = 1,
        executionMode: ChatExecutionMode = ChatExecutionMode.CHAT,
        cavemanLevel: CavemanLevel = CavemanLevel.OFF,
    ): String {
        val values = variables(agent)
        val prompt = PLACEHOLDER.replace(agent.systemPromptTemplate) { match ->
            values[match.groupValues[1]]?.invoke() ?: match.value
        }
        val talentDirectives = AgentTalents.activeDirectives(agent, profileLevel)
        return buildString {
            layer?.let { append(it).append("\n\n").append(AGENT_HEADER).append("\n") }
            append(prompt)
            if (talentDirectives.isNotEmpty()) {
                append("\n\n").append(TALENTS_HEADER)
                talentDirectives.forEach { append("\n- ").append(it) }
            }
            append("\n\n").append(DISPLAY_NOTES)
            if (instantMemories.isNotEmpty()) {
                append("\n\n").append(MEMORY_HEADER)
                instantMemories.forEach { append("\n- [").append(it.id).append("] ").append(it.title).append(": ").append(it.content) }
            }
            if (skills.isNotEmpty()) {
                append("\n\n").append(SKILLS_HEADER)
                skills.forEach { append("\n- ").append(it.name).append(": ").append(it.description.take(SKILL_SUMMARY_CHARS)) }
            }
            if (accessNotes.isNotEmpty()) {
                append("\n\n").append(ACCESS_HEADER)
                accessNotes.forEach { append("\n- ").append(it) }
            }
            // Appended at the very tail to preserve prompt-cache prefix stability across mode/verbosity toggles
            ExecutionModeDirectives.executionModeDirective(executionMode)?.let {
                append("\n\n").append(it)
            }
            ExecutionModeDirectives.cavemanDirective(cavemanLevel)?.let {
                append("\n\n").append(it)
            }
        }
    }

    fun contextNote(screenNote: String? = null): String {
        val time = now()
        val stamp = "${time.format(DateTimeFormatter.ISO_LOCAL_DATE)} ${time.format(TIME_FORMAT)}, battery ${deviceInfo.batteryDescription()}"
        return if (screenNote == null) stamp else "$stamp\n$screenNote"
    }

    val supportedVariables: List<String> get() = variables(AgentProfile()).keys.toList()

    private fun variables(agent: AgentProfile): Map<String, () -> String> {
        val time = now()
        val locale = locale()
        return mapOf(
            "agent_name" to { agent.name },
            "date" to { time.format(DateTimeFormatter.ISO_LOCAL_DATE) },
            "time" to { time.format(TIME_FORMAT) },
            "weekday" to { time.dayOfWeek.getDisplayName(TextStyle.FULL, locale) },
            "timezone" to { "${time.zone.id}, UTC${time.offset.id.replace("Z", "+00:00")}" },
            "device" to deviceInfo::deviceName,
            "android" to deviceInfo::androidVersion,
            "battery" to deviceInfo::batteryDescription,
            "locale" to { locale.toLanguageTag() },
        )
    }

    private companion object {
        val DISPLAY_NOTES = listOf(
            "How your replies are displayed:",
            "- Replies are rendered as markdown. To show a picture, put it alone on a line as ![short description](https://direct-link-to-the-image-file). " +
                "Use only direct image links that a tool returned, never made-up ones. Pictures get rounded corners and open full screen when tapped.",
            "- Position and size go into the title: ![description](url \"right 50%\"). Position: left (default), center or right. " +
                "Width: small, medium, large, full or a percentage like 50%. A title with any other word is the caption of the picture, drawn over its bottom edge. " +
                "To combine them, write the options first and the caption after a bar: ![description](url \"right 50% | Caption\").",
            "- Pictures on neighbouring lines with no blank line between them form one group: two to four show as an album grid, more as a side-scrolling slider. " +
                "Add album or slider to the first title to force one, and leave a blank line between pictures to keep them separate.",
            "- Audio and video play inside the chat. Put an audio or video file alone on a line with the picture syntax: ![Title](https://link/file.mp3 \"Artist or note\"). " +
                "Audio (mp3, m4a, aac, ogg, opus, wav, flac) becomes a player card with the cover from the file tags, video (mp4, m4v, webm, mkv, 3gp) a player with a preview frame. " +
                "In the title put compact for a slim audio row, cover=URL or poster=URL for a cover image, and a bar before the subtitle: ![Title](url \"compact cover=https://link/cover.jpg | Subtitle\"). " +
                "Files you sent with send_files show the same players, so link only direct files a tool returned.",
            "- To point at a file or folder on the phone, link it with its absolute path: [notes.md](file:///storage/emulated/0/Download/notes.md), " +
                "and end a folder link with a slash: [Download](file:///storage/emulated/0/Download/). Write spaces in paths as %20. " +
                "To point at another chat, link it as [title](chat://chat_id) with an id from list_chats or search_messages. " +
                "These links show as tappable chips that open the file, folder or chat, so use them whenever you mention one.",
            "- Extra markdown that renders nicely: ==highlighted text==; footnotes written as text[^1] with a line [^1]: the note at the end; " +
                "collapsible blocks as <details><summary>Title</summary> then a blank line, the content, a blank line and </details>; " +
                "callouts as a quote whose first line is > [!tip] Optional title (types: note, info, tip, important, warning, caution, success, question, example, quote, summary), " +
                "where [!tip]- starts collapsed and [!tip]+ starts open.",
        ).joinToString("\n")
        const val AGENT_HEADER = "# Agent instructions"
        const val TALENTS_HEADER = "Active hero talents & stance:"
        const val MEMORY_HEADER = "Instant memory, what you know about the user (ids in brackets):"
        const val SKILLS_HEADER = "Skills you can load with the use_skill tool. When a request matches a description, call use_skill with the name first and follow the instructions it returns:"
        const val SKILL_SUMMARY_CHARS = 300
        const val ACCESS_HEADER = "Device access available to you right now:"
        val PLACEHOLDER = Regex("""\{([a-z_]+)\}""")
        val TIME_FORMAT = DateTimeFormatter.ofPattern("HH:mm")
    }
}

/**
 * Tail-injected prompt directives for Execution Mode (`CHAT` / `CODE` / `PLAN`) and Caveman concise mode,
 * plus the deterministic read-only tool gate enforced during `PLAN` mode.
 */
object ExecutionModeDirectives {
    private val json = Json { ignoreUnknownKeys = true }

    private val ALWAYS_BLOCKED_IN_PLAN = setOf(
        "write_file",
        "edit_file",
        "run_python",
        "create_skill",
        "phone_action",
        "phone_handoff",
        "memory_save",
        "memory_update",
        "memory_delete",
        "set_reminder",
        "cancel_reminder",
        "set_alarm",
        "set_timer",
        "export_chat",
    )

    private val READ_ONLY_CMD_HEADS = setOf(
        "ls", "pwd", "cat", "head", "tail", "find", "grep", "egrep", "fgrep", "rg",
        "wc", "stat", "file", "which", "echo", "env", "id", "df", "du", "uname", "tree", "dirname", "basename",
    )

    private val READ_ONLY_GIT_SUBS = setOf(
        "status", "log", "diff", "branch", "show", "rev-parse", "ls-files", "describe", "tag",
    )

    private val SHELL_MUTATION_PATTERNS = Regex(
        """(>>?|<<|\|\s*tee\b|\brm\b|\bmv\b|\bcp\b|\bchmod\b|\bchown\b|\bmkdir\b|\btouch\b|\btruncate\b|\bsed\s+-i|\bdd\b|\bapt\b|\bapk\s+add|\bpip\s+install|\bnpm\s+install|\bgit\s+(?:add|commit|push|pull|reset|checkout|switch|merge|rebase|apply|stash|clean)\b)""",
        RegexOption.IGNORE_CASE,
    )

    fun executionModeDirective(mode: ChatExecutionMode): String? = when (mode) {
        ChatExecutionMode.CHAT -> null
        ChatExecutionMode.CODE ->
            "Execution mode: CODE. Focus on concrete engineering changes, inspect files before editing, verify with tools/tests, and report exact paths and results."
        ChatExecutionMode.PLAN ->
            "Execution mode: PLAN (read-only). Mutating tools (write_file, edit_file, mutating shell commands, run_python) are disabled until the user approves. " +
                "Inspect the workspace using read-only tools only, then present a crisp step-by-step implementation plan listing affected files, risks, and verification steps."
    }

    fun cavemanDirective(level: CavemanLevel): String? = when (level) {
        CavemanLevel.OFF -> null
        CavemanLevel.LITE ->
            "Response verbosity: CAVEMAN LITE. Be direct and compact: drop greetings, filler, and hedging; keep complete sentences and every technical fact, file path, and code block intact."
        CavemanLevel.FULL ->
            "Response verbosity: CAVEMAN FULL. Terse telegraphic technical style: answer first, cut articles/filler/pleasantries, use tight bullets, keep 100% of code, paths, commands, and exact technical details."
        CavemanLevel.ULTRA ->
            "Response verbosity: CAVEMAN ULTRA. Extreme token compression: fragments, arrows (A -> B), compact tables/lists only; zero prose fluff; preserve exact code, errors, paths, and numbers."
    }

    fun isToolBlockedInPlanMode(toolName: String, argumentsJson: String = ""): Boolean {
        if (toolName in ALWAYS_BLOCKED_IN_PLAN) return true
        if (toolName == "run_command") {
            val command = extractCommand(argumentsJson) ?: return true
            return !isReadOnlyShellCommand(command)
        }
        return false
    }

    fun isReadOnlyShellCommand(command: String): Boolean {
        val trimmed = command.trim()
        if (trimmed.isEmpty()) return false
        if (SHELL_MUTATION_PATTERNS.containsMatchIn(trimmed)) return false
        if (trimmed.contains(";") || trimmed.contains("&&") || trimmed.contains("||") || trimmed.contains("`") || trimmed.contains("$(")) {
            val segments = trimmed.split(Regex("""\s*(?:&&|\|\||;)\s*""")).map(String::trim).filter(String::isNotEmpty)
            if (segments.isEmpty()) return false
            return segments.all(::isSingleReadOnlySegment)
        }
        return isSingleReadOnlySegment(trimmed)
    }

    private fun isSingleReadOnlySegment(segment: String): Boolean {
        val pipeParts = segment.split('|').map(String::trim).filter(String::isNotEmpty)
        if (pipeParts.isEmpty()) return false
        return pipeParts.all { part ->
            val tokens = part.split(Regex("""\s+""")).filter(String::isNotEmpty)
            val head = tokens.firstOrNull()?.substringAfterLast('/')?.lowercase() ?: return@all false
            when (head) {
                "git" -> {
                    val sub = tokens.drop(1).firstOrNull { !it.startsWith("-") }?.lowercase()
                    sub != null && sub in READ_ONLY_GIT_SUBS
                }
                "sort", "uniq", "cut", "awk", "sed", "tr" -> !part.contains("-i")
                else -> head in READ_ONLY_CMD_HEADS
            }
        }
    }

    private fun extractCommand(argumentsJson: String): String? = runCatching {
        val obj = json.parseToJsonElement(argumentsJson.ifBlank { "{}" }) as? JsonObject ?: return null
        (obj["command"] as? JsonPrimitive)?.contentOrNull
    }.getOrNull()
}
