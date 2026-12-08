package com.kendoxion.kx3ag.tools.system

import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.tools.ContextualTool
import com.kendoxion.kx3ag.tools.ToolContext
import com.kendoxion.kx3ag.tools.ToolArgumentException
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.integerProperty
import com.kendoxion.kx3ag.tools.objectSchema
import com.kendoxion.kx3ag.tools.optionalInt
import kotlinx.serialization.json.JsonObject

class StopCommandTool : ContextualTool {
    override val spec = ToolSpec(
        name = NAME,
        description = "Stops a command that ${RunCommandTool.NAME} moved to the background. Pass the id it reported.",
        parameters = objectSchema(required = listOf("id")) {
            integerProperty("id", "Background command id", 1, MAX_ID)
        },
    )

    override suspend fun execute(arguments: JsonObject, settings: ToolSettings, context: ToolContext): ToolOutcome {
        val id = arguments.optionalInt("id") ?: throw ToolArgumentException("An integer parameter 'id' is required")
        val commands = context.commands ?: return ToolOutcome.error("Background commands are unavailable here")
        return if (commands.stop(context.chatId, id)) {
            ToolOutcome("Stopped background command #$id")
        } else {
            ToolOutcome.error("No running background command #$id in this chat")
        }
    }

    companion object {
        const val NAME = "stop_command"
        private const val MAX_ID = 1_000_000
    }
}
