package com.kendoxion.kx3ag.llm.wire

import com.kendoxion.kx3ag.llm.ChatTurn
import com.kendoxion.kx3ag.llm.CompletionEvent
import com.kendoxion.kx3ag.llm.ProviderEndpoint
import com.kendoxion.kx3ag.llm.TokenUsage
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.URI

/**
 * Native Perplexity Sonar API wire:
 * - Sends clean Perplexity-compatible `/chat/completions` payloads (`return_related_questions = true`)
 * - Splits `<think>...</think>` blocks from Sonar Reasoning / Deep Research into native `ReasoningDelta`
 * - Collects `search_results[]`, `citations[]`, and `related_questions[]` and renders clickable Markdown sources
 */
object PerplexityChatWire : ChatWire {
    private const val CHAT_COMPLETIONS_PATH = "chat/completions"

    override fun request(endpoint: ProviderEndpoint, chat: ChatRequest): Request = endpoint
        .authorizedRequest(CHAT_COMPLETIONS_PATH)
        .header("Accept", "text/event-stream")
        .post(body(chat).toString().toRequestBody(JSON_MEDIA_TYPE))
        .build()

    override fun newStream(): ChatStream = PerplexityStream()

    internal fun body(chat: ChatRequest): JsonObject = buildJsonObject {
        put("model", chat.model)
        put("stream", true)
        put("return_related_questions", true)
        putJsonArray("messages") {
            normalizedTurns(chat.turns).forEach { turn ->
                add(messageObject(turn))
            }
        }
    }

    private fun normalizedTurns(turns: List<ChatTurn>): List<ChatTurn> {
        val result = mutableListOf<ChatTurn>()
        for (turn in turns) {
            // Perplexity does not accept tool-role messages; fold tool output into user context cleanly
            val mapped = when (turn.role) {
                ChatTurn.Role.TOOL -> ChatTurn(ChatTurn.Role.USER, turn.content)
                else -> turn
            }
            if (mapped.content.isBlank() && mapped.imageUrls.isEmpty()) continue
            val last = result.lastOrNull()
            if (last != null && last.role == mapped.role && mapped.role != ChatTurn.Role.SYSTEM) {
                result[result.lastIndex] = last.copy(
                    content = listOf(last.content, mapped.content).filter { it.isNotBlank() }.joinToString("\n\n"),
                    imageUrls = last.imageUrls + mapped.imageUrls,
                )
            } else {
                result += mapped
            }
        }
        return result
    }

    private fun messageObject(turn: ChatTurn): JsonObject = buildJsonObject {
        put("role", turn.role.wireName)
        if (turn.imageUrls.isNotEmpty()) {
            putJsonArray("content") {
                if (turn.content.isNotEmpty()) {
                    addJsonObject {
                        put("type", "text")
                        put("text", turn.content)
                    }
                }
                turn.imageUrls.forEach { url ->
                    addJsonObject {
                        put("type", "image_url")
                        putJsonObject("image_url") { put("url", url) }
                    }
                }
            }
        } else {
            put("content", turn.content)
        }
    }
}

internal data class PerplexitySource(
    val title: String,
    val url: String,
    val date: String? = null,
)

internal class PerplexityCitationsCollector {
    private val sourcesByUrl = LinkedHashMap<String, PerplexitySource>()
    private val related = LinkedHashSet<String>()
    private var flushed = false

    fun ingest(chunk: JsonObject) {
        (chunk["search_results"] as? JsonArray)?.forEach { item ->
            val obj = item as? JsonObject ?: return@forEach
            val url = obj.text("url")?.takeIf { it.isNotBlank() } ?: return@forEach
            val title = obj.text("title")?.takeIf { it.isNotBlank() } ?: hostOf(url)
            val date = obj.text("date")?.takeIf { it.isNotBlank() }
            sourcesByUrl[url] = PerplexitySource(title = title, url = url, date = date)
        }
        (chunk["citations"] as? JsonArray)?.forEach { item ->
            val url = (item as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() } ?: return@forEach
            sourcesByUrl.putIfAbsent(url, PerplexitySource(title = hostOf(url), url = url))
        }
        (chunk["related_questions"] as? JsonArray)?.forEach { item ->
            val q = (item as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() } ?: return@forEach
            related += q
        }
    }

