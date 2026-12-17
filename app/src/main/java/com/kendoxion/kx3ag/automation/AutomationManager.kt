package com.kendoxion.kx3ag.automation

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
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import java.io.File
import java.util.UUID

@Serializable
enum class AutomationKind { SHELL, AI_PROMPT }

@Serializable
data class ScheduledAutomation(
    val id: String = "",
    val name: String = "",
    val kind: AutomationKind = AutomationKind.SHELL,
    val payload: String = "",
    val intervalMinutes: Int = 60,
    val enabled: Boolean = true,
    val lastRunAtMs: Long = 0L,
    val lastStatus: String = "",
    val lastOutput: String = "",
)

@Serializable
private data class AutomationSnapshot(
    val tasks: List<ScheduledAutomation> = emptyList(),
)

/**
 * Persistent cron-style Scheduled Automation engine supporting recurring shell scripts
 * (in Linux or Sandbox) and recurring AI prompts (using Local GGUF or Cloud AI).
 */
class AutomationManager(
    private val storeFile: File,
    private val shellAccess: ShellAccess,
    private val settings: SettingsRepository,
    private val completions: ChatCompletionClient,
    private val scope: CoroutineScope,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val _tasks = MutableStateFlow(load())
    val tasks: StateFlow<List<ScheduledAutomation>> = _tasks.asStateFlow()

    init {
        scope.launch(Dispatchers.IO) {
            while (isActive) {
                delay(TICK_MS)
                val now = System.currentTimeMillis()
                val due = _tasks.value.filter { task ->
                    task.enabled && (now - task.lastRunAtMs) >= (task.intervalMinutes.coerceAtLeast(1) * 60_000L)
                }
                for (task in due) {
                    runCatching { runNow(task.id) }
                }
            }
        }
    }

    private fun load(): List<ScheduledAutomation> = runCatching {
        if (!storeFile.exists()) return emptyList()
        json.decodeFromString(AutomationSnapshot.serializer(), storeFile.readText()).tasks
    }.getOrDefault(emptyList())

    fun upsert(task: ScheduledAutomation): ScheduledAutomation {
        val clean = task.copy(
            id = task.id.ifBlank { "auto-${UUID.randomUUID().toString().take(8)}" },
            name = task.name.trim().ifBlank { "Automation" },
            payload = task.payload.trim(),
            intervalMinutes = task.intervalMinutes.coerceIn(1, 10_080),
        )
        val updated = (_tasks.value.filterNot { it.id == clean.id } + clean).sortedBy { it.name.lowercase() }
        _tasks.value = updated
        persist(updated)
        return clean
    }

    fun toggle(id: String, enabled: Boolean) {
        val updated = _tasks.value.map { if (it.id == id) it.copy(enabled = enabled) else it }
        _tasks.value = updated
        persist(updated)
    }

    fun delete(id: String) {
        val updated = _tasks.value.filterNot { it.id == id }
        _tasks.value = updated
        persist(updated)
    }

    suspend fun runNow(id: String): ScheduledAutomation = withContext(Dispatchers.IO) {
        val task = _tasks.value.firstOrNull { it.id == id }
            ?: throw IllegalArgumentException("Automation '$id' not found")
        val redact = isRedactionEnabled()
        val now = System.currentTimeMillis()
        val (status, output) = try {
            when (task.kind) {
                AutomationKind.SHELL -> {
                    val mode = if (shellAccess.linux.status() == AccessStatus.READY) ShellMode.LINUX else ShellMode.SANDBOX
                    val res = shellAccess.shell(mode).run(task.payload, 60_000L)
                    val combined = listOf(res.stdout, res.stderr).filter { it.isNotBlank() }.joinToString("\n").take(3000)
                    val label = if (res.exitCode == 0) "OK (exit 0)" else "ERR (exit ${res.exitCode})"
                    label to SecretRedactor.redact(combined.ifBlank { "(no output)" }, redact)
                }
                AutomationKind.AI_PROMPT -> {
                    val current = settings.current()
                    val sel = current.activeSelection ?: error("No active AI model configured")
                    val provider = current.provider(sel.providerId) ?: error("Active provider missing")
                    val sb = StringBuilder()
                    completions.stream(
                        provider = provider,
                        model = sel.modelId,
                        turns = listOf(ChatTurn(ChatTurn.Role.USER, task.payload)),
                    ).collect { ev ->
                        if (ev is CompletionEvent.ContentDelta) sb.append(ev.text)
                    }
                    "OK (AI)" to SecretRedactor.redact(sb.toString().trim().take(3000), redact)
                }
            }
        } catch (e: Exception) {
            "FAILED" to (e.message ?: e.javaClass.simpleName)
        }
        val finished = task.copy(lastRunAtMs = now, lastStatus = status, lastOutput = output)
        upsert(finished)
    }

    private fun persist(list: List<ScheduledAutomation>) {
        runCatching {
            storeFile.parentFile?.mkdirs()
            val tmp = File(storeFile.parentFile, "${storeFile.name}.tmp")
            tmp.writeText(json.encodeToString(AutomationSnapshot.serializer(), AutomationSnapshot(list)))
            tmp.renameTo(storeFile)
        }
    }

    companion object {
        private const val TICK_MS = 60_000L
    }
}

