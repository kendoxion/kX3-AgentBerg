package com.kendoxion.kx3ag.tools.multitool

import com.kendoxion.kx3ag.data.settings.SecretCipher
import com.kendoxion.kx3ag.data.settings.ShellMode
import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.net.HttpClientProvider
import com.kendoxion.kx3ag.system.shell.AccessStatus
import com.kendoxion.kx3ag.system.shell.ShellAccess
import com.kendoxion.kx3ag.tools.SecretRedactor
import com.kendoxion.kx3ag.tools.Tool
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.integerProperty
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalInt
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.requireString
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.util.Base64

class GitHubTokenStore(
    private val file: File,
    private val cipher: SecretCipher? = null,
) {
    private val _token = MutableStateFlow(load())
    val token: StateFlow<String> = _token.asStateFlow()

    private fun load(): String = runCatching {
        if (!file.exists()) return ""
        val raw = file.readText()
        (cipher?.decrypt(raw) ?: raw).trim()
    }.getOrDefault("")

    fun save(value: String) {
        val clean = value.trim()
        _token.value = clean
        runCatching {
            file.parentFile?.mkdirs()
            val encoded = cipher?.encrypt(clean) ?: clean
            file.writeText(encoded)
        }
    }
}

/**
 * Unified Git multitool running inside embedded Alpine Linux (or configured shell).
 */
