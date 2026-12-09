package com.kendoxion.kx3ag.feature.home

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Auto_awesome
import com.composables.icons.materialsymbols.rounded.Check
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Image
import com.composables.icons.materialsymbols.rounded.Shield
import com.composables.icons.materialsymbols.rounded.Tune
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.AgentSettings
import com.kendoxion.kx3ag.data.settings.AgentTalents
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.data.settings.SpecialHeroKind
import com.kendoxion.kx3ag.ui.avatar.AgentLook
import com.kendoxion.kx3ag.ui.avatar.AgentNameText
import com.kendoxion.kx3ag.ui.avatar.AttributeShiftPulse
import com.kendoxion.kx3ag.ui.avatar.SpecialHeroAnimatedAvatar
import com.kendoxion.kx3ag.ui.components.AgentAvatar
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.haptics.clickHaptics
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

@Composable
fun HeroLobbyStage(
    agents: AgentSettings,
    ui: InterfaceSettings,
    profileLevel: Int,
    onSelectLobbyAgent: (String) -> Unit,
    onActivateAgent: (String) -> Unit,
    onUpdateScale: (Float) -> Unit,
    onUpdateBackground: (String) -> Unit,
    onToggleShowLobby: (Boolean) -> Unit,
    onUpdateInventorySlot: (agentId: String, slotIndex: Int, value: String) -> Unit,
    onToggleTalent: (agentId: String, tierLevel: Int, choice: Int) -> Unit,
    onToggleLevel30All: (agentId: String, enabled: Boolean) -> Unit,
    onMorphlingShift: (agentId: String, agility: Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val hero = remember(agents, ui.lobbyAgentId) {
        agents.find(ui.lobbyAgentId)
            ?: agents.find(AgentProfile.MORPHLING_AGENT_ID)
            ?: agents.active
    }
    val customBg = rememberLocalImageBitmap(ui.lobbyBackgroundPath)
    var editingSlot by remember(hero.id) { mutableStateOf<Int?>(null) }
    var showingTalents by remember { mutableStateOf(false) }
    var showingCustomize by remember { mutableStateOf(false) }

    // Interactive ability state for Counterspell & Attribute Shift
    var counterspellActive by remember(hero.id) { mutableStateOf(false) }
    var shiftPulse by remember(hero.id) { mutableStateOf(AttributeShiftPulse.IDLE) }
    var skillTrigger by remember(hero.id) { mutableIntStateOf(0) }

    LaunchedEffect(shiftPulse, skillTrigger) {
        if (shiftPulse != AttributeShiftPulse.IDLE) {
            delay(1_450L)
            shiftPulse = AttributeShiftPulse.IDLE
        }
    }

    val accentColor by animateColorAsState(
        targetValue = when (hero.specialKind) {
            SpecialHeroKind.ANTI_MAGE -> Color(0xFFC084FC)
            SpecialHeroKind.MORPHLING -> when (shiftPulse) {
                AttributeShiftPulse.AGILITY -> Color(0xFF22C55E)
                AttributeShiftPulse.STRENGTH -> Color(0xFFEF4444)
                AttributeShiftPulse.IDLE -> Color(0xFF38BDF8)
            }
            SpecialHeroKind.NONE -> MaterialTheme.colorScheme.primary
        },
        animationSpec = tween(300),
        label = "lobbyAccent",
    )
    val defaultBackdrop = remember(hero.specialKind) {
        when (hero.specialKind) {
            SpecialHeroKind.ANTI_MAGE -> Brush.linearGradient(
                listOf(Color(0xFF1A0F2E), Color(0xFF0E1322), Color(0xFF230F3A)),
            )
            SpecialHeroKind.MORPHLING -> Brush.linearGradient(
                listOf(Color(0xFF082032), Color(0xFF0D1B2A), Color(0xFF0B2E2A)),
            )
            SpecialHeroKind.NONE -> Brush.linearGradient(
                listOf(Color(0xFF17141F), Color(0xFF10131C), Color(0xFF1E1710)),
            )
        }
    }
    val heroSize = (BASE_HERO_DP * ui.clampedLobbyScale).dp
    val isActiveChatAgent = hero.id == agents.active.id
    val allTalentsUnlocked = AgentTalents.isAllUnlocked(hero, profileLevel)

    Surface(
        shape = RoundedCornerShape(26.dp),
        color = Color(0xFF0D121B),
        border = BorderStroke(1.2.dp, accentColor.copy(alpha = 0.42f)),
        modifier = modifier
            .fillMaxWidth()
            .padding(top = 6.dp, bottom = 6.dp),
    ) {
        Box(Modifier.fillMaxWidth()) {
            // Custom PNG/JPG lobby background OR themed Dota obsidian stage gradient
            if (customBg != null) {
                Image(
                    bitmap = customBg,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.matchParentSize(),
                )
                Box(
                    Modifier
                        .matchParentSize()
                        .background(
                            Brush.verticalGradient(
                                listOf(
                                    Color(0xA6080B12),
                                    Color(0x88080B12),
                                    Color(0xD6080B12),
                                ),
                            ),
                        ),
                )
            } else {
                Box(
                    Modifier
                        .matchParentSize()
                        .background(defaultBackdrop),
                )
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                // Row 1: Hero selector pills + Customize Lobby button
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier
                            .weight(1f)
                            .horizontalScroll(rememberScrollState()),
                    ) {
                        agents.agents.forEach { candidate ->
                            val selected = candidate.id == hero.id
                            val chipColor = when {
                                !selected -> Color(0x55171F2C)
                                candidate.isAntiMage -> Color(0x45A855F7)
                                candidate.isMorphling -> Color(0x4538BDF8)
                                else -> MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.65f)
                            }
                            Surface(
                                onClick = { onSelectLobbyAgent(candidate.id) },
                                shape = CircleShape,
                                color = chipColor,
                                border = BorderStroke(
                                    width = if (selected) 1.2.dp else 0.75.dp,
                                    color = if (selected) accentColor.copy(alpha = 0.85f) else Color(0x33FFFFFF),
                                ),
                            ) {
                                Text(
                                    text = candidate.name,
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                    color = if (selected) Color.White else Color(0xCCCBD5E1),
                                    maxLines = 1,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                )
                            }
                        }
                    }
                    Surface(
                        onClick = { showingCustomize = true },
                        shape = CircleShape,
                        color = Color(0x70151C28),
                        border = BorderStroke(1.dp, Color(0x40FFFFFF)),
                    ) {
                        Box(Modifier.padding(7.dp), contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = MaterialSymbols.Rounded.Tune,
                                contentDescription = stringResource(R.string.lobby_customize_title),
                                tint = Color.White,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }
                }

                // Row 2: Animated Hero Stage (centered & scalable)
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        if (hero.isSpecialHero) {
                            SpecialHeroAnimatedAvatar(
                                kind = hero.specialKind,
                                size = heroSize,
                                isWorking = false,
                                interactive = true,
                                morphlingAgility = hero.morphlingAgility,
                                shiftPulse = shiftPulse,
                                counterspellForced = counterspellActive,
                                skillTrigger = skillTrigger,
                                onTap = {
                                    if (hero.isAntiMage) {
                                        counterspellActive = !counterspellActive
                                    } else if (hero.isMorphling) {
                                        shiftPulse = if (hero.morphlingAgility >= 50) AttributeShiftPulse.AGILITY else AttributeShiftPulse.STRENGTH
                                    }
                                },
                            )
                        } else {
                            AgentAvatar(
                                isWorking = false,
                                size = heroSize,
                                look = AgentLook.of(hero),
                                interactive = true,
                            )
                        }
                    }

                    AgentNameText(
                        agent = hero,
                        style = MaterialTheme.typography.titleLarge,
                        showSpecialBadge = hero.isSpecialHero,
                    )

                    // Quick Action Pills: Active Agent + Lv.30 Talents + Hero Skills
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        // Set as Default Chat Agent pill
                        Surface(
                            onClick = { onActivateAgent(hero.id) },
                            shape = CircleShape,
                            color = if (isActiveChatAgent) accentColor.copy(alpha = 0.24f) else Color(0x66171F2C),
                            border = BorderStroke(1.dp, if (isActiveChatAgent) accentColor else Color(0x40FFFFFF)),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            ) {
                                if (isActiveChatAgent) {
                                    Icon(MaterialSymbols.Rounded.Check, contentDescription = null, tint = accentColor, modifier = Modifier.size(14.dp))
                                }
                                Text(
                                    text = stringResource(if (isActiveChatAgent) R.string.lobby_hero_active else R.string.lobby_hero_set_active),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White,
                                )
                            }
                        }

                        // Lv.30 Talent Tree pill
                        Surface(
                            onClick = { showingTalents = true },
                            shape = CircleShape,
                            color = if (allTalentsUnlocked) Color(0x3DF5B841) else Color(0x66171F2C),
                            border = BorderStroke(1.dp, if (allTalentsUnlocked) Color(0xFFF5B841) else Color(0x55F5B841)),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            ) {
                                Icon(MaterialSymbols.Rounded.Auto_awesome, contentDescription = null, tint = Color(0xFFF5B841), modifier = Modifier.size(14.dp))
                                Text(
                                    text = stringResource(R.string.lobby_talents_btn),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = Color(0xFFFFE4A3),
                                )
                            }
                        }
                    }
                }

                // Row 3: Interactive Hero Skill Strip (Counterspell for Anti-Mage | Attribute Shift AGI/STR for Morphling)
                when (hero.specialKind) {
                    SpecialHeroKind.ANTI_MAGE -> CounterspellControlRow(
                        active = counterspellActive,
                        onTrigger = {
                            counterspellActive = !counterspellActive
                            skillTrigger++
                        },
                    )
                    SpecialHeroKind.MORPHLING -> AttributeShiftControlRow(
                        agility = hero.morphlingAgility,
                        activePulse = shiftPulse,
                        onShiftAgility = {
                            val next = (hero.morphlingAgility + 15).coerceAtMost(100)
                            shiftPulse = AttributeShiftPulse.AGILITY
                            skillTrigger++
                            onMorphlingShift(hero.id, next)
                        },
                        onShiftStrength = {
                            val next = (hero.morphlingAgility - 15).coerceAtLeast(0)
                            shiftPulse = AttributeShiftPulse.STRENGTH
                            skillTrigger++
                            onMorphlingShift(hero.id, next)
                        },
                    )
                    SpecialHeroKind.NONE -> Unit
                }

                // Row 4: 6-Slot Dota Inventory (3×2) — tap any slot to insert PNG/JPG or signature item!
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.weight(0.42f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = stringResource(R.string.lobby_inventory_title),
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.Bold,
                            color = Color.White,
                        )
                        Text(
                            text = stringResource(R.string.lobby_inventory_hint),
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xB8CBD5E1),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    DotaInventoryGrid(
                        slots = hero.resolvedInventorySlots(),
                        accentColor = accentColor,
                        onSlotClick = { slotIdx -> editingSlot = slotIdx },
                        modifier = Modifier.weight(0.58f),
                    )
                }
            }
        }
    }

    editingSlot?.let { idx ->
        InventorySlotPickerSheet(
            agent = hero,
            slotIndex = idx,
            onSelectValue = { value -> onUpdateInventorySlot(hero.id, idx, value) },
            onDismiss = { editingSlot = null },
        )
    }

    if (showingTalents) {
        HeroTalentTreeSheet(
            agent = hero,
            profileLevel = profileLevel,
            onToggleChoice = { tier, choice -> onToggleTalent(hero.id, tier, choice) },
            onToggleLevel30All = { enabled -> onToggleLevel30All(hero.id, enabled) },
            onDismiss = { showingTalents = false },
        )
    }

    if (showingCustomize) {
        LobbyCustomizeSheet(
            ui = ui,
            onUpdateScale = onUpdateScale,
            onUpdateBackground = onUpdateBackground,
            onToggleShowLobby = { shown ->
                onToggleShowLobby(shown)
                if (!shown) showingCustomize = false
            },
            onDismiss = { showingCustomize = false },
        )
    }
}

