package com.kendoxion.kx3ag.skills

data class ParsedSkill(val name: String, val description: String, val body: String)

object SkillFrontmatter {
    const val MAX_NAME_CHARS = 64
    const val MAX_DESCRIPTION_CHARS = 1024
    private const val DELIMITER = "---"
    private const val BYTE_ORDER_MARK = "\uFEFF"
    private val NAME_PATTERN = Regex("^[a-z0-9]+(-[a-z0-9]+)*$")
    private val KEY_LINE = Regex("^([A-Za-z0-9_-]+):\\s*(.*)$")
    private val SLUG_NON_ALNUM = Regex("[^a-z0-9]+")

    fun isValidName(name: String): Boolean = name.length <= MAX_NAME_CHARS && NAME_PATTERN.matches(name)

    fun normalizeName(raw: String): String =
        raw.trim()
            .lowercase()
            .replace(SLUG_NON_ALNUM, "-")
            .trim('-')
            .take(MAX_NAME_CHARS)
            .trimEnd('-')

    fun parse(raw: String): ParsedSkill? {
        val lines = raw.removePrefix(BYTE_ORDER_MARK).replace("\r\n", "\n").lines()
        if (lines.firstOrNull()?.trim() != DELIMITER) return null
        val closing = lines.drop(1).indexOfFirst { it.trim() == DELIMITER }
        if (closing < 0) return null
        val fields = fieldsOf(lines.subList(1, closing + 1))
        val name = fields["name"].orEmpty()
        val description = fields["description"].orEmpty()
        if (!isValidName(name) || description.isEmpty()) return null
        val body = lines.drop(closing + 2).joinToString("\n").trim()
        return ParsedSkill(name, description.take(MAX_DESCRIPTION_CHARS), body)
    }

    /**
     * Resilient parser for user-supplied `.zip` and GitHub skills:
     * normalizes uppercase/space names, extracts description from body if omitted,
     * and supports markdown files with a `# Heading` even when YAML frontmatter is absent.
     */
    fun parseFlexible(raw: String, fallbackName: String? = null): ParsedSkill? {
        parse(raw)?.let { return it }
        val clean = raw.removePrefix(BYTE_ORDER_MARK).replace("\r\n", "\n").trim()
        if (clean.isEmpty()) return null
        val lines = clean.lines()

        var rawName = ""
        var rawDescription = ""
        val bodyLines: List<String>

        if (lines.firstOrNull()?.trim() == DELIMITER) {
            val closing = lines.drop(1).indexOfFirst { it.trim() == DELIMITER }
            if (closing >= 0) {
                val fields = fieldsOf(lines.subList(1, closing + 1))
                rawName = fields["name"].orEmpty()
                rawDescription = fields["description"].orEmpty()
                bodyLines = lines.drop(closing + 2)
            } else {
                bodyLines = lines
            }
        } else {
            bodyLines = lines
        }

        val heading = bodyLines.firstOrNull { it.trimStart().startsWith("#") }
            ?.trimStart('#', ' ')
            ?.trim()
            .orEmpty()
        val name = listOf(rawName, fallbackName.orEmpty(), heading)
            .map(::normalizeName)
            .firstOrNull { it.isNotEmpty() && isValidName(it) }
            ?: return null

        val body = bodyLines.joinToString("\n").trim()
        val description = rawDescription.ifBlank {
            bodyLines
                .map(String::trim)
                .firstOrNull { it.isNotEmpty() && !it.startsWith("#") && !it.startsWith("```") }
                ?.take(240)
                ?: heading.ifBlank { name }
        }.trim()
        if (description.isEmpty() && body.isEmpty()) return null
        return ParsedSkill(name, description.take(MAX_DESCRIPTION_CHARS), body)
    }

    fun ensureFrontmatter(raw: String, parsed: ParsedSkill): String {
        if (parse(raw) != null) return raw
        val cleanBody = parsed.body.ifBlank { raw.removePrefix(BYTE_ORDER_MARK).trim() }
        val safeDesc = parsed.description.replace("\"", "'").replace("\n", " ")
        return buildString {
            append("---\n")
            append("name: ").append(parsed.name).append('\n')
            append("description: \"").append(safeDesc).append("\"\n")
            append("---\n\n")
            append(cleanBody)
        }
    }

    private fun fieldsOf(lines: List<String>): Map<String, String> {
        val fields = mutableMapOf<String, String>()
        var index = 0
        while (index < lines.size) {
            val match = KEY_LINE.matchEntire(lines[index])
            index++
            if (match == null) continue
            val continuation = mutableListOf<String>()
            while (index < lines.size && (lines[index].isBlank() || lines[index].first().isWhitespace())) {
                continuation += lines[index]
                index++
            }
            fields[match.groupValues[1]] = scalar(match.groupValues[2].trim(), continuation.map(String::trim))
        }
        return fields
    }

    private fun scalar(inline: String, continuation: List<String>): String {
        val extra = continuation.filter(String::isNotEmpty)
        return when {
            inline.startsWith(">") || inline.isEmpty() -> extra.joinToString(" ")
            inline.startsWith("|") -> continuation.joinToString("\n").trim()
            else -> (listOf(unquoted(inline)) + extra).joinToString(" ")
        }
    }

    private fun unquoted(value: String): String {
        val quoted = value.length >= 2 && value.first() == value.last() && value.first() in QUOTES
        return if (quoted) value.substring(1, value.length - 1) else value
    }

    private val QUOTES = setOf('"', '\'')
}