class GitTool(
    private val shellAccess: ShellAccess,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) : Tool {
    override val defaultPermission = ToolPermission.ASK

    override val spec = ToolSpec(
        name = NAME,
        description = "Run Git operations inside the workspace (status, log, branch, checkout, commit, init, clone, pull).",
        parameters = objectSchema(required = listOf("action")) {
            stringProperty("action", "One of: status, log, branch, checkout, commit, init, clone, pull")
            stringProperty("path", "Relative directory inside workspace (default '.')")
            stringProperty("arg", "Branch name, commit message, or clone URL depending on action")
            integerProperty("limit", "Max log entries (for action='log', default 15)", 1, 50)
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome {
        val action = arguments.requireString("action").lowercase()
        val relPath = (arguments.optionalString("path") ?: ".").replace("..", "")
        val arg = arguments.optionalString("arg").orEmpty()
        val limit = arguments.optionalInt("limit") ?: 15
        val redact = isRedactionEnabled()

        val gitCmd = when (action) {
            "status" -> "git status --short -b"
            "log" -> "git log --oneline -n $limit"
            "branch" -> if (arg.isBlank()) "git branch -a" else "git branch ${shellQuote(arg)}"
            "checkout" -> {
                if (arg.isBlank()) return ToolOutcome.error("Provide branch name in 'arg'.")
                "git checkout ${shellQuote(arg)}"
            }
            "commit" -> {
                if (arg.isBlank()) return ToolOutcome.error("Provide commit message in 'arg'.")
                "git add -A && git commit -m ${shellQuote(arg)}"
            }
            "init" -> "git init"
            "clone" -> {
                if (arg.isBlank()) return ToolOutcome.error("Provide repository URL in 'arg'.")
                "git clone --depth 1 ${shellQuote(arg)}"
            }
            "pull" -> "git pull --ff-only"
            else -> return ToolOutcome.error("Unknown git action '$action'.")
        }

        val fullCmd = if (action == "clone") gitCmd else "cd ${shellQuote(relPath)} && $gitCmd"
        return try {
            val mode = if (shellAccess.linux.status() == AccessStatus.READY) ShellMode.LINUX else settings.access.shell
            val res = shellAccess.shell(mode).run(fullCmd, 90_000L)
            val combined = listOf(res.stdout, res.stderr).filter { it.isNotBlank() }.joinToString("\n").take(8000)
            val clean = SecretRedactor.redact(combined.ifBlank { "(no output)" }, redact)
            if (res.exitCode == 0) ToolOutcome("git $action (exit 0):\n$clean")
            else ToolOutcome.error("git $action failed (exit ${res.exitCode}):\n$clean")
        } catch (e: Exception) {
            ToolOutcome.error("git_tool failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    companion object {
        const val NAME = "git_tool"

        internal fun shellQuote(value: String): String = "'" + value.replace("'", "'\"'\"'") + "'"
    }
}

/**
 * Live GitHub REST API v3 tool for inspecting repositories, issues, PRs, workflow runs, and files.
 */
class GitHubApiTool(
    private val httpClients: HttpClientProvider,
    private val tokenStore: GitHubTokenStore,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) : Tool {
    private val json = Json { ignoreUnknownKeys = true }
    override val defaultPermission = ToolPermission.AUTO

    override val spec = ToolSpec(
        name = NAME,
        description = "Interact with GitHub repositories via REST API: repo_info, list_issues, create_issue, list_prs, workflow_runs, read_file.",
        parameters = objectSchema(required = listOf("action", "repo")) {
            stringProperty("action", "One of: repo_info, list_issues, create_issue, list_prs, workflow_runs, read_file")
            stringProperty("repo", "Repository in owner/name format (e.g. kendoxion/kX3-AgentBerg)")
            stringProperty("path", "File path inside repo (for read_file)")
            stringProperty("title", "Issue title (for create_issue)")
            stringProperty("body", "Issue body (for create_issue)")
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val action = arguments.requireString("action").lowercase()
        val repo = arguments.requireString("repo").trim().trim('/')
        if (!REPO_REGEX.matches(repo)) return@withContext ToolOutcome.error("Repository must be in 'owner/name' format.")
        val token = tokenStore.token.value
        val redact = isRedactionEnabled()

        try {
            val out = when (action) {
                "repo_info" -> {
                    val obj = getJson("https://api.github.com/repos/$repo", token).jsonObject
                    val desc = (obj["description"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                    val stars = (obj["stargazers_count"] as? JsonPrimitive)?.intOrNull ?: 0
                    val branch = (obj["default_branch"] as? JsonPrimitive)?.contentOrNull ?: "main"
                    val lang = (obj["language"] as? JsonPrimitive)?.contentOrNull ?: "unknown"
                    "Repo: $repo\nDefault branch: $branch | Stars: $stars | Language: $lang\nDescription: $desc"
                }
                "list_issues" -> {
                    val arr = getJson("https://api.github.com/repos/$repo/issues?per_page=15&state=open", token).jsonArray
                    formatItemList("Open Issues", arr)
                }
                "list_prs" -> {
                    val arr = getJson("https://api.github.com/repos/$repo/pulls?per_page=15&state=open", token).jsonArray
                    formatItemList("Open PRs", arr)
                }
                "workflow_runs" -> {
                    val root = getJson("https://api.github.com/repos/$repo/actions/runs?per_page=8", token).jsonObject
                    val runs = root["workflow_runs"]?.jsonArray ?: JsonArray(emptyList())
                    if (runs.isEmpty()) "No workflow runs found for $repo."
                    else buildString {
                        appendLine("Recent CI runs for $repo:")
                        runs.forEach { el ->
                            val r = el.jsonObject
                            val num = (r["run_number"] as? JsonPrimitive)?.intOrNull ?: 0
                            val status = (r["status"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                            val concl = (r["conclusion"] as? JsonPrimitive)?.contentOrNull ?: "-"
                            val branch = (r["head_branch"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                            appendLine("- Run #$num [$branch]: $status / $concl")
                        }
                    }
                }
                "read_file" -> {
                    val path = arguments.requireString("path").trimStart('/')
                    val obj = getJson("https://api.github.com/repos/$repo/contents/$path", token).jsonObject
                    val encoded = (obj["content"] as? JsonPrimitive)?.contentOrNull?.replace("\n", "")
                        ?: return@withContext ToolOutcome.error("Path '$path' is not a readable file.")
                    val decoded = String(Base64.getDecoder().decode(encoded), Charsets.UTF_8)
                    decoded.take(8000)
                }
                "create_issue" -> {
                    if (token.isBlank()) return@withContext ToolOutcome.error("Creating GitHub issues requires a GitHub token configured in Multitool -> GitHub.")
                    val title = arguments.requireString("title")
                    val body = arguments.optionalString("body").orEmpty()
                    val payload = buildJsonObject {
                        put("title", title)
                        put("body", body)
                    }.toString().toRequestBody(JSON_MEDIA)
                    val req = requestBuilder("https://api.github.com/repos/$repo/issues", token).post(payload).build()
                    httpClients.current().newCall(req).execute().use { resp ->
                        val text = resp.body.string()
                        if (!resp.isSuccessful) throw IllegalStateException("GitHub HTTP ${resp.code}: ${text.take(240)}")
                        val obj = json.parseToJsonElement(text).jsonObject
                        val url = (obj["html_url"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                        "Created issue: $url"
                    }
                }
                else -> return@withContext ToolOutcome.error("Unknown github_api action '$action'.")
            }
            ToolOutcome(SecretRedactor.redact(out, redact))
        } catch (e: Exception) {
            ToolOutcome.error("github_api failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    private fun getJson(url: String, token: String) =
        httpClients.current().newCall(requestBuilder(url, token).get().build()).execute().use { resp ->
            val body = resp.body.string()
            if (!resp.isSuccessful) throw IllegalStateException("GitHub HTTP ${resp.code}: ${body.take(240)}")
            json.parseToJsonElement(body)
        }

    private fun requestBuilder(url: String, token: String): Request.Builder = Request.Builder()
        .url(url)
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", "InvokerKX3-Android/10.0")
        .apply { if (token.isNotBlank()) header("Authorization", "Bearer $token") }

    private fun formatItemList(header: String, arr: JsonArray): String {
        if (arr.isEmpty()) return "$header: none."
        return buildString {
            appendLine("$header (${arr.size}):")
            arr.forEach { el ->
                val obj = el.jsonObject
                val num = (obj["number"] as? JsonPrimitive)?.intOrNull ?: 0
                val title = (obj["title"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                appendLine("- #$num: $title")
            }
        }
    }

    companion object {
        const val NAME = "github_api"
        private val REPO_REGEX = Regex("""^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$""")
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }
}
