package com.kendoxion.kx3ag.ssh

import com.jcraft.jsch.ChannelExec
import com.jcraft.jsch.JSch
import com.jcraft.jsch.Session
import com.kendoxion.kx3ag.data.settings.SecretCipher
import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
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
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Properties
import java.util.UUID

@Serializable
data class SshProfile(
    val id: String = "",
    val name: String = "",
    val host: String = "",
    val port: Int = 22,
    val username: String = "root",
    val password: String = "",
    val privateKeyPem: String = "",
    val passphrase: String = "",
)

@Serializable
private data class SshProfileList(
    val profiles: List<SshProfile> = emptyList(),
)

data class SshExecResult(
    val exitCode: Int,
    val stdout: String,
    val stderr: String,
    val durationMs: Long,
)

/**
 * Encrypted SSH profile store & real JSch SSH command executor for remote Linux VPS/servers.
 */
class SshManager(
    private val storeFile: File,
    private val cipher: SecretCipher? = null,
) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val _profiles = MutableStateFlow(load())
    val profiles: StateFlow<List<SshProfile>> = _profiles.asStateFlow()

    private fun load(): List<SshProfile> = runCatching {
        if (!storeFile.exists()) return emptyList()
        val raw = storeFile.readText()
        val plain = cipher?.decrypt(raw) ?: raw
        json.decodeFromString(SshProfileList.serializer(), plain).profiles
    }.getOrDefault(emptyList())

    fun upsert(profile: SshProfile): SshProfile {
        val clean = profile.copy(
            id = profile.id.ifBlank { "ssh-${UUID.randomUUID().toString().take(8)}" },
            name = profile.name.trim().ifBlank { "${profile.username}@${profile.host}" },
            host = profile.host.trim(),
            port = profile.port.coerceIn(1, 65535),
            username = profile.username.trim().ifBlank { "root" },
        )
        val updated = (_profiles.value.filterNot { it.id == clean.id } + clean).sortedBy { it.name.lowercase() }
        _profiles.value = updated
        persist(updated)
        return clean
    }

    fun delete(id: String) {
        val updated = _profiles.value.filterNot { it.id == id }
        _profiles.value = updated
        persist(updated)
    }

    fun find(idOrName: String): SshProfile? = _profiles.value.firstOrNull {
        it.id.equals(idOrName, ignoreCase = true) ||
            it.name.equals(idOrName, ignoreCase = true) ||
            it.host.equals(idOrName, ignoreCase = true)
    }

    suspend fun testConnection(profile: SshProfile): SshExecResult =
        execOnProfile(profile, "uname -a && hostname && uptime", timeoutMs = 15_000L)

    suspend fun exec(profileIdOrName: String, command: String, timeoutMs: Long = 30_000L): SshExecResult {
        val profile = find(profileIdOrName)
            ?: throw IllegalArgumentException("SSH server '$profileIdOrName' not found. Add it in Multitool -> SSH Servers.")
        return execOnProfile(profile, command, timeoutMs)
    }

    suspend fun execOnProfile(profile: SshProfile, command: String, timeoutMs: Long = 30_000L): SshExecResult =
        withContext(Dispatchers.IO) {
            val started = System.currentTimeMillis()
            val jsch = JSch()
            if (profile.privateKeyPem.isNotBlank()) {
                val pass = profile.passphrase.takeIf { it.isNotEmpty() }?.toByteArray(Charsets.UTF_8)
                jsch.addIdentity(profile.id.ifBlank { "kx3-key" }, profile.privateKeyPem.toByteArray(Charsets.UTF_8), null, pass)
            }
            var session: Session? = null
            var channel: ChannelExec? = null
            try {
                session = jsch.getSession(profile.username, profile.host, profile.port)
                if (profile.password.isNotEmpty()) session.setPassword(profile.password)
                val cfg = Properties()
                cfg["StrictHostKeyChecking"] = "no"
                session.setConfig(cfg)
                session.connect(timeoutMs.coerceIn(5_000L, 30_000L).toInt())

                channel = session.openChannel("exec") as ChannelExec
                channel.setCommand(command)
                val stdout = ByteArrayOutputStream()
                val stderr = ByteArrayOutputStream()
                channel.setOutputStream(stdout)
                channel.setErrStream(stderr)
                channel.connect(timeoutMs.coerceIn(5_000L, 30_000L).toInt())

                val deadline = System.currentTimeMillis() + timeoutMs
                while (!channel.isClosed && System.currentTimeMillis() < deadline) {
                    Thread.sleep(40L)
                }
                val code = if (channel.isClosed) channel.exitStatus else -1
                SshExecResult(
                    exitCode = code,
                    stdout = stdout.toString("UTF-8").take(16_000),
                    stderr = stderr.toString("UTF-8").take(8_000),
                    durationMs = System.currentTimeMillis() - started,
                )
            } finally {
                runCatching { channel?.disconnect() }
                runCatching { session?.disconnect() }
            }
        }

    private fun persist(list: List<SshProfile>) {
        runCatching {
            storeFile.parentFile?.mkdirs()
            val plain = json.encodeToString(SshProfileList.serializer(), SshProfileList(list))
            val encoded = cipher?.encrypt(plain) ?: plain
            val tmp = File(storeFile.parentFile, "${storeFile.name}.tmp")
            tmp.writeText(encoded)
            tmp.renameTo(storeFile)
        }
    }
}

class SshExecTool(
    private val ssh: SshManager,
    private val isRedactionEnabled: suspend () -> Boolean = { true },
) : Tool {
    override val defaultPermission = ToolPermission.ASK
    override val timeoutMs = 60_000L

    override val spec = ToolSpec(
        name = NAME,
        description = "Execute shell commands on saved remote Linux/VPS servers over SSH or list configured SSH servers.",
        parameters = objectSchema(required = listOf("action")) {
            stringProperty("action", "One of: list_servers, exec")
            stringProperty("server", "Saved SSH server name, host, or ID (required for exec)")
            stringProperty("command", "Remote shell command to execute (required for exec)")
            integerProperty("timeout_sec", "Timeout in seconds (default 30)", 5, 120)
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings): ToolOutcome {
        val action = arguments.requireString("action").lowercase()
        val redact = isRedactionEnabled()
        return try {
            when (action) {
                "list_servers" -> {
                    val list = ssh.profiles.value
                    if (list.isEmpty()) ToolOutcome("No SSH servers configured yet. Add one in Multitool -> SSH Servers.")
                    else ToolOutcome(list.joinToString("\n") { "- ${it.name} (${it.username}@${it.host}:${it.port}) [id=${it.id}]" })
                }
                "exec" -> {
                    val server = arguments.requireString("server")
                    val cmd = arguments.requireString("command")
                    val timeout = (arguments.optionalInt("timeout_sec") ?: 30) * 1000L
                    val res = ssh.exec(server, cmd, timeout)
                    val combined = buildString {
                        appendLine("SSH Exit code: ${res.exitCode} (${res.durationMs} ms)")
                        if (res.stdout.isNotBlank()) appendLine(res.stdout.trimEnd())
                        if (res.stderr.isNotBlank()) {
                            appendLine("[stderr]")
                            appendLine(res.stderr.trimEnd())
                        }
                    }
                    val safe = SecretRedactor.redact(combined, redact)
                    if (res.exitCode == 0) ToolOutcome(safe) else ToolOutcome.error(safe)
                }
                else -> ToolOutcome.error("Unknown action '$action'. Use list_servers or exec.")
            }
        } catch (e: Exception) {
            ToolOutcome.error("ssh_exec failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    companion object {
        const val NAME = "ssh_exec"
    }
}
