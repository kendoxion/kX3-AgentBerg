package com.kendoxion.kx3ag.tools.harness

import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.net.HttpClientProvider
import com.kendoxion.kx3ag.tools.SecretRedactor
import com.kendoxion.kx3ag.tools.Tool
import com.kendoxion.kx3ag.tools.ToolArgumentException
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.requireString
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.ByteArrayOutputStream
import java.io.IOException

/**
 * Autonomous harness HTTP / REST client tool (GitHub API, webhooks, backend diagnostics).
 * Guarded by ToolPermission.ASK by default and blocks cloud metadata endpoints.
 */
class HttpRequestTool(
    private val httpClients: HttpClientProvider,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) : Tool {
    override val defaultPermission = ToolPermission.ASK

    override val spec = ToolSpec(
        name = NAME,
        description = "Sends an HTTP request (GET, POST, PUT, PATCH, DELETE, HEAD) to a REST API, GitHub API, or webhook " +
            "and returns status code, key response headers, and response body.",
        parameters = objectSchema(required = listOf("url")) {
            stringProperty("url", "Full https:// or http:// URL")
            stringProperty("method", "HTTP method: GET, POST, PUT, PATCH, DELETE, or HEAD (default GET)")
            stringProperty("headers", "Optional JSON object of HTTP headers, e.g. '{\"Accept\":\"application/json\"}'")
            stringProperty("body", "Optional request body string for POST, PUT, or PATCH")
            stringProperty("content_type", "Content-Type header for request body (default application/json)")
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val rawUrl = arguments.requireString("url")
        val url = rawUrl.toHttpUrlOrNull()
            ?: throw ToolArgumentException("Invalid HTTP URL '$rawUrl'. Must start with https:// or http://")
        if (url.host in BLOCKED_HOSTS) {
            throw ToolArgumentException("Requests to '${url.host}' are blocked for safety.")
        }

        val method = (arguments.optionalString("method") ?: "GET").uppercase()
        if (method !in ALLOWED_METHODS) {
            throw ToolArgumentException("Unsupported HTTP method '$method'. Allowed: ${ALLOWED_METHODS.joinToString()}")
        }

        val bodyText = arguments.optionalString("body")
        val contentType = (arguments.optionalString("content_type") ?: "application/json").toMediaTypeOrNull()
        val requestBody = when {
            method in BODY_METHODS -> (bodyText ?: "").toRequestBody(contentType)
            bodyText != null -> bodyText.toRequestBody(contentType)
            else -> null
        }

        val builder = Request.Builder()
            .url(url)
            .method(method, requestBody)
            .header("User-Agent", "InvokerKX3-Harness/1.2")

        arguments.optionalString("headers")?.let { rawHeaders ->
            val parsed = try {
                Json.parseToJsonElement(rawHeaders) as? JsonObject
            } catch (e: Exception) {
                throw ToolArgumentException("headers must be a valid JSON object: ${e.message}")
            } ?: throw ToolArgumentException("headers must be a JSON object")

            parsed.forEach { (k, v) ->
                val value = (v as? JsonPrimitive)?.contentOrNull ?: return@forEach
                if (k.isNotBlank() && !k.contains('\n') && !value.contains('\n')) {
                    builder.header(k, value)
                }
            }
        }

        try {
            httpClients.current().newCall(builder.build()).execute().use { response ->
                val rawBytes = response.body.byteStream().use { stream ->
                    val out = ByteArrayOutputStream()
                    val buf = ByteArray(4096)
                    var total = 0
                    while (total < MAX_RESPONSE_BYTES) {
                        val n = stream.read(buf, 0, minOf(buf.size, MAX_RESPONSE_BYTES - total))
                        if (n < 0) break
                        out.write(buf, 0, n)
                        total += n
                    }
                    out.toByteArray()
                } ?: ByteArray(0)

                val bodyString = rawBytes.decodeToString()
                val clipped = bodyString.take(MAX_BODY_CHARS)
                val truncatedNote = if (bodyString.length > MAX_BODY_CHARS || rawBytes.size >= MAX_RESPONSE_BYTES) {
                    "\n…[response truncated]"
                } else {
                    ""
                }

                val summary = buildString {
                    append("HTTP ${response.code} ${response.message}\n")
                    append("URL: ${response.request.url}\n")
                    response.header("Content-Type")?.let { append("Content-Type: $it\n") }
                    response.header("X-RateLimit-Remaining")?.let { append("RateLimit-Remaining: $it\n") }
                    response.header("Location")?.let { append("Location: $it\n") }
                    if (clipped.isNotBlank()) {
                        append("\n").append(clipped).append(truncatedNote)
                    } else {
                        append("\n(empty body)")
                    }
                }
                val safeSummary = SecretRedactor.redact(summary, isRedactionEnabled())
                if (response.isSuccessful) ToolOutcome(safeSummary) else ToolOutcome.error(safeSummary)
            }
        } catch (e: IOException) {
            ToolOutcome.error("HTTP request failed: ${e.message ?: e::class.simpleName}")
        }
    }

    companion object {
        const val NAME = "http_request"
        private const val MAX_RESPONSE_BYTES = 64 * 1024
        private const val MAX_BODY_CHARS = 16_000
        private val ALLOWED_METHODS = setOf("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD")
        private val BODY_METHODS = setOf("POST", "PUT", "PATCH")
        private val BLOCKED_HOSTS = setOf("169.254.169.254", "metadata.google.internal", "100.100.100.200")
    }
}
