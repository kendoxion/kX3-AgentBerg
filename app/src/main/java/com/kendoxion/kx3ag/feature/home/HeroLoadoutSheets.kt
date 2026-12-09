package com.kendoxion.kx3ag.feature.home

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Add
import com.composables.icons.materialsymbols.rounded.Auto_awesome
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Image
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.AgentTalents
import com.kendoxion.kx3ag.data.settings.SpecialHeroKind
import com.kendoxion.kx3ag.ui.avatar.AgentLook
import com.kendoxion.kx3ag.ui.avatar.AgentNameText
import com.kendoxion.kx3ag.ui.components.AgentAvatar
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.haptics.clickHaptics
import kotlinx.coroutines.launch

@Composable
fun DotaInventoryGrid(
    slots: List<String>,
    accentColor: Color,
    onSlotClick: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val normalized = List(AgentProfile.INVENTORY_SLOT_COUNT) { idx -> slots.getOrElse(idx) { "" } }
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = Color(0xCC0D131D),
        border = BorderStroke(1.dp, accentColor.copy(alpha = 0.35f)),
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier.padding(6.dp),
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            for (row in 0 until 2) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    for (col in 0 until 3) {
                        val slotIdx = row * 3 + col
                        InventorySlotCell(
                            value = normalized[slotIdx],
                            slotNumber = slotIdx + 1,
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
    accentColor: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val customBitmap = rememberLocalImageBitmap(value)
    val hasItem = value.isNotBlank()
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .aspectRatio(1.33f)
            .clip(RoundedCornerShape(8.dp))
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF1D2430), Color(0xFF11161F)),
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
            value == AgentProfile.ITEM_RADIANCE -> Image(
                painter = painterResource(R.drawable.item_radiance),
                contentDescription = stringResource(R.string.hero_item_radiance),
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
                tint = Color(0x55A7B4C9),
                modifier = Modifier.size(16.dp),
            )
        }
        // Subtle metallic Dota slot rim
        Surface(
            color = Color.Transparent,
            shape = RoundedCornerShape(8.dp),
            border = BorderStroke(
                width = if (hasItem) 1.25.dp else 0.75.dp,
                color = if (hasItem) accentColor.copy(alpha = 0.7f) else Color(0x336C7B95),
            ),
            modifier = Modifier.fillMaxSize(),
        ) {}
    }
}

@Composable
fun InventorySlotPickerSheet(
    agent: AgentProfile,
    slotIndex: Int,
    onSelectValue: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val currentValue = agent.resolvedInventorySlots().getOrElse(slotIndex) { "" }
    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            scope.launch {
                val saved = HeroMediaStorage.saveInventorySlotImage(context, agent.id, slotIndex, uri)
                if (saved != null) {
                    onSelectValue(saved)
                    onDismiss()
                }
            }
        }
    }

    AppBottomSheet(onDismissRequest = onDismiss, modifier = Modifier.clickHaptics()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .navigationBarsPadding()
                .padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(
                text = stringResource(R.string.lobby_slot_title, slotIndex + 1),
                style = MaterialTheme.typography.titleLargeEmphasized,
            )
            Text(
                text = stringResource(R.string.lobby_slot_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            Button(
                onClick = { imagePicker.launch("image/*") },
                shape = MaterialTheme.shapes.extraLarge,
                contentPadding = PaddingValues(vertical = 14.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Icon(MaterialSymbols.Rounded.Image, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                Text(stringResource(R.string.lobby_slot_pick_image), modifier = Modifier.padding(start = ButtonDefaults.IconSpacing))
            }

            Text(
                text = stringResource(R.string.lobby_signature_items_label),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.primary,
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                SignatureItemOptionCard(
                    title = stringResource(R.string.hero_item_ethereal_blade),
                    subtitle = AgentProfile.MORPHLING_AGENT_NAME,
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
                    title = stringResource(R.string.hero_item_radiance),
                    subtitle = AgentProfile.ANTI_MAGE_AGENT_NAME,
                    drawableRes = R.drawable.item_radiance,
                    selected = currentValue == AgentProfile.ITEM_RADIANCE,
                    accent = Color(0xFFF5B841),
                    onClick = {
                        onSelectValue(AgentProfile.ITEM_RADIANCE)
                        onDismiss()
                    },
                    modifier = Modifier.weight(1f),
                )
            }

            if (currentValue.isNotBlank()) {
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
        shape = RoundedCornerShape(16.dp),
        color = if (selected) accent.copy(alpha = 0.16f) else MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(
            width = if (selected) 1.5.dp else 1.dp,
            color = if (selected) accent else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
        ),
        modifier = modifier,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(12.dp),
        ) {
            Image(
                painter = painterResource(drawableRes),
                contentDescription = title,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(width = 76.dp, height = 56.dp)
                    .clip(RoundedCornerShape(10.dp)),
            )
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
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
    val tree = AgentTalents.treeFor(agent.specialKind).asReversed() // Dota order: 25 -> 20 -> 15 -> 10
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
                AgentAvatar(isWorking = allUnlocked, size = 48.dp, look = AgentLook.of(agent), interactive = true)
                Column(Modifier.weight(1f)) {
                    AgentNameText(agent, style = MaterialTheme.typography.titleLargeEmphasized, showSpecialBadge = agent.isSpecialHero)
                    Text(
                        text = stringResource(R.string.talents_sheet_subtitle, profileLevel, activeCount),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            // Level 30 Grandmaster All-Talents banner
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
                            style = MaterialTheme.typography.titleSmall,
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

            // Dota-style Talent Tree rows (25 / 20 / 15 / 10)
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
                                style = MaterialTheme.typography.labelLarge,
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
