package com.kendoxion.kx3ag.tools.harness

import com.kendoxion.kx3ag.data.chat.ChatRepository
import com.kendoxion.kx3ag.data.memory.MemoryStore
import com.kendoxion.kx3ag.data.settings.SettingsRepository
import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.mcp.McpToolbox
import com.kendoxion.kx3ag.net.Kx3GatewayClient
import com.kendoxion.kx3ag.system.python.PythonRuntime
import com.kendoxion.kx3ag.system.shell.AccessStatus
import com.kendoxion.kx3ag.system.shell.ShellAccess
import com.kendoxion.kx3ag.tools.SecretRedactor
import com.kendoxion.kx3ag.tools.Tool
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.booleanProperty
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalBoolean
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import java.io.File
import java.util.Locale

@Serializable
enum class DoctorStatus { PASS, WARN, FAIL }

@Serializable
data class DoctorCheck(
    val id: String,
    val label: String,
    val status: DoctorStatus,
    val detail: String,
    val latencyMs: Long? = null,
)

@Serializable
data class DoctorReport(
    val checks: List<DoctorCheck>,
    val totalMs: Long,
) {
    val passCount: Int get() = checks.count { it.status == DoctorStatus.PASS }
    val warnCount: Int get() = checks.count { it.status == DoctorStatus.WARN }
    val failCount: Int get() = checks.count { it.status == DoctorStatus.FAIL }

    val overall: DoctorStatus
        get() = when {
            failCount > 0 -> DoctorStatus.FAIL
            warnCount > 0 -> DoctorStatus.WARN
            else -> DoctorStatus.PASS
        }

    fun toMarkdown(): String = buildString {
        val overallBadge = when (overall) {
            DoctorStatus.PASS -> "PASS"
            DoctorStatus.WARN -> "WARN"
            DoctorStatus.FAIL -> "FAIL"
        }
        append("### /doctor Diagnostics — **$overallBadge** ")
        append("(`$passCount pass` · `$warnCount warn` · `$failCount fail` · `${totalMs}ms`)\n\n")
        append("| Probe | Status | Details |\n")
        append("| --- | --- | --- |\n")
        for (check in checks) {
            val icon = when (check.status) {
                DoctorStatus.PASS -> "PASS"
                DoctorStatus.WARN -> "WARN"
                DoctorStatus.FAIL -> "FAIL"
            }
            val ms = check.latencyMs?.let { " (${it}ms)" }.orEmpty()
            val safeDetail = check.detail.replace("|", "\\|").replace("\n", " ")
            append("| ${check.label} | **$icon** | $safeDetail$ms |\n")
        }
    }.trimEnd()

    fun toJson(): String = REPORT_JSON.encodeToString(this)

    private companion object {
        val REPORT_JSON = Json { prettyPrint = true; encodeDefaults = true }
    }
}

/**
 * Full 7-probe parallel environment diagnostics tool (`/doctor`):
 * 1) Active LLM provider configuration & credential presence
 * 2) Cloudflare Gateway reachability + latency (Hybrid / God Mode)
 * 3) Chaquopy Python 3.13 runtime probe (`sys.version`)
 * 4) Shell & Shizuku availability + UID check
 * 5) Workspace permissions & free storage space
 * 6) Active MCP servers & connected tool count
 * 7) Room DB chats & memory index integrity
 */
