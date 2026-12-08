package com.kendoxion.kx3ag.conversation

import com.kendoxion.kx3ag.data.attachments.AttachmentStore
import com.kendoxion.kx3ag.data.chat.ChatRepository

class ChatSpace(
    val chats: ChatRepository,
    val runner: ConversationRunner,
    val attachments: AttachmentStore,
)
