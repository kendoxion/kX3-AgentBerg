package com.kendoxion.kx3ag.tools

import android.content.ContextWrapper
import com.kendoxion.kx3ag.conversation.GoalJudgment
import com.kendoxion.kx3ag.conversation.GoalLoop
import com.kendoxion.kx3ag.conversation.GoalStatus
import com.kendoxion.kx3ag.conversation.GoalStore
import com.kendoxion.kx3ag.conversation.GoalVerdict
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.CavemanLevel
import com.kendoxion.kx3ag.data.settings.ChatExecutionMode
import com.kendoxion.kx3ag.data.settings.ChatSettings
import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.data.settings.NetworkSettings
import com.kendoxion.kx3ag.prompt.DeviceInfoProvider
import com.kendoxion.kx3ag.prompt.ExecutionModeDirectives
import com.kendoxion.kx3ag.prompt.SystemPromptRenderer
import com.kendoxion.kx3ag.tools.files.FuzzyMatchKind
import com.kendoxion.kx3ag.tools.files.TextEdits
import com.kendoxion.kx3ag.tools.harness.DoctorCheck
import com.kendoxion.kx3ag.tools.harness.DoctorReport
import com.kendoxion.kx3ag.tools.harness.DoctorStatus
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.Locale

class AetherEnginesTest {

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    @Test
    fun `secret redactor masks every token family and preserves normal code and urls`() {
        val sample = buildString {
            appendLine("OPENAI=" + "sk-" + "proj-AbCdEfGhIjKlMnOpQrStUvWxYz123456")
            appendLine("DEEPSEEK=" + "sk-" + "1234567890abcdefghijklmnopqr")
            appendLine("ANTHROPIC=" + "sk-" + "ant-api03-AbCdEfGhIjKlMnOpQrStUvWxYz012345")
            appendLine("GOOGLE=" + "AIza" + "SyDummyKeyValue1234567890ABCDEFGHIJ")
            appendLine("GITHUB1=" + "ghp" + "_1234567890abcdefghij1234567890abcdef")
            appendLine("GITHUB2=" + "github_pat" + "_11ABCDEFG01234567890_abcdefghijklmnopqrstuvwxyz")
            appendLine("SLACK=" + "xoxb" + "-1234567890-123456789012-AbCdEfGhIjKlMnOpQrStUvWx")
            appendLine("AWS=" + "AKIA" + "IOSFODNN7EXAMPLE")
            appendLine("TELEGRAM=" + "123456789" + ":ABCdefGHIjklMNOpqrSTUvwxYZ012345678")
            appendLine("Authorization: Bearer " + "super_secret_token_9876543210")
            appendLine("JWT=" + "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." + "eyJzdWIiOiIxMjM0NTY3ODkwIn0." + "dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U")
            appendLine("-----BEGIN " + "RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtokenbody\n-----END " + "RSA PRIVATE KEY-----")
            appendLine("SAFE_URL=https://github.com/kendoxion/kX3-AgentBerg/releases/tag/v8.0.0")
            appendLine("SAFE_CODE=val count = items.filter { it.isActive }.size")
        }

        assertTrue(SecretRedactor.containsSecret(sample))
        val redacted = SecretRedactor.redact(sample)

        assertTrue(redacted.contains("[REDACTED:OPENAI_KEY]"))
        assertTrue(redacted.contains("[REDACTED:ANTHROPIC_KEY]"))
        assertTrue(redacted.contains("[REDACTED:GOOGLE_KEY]"))
        assertTrue(redacted.contains("[REDACTED:GITHUB_TOKEN]"))
        assertTrue(redacted.contains("[REDACTED:SLACK_TOKEN]"))
        assertTrue(redacted.contains("[REDACTED:AWS_KEY]"))
        assertTrue(redacted.contains("[REDACTED:TELEGRAM_TOKEN]"))
        assertTrue(redacted.contains("Authorization: Bearer [REDACTED:BEARER]"))
        assertTrue(redacted.contains("[REDACTED:JWT]"))
        assertTrue(redacted.contains("[REDACTED:PEM_KEY]"))

        // None of the raw secrets survive
        assertFalse(redacted.contains("sk-" + "proj-"))
        assertFalse(redacted.contains("sk-" + "ant-"))
        assertFalse(redacted.contains("AIza" + "Sy"))
        assertFalse(redacted.contains("ghp" + "_12345"))
        assertFalse(redacted.contains("AKIA" + "IOSFODNN7EXAMPLE"))
        assertFalse(redacted.contains("super_secret_token"))
        assertFalse(redacted.contains("MIIEowIBAAKCAQEA"))

        // Normal code & URLs remain completely intact
        assertTrue(redacted.contains("SAFE_URL=https://github.com/kendoxion/kX3-AgentBerg/releases/tag/v8.0.0"))
        assertTrue(redacted.contains("SAFE_CODE=val count = items.filter { it.isActive }.size"))

        // Redaction toggle OFF preserves input verbatim
        assertEquals(sample, SecretRedactor.redact(sample, enabled = false))
    }

