package com.kendoxion.kx3ag.skills

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.util.zip.ZipInputStream

class SkillBundle(
    val path: String,
    val name: String,
    val description: String,
    val files: Map<String, ByteArray>,
) {
    val directory: String get() = path.substringAfterLast('/')
}

enum class SkillInstallFailure { INVALID_LINK, DOWNLOAD_FAILED, TOO_LARGE, NO_SKILLS }

class SkillInstallException(val failure: SkillInstallFailure) : Exception(failure.name)

object SkillArchive {
    const val SKILL_FILE = "SKILL.md"
    const val MAX_ARCHIVE_BYTES = 25L * 1024 * 1024
    const val MAX_FILE_BYTES = 1024 * 1024
    const val MAX_FILES_PER_SKILL = 300
    private const val MAX_TOTAL_BYTES = 40L * 1024 * 1024
    private val IGNORED_SEGMENTS = setOf("__MACOSX", ".git", "node_modules")
    private val IGNORED_MARKDOWN = setOf("readme.md", "license.md", "changelog.md", "contributing.md", "security.md")

    fun single(text: String, fallbackName: String? = null): SkillBundle? {
        val parsed = SkillFrontmatter.parseFlexible(text, fallbackName) ?: return null
        val normalized = SkillFrontmatter.ensureFrontmatter(text, parsed)
        return SkillBundle("", parsed.name, parsed.description, mapOf(SKILL_FILE to normalized.toByteArray()))
    }

    fun bundles(zip: ByteArray, stripRoot: Boolean): List<SkillBundle> {
        val entries = readEntries(zip, stripRoot)
        val skillFiles = entries.keys.filter { key ->
            val fileName = key.substringAfterLast('/')
            fileName.equals(SKILL_FILE, ignoreCase = true)
        }
        val roots = skillFiles.map { it.substringBeforeLast('/', "") }.distinct()
        val fromSkillFiles = roots.mapNotNull { root -> bundleAt(root, entries, roots) }
        if (fromSkillFiles.isNotEmpty()) return fromSkillFiles

        // Fallback: if zip has standalone markdown skill files (e.g. my-skill.md), import them gracefully
        return entries.entries
            .filter { (path, _) ->
                val name = path.substringAfterLast('/').lowercase()
                name.endsWith(".md") && name !in IGNORED_MARKDOWN
            }
            .mapNotNull { (path, bytes) ->
                val stem = path.substringAfterLast('/').removeSuffix(".md").removeSuffix(".MD")
                val raw = String(bytes)
                val parsed = SkillFrontmatter.parseFlexible(raw, fallbackName = stem) ?: return@mapNotNull null
                val normalized = SkillFrontmatter.ensureFrontmatter(raw, parsed)
                val folder = path.substringBeforeLast('/', "")
                SkillBundle(folder, parsed.name, parsed.description, mapOf(SKILL_FILE to normalized.toByteArray()))
            }
    }

    private fun bundleAt(root: String, entries: Map<String, ByteArray>, roots: List<String>): SkillBundle? {
        val prefix = if (root.isEmpty()) "" else "$root/"
        val deeper = roots.filter { it.length > root.length && (root.isEmpty() || it.startsWith(prefix)) }
        val rawFiles = entries
            .filterKeys { path -> path.startsWith(prefix) && deeper.none { path.startsWith("$it/") } }
            .mapKeys { it.key.removePrefix(prefix) }
            .toSortedMap()
            .entries.take(MAX_FILES_PER_SKILL).associate { it.key to it.value }
            .toMutableMap()

        val skillEntryKey = rawFiles.keys.firstOrNull { it.equals(SKILL_FILE, ignoreCase = true) } ?: return null
        val rawText = String(rawFiles[skillEntryKey] ?: return null)
        val fallbackDir = root.substringAfterLast('/').takeIf { it.isNotBlank() }
        val parsed = SkillFrontmatter.parseFlexible(rawText, fallbackName = fallbackDir) ?: return null
        val normalized = SkillFrontmatter.ensureFrontmatter(rawText, parsed)
        if (skillEntryKey != SKILL_FILE) rawFiles.remove(skillEntryKey)
        rawFiles[SKILL_FILE] = normalized.toByteArray()
        return SkillBundle(root, parsed.name, parsed.description, rawFiles)
    }

    private fun readEntries(zip: ByteArray, stripRoot: Boolean): Map<String, ByteArray> {
        val entries = linkedMapOf<String, ByteArray>()
        var total = 0L
        ZipInputStream(ByteArrayInputStream(zip)).use { stream ->
            while (true) {
                val entry = stream.nextEntry ?: break
                val path = if (entry.isDirectory) null else safePath(entry.name, stripRoot)
                if (path == null) continue
                val bytes = stream.readUpTo(MAX_FILE_BYTES.toLong()) ?: continue
                total += bytes.size
                if (total > MAX_TOTAL_BYTES) throw SkillInstallException(SkillInstallFailure.TOO_LARGE)
                entries[path] = bytes
            }
        }
        return entries
    }

    private fun safePath(name: String, stripRoot: Boolean): String? {
        val segments = name.replace('\\', '/').split('/').filter(String::isNotEmpty)
        if (segments.any { it == ".." || it == "." || it in IGNORED_SEGMENTS }) return null
        val kept = if (stripRoot) segments.drop(1) else segments
        return kept.takeIf { it.isNotEmpty() }?.joinToString("/")
    }
}

private const val COPY_BUFFER_BYTES = 8192

fun InputStream.readUpTo(limit: Long): ByteArray? {
    val out = ByteArrayOutputStream()
    val buffer = ByteArray(COPY_BUFFER_BYTES)
    while (true) {
        val read = read(buffer)
        if (read < 0) break
        out.write(buffer, 0, read)
        if (out.size() > limit) return null
    }
    return out.toByteArray()
}
