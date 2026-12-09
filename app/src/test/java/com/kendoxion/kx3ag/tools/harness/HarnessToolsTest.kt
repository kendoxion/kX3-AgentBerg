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
    fun `slash commands expand plan, debug, harness, and creator workflows`() {
        val plan = SlashCommands.expandPrompt("/plan refactor auth")
        assertTrue(plan.contains("index_project"))
        assertTrue(plan.contains("progress_tracker"))
        assertTrue(plan.contains("refactor auth"))

        val debug = SlashCommands.expandPrompt("/debug NullPointerException on line 42")
        assertTrue(debug.contains("auto_debug"))
        assertTrue(debug.contains("git_diff"))

        val harness = SlashCommands.expandPrompt("/harness fix CI build")
        assertTrue(harness.contains("todo_write"))
        assertTrue(harness.contains("grep_files"))
        assertTrue(harness.contains("fix CI build"))

        val creator = SlashCommands.expandPrompt("/creator PR security checklist")
        assertTrue(creator.contains("create_skill"))
        assertTrue(creator.contains("PR security checklist"))
    }

    @Test
    fun `index_project indexes files, languages, symbols, and caches kx3-index json`() = runBlocking {
        val workspace = temp.newFolder("idx-ws")
        File(workspace, "build.gradle.kts").writeText("plugins {}\n")
        File(workspace, "src/HeroEngine.kt").apply {
            parentFile!!.mkdirs()
            writeText("class HeroEngine {\n    fun computeDamage(agi: Int) = agi + 16\n}\n")
        }
        val files = DeviceFiles(workspace, temp.newFolder("a1"), temp.newFolder("s1"), temp.newFolder("u1"), temp.newFolder("sh1"))
        val out = IndexProjectTool(files).execute(buildJsonObject {}, ToolSettings())
        assertFalse(out.isError)
        assertTrue(out.content.contains("Kotlin"))
        assertTrue(out.content.contains("class HeroEngine"))
        assertTrue(out.content.contains("fun computeDamage"))
        assertTrue(File(workspace, IndexProjectTool.INDEX_CACHE_FILE).isFile)
    }

    @Test
    fun `git_diff smart_diff computes pure-kotlin myers diff without external git`() = runBlocking {
        val workspace = temp.newFolder("diff-ws")
        File(workspace, "old.kt").writeText("val hp = 500\nval mana = 200\n")
        File(workspace, "new.kt").writeText("val hp = 850\nval mana = 200\nval armor = 12\n")
        val files = DeviceFiles(workspace, temp.newFolder("a2"), temp.newFolder("s2"), temp.newFolder("u2"), temp.newFolder("sh2"))
        val out = GitDiffTool(files).execute(
            buildJsonObject {
                put("mode", "smart_diff")
                put("file_a", "old.kt")
                put("file_b", "new.kt")
            },
            ToolSettings(),
        )
        assertFalse(out.isError)
        assertTrue(out.content.contains("+2 added, -1 removed"))
        assertTrue(out.content.contains("-val hp = 500"))
        assertTrue(out.content.contains("+val hp = 850"))
        assertTrue(out.content.contains("+val armor = 12"))
    }

    @Test
    fun `progress_tracker initializes, updates steps, logs, and reads PROGRESS md`() = runBlocking {
        val workspace = temp.newFolder("prog-ws")
        val files = DeviceFiles(workspace, temp.newFolder("a3"), temp.newFolder("s3"), temp.newFolder("u3"), temp.newFolder("sh3"))
        val tool = ProgressTrackerTool(files)

        val init = tool.execute(
            buildJsonObject {
                put("action", "init")
                put("goal", "Ship v1.3.0")
                put("steps", kotlinx.serialization.json.JsonArray(listOf(
                    kotlinx.serialization.json.JsonPrimitive("Build HUD"),
                    kotlinx.serialization.json.JsonPrimitive("Verify tests"),
                )))
            },
            ToolSettings(),
        )
        assertFalse(init.isError)

        val upd = tool.execute(
            buildJsonObject {
                put("action", "update_step")
                put("step_number", 1)
                put("status", "done")
                put("note", "HUD verified")
            },
            ToolSettings(),
        )
        assertFalse(upd.isError)

        val read = tool.execute(buildJsonObject { put("action", "read") }, ToolSettings())
        assertTrue(read.content.contains("1. - [x] Build HUD"))
        assertTrue(read.content.contains("HUD verified"))
    }

    @Test
    fun `auto_debug extracts failing file and line snippet from kotlin stack trace`() = runBlocking {
        val workspace = temp.newFolder("dbg-ws")
        File(workspace, "app/Calculator.kt").apply {
            parentFile!!.mkdirs()
            writeText("package demo\n\nfun divide(a: Int, b: Int): Int {\n    return a / b\n}\n")
        }
        val files = DeviceFiles(workspace, temp.newFolder("a4"), temp.newFolder("s4"), temp.newFolder("u4"), temp.newFolder("sh4"))
        val out = AutoDebugTool(files).execute(
            buildJsonObject {
                put("error_log", "java.lang.ArithmeticException: / by zero\n\tat demo.CalculatorKt.divide(Calculator.kt:4)")
            },
            ToolSettings(),
        )
        assertFalse(out.isError)
        assertTrue(out.content.contains("ArithmeticException"))
        assertTrue(out.content.contains(">>>    4 |     return a / b"))
    }
}
