package com.kendoxion.kx3ag.feature.chat

import androidx.compose.ui.graphics.Color
import com.kendoxion.kx3ag.data.settings.CavemanLevel
import com.kendoxion.kx3ag.data.settings.ChatExecutionMode
import com.kendoxion.kx3ag.data.settings.ChatHeaderStyle
import com.kendoxion.kx3ag.data.settings.ChatSettings
import com.kendoxion.kx3ag.feature.files.CodeSyntaxHighlighter
import com.kendoxion.kx3ag.feature.files.CodeTokenColors
import com.kendoxion.kx3ag.feature.files.TokenType
import com.kendoxion.kx3ag.feature.files.stripAnsi
import com.kendoxion.kx3ag.feature.models.CapabilityFilter
import com.kendoxion.kx3ag.feature.models.ModelRow
import com.kendoxion.kx3ag.feature.models.ModelRowFilter
import com.kendoxion.kx3ag.feature.models.formatContext
import com.kendoxion.kx3ag.feature.models.formatModelPrice
import com.kendoxion.kx3ag.llm.models.ModelInfo
import com.kendoxion.kx3ag.llm.models.ModelPrice
import com.kendoxion.kx3ag.llm.models.ModelVendor
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Phase2StudioAndChatTest {

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    @Test
    fun `v7 chat settings json decodes cleanly with v8 defaults`() {
        val legacyV7Json = """
            {
              "autoTitle": true,
              "autoRetry": true,
              "showTokenUsage": true,
              "showContext": true,
              "header": "COMPACT"
            }
        """.trimIndent()

        val decoded = json.decodeFromString(ChatSettings.serializer(), legacyV7Json)

        assertEquals(ChatExecutionMode.CHAT, decoded.executionMode)
        assertEquals(CavemanLevel.OFF, decoded.cavemanLevel)
        assertFalse(decoded.autoContinue)
        assertTrue(decoded.showTokenUsage)
        assertEquals(ChatHeaderStyle.COMPACT, decoded.header)
    }

    @Test
    fun `v8 chat settings round-trips execution mode caveman and autoContinue`() {
        val original = ChatSettings(
            executionMode = ChatExecutionMode.PLAN,
            cavemanLevel = CavemanLevel.ULTRA,
            autoContinue = true,
        )
        val encoded = json.encodeToString(ChatSettings.serializer(), original)
        val decoded = json.decodeFromString(ChatSettings.serializer(), encoded)

        assertEquals(ChatExecutionMode.PLAN, decoded.executionMode)
        assertEquals(CavemanLevel.ULTRA, decoded.cavemanLevel)
        assertTrue(decoded.autoContinue)
    }

    @Test
    fun `slash commands recognize goal doctor caveman clear and expand goal prompt`() {
        assertEquals(SlashCommands.GOAL, SlashCommands.builtin("/goal"))
        assertEquals(SlashCommands.DOCTOR, SlashCommands.builtin("/doctor"))
        assertEquals(SlashCommands.CAVEMAN, SlashCommands.builtin("/caveman"))
        assertEquals(SlashCommands.CLEAR, SlashCommands.builtin("/clear"))
        assertEquals("ultra", SlashCommands.cavemanArgFromCommand("/caveman ULTRA"))
        assertNull(SlashCommands.cavemanArgFromCommand("/caveman"))

        val expanded = SlashCommands.expandPrompt("/goal Ship clean v8 studio")
        assertTrue(expanded.contains("Autonomous Goal Mode"))
        assertTrue(expanded.contains("Ship clean v8 studio"))

        val entries = listOf(
            SlashEntry(SlashCommands.GOAL, "Goal"),
            SlashEntry(SlashCommands.DOCTOR, "Doctor"),
            SlashEntry(SlashCommands.CAVEMAN, "Caveman"),
            SlashEntry(SlashCommands.CLEAR, "Clear"),
        )
        assertEquals(listOf("goal"), SlashCommands.matches("/g", entries).map { it.name })
        assertEquals(listOf("caveman", "clear"), SlashCommands.matches("/c", entries).map { it.name })
    }

    @Test
    fun `work block exit code parsing and verification detection work accurately`() {
        val okCall = ToolCallUi("1", "run_command", JsonObject(emptyMap()), ToolStatus.DONE, "Exit code: 0\nPASS")
        val failCall = ToolCallUi("2", "run_command", JsonObject(emptyMap()), ToolStatus.ERROR, "Process exited with code 2")
        val implicitOk = ToolCallUi("3", "run_python", JsonObject(emptyMap()), ToolStatus.DONE, "42")
        val runningCall = ToolCallUi("4", "run_command", JsonObject(emptyMap()), ToolStatus.RUNNING, null)

        assertEquals(0, parseExitCode(okCall))
        assertEquals(2, parseExitCode(failCall))
        assertEquals(0, parseExitCode(implicitOk))
        assertNull(parseExitCode(runningCall))

        assertTrue(isVerificationCommand("./gradlew testFullDebugUnitTest"))
        assertTrue(isVerificationCommand("pytest -q tests/"))
        assertTrue(isVerificationCommand("npm run typecheck && npm test"))
        assertTrue(isVerificationCommand("cargo check --workspace"))
        assertFalse(isVerificationCommand("ls -la app/src"))
    }

    @Test
    fun `code syntax highlighter covers all token types highlights line and detects editable files`() {
        TokenType.entries.forEach { type ->
            assertNotNull(CodeTokenColors.of(type, dark = true, plain = Color.White))
            assertNotNull(CodeTokenColors.of(type, dark = false, plain = Color.Black))
        }

        val highlighted = CodeSyntaxHighlighter.highlightLine(
            line = "fun greet(count: Int) = \"hello\" // comment 42",
            dark = true,
            plainColor = Color.White,
            query = "greet",
        )
        assertEquals("fun greet(count: Int) = \"hello\" // comment 42", highlighted.text)
        assertTrue(highlighted.spanStyles.isNotEmpty())

        assertTrue(CodeSyntaxHighlighter.isEditableTextFile("MainScreen.kt"))
        assertTrue(CodeSyntaxHighlighter.isEditableTextFile("Dockerfile"))
        assertTrue(CodeSyntaxHighlighter.isEditableTextFile("script.py"))
        assertFalse(CodeSyntaxHighlighter.isEditableTextFile("hero.png"))
        assertFalse(CodeSyntaxHighlighter.isEditableTextFile("InvokerKX3.apk"))
    }

    @Test
    fun `stripAnsi removes escape sequences cleanly`() {
        val raw = "\u001B[32mPASS\u001B[0m \u001B[1;36msuite\u001B[0m: 12 tests"
        assertEquals("PASS suite: 12 tests", stripAnsi(raw))
    }

    @Test
    fun `model picker filters 1M canonical context and formats context and pricing`() {
        val deepseekV4 = ModelInfo(id = "DeepSeek-V4.1-Flash-1214", name = "DeepSeek V4.1 Flash")
        val claudeSonnet = ModelInfo(
            id = "anthropic/claude-sonnet-4",
            name = "Claude Sonnet 4",
            contextLength = 200_000,
            pricing = ModelPrice(inputPerMillion = 3.0, outputPerMillion = 15.0),
        )
        val rows = listOf(
            ModelRow(deepseekV4, deepseekV4.family, deepseekV4.traits, providerId = "p1", providerName = "Cloud God Mode"),
            ModelRow(claudeSonnet, claudeSonnet.family, claudeSonnet.traits, providerId = "p2", providerName = "OpenRouter"),
        )

        val millionRows = ModelRowFilter.apply(rows, text = "", capabilities = setOf(CapabilityFilter.CONTEXT_1M), vendor = null)
        assertEquals(listOf("DeepSeek-V4.1-Flash-1214"), millionRows.map { it.info.id })

        val anthropicRows = ModelRowFilter.apply(rows, text = "", capabilities = emptySet(), vendor = ModelVendor.ANTHROPIC)
        assertEquals(listOf("anthropic/claude-sonnet-4"), anthropicRows.map { it.info.id })

        val providerSearchRows = ModelRowFilter.apply(rows, text = "god mode", capabilities = emptySet(), vendor = null)
        assertEquals(listOf("DeepSeek-V4.1-Flash-1214"), providerSearchRows.map { it.info.id })

        assertEquals("1M", formatContext(1_048_576))
        assertEquals("1M", formatContext(1_000_000))
        assertEquals("1.5M", formatContext(1_500_000))
        assertEquals("200K", formatContext(200_000))
        assertEquals("128K", formatContext(128_000))

        assertNull(formatModelPrice(ModelPrice(0.0, 0.0)))
        assertEquals("$0.14/$0.28", formatModelPrice(ModelPrice(0.14, 0.28)))
        assertEquals("$3/$15", formatModelPrice(ModelPrice(3.0, 15.0)))
    }
}
