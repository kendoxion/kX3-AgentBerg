package com.kendoxion.kx3ag.data.files

import com.kendoxion.kx3ag.data.attachments.Attachment
import com.kendoxion.kx3ag.data.attachments.AttachmentStore
import com.kendoxion.kx3ag.data.db.MessageDao
import com.kendoxion.kx3ag.data.db.MessageRole

data class SentFile(val id: String, val file: ViewableFile, val sentByUser: Boolean, val sentAt: Long)

fun interface SentFiles {
    suspend fun all(): List<SentFile>
}

class ChatSentFiles(private val messages: MessageDao, private val attachments: AttachmentStore) : SentFiles {
    override suspend fun all(): List<SentFile> = messages.attachedFiles().flatMap { row ->
        Attachment.decode(row.attachmentsJson).map { SentFile(it.id, attachments.viewable(it).copy(origin = FileOrigin(row.chatId, row.messageId)), row.role == MessageRole.USER, row.createdAt) }
    }
}
