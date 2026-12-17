package com.kendoxion.kx3ag.tools.files

import com.kendoxion.kx3ag.tools.ToolArgumentException
import kotlin.math.max
import kotlin.math.min

enum class FuzzyMatchKind {
    EXACT,
    LINE_ENDING_NORMALIZED,
    INDENT_TOLERANT,
    WHITESPACE_TOLERANT,
    LINE_ANCHORED_FUZZY,
}

data class FuzzySpan(
    val range: IntRange,
    val startLine: Int, // 1-based
    val endLine: Int,   // 1-based inclusive
    val score: Double = 1.0,
)

data class FuzzyMatchResult(
    val spans: List<FuzzySpan>,
    val kind: FuzzyMatchKind,
)

/**
 * Pure-Kotlin line-anchored fuzzy matcher & indentation-preserving replacer for `edit_file`.
 * Cascade order:
 * 1) Line-ending normalized exact match (CRLF <-> LF)
 * 2) Trimmed-line match (tolerates indentation drift)
 * 3) Collapsed horizontal whitespace match (tolerates internal spacing/tab drift)
 * 4) Line-anchored similarity fallback (>= 3 lines, exact first & last normalized anchors, >= 0.85 similarity)
 *
 * Strictly refuses ambiguous multi-matches unless `replaceAll = true`.
 */
object FuzzyEdit {
    private val HORIZONTAL_WS = Regex("""[ \t]+""")
    private const val MIN_ANCHORED_LINES = 3
    private const val MIN_FUZZY_SIMILARITY = 0.85
    private const val AMBIGUITY_MARGIN = 0.08

    private data class FileLine(
        val text: String,
        val startOffset: Int,
        val endOffsetExclusive: Int, // excludes line break
    )

    fun findMatches(original: String, oldText: String): FuzzyMatchResult? {
        val fileLines = indexLines(original)
        if (fileLines.isEmpty()) return null

        val needleLines = splitNeedleLines(oldText)
        if (needleLines.isEmpty() || needleLines.all { it.isBlank() }) return null

        // Tier 1: Line-ending normalized exact line match (handles CRLF vs LF)
        val exactLineSpans = matchContiguousLines(fileLines, needleLines) { fileLine, needleLine ->
            fileLine == needleLine
        }
        if (exactLineSpans.isNotEmpty()) {
            return FuzzyMatchResult(exactLineSpans, FuzzyMatchKind.LINE_ENDING_NORMALIZED)
        }

        // Tier 2: Indentation-tolerant trimmed line match
        val trimmedNeedle = needleLines.map { it.trim() }
        val indentSpans = matchContiguousLines(fileLines, trimmedNeedle) { fileLine, needleLine ->
            fileLine.trim() == needleLine
        }
        if (indentSpans.isNotEmpty()) {
            return FuzzyMatchResult(indentSpans, FuzzyMatchKind.INDENT_TOLERANT)
        }

        // Tier 3: Collapsed horizontal whitespace match (spaces/tabs inside lines)
        val collapsedNeedle = needleLines.map(::collapseLine)
        val wsSpans = matchContiguousLines(fileLines, collapsedNeedle) { fileLine, needleLine ->
            collapseLine(fileLine) == needleLine
        }
        if (wsSpans.isNotEmpty()) {
            return FuzzyMatchResult(wsSpans, FuzzyMatchKind.WHITESPACE_TOLERANT)
        }

        // Tier 4: Line-anchored similarity fallback for multi-line blocks (>= 3 lines)
        if (collapsedNeedle.size >= MIN_ANCHORED_LINES) {
            val anchoredSpans = matchLineAnchoredFuzzy(fileLines, collapsedNeedle)
            if (anchoredSpans.isNotEmpty()) {
                return FuzzyMatchResult(anchoredSpans, FuzzyMatchKind.LINE_ANCHORED_FUZZY)
            }
        }

        return null
    }

    fun applyMatch(
        original: String,
        oldText: String,
        newText: String,
        match: FuzzyMatchResult,
        replaceAll: Boolean,
    ): String {
        if (match.spans.size > 1 && !replaceAll) {
            val linesHint = match.spans.take(5).joinToString(", ") { "L${it.startLine}" }
            throw ToolArgumentException(
                "old_text ambiguously matches ${match.spans.size} locations ($linesHint). " +
                    "Add more surrounding lines to make it unique, or set replace_all=true.",
            )
        }
        val lineBreak = detectLineBreak(original)
        val chosen = if (replaceAll) match.spans else match.spans.take(1)
        return chosen.asReversed().fold(original) { acc, span ->
            val matchedOriginal = acc.substring(span.range)
            val replacement = adaptReplacement(
                matchedOriginal = matchedOriginal,
                oldText = oldText,
                newText = newText,
                lineBreak = lineBreak,
                reindent = match.kind != FuzzyMatchKind.LINE_ENDING_NORMALIZED,
            )
            acc.replaceRange(span.range, replacement)
        }
    }

