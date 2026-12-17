package com.kendoxion.kx3ag.feature.files

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle

enum class TokenType {
    KEYWORD_CONTROL,
    KEYWORD,
    TYPE_NAME,
    FUNCTION_NAME,
    HTML_TAG,
    ATTRIBUTE_NAME,
    STRING,
    NUMBER,
    COMMENT,
    ANNOTATION,
    OPERATOR,
    PLAIN,
}

/**
 * GitHub-calibrated syntax token palette ported cleanly for InvokerKX3 Code Studio
 * (zero native editor overhead, works identically on Full & Lite APKs).
 */
object CodeTokenColors {
    private val DarkControlKeyword = Color(0xFFFF7B72)
    private val DarkKeyword = Color(0xFF79C0FF)
    private val DarkType = Color(0xFFFFA657)
    private val DarkFunction = Color(0xFFD2A8FF)
    private val DarkTag = Color(0xFF7EE787)
    private val DarkAttribute = Color(0xFF79C0FF)
    private val DarkString = Color(0xFFA5D6FF)
    private val DarkNumber = Color(0xFF7EE787)
    private val DarkComment = Color(0xFF8B949E)
    private val DarkAnnotation = Color(0xFFFF9E64)
    private val DarkOperator = Color(0xFFFF7B72)

    private val LightControlKeyword = Color(0xFFCF222E)
    private val LightKeyword = Color(0xFF0550AE)
    private val LightType = Color(0xFF953800)
    private val LightFunction = Color(0xFF8250DF)
    private val LightTag = Color(0xFF116329)
    private val LightAttribute = Color(0xFF0550AE)
    private val LightString = Color(0xFF0A3069)
    private val LightNumber = Color(0xFF1A7F37)
    private val LightComment = Color(0xFF6E7781)
    private val LightAnnotation = Color(0xFFB35900)
    private val LightOperator = Color(0xFFCF222E)

    fun of(type: TokenType, dark: Boolean, plain: Color): Color = when (type) {
        TokenType.KEYWORD_CONTROL -> if (dark) DarkControlKeyword else LightControlKeyword
        TokenType.KEYWORD -> if (dark) DarkKeyword else LightKeyword
        TokenType.TYPE_NAME -> if (dark) DarkType else LightType
        TokenType.FUNCTION_NAME -> if (dark) DarkFunction else LightFunction
        TokenType.HTML_TAG -> if (dark) DarkTag else LightTag
        TokenType.ATTRIBUTE_NAME -> if (dark) DarkAttribute else LightAttribute
        TokenType.STRING -> if (dark) DarkString else LightString
        TokenType.NUMBER -> if (dark) DarkNumber else LightNumber
        TokenType.COMMENT -> if (dark) DarkComment else LightComment
        TokenType.ANNOTATION -> if (dark) DarkAnnotation else LightAnnotation
        TokenType.OPERATOR -> if (dark) DarkOperator else LightOperator
        TokenType.PLAIN -> plain
    }

    fun isDarkSurface(surface: Color): Boolean =
        surface.red * 0.299f + surface.green * 0.587f + surface.blue * 0.114f < 0.5f
}

/**
 * Pure-Kotlin line syntax highlighter for Code Studio viewer.
 * Fast single-pass scanner covering Kotlin, Java, Python, JS/TS, JSON, XML/HTML, Shell, Rust, Go & C-like code.
 */
object CodeSyntaxHighlighter {
    private val CONTROL_KEYWORDS = setOf(
        "if", "else", "when", "switch", "case", "for", "while", "do", "break", "continue",
        "return", "throw", "try", "catch", "finally", "yield", "await", "async", "match",
        "elif", "except", "raise", "pass", "with", "import", "from", "export", "package",
    )

