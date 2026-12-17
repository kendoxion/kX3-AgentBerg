package com.kendoxion.kx3ag.llm

import com.kendoxion.kx3ag.data.attachments.ImageOcrFallback
import com.kendoxion.kx3ag.data.backup.BackupManifest
import com.kendoxion.kx3ag.data.backup.BackupSanitizer
import com.kendoxion.kx3ag.data.backup.InvalidBackupException
import com.kendoxion.kx3ag.data.db.MemoryEntity
import com.kendoxion.kx3ag.data.db.MemoryTier
import com.kendoxion.kx3ag.data.memory.MemoryMeta
import com.kendoxion.kx3ag.data.memory.MemoryMetaStore
import com.kendoxion.kx3ag.data.memory.MemoryTriggerMatcher
import com.kendoxion.kx3ag.data.settings.ChatGptAuth
import com.kendoxion.kx3ag.data.settings.HeaderEntry
import com.kendoxion.kx3ag.data.settings.McpOAuthSession
import com.kendoxion.kx3ag.data.settings.McpServer
import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.nio.file.Files

class ProviderResilienceTest {

    @Test
    fun `completion router rotates keys on HTTP 429 and falls back to next model in fallbackChain`() = runTest {
        var now = 10_000L
        val tracker = KeyRotationTracker(clock = { now }, rateLimitCooldownMs = 60_000L)
        val router = CompletionRouter(tracker)

        val primary = ProviderProfile(
            id = "p-deepseek",
            name = "DeepSeek",
            baseUrl = "https://api.deepseek.com/v1",
            apiKey = "sk-key-1",
            extraApiKeys = listOf("sk-key-2"),
            customHeaders = mapOf("X-Custom" to "val1"),
        )
        val fallbackProvider = ProviderProfile(
            id = "p-openrouter",
            name = "OpenRouter",
            baseUrl = "https://openrouter.ai/api/v1",
            apiKey = "sk-or-fallback",
        )
        val providers = mapOf(primary.id to primary, fallbackProvider.id to fallbackProvider)
        val attempts = router.planAttempts(
            primary = primary,
            primaryModelId = "DeepSeek-V4.1-Flash-1214",
            primaryEffort = null,
            fallbackChain = listOf(ModelSelection(fallbackProvider.id, "anthropic/claude-sonnet-4")),
            resolveProvider = providers::get,
        )
        assertEquals(3, attempts.size)
        assertEquals(listOf("sk-key-1", "sk-key-2", "sk-or-fallback"), attempts.map { it.providerWithKey.apiKey })
        assertEquals(listOf("X-Custom"), primary.mergedHeaders().map { it.name })

        val seenKeys = mutableListOf<String>()
        val switches = mutableListOf<RouteSwitchEvent>()
        val events = router.streamWithResilience(
            attempts = attempts,
            openStream = { attempt ->
                flow {
                    val key = attempt.providerWithKey.apiKey
                    seenKeys += key
                    when (key) {
                        "sk-key-1" -> throw ProviderException.Http(429, "HTTP 429: rate limit")
                        "sk-key-2" -> throw ProviderException.Http(503, "HTTP 503: overloaded")
                        else -> {
                            emit(CompletionEvent.ContentDelta("Hello from fallback"))
                            emit(CompletionEvent.Finished("stop"))
                        }
                    }
                }
            },
            onRouteSwitched = { switches += it },
        ).toList()

        assertEquals(listOf("sk-key-1", "sk-key-2", "sk-or-fallback"), seenKeys)
        assertEquals(2, switches.size)
        assertTrue(switches[0].isKeyRotationOnly)
        assertEquals(429, switches[0].httpCode)
        assertFalse(switches[1].isKeyRotationOnly)
        assertEquals("anthropic/claude-sonnet-4", switches[1].toModelId)
        assertEquals("Hello from fallback", (events.first() as CompletionEvent.ContentDelta).text)

        // Cooldown is active for failed primary keys and clears after cooldown window passes
        assertTrue(tracker.isCoolingDown(primary.id, 0))
        assertTrue(tracker.isCoolingDown(primary.id, 1))
        now += 61_000L
        assertFalse(tracker.isCoolingDown(primary.id, 0))
    }

