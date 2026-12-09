package com.kendoxion.kx3ag.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Shield_lock
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.EngineMode
import com.kendoxion.kx3ag.net.SetupDeepLinkPayload
import com.kendoxion.kx3ag.net.SetupLinkError

private val ObsidianSurface = Color(0xFF0E1017)
private val ObsidianCard = Color(0xFF151924)
private val ArcaneGold = Color(0xFFD4A843)
private val ArcaneGoldBright = Color(0xFFF3CF74)
private val VerifiedEmerald = Color(0xFF34D399)

@Composable
fun SetupDeepLinkConfirmDialog(
    payload: SetupDeepLinkPayload,
    existingConnectedDomain: String?,
    targetMode: EngineMode,
    applying: Boolean,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    val isOverwriting = !existingConnectedDomain.isNullOrBlank()
    Dialog(onDismissRequest = { if (!applying) onDismiss() }) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = ObsidianSurface,
            border = BorderStroke(1.2.dp, ArcaneGold.copy(alpha = 0.65f)),
            tonalElevation = 8.dp,
            shadowElevation = 18.dp,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.padding(20.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = ArcaneGold.copy(alpha = 0.16f),
                        border = BorderStroke(1.dp, ArcaneGold.copy(alpha = 0.55f)),
                        modifier = Modifier.size(40.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = MaterialSymbols.Rounded.Shield_lock,
                                contentDescription = null,
                                tint = ArcaneGoldBright,
                                modifier = Modifier.size(22.dp),
                            )
                        }
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = stringResource(
                                if (isOverwriting) R.string.setup_link_dialog_title_overwrite else R.string.setup_link_dialog_title,
                            ),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFFF8FAFC),
                        )
                        Text(
                            text = stringResource(R.string.setup_link_sig_verified_badge),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = VerifiedEmerald,
                        )
                    }
                }

                if (isOverwriting) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = ArcaneGold.copy(alpha = 0.12f),
                        border = BorderStroke(1.dp, ArcaneGold.copy(alpha = 0.45f)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            text = stringResource(R.string.setup_link_overwrite_warning, existingConnectedDomain),
                            style = MaterialTheme.typography.bodySmall,
                            color = ArcaneGoldBright,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        )
                    }
                }

                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = ObsidianCard,
                    border = BorderStroke(1.dp, Color(0x26FFFFFF)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.padding(14.dp),
                    ) {
                        SetupMetaRow(
                            label = stringResource(R.string.setup_link_field_domain),
                            value = payload.displayHost,
                            accentValue = true,
                        )
                        SetupMetaRow(
                            label = stringResource(R.string.setup_link_field_key),
                            value = payload.maskedKey,
                        )
                        SetupMetaRow(
                            label = stringResource(R.string.setup_link_field_mode),
                            value = stringResource(
                                if (targetMode == EngineMode.HYBRID) R.string.engine_mode_hybrid_short else R.string.engine_mode_god_short,
                            ),
                        )
                    }
                }

                Text(
                    text = stringResource(R.string.setup_link_dialog_keystore_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = Color(0xFF94A3B8),
                )

                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                ) {
                    OutlinedButton(
                        onClick = onDismiss,
                        enabled = !applying,
                        border = BorderStroke(1.dp, Color(0x3DFFFFFF)),
                        shape = RoundedCornerShape(14.dp),
                        contentPadding = PaddingValues(vertical = 12.dp),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            text = stringResource(R.string.setup_link_cancel_btn),
                            color = Color(0xFFCBD5E1),
                        )
                    }
                    Button(
                        onClick = onConfirm,
                        enabled = !applying,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = ArcaneGold,
                            contentColor = Color(0xFF14110A),
                        ),
                        shape = RoundedCornerShape(14.dp),
                        contentPadding = PaddingValues(vertical = 12.dp),
                        modifier = Modifier.weight(1f),
                    ) {
                        if (applying) {
                            CircularProgressIndicator(
                                color = Color(0xFF14110A),
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(18.dp),
                            )
                        } else {
                            Text(
                                text = stringResource(R.string.setup_link_apply_btn),
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SetupMetaRow(label: String, value: String, accentValue: Boolean = false) {
    Row(
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = Color(0xFF94A3B8),
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.SemiBold,
            color = if (accentValue) ArcaneGoldBright else Color(0xFFF1F5F9),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(start = 12.dp),
        )
    }
}

fun SetupLinkError.stringRes(): Int = when (this) {
    SetupLinkError.INVALID_FORMAT -> R.string.setup_link_error_format
    SetupLinkError.INSECURE_URL -> R.string.setup_link_error_insecure_url
    SetupLinkError.INVALID_SIGNATURE -> R.string.setup_link_error_signature
}
