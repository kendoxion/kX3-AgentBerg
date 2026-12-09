package com.kendoxion.kx3ag.feature.home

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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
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
import com.kendoxion.kx3ag.data.settings.SpecialHeroKind
import com.kendoxion.kx3ag.ui.avatar.AgentLook
import com.kendoxion.kx3ag.ui.avatar.AgentNameText
import com.kendoxion.kx3ag.ui.components.AgentAvatar
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.haptics.clickHaptics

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
        shape = RoundedCornerShape(10.dp),
        color = Color(0xD9090D14),
        border = BorderStroke(1.dp, accentColor.copy(alpha = 0.42f)),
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
    val hasItem = value.isNotBlank()
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .aspectRatio(1.42f)
            .clip(RoundedCornerShape(6.dp))
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF1E2634), Color(0xFF0E131B)),
                ),
            )
            .clickable(onClick = onClick),
    ) {
        when {
            value == AgentProfile.ITEM_ETHEREAL_BLADE -> Image(
                painter = painterResource(R.drawable.item_ethereal_blade),
                contentDescription = stringResource(R.string.hero_item_ethereal_blade),
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            AgentProfile.isDivineRapierSlot(value) -> Image(
                painter = painterResource(R.drawable.item_divine_rapier),
                contentDescription = stringResource(R.string.hero_item_divine_rapier),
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
                tint = Color(0x5CA7B4C9),
                modifier = Modifier.size(15.dp),
            )
        }
        if (statBadge.isNotEmpty()) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Color(0xB8060910))
                    .padding(horizontal = 2.dp, vertical = 1.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = statBadge,
                    fontSize = 8.5.sp,
                    lineHeight = 9.5.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = Color(0xFFFEF08A),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Surface(
            color = Color.Transparent,
            shape = RoundedCornerShape(6.dp),
            border = BorderStroke(
                width = if (hasItem) 1.2.dp else 0.75.dp,
                color = if (hasItem) accentColor.copy(alpha = 0.80f) else Color(0x3D6C7B95),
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
    QuickItemPreset("Heart", InventoryItemStats(name = "Heart of Tarrasque", str = 35, hp = 250)),
    QuickItemPreset("BKB", InventoryItemStats(name = "Black King Bar", str = 10, damage = 24)),
    QuickItemPreset("Power Treads", InventoryItemStats(name = "Power Treads", agi = 10, moveSpeed = 45)),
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
                text = stringResource(R.string.lobby_slot_title, slotIndex + 1),
                style = MaterialTheme.typography.titleLargeEmphasized.copy(fontFamily = FontFamily.Serif),
            )

            // 1. Pick custom PNG/JPG image from phone gallery
            Button(
                onClick = {
                    onSaveStats(buildStats())
                    onDismiss()
                    onPickGalleryImage()
                },
                shape = MaterialTheme.shapes.extraLarge,
                contentPadding = PaddingValues(vertical = 13.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Icon(MaterialSymbols.Rounded.Image, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                Text(stringResource(R.string.lobby_slot_pick_image), modifier = Modifier.padding(start = ButtonDefaults.IconSpacing))
            }

            // 2. Signature Hero Items (with official Dota 2 stats)
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                SignatureItemOptionCard(
                    title = stringResource(R.string.hero_item_ethereal_blade),
                    subtitle = "+25 ALL",
                    drawableRes = R.drawable.item_ethereal_blade,
                    selected = currentValue == AgentProfile.ITEM_ETHEREAL_BLADE,
                    accent = Color(0xFF34EAB9),
                    onClick = {
                        onSelectValue(AgentProfile.ITEM_ETHEREAL_BLADE)
                        onDismiss()
                    },
                    modifier = Modifier.weight(1f),
                )
                SignatureItemOptionCard(
                    title = stringResource(R.string.hero_item_divine_rapier),
                    subtitle = "+350 DMG",
                    drawableRes = R.drawable.item_divine_rapier,
                    selected = AgentProfile.isDivineRapierSlot(currentValue),
                    accent = Color(0xFFF5B841),
                    onClick = {
                        onSelectValue(AgentProfile.ITEM_DIVINE_RAPIER)
                        onDismiss()
                    },
                    modifier = Modifier.weight(1f),
                )
            }

            // 3. Editable Item Attributes (Live Hero HUD Stat Calculator!)
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surfaceContainerHigh,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.45f)),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(
                        text = stringResource(R.string.item_stats_editor_title),
                        style = MaterialTheme.typography.titleSmall.copy(fontFamily = FontFamily.Serif),
                        fontWeight = FontWeight.Bold,
                    )

                    // Quick Dota 2 stat presets row
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                    ) {
                        DOTA_ITEM_STAT_PRESETS.forEach { preset ->
                            Surface(
                                onClick = { applyPreset(preset.stats) },
                                shape = CircleShape,
                                color = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.55f),
                                border = BorderStroke(0.8.dp, MaterialTheme.colorScheme.outlineVariant),
                            ) {
                                Text(
                                    text = preset.label,
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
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
                        StatNumberField("STR", Color(0xFFEF4444), strText, { strText = it }, Modifier.weight(1f))
                        StatNumberField("AGI", Color(0xFF22C55E), agiText, { agiText = it }, Modifier.weight(1f))
                        StatNumberField("INT", Color(0xFF38BDF8), intText, { intText = it }, Modifier.weight(1f))
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        StatNumberField("DMG", Color(0xFFF59E0B), dmgText, { dmgText = it }, Modifier.weight(1f))
                        StatNumberField("ARM", Color(0xFFCBD5E1), armorText, { armorText = it }, Modifier.weight(1f))
                        StatNumberField("MS", Color(0xFFA78BFA), msText, { msText = it }, Modifier.weight(1f))
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        StatNumberField("+HP", Color(0xFF4ADE80), hpText, { hpText = it }, Modifier.weight(1f))
                        StatNumberField("+MP", Color(0xFF60A5FA), manaText, { manaText = it }, Modifier.weight(1f))
                    }

                    Button(
                        onClick = {
                            onSaveStats(buildStats())
                            onDismiss()
                        },
                        shape = MaterialTheme.shapes.extraLarge,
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
                    shape = MaterialTheme.shapes.extraLarge,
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
        shape = RoundedCornerShape(14.dp),
        color = if (selected) accent.copy(alpha = 0.16f) else MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(
            width = if (selected) 1.5.dp else 1.dp,
            color = if (selected) accent else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
        ),
        modifier = modifier,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.padding(10.dp),
        ) {
            Image(
                painter = painterResource(drawableRes),
                contentDescription = title,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(width = 74.dp, height = 52.dp)
                    .clip(RoundedCornerShape(8.dp)),
            )
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, style = MaterialTheme.typography.labelSmall, color = accent, fontWeight = FontWeight.Bold, maxLines = 1)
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
    val isRu = LocalConfiguration.current.locales[0].language.equals("ru", ignoreCase = true)
    val tree = AgentTalents.treeFor(agent.specialKind).asReversed()
    val allUnlocked = AgentTalents.isAllUnlocked(agent, profileLevel)
    val reached30Naturally = profileLevel >= AgentTalents.GRANDMASTER_LEVEL
    val accent = when (agent.specialKind) {
        SpecialHeroKind.ANTI_MAGE -> Color(0xFFC084FC)
        SpecialHeroKind.MORPHLING -> Color(0xFF38BDF8)
        SpecialHeroKind.NONE -> MaterialTheme.colorScheme.primary
    }
    val gold = Color(0xFFF5B841)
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
                Image(
                    painter = painterResource(R.drawable.ic_dota_talents),
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.size(48.dp).clip(CircleShape),
                )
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
                shape = RoundedCornerShape(16.dp),
                color = if (allUnlocked) gold.copy(alpha = 0.16f) else MaterialTheme.colorScheme.surfaceContainerHigh,
                border = BorderStroke(1.2.dp, if (allUnlocked) gold.copy(alpha = 0.7f) else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.4f)),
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
                            style = MaterialTheme.typography.titleSmall.copy(fontFamily = FontFamily.Serif, letterSpacing = 0.6.sp),
                            fontWeight = FontWeight.Bold,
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
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    TalentBranchNode(
                        title = if (isRu) tier.left.titleRu else tier.left.titleEn,
                        active = leftActive,
                        glowColor = if (allUnlocked) gold else accent,
                        onClick = { if (!allUnlocked) onToggleChoice(tier.level, AgentTalents.CHOICE_LEFT) },
                        modifier = Modifier.weight(1f),
                    )
                    Surface(
                        shape = CircleShape,
                        color = if (leftActive || rightActive) (if (allUnlocked) gold else accent).copy(alpha = 0.22f) else MaterialTheme.colorScheme.surfaceContainerHighest,
                        border = BorderStroke(1.2.dp, if (leftActive || rightActive) (if (allUnlocked) gold else accent) else MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.size(36.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text(
                                text = tier.level.toString(),
                                style = MaterialTheme.typography.labelLarge.copy(fontFamily = FontFamily.Serif),
                                fontWeight = FontWeight.ExtraBold,
                                color = if (allUnlocked) gold else MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                    TalentBranchNode(
                        title = if (isRu) tier.right.titleRu else tier.right.titleEn,
                        active = rightActive,
                        glowColor = if (allUnlocked) gold else accent,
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
    glowColor: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(14.dp),
        color = if (active) glowColor.copy(alpha = 0.18f) else MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(
            width = if (active) 1.4.dp else 1.dp,
            color = if (active) glowColor.copy(alpha = 0.85f) else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.4f),
        ),
        modifier = modifier,
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 12.dp),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                color = if (active) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
