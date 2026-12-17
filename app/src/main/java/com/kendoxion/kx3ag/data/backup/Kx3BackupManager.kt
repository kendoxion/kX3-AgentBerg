package com.kendoxion.kx3ag.data.backup

import com.kendoxion.kx3ag.BuildConfig
import com.kendoxion.kx3ag.data.chat.ChatRepository
import com.kendoxion.kx3ag.data.memory.ExportedMemory
import com.kendoxion.kx3ag.data.memory.MemoryMeta
import com.kendoxion.kx3ag.data.memory.MemoryStore
import com.kendoxion.kx3ag.data.settings.AgentSettings
import com.kendoxion.kx3ag.data.settings.AssistantSettings
import com.kendoxion.kx3ag.data.settings.ChatSettings
import com.kendoxion.kx3ag.data.settings.FallbackModelEntry
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.data.settings.McpServer
import com.kendoxion.kx3ag.data.settings.ModeSettings
import com.kendoxion.kx3ag.data.settings.NetworkSettings
import com.kendoxion.kx3ag.data.settings.NotificationSettings
import com.kendoxion.kx3ag.data.settings.ProfileProgress
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.data.settings.SettingsRepository
import com.kendoxion.kx3ag.skills.SkillStore
import com.kendoxion.kx3ag.tools.SecretRedactor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

data class BackupOptions(
    val includeChats: Boolean = true,
    val includeSettings: Boolean = true,
    val stripApiKeys: Boolean = true,
    val includeProfile: Boolean = true,
    val includeMemories: Boolean = true,
    val includeSkills: Boolean = true,
    val includeMcpServers: Boolean = true,
) {
    val hasAnySection: Boolean
        get() = includeChats || includeSettings || includeProfile || includeMemories || includeSkills || includeMcpServers
}

@Serializable
data class BackupManifest(
    val formatVersion: Int = CURRENT_FORMAT_VERSION,
    val appVersion: String = "",
    val createdAtMs: Long = 0L,
    val strippedSecrets: Boolean = true,
    val sections: Set<String> = emptySet(),
    val counts: Map<String, Int> = emptyMap(),
) {
    companion object {
        const val CURRENT_FORMAT_VERSION = 1
        const val SECTION_CHATS = "chats"
        const val SECTION_SETTINGS = "settings"
        const val SECTION_PROFILE = "profile"
        const val SECTION_MEMORIES = "memories"
        const val SECTION_SKILLS = "skills"
        const val SECTION_MCP = "mcp"
    }
}

@Serializable
data class BackupSettingsPayload(
    val providers: List<ProviderProfile> = emptyList(),
    val fallbackChain: List<FallbackModelEntry> = emptyList(),
    val agents: AgentSettings = AgentSettings(),
    val chat: ChatSettings = ChatSettings(),
    val network: NetworkSettings = NetworkSettings(),
    val ui: InterfaceSettings = InterfaceSettings(),
    val notifications: NotificationSettings = NotificationSettings(),
    val assistant: AssistantSettings = AssistantSettings(),
    val mode: ModeSettings = ModeSettings(),
)

@Serializable
data class BackupMemoriesPayload(
    val memories: List<ExportedMemory> = emptyList(),
    val metadata: Map<String, MemoryMeta> = emptyMap(),
)

data class BackupRestoreSummary(
    val manifest: BackupManifest,
    val chatsRestored: Int = 0,
    val settingsRestored: Boolean = false,
    val profileRestored: Boolean = false,
    val memoriesRestored: Int = 0,
    val skillsRestored: Int = 0,
    val mcpServersRestored: Int = 0,
)

class InvalidBackupException(message: String) : IOException(message)

/**
 * Pure-Kotlin manifest validator and secret-stripping sanitizer for `.kx3backup.zip` archives.
 */
