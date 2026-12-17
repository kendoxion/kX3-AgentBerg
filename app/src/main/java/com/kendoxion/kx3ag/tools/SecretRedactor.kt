package com.kendoxion.kx3ag.tools

/**
 * Pure-Kotlin security shield that redacts API keys, tokens, credentials, JWTs,
 * Bearer headers, and PEM private keys from tool output, terminal logs, and chat exports
 * while leaving normal code, URLs, and identifiers intact.
 */
object SecretRedactor {

    private data class Rule(val pattern: Regex, val replacement: (MatchResult) -> String)

    private val RULES: List<Rule> = listOf(
        // 1. Multi-line PEM private key blocks (must run first before single-line patterns)
        Rule(
            Regex("""-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----"""),
        ) { "[REDACTED:PEM_KEY]" },

        // 2. Anthropic API keys (sk-ant-...)
        Rule(
            Regex("""(?<![A-Za-z0-9_-])sk-ant-[A-Za-z0-9_-]{20,}"""),
        ) { "[REDACTED:ANTHROPIC_KEY]" },

        // 3. OpenAI project/service/admin/classic & DeepSeek sk-* API keys
        Rule(
            Regex("""(?<![A-Za-z0-9_-])sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}"""),
        ) { "[REDACTED:OPENAI_KEY]" },
        Rule(
            Regex("""(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}"""),
        ) { "[REDACTED:OPENAI_KEY]" },

        // 4. Google / Gemini / Firebase API keys (AIza...)
        Rule(
            Regex("""(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{30,}"""),
        ) { "[REDACTED:GOOGLE_KEY]" },

        // 5. GitHub fine-grained & classic personal access / OAuth / app tokens
        Rule(
            Regex("""(?<![A-Za-z0-9_-])github_pat_[A-Za-z0-9_]{20,}"""),
        ) { "[REDACTED:GITHUB_TOKEN]" },
        Rule(
            Regex("""(?<![A-Za-z0-9_-])gh[pousr]_[A-Za-z0-9]{20,}"""),
        ) { "[REDACTED:GITHUB_TOKEN]" },

        // 6. Slack bot/user/app tokens (xoxb-, xoxp-, xoxa-, xoxr-, xoxs-)
        Rule(
            Regex("""(?<![A-Za-z0-9_-])xox[baprs]-[A-Za-z0-9-]{10,}"""),
        ) { "[REDACTED:SLACK_TOKEN]" },

        // 7. AWS access key IDs (AKIA... / ASIA...)
        Rule(
            Regex("""(?<![A-Z0-9])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Z0-9])"""),
        ) { "[REDACTED:AWS_KEY]" },

        // 8. Telegram Bot API tokens (8..10 digits : 35 url-safe chars)
        Rule(
            Regex("""(?<![A-Za-z0-9_-])\b\d{8,10}:[A-Za-z0-9_-]{35}\b"""),
        ) { "[REDACTED:TELEGRAM_TOKEN]" },

        // 9. HTTP Authorization: Bearer <token> headers (preserves header prefix)
        Rule(
            Regex("""(?i)(Authorization\s*:\s*Bearer\s+)([A-Za-z0-9._~+/=-]{12,})"""),
        ) { match -> "${match.groupValues[1]}[REDACTED:BEARER]" },

        // 10. Standalone Bearer tokens (e.g., curl -H "Bearer ..." or logged tokens)
        Rule(
            Regex("""(?i)\b(Bearer\s+)([A-Za-z0-9._~+/=-]{20,})"""),
        ) { match -> "${match.groupValues[1]}[REDACTED:BEARER]" },

        // 11. JSON Web Tokens (header.payload.signature starting with base64url JSON eyJ)
        Rule(
            Regex("""(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"""),
        ) { "[REDACTED:JWT]" },
    )

    fun redact(text: String, enabled: Boolean = true): String {
        if (!enabled || text.isEmpty()) return text
        var current = text
        for (rule in RULES) {
            current = rule.pattern.replace(current, rule.replacement)
        }
        return current
    }

    fun containsSecret(text: String): Boolean {
        if (text.isEmpty()) return false
        return RULES.any { it.pattern.containsMatchIn(text) }
    }
}
