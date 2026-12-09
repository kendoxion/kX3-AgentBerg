package com.kendoxion.kx3ag.tools.harness

import com.kendoxion.kx3ag.data.settings.NetworkSettings
import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.feature.chat.SlashCommands
import com.kendoxion.kx3ag.net.HttpClientProvider
import com.kendoxion.kx3ag.skills.SkillStore
import com.kendoxion.kx3ag.system.files.DeviceFiles
import com.kendoxion.kx3ag.system.files.FileAccessException
import com.kendoxion.kx3ag.tools.ToolArgumentException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class HarnessToolsTest {
    @get:Rule
    val temp = TemporaryFolder()

    @Test
    fun `create_skill normalizes name, installs SKILL and helper file, and hot-enables it`() = runBlocking {
        val store = SkillStore(temp.newFolder("skills"))
        val tool = CreateSkillTool(store)
        assertEquals(ToolPermission.ASK, tool.defaultPermission)

        val outcome = tool.execute(
            buildJsonObject {
                put("name", "Daily Brief Pro!")
                put("description", "Builds a morning digest from GitHub and weather")
                put("instructions", "# Workflow\n1. Check weather.\n2. Summarize repo.")
                put("helper_filename", "scripts/digest.py")
                put("helper_content", "print('ok')")
            },
            ToolSettings(),
        )

        assertFalse(outcome.isError)
        assertTrue(outcome.content.contains("/daily-brief-pro"))
        val installed = store.find("daily-brief-pro")
        assertNotNull(installed)
        assertTrue(installed!!.enabled)
        assertEquals("print('ok')", store.readFile("daily-brief-pro", "scripts/digest.py"))
        assertTrue(store.instructions("daily-brief-pro")!!.body.contains("# Workflow"))
    }

    @Test(expected = ToolArgumentException::class)
    fun `create_skill rejects path traversal in helper_filename`() = runBlocking {
        val store = SkillStore(temp.newFolder("skills-sec"))
        val tool = CreateSkillTool(store)
        tool.execute(
            buildJsonObject {
                put("name", "safe-skill")
                put("description", "desc")
                put("instructions", "body")
                put("helper_filename", "../escape.txt")
                put("helper_content", "bad")
            },
            ToolSettings(),
        )
        Unit
    }

    @Test
    fun `grep_files finds literal and regex matches, filters extensions, and skips binaries and node_modules`() = runBlocking {
        val workspace = temp.newFolder("workspace")
        val files = DeviceFiles(
            workspace = workspace,
            attachments = temp.newFolder("attachments"),
            staging = temp.newFolder("staging"),
            uploads = temp.newFolder("uploads"),
            sharedStorage = temp.newFolder("shared"),
        )
        File(workspace, "src/Main.kt").apply {
            parentFile!!.mkdirs()
            writeText("fun greet() {\n    println(\"Divine Rapier ready\")\n}\n")
        }
        File(workspace, "src/Notes.md").writeText("Divine Rapier item note\n")
        File(workspace, "node_modules/pkg/index.js").apply {
            parentFile!!.mkdirs()
            writeText("const x = 'Divine Rapier';\n")
        }
        File(workspace, "src/blob.bin").writeBytes(byteArrayOf(0, 1, 2, 68, 105, 118))

        val tool = GrepFilesTool(files)
        val ktOnly = tool.execute(
            buildJsonObject {
                put("pattern", "Divine Rapier")
                put("extension", "kt")
            },
            ToolSettings(),
        )
        assertFalse(ktOnly.isError)
        assertTrue(ktOnly.content.contains("src/Main.kt:2:"))
        assertFalse(ktOnly.content.contains("Notes.md"))
        assertFalse(ktOnly.content.contains("node_modules"))

        val regexResult = tool.execute(
            buildJsonObject {
                put("pattern", "fun\\s+greet\\(\\)")
                put("regex", true)
            },
            ToolSettings(),
        )
        assertFalse(regexResult.isError)
        assertTrue(regexResult.content.contains("src/Main.kt:1:"))
    }

    @Test(expected = FileAccessException::class)
    fun `grep_files refuses paths outside workspace under APP scope`() = runBlocking {
        val workspace = temp.newFolder("workspace-sec")
        val outside = temp.newFolder("outside")
        File(outside, "secret.txt").writeText("top secret")
        val files = DeviceFiles(
            workspace = workspace,
            attachments = temp.newFolder("attachments-sec"),
            staging = temp.newFolder("staging-sec"),
            uploads = temp.newFolder("uploads-sec"),
            sharedStorage = temp.newFolder("shared-sec"),
        )
        GrepFilesTool(files).execute(
            buildJsonObject {
                put("pattern", "secret")
                put("path", outside.absolutePath)
            },
            ToolSettings(),
        )
        Unit
    }

    @Test(expected = ToolArgumentException::class)
    fun `http_request blocks cloud metadata SSRF endpoint`() = runBlocking {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val provider = HttpClientProvider(flowOf(NetworkSettings()), scope)
        val tool = HttpRequestTool(provider)
        assertEquals(ToolPermission.ASK, tool.defaultPermission)
        tool.execute(
            buildJsonObject {
                put("url", "http://169.254.169.254/latest/meta-data/")
            },
            ToolSettings(),
        )
        Unit
    }

    @Test
    fun `slash commands expand harness and creator workflows`() {
        val harness = SlashCommands.expandPrompt("/harness fix CI build")
        assertTrue(harness.contains("todo_write"))
        assertTrue(harness.contains("grep_files"))
        assertTrue(harness.contains("fix CI build"))

        val creator = SlashCommands.expandPrompt("/creator PR security checklist")
        assertTrue(creator.contains("create_skill"))
        assertTrue(creator.contains("PR security checklist"))
    }
}