@Composable
private fun CounterspellControlRow(
    active: Boolean,
    onTrigger: () -> Unit,
) {
    Surface(
        onClick = onTrigger,
        shape = RoundedCornerShape(14.dp),
        color = if (active) Color(0x459333EA) else Color(0x66151926),
        border = BorderStroke(1.2.dp, if (active) Color(0xFFE879F9) else Color(0x55A855F7)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
        ) {
            Surface(
                shape = CircleShape,
                color = if (active) Color(0xFF9333EA) else Color(0x44A855F7),
                modifier = Modifier.size(34.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = MaterialSymbols.Rounded.Shield,
                        contentDescription = null,
                        tint = Color(0xFFF3E8FF),
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
            Column(Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.hero_skill_counterspell),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFFF3E8FF),
                )
                Text(
                    text = stringResource(if (active) R.string.hero_skill_counterspell_on else R.string.hero_skill_counterspell_hint),
                    style = MaterialTheme.typography.labelSmall,
                    color = Color(0xCCD8B4FE),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                text = if (active) "ON" else "CAST",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.ExtraBold,
                color = if (active) Color(0xFFF0ABFC) else Color(0xFFC084FC),
            )
        }
    }
}

@Composable
private fun AttributeShiftControlRow(
    agility: Int,
    activePulse: AttributeShiftPulse,
    onShiftAgility: () -> Unit,
    onShiftStrength: () -> Unit,
) {
    val strength = (100 - agility).coerceIn(0, 100)
    val agiFraction by animateFloatAsState(targetValue = (agility / 100f).coerceIn(0.06f, 0.94f), label = "agiBar")
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = Color(0x70101824),
        border = BorderStroke(1.dp, Color(0x4038BDF8)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
        ) {
            SkillIconButton(
                drawableRes = R.drawable.skill_morph_agi,
                label = stringResource(R.string.hero_skill_agi_short),
                highlighted = activePulse == AttributeShiftPulse.AGILITY,
                borderColor = Color(0xFF22C55E),
                onClick = onShiftAgility,
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = stringResource(R.string.hero_stat_agi, agility),
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF4ADE80),
                    )
                    Text(
                        text = stringResource(R.string.hero_skill_attribute_shift),
                        style = MaterialTheme.typography.labelSmall,
                        color = Color(0xCCCBD5E1),
                    )
                    Text(
                        text = stringResource(R.string.hero_stat_str, strength),
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFFF87171),
                    )
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(8.dp)
                        .clip(CircleShape)
                        .background(Color(0xFF1F2937)),
                ) {
                    Box(
                        Modifier
                            .weight(agiFraction)
                            .fillMaxSize()
                            .background(Brush.horizontalGradient(listOf(Color(0xFF10B981), Color(0xFF4ADE80)))),
                    )
                    Box(
                        Modifier
                            .weight((1f - agiFraction).coerceAtLeast(0.06f))
                            .fillMaxSize()
                            .background(Brush.horizontalGradient(listOf(Color(0xFFF87171), Color(0xFFDC2626)))),
                    )
                }
            }
            SkillIconButton(
                drawableRes = R.drawable.skill_morph_str,
                label = stringResource(R.string.hero_skill_str_short),
                highlighted = activePulse == AttributeShiftPulse.STRENGTH,
                borderColor = Color(0xFFEF4444),
                onClick = onShiftStrength,
            )
        }
    }
}

