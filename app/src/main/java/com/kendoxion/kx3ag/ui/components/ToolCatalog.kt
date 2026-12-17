package com.kendoxion.kx3ag.ui.components

import androidx.annotation.StringRes
import androidx.compose.ui.graphics.vector.ImageVector
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Checklist
import com.composables.icons.materialsymbols.rounded.Manage_search
import com.composables.icons.materialsymbols.rounded.Bookmark_remove
import com.composables.icons.materialsymbols.rounded.Edit_note
import com.composables.icons.materialsymbols.rounded.Bookmark_add
import com.composables.icons.materialsymbols.rounded.Bar_chart
import com.composables.icons.materialsymbols.rounded.Build
import com.composables.icons.materialsymbols.rounded.Code
import com.composables.icons.materialsymbols.rounded.Description
import com.composables.icons.materialsymbols.rounded.Edit_document
import com.composables.icons.materialsymbols.rounded.Folder_open
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Perm_media
import com.composables.icons.materialsymbols.rounded.Language
import com.composables.icons.materialsymbols.rounded.Menu_book
import com.composables.icons.materialsymbols.rounded.Monitoring
import com.composables.icons.materialsymbols.rounded.Partly_cloudy_day
import com.composables.icons.materialsymbols.rounded.Quiz
import com.composables.icons.materialsymbols.rounded.Screenshot_monitor
import com.composables.icons.materialsymbols.rounded.Smart_button
import com.composables.icons.materialsymbols.rounded.Stop_circle
import com.composables.icons.materialsymbols.rounded.Terminal
import com.composables.icons.materialsymbols.rounded.Travel_explore
import com.composables.icons.materialsymbols.rounded.Alarm_add
import com.composables.icons.materialsymbols.rounded.Event_upcoming
import com.composables.icons.materialsymbols.rounded.Notification_add
import com.composables.icons.materialsymbols.rounded.Notifications_off
import com.composables.icons.materialsymbols.rounded.Timer
import com.composables.icons.materialsymbols.rounded.Account_tree
import com.composables.icons.materialsymbols.rounded.Forum
import com.composables.icons.materialsymbols.rounded.Article
import com.composables.icons.materialsymbols.rounded.File_save
import com.composables.icons.materialsymbols.rounded.Phone_android
import com.composables.icons.materialsymbols.rounded.Front_hand
import com.composables.icons.materialsymbols.rounded.Touch_app
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.mcp.McpTool
import com.kendoxion.kx3ag.tools.TodoWriteTool
import com.kendoxion.kx3ag.tools.files.EditFileTool
import com.kendoxion.kx3ag.tools.AskUserTool
import com.kendoxion.kx3ag.tools.ReadScreenTool
import com.kendoxion.kx3ag.tools.ShowChartTool
import com.kendoxion.kx3ag.tools.ShowDiagramTool
import com.kendoxion.kx3ag.tools.ShowUiTool
import com.kendoxion.kx3ag.tools.Tool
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
import com.kendoxion.kx3ag.tools.reminders.CancelReminderTool
import com.kendoxion.kx3ag.tools.reminders.ListRemindersTool
import com.kendoxion.kx3ag.tools.reminders.SetAlarmTool
import com.kendoxion.kx3ag.tools.reminders.SetReminderTool
import com.kendoxion.kx3ag.tools.reminders.SetTimerTool
import com.kendoxion.kx3ag.tools.phone.PhoneActionTool
import com.kendoxion.kx3ag.tools.phone.PhoneScreenTool
import com.kendoxion.kx3ag.tools.phone.PhoneHandoffTool
import com.kendoxion.kx3ag.tools.phone.PhoneScreenshotTool
import com.kendoxion.kx3ag.tools.system.RunCommandTool
import com.kendoxion.kx3ag.tools.system.StopCommandTool
import com.kendoxion.kx3ag.tools.system.RunPythonTool
import com.kendoxion.kx3ag.tools.weather.WeatherTool
import com.kendoxion.kx3ag.tools.web.ReadWebpageTool
import com.kendoxion.kx3ag.tools.web.WebSearchTool
import com.kendoxion.kx3ag.tools.UseSkillTool
import com.kendoxion.kx3ag.tools.harness.AutoDebugTool
import com.kendoxion.kx3ag.tools.harness.CreateSkillTool
import com.kendoxion.kx3ag.tools.harness.DoctorTool
import com.kendoxion.kx3ag.tools.harness.GitDiffTool
import com.kendoxion.kx3ag.tools.harness.GrepFilesTool
import com.kendoxion.kx3ag.tools.harness.HttpRequestTool
import com.kendoxion.kx3ag.tools.harness.IndexProjectTool
import com.kendoxion.kx3ag.tools.harness.ProgressTrackerTool
import com.kendoxion.kx3ag.ui.text.UiText

