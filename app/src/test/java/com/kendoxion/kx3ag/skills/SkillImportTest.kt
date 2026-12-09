package com.kendoxion.kx3ag.skills

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class SkillImportTest {
    @Test
    fun `parses diverse GitHub links including bare host, subpaths and archive zips`() {
        val bare = SkillSource.parse("github.com/kendoxion/kX3-AgentBerg") as? SkillSource.GitHubRepo
        assertNotNull(bare)
        assertEquals("kendoxion", bare?.owner)
        assertEquals("kX3-AgentBerg", bare?.repo)

        val shortSub = SkillSource.parse("owner/repo/skills/kotlin") as? SkillSource.GitHubRepo
        assertEquals("skills/kotlin", shortSub?.path)

        val archive = SkillSource.parse("https://github.com/owner/repo/archive/refs/heads/main.zip")
        assertTrue(archive is SkillSource.Archive)

        val tree = SkillSource.parse("https://github.com/owner/repo/tree/dev/skills/audit") as? SkillSource.GitHubRepo
        assertEquals("dev", tree?.ref)
        assertEquals("skills/audit", tree?.path)
        assertTrue(tree!!.candidateZipUrls.first().contains("codeload.github.com"))
    }

    @Test
    fun `imports nested multi-skill zip with flexible frontmatter and plain markdown`() {
        val zipBytes = createZip(
            "repo-main/skills/Code_Helper/skill.md" to """
                ---
                name: Code Helper
                description: Helps refactor Kotlin code cleanly
                ---
                Use concise idiomatic Kotlin.
            """.trimIndent(),
            "repo-main/skills/quick-audit/SKILL.md" to """
                # Quick Audit
                Scan files for obvious security bugs and memory leaks.
            """.trimIndent(),
            "repo-main/README.md" to "# Ignored readme",
        )

        val bundles = SkillArchive.bundles(zipBytes, stripRoot = false)
        assertEquals(2, bundles.size)
        val names = bundles.map { it.name }.toSet()
        assertTrue("code-helper" in names)
        assertTrue("quick-audit" in names)
        bundles.forEach { bundle ->
            assertNotNull(bundle.files[SkillArchive.SKILL_FILE])
            assertNotNull(SkillFrontmatter.parse(String(bundle.files[SkillArchive.SKILL_FILE]!!)))
        }
    }

    @Test
    fun `imports standalone markdown skill files from zip when no SKILL md exists`() {
        val zipBytes = createZip(
            "pack/dota-coach.md" to "# Dota Coach\nAnalyze item builds and hero timings.",
            "pack/README.md" to "# Ignore me",
        )
        val bundles = SkillArchive.bundles(zipBytes, stripRoot = false)
        assertEquals(1, bundles.size)
        assertEquals("dota-coach", bundles[0].name)
    }

    private fun createZip(vararg entries: Pair<String, String>): ByteArray {
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { zip ->
            entries.forEach { (name, content) ->
                zip.putNextEntry(ZipEntry(name))
                zip.write(content.toByteArray())
                zip.closeEntry()
            }
        }
        return out.toByteArray()
    }
}
