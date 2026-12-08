package com.kendoxion.kx3ag.llm

import com.kendoxion.kx3ag.data.settings.ProviderProfile
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

private const val OFFICIAL_OPENAI_HOST = "api.openai.com"

val ProviderProfile.isOfficialOpenAi: Boolean
    get() = chatGptAuth != null || baseUrl.trim().toHttpUrlOrNull()?.host == OFFICIAL_OPENAI_HOST
