package com.kendoxion.kx3ag.feature.chat

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Autorenew
import com.composables.icons.materialsymbols.rounded.Build
import com.composables.icons.materialsymbols.rounded.Call_split
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Create_new_folder
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Edit
import com.composables.icons.materialsymbols.rounded.Monitoring
import com.composables.icons.materialsymbols.rounded.Palette
import com.composables.icons.materialsymbols.rounded.Rocket_launch
import com.composables.icons.materialsymbols.rounded.Share
import com.composables.icons.materialsymbols.rounded.Tune
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.CavemanLevel
import com.kendoxion.kx3ag.data.settings.ChatExecutionMode
import com.kendoxion.kx3ag.feature.models.label
import com.kendoxion.kx3ag.llm.models.ReasoningEffort
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.components.CheckSwitch
import com.kendoxion.kx3ag.ui.components.GhostIcon
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlin.math.roundToInt

/**
 * Per-chat Tactical Options Sheet (inspired by Aether ChatSettingsSheet):
 * gives 1-tap control over Execution Mode (Chat/Code/Plan), Reasoning Effort, Caveman Mode,
 * /goal Autonomous Loop launcher, /doctor Diagnostics, Workspace Folder, Incognito, Auto-Continue,
 * and Export/Fork without ever leaving the conversation.
 */