    @Test
    fun `goal loop handles running to done, verify override, max turn cap, and pause resume`() {
        val started = GoalLoop.start(
            chatId = "chat-1",
            goal = "Fix parser tests",
            maxTurns = 3,
            verifyCommand = "pytest -q",
            milestones = listOf("Locate bug", "Patch parser", "Run tests"),
            now = 1000L,
        )
        assertEquals(GoalStatus.RUNNING, started.status)
        assertEquals(0, started.currentTurn)

        // Model claims DONE, but verification command failed -> must stay RUNNING (CONTINUE)
        val afterFailVerify = GoalLoop.advance(
            started,
            GoalLoop.parseJudgment("- [x] Locate bug\n[GOAL_VERDICT: DONE | fixed it]", verifyExitCode = 1),
            verifyExitCode = 1,
            verifyOutput = "AssertionError: expected 42",
            now = 2000L,
        )
        assertEquals(GoalStatus.RUNNING, afterFailVerify.status)
        assertEquals(1, afterFailVerify.currentTurn)
        assertEquals(1, afterFailVerify.completedCount)
        assertEquals(GoalVerdict.CONTINUE, afterFailVerify.lastVerdict)

        // Pause -> Resume transition preserves turn & milestones
        val paused = GoalLoop.pause(afterFailVerify, now = 3000L)
        assertEquals(GoalStatus.PAUSED, paused.status)
        val resumed = GoalLoop.resume(paused, now = 4000L)
        assertEquals(GoalStatus.RUNNING, resumed.status)
        assertEquals(1, resumed.currentTurn)

        // Passing verification + DONE finishes cleanly
        val finished = GoalLoop.advance(
            resumed,
            GoalLoop.parseJudgment("- [x] Patch parser\n- [x] Run tests\n[GOAL_VERDICT: DONE | all green]", verifyExitCode = 0),
            verifyExitCode = 0,
            verifyOutput = "3 passed",
            now = 5000L,
        )
        assertEquals(GoalStatus.DONE, finished.status)
        assertEquals(2, finished.currentTurn)
        assertEquals(3, finished.completedCount)

        // Max turn cap stops unverified loop in BLOCKED
        var capped = GoalLoop.start("chat-2", "Hard task", maxTurns = 2)
        capped = GoalLoop.advance(capped, GoalJudgment(GoalVerdict.CONTINUE, "step 1"))
        assertEquals(GoalStatus.RUNNING, capped.status)
        capped = GoalLoop.advance(capped, GoalJudgment(GoalVerdict.CONTINUE, "step 2"))
        assertEquals(GoalStatus.BLOCKED, capped.status)
        assertTrue(capped.lastReason.contains("2/2"))

        // Resuming a capped goal raises maxTurns so user can continue
        val extended = GoalLoop.resume(capped)
        assertEquals(GoalStatus.RUNNING, extended.status)
        assertTrue(extended.maxTurns > 2)
    }

