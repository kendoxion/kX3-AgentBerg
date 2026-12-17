package com.kendoxion.kx3ag.tools.multitool

import com.kendoxion.kx3ag.data.settings.SettingsRepository
import com.kendoxion.kx3ag.data.settings.ShellMode
import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ChatCompletionClient
import com.kendoxion.kx3ag.llm.ChatTurn
import com.kendoxion.kx3ag.llm.CompletionEvent
import com.kendoxion.kx3ag.llm.ToolSpec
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
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.security.cert.X509Certificate
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * Reads live Android logcat logs (via Shizuku, Root, or app-local logcat fallback).
 */
class LogcatTool(
    private val shellAccess: ShellAccess,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) : Tool {
    override val defaultPermission = ToolPermission.AUTO

    override val spec = ToolSpec(
        name = NAME,
        description = "Read recent Android logcat entries (optionally filtered by tag, priority V/D/I/W/E, or substring). Uses Shizuku/Root for system-wide logs or falls back to app logs.",
        parameters = objectSchema(required = emptyList()) {
            integerProperty("lines", "Number of recent log lines (default 100)", 10, 500)
            stringProperty("tag", "Optional logcat tag filter (e.g. Kx3LocalLLM or AndroidRuntime)")
            stringProperty("priority", "Minimum log level: V, D, I, W, E (default I)")
            stringProperty("query", "Optional case-insensitive text filter")
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome {
        val lines = (arguments.optionalInt("lines") ?: 100).coerceIn(10, 500)
        val tag = arguments.optionalString("tag")?.replace(Regex("[^A-Za-z0-9_.-]"), "")
        val prio = arguments.optionalString("priority")?.uppercase()?.take(1)?.takeIf { it in listOf("V", "D", "I", "W", "E") } ?: "I"
        val query = arguments.optionalString("query")
        val redact = isRedactionEnabled()

        val filter = if (!tag.isNullOrBlank()) "$tag:$prio *:S" else "*:$prio"
        val cmd = "logcat -d -v time -t $lines $filter"

        return try {
            val mode = when {
                shellAccess.shizuku.status() == AccessStatus.READY -> ShellMode.SHIZUKU
                settings.access.usesRoot -> ShellMode.ROOT
                else -> ShellMode.SANDBOX
            }
            val res = shellAccess.shell(mode).run(cmd, 15_000L)
            val raw = res.stdout.ifBlank { res.stderr }
            val filtered = if (!query.isNullOrBlank()) {
                raw.lineSequence().filter { it.contains(query, ignoreCase = true) }.joinToString("\n")
            } else {
                raw
            }
            val safe = SecretRedactor.redact(filtered.takeLast(8000).ifBlank { "(no matching logcat lines)" }, redact)
            ToolOutcome("logcat ($mode, last $lines lines):\n$safe")
        } catch (e: Exception) {
            ToolOutcome.error("logcat_read failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    companion object {
        const val NAME = "logcat_read"
    }
}

/**
 * Pure-Kotlin Network Diagnostics Multitool: DNS lookup, TCP port probe, TLS certificate inspector, and local LAN interfaces.
 */
class NetDiagTool : Tool {
    override val defaultPermission = ToolPermission.AUTO

    override val spec = ToolSpec(
        name = NAME,
        description = "Network diagnostic multitool: dns (resolve host IPs), tcp_port (probe TCP host:port latency), tls_cert (inspect HTTPS certificate subject & expiry), lan_info (device IPv4/IPv6 addresses).",
        parameters = objectSchema(required = listOf("action")) {
            stringProperty("action", "One of: dns, tcp_port, tls_cert, lan_info")
            stringProperty("host", "Target hostname or IP (required for dns, tcp_port, tls_cert)")
            integerProperty("port", "Target TCP port (default 443)", 1, 65535)
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val action = arguments.requireString("action").lowercase()
        try {
            when (action) {
                "dns" -> {
                    val host = arguments.requireString("host")
                    val start = System.currentTimeMillis()
                    val addrs = InetAddress.getAllByName(host)
                    val ms = System.currentTimeMillis() - start
                    val list = addrs.joinToString("\n") { "- ${it.hostAddress} (${it.canonicalHostName})" }
                    ToolOutcome("DNS lookup for $host (${ms} ms):\n$list")
                }
                "tcp_port" -> {
                    val host = arguments.requireString("host")
                    val port = arguments.optionalInt("port") ?: 443
                    val start = System.currentTimeMillis()
                    Socket().use { s -> s.connect(InetSocketAddress(host, port), 5_000) }
                    val ms = System.currentTimeMillis() - start
                    ToolOutcome("TCP $host:$port is OPEN (connected in $ms ms).")
                }
                "tls_cert" -> {
                    val host = arguments.requireString("host")
                    val port = arguments.optionalInt("port") ?: 443
                    val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
                    (factory.createSocket(host, port) as SSLSocket).use { ssl ->
                        ssl.soTimeout = 6_000
                        ssl.startHandshake()
                        val cert = ssl.session.peerCertificates.firstOrNull() as? X509Certificate
                            ?: return@withContext ToolOutcome.error("No X.509 certificate presented by $host:$port")
                        ToolOutcome(
                            buildString {
                                appendLine("TLS Certificate for $host:$port")
                                appendLine("- Protocol: ${ssl.session.protocol} | Cipher: ${ssl.session.cipherSuite}")
                                appendLine("- Subject: ${cert.subjectX500Principal.name}")
                                appendLine("- Issuer: ${cert.issuerX500Principal.name}")
                                appendLine("- Valid From: ${cert.notBefore}")
                                appendLine("- Valid Until: ${cert.notAfter}")
                            },
                        )
                    }
                }
                "lan_info" -> {
                    val lines = mutableListOf<String>()
                    val interfaces = NetworkInterface.getNetworkInterfaces()
                    while (interfaces != null && interfaces.hasMoreElements()) {
                        val nif = interfaces.nextElement()
                        if (!nif.isUp || nif.isLoopback) continue
                        val addrs = nif.inetAddresses.toList().mapNotNull { it.hostAddress?.substringBefore('%') }
                        if (addrs.isNotEmpty()) lines += "- ${nif.name}: ${addrs.joinToString(", ")}"
                    }
                    ToolOutcome(if (lines.isEmpty()) "No active non-loopback network interfaces found." else "Active Interfaces:\n${lines.joinToString("\n")}")
                }
                else -> ToolOutcome.error("Unknown net_diag action '$action'. Use dns, tcp_port, tls_cert, or lan_info.")
            }
        } catch (e: Exception) {
            ToolOutcome.error("net_diag ($action) failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    companion object {
        const val NAME = "net_diag"
    }
}

/**
 * Named zip-based Workspace Checkpoints: snapshot and rollback workspace directories cleanly.
 */
class WorkspaceCheckpointTool(
    private val workspaceDir: File,
    private val checkpointsDir: File,
) : Tool {
    override val defaultPermission = ToolPermission.ASK

    override val spec = ToolSpec(
        name = NAME,
        description = "Create, list, restore, or delete named zip checkpoints of the workspace directory for safe rollbacks.",
        parameters = objectSchema(required = listOf("action")) {
            stringProperty("action", "One of: save, list, restore, delete")
            stringProperty("name", "Checkpoint name (alphanumeric, dashes, underscores)")
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome = withContext(Dispatchers.IO) {
        val action = arguments.requireString("action").lowercase()
        checkpointsDir.mkdirs()
        try {
            when (action) {
                "save" -> {
                    val name = sanitizeName(arguments.requireString("name"))
                    val zipFile = File(checkpointsDir, "$name.zip")
                    val count = saveCheckpoint(workspaceDir, zipFile)
                    ToolOutcome("Saved workspace checkpoint '$name' ($count files, ${zipFile.length() / 1024} KB).")
                }
                "list" -> {
                    val files = checkpointsDir.listFiles { f -> f.isFile && f.name.endsWith(".zip") }
                        ?.sortedByDescending { it.lastModified() }
                        .orEmpty()
                    if (files.isEmpty()) ToolOutcome("No workspace checkpoints saved yet.")
                    else ToolOutcome(files.joinToString("\n") { "- ${it.name.removeSuffix(".zip")} (${it.length() / 1024} KB)" })
                }
                "restore" -> {
                    val name = sanitizeName(arguments.requireString("name"))
                    val zipFile = File(checkpointsDir, "$name.zip")
                    if (!zipFile.exists()) return@withContext ToolOutcome.error("Checkpoint '$name' does not exist.")
                    val restored = restoreCheckpoint(zipFile, workspaceDir)
                    ToolOutcome("Restored checkpoint '$name' ($restored files written to workspace).")
                }
                "delete" -> {
                    val name = sanitizeName(arguments.requireString("name"))
                    val zipFile = File(checkpointsDir, "$name.zip")
                    if (zipFile.delete()) ToolOutcome("Deleted checkpoint '$name'.")
                    else ToolOutcome.error("Checkpoint '$name' not found.")
                }
                else -> ToolOutcome.error("Unknown action '$action'. Use save, list, restore, or delete.")
            }
        } catch (e: Exception) {
            ToolOutcome.error("workspace_checkpoint failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    companion object {
        const val NAME = "workspace_checkpoint"
        private const val MAX_FILE_BYTES = 16L * 1024L * 1024L

        fun sanitizeName(raw: String): String =
            raw.trim().replace(Regex("[^A-Za-z0-9._-]"), "_").take(48).ifBlank { "checkpoint" }

        fun saveCheckpoint(workspace: File, targetZip: File): Int {
            workspace.mkdirs()
            targetZip.parentFile?.mkdirs()
            val rootPath = workspace.canonicalFile.toPath()
            var count = 0
            ZipOutputStream(BufferedOutputStream(FileOutputStream(targetZip))).use { zos ->
                workspace.walkTopDown()
                    .onEnter { dir -> dir.name !in setOf(".git", "node_modules", "build", ".gradle") }
                    .forEach { file ->
                        if (file.isFile && file.length() <= MAX_FILE_BYTES) {
                            val rel = rootPath.relativize(file.canonicalFile.toPath()).toString().replace('\\', '/')
                            zos.putNextEntry(ZipEntry(rel))
                            BufferedInputStream(FileInputStream(file)).use { it.copyTo(zos) }
                            zos.closeEntry()
                            count++
                        }
                    }
            }
            return count
        }

        fun restoreCheckpoint(zipFile: File, workspace: File): Int {
            workspace.mkdirs()
            val canonicalRoot = workspace.canonicalFile
            var count = 0
            ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
                while (true) {
                    val entry = zis.nextEntry ?: break
                    if (entry.isDirectory) continue
                    val out = File(canonicalRoot, entry.name)
                    if (!out.canonicalFile.path.startsWith(canonicalRoot.path)) continue // Zip-Slip guard
                    out.parentFile?.mkdirs()
                    FileOutputStream(out).use { zis.copyTo(it) }
                    count++
                }
            }
            return count
        }
    }
}

/**
 * Spawns an isolated one-shot subagent turn to handle focused research, code review, or synthesis.
 */
class SubagentSpawnTool(
    private val settings: SettingsRepository,
    private val completions: ChatCompletionClient,
) : Tool {
    override val defaultPermission = ToolPermission.AUTO
    override val timeoutMs = 120_000L

    override val spec = ToolSpec(
        name = NAME,
        description = "Delegate a focused task (code review, summarization, analysis, architecture check) to an isolated sub-agent and return its report.",
        parameters = objectSchema(required = listOf("role", "prompt")) {
            stringProperty("role", "Short sub-agent role (e.g. 'Security Reviewer', 'Code Analyst')")
            stringProperty("prompt", "Complete task brief and context for the sub-agent")
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome {
        val role = arguments.requireString("role")
        val prompt = arguments.requireString("prompt")
        return try {
            val current = this.settings.current()
            val sel = current.activeSelection
                ?: return ToolOutcome.error("No active model configured for sub-agent execution.")
            val provider = current.provider(sel.providerId)
                ?: return ToolOutcome.error("Active provider unavailable.")
            val turns = listOf(
                ChatTurn(ChatTurn.Role.SYSTEM, "You are an isolated sub-agent acting as: $role. Deliver a concise, evidence-grounded result."),
                ChatTurn(ChatTurn.Role.USER, prompt),
            )
            val sb = StringBuilder()
            completions.stream(provider, sel.modelId, turns).collect { ev ->
                if (ev is CompletionEvent.ContentDelta) sb.append(ev.text)
            }
            val result = sb.toString().trim().ifEmpty { "(sub-agent returned empty output)" }
            ToolOutcome("## Sub-Agent Report [$role]\n$result")
        } catch (e: Exception) {
            ToolOutcome.error("spawn_subagent failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    companion object {
        const val NAME = "spawn_subagent"
    }
}