    fun flushMarkdown(): String? {
        if (flushed) return null
        flushed = true
        if (sourcesByUrl.isEmpty() && related.isEmpty()) return null
        return buildString {
            if (sourcesByUrl.isNotEmpty()) {
                append("\n\n---\n**Sources**\n")
                sourcesByUrl.values.forEachIndexed { idx, src ->
                    val safeTitle = src.title.replace("[", "(").replace("]", ")")
                    val datePart = src.date?.let { " *($it)*" }.orEmpty()
                    append("${idx + 1}. [$safeTitle](${src.url})$datePart\n")
                }
            }
            if (related.isNotEmpty()) {
                append("\n**Related questions**\n")
                related.take(4).forEach { q -> append("- $q\n") }
            }
        }
    }

    private fun hostOf(url: String): String =
        runCatching { URI(url).host?.removePrefix("www.") }.getOrNull()?.takeIf { it.isNotBlank() } ?: url
}

private class PerplexityStream : ChatStream {
    private val citations = PerplexityCitationsCollector()
    private val thinkBuffer = StringBuilder()
    private var inThink = false

    override fun events(chunk: JsonObject): List<CompletionEvent> {
        citations.ingest(chunk)
        val events = mutableListOf<CompletionEvent>()
        val choice = (chunk["choices"] as? JsonArray)?.firstOrNull() as? JsonObject
        val delta = choice?.obj("delta")
        val content = delta?.text("content").orEmpty()
        if (content.isNotEmpty()) {
            events += splitThinkTags(content)
        }
        chunk.obj("usage")?.let { usage ->
            val prompt = usage.int("prompt_tokens")
            val completion = usage.int("completion_tokens")
            if (prompt != null && completion != null) {
                events += CompletionEvent.Usage(TokenUsage(prompt, completion, 0))
            }
        }
        val finishReason = (choice?.get("finish_reason") as? JsonPrimitive)?.contentOrNull
        if (finishReason != null) {
            if (thinkBuffer.isNotEmpty()) {
                val tail = thinkBuffer.toString()
                thinkBuffer.clear()
                events += if (inThink) CompletionEvent.ReasoningDelta(tail) else CompletionEvent.ContentDelta(tail)
            }
            citations.flushMarkdown()?.let { events += CompletionEvent.ContentDelta(it) }
            events += CompletionEvent.Finished(finishReason)
        }
        return events
    }

    private fun splitThinkTags(piece: String): List<CompletionEvent> {
        thinkBuffer.append(piece)
        val out = mutableListOf<CompletionEvent>()
        while (thinkBuffer.isNotEmpty()) {
            if (!inThink) {
                val openIdx = thinkBuffer.indexOf(THINK_OPEN)
                if (openIdx >= 0) {
                    if (openIdx > 0) out += CompletionEvent.ContentDelta(thinkBuffer.substring(0, openIdx))
                    thinkBuffer.delete(0, openIdx + THINK_OPEN.length)
                    inThink = true
                } else {
                    val keep = partialSuffixLength(thinkBuffer, THINK_OPEN)
                    val emitLen = thinkBuffer.length - keep
                    if (emitLen > 0) {
                        out += CompletionEvent.ContentDelta(thinkBuffer.substring(0, emitLen))
                        thinkBuffer.delete(0, emitLen)
                    }
                    break
                }
            } else {
                val closeIdx = thinkBuffer.indexOf(THINK_CLOSE)
                if (closeIdx >= 0) {
                    if (closeIdx > 0) out += CompletionEvent.ReasoningDelta(thinkBuffer.substring(0, closeIdx))
                    thinkBuffer.delete(0, closeIdx + THINK_CLOSE.length)
                    inThink = false
                } else {
                    val keep = partialSuffixLength(thinkBuffer, THINK_CLOSE)
                    val emitLen = thinkBuffer.length - keep
                    if (emitLen > 0) {
                        out += CompletionEvent.ReasoningDelta(thinkBuffer.substring(0, emitLen))
                        thinkBuffer.delete(0, emitLen)
                    }
                    break
                }
            }
        }
        return out
    }

    private fun partialSuffixLength(buf: CharSequence, tag: String): Int {
        val max = minOf(buf.length, tag.length - 1)
        for (len in max downTo 1) {
            if (buf.endsWith(tag.substring(0, len))) return len
        }
        return 0
    }

    private companion object {
        const val THINK_OPEN = "<think>"
        const val THINK_CLOSE = "</think>"
    }
}