class ScheduleAutomationTool(
    private val automations: AutomationManager,
) : Tool {
    override val defaultPermission = ToolPermission.ASK

    override val spec = ToolSpec(
        name = NAME,
        description = "Create, list, run now, or delete recurring scheduled automations (periodic shell checks or AI prompts).",
        parameters = objectSchema(required = listOf("action")) {
            stringProperty("action", "One of: create, list, run_now, delete")
            stringProperty("id", "Automation ID (for run_now or delete)")
            stringProperty("name", "Human-readable name (for create)")
            stringProperty("kind", "SHELL or AI_PROMPT (default SHELL)")
            stringProperty("payload", "Shell command or AI prompt text (for create)")
            integerProperty("interval_minutes", "Run interval in minutes (1 to 10080, default 60)", 1, 10080)
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome {
        val action = arguments.requireString("action").lowercase()
        return try {
            when (action) {
                "create" -> {
                    val name = arguments.requireString("name")
                    val payload = arguments.requireString("payload")
                    val kind = if (arguments.optionalString("kind")?.equals("AI_PROMPT", ignoreCase = true) == true) {
                        AutomationKind.AI_PROMPT
                    } else {
                        AutomationKind.SHELL
                    }
                    val interval = arguments.optionalInt("interval_minutes") ?: 60
                    val created = automations.upsert(
                        ScheduledAutomation(name = name, kind = kind, payload = payload, intervalMinutes = interval),
                    )
                    ToolOutcome("Created automation '${created.name}' (id=${created.id}, ${created.kind}, every ${created.intervalMinutes}m).")
                }
                "list" -> {
                    val list = automations.tasks.value
                    if (list.isEmpty()) ToolOutcome("No scheduled automations.")
                    else ToolOutcome(
                        list.joinToString("\n") { t ->
                            "- ${t.id} [${if (t.enabled) "ON" else "OFF"}] ${t.name} (${t.kind}, every ${t.intervalMinutes}m) last=${t.lastStatus.ifBlank { "never" }}"
                        },
                    )
                }
                "run_now" -> {
                    val id = arguments.requireString("id")
                    val res = automations.runNow(id)
                    ToolOutcome("Automation '${res.name}' -> ${res.lastStatus}\n---\n${res.lastOutput}")
                }
                "delete" -> {
                    val id = arguments.requireString("id")
                    automations.delete(id)
                    ToolOutcome("Deleted automation $id.")
                }
                else -> ToolOutcome.error("Unknown action '$action'. Use create, list, run_now, or delete.")
            }
        } catch (e: Exception) {
            ToolOutcome.error("schedule_automation failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    companion object {
        const val NAME = "schedule_automation"
    }
}
