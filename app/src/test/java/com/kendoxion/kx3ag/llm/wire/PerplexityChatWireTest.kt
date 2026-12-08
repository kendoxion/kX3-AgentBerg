package com.kendoxion.kx3ag.llm.wire

import com.kendoxion.kx3ag.data.settings.ApiFormat
import com.kendoxion.kx3ag.data.settings.SearchPresets
import com.kendoxion.kx3ag.llm.CompletionEvent
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PerplexityChatWireTest {
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun `splits think tags into reasoning and appends clickable citations and related questions`() {
        val stream = PerplexityChatWire.newStream()
        val chunk1 = json.parseToJsonElement(
            """
            {
              "choices": [{"delta": {"content": "<think>checking sources</thi"}}],
              "citations": ["https://developer.android.com/jetpack/compose"],
              "search_results": [{"title": "Jetpack Compose Docs", "url": "https://developer.android.com/jetpack/compose", "date": "2026-11-01"}]
            }
            """.trimIndent(),
        ).jsonObject
        val chunk2 = json.parseToJsonElement(
            """
            {
              "choices": [{"delta": {"content": "nk>Compose handles IME insets cleanly."}, "finish_reason": "stop"}],
              "related_questions": ["How does imeNestedScroll work?"],
              "usage": {"prompt_tokens": 20, "completion_tokens": 12}
            }
            """.trimIndent(),
        ).jsonObject

        val events = stream.events(chunk1) + stream.events(chunk2)
        val reasoning = events.filterIsInstance<CompletionEvent.ReasoningDelta>().joinToString("") { it.text }
        val content = events.filterIsInstance<CompletionEvent.ContentDelta>().joinToString("") { it.text }
        val usage = events.filterIsInstance<CompletionEvent.Usage>().single()

        assertEquals("checking sources", reasoning)
        assertTrue(content.contains("Compose handles IME insets cleanly."))
        assertTrue(content.contains("[Jetpack Compose Docs](https://developer.android.com/jetpack/compose)"))
        assertTrue(content.contains("How does imeNestedScroll work?"))
        assertEquals(20, usage.usage.promptTokens)
        assertEquals(12, usage.usage.completionTokens)
        assertEquals(PerplexityChatWire, ChatWire.of(ApiFormat.PERPLEXITY))
    }

    @Test
    fun `openai stream also preserves Perplexity citations proxied via Kx3AG gateway`() {
        val stream = OpenAiChatWire.newStream()
        val chunk = json.parseToJsonElement(
            """
            {
              "choices": [{"delta": {"content": "Answer via gateway."}, "finish_reason": "stop"}],
              "search_results": [{"title": "Perplexity API", "url": "https://docs.perplexity.ai"}]
            }
            """.trimIndent(),
        ).jsonObject

        val content = stream.events(chunk).filterIsInstance<CompletionEvent.ContentDelta>().joinToString("") { it.text }
        assertTrue(content.contains("Answer via gateway."))
        assertTrue(content.contains("[Perplexity API](https://docs.perplexity.ai)"))
    }

    @Test
    fun `search presets include Perplexity, Tavily, Brave, Serper, Firecrawl, and Exa`() {
        val names = SearchPresets.all.map { it.name }
        assertTrue("Perplexity Sonar" in names)
        assertTrue("Tavily" in names)
        assertTrue("Brave Search" in names)
        assertTrue("Serper (Google)" in names)
        assertTrue("Firecrawl" in names)
        assertTrue("Exa" in names)
    }
}
