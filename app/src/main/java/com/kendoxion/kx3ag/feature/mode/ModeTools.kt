package com.kendoxion.kx3ag.feature.mode

import com.kendoxion.kx3ag.data.settings.ModeSettings
import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.tools.phone.PhoneActionTool
import com.kendoxion.kx3ag.tools.phone.PhoneHandoffTool
import com.kendoxion.kx3ag.tools.phone.PhoneScreenTool
import com.kendoxion.kx3ag.tools.phone.PhoneScreenshotTool
import com.kendoxion.kx3ag.tools.system.RunCommandTool
import com.kendoxion.kx3ag.tools.system.RunPythonTool
import com.kendoxion.kx3ag.tools.system.StopCommandTool

private val PHONE_CONTROL_TOOLS = setOf(PhoneScreenTool.NAME, PhoneScreenshotTool.NAME, PhoneActionTool.NAME, PhoneHandoffTool.NAME)
private val SHELL_AND_FILES_TOOLS = setOf(RunCommandTool.NAME, StopCommandTool.NAME, RunPythonTool.NAME)

fun ToolSettings.followingMode(previous: ModeSettings, current: ModeSettings): ToolSettings =
    following(PHONE_CONTROL_TOOLS, previous.phoneControl, current.phoneControl)
        .following(SHELL_AND_FILES_TOOLS, previous.shellAndFiles, current.shellAndFiles)

private fun ToolSettings.following(tools: Set<String>, wasOn: Boolean, isOn: Boolean): ToolSettings = when {
    wasOn == isOn -> this
    isOn -> copy(permissions = permissions.filterNot { (name, permission) -> name in tools && permission == ToolPermission.OFF })
    else -> copy(permissions = permissions + tools.filter { it !in permissions }.associateWith { ToolPermission.OFF })
}