    @Test
    fun `memory trigger matcher loads only matching trigger-only memories and persists metadata`() {
        val mAlways = MemoryEntity("m1", MemoryTier.INSTANT, "Name", "Alex", 1L, 1L)
        val mTriggerCloud = MemoryEntity("m2", MemoryTier.INSTANT, "Cloudflare", "Uses Workers KV", 2L, 2L)
        val mTriggerDeploy = MemoryEntity("m3", MemoryTier.LONG_TERM, "Deploy", "Run wrangler deploy", 3L, 3L)
        val mLongPlain = MemoryEntity("m4", MemoryTier.LONG_TERM, "Note", "Random note", 4L, 4L)
        val all = listOf(mAlways, mTriggerCloud, mTriggerDeploy, mLongPlain)
        val meta = mapOf(
            "m2" to MemoryMeta(folder = "Infra", folderColorHex = 0xFF60A5FAL, triggerKeywords = listOf("cloudflare", "worker")),
            "m3" to MemoryMeta(folder = "Infra", triggerKeywords = listOf("deploy", "release")),
        )

        // Unrelated message: only non-trigger INSTANT memory loads
        val plainTurn = MemoryTriggerMatcher.selectForTurn(all, meta, "How is the weather today?")
        assertEquals(listOf("m1"), plainTurn.map { it.id })

        // Message containing "Cloudflare" activates m2 but NOT m3
        val cloudTurn = MemoryTriggerMatcher.selectForTurn(all, meta, "Check my Cloudflare Worker logs")
        assertEquals(listOf("m1", "m2"), cloudTurn.map { it.id })

        // Message containing "release" activates LONG_TERM trigger memory m3
        val releaseTurn = MemoryTriggerMatcher.selectForTurn(all, meta, "Prepare the v8 release now")
        assertEquals(listOf("m1", "m3"), releaseTurn.map { it.id })

        // Verify MemoryMetaStore persistence across reloads
        val tempDir = Files.createTempDirectory("mem-meta-test").toFile()
        try {
            val file = File(tempDir, "memory_meta.json")
            val store1 = MemoryMetaStore(file)
            store1.set("m2", meta.getValue("m2"))
            val store2 = MemoryMetaStore(file)
            assertEquals("Infra", store2.get("m2").cleanFolder)
            assertEquals(listOf("cloudflare", "worker"), store2.get("m2").cleanTriggers)
        } finally {
            tempDir.deleteRecursively()
        }
    }

    @Test
    fun `backup manifest validates round-trip rejects invalid files and strips provider and mcp secrets`() {
        val manifest = BackupManifest(
            formatVersion = BackupManifest.CURRENT_FORMAT_VERSION,
            appVersion = "8.0.0",
            createdAtMs = 1_700_000_000_000L,
            strippedSecrets = true,
            sections = setOf(BackupManifest.SECTION_CHATS, BackupManifest.SECTION_SETTINGS, BackupManifest.SECTION_PROFILE),
            counts = mapOf("chats" to 5),
        )
        val encoded = BackupSanitizer.encodeManifest(manifest)
        val decoded = BackupSanitizer.decodeAndValidateManifest(encoded)
        assertEquals(manifest, decoded)

        // Unsupported future version rejected cleanly
        try {
            BackupSanitizer.decodeAndValidateManifest("""{"formatVersion":99,"sections":["chats"]}""")
            fail("Expected future format version to fail validation")
        } catch (expected: InvalidBackupException) {
            assertTrue(expected.message.orEmpty().contains("99"))
        }

        // Corrupted JSON rejected cleanly
        try {
            BackupSanitizer.decodeAndValidateManifest("not valid json")
            fail("Expected corrupt JSON to fail validation")
        } catch (_: InvalidBackupException) {
            // expected
        }

        // Secret stripping for providers & MCP servers
        val provider = ProviderProfile(
            id = "p1",
            name = "OpenAI",
            baseUrl = "https://api.openai.com/v1",
            apiKey = "sk-" + "proj-AbCdEfGhIjKlMnOpQrStUvWxYz123456",
            extraApiKeys = listOf("sk-" + "backup-1234567890abcdefghijkl"),
            extraHeaders = listOf(
                HeaderEntry("Authorization", "Bearer secret_header_token_123456"),
                HeaderEntry("X-Client", "InvokerKX3"),
            ),
            customHeaders = mapOf("X-Api-Key" to "secret-value", "X-Env" to "prod"),
            chatGptAuth = ChatGptAuth(
                accessToken = "access-tok",
                refreshToken = "refresh-tok",
                expiresAtMillis = 999999L,
                accountId = "acc-1",
            ),
        )
        val cleanProvider = BackupSanitizer.stripProviderSecrets(provider)
        assertEquals("", cleanProvider.apiKey)
        assertTrue(cleanProvider.extraApiKeys.isEmpty())
        assertNull(cleanProvider.chatGptAuth)
        assertEquals("", cleanProvider.extraHeaders.first { it.name == "Authorization" }.value)
        assertEquals("InvokerKX3", cleanProvider.extraHeaders.first { it.name == "X-Client" }.value)
        assertEquals("", cleanProvider.customHeaders["X-Api-Key"])
        assertEquals("prod", cleanProvider.customHeaders["X-Env"])

        val mcp = McpServer(
            id = "m1",
            name = "GitHub",
            url = "https://mcp.example.com",
            apiKey = "ghp" + "_1234567890abcdefghij1234567890abcdef",
            headers = listOf(HeaderEntry("X-Auth-Token", "secret")),
            oauth = McpOAuthSession("cid", "csec", "https://auth.example.com/token", "live-access", "live-refresh", 12345L),
        )
        val cleanMcp = BackupSanitizer.stripMcpSecrets(mcp)
        assertEquals("", cleanMcp.apiKey)
        assertEquals("", cleanMcp.oauth?.accessToken)
        assertNull(cleanMcp.oauth?.refreshToken)
        assertEquals("", cleanMcp.headers.first().value)
    }

    @Test
    fun `image ocr fallback formats extracted text and empty fallback cleanly`() {
        val withText = ImageOcrFallback.formatFallback("error.png", "NullPointerException at Main.kt:42", 1080, 2400)
        assertTrue(withText.contains("Extracted screenshot text"))
        assertTrue(withText.contains("1080x2400"))
        assertTrue(withText.contains("NullPointerException at Main.kt:42"))

        val empty = ImageOcrFallback.formatFallback("photo.jpg", "   ", 800, 600)
        assertTrue(empty.contains("does not support vision"))
        assertTrue(empty.contains("800x600"))
    }
}