    private val KEYWORDS = setOf(
        "fun", "val", "var", "class", "object", "interface", "enum", "sealed", "data",
        "private", "public", "internal", "protected", "override", "open", "abstract",
        "companion", "suspend", "inline", "const", "lateinit", "by", "in", "is", "as",
        "def", "lambda", "self", "None", "True", "False", "true", "false", "null", "nil",
        "function", "let", "new", "this", "super", "extends", "implements", "typeof",
        "fn", "mut", "pub", "struct", "impl", "trait", "mod", "use", "static", "void",
    )

    private val LINE_TOKEN_REGEX = Regex(
        """(//.*$|#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(@[A-Za-z_]\w*)|(\b\d+(?:\.\d+)?[fFlLuU]?\b)|(<\/?[A-Za-z_][\w:-]*)|(\b[A-Z][A-Za-z0-9_]*\b)|(\b[a-z_][A-Za-z0-9_]*\b(?=\s*\())|(\b[a-z_][A-Za-z0-9_]*\b)""",
    )

    fun highlightLine(line: String, dark: Boolean, plainColor: Color, query: String = ""): AnnotatedString = buildAnnotatedString {
        append(line)
        for (match in LINE_TOKEN_REGEX.findAll(line)) {
            val type = when {
                match.groups[1] != null -> TokenType.COMMENT
                match.groups[2] != null -> TokenType.STRING
                match.groups[3] != null -> TokenType.ANNOTATION
                match.groups[4] != null -> TokenType.NUMBER
                match.groups[5] != null -> TokenType.HTML_TAG
                match.groups[6] != null -> TokenType.TYPE_NAME
                match.groups[7] != null -> {
                    val word = match.value
                    when {
                        word in CONTROL_KEYWORDS -> TokenType.KEYWORD_CONTROL
                        word in KEYWORDS -> TokenType.KEYWORD
                        else -> TokenType.FUNCTION_NAME
                    }
                }
                match.groups[8] != null -> {
                    val word = match.value
                    when {
                        word in CONTROL_KEYWORDS -> TokenType.KEYWORD_CONTROL
                        word in KEYWORDS -> TokenType.KEYWORD
                        else -> TokenType.PLAIN
                    }
                }
                else -> TokenType.PLAIN
            }
            if (type != TokenType.PLAIN) {
                addStyle(
                    SpanStyle(
                        color = CodeTokenColors.of(type, dark, plainColor),
                        fontStyle = if (type == TokenType.COMMENT) FontStyle.Italic else FontStyle.Normal,
                    ),
                    start = match.range.first,
                    end = match.range.last + 1,
                )
            }
        }
        if (query.isNotBlank()) {
            var idx = line.indexOf(query, ignoreCase = true)
            while (idx >= 0) {
                addStyle(
                    SpanStyle(
                        background = Color(0x66F5B841),
                        color = if (dark) Color.White else Color.Black,
                    ),
                    start = idx,
                    end = (idx + query.length).coerceAtMost(line.length),
                )
                idx = line.indexOf(query, startIndex = idx + query.length.coerceAtLeast(1), ignoreCase = true)
            }
        }
    }

    fun isEditableTextFile(name: String): Boolean {
        val ext = name.substringAfterLast('.', "").lowercase()
        return ext in TEXT_EXTENSIONS || name.lowercase() in SPECIAL_TEXT_NAMES
    }

    private val TEXT_EXTENSIONS = setOf(
        "kt", "kts", "java", "py", "js", "jsx", "ts", "tsx", "json", "xml", "html", "htm",
        "css", "scss", "md", "txt", "yml", "yaml", "toml", "ini", "cfg", "conf", "sh", "bash",
        "zsh", "bat", "ps1", "gradle", "properties", "sql", "rs", "go", "c", "h", "cpp", "hpp",
        "cs", "rb", "php", "swift", "dart", "lua", "csv", "log", "env", "gitignore", "dockerfile",
    )

    private val SPECIAL_TEXT_NAMES = setOf(
        "readme", "license", "makefile", "dockerfile", "procfile", ".gitignore", ".env",
    )
}