    @Test
    fun `goal store persists state across reloads and pauses active goals on cold start`() {
        val tempDir = Files.createTempDirectory("goal-store-test").toFile()
        try {
            val file = File(tempDir, "goals.json")
            val store1 = GoalStore(file)
            val state = GoalLoop.start("chat-99", "Build studio", maxTurns = 5)
            store1.save(state)
            assertEquals(GoalStatus.RUNNING, store1.get("chat-99")?.status)

            // Simulate app cold restart by loading fresh GoalStore from same file
            val store2 = GoalStore(file)
            val restored = store2.get("chat-99")
            assertNotNull(restored)
            assertEquals(GoalStatus.PAUSED, restored!!.status)
            assertEquals("Build studio", restored.goal)
        } finally {
            tempDir.deleteRecursively()
        }
    }

    @Test
    fun `caveman and plan directives preserve cache prefix stability and enforce read-only tool gate`() {
        val renderer = SystemPromptRenderer(
            DeviceInfoProvider(ContextWrapper(null)),
            now = { ZonedDateTime.of(2026, 12, 17, 10, 0, 0, 0, ZoneId.of("UTC")) },
            locale = { Locale.US },
        )
        val agent = AgentProfile(name = "Invoker", systemPromptTemplate = "You are {agent_name}.")
        val basePrompt = renderer.render(agent, executionMode = ChatExecutionMode.CHAT, cavemanLevel = CavemanLevel.OFF)
        val planUltraPrompt = renderer.render(agent, executionMode = ChatExecutionMode.PLAN, cavemanLevel = CavemanLevel.ULTRA)

        // Prefix stability: base prompt is an exact prefix of the mode/caveman-augmented prompt!
        assertTrue(planUltraPrompt.startsWith(basePrompt))
        assertTrue(planUltraPrompt.contains("Execution mode: PLAN"))
        assertTrue(planUltraPrompt.contains("CAVEMAN ULTRA"))

        // Plan mode read-only tool gate
        assertTrue(ExecutionModeDirectives.isToolBlockedInPlanMode("write_file", "{}"))
        assertTrue(ExecutionModeDirectives.isToolBlockedInPlanMode("edit_file", "{}"))
        assertTrue(ExecutionModeDirectives.isToolBlockedInPlanMode("run_python", """{"code":"open('x','w')"}"""))
        assertTrue(ExecutionModeDirectives.isToolBlockedInPlanMode("run_command", """{"command":"rm -rf build"}"""))
        assertTrue(ExecutionModeDirectives.isToolBlockedInPlanMode("run_command", """{"command":"echo hi > out.txt"}"""))
        assertTrue(ExecutionModeDirectives.isToolBlockedInPlanMode("run_command", """{"command":"git commit -m test"}"""))

        assertFalse(ExecutionModeDirectives.isToolBlockedInPlanMode("read_file", """{"path":"a.kt"}"""))
        assertFalse(ExecutionModeDirectives.isToolBlockedInPlanMode("grep_files", """{"query":"foo"}"""))
        assertFalse(ExecutionModeDirectives.isToolBlockedInPlanMode("doctor", "{}"))
        assertFalse(ExecutionModeDirectives.isToolBlockedInPlanMode("run_command", """{"command":"git status && ls -la"}"""))
        assertFalse(ExecutionModeDirectives.isToolBlockedInPlanMode("run_command", """{"command":"cat app/build.gradle.kts | head -n 20"}"""))
    }