object BackupSanitizer {
    val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        coerceInputValues = true
        prettyPrint = false
    }

    fun encodeManifest(manifest: BackupManifest): String =
        json.encodeToString(BackupManifest.serializer(), manifest)

    fun decodeAndValidateManifest(raw: String): BackupManifest {
        val parsed = try {
            json.decodeFromString(BackupManifest.serializer(), raw)
        } catch (e: Exception) {
            throw InvalidBackupException("Corrupted backup manifest: ${e.message}")
        }
        if (parsed.formatVersion < 1 || parsed.formatVersion > BackupManifest.CURRENT_FORMAT_VERSION) {
            throw InvalidBackupException("Unsupported backup format version ${parsed.formatVersion}")
        }
        if (parsed.sections.isEmpty()) {
            throw InvalidBackupException("Backup archive contains no restorable sections")
        }
        return parsed
    }

    fun stripProviderSecrets(provider: ProviderProfile): ProviderProfile = provider.copy(
        apiKey = "",
        extraApiKeys = emptyList(),
        chatGptAuth = null,
        extraHeaders = provider.extraHeaders.map { entry ->
            if (isSensitiveHeader(entry.name)) entry.copy(value = "") else entry.copy(value = SecretRedactor.redact(entry.value))
        },
        customHeaders = provider.customHeaders.mapValues { (k, v) ->
            if (isSensitiveHeader(k)) "" else SecretRedactor.redact(v)
        },
    )

    fun stripMcpSecrets(server: McpServer): McpServer = server.withoutTokenValues().copy(
        apiKey = "",
        headers = server.headers.map { entry ->
            if (isSensitiveHeader(entry.name)) entry.copy(value = "") else entry.copy(value = SecretRedactor.redact(entry.value))
        },
    )

    private fun isSensitiveHeader(name: String): Boolean {
        val lower = name.lowercase()
        return lower.contains("auth") || lower.contains("key") || lower.contains("token") || lower.contains("secret") || lower.contains("cookie")
    }
}

/**
 * Streaming single-file `.kx3backup.zip` manager backed by SAF `OutputStream` / `InputStream`.
 * Validates manifest format before applying any state so corrupted files never harm live data.
 */
