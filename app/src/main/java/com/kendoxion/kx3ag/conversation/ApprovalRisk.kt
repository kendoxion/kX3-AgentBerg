package com.kendoxion.kx3ag.conversation

import com.kendoxion.kx3ag.mcp.McpTool
import com.kendoxion.kx3ag.tools.files.EditFileTool
import com.kendoxion.kx3ag.tools.chats.ExportChatTool
import com.kendoxion.kx3ag.tools.chats.ListChatsTool
import com.kendoxion.kx3ag.tools.chats.ReadChatTool
import com.kendoxion.kx3ag.tools.chats.SearchMessagesTool
import com.kendoxion.kx3ag.tools.files.ListFilesTool
import com.kendoxion.kx3ag.tools.files.ReadFileTool
import com.kendoxion.kx3ag.tools.files.SendFilesTool
import com.kendoxion.kx3ag.tools.files.WriteFileTool
import com.kendoxion.kx3ag.tools.memory.MemoryDeleteTool
import com.kendoxion.kx3ag.tools.memory.MemorySaveTool
import com.kendoxion.kx3ag.tools.memory.MemorySearchTool
import com.kendoxion.kx3ag.tools.memory.MemoryUpdateTool
import com.kendoxion.kx3ag.tools.phone.PhoneActionTool
import com.kendoxion.kx3ag.tools.phone.PhoneScreenTool
import com.kendoxion.kx3ag.tools.phone.PhoneScreenshotTool
import com.kendoxion.kx3ag.tools.system.RunCommandTool
import com.kendoxion.kx3ag.tools.system.RunPythonTool

object ApprovalRisk {
    private val SENSITIVE_TOOLS = setOf(
        RunCommandTool.NAME,
        RunPythonTool.NAME,
        WriteFileTool.NAME,
        EditFileTool.NAME,
        PhoneScreenTool.NAME,
        PhoneScreenshotTool.NAME,
        PhoneActionTool.NAME,
    )

    private val PRIVATE_TOOLS = setOf(
        ListFilesTool.NAME,
        ReadFileTool.NAME,
        SendFilesTool.NAME,
        MemorySaveTool.NAME,
        MemoryUpdateTool.NAME,
        MemoryDeleteTool.NAME,
        MemorySearchTool.NAME,
        ListChatsTool.NAME,
        ReadChatTool.NAME,
        SearchMessagesTool.NAME,
        ExportChatTool.NAME,
    )

    fun requiresUnlock(toolName: String): Boolean = toolName in SENSITIVE_TOOLS || McpTool.isMcpName(toolName)

    fun requiresConfirmationWhenLocked(toolName: String): Boolean = requiresUnlock(toolName) || toolName in PRIVATE_TOOLS
}
