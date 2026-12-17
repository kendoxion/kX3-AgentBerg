package com.kendoxion.kx3ag.local

import com.kendoxion.kx3ag.data.settings.ModeSettings
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.llm.ChatTurn
import com.kendoxion.kx3ag.llm.ToolCall
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.net.HttpClientProvider
import com.kendoxion.kx3ag.system.shell.LinuxInstallPhase
import com.kendoxion.kx3ag.system.shell.LinuxPackagePack
import com.kendoxion.kx3ag.system.shell.LinuxShell
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.TestScope
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

class LocalLlmAndSetupV9Test {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    @Test
    fun `gguf header reader parses valid v3 header rejects garbage and infers quantization`() {
        val validGguf = buildSyntheticGguf(
            architecture = "qwen2",
            name = "Qwen 2.5 1.5B Instruct",
            fileType = 15, // Q4_K_M
            contextLength = 32768,
        )
        assertTrue(GgufHeaderReader.isValidMagic(validGguf))

        val meta = GgufHeaderReader.inspectStream(
            ByteArrayInputStream(validGguf),
            fallbackName = "qwen2.5-1.5b-instruct-q4_k_m.gguf",
            fileSizeBytes = 1_117L * 1024L * 1024L,
        )
        assertNotNull(meta)
        assertEquals(3, meta!!.version)
        assertEquals("qwen2", meta.architecture)
        assertEquals("Qwen 2.5 1.5B Instruct", meta.name)
        assertEquals("Q4_K_M", meta.quantization)
        assertEquals(32768, meta.contextLength)
        assertTrue(meta.estimatedRamMb > 1200L)

        // Non-GGUF bytes rejected cleanly
        val invalid = "NOT_A_GGUF_FILE_PAYLOAD_1234567890".toByteArray()
        assertFalse(GgufHeaderReader.isValidMagic(invalid))
        assertNull(GgufHeaderReader.inspectStream(ByteArrayInputStream(invalid), "bad.bin", invalid.size.toLong()))

        assertEquals("Q4_K_M", GgufHeaderReader.inferQuantFromFileName("DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf"))
        assertEquals("IQ4_XS", GgufHeaderReader.inferQuantFromFileName("model-IQ4_XS.gguf"))
        assertEquals("Q8_0", GgufHeaderReader.inferQuantFromFileName("llama-3.2-1b-q8_0.gguf"))
    }

    @Test
    fun `hugging face client normalizes urls parses search and ranks gguf quantizations`() {
        assertEquals(
            "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
            HuggingFaceClient.normalizeRepoInput("https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/"),
        )
        assertEquals(
            "bartowski/Llama-3.2-1B-Instruct-GGUF",
            HuggingFaceClient.normalizeRepoInput("bartowski/Llama-3.2-1B-Instruct-GGUF"),
        )
        assertNull(HuggingFaceClient.normalizeRepoInput("qwen coder"))

        val client = HuggingFaceClient(HttpClientProvider(MutableStateFlow(com.kendoxion.kx3ag.data.settings.NetworkSettings()), TestScope()))
        val repos = client.parseSearchResponse(
            """
            [
              {"id":"Qwen/Qwen2.5-1.5B-Instruct-GGUF","downloads":512000,"likes":980,"tags":["gguf","qwen2"],"gated":false},
              {"id":"meta-llama/Llama-3.2-3B-GGUF","downloads":120000,"likes":420,"tags":["gguf"],"gated":"auto"}
            ]
            """.trimIndent(),
        )
        assertEquals(2, repos.size)
        assertEquals("Qwen", repos[0].author)
        assertFalse(repos[0].gated)
        assertTrue(repos[1].gated)

        val files = client.parseTreeResponse(
            "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
            """
            [
              {"type":"file","path":"README.md","size":1234},
              {"type":"file","path":"mmproj-f16.gguf","size":600000000},
              {"type":"file","path":"qwen2.5-1.5b-instruct-q8_0.gguf","lfs":{"size":1894000000}},
              {"type":"file","path":"qwen2.5-1.5b-instruct-q4_k_m.gguf","lfs":{"size":1117000000}},
              {"type":"file","path":"big-00001-of-00002.gguf","lfs":{"size":4000000000}}
            ]
            """.trimIndent(),
        )
        // README.md and mmproj skipped; Q4_K_M ranked first; split shard ranked last
        assertEquals(3, files.size)
        assertEquals("qwen2.5-1.5b-instruct-q4_k_m.gguf", files[0].fileName)
        assertEquals("Q4_K_M", files[0].quantization)
        assertEquals(1_117_000_000L, files[0].sizeBytes)
        assertTrue(files[0].downloadUrl.startsWith("https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/"))
        assertFalse(files[0].isSplitShard)
        assertTrue(files[2].isSplitShard)
    }

