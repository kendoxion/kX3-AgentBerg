package com.kendoxion.kx3ag.tools.harness

import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.skills.SkillArchive
import com.kendoxion.kx3ag.skills.SkillBundle
import com.kendoxion.kx3ag.skills.SkillFrontmatter
import com.kendoxion.kx3ag.skills.SkillStore
import com.kendoxion.kx3ag.tools.Tool
import com.kendoxion.kx3ag.tools.ToolArgumentException
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.requireString
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject

/**
 * DeepSeek Harness "Creator Mode" tool: lets the agent author and hot-install
 * reusable SKILL.md modules directly into SkillStore so they become available
 * via /<skill-name> and use_skill immediately.
 */
class CreateSkillTool(private val store: SkillStore) : Tool {
    override val defaultPermission = ToolPermission.ASK

    override val spec = ToolSpec(
        name = NAME,
        description = "Creator Mode: creates or updates a reusable skill (SKILL.md + optional helper file) " +
            "and hot-installs it immediately so the user can invoke it with /<name> and you can load it with use_skill.",
        parameters = objectSchema(required = listOf("name", "description", "instructions")) {
            stringProperty("name", "Skill slug name (lowercase letters, digits, hyphens, e.g. 'code-reviewer')", maxLength = SkillFrontmatter.MAX_NAME_CHARS)
            stringProperty("description", "Short trigger description explaining when to use this skill", maxLength = SkillFrontmatter.MAX_DESCRIPTION_CHARS)
            stringProperty("instructions", "Full Markdown workflow instructions for SKILL.md")
            stringProperty("helper_filename", "Optional relative path for an extra file bundled with the skill (e.g. 'checklist.md' or 'scripts/check.py')")
            stringProperty("helper_content", "Text content for helper_filename")
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val rawName = arguments.requireString("name")
        val normalized = SkillFrontmatter.normalizeName(rawName)
        if (!SkillFrontmatter.isValidName(normalized)) {
            throw ToolArgumentException("Invalid skill name '$rawName'. Use letters, digits, and hyphens.")
        }
        val description = arguments.requireString("description")
            .replace("\r\n", " ")
            .replace("\n", " ")
            .trim()
            .take(SkillFrontmatter.MAX_DESCRIPTION_CHARS)
        val instructions = arguments.requireString("instructions").trim()
        val helperName = arguments.optionalString("helper_filename")
        val helperContent = arguments.optionalString("helper_content")

        val safeDesc = description.replace("\"", "'")
        val skillMarkdown = buildString {
            append("---\n")
            append("name: ").append(normalized).append('\n')
            append("description: \"").append(safeDesc).append("\"\n")
            append("---\n\n")
            append(instructions)
            append('\n')
        }

        val files = linkedMapOf<String, ByteArray>(
            SkillArchive.SKILL_FILE to skillMarkdown.encodeToByteArray(),
        )

        if (helperName != null) {
            val safeRel = sanitizeRelativePath(helperName)
                ?: throw ToolArgumentException("Invalid helper_filename '$helperName' (must be a safe relative path)")
            if (safeRel.equals(SkillArchive.SKILL_FILE, ignoreCase = true)) {
                throw ToolArgumentException("helper_filename cannot overwrite SKILL.md")
            }
            val contentBytes = (helperContent ?: "").encodeToByteArray()
            if (contentBytes.size > SkillArchive.MAX_FILE_BYTES) {
                throw ToolArgumentException("helper_content exceeds 1 MB limit")
            }
            files[safeRel] = contentBytes
        }

        val bundle = SkillBundle(
            path = normalized,
            name = normalized,
            description = description,
            files = files,
        )
        store.install(bundle)
        store.setEnabled(normalized, enabled = true)

        val bundledSummary = if (files.size > 1) " (+ ${files.size - 1} helper file)" else ""
        ToolOutcome("Installed skill '$normalized'$bundledSummary. Users can now invoke it via /$normalized or load it with use_skill(name=\"$normalized\").")
    }

    private fun sanitizeRelativePath(raw: String): String? {
        val segments = raw.replace('\\', '/').split('/').filter(String::isNotEmpty)
        if (segments.isEmpty()) return null
        if (segments.any { it == "." || it == ".." || it.startsWith('.') }) return null
        return segments.joinToString("/")
    }

    companion object {
        const val NAME = "create_skill"
    }
}