class DoctorTool(
    private val settings: SettingsRepository,
    private val gateway: Kx3GatewayClient,
    private val python: PythonRuntime,
    private val shellAccess: ShellAccess,
    private val mcp: McpToolbox,
    private val chats: ChatRepository,
    private val memories: MemoryStore,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) : Tool {
    override val defaultPermission = ToolPermission.AUTO

    override val timeoutMs = 20_000L

    override val spec = ToolSpec(
        name = NAME,
        description = "Runs parallel environment health diagnostics across active LLM provider, Cloudflare Gateway latency, " +
            "Python 3.13 runtime, Shell & Shizuku UID, workspace storage, MCP servers, and Room/Memory DB integrity.",
        parameters = objectSchema(required = emptyList()) {
            booleanProperty("include_python", "Whether to run the live Chaquopy Python 3.13 version probe (default true)")
            stringProperty("format", "Output format: 'markdown' (default) or 'json'")
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome {
        val includePython = arguments.optionalBoolean("include_python") ?: true
        val format = arguments.optionalString("format")?.lowercase() ?: "markdown"
        val report = diagnose(includePython = includePython)
        val rendered = if (format == "json") report.toJson() else report.toMarkdown()
        val safe = SecretRedactor.redact(rendered, isRedactionEnabled())
        return ToolOutcome(safe, isError = false)
    }

    suspend fun diagnose(includePython: Boolean = true): DoctorReport = coroutineScope {
        val startedAt = System.currentTimeMillis()
        val current = settings.current()

        val providerProbe = async(Dispatchers.Default) { probeProvider(current) }
        val gatewayProbe = async(Dispatchers.IO) { probeGateway(current) }
        val pythonProbe = async(Dispatchers.IO) {
            if (includePython) probePython(shellAccess.workspace) else DoctorCheck(
                id = "python",
                label = "Python 3.13",
                status = DoctorStatus.PASS,
                detail = "Runtime v${python.version} available (live probe skipped)",
            )
        }
        val shellProbe = async(Dispatchers.IO) { probeShell(current) }
        val storageProbe = async(Dispatchers.IO) { probeWorkspace(shellAccess.workspace) }
        val mcpProbe = async(Dispatchers.IO) { probeMcp(current) }
        val dbProbe = async(Dispatchers.IO) { probeDatabase() }

        val checks = listOf(
            providerProbe.await(),
            gatewayProbe.await(),
            pythonProbe.await(),
            shellProbe.await(),
            storageProbe.await(),
            mcpProbe.await(),
            dbProbe.await(),
        )
        val totalMs = (System.currentTimeMillis() - startedAt).coerceAtLeast(1L)
        DoctorReport(checks = checks, totalMs = totalMs)
    }

    private fun probeProvider(current: com.kendoxion.kx3ag.data.settings.AppSettings): DoctorCheck {
        val sel = current.activeSelection
        if (sel == null) {
            return DoctorCheck(
                id = "provider",
                label = "Active LLM Provider",
                status = DoctorStatus.FAIL,
                detail = "No active model selected (${current.providers.size} providers configured)",
            )
        }
        val profile = current.provider(sel.providerId)
        if (profile == null) {
            return DoctorCheck(
                id = "provider",
                label = "Active LLM Provider",
                status = DoctorStatus.FAIL,
                detail = "Selected provider '${sel.providerId}' not found",
            )
        }
        val hasCreds = profile.apiKey.isNotBlank() || profile.chatGptAuth != null
        return if (hasCreds) {
            DoctorCheck(
                id = "provider",
                label = "Active LLM Provider",
                status = DoctorStatus.PASS,
                detail = "${profile.name} · ${sel.modelId} (credentials present)",
            )
        } else {
            DoctorCheck(
                id = "provider",
                label = "Active LLM Provider",
                status = DoctorStatus.WARN,
                detail = "${profile.name} · ${sel.modelId} (API key is blank — ok only for keyless local endpoints)",
            )
        }
    }

    private suspend fun probeGateway(current: com.kendoxion.kx3ag.data.settings.AppSettings): DoctorCheck {
        if (!current.cloud.isConnected) {
            return DoctorCheck(
                id = "gateway",
                label = "Cloudflare Gateway",
                status = DoctorStatus.PASS,
                detail = "Local GrandMaster mode (BYOK direct)",
            )
        }
        val t0 = System.currentTimeMillis()
        val result = withTimeoutOrNull(GATEWAY_TIMEOUT_MS) {
            gateway.pingHealth(current.cloud.normalizedBaseUrl)
        }
        val elapsed = (System.currentTimeMillis() - t0).coerceAtLeast(1L)
        return if (result != null) {
            val (health, pingMs) = result
            DoctorCheck(
                id = "gateway",
                label = "Cloudflare Gateway",
                status = DoctorStatus.PASS,
                detail = "Reachable (${current.cloud.effectiveMode.name}, v${health.version})",
                latencyMs = pingMs,
            )
        } else {
            DoctorCheck(
                id = "gateway",
                label = "Cloudflare Gateway",
                status = DoctorStatus.WARN,
                detail = "Health endpoint unreachable or timed out",
                latencyMs = elapsed,
            )
        }
    }

    private suspend fun probePython(workspace: File): DoctorCheck {
        val t0 = System.currentTimeMillis()
        val res = runCatching {
            withTimeoutOrNull(PYTHON_TIMEOUT_MS) {
                python.run("import sys; print(sys.version.split()[0])", workspace, 6L)
            }
        }
        val elapsed = (System.currentTimeMillis() - t0).coerceAtLeast(1L)
        return res.fold(
            onSuccess = { out ->
                when {
                    out == null -> DoctorCheck(
                        id = "python",
                        label = "Python ${python.version}",
                        status = DoctorStatus.WARN,
                        detail = "Interpreter probe timed out",
                        latencyMs = elapsed,
                    )
                    out.failed || out.timedOut -> DoctorCheck(
                        id = "python",
                        label = "Python ${python.version}",
                        status = DoctorStatus.WARN,
                        detail = "Probe failed: ${out.output.lineSequence().firstOrNull()?.take(80).orEmpty()}",
                        latencyMs = elapsed,
                    )
                    else -> DoctorCheck(
                        id = "python",
                        label = "Python ${python.version}",
                        status = DoctorStatus.PASS,
                        detail = "Chaquopy Python ${out.output.trim().ifEmpty { python.version }} ready",
                        latencyMs = elapsed,
                    )
                }
            },
            onFailure = { err ->
                DoctorCheck(
                    id = "python",
                    label = "Python ${python.version}",
                    status = DoctorStatus.WARN,
                    detail = err.message?.take(80) ?: "Unavailable",
                    latencyMs = elapsed,
                )
            },
        )
    }

    private suspend fun probeShell(current: com.kendoxion.kx3ag.data.settings.AppSettings): DoctorCheck {
        val t0 = System.currentTimeMillis()
        val mode = current.tools.access.shell
        val modeStatus = runCatching { shellAccess.status(mode, probeRoot = false) }.getOrDefault(AccessStatus.UNKNOWN)
        val shizukuStatus = runCatching { shellAccess.shizuku.status() }.getOrDefault(AccessStatus.UNKNOWN)
        val uidProbe = runCatching {
            withTimeoutOrNull(SHELL_TIMEOUT_MS) {
                shellAccess.shell(mode).run("id -u", 3_000L)
            }
        }.getOrNull()
        val elapsed = (System.currentTimeMillis() - t0).coerceAtLeast(1L)
        val uidText = uidProbe?.stdout?.trim()?.takeIf { it.isNotEmpty() && uidProbe.exitCode == 0 }?.let { "uid=$it" } ?: "uid=?"
        val shizukuNote = if (shizukuStatus == AccessStatus.READY) "Shizuku READY" else "Shizuku ${shizukuStatus.name.lowercase()}"
        val ok = modeStatus == AccessStatus.READY || uidProbe?.exitCode == 0
        return DoctorCheck(
            id = "shell",
            label = "Shell & Shizuku",
            status = if (ok) DoctorStatus.PASS else DoctorStatus.WARN,
            detail = "${mode.name} ($uidText) · $shizukuNote",
            latencyMs = elapsed,
        )
    }

    private fun probeWorkspace(workspace: File): DoctorCheck {
        val exists = workspace.exists() || workspace.mkdirs()
        val writable = exists && workspace.canWrite()
        val freeBytes = runCatching { workspace.usableSpace }.getOrDefault(0L)
        val freeMb = freeBytes / (1024L * 1024L)
        val freeLabel = if (freeMb >= 1024L) {
            String.format(Locale.US, "%.1f GB free", freeMb / 1024.0)
        } else {
            "$freeMb MB free"
        }
        return when {
            !writable -> DoctorCheck(
                id = "workspace",
                label = "Workspace & Storage",
                status = DoctorStatus.FAIL,
                detail = "Directory not writable (${workspace.path})",
            )
            freeMb < LOW_STORAGE_MB -> DoctorCheck(
                id = "workspace",
                label = "Workspace & Storage",
                status = DoctorStatus.WARN,
                detail = "Writable, low disk space ($freeLabel)",
            )
            else -> DoctorCheck(
                id = "workspace",
                label = "Workspace & Storage",
                status = DoctorStatus.PASS,
                detail = "Writable · $freeLabel",
            )
        }
    }

    private fun probeMcp(current: com.kendoxion.kx3ag.data.settings.AppSettings): DoctorCheck {
        val enabled = current.tools.mcpServers.count { it.enabled }
        val liveTools = runCatching { mcp.tools().size }.getOrDefault(0)
        return when {
            enabled == 0 -> DoctorCheck(
                id = "mcp",
                label = "MCP Servers",
                status = DoctorStatus.PASS,
                detail = "0 enabled (idle)",
            )
            liveTools > 0 -> DoctorCheck(
                id = "mcp",
                label = "MCP Servers",
                status = DoctorStatus.PASS,
                detail = "$enabled enabled · $liveTools connected tools",
            )
            else -> DoctorCheck(
                id = "mcp",
                label = "MCP Servers",
                status = DoctorStatus.WARN,
                detail = "$enabled enabled · 0 tools connected yet",
            )
        }
    }

    private suspend fun probeDatabase(): DoctorCheck = withContext(Dispatchers.IO) {
        val t0 = System.currentTimeMillis()
        runCatching {
            val chatCount = chats.observeSummaries().first().size
            val memoryCount = memories.all.first().size
            val elapsed = (System.currentTimeMillis() - t0).coerceAtLeast(1L)
            DoctorCheck(
                id = "database",
                label = "Room DB & Memory Index",
                status = DoctorStatus.PASS,
                detail = "$chatCount chats · $memoryCount memories indexed",
                latencyMs = elapsed,
            )
        }.getOrElse { err ->
            DoctorCheck(
                id = "database",
                label = "Room DB & Memory Index",
                status = DoctorStatus.FAIL,
                detail = err.message?.take(80) ?: "Database query failed",
            )
        }
    }

    companion object {
        const val NAME = "doctor"
        private const val GATEWAY_TIMEOUT_MS = 8_000L
        private const val PYTHON_TIMEOUT_MS = 8_000L
        private const val SHELL_TIMEOUT_MS = 4_000L
        private const val LOW_STORAGE_MB = 200L
    }
}
