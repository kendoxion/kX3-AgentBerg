package com.kendoxion.kx3ag.feature.home

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.CutCornerShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Add
import com.composables.icons.materialsymbols.rounded.Auto_awesome
import com.composables.icons.materialsymbols.rounded.Check
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Image
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.AgentTalents
import com.kendoxion.kx3ag.data.settings.InventoryItemStats
import com.kendoxion.kx3ag.ui.avatar.AgentLook
import com.kendoxion.kx3ag.ui.avatar.AgentNameText
import com.kendoxion.kx3ag.ui.avatar.heroAccentColor
import com.kendoxion.kx3ag.ui.components.AgentAvatar
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.haptics.clickHaptics
import com.kendoxion.kx3ag.ui.theme.TacticalDisplayFont
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont

private val SLOT_CHAMFER = CutCornerShape(topStart = 5.dp, bottomEnd = 5.dp)
private val ARSENAL_CHAMFER = CutCornerShape(topStart = 8.dp, bottomEnd = 8.dp)

@Composable
fun DotaInventoryGrid(
    slots: List<String>,
    accentColor: Color,
    onSlotClick: (Int) -> Unit,
    modifier: Modifier = Modifier,
    slotStats: (Int, String) -> InventoryItemStats = { _, _ -> InventoryItemStats() },
    compact: Boolean = false,
) {
    val normalized = List(AgentProfile.INVENTORY_SLOT_COUNT) { idx -> slots.getOrElse(idx) { "" } }
    Surface(
        shape = ARSENAL_CHAMFER,
        color = Color(0xF005070B),
        border = BorderStroke(1.dp, accentColor.copy(alpha = 0.34f)),
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier.padding(if (compact) 4.dp else 6.dp),
            verticalArrangement = Arrangement.spacedBy(if (compact) 4.dp else 5.dp),
        ) {
            for (row in 0 until 2) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(if (compact) 4.dp else 5.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    for (col in 0 until 3) {
                        val slotIdx = row * 3 + col
                        val value = normalized[slotIdx]
                        val stats = slotStats(slotIdx, value)
                        InventorySlotCell(
                            value = value,
                            slotNumber = slotIdx + 1,
                            statBadge = stats.compactBadge(),
                            accentColor = accentColor,
                            onClick = { onSlotClick(slotIdx) },
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }
    }
}

private fun builtInItemDrawable(value: String): Int? = when {
    value == AgentProfile.ITEM_ETHEREAL_BLADE -> R.drawable.item_ethereal_blade
    AgentProfile.isDivineRapierSlot(value) -> R.drawable.item_divine_rapier
    value == AgentProfile.ITEM_DIFFUSAL_BLADE -> R.drawable.item_diffusal_blade
    value == AgentProfile.ITEM_BLINK_DAGGER -> R.drawable.item_blink_dagger
    value == AgentProfile.ITEM_EYE_OF_SKADI -> R.drawable.item_eye_of_skadi
    value == AgentProfile.ITEM_MANTA_STYLE -> R.drawable.item_manta_style
    else -> null
}

@Composable
private fun InventorySlotCell(
    value: String,
    slotNumber: Int,
    statBadge: String,
    accentColor: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val customBitmap = rememberLocalImageBitmap(value)
    val builtInRes = builtInItemDrawable(value)
    val hasItem = value.isNotBlank()
    val cellFill = remember {
        Brush.verticalGradient(listOf(Color(0xFF10131C), Color(0xFF07090E)))
    }
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .aspectRatio(1.48f)
            .clip(SLOT_CHAMFER)
            .background(cellFill)
            .clickable(onClick = onClick),
    ) {
        when {
            builtInRes != null -> Image(
                painter = painterResource(builtInRes),
                contentDescription = stringResource(R.string.lobby_slot_title, slotNumber),
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            customBitmap != null -> Image(
                bitmap = customBitmap,
                contentDescription = stringResource(R.string.lobby_slot_title, slotNumber),
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            else -> Icon(
                imageVector = MaterialSymbols.Rounded.Add,
                contentDescription = stringResource(R.string.lobby_slot_empty_desc, slotNumber),
                tint = accentColor.copy(alpha = 0.28f),
                modifier = Modifier.size(14.dp),
            )
        }
        if (statBadge.isNotEmpty()) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Color(0xCC04060A))
                    .padding(horizontal = 2.dp, vertical = 1.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = statBadge,
                    fontSize = 8.sp,
                    lineHeight = 9.sp,
                    fontFamily = TacticalMonoFont,
                    fontWeight = FontWeight.Bold,
                    color = accentColor,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Surface(
            color = Color.Transparent,
            shape = SLOT_CHAMFER,
            border = BorderStroke(
                width = if (hasItem) 1.2.dp else 0.75.dp,
                color = if (hasItem) accentColor.copy(alpha = 0.85f) else Color(0x2EFFFFFF),
            ),
            modifier = Modifier.fillMaxSize(),
        ) {}
    }
}

private data class QuickItemPreset(val label: String, val stats: InventoryItemStats)

private val DOTA_ITEM_STAT_PRESETS = listOf(
    QuickItemPreset("Skadi", InventoryItemStats(name = "Eye of Skadi", str = 22, agi = 22, intel = 22, hp = 220, mana = 220)),
    QuickItemPreset("Butterfly", InventoryItemStats(name = "Butterfly", agi = 35, damage = 25)),
    QuickItemPreset("Manta", InventoryItemStats(name = "Manta Style", str = 10, agi = 26, intel = 10, moveSpeed = 24)),
    QuickItemPreset("Diffusal", InventoryItemStats(name = "Diffusal Blade", agi = 15, intel = 10)),
    QuickItemPreset("Heart", InventoryItemStats(name = "Heart of Tarrasque", str = 35, hp = 250)),
    QuickItemPreset("BKB", InventoryItemStats(name = "Black King Bar", str = 10, damage = 24)),
)

private data class BuiltInItemChoice(
    val id: String,
    val title: String,
    val statTag: String,
    val drawableRes: Int,
    val accent: Color,
)

private val BUILT_IN_SIGNATURE_ITEMS = listOf(
    BuiltInItemChoice(AgentProfile.ITEM_ETHEREAL_BLADE, "Ethereal Blade", "+25 ALL", R.drawable.item_ethereal_blade, Color(0xFF00FF87)),
    BuiltInItemChoice(AgentProfile.ITEM_DIVINE_RAPIER, "Divine Rapier", "+350 DMG", R.drawable.item_divine_rapier, Color(0xFFFFB800)),
    BuiltInItemChoice(AgentProfile.ITEM_DIFFUSAL_BLADE, "Diffusal Blade", "+15 AGI", R.drawable.item_diffusal_blade, Color(0xFF00F0FF)),
    BuiltInItemChoice(AgentProfile.ITEM_BLINK_DAGGER, "Blink Dagger", "+25 MS", R.drawable.item_blink_dagger, Color(0xFF00B4FF)),
    BuiltInItemChoice(AgentProfile.ITEM_EYE_OF_SKADI, "Eye of Skadi", "+22 ALL", R.drawable.item_eye_of_skadi, Color(0xFF38BDF8)),
    BuiltInItemChoice(AgentProfile.ITEM_MANTA_STYLE, "Manta Style", "+26 AGI", R.drawable.item_manta_style, Color(0xFFC084FC)),
)

@Composable
fun InventorySlotPickerSheet(
    agent: AgentProfile,
    slotIndex: Int,
    onPickGalleryImage: () -> Unit,
    onSelectValue: (String) -> Unit,
    onSaveStats: (InventoryItemStats) -> Unit = {},
    onDismiss: () -> Unit,
) {
    val currentValue = agent.resolvedInventorySlots().getOrElse(slotIndex) { "" }
    val initialStats = remember(agent.id, slotIndex, currentValue, agent.inventorySlotStats) {
        agent.resolvedSlotStats(slotIndex, currentValue)
    }

    var itemName by remember(initialStats) { mutableStateOf(initialStats.name) }
    var strText by remember(initialStats) { mutableStateOf(intFieldText(initialStats.str)) }
    var agiText by remember(initialStats) { mutableStateOf(intFieldText(initialStats.agi)) }
    var intText by remember(initialStats) { mutableStateOf(intFieldText(initialStats.intel)) }
    var dmgText by remember(initialStats) { mutableStateOf(intFieldText(initialStats.damage)) }
    var armorText by remember(initialStats) { mutableStateOf(intFieldText(initialStats.armor)) }
    var hpText by remember(initialStats) { mutableStateOf(intFieldText(initialStats.hp)) }
    var manaText by remember(initialStats) { mutableStateOf(intFieldText(initialStats.mana)) }
    var msText by remember(initialStats) { mutableStateOf(intFieldText(initialStats.moveSpeed)) }

    fun applyPreset(preset: InventoryItemStats) {
        itemName = preset.name
        strText = intFieldText(preset.str)
        agiText = intFieldText(preset.agi)
        intText = intFieldText(preset.intel)
        dmgText = intFieldText(preset.damage)
        armorText = intFieldText(preset.armor)
        hpText = intFieldText(preset.hp)
        manaText = intFieldText(preset.mana)
        msText = intFieldText(preset.moveSpeed)
    }

    fun buildStats(): InventoryItemStats = InventoryItemStats(
        name = itemName.trim(),
        str = parseStatInt(strText),
        agi = parseStatInt(agiText),
        intel = parseStatInt(intText),
        damage = parseStatInt(dmgText),
        armor = parseStatInt(armorText),
        hp = parseStatInt(hpText),
        mana = parseStatInt(manaText),
        moveSpeed = parseStatInt(msText),
    )

    AppBottomSheet(onDismissRequest = onDismiss, modifier = Modifier.clickHaptics()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .navigationBarsPadding()
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                text = stringResource(R.string.lobby_slot_title, slotIndex + 1).uppercase(),
                style = MaterialTheme.typography.titleLargeEmphasized.copy(fontFamily = TacticalDisplayFont, letterSpacing = 1.sp),
            )

            Button(
                onClick = {
                    onSaveStats(buildStats())
                    onDismiss()
                    onPickGalleryImage()
                },
                shape = CutCornerShape(topStart = 10.dp, bottomEnd = 10.dp),
                contentPadding = PaddingValues(vertical = 13.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Icon(MaterialSymbols.Rounded.Image, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                Text(stringResource(R.string.lobby_slot_pick_image), modifier = Modifier.padding(start = ButtonDefaults.IconSpacing))
            }

            // All 6 built-in signature items horizontal carousel
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
            ) {
                BUILT_IN_SIGNATURE_ITEMS.forEach { item ->
                    val isSelected = if (item.id == AgentProfile.ITEM_DIVINE_RAPIER) {
                        AgentProfile.isDivineRapierSlot(currentValue)
                    } else {
                        currentValue == item.id
                    }
                    SignatureItemOptionCard(
                        title = item.title,
                        subtitle = item.statTag,
                        drawableRes = item.drawableRes,
                        selected = isSelected,
                        accent = item.accent,
                        onClick = {
                            onSelectValue(item.id)
                            onDismiss()
                        },
                        modifier = Modifier.width(104.dp),
                    )
                }
            }

            // Editable Item Attributes
            Surface(
                shape = CutCornerShape(topStart = 10.dp, bottomEnd = 10.dp),
                color = MaterialTheme.colorScheme.surfaceContainerHigh,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f)),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(
                        text = stringResource(R.string.item_stats_editor_title),
                        style = MaterialTheme.typography.titleSmall.copy(fontFamily = TacticalDisplayFont),
                    )

                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                    ) {
                        DOTA_ITEM_STAT_PRESETS.forEach { preset ->
                            Surface(
                                onClick = { applyPreset(preset.stats) },
                                shape = CutCornerShape(4.dp),
                                color = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.55f),
                                border = BorderStroke(0.8.dp, MaterialTheme.colorScheme.outlineVariant),
                            ) {
                                Text(
                                    text = preset.label,
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                                )
                            }
                        }
                    }

                    OutlinedTextField(
                        value = itemName,
                        onValueChange = { itemName = it },
                        label = { Text(stringResource(R.string.item_stat_name_label)) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        StatNumberField("STR", Color(0xFFFF2A54), strText, { strText = it }, Modifier.weight(1f))
                        StatNumberField("AGI", Color(0xFF00FF87), agiText, { agiText = it }, Modifier.weight(1f))
                        StatNumberField("INT", Color(0xFF00E5FF), intText, { intText = it }, Modifier.weight(1f))
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        StatNumberField("DMG", Color(0xFFFFB800), dmgText, { dmgText = it }, Modifier.weight(1f))
                        StatNumberField("ARM", Color(0xFFE2E8F0), armorText, { armorText = it }, Modifier.weight(1f))
                        StatNumberField("MS", Color(0xFFC084FC), msText, { msText = it }, Modifier.weight(1f))
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        StatNumberField("+HP", Color(0xFF4ADE80), hpText, { hpText = it }, Modifier.weight(1f))
                        StatNumberField("+MP", Color(0xFF38BDF8), manaText, { manaText = it }, Modifier.weight(1f))
                    }

                    Button(
                        onClick = {
                            onSaveStats(buildStats())
                            onDismiss()
                        },
                        shape = CutCornerShape(topStart = 10.dp, bottomEnd = 10.dp),
                        contentPadding = PaddingValues(vertical = 12.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(MaterialSymbols.Rounded.Check, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                        Text(stringResource(R.string.item_stats_apply_btn), modifier = Modifier.padding(start = ButtonDefaults.IconSpacing))
                    }
                }
            }

            if (currentValue.isNotBlank() || initialStats.hasAnyBonus) {
                OutlinedButton(
                    onClick = {
                        onSelectValue("")
                        onDismiss()
                    },
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                    shape = CutCornerShape(topStart = 10.dp, bottomEnd = 10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(MaterialSymbols.Rounded.Delete, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                    Text(stringResource(R.string.lobby_slot_clear), modifier = Modifier.padding(start = ButtonDefaults.IconSpacing))
                }
            }
        }
    }
}

@Composable
private fun StatNumberField(
    label: String,
    accent: Color,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    OutlinedTextField(
        value = value,
        onValueChange = { raw ->
            val filtered = raw.filterIndexed { idx, ch -> ch.isDigit() || (idx == 0 && ch == '-') }.take(5)
            onValueChange(filtered)
        },
        label = {
            Text(
                text = label,
                fontFamily = TacticalMonoFont,
                fontWeight = FontWeight.Bold,
                color = accent,
                maxLines = 1,
            )
        },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        modifier = modifier,
    )
}

private fun intFieldText(v: Int): String = if (v == 0) "" else v.toString()

private fun parseStatInt(raw: String): Int = raw.trim().toIntOrNull()?.coerceIn(-999, 9999) ?: 0

@Composable
private fun SignatureItemOptionCard(
    title: String,
    subtitle: String,
    drawableRes: Int,
    selected: Boolean,
    accent: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        shape = CutCornerShape(topStart = 8.dp, bottomEnd = 8.dp),
        color = if (selected) accent.copy(alpha = 0.16f) else MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(
            width = if (selected) 1.5.dp else 1.dp,
            color = if (selected) accent else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
        ),
        modifier = modifier,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(5.dp),
            modifier = Modifier.padding(8.dp),
        ) {
            Image(
                painter = painterResource(drawableRes),
                contentDescription = title,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(width = 68.dp, height = 50.dp)
                    .clip(CutCornerShape(4.dp)),
            )
            Text(title, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont), color = accent, fontWeight = FontWeight.Bold, maxLines = 1)
        }
    }
}

