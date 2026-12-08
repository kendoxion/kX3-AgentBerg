package com.kendoxion.kx3ag.feature.settings

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.ApiFormat
import com.kendoxion.kx3ag.ui.components.DropdownOption

@Composable
internal fun apiFormatOptions(formats: List<ApiFormat>, withSubscription: Boolean): List<DropdownOption<ApiFormat?>> {
    val options = formats.map { DropdownOption<ApiFormat?>(it, stringResource(it.label)) }
    if (!withSubscription) return options
    val subscription = DropdownOption<ApiFormat?>(null, stringResource(R.string.api_format_chatgpt_subscription))
    val insertAt = options.indexOfFirst { it.value == ApiFormat.OPENAI_RESPONSES } + 1
    return options.take(insertAt) + subscription + options.drop(insertAt)
}

private val ApiFormat.label: Int
    get() = when (this) {
        ApiFormat.OPENAI -> R.string.api_format_openai
        ApiFormat.OPENAI_RESPONSES -> R.string.api_format_openai_responses
        ApiFormat.ANTHROPIC -> R.string.api_format_anthropic
        ApiFormat.GEMINI -> R.string.api_format_gemini
        ApiFormat.PERPLEXITY -> R.string.api_format_perplexity
        ApiFormat.ELEVENLABS -> R.string.api_format_elevenlabs
        ApiFormat.DEEPSEEK -> R.string.api_format_deepseek
    }
