package com.kendoxion.kx3ag.data.chat

import com.kendoxion.kx3ag.data.attachments.Attachment
import com.kendoxion.kx3ag.data.attachments.AttachmentStore
import com.kendoxion.kx3ag.data.db.ChatEntity
import com.kendoxion.kx3ag.data.db.MessageEntity
import com.kendoxion.kx3ag.data.db.MessageStatus
import com.kendoxion.kx3ag.tools.SecretRedactor
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.UUID
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

@Serializable
data class ArchivedChat(val chat: ChatEntity, val messages: List<MessageEntity>)

@Serializable
private data class Manifest(val format: Int, val chats: List<ArchivedChat>)

object ChatArchive {
    private const val MANIFEST = "chats.json"
    private const val FILES = "files/"
    private const val FORMAT = 1
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

    fun write(output: OutputStream, chats: List<ArchivedChat>, fileOf: (Attachment) -> File, redactSecrets: Boolean = false) {
        val payload = if (redactSecrets) chats.map(::redactChat) else chats
        ZipOutputStream(output).use { zip ->
            zip.putNextEntry(ZipEntry(MANIFEST))
            zip.write(json.encodeToString(Manifest(FORMAT, payload)).toByteArray())
            zip.closeEntry()
            attachmentsOf(payload.flatMap { it.messages }).distinctBy { it.id }.forEach { attachment ->
                val file = fileOf(attachment).takeIf { it.exists() } ?: return@forEach
                zip.putNextEntry(ZipEntry(FILES + attachment.id))
                file.inputStream().use { it.copyTo(zip) }
                zip.closeEntry()
            }
        }
    }

    private fun redactChat(archived: ArchivedChat): ArchivedChat = archived.copy(
        chat = archived.chat.copy(title = SecretRedactor.redact(archived.chat.title)),
        messages = archived.messages.map { msg ->
            msg.copy(
                content = SecretRedactor.redact(msg.content),
                reasoning = msg.reasoning?.let { SecretRedactor.redact(it) },
                errorText = msg.errorText?.let { SecretRedactor.redact(it) },
                toolCallsJson = msg.toolCallsJson?.let { SecretRedactor.redact(it) },
            )
        },
    )

    suspend fun read(input: InputStream, store: AttachmentStore): List<ArchivedChat> {
        val restored = HashMap<String, Attachment>()
        try {
            val zip = ZipInputStream(input)
            var manifest: Manifest? = null
            var wanted = emptyMap<String, Attachment>()
            while (true) {
                val entry = zip.nextEntry ?: break
                if (entry.name == MANIFEST) {
                    manifest = json.decodeFromString<Manifest>(zip.readBytes().decodeToString())
                    wanted = attachmentsOf(manifest.chats.flatMap { it.messages }).associateBy { it.id }
                } else if (manifest != null && entry.name.startsWith(FILES)) {
                    val original = wanted[entry.name.removePrefix(FILES)] ?: continue
                    restored[original.id] = store.restore(original, zip)
                }
            }
            val parsed = manifest?.takeIf { it.format <= FORMAT } ?: throw IOException("Not a chat export")
            return parsed.chats.map { rebase(it, restored) }
        } catch (e: Exception) {
            store.delete(restored.values.toList())
            throw e
        }
    }

    internal fun rebase(
        archived: ArchivedChat,
        files: Map<String, Attachment>,
        newId: () -> String = { UUID.randomUUID().toString() },
    ): ArchivedChat {
        val chatId = newId()
        val ids = archived.messages.associate { it.id to newId() }
        val messages = archived.messages.map { message ->
            message.copy(
                id = ids.getValue(message.id),
                chatId = chatId,
                parentId = message.parentId?.let(ids::get),
                status = if (message.status == MessageStatus.STREAMING) MessageStatus.CANCELLED else message.status,
                attachmentsJson = Attachment.encode(Attachment.decode(message.attachmentsJson).mapNotNull { files[it.id] }),
            )
        }
        val chat = archived.chat.copy(
            id = chatId,
            providerId = null,
            modelId = null,
            reasoningEffort = null,
            folderId = null,
            archivedAt = null,
            trashedAt = null,
            leafId = archived.chat.leafId?.let(ids::get),
        )
        return ArchivedChat(chat, messages)
    }

    private fun attachmentsOf(messages: List<MessageEntity>) = messages.flatMap { Attachment.decode(it.attachmentsJson) }
}
