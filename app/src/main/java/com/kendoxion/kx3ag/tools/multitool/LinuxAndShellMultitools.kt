package com.kendoxion.kx3ag.tools.multitool

import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.local.LocalLlamaEngine
import com.kendoxion.kx3ag.local.LocalModelStore
import com.kendoxion.kx3ag.system.shell.AccessStatus
import com.kendoxion.kx3ag.system.shell.ShellAccess
import com.kendoxion.kx3ag.terminal.TerminalSessionManager
import com.kendoxion.kx3ag.tools.SecretRedactor
import com.kendoxion.kx3ag.tools.Tool
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.booleanProperty
import com.kendoxion.kx3ag.tools.integerProperty
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalBoolean
import com.kendoxion.kx3ag.tools.optionalInt
import com.kendoxion.kx3ag.tools.optionalString
import com.kendoxion.kx3ag.tools.requireString
import com.kendoxion.kx3ag.tools.stringProperty
import kotlinx.serialization.json.JsonObject

/**
 * Installs or searches Alpine Linux packages inside the embedded Linux environment (`apk`).
 */
class PkgInstallTool(
    private val shellAccess: ShellAccess,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) : Tool {
    override val defaultPermission = ToolPermission.ASK
    override val timeoutMs = 300_000L

    override val spec = ToolSpec(
        name = NAME,
        description = "Install or search packages in the embedded Alpine Linux environment using apk (e.g. git, python3, nodejs, ffmpeg, jq, curl, gcc).",
        parameters = objectSchema(required = listOf("action")) {
            stringProperty("action", "One of: install, search, list_installed")
            stringProperty("packages", "Space-separated package names (for install) or search query (for search)")
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome {
        val action = arguments.requireString("action").lowercase()
        val raw = arguments.optionalString("packages").orEmpty()
        val redact = isRedactionEnabled()

        return try {
            when (action) {
                "install" -> {
                    val list = raw.split(Regex("\\s+")).filter(String::isNotBlank)
                    if (list.isEmpty()) return ToolOutcome.error("Provide space-separated package names in 'packages'.")
                    val res = shellAccess.linux.installRawPackages(list)
                    val out = SecretRedactor.redact(listOf(res.stdout, res.stderr).filter { it.isNotBlank() }.joinToString("\n"), redact)
                    if (res.exitCode == 0) ToolOutcome("Exit code: 0\nInstalled: ${list.joinToString(", ")}\n${out.takeLast(2500)}")
                    else ToolOutcome.error("Exit code: ${res.exitCode}\n${out.takeLast(2500)}")
                }
                "search" -> {
                    if (shellAccess.linux.status() != AccessStatus.READY) {
                        return ToolOutcome.error("Linux environment is not installed yet. Call action='install' or install Alpine Linux first.")
                    }
                    val safeQuery = raw.replace(Regex("[^a-zA-Z0-9._+-]"), "")
                    val res = shellAccess.linux.run("apk search -v '$safeQuery' | head -n 40", 30_000L)
                    ToolOutcome(SecretRedactor.redact(res.stdout.ifBlank { res.stderr }.ifBlank { "No matching packages." }, redact))
                }
                "list_installed" -> {
                    if (shellAccess.linux.status() != AccessStatus.READY) {
                        return ToolOutcome("Linux environment is not installed.")
                    }
                    val res = shellAccess.linux.run("apk info | sort", 20_000L)
                    ToolOutcome(res.stdout.ifBlank { "No packages listed." })
                }
                else -> ToolOutcome.error("Unknown action '$action'. Use install, search, or list_installed.")
            }
        } catch (e: Exception) {
            ToolOutcome.error("pkg_install failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    companion object {
        const val NAME = "pkg_install"
    }
}

/**
 * Starts, polls, lists, or stops long-running background shell jobs (e.g. web servers, watchers, builds).
 */
class BgShellTool(
    private val terminals: TerminalSessionManager,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) : Tool {
    override val defaultPermission = ToolPermission.ASK

    override val spec = ToolSpec(
        name = NAME,
        description = "Manage long-running background shell jobs (start a dev server or watcher, poll live logs, list jobs, or stop a job).",
        parameters = objectSchema(required = listOf("action")) {
            stringProperty("action", "One of: start, poll, stop, list")
            stringProperty("command", "Shell command to run (required for action='start')")
            stringProperty("job_id", "Background job ID (required for poll/stop)")
            booleanProperty("use_linux", "Run inside embedded Alpine Linux if installed (default true)")
            integerProperty("tail_chars", "Max characters of recent output to return (default 3500)", 200, 16000)
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome {
        val action = arguments.requireString("action").lowercase()
        val redact = isRedactionEnabled()
        return try {
            when (action) {
                "start" -> {
                    val cmd = arguments.requireString("command")
                    val useLinux = arguments.optionalBoolean("use_linux") ?: true
                    val info = terminals.startBgJob(cmd, useLinux)
                    ToolOutcome("Started background job ${info.id} (${info.mode}): `${info.command}`")
                }
                "poll" -> {
                    val id = arguments.requireString("job_id")
                    val tail = arguments.optionalInt("tail_chars") ?: 3500
                    val info = terminals.pollBgJob(id, tailChars = tail, redact = redact)
                        ?: return ToolOutcome.error("Background job '$id' not found.")
                    val status = if (info.running) "RUNNING" else "EXITED (${info.exitCode})"
                    ToolOutcome("Job ${info.id} [$status] (${info.mode}): `${info.command}`\n---\n${info.outputTail.ifBlank { "(no output yet)" }}")
                }
                "stop" -> {
                    val id = arguments.requireString("job_id")
                    if (terminals.stopBgJob(id)) ToolOutcome("Stopped background job $id.")
                    else ToolOutcome.error("Background job '$id' not found.")
                }
                "list" -> {
                    val jobs = terminals.listBgJobs(redact = redact)
                    if (jobs.isEmpty()) ToolOutcome("No background shell jobs.")
                    else ToolOutcome(
                        jobs.joinToString("\n") { j ->
                            val st = if (j.running) "RUNNING" else "EXIT ${j.exitCode}"
                            "- ${j.id} [$st] (${j.mode}): ${j.command}"
                        },
                    )
                }
                else -> ToolOutcome.error("Unknown action '$action'. Use start, poll, stop, or list.")
            }
        } catch (e: Exception) {
            ToolOutcome.error("bg_shell failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    companion object {
        const val NAME = "bg_shell"
    }
}

/**
 * Reports instant live environment status: Linux rootfs, installed packs, Root/Shizuku,
 * Local llama.cpp Vulkan/CPU engine, installed GGUF count, and background shell jobs.
 */
class EnvStatusTool(
    private val shellAccess: ShellAccess,
    private val localModels: LocalModelStore,
    private val localEngine: LocalLlamaEngine,
    private val terminals: TerminalSessionManager,
) : Tool {
    override val defaultPermission = ToolPermission.AUTO

    override val spec = ToolSpec(
        name = NAME,
        description = "Inspect InvokerKX3 runtime environment: Alpine Linux status, installed library packs, Shizuku/Root/Termux, Local llama.cpp Vulkan GPU/CPU hardware, GGUF models, and active background jobs.",
        parameters = objectSchema(required = emptyList()) {},
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome {
        val linuxStatus = shellAccess.linux.status()
        val packs = shellAccess.linux.installedPacks()
        val shizuku = shellAccess.shizuku.status()
        val termux = shellAccess.termux.status()
        val rt = localEngine.probeHardware()
        val models = localModels.models.value
        val activeBg = terminals.activeBgCount()
        val report = buildString {
            appendLine("## InvokerKX3 Environment Status")
            appendLine("- **Workspace:** `${shellAccess.workspace.absolutePath}`")
            appendLine("- **Embedded Linux (Alpine proot):** `$linuxStatus` (packs: ${packs.joinToString(", ").ifBlank { "none" }})")
            appendLine("- **Shizuku:** `$shizuku` | **Termux:** `$termux`")
            appendLine("- **Local LLM Engine (`llama.cpp`):** nativeReady=${rt.nativeReady}, vulkanGpu=${if (rt.vulkanAvailable) rt.gpuDeviceName else "unavailable"}, cpuCores=${rt.cpuCores}")
            appendLine("- **Device RAM:** ${rt.availableRamMb} MB free / ${rt.totalRamMb} MB total")
            appendLine("- **Installed Offline GGUF Models (${models.size}):** ${models.joinToString(", ") { "${it.displayName} (${it.quantization})" }.ifBlank { "none" }}")
            appendLine("- **Active Background Shell Jobs:** $activeBg")
        }
        return ToolOutcome(report)
    }

    companion object {
        const val NAME = "env_status"
    }
}