class Kx3BackupManager(
    private val chats: ChatRepository,
    private val settings: SettingsRepository,
    private val memories: MemoryStore,
    private val skills: SkillStore,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val json = BackupSanitizer.json

    suspend fun exportTo(output: OutputStream, options: BackupOptions): BackupManifest = withContext(Dispatchers.IO) {
        require(options.hasAnySection) { "Select at least one backup section" }
        val current = settings.current()
        val sections = LinkedHashSet<String>()
        val counts = LinkedHashMap<String, Int>()

        val chatSummaries = if (options.includeChats) chats.observeSummaries().first().filter { it.trashedAt == null } else emptyList()
        val allMemories = if (options.includeMemories) memories.all.first() else emptyList()
        val skillFiles = if (options.includeSkills) collectSkillFiles(skills.rootDirectory) else emptyList()
        val mcpList = if (options.includeMcpServers) {
            current.tools.mcpServers.map { if (options.stripApiKeys) BackupSanitizer.stripMcpSecrets(it) else it }
        } else {
            emptyList()
        }

        if (options.includeChats) {
            sections += BackupManifest.SECTION_CHATS
            counts[BackupManifest.SECTION_CHATS] = chatSummaries.size
        }
        if (options.includeSettings) {
            sections += BackupManifest.SECTION_SETTINGS
            counts["providers"] = current.providers.size
        }
        if (options.includeProfile) {
            sections += BackupManifest.SECTION_PROFILE
            counts["xp"] = current.profile.totalXp.toInt().coerceAtLeast(0)
        }
        if (options.includeMemories) {
            sections += BackupManifest.SECTION_MEMORIES
            counts[BackupManifest.SECTION_MEMORIES] = allMemories.size
        }
        if (options.includeSkills) {
            sections += BackupManifest.SECTION_SKILLS
            counts[BackupManifest.SECTION_SKILLS] = skillFiles.map { it.first.substringBefore('/') }.distinct().size
        }
        if (options.includeMcpServers) {
            sections += BackupManifest.SECTION_MCP
            counts[BackupManifest.SECTION_MCP] = mcpList.size
        }

        val manifest = BackupManifest(
            formatVersion = BackupManifest.CURRENT_FORMAT_VERSION,
            appVersion = BuildConfig.VERSION_NAME,
            createdAtMs = clock(),
            strippedSecrets = options.stripApiKeys,
            sections = sections,
            counts = counts,
        )

        ZipOutputStream(output).use { zip ->
            zip.putUtf8(ENTRY_MANIFEST, BackupSanitizer.encodeManifest(manifest))

            if (options.includeChats && chatSummaries.isNotEmpty()) {
                val chatZipBytes = ByteArrayOutputStream()
                chats.exportTo(chatSummaries.map { it.id }, chatZipBytes, redactSecrets = options.stripApiKeys)
                zip.putBytes(ENTRY_CHATS_ZIP, chatZipBytes.toByteArray())
            }

            if (options.includeSettings) {
                val providers = current.providers.map {
                    if (options.stripApiKeys) BackupSanitizer.stripProviderSecrets(it) else it
                }
                val payload = BackupSettingsPayload(
                    providers = providers,
                    fallbackChain = current.fallbackChain.map(FallbackModelEntry::of),
                    agents = current.agents,
                    chat = current.chat,
                    network = current.network,
                    ui = current.ui,
                    notifications = current.notifications,
                    assistant = current.assistant,
                    mode = current.mode,
                )
                zip.putUtf8(ENTRY_SETTINGS, json.encodeToString(BackupSettingsPayload.serializer(), payload))
            }

            if (options.includeProfile) {
                zip.putUtf8(ENTRY_PROFILE, json.encodeToString(ProfileProgress.serializer(), current.profile))
            }

            if (options.includeMemories) {
                val exported = allMemories.map { ExportedMemory(it.id, it.tier, it.title, it.content, it.createdAt, it.updatedAt) }
                val payload = BackupMemoriesPayload(
                    memories = exported,
                    metadata = memories.metaSnapshot(),
                )
                zip.putUtf8(ENTRY_MEMORIES, json.encodeToString(BackupMemoriesPayload.serializer(), payload))
            }

            if (options.includeMcpServers) {
                zip.putUtf8(ENTRY_MCP, json.encodeToString(ListSerializer(McpServer.serializer()), mcpList))
            }

            if (options.includeSkills) {
                for ((relPath, file) in skillFiles) {
                    zip.putNextEntry(ZipEntry("$ENTRY_SKILLS_PREFIX$relPath"))
                    file.inputStream().use { it.copyTo(zip) }
                    zip.closeEntry()
                }
            }
        }
        manifest
    }

    suspend fun importFrom(input: InputStream, options: BackupOptions = BackupOptions()): BackupRestoreSummary = withContext(Dispatchers.IO) {
        val entries = LinkedHashMap<String, ByteArray>()
        val skillEntries = LinkedHashMap<String, ByteArray>()
        ZipInputStream(input).use { zip ->
            var entry = zip.nextEntry
            while (entry != null) {
                if (!entry.isDirectory) {
                    val name = entry.name
                    if (name.startsWith(ENTRY_SKILLS_PREFIX)) {
                        val rel = name.removePrefix(ENTRY_SKILLS_PREFIX)
                        if (rel.isNotBlank() && !rel.contains("..")) {
                            skillEntries[rel] = zip.readBytes()
                        }
                    } else if (name in KNOWN_ENTRIES) {
                        entries[name] = zip.readBytes()
                    }
                }
                entry = zip.nextEntry
            }
        }

        val manifestRaw = entries[ENTRY_MANIFEST]?.decodeToString()
            ?: throw InvalidBackupException("Not a valid InvokerKX3 backup archive (missing manifest.json)")
        val manifest = BackupSanitizer.decodeAndValidateManifest(manifestRaw)

        var chatsRestored = 0
        var settingsRestored = false
        var profileRestored = false
        var memoriesRestored = 0
        var skillsRestored = 0
        var mcpRestored = 0

        if (options.includeSettings && entries.containsKey(ENTRY_SETTINGS)) {
            val payload = json.decodeFromString(BackupSettingsPayload.serializer(), entries.getValue(ENTRY_SETTINGS).decodeToString())
            val existingProviders = settings.current().providers.associateBy { it.id }
            payload.providers.forEach { incoming ->
                val keptKey = if (incoming.apiKey.isBlank()) existingProviders[incoming.id]?.apiKey.orEmpty() else incoming.apiKey
                val keptExtras = if (incoming.extraApiKeys.isEmpty()) existingProviders[incoming.id]?.extraApiKeys.orEmpty() else incoming.extraApiKeys
                settings.upsertProvider(incoming.copy(apiKey = keptKey, extraApiKeys = keptExtras))
            }
            if (payload.fallbackChain.isNotEmpty()) {
                settings.updateFallbackChain(payload.fallbackChain.map(FallbackModelEntry::toSelection))
            }
            settings.updateAgents { payload.agents }
            settings.updateChat { payload.chat }
            settings.updateNetwork(payload.network)
            settings.updateInterface { payload.ui }
            settings.updateNotifications { payload.notifications }
            settings.updateAssistant { payload.assistant }
            settings.updateMode { payload.mode }
            settingsRestored = true
        }

        if (options.includeProfile && entries.containsKey(ENTRY_PROFILE)) {
            val profile = json.decodeFromString(ProfileProgress.serializer(), entries.getValue(ENTRY_PROFILE).decodeToString())
            settings.updateProfile { profile }
            profileRestored = true
        }

        if (options.includeMcpServers && entries.containsKey(ENTRY_MCP)) {
            val servers = json.decodeFromString(ListSerializer(McpServer.serializer()), entries.getValue(ENTRY_MCP).decodeToString())
            settings.updateTools { tools ->
                val existing = tools.mcpServers.associateBy { it.id }
                val merged = servers.map { incoming ->
                    val prev = existing[incoming.id]
                    incoming.copy(
                        apiKey = incoming.apiKey.ifBlank { prev?.apiKey.orEmpty() },
                        oauth = incoming.oauth ?: prev?.oauth,
                    )
                }
                tools.copy(mcpServers = merged)
            }
            mcpRestored = servers.size
        }

        if (options.includeMemories && entries.containsKey(ENTRY_MEMORIES)) {
            val payload = json.decodeFromString(BackupMemoriesPayload.serializer(), entries.getValue(ENTRY_MEMORIES).decodeToString())
            payload.memories.forEach { item ->
                runCatching {
                    val saved = memories.save(item.tier, item.title, item.content)
                    payload.metadata[item.id]?.let { meta -> memories.setMeta(saved.id, meta) }
                    memoriesRestored++
                }
            }
        }

        if (options.includeSkills && skillEntries.isNotEmpty()) {
            val root = skills.rootDirectory.apply { mkdirs() }
            val canonicalRoot = root.canonicalPath + File.separator
            val restoredDirs = HashSet<String>()
            skillEntries.forEach { (relPath, bytes) ->
                val target = File(root, relPath).canonicalFile
                if (target.path.startsWith(canonicalRoot)) {
                    target.parentFile?.mkdirs()
                    target.writeBytes(bytes)
                    restoredDirs += relPath.substringBefore('/')
                }
            }
            skills.reload()
            skillsRestored = restoredDirs.size
        }

        if (options.includeChats && entries.containsKey(ENTRY_CHATS_ZIP)) {
            val importedIds = chats.importFrom(ByteArrayInputStream(entries.getValue(ENTRY_CHATS_ZIP)))
            chatsRestored = importedIds.size
        }

        BackupRestoreSummary(
            manifest = manifest,
            chatsRestored = chatsRestored,
            settingsRestored = settingsRestored,
            profileRestored = profileRestored,
            memoriesRestored = memoriesRestored,
            skillsRestored = skillsRestored,
            mcpServersRestored = mcpRestored,
        )
    }

    private fun collectSkillFiles(root: File): List<Pair<String, File>> {
        if (!root.exists() || !root.isDirectory) return emptyList()
        return root.walkTopDown()
            .filter { it.isFile && !it.name.startsWith(".") }
            .map { file -> file.relativeTo(root).invariantSeparatorsPath to file }
            .toList()
    }

    private fun ZipOutputStream.putUtf8(name: String, text: String) = putBytes(name, text.toByteArray(Charsets.UTF_8))

    private fun ZipOutputStream.putBytes(name: String, bytes: ByteArray) {
        putNextEntry(ZipEntry(name))
        write(bytes)
        closeEntry()
    }

    companion object {
        const val DEFAULT_FILE_NAME = "invokerkx3-backup.kx3backup.zip"
        private const val ENTRY_MANIFEST = "manifest.json"
        private const val ENTRY_CHATS_ZIP = "chats.zip"
        private const val ENTRY_SETTINGS = "settings.json"
        private const val ENTRY_PROFILE = "profile.json"
        private const val ENTRY_MEMORIES = "memories.json"
        private const val ENTRY_MCP = "mcp.json"
        private const val ENTRY_SKILLS_PREFIX = "skills/"
        private val KNOWN_ENTRIES = setOf(ENTRY_MANIFEST, ENTRY_CHATS_ZIP, ENTRY_SETTINGS, ENTRY_PROFILE, ENTRY_MEMORIES, ENTRY_MCP)
    }
}