@Composable
private fun SkillIconButton(
    drawableRes: Int,
    label: String,
    highlighted: Boolean,
    borderColor: Color,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(if (highlighted) 2.dp else 1.dp, if (highlighted) borderColor else borderColor.copy(alpha = 0.55f)),
        modifier = Modifier.size(40.dp),
    ) {
        Image(
            painter = painterResource(drawableRes),
            contentDescription = label,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
    }
}

@Composable
private fun LobbyCustomizeSheet(
    ui: InterfaceSettings,
    onUpdateScale: (Float) -> Unit,
    onUpdateBackground: (String) -> Unit,
    onToggleShowLobby: (Boolean) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val bgPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            scope.launch {
                val path = HeroMediaStorage.saveLobbyBackground(context, uri)
                if (path != null) onUpdateBackground(path)
            }
        }
    }
    var scale by remember(ui.lobbyHeroScale) { mutableStateOf(ui.clampedLobbyScale) }

    AppBottomSheet(onDismissRequest = onDismiss, modifier = Modifier.clickHaptics()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .navigationBarsPadding()
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(
                text = stringResource(R.string.lobby_customize_title),
                style = MaterialTheme.typography.titleLargeEmphasized,
            )

            // Show Hero Lobby toggle
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.lobby_show_toggle), style = MaterialTheme.typography.titleMedium)
                    Text(
                        stringResource(R.string.lobby_show_toggle_summary),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(checked = ui.showLobbyHero, onCheckedChange = onToggleShowLobby)
            }

            // Hero Size Slider
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(stringResource(R.string.lobby_hero_size_label), style = MaterialTheme.typography.titleSmall)
                    Text(
                        "${(scale * 100).roundToInt()}%",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                Slider(
                    value = scale,
                    onValueChange = { scale = it },
                    onValueChangeFinished = { onUpdateScale(scale) },
                    valueRange = InterfaceSettings.MIN_LOBBY_HERO_SCALE..InterfaceSettings.MAX_LOBBY_HERO_SCALE,
                )
            }

            // Custom Lobby Background PNG/JPG picker
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.lobby_bg_label), style = MaterialTheme.typography.titleSmall)
                Button(
                    onClick = { bgPicker.launch("image/*") },
                    shape = MaterialTheme.shapes.extraLarge,
                    contentPadding = PaddingValues(vertical = 14.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(MaterialSymbols.Rounded.Image, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                    Text(stringResource(R.string.lobby_bg_pick_btn), modifier = Modifier.padding(start = ButtonDefaults.IconSpacing))
                }
                if (ui.lobbyBackgroundPath.isNotBlank()) {
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                HeroMediaStorage.clearLobbyBackground(context)
                                onUpdateBackground("")
                            }
                        },
                        shape = MaterialTheme.shapes.extraLarge,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(MaterialSymbols.Rounded.Delete, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                        Text(stringResource(R.string.lobby_bg_reset_btn), modifier = Modifier.padding(start = ButtonDefaults.IconSpacing))
                    }
                }
            }
        }
    }
}

private const val BASE_HERO_DP = 104f