@Composable
fun ChatOptionsSheet(
    state: ChatUiState,
    onSelectMode: (ChatExecutionMode) -> Unit,
    onSelectReasoning: (ReasoningEffort?) -> Unit,
    onSelectCaveman: (CavemanLevel) -> Unit,
    onToggleAutoContinue: (Boolean) -> Unit,
    onLaunchGoal: (goalText: String, maxTurns: Int, verifyCmd: String, milestones: List<String>, keepImproving: Boolean) -> Unit,
    onPickBuilderModel: (() -> Unit)? = null,
    onClearBuilderModel: (() -> Unit)? = null,
    onRunDoctor: () -> Unit,
    onCreateProjectFolder: () -> Unit,
    onToggleIncognito: (() -> Unit)?,
    onExport: (() -> Unit)?,
    onFork: (() -> Unit)?,
    onRename: (() -> Unit)?,
    onLook: (() -> Unit)?,
    onDelete: (() -> Unit)?,
    onDismiss: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptics = rememberHaptics()
    var configuringGoal by rememberSaveable { mutableStateOf(false) }
    var goalPrompt by rememberSaveable { mutableStateOf("") }
    var goalVerifyCmd by rememberSaveable { mutableStateOf("") }
    var goalMilestonesText by rememberSaveable { mutableStateOf("") }
    var goalKeepImproving by rememberSaveable { mutableStateOf(false) }
    var goalTurns by rememberSaveable { mutableFloatStateOf(8f) }

    AppBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = scheme.surfaceContainerLow,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(MaterialSymbols.Rounded.Tune, contentDescription = null, tint = scheme.primary)
                Column(Modifier.weight(1f)) {
                    Text(
                        text = stringResource(R.string.chat_options_title),
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                    state.modelName?.let {
                        Text(
                            text = ModelDisplayName.short(it),
                            style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont),
                            color = scheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }

            if (configuringGoal) {
                GoalConfiguratorPanel(
                    goalText = goalPrompt,
                    onGoalChange = { goalPrompt = it },
                    maxTurns = goalTurns,
                    onTurnsChange = { goalTurns = it },
                    verifyCmd = goalVerifyCmd,
                    onVerifyChange = { goalVerifyCmd = it },
                    milestonesText = goalMilestonesText,
                    onMilestonesChange = { goalMilestonesText = it },
                    keepImproving = goalKeepImproving,
                    onKeepImprovingChange = { goalKeepImproving = it },
                    onCancel = { configuringGoal = false },
                    onLaunch = {
                        val trimmed = goalPrompt.trim()
                        if (trimmed.isNotEmpty()) {
                            val parsedMilestones = goalMilestonesText
                                .split('\n', ',')
                                .map(String::trim)
                                .filter(String::isNotEmpty)
                            onLaunchGoal(
                                trimmed,
                                goalTurns.roundToInt().coerceIn(1, 25),
                                goalVerifyCmd.trim(),
                                parsedMilestones,
                                goalKeepImproving,
                            )
                            onDismiss()
                        }
                    },
                )
            } else {
                // 1. Execution Mode: Chat / Code / Plan
                OptionSection(
                    title = stringResource(R.string.chat_options_mode_title),
                    subtitle = when (state.executionMode) {
                        ChatExecutionMode.CHAT -> stringResource(R.string.chat_options_mode_chat_desc)
                        ChatExecutionMode.CODE -> stringResource(R.string.chat_options_mode_code_desc)
                        ChatExecutionMode.PLAN -> stringResource(R.string.chat_options_mode_plan_desc)
                    },
                ) {
                    ConnectedOptionsRow(
                        options = listOf(
                            ChatExecutionMode.CHAT to stringResource(R.string.home_mode_chat),
                            ChatExecutionMode.CODE to stringResource(R.string.home_mode_code),
                            ChatExecutionMode.PLAN to stringResource(R.string.chat_mode_plan),
                        ),
                        selected = { it == state.executionMode },
                        onSelect = {
                            haptics.tick()
                            onSelectMode(it)
                        },
                    )
                    if (state.executionMode == ChatExecutionMode.PLAN && onPickBuilderModel != null) {
                        val builderName = state.planBuilderSelection?.let { ModelDisplayName.short(it.modelId) }
                        OptionToggleRow(
                            icon = MaterialSymbols.Rounded.Build,
                            title = stringResource(R.string.plan_builder_title),
                            subtitle = builderName ?: stringResource(R.string.plan_builder_same),
                            topRounded = true,
                            bottomRounded = true,
                            trailing = {
                                if (builderName != null && onClearBuilderModel != null) {
                                    TextButton(onClick = onClearBuilderModel) {
                                        Icon(MaterialSymbols.Rounded.Close, contentDescription = stringResource(R.string.common_close), modifier = Modifier.size(16.dp))
                                    }
                                }
                            },
                            onClick = {
                                onDismiss()
                                onPickBuilderModel()
                            },
                        )
                    }
                }

                // 2. Reasoning Effort
                OptionSection(
                    title = stringResource(R.string.model_reasoning),
                    subtitle = stringResource(R.string.chat_options_reasoning_desc),
                ) {
                    val efforts = listOf(
                        null,
                        ReasoningEffort.NONE,
                        ReasoningEffort.LOW,
                        ReasoningEffort.MEDIUM,
                        ReasoningEffort.HIGH,
                        ReasoningEffort.MAX,
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        efforts.forEach { effort ->
                            val isSelected = state.selection?.reasoningEffort == effort
                            Surface(
                                onClick = {
                                    haptics.tick()
                                    onSelectReasoning(effort)
                                },
                                shape = CircleShape,
                                color = if (isSelected) scheme.primaryContainer else scheme.surfaceContainerHigh,
                                contentColor = if (isSelected) scheme.onPrimaryContainer else scheme.onSurfaceVariant,
                                border = BorderStroke(
                                    1.dp,
                                    if (isSelected) scheme.primary.copy(alpha = 0.65f) else scheme.outlineVariant.copy(alpha = 0.5f),
                                ),
                            ) {
                                Text(
                                    text = stringResource(effort.label),
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                                    modifier = Modifier.padding(horizontal = 13.dp, vertical = 8.dp),
                                )
                            }
                        }
                    }
                }

                // 3. Caveman Concise Mode
                OptionSection(
                    title = stringResource(R.string.chat_options_caveman_title),
                    subtitle = stringResource(R.string.chat_options_caveman_desc),
                ) {
                    ConnectedOptionsRow(
                        options = listOf(
                            CavemanLevel.OFF to stringResource(R.string.appearance_glass_off),
                            CavemanLevel.LITE to stringResource(R.string.chat_caveman_lite),
                            CavemanLevel.FULL to stringResource(R.string.chat_caveman_full),
                            CavemanLevel.ULTRA to stringResource(R.string.chat_caveman_ultra),
                        ),
                        selected = { it == state.cavemanLevel },
                        onSelect = {
                            haptics.tick()
                            onSelectCaveman(it)
                        },
                    )
                }

                // 4. Quick Launch: /goal & /doctor
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    QuickLaunchTile(
                        icon = MaterialSymbols.Rounded.Rocket_launch,
                        title = "/goal",
                        subtitle = stringResource(R.string.chat_options_goal_desc),
                        accent = scheme.primary,
                        onClick = {
                            haptics.tick()
                            configuringGoal = true
                        },
                        modifier = Modifier.weight(1f),
                    )
                    QuickLaunchTile(
                        icon = MaterialSymbols.Rounded.Monitoring,
                        title = "/doctor",
                        subtitle = stringResource(R.string.chat_options_doctor_desc),
                        accent = scheme.tertiary,
                        onClick = {
                            haptics.tick()
                            onDismiss()
                            onRunDoctor()
                        },
                        modifier = Modifier.weight(1f),
                    )
                }

                // 5. Session Controls
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    OptionToggleRow(
                        icon = MaterialSymbols.Rounded.Create_new_folder,
                        title = stringResource(R.string.chat_project_folder_action),
                        subtitle = state.folderName ?: stringResource(R.string.chat_options_workspace_none),
                        topRounded = true,
                        bottomRounded = false,
                        onClick = {
                            onDismiss()
                            onCreateProjectFolder()
                        },
                    )
                    if (onToggleIncognito != null) {
                        OptionToggleRow(
                            icon = GhostIcon,
                            title = stringResource(R.string.incognito_title),
                            subtitle = stringResource(R.string.chat_options_incognito_desc),
                            topRounded = false,
                            bottomRounded = false,
                            trailing = {
                                CheckSwitch(checked = state.incognito, onCheckedChange = null)
                            },
                            onClick = {
                                haptics.toggle(!state.incognito)
                                onToggleIncognito()
                            },
                        )
                    }
                    OptionToggleRow(
                        icon = MaterialSymbols.Rounded.Autorenew,
                        title = stringResource(R.string.chat_options_auto_continue),
                        subtitle = stringResource(R.string.chat_options_auto_continue_desc),
                        topRounded = false,
                        bottomRounded = true,
                        trailing = {
                            CheckSwitch(checked = state.autoContinue, onCheckedChange = null)
                        },
                        onClick = {
                            haptics.toggle(!state.autoContinue)
                            onToggleAutoContinue(!state.autoContinue)
                        },
                    )
                }

                // 6. Export / Fork / Manage Chat Bar
                if (state.isStarted) {
                    HorizontalDivider(color = scheme.outlineVariant.copy(alpha = 0.5f))
                    Row(
                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        onExport?.let { export ->
                            CompactSheetAction(MaterialSymbols.Rounded.Share, stringResource(R.string.chat_options_export)) {
                                onDismiss(); export()
                            }
                        }
                        onFork?.let { fork ->
                            CompactSheetAction(MaterialSymbols.Rounded.Call_split, stringResource(R.string.chat_fork)) {
                                onDismiss(); fork()
                            }
                        }
                        onRename?.let { rename ->
                            CompactSheetAction(MaterialSymbols.Rounded.Edit, stringResource(R.string.home_rename)) {
                                onDismiss(); rename()
                            }
                        }
                        onLook?.let { look ->
                            CompactSheetAction(MaterialSymbols.Rounded.Palette, stringResource(R.string.chat_look_title)) {
                                onDismiss(); look()
                            }
                        }
                        onDelete?.let { delete ->
                            CompactSheetAction(
                                icon = MaterialSymbols.Rounded.Delete,
                                label = stringResource(R.string.home_delete_chat),
                                tint = scheme.error,
                            ) {
                                onDismiss(); delete()
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GoalConfiguratorPanel(
    goalText: String,
    onGoalChange: (String) -> Unit,
    maxTurns: Float,
    onTurnsChange: (Float) -> Unit,
    verifyCmd: String,
    onVerifyChange: (String) -> Unit,
    milestonesText: String,
    onMilestonesChange: (String) -> Unit,
    keepImproving: Boolean,
    onKeepImprovingChange: (Boolean) -> Unit,
    onCancel: () -> Unit,
    onLaunch: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            text = stringResource(R.string.chat_goal_config_title),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold,
        )
        OutlinedTextField(
            value = goalText,
            onValueChange = onGoalChange,
            label = { Text(stringResource(R.string.chat_goal_objective_label)) },
            placeholder = { Text(stringResource(R.string.chat_goal_objective_hint)) },
            minLines = 2,
            maxLines = 4,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = verifyCmd,
            onValueChange = onVerifyChange,
            label = { Text(stringResource(R.string.chat_goal_verify_label)) },
            placeholder = { Text("pytest -q / python3 check.py") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = milestonesText,
            onValueChange = onMilestonesChange,
            label = { Text(stringResource(R.string.chat_goal_milestones_label)) },
            placeholder = { Text(stringResource(R.string.chat_goal_milestones_hint)) },
            minLines = 1,
            maxLines = 3,
            modifier = Modifier.fillMaxWidth(),
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.chat_goal_keep_improving), style = MaterialTheme.typography.labelLarge)
                Text(
                    stringResource(R.string.chat_goal_keep_improving_desc),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            CheckSwitch(checked = keepImproving, onCheckedChange = onKeepImprovingChange)
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(stringResource(R.string.chat_goal_max_turns), style = MaterialTheme.typography.labelLarge)
            Text(
                text = "${maxTurns.roundToInt()}",
                style = MaterialTheme.typography.labelLarge.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold),
                color = MaterialTheme.colorScheme.primary,
            )
        }
        Slider(value = maxTurns, onValueChange = onTurnsChange, valueRange = 1f..25f, steps = 23)
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End,
        ) {
            TextButton(onClick = onCancel) { Text(stringResource(R.string.home_delete_chat_cancel)) }
            Button(onClick = onLaunch, enabled = goalText.isNotBlank()) {
                Text(stringResource(R.string.chat_goal_launch_btn))
            }
        }
    }
}

@Composable
private fun OptionSection(
    title: String,
    subtitle: String,
    content: @Composable () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleSmallEmphasized,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Text(
            text = subtitle,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(2.dp))
        content()
    }
}

@Composable
private fun <T> ConnectedOptionsRow(
    options: List<Pair<T, String>>,
    selected: (T) -> Boolean,
    onSelect: (T) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
    ) {
        options.forEachIndexed { index, (value, label) ->
            val checked = selected(value)
            ToggleButton(
                checked = checked,
                onCheckedChange = { if (!checked) onSelect(value) },
                modifier = Modifier.weight(1f),
                shapes = when (index) {
                    0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                    options.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                    else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                },
                colors = ToggleButtonDefaults.toggleButtonColors(
                    containerColor = scheme.surfaceContainerHigh,
                    contentColor = scheme.onSurfaceVariant,
                    checkedContainerColor = scheme.primaryContainer,
                    checkedContentColor = scheme.onPrimaryContainer,
                ),
                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 9.dp),
            ) {
                Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}

@Composable
private fun QuickLaunchTile(
    icon: ImageVector,
    title: String,
    subtitle: String,
    accent: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Kx3GlassSurface(
        onClick = onClick,
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        accentBorder = accent.copy(alpha = 0.4f),
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier.size(26.dp).clip(CircleShape).background(accent.copy(alpha = 0.18f)),
                ) {
                    Icon(icon, contentDescription = null, tint = accent, modifier = Modifier.size(15.dp))
                }
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleSmall.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold),
                    color = accent,
                )
            }
            Text(
                text = subtitle,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun OptionToggleRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    topRounded: Boolean,
    bottomRounded: Boolean,
    trailing: (@Composable () -> Unit)? = null,
    onClick: () -> Unit,
) {
    val top = if (topRounded) 20.dp else 6.dp
    val bottom = if (bottomRounded) 20.dp else 6.dp
    val shape = RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
    Kx3GlassSurface(
        onClick = onClick,
        shape = shape,
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            trailing?.invoke()
        }
    }
}

@Composable
private fun CompactSheetAction(
    icon: ImageVector,
    label: String,
    tint: Color = MaterialTheme.colorScheme.onSurface,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f)),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
        ) {
            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(16.dp))
            Text(label, style = MaterialTheme.typography.labelMedium, color = tint, maxLines = 1)
        }
    }
}
