package com.kendoxion.kx3ag.data.attachments

import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.Inflater
import java.util.zip.ZipInputStream

/**
 * Lightweight on-device document text extractor (zero external binary dependencies).
 * Extracts plain text from DOCX archives (`word/document.xml`) and standard text-based PDFs.
 */
object DocumentTextExtractor {
    private const val DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    private const val PDF_MIME = "application/pdf"
    private const val MAX_OUTPUT_CHARS = 80_000

    fun supports(name: String, mimeType: String): Boolean {
        val ext = name.substringAfterLast('.', "").lowercase()
        return ext == "docx" || ext == "pdf" || mimeType == DOCX_MIME || mimeType == PDF_MIME
    }

    fun extract(file: File, name: String, mimeType: String): String? {
        if (!file.exists() || file.length() == 0L) return null
        val ext = name.substringAfterLast('.', "").lowercase()
        val raw = when {
            ext == "docx" || mimeType == DOCX_MIME -> runCatching { extractDocx(file.readBytes()) }.getOrNull()
            ext == "pdf" || mimeType == PDF_MIME -> runCatching { extractPdf(file.readBytes()) }.getOrNull()
            else -> null
        }?.trim()
        return raw?.takeIf { it.isNotEmpty() }?.take(MAX_OUTPUT_CHARS)
    }

    internal fun extractDocx(bytes: ByteArray): String? {
        ZipInputStream(bytes.inputStream()).use { zip ->
            var entry = zip.nextEntry
            while (entry != null) {
                if (entry.name == "word/document.xml") {
                    val xml = zip.readBytes().toString(Charsets.UTF_8)
                    return stripDocxXml(xml)
                }
                entry = zip.nextEntry
            }
        }
        return null
    }

    private fun stripDocxXml(xml: String): String {
        val withBreaks = xml
            .replace(Regex("</w:p\\s*>"), "\n")
            .replace(Regex("<w:br[^>]*/?>"), "\n")
            .replace(Regex("<w:tab[^>]*/?>"), "\t")
            .replace(Regex("</w:tc\\s*>"), "\t")
            .replace(Regex("</w:tr\\s*>"), "\n")
        val stripped = withBreaks.replace(Regex("<[^>]+>"), "")
        return unescapeXml(stripped)
            .lines()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .joinToString("\n")
    }

    private fun unescapeXml(text: String): String = text
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")

    internal fun extractPdf(bytes: ByteArray): String? {
        val latin = String(bytes, Charsets.ISO_8859_1)
        val out = StringBuilder()

        // 1. Direct uncompressed text operators in PDF body
        extractPdfTextBlocks(latin, out)

        // 2. Inflate FlateDecode streams and extract BT...ET text blocks
        val streamRegex = Regex("stream\\r?\\n")
        val endStreamMarker = "endstream"
        var searchFrom = 0
        while (searchFrom < latin.length && out.length < MAX_OUTPUT_CHARS) {
            val match = streamRegex.find(latin, searchFrom) ?: break
            val dataStart = match.range.last + 1
            val dataEnd = latin.indexOf(endStreamMarker, dataStart)
            if (dataEnd < 0) break
            searchFrom = dataEnd + endStreamMarker.length

            var trimmedEnd = dataEnd
            while (trimmedEnd > dataStart && (bytes[trimmedEnd - 1] == '\n'.code.toByte() || bytes[trimmedEnd - 1] == '\r'.code.toByte())) {
                trimmedEnd--
            }
            if (trimmedEnd > dataStart) {
                val slice = bytes.copyOfRange(dataStart, trimmedEnd)
                val inflated = tryInflate(slice)
                if (inflated != null) {
                    extractPdfTextBlocks(String(inflated, Charsets.ISO_8859_1), out)
                }
            }
        }
        return out.toString().replace(Regex("\n{3,}"), "\n\n").trim().takeIf { it.isNotEmpty() }
    }

    private fun tryInflate(compressed: ByteArray): ByteArray? = runCatching {
        val inflater = Inflater()
        try {
            inflater.setInput(compressed)
            val baos = ByteArrayOutputStream()
            val buf = ByteArray(4096)
            var total = 0
            while (!inflater.finished() && total < 2_000_000) {
                val count = inflater.inflate(buf)
                if (count == 0) {
                    if (inflater.needsInput() || inflater.needsDictionary()) break
                } else {
                    baos.write(buf, 0, count)
                    total += count
                }
            }
            baos.toByteArray().takeIf { it.isNotEmpty() }
        } finally {
            inflater.end()
        }
    }.getOrNull()

    private fun extractPdfTextBlocks(content: String, out: StringBuilder) {
        val btRegex = Regex("BT\\b(.*?)\\bET", setOf(RegexOption.DOT_MATCHES_ALL))
        for (block in btRegex.findAll(content)) {
            val body = block.groupValues[1]
            val line = StringBuilder()
            var i = 0
            while (i < body.length) {
                if (body[i] == '(') {
                    val (decoded, nextIndex) = readPdfLiteralString(body, i + 1)
                    if (decoded.isNotEmpty()) line.append(decoded)
                    i = nextIndex
                } else {
                    i++
                }
            }
            val cleaned = line.toString().trim()
            if (cleaned.isNotEmpty()) {
                if (out.isNotEmpty()) out.append('\n')
                out.append(cleaned)
                if (out.length >= MAX_OUTPUT_CHARS) return
            }
        }
    }

    private fun readPdfLiteralString(src: String, start: Int): Pair<String, Int> {
        val sb = StringBuilder()
        var i = start
        var depth = 1
        while (i < src.length && depth > 0) {
            val ch = src[i]
            when {
                ch == '\\' && i + 1 < src.length -> {
                    val next = src[i + 1]
                    when (next) {
                        'n' -> sb.append('\n')
                        'r' -> sb.append('\r')
                        't' -> sb.append('\t')
                        '(', ')', '\\' -> sb.append(next)
                        else -> sb.append(next)
                    }
                    i += 2
                }
                ch == '(' -> {
                    depth++
                    sb.append(ch)
                    i++
                }
                ch == ')' -> {
                    depth--
                    if (depth > 0) sb.append(ch)
                    i++
                }
                else -> {
                    if (ch.code in 32..126 || ch.code >= 160 || ch == '\n' || ch == '\t') sb.append(ch)
                    i++
                }
            }
        }
        return sb.toString() to i
    }
}