enum class ToolCategory(@StringRes val title: Int) {
    ASSISTANT(R.string.tools_category_assistant),
    MEMORY(R.string.tools_category_memory),
    CHATS(R.string.tools_category_chats),
    WEB(R.string.tools_category_web),
    SCREEN(R.string.tools_category_screen),
    PHONE(R.string.tools_category_phone),
    FILES(R.string.tools_category_files),
    TIME(R.string.tools_category_time),
    SYSTEM(R.string.tools_category_system),
    OTHER(R.string.tools_category_other),
    MCP(R.string.tools_category_mcp),
}

enum class ToolGroup(@StringRes val title: Int) {
    BUILT_IN(R.string.tools_group_builtin),
    MCP(R.string.tools_group_mcp),
}

val ToolCategory.group: ToolGroup
    get() = if (this == ToolCategory.MCP) ToolGroup.MCP else ToolGroup.BUILT_IN

data class ToolInfo(val icon: ImageVector, val title: UiText, val summary: UiText, val category: ToolCategory)

object ToolCatalog {
    private val known = mapOf(
        UseSkillTool.NAME to known(ToolCategory.ASSISTANT, MaterialSymbols.Rounded.Menu_book, R.string.tools_use_skill_title, R.string.tools_use_skill_summary),
        CreateSkillTool.NAME to known(ToolCategory.ASSISTANT, MaterialSymbols.Rounded.Build, R.string.tools_create_skill_title, R.string.tools_create_skill_summary),
        TodoWriteTool.NAME to known(ToolCategory.ASSISTANT, MaterialSymbols.Rounded.Checklist, R.string.tools_todo_title, R.string.tools_todo_summary),
        ProgressTrackerTool.NAME to known(ToolCategory.ASSISTANT, MaterialSymbols.Rounded.Edit_note, R.string.tools_progress_title, R.string.tools_progress_summary),
        AutoDebugTool.NAME to known(ToolCategory.SYSTEM, MaterialSymbols.Rounded.Build, R.string.tools_auto_debug_title, R.string.tools_auto_debug_summary),
        DoctorTool.NAME to known(ToolCategory.SYSTEM, MaterialSymbols.Rounded.Monitoring, R.string.tools_doctor_title, R.string.tools_doctor_summary),
        AskUserTool.NAME to known(ToolCategory.ASSISTANT, MaterialSymbols.Rounded.Quiz, R.string.tools_ask_user_title, R.string.tools_ask_user_summary),
        MemorySaveTool.NAME to known(ToolCategory.MEMORY, MaterialSymbols.Rounded.Bookmark_add, R.string.tools_memory_save_title, R.string.tools_memory_save_summary),
        MemoryUpdateTool.NAME to known(ToolCategory.MEMORY, MaterialSymbols.Rounded.Edit_note, R.string.tools_memory_update_title, R.string.tools_memory_update_summary),
        MemoryDeleteTool.NAME to known(ToolCategory.MEMORY, MaterialSymbols.Rounded.Bookmark_remove, R.string.tools_memory_delete_title, R.string.tools_memory_delete_summary),
        MemorySearchTool.NAME to known(ToolCategory.MEMORY, MaterialSymbols.Rounded.Manage_search, R.string.tools_memory_search_title, R.string.tools_memory_search_summary),
        ListChatsTool.NAME to known(ToolCategory.CHATS, MaterialSymbols.Rounded.Forum, R.string.tools_list_chats_title, R.string.tools_list_chats_summary),
        ReadChatTool.NAME to known(ToolCategory.CHATS, MaterialSymbols.Rounded.Article, R.string.tools_read_chat_title, R.string.tools_read_chat_summary),
        SearchMessagesTool.NAME to known(ToolCategory.CHATS, MaterialSymbols.Rounded.Manage_search, R.string.tools_search_messages_title, R.string.tools_search_messages_summary),
        ExportChatTool.NAME to known(ToolCategory.CHATS, MaterialSymbols.Rounded.File_save, R.string.tools_export_chat_title, R.string.tools_export_chat_summary),
        WebSearchTool.NAME to known(ToolCategory.WEB, MaterialSymbols.Rounded.Travel_explore, R.string.tools_web_search_title, R.string.tools_web_search_summary),
        ReadWebpageTool.NAME to known(ToolCategory.WEB, MaterialSymbols.Rounded.Language, R.string.tools_read_webpage_title, R.string.tools_read_webpage_summary),
        HttpRequestTool.NAME to known(ToolCategory.WEB, MaterialSymbols.Rounded.Hub, R.string.tools_http_request_title, R.string.tools_http_request_summary),
        WeatherTool.NAME to known(ToolCategory.WEB, MaterialSymbols.Rounded.Partly_cloudy_day, R.string.tools_weather_title, R.string.tools_weather_summary),
        ReadScreenTool.NAME to known(ToolCategory.SCREEN, MaterialSymbols.Rounded.Screenshot_monitor, R.string.tools_read_screen_title, R.string.tools_read_screen_summary),
        ShowUiTool.NAME to known(ToolCategory.SCREEN, MaterialSymbols.Rounded.Smart_button, R.string.tools_show_ui_title, R.string.tools_show_ui_summary),
        ShowDiagramTool.NAME to known(ToolCategory.SCREEN, MaterialSymbols.Rounded.Account_tree, R.string.tools_show_diagram_title, R.string.tools_show_diagram_summary),
        ShowChartTool.NAME to known(ToolCategory.SCREEN, MaterialSymbols.Rounded.Bar_chart, R.string.tools_show_chart_title, R.string.tools_show_chart_summary),
        PhoneScreenTool.NAME to known(ToolCategory.PHONE, MaterialSymbols.Rounded.Phone_android, R.string.tools_phone_screen_title, R.string.tools_phone_screen_summary),
        PhoneScreenshotTool.NAME to known(ToolCategory.PHONE, MaterialSymbols.Rounded.Screenshot_monitor, R.string.tools_phone_screenshot_title, R.string.tools_phone_screenshot_summary),
        PhoneActionTool.NAME to known(ToolCategory.PHONE, MaterialSymbols.Rounded.Touch_app, R.string.tools_phone_action_title, R.string.tools_phone_action_summary),
        PhoneHandoffTool.NAME to known(ToolCategory.PHONE, MaterialSymbols.Rounded.Front_hand, R.string.tools_phone_handoff_title, R.string.tools_phone_handoff_summary),
        RunCommandTool.NAME to known(ToolCategory.SYSTEM, MaterialSymbols.Rounded.Terminal, R.string.tools_run_command_title, R.string.tools_run_command_summary),
        StopCommandTool.NAME to known(ToolCategory.SYSTEM, MaterialSymbols.Rounded.Stop_circle, R.string.tools_stop_command_title, R.string.tools_stop_command_summary),
        RunPythonTool.NAME to known(ToolCategory.SYSTEM, MaterialSymbols.Rounded.Code, R.string.tools_run_python_title, R.string.tools_run_python_summary),
        ListFilesTool.NAME to known(ToolCategory.FILES, MaterialSymbols.Rounded.Folder_open, R.string.tools_list_files_title, R.string.tools_list_files_summary),
        IndexProjectTool.NAME to known(ToolCategory.FILES, MaterialSymbols.Rounded.Account_tree, R.string.tools_index_project_title, R.string.tools_index_project_summary),
        GrepFilesTool.NAME to known(ToolCategory.FILES, MaterialSymbols.Rounded.Manage_search, R.string.tools_grep_files_title, R.string.tools_grep_files_summary),
        GitDiffTool.NAME to known(ToolCategory.FILES, MaterialSymbols.Rounded.Code, R.string.tools_git_diff_title, R.string.tools_git_diff_summary),
        ReadFileTool.NAME to known(ToolCategory.FILES, MaterialSymbols.Rounded.Description, R.string.tools_read_file_title, R.string.tools_read_file_summary),
        WriteFileTool.NAME to known(ToolCategory.FILES, MaterialSymbols.Rounded.Edit_document, R.string.tools_write_file_title, R.string.tools_write_file_summary),
        EditFileTool.NAME to known(ToolCategory.FILES, MaterialSymbols.Rounded.Edit_note, R.string.tools_edit_file_title, R.string.tools_edit_file_summary),
        SendFilesTool.NAME to known(ToolCategory.FILES, MaterialSymbols.Rounded.Perm_media, R.string.tools_send_files_title, R.string.tools_send_files_summary),
        SetReminderTool.NAME to known(ToolCategory.TIME, MaterialSymbols.Rounded.Notification_add, R.string.tools_set_reminder_title, R.string.tools_set_reminder_summary),
        ListRemindersTool.NAME to known(ToolCategory.TIME, MaterialSymbols.Rounded.Event_upcoming, R.string.tools_list_reminders_title, R.string.tools_list_reminders_summary),
        CancelReminderTool.NAME to known(ToolCategory.TIME, MaterialSymbols.Rounded.Notifications_off, R.string.tools_cancel_reminder_title, R.string.tools_cancel_reminder_summary),
        SetAlarmTool.NAME to known(ToolCategory.TIME, MaterialSymbols.Rounded.Alarm_add, R.string.tools_set_alarm_title, R.string.tools_set_alarm_summary),
        SetTimerTool.NAME to known(ToolCategory.TIME, MaterialSymbols.Rounded.Timer, R.string.tools_set_timer_title, R.string.tools_set_timer_summary),
    )

    fun of(toolName: String): ToolInfo = known[toolName] ?: when {
        McpTool.isMcpName(toolName) -> ToolInfo(MaterialSymbols.Rounded.Hub, UiText.Raw(McpTool.shortName(toolName)), UiText.Raw(""), ToolCategory.MCP)
        else -> ToolInfo(MaterialSymbols.Rounded.Build, UiText.Raw(toolName), UiText.Raw(""), ToolCategory.OTHER)
    }

    fun of(tool: Tool): ToolInfo = when (tool) {
        is McpTool -> ToolInfo(
            MaterialSymbols.Rounded.Hub,
            UiText.Raw("${tool.serverName} · ${tool.displayName}"),
            UiText.Raw(tool.remote.description.lineSequence().firstOrNull().orEmpty().take(MAX_SUMMARY_CHARS)),
            ToolCategory.MCP,
        )
        else -> of(tool.spec.name)
    }

    private fun known(category: ToolCategory, icon: ImageVector, @StringRes title: Int, @StringRes summary: Int): ToolInfo =
        ToolInfo(icon, UiText.Resource(title), UiText.Resource(summary), category)

    private const val MAX_SUMMARY_CHARS = 160
}