    @Test
    fun `local llama payload formats multi-turn messages and tools and detects local provider`() {
        val local = ProviderProfile.localDefault()
        assertTrue(local.isLocalGguf)
        assertFalse(ProviderProfile("p1", "OpenAI", "https://api.openai.com/v1").isLocalGguf)

        val payloadRaw = LocalLlamaEngine.buildRequestPayload(
            turns = listOf(
                ChatTurn(ChatTurn.Role.SYSTEM, "You are InvokerKX3."),
                ChatTurn(ChatTurn.Role.USER, "List workspace files"),
                ChatTurn(ChatTurn.Role.ASSISTANT, "", toolCalls = listOf(ToolCall("c1", "list_files", "{}"))),
                ChatTurn(ChatTurn.Role.TOOL, "Main.kt", toolCallId = "c1"),
            ),
            tools = listOf(ToolSpec("list_files", "Lists files", JsonObject(emptyMap()))),
            temperature = 0.5f,
            topP = 0.9f,
            enableThinking = true,
        )
        val obj = json.parseToJsonElement(payloadRaw).jsonObject
        assertEquals(4, obj["messages"]!!.jsonArray.size)
        assertEquals(1, obj["tools"]!!.jsonArray.size)
        assertEquals("tool", obj["messages"]!!.jsonArray[3].jsonObject["role"]!!.jsonPrimitive.content)
        assertEquals("c1", obj["messages"]!!.jsonArray[3].jsonObject["tool_call_id"]!!.jsonPrimitive.content)
    }

    @Test
    fun `local engine settings, curated catalog, linux packs, and v8 mode settings decode cleanly`() {
        val clamped = LocalEngineSettings(contextSize = 999_999, temperature = Float.NaN, topP = 5.0f)
        assertEquals(LocalEngineSettings.MAX_CONTEXT_SIZE, clamped.clampedContext)
        assertEquals(0.6f, clamped.clampedTemperature, 0.0001f)
        assertEquals(1.0f, clamped.clampedTopP, 0.0001f)

        assertTrue(CuratedLocalCatalog.STARTER_MODELS.size >= 6)
        assertTrue(CuratedLocalCatalog.STARTER_MODELS.all { it.downloadUrl.contains(".gguf") })

        val pkgs = LinuxShell.packagesFor(setOf(LinuxPackagePack.BASE_CLI, LinuxPackagePack.PYTHON_DEV, LinuxPackagePack.NODE_JS))
        assertTrue("bash" in pkgs && "git" in pkgs && "python3" in pkgs && "nodejs" in pkgs)

        val legacyMode = json.decodeFromString(ModeSettings.serializer(), """{"onboarded":true,"phoneControl":true,"shellAndFiles":true,"mcp":true,"multipleAgents":true}""")
        assertTrue(legacyMode.onboarded)
        assertFalse(legacyMode.setupV9Completed)

        val safeName = LocalModelStore.sanitizeFileName("../evil/path/Model Name (Q4).gguf")
        assertFalse(safeName.contains('/'))
        assertTrue(safeName.endsWith(".gguf"))
        assertEquals(0f, com.kendoxion.kx3ag.system.shell.LinuxBootstrapState(phase = LinuxInstallPhase.IDLE).progress, 0.001f)
        assertEquals(1f, com.kendoxion.kx3ag.system.shell.LinuxBootstrapState(phase = LinuxInstallPhase.READY).progress, 0.001f)
    }

    private fun buildSyntheticGguf(
        architecture: String,
        name: String,
        fileType: Int,
        contextLength: Int,
    ): ByteArray {
        val out = ByteArrayOutputStream()
        fun writeIntLE(v: Int) = out.write(ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(v).array())
        fun writeLongLE(v: Long) = out.write(ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(v).array())
        fun writeStr(s: String) {
            val bytes = s.toByteArray(Charsets.UTF_8)
            writeLongLE(bytes.size.toLong())
            out.write(bytes)
        }
        out.write("GGUF".toByteArray(Charsets.US_ASCII))
        writeIntLE(3) // version 3
        writeLongLE(12L) // tensor count
        writeLongLE(4L) // 4 KV pairs

        writeStr("general.architecture"); writeIntLE(8); writeStr(architecture)
        writeStr("general.name"); writeIntLE(8); writeStr(name)
        writeStr("general.file_type"); writeIntLE(4); writeIntLE(fileType)
        writeStr("$architecture.context_length"); writeIntLE(4); writeIntLE(contextLength)
        return out.toByteArray()
    }
}