    @Test
    fun `edit file fuzzy matching handles indentation drift, whitespace drift, crlf, and rejects ambiguous matches`() {
        // 1. Indentation drift preserves file's 4-space indentation
        val indentedSource = "class Demo {\n    fun run() {\n        val x = 1\n        println(x)\n    }\n}"
        val driftedOld = "  fun run() {\n      val x = 1\n      println(x)\n  }"
        val replacement = "  fun run() {\n      val x = 42\n      println(x)\n  }"
        val indentEdit = TextEdits.replace(indentedSource, driftedOld, replacement, replaceAll = false)
        assertEquals(FuzzyMatchKind.INDENT_TOLERANT, indentEdit.kind)
        assertTrue(indentEdit.loose)
        assertTrue(indentEdit.text.contains("    fun run() {\n        val x = 42\n        println(x)\n    }"))

        // 2. Internal horizontal whitespace drift
        val spacedSource = "val  alpha   =   10\nval  beta    =   20"
        val wsEdit = TextEdits.replace(spacedSource, "val alpha = 10", "val alpha = 99", replaceAll = false)
        assertEquals(FuzzyMatchKind.WHITESPACE_TOLERANT, wsEdit.kind)
        assertTrue(wsEdit.text.startsWith("val alpha = 99\n"))

        // 3. CRLF line endings preserved cleanly
        val crlfSource = "line1\r\nline2\r\nline3"
        val crlfEdit = TextEdits.replace(crlfSource, "line1\nline2", "lineA\nlineB", replaceAll = false)
        assertEquals(FuzzyMatchKind.LINE_ENDING_NORMALIZED, crlfEdit.kind)
        assertEquals("lineA\r\nlineB\r\nline3", crlfEdit.text)

        // 4. Ambiguous match MUST throw ToolArgumentException when replaceAll = false
        val duplicateSource = "fun a() {\n    log(\"ok\")\n}\nfun b() {\n    log(\"ok\")\n}"
        try {
            TextEdits.replace(duplicateSource, "  log(\"ok\")", "  log(\"done\")", replaceAll = false)
            fail("Expected ambiguous match to throw ToolArgumentException")
        } catch (expected: ToolArgumentException) {
            assertTrue(expected.message.orEmpty().contains("2"))
        }

        // 5. Same match succeeds when replaceAll = true
        val replaceAllEdit = TextEdits.replace(duplicateSource, "  log(\"ok\")", "  log(\"done\")", replaceAll = true)
        assertEquals(2, replaceAllEdit.count)
        assertFalse(replaceAllEdit.text.contains("log(\"ok\")"))
    }

    @Test
    fun `doctor report aggregates overall status and renders markdown and json`() {
        val report = DoctorReport(
            checks = listOf(
                DoctorCheck("provider", "Active LLM Provider", DoctorStatus.PASS, "DeepSeek V4.1"),
                DoctorCheck("gateway", "Cloudflare Gateway", DoctorStatus.WARN, "Timeout", latencyMs = 8000L),
            ),
            totalMs = 8120L,
        )
        assertEquals(1, report.passCount)
        assertEquals(1, report.warnCount)
        assertEquals(0, report.failCount)
        assertEquals(DoctorStatus.WARN, report.overall)
        assertTrue(report.toMarkdown().contains("/doctor Diagnostics"))
        assertTrue(report.toMarkdown().contains("**WARN**"))
        assertTrue(report.toJson().contains("\"gateway\""))
    }

    @Test
    fun `v7 network and chat settings decode cleanly with phase 3 defaults`() {
        val netDecoded = json.decodeFromString(NetworkSettings.serializer(), """{"dohEnabled":true,"dohUrl":"https://1.1.1.1/dns-query"}""")
        assertTrue(netDecoded.secretRedactionEnabled)

        val chatWithBuilder = ChatSettings().withPlanBuilder(ModelSelection("p1", "DeepSeek-V4.1-Flash-1214"))
        val roundTripped = json.decodeFromString(ChatSettings.serializer(), json.encodeToString(ChatSettings.serializer(), chatWithBuilder))
        assertEquals("p1", roundTripped.planBuilderSelection?.providerId)
        assertEquals("DeepSeek-V4.1-Flash-1214", roundTripped.planBuilderSelection?.modelId)
    }
}