    internal fun adaptReplacement(
        matchedOriginal: String,
        oldText: String,
        newText: String,
        lineBreak: String,
        reindent: Boolean,
    ): String {
        val normalizedNew = newText.replace("\r\n", "\n").replace("\r", "\n")
        if (!reindent || normalizedNew.isEmpty()) {
            return normalizedNew.replace("\n", lineBreak)
        }

        val targetIndent = leadingIndent(matchedOriginal.lineSequence().firstOrNull { it.isNotBlank() }.orEmpty())
        val sourceIndent = leadingIndent(
            oldText.replace("\r\n", "\n").replace("\r", "\n").lineSequence().firstOrNull { it.isNotBlank() }.orEmpty(),
        )
        if (targetIndent == sourceIndent) {
            return normalizedNew.replace("\n", lineBreak)
        }

        val reindented = normalizedNew.split('\n').joinToString(lineBreak) { line ->
            if (line.isBlank()) {
                line
            } else if (sourceIndent.isNotEmpty() && line.startsWith(sourceIndent)) {
                targetIndent + line.removePrefix(sourceIndent)
            } else if (sourceIndent.isEmpty()) {
                targetIndent + line
            } else {
                // Preserve relative indentation when source had different whitespace prefix
                val stripped = line.trimStart(' ', '\t')
                val extraCols = (leadingIndent(line).length - sourceIndent.length).coerceAtLeast(0)
                targetIndent + " ".repeat(extraCols) + stripped
            }
        }
        return reindented
    }

    private fun matchContiguousLines(
        fileLines: List<FileLine>,
        needle: List<String>,
        matchesLine: (String, String) -> Boolean,
    ): List<FuzzySpan> {
        val count = needle.size
        if (count == 0 || fileLines.size < count) return emptyList()
        val spans = mutableListOf<FuzzySpan>()
        var i = 0
        while (i <= fileLines.size - count) {
            var allMatch = true
            for (j in 0 until count) {
                if (!matchesLine(fileLines[i + j].text, needle[j])) {
                    allMatch = false
                    break
                }
            }
            if (allMatch) {
                val start = fileLines[i].startOffset
                val endInclusive = fileLines[i + count - 1].endOffsetExclusive - 1
                spans += FuzzySpan(
                    range = start..endInclusive,
                    startLine = i + 1,
                    endLine = i + count,
                    score = 1.0,
                )
                i += count // non-overlapping
            } else {
                i++
            }
        }
        return spans
    }

    private fun matchLineAnchoredFuzzy(
        fileLines: List<FileLine>,
        collapsedNeedle: List<String>,
    ): List<FuzzySpan> {
        val count = collapsedNeedle.size
        if (fileLines.size < count) return emptyList()
        val firstAnchor = collapsedNeedle.first()
        val lastAnchor = collapsedNeedle.last()
        if (firstAnchor.isEmpty() || lastAnchor.isEmpty()) return emptyList()

        val collapsedFile = fileLines.map { collapseLine(it.text) }
        val candidates = mutableListOf<FuzzySpan>()
        for (i in 0..(fileLines.size - count)) {
            if (collapsedFile[i] != firstAnchor || collapsedFile[i + count - 1] != lastAnchor) continue
            val block = collapsedFile.subList(i, i + count).joinToString("\n")
            val target = collapsedNeedle.joinToString("\n")
            val score = similarity(block, target)
            if (score >= MIN_FUZZY_SIMILARITY) {
                candidates += FuzzySpan(
                    range = fileLines[i].startOffset until fileLines[i + count - 1].endOffsetExclusive,
                    startLine = i + 1,
                    endLine = i + count,
                    score = score,
                )
            }
        }
        if (candidates.size <= 1) return candidates
        val sorted = candidates.sortedByDescending { it.score }
        val best = sorted.first()
        val runnerUp = sorted[1]
        return if (best.score - runnerUp.score >= AMBIGUITY_MARGIN) {
            listOf(best)
        } else {
            // Ambiguous close candidates -> return all top candidates so applyMatch refuses unless replaceAll
            sorted.filter { best.score - it.score < AMBIGUITY_MARGIN }
        }
    }

    private fun indexLines(text: String): List<FileLine> {
        val out = mutableListOf<FileLine>()
        var idx = 0
        val len = text.length
        while (idx <= len) {
            val nl = text.indexOf('\n', idx)
            if (nl == -1) {
                val endExcl = if (len > idx && text[len - 1] == '\r') len - 1 else len
                out += FileLine(text.substring(idx, endExcl), idx, endExcl)
                break
            } else {
                val endExcl = if (nl > idx && text[nl - 1] == '\r') nl - 1 else nl
                out += FileLine(text.substring(idx, endExcl), idx, endExcl)
                idx = nl + 1
            }
        }
        return out
    }

    private fun splitNeedleLines(oldText: String): List<String> {
        val normalized = oldText.replace("\r\n", "\n").replace("\r", "\n")
        val trimmedEdgeNewline = normalized.removePrefix("\n").removeSuffix("\n")
        return trimmedEdgeNewline.split('\n')
    }

    private fun collapseLine(line: String): String = HORIZONTAL_WS.replace(line.trim(), " ")

    private fun leadingIndent(line: String): String = line.takeWhile { it == ' ' || it == '\t' }

    private fun detectLineBreak(text: String): String = if (text.contains("\r\n")) "\r\n" else "\n"

    internal fun similarity(a: String, b: String): Double {
        if (a == b) return 1.0
        val maxLen = max(a.length, b.length)
        if (maxLen == 0) return 1.0
        // Cap DP memory on huge blocks with line-level ratio fallback
        if (a.length * b.length > 250_000) {
            val aLines = a.lines()
            val bLines = b.lines()
            val common = aLines.zip(bLines).count { (x, y) -> x == y }
            return common.toDouble() / max(aLines.size, bLines.size).coerceAtLeast(1)
        }
        val prev = IntArray(b.length + 1) { it }
        val curr = IntArray(b.length + 1)
        for (i in 1..a.length) {
            curr[0] = i
            val ca = a[i - 1]
            for (j in 1..b.length) {
                val cost = if (ca == b[j - 1]) 0 else 1
                curr[j] = min(min(curr[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost)
            }
            System.arraycopy(curr, 0, prev, 0, prev.size)
        }
        return 1.0 - (prev[b.length].toDouble() / maxLen.toDouble())
    }
}