@Composable
fun HeroTalentTreeSheet(
    agent: AgentProfile,
    profileLevel: Int,
    onToggleChoice: (tierLevel: Int, choice: Int) -> Unit,
    onToggleLevel30All: (Boolean) -> Unit,
    onDismiss: () -> Unit,
) {
    val localeLang = LocalConfiguration.current.locales[0].language
    val isRu = localeLang.equals("ru", ignoreCase = true) || localeLang.equals("uk", ignoreCase = true)
    val tree = AgentTalents.treeFor(agent.specialKind).asReversed()
    val allUnlocked = AgentTalents.isAllUnlocked(agent, profileLevel)
    val reached30Naturally = profileLevel >= AgentTalents.GRANDMASTER_LEVEL
    val accent = heroAccentColor(agent.specialKind)
    val gold = Color(0xFFFFB800)
    val activeCount = AgentTalents.activeDirectives(agent, profileLevel).size

    AppBottomSheet(onDismissRequest = onDismiss, modifier = Modifier.clickHaptics()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .navigationBarsPadding()
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Surface(
                    shape = CircleShape,
                    color = Color(0xFF07090E),
                    border = BorderStroke(
                        width = if (allUnlocked) 2.dp else 1.4.dp,
                        color = if (activeCount > 0) gold else Color(0x55FFFFFF),
                    ),
                    shadowElevation = if (activeCount > 0) 8.dp else 0.dp,
                    modifier = Modifier.size(66.dp),
                ) {
                    AnimatedDotaTalentTreeEmblem(
                        talentChoices = agent.talentChoices,
                        allUnlocked = allUnlocked,
                        size = 66.dp,
                    )
                }
                Column(Modifier.weight(1f)) {
                    AgentNameText(
                        agent = agent,
                        style = MaterialTheme.typography.titleLargeEmphasized,
                        showSpecialBadge = agent.isSpecialHero,
                        dotaFont = true,
                    )
                    Text(
                        text = stringResource(R.string.talents_sheet_subtitle, profileLevel, activeCount),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                AgentAvatar(isWorking = allUnlocked, size = 40.dp, look = AgentLook.of(agent), interactive = true)
            }

            Surface(
                shape = CutCornerShape(topStart = 10.dp, bottomEnd = 10.dp),
                color = if (allUnlocked) gold.copy(alpha = 0.16f) else MaterialTheme.colorScheme.surfaceContainerHigh,
                border = BorderStroke(1.2.dp, if (allUnlocked) gold.copy(alpha = 0.75f) else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.4f)),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                ) {
                    Icon(
                        imageVector = MaterialSymbols.Rounded.Auto_awesome,
                        contentDescription = null,
                        tint = if (allUnlocked) gold else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = stringResource(R.string.talents_lvl30_title),
                            style = MaterialTheme.typography.titleSmall.copy(fontFamily = TacticalDisplayFont, letterSpacing = 0.4.sp),
                            color = if (allUnlocked) gold else MaterialTheme.colorScheme.onSurface,
                        )
                        Text(
                            text = stringResource(R.string.talents_lvl30_desc),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(
                        checked = allUnlocked,
                        enabled = !reached30Naturally,
                        onCheckedChange = onToggleLevel30All,
                    )
                }
            }

            tree.forEach { tier ->
                val picked = agent.talentChoices[tier.level]
                val leftActive = allUnlocked || picked == AgentTalents.CHOICE_LEFT
                val rightActive = allUnlocked || picked == AgentTalents.CHOICE_RIGHT
                val tierLit = leftActive || rightActive
                val tierColor by animateColorAsState(
                    targetValue = if (tierLit) gold else MaterialTheme.colorScheme.outlineVariant,
                    animationSpec = tween(320),
                    label = "tierBorder_${tier.level}",
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    TalentBranchNode(
                        title = if (isRu) tier.left.titleRu else tier.left.titleEn,
                        active = leftActive,
                        isLeft = true,
                        glowColor = gold,
                        accentColor = accent,
                        onClick = { if (!allUnlocked) onToggleChoice(tier.level, AgentTalents.CHOICE_LEFT) },
                        modifier = Modifier.weight(1f),
                    )
                    Surface(
                        shape = CutCornerShape(6.dp),
                        color = if (tierLit) gold.copy(alpha = 0.24f) else MaterialTheme.colorScheme.surfaceContainerHighest,
                        border = BorderStroke(if (tierLit) 1.5.dp else 1.dp, tierColor),
                        shadowElevation = if (tierLit) 6.dp else 0.dp,
                        modifier = Modifier.size(36.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text(
                                text = tier.level.toString(),
                                style = MaterialTheme.typography.labelLarge.copy(fontFamily = TacticalMonoFont),
                                fontWeight = FontWeight.ExtraBold,
                                color = if (tierLit) Color(0xFFFFE599) else MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                    TalentBranchNode(
                        title = if (isRu) tier.right.titleRu else tier.right.titleEn,
                        active = rightActive,
                        isLeft = false,
                        glowColor = gold,
                        accentColor = accent,
                        onClick = { if (!allUnlocked) onToggleChoice(tier.level, AgentTalents.CHOICE_RIGHT) },
                        modifier = Modifier.weight(1f),
                    )
                }
            }

            Spacer(Modifier.height(4.dp))
            Text(
                text = stringResource(R.string.talents_footer_note),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun TalentBranchNode(
    title: String,
    active: Boolean,
    isLeft: Boolean,
    glowColor: Color,
    accentColor: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val sweep by animateFloatAsState(
        targetValue = if (active) 1f else 0f,
        animationSpec = tween(durationMillis = 440, easing = FastOutSlowInEasing),
        label = "branchNodeSweep",
    )
    var prevActive by remember { mutableStateOf(active) }
    val flare = remember { Animatable(0f) }
    LaunchedEffect(active) {
        if (active && !prevActive) {
            flare.snapTo(1f)
            flare.animateTo(0f, animationSpec = tween(durationMillis = 620, easing = FastOutSlowInEasing))
        }
        prevActive = active
    }
    val scale by animateFloatAsState(
        targetValue = if (flare.value > 0.35f) 1.035f else 1f,
        animationSpec = spring(stiffness = Spring.StiffnessMediumLow, dampingRatio = Spring.DampingRatioMediumBouncy),
        label = "branchNodeScale",
    )
    val borderColor by animateColorAsState(
        targetValue = if (active) glowColor.copy(alpha = (0.85f + 0.15f * flare.value).coerceAtMost(1f))
        else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.4f),
        animationSpec = tween(260),
        label = "branchBorderColor",
    )

    Surface(
        onClick = onClick,
        shape = CutCornerShape(topStart = 8.dp, bottomEnd = 8.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(
            width = if (active) (1.5f + flare.value * 0.9f).dp else 1.dp,
            color = borderColor,
        ),
        shadowElevation = if (active) (4f + flare.value * 8f).dp else 0.dp,
        modifier = modifier.graphicsLayer {
            scaleX = scale
            scaleY = scale
        },
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .fillMaxWidth()
                .drawBehind {
                    if (sweep > 0.01f) {
                        val litWidth = size.width * sweep
                        val leftX = if (isLeft) size.width - litWidth else 0f
                        // Outward molten-gold branch ignition sweep from the central level trunk
                        val gradientColors = if (isLeft) {
                            listOf(
                                accentColor.copy(alpha = 0.18f),
                                glowColor.copy(alpha = 0.28f + flare.value * 0.25f),
                                Color(0xFFFFF2B2).copy(alpha = 0.20f + flare.value * 0.35f),
                            )
                        } else {
                            listOf(
                                Color(0xFFFFF2B2).copy(alpha = 0.20f + flare.value * 0.35f),
                                glowColor.copy(alpha = 0.28f + flare.value * 0.25f),
                                accentColor.copy(alpha = 0.18f),
                            )
                        }
                        drawRect(
                            brush = Brush.horizontalGradient(
                                colors = gradientColors,
                                startX = leftX,
                                endX = leftX + litWidth,
                            ),
                            topLeft = Offset(leftX, 0f),
                            size = Size(litWidth, size.height),
                        )
                        // Leading spark edge while igniting outward
                        if (flare.value > 0.03f) {
                            val sparkX = if (isLeft) leftX else leftX + litWidth
                            drawRect(
                                brush = Brush.horizontalGradient(
                                    colors = listOf(Color.Transparent, Color(0xFFFFF6C8).copy(alpha = flare.value * 0.78f), Color.Transparent),
                                    startX = sparkX - 24.dp.toPx(),
                                    endX = sparkX + 24.dp.toPx(),
                                ),
                                topLeft = Offset((sparkX - 24.dp.toPx()).coerceAtLeast(0f), 0f),
                                size = Size(48.dp.toPx(), size.height),
                            )
                        }
                    }
                }
                .padding(horizontal = 10.dp, vertical = 12.dp),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                color = if (active) Color(0xFFFFF4D1) else MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
