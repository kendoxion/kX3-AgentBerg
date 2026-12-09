package com.kendoxion.kx3ag.feature.settings

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Api
import com.composables.icons.materialsymbols.rounded.Code
import com.composables.icons.materialsymbols.rounded.Content_copy
import com.composables.icons.materialsymbols.rounded.Network_check
import com.composables.icons.materialsymbols.rounded.Open_in_new
import com.composables.icons.materialsymbols.rounded.Sync
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.ApiFormat
import com.kendoxion.kx3ag.data.settings.HeaderEntry
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.ui.components.FormField
import com.kendoxion.kx3ag.ui.components.OptionDropdown
import com.kendoxion.kx3ag.ui.text.UiText
import com.kendoxion.kx3ag.ui.text.asString

@Composable
internal fun FormatCard(
    formats: List<ApiFormat>,
    selected: ApiFormat,
    hint: String?,
    onSelect: (ApiFormat) -> Unit,
    shape: Shape,
    subscription: Boolean = false,
    onSubscription: (() -> Unit)? = null,
) {
    SettingCard(
        icon = MaterialSymbols.Rounded.Api,
        title = stringResource(R.string.provider_format),
        summary = hint,
        shape = shape,
        indentBelow = false,
        below = {
            OptionDropdown(
                label = stringResource(R.string.provider_format),
                options = apiFormatOptions(formats, withSubscription = onSubscription != null),
                selected = if (subscription) null else selected,
                onSelect = { format -> if (format == null) onSubscription?.invoke() else onSelect(format) },
                modifier = Modifier.fillMaxWidth(),
            )
        },
    )
}

@Composable
internal fun EndpointCard(
    name: String,
    onName: (String) -> Unit,
    baseUrl: String,
    onBaseUrl: (String) -> Unit,
    baseUrlError: UiText?,
    defaultBaseUrl: String,
    apiKey: String,
    onApiKey: (String) -> Unit,
    shape: Shape,
    showEndpoint: Boolean = true,
    format: ApiFormat? = null,
) {
    val apiKeyPlaceholder = when (format) {
        ApiFormat.GEMINI -> stringResource(R.string.provider_key_placeholder_gemini)
        ApiFormat.ANTHROPIC -> stringResource(R.string.provider_key_placeholder_anthropic)
        ApiFormat.PERPLEXITY -> stringResource(R.string.provider_key_placeholder_perplexity)
        else -> stringResource(R.string.provider_key_placeholder_openai)
    }
    val apiKeyHint = when (format) {
        ApiFormat.GEMINI -> stringResource(R.string.provider_key_hint_gemini)
        ApiFormat.ANTHROPIC -> stringResource(R.string.provider_key_hint_anthropic)
        ApiFormat.PERPLEXITY -> stringResource(R.string.provider_key_hint_perplexity)
        else -> stringResource(R.string.provider_key_hint_openai)
    }
    val baseUrlPlaceholder = defaultBaseUrl.ifBlank { stringResource(R.string.provider_base_url_placeholder_example) }

    FieldsCard(shape) {
        Text(
            text = stringResource(R.string.provider_credentials_title),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.primary,
            fontWeight = FontWeight.Bold,
        )
        FormField(
            value = name,
            onValueChange = onName,
            label = stringResource(R.string.provider_name),
            placeholder = stringResource(R.string.provider_name_placeholder),
            supportingText = stringResource(R.string.provider_name_hint),
            modifier = Modifier.fillMaxWidth(),
        )
        if (!showEndpoint) return@FieldsCard
        val canAuto = defaultBaseUrl.isNotBlank()
        var manualMode by remember(defaultBaseUrl) {
            mutableStateOf(baseUrl.isNotBlank() && baseUrl.trim().trimEnd('/') != defaultBaseUrl.trim().trimEnd('/'))
        }
        Text(
            text = stringResource(R.string.provider_base_url_section_label),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(top = 4.dp),
        )
        if (canAuto) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                FilterChip(
                    selected = !manualMode,
                    onClick = {
                        manualMode = false
                        onBaseUrl(defaultBaseUrl)
                    },
                    label = { Text(stringResource(R.string.base_url_mode_auto), fontWeight = FontWeight.Bold) },
                    modifier = Modifier.weight(1f),
                )
                FilterChip(
                    selected = manualMode,
                    onClick = { manualMode = true },
                    label = { Text(stringResource(R.string.base_url_mode_manual), fontWeight = FontWeight.Bold) },
                    modifier = Modifier.weight(1f),
                )
            }
        }
        if (canAuto && !manualMode) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.surfaceContainerHighest.copy(alpha = 0.7f),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.45f)),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = stringResource(R.string.base_url_auto_badge),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = defaultBaseUrl,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Text(
                text = stringResource(R.string.provider_base_url_hint),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 4.dp),
            )
        } else {
            FormField(
                value = baseUrl,
                onValueChange = onBaseUrl,
                label = stringResource(R.string.provider_base_url),
                placeholder = baseUrlPlaceholder,
                isError = baseUrlError != null,
                supportingText = baseUrlError?.asString() ?: stringResource(R.string.provider_base_url_hint),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        SecretField(
            value = apiKey,
            onValueChange = onApiKey,
            label = stringResource(R.string.provider_api_key),
            placeholder = apiKeyPlaceholder,
            supportingText = apiKeyHint,
            modifier = Modifier.padding(top = 4.dp),
        )
    }
}

@Composable
internal fun CopyFromChatCard(providers: List<ProviderProfile>, onCopy: (ProviderProfile) -> Unit, shape: Shape) {
    SettingCard(
        icon = MaterialSymbols.Rounded.Content_copy,
        title = stringResource(R.string.voice_provider_copy_from_chat),
        summary = stringResource(R.string.voice_provider_copy_summary),
        shape = shape,
        indentBelow = false,
        below = {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                providers.forEach { source -> SuggestionChip(onClick = { onCopy(source) }, label = { Text(source.name) }) }
            }
        },
    )
}

internal fun CardGroupScope.headersCard(headers: List<HeaderEntry>, expanded: Boolean, onToggle: () -> Unit, onChange: (List<HeaderEntry>) -> Unit) {
    foldCard(
        icon = MaterialSymbols.Rounded.Code,
        title = R.string.provider_section_headers,
        expanded = expanded,
        onToggle = onToggle,
        summary = { if (headers.isEmpty()) stringResource(R.string.provider_headers_none) else pluralStringResource(R.plurals.provider_headers_count, headers.size, headers.size) },
    ) { HeaderEditor(headers, onChange) }
}

@Composable
internal fun TestCard(
    title: String,
    summary: String,
    summaryColor: Color?,
    running: Boolean,
    enabled: Boolean,
    onTest: () -> Unit,
    shape: Shape,
) {
    SettingCard(
        icon = MaterialSymbols.Rounded.Network_check,
        title = title,
        summary = summary,
        summaryColor = summaryColor,
        shape = shape,
        onClick = onTest.takeIf { enabled && !running },
        trailing = {
            if (running) {
                LoadingIndicator(Modifier.size(TEST_INDICATOR_SIZE))
            } else {
                Icon(MaterialSymbols.Rounded.Sync, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
    )
}

@Composable
internal fun LinkCard(icon: ImageVector, title: String, summary: String, onClick: () -> Unit, shape: Shape) {
    SettingCard(
        icon = icon,
        title = title,
        summary = summary,
        shape = shape,
        onClick = onClick,
        trailing = { Icon(MaterialSymbols.Rounded.Open_in_new, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
    )
}

private val TEST_INDICATOR_SIZE = 32.dp
