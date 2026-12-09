package com.kendoxion.kx3ag.feature.home

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Check
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Image
import com.composables.icons.materialsymbols.rounded.Shield
import com.composables.icons.materialsymbols.rounded.Tune
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.AgentSettings
import com.kendoxion.kx3ag.data.settings.AgentTalents
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.data.settings.ProfileProgress
import com.kendoxion.kx3ag.data.settings.SpecialHeroKind
import com.kendoxion.kx3ag.feature.main.MainNavBarClearance
import com.kendoxion.kx3ag.ui.avatar.AgentLook
import com.kendoxion.kx3ag.ui.avatar.AgentNameText
import com.kendoxion.kx3ag.ui.avatar.AttributeShiftPulse
import com.kendoxion.kx3ag.ui.avatar.SpecialHeroCutoutStage
import com.kendoxion.kx3ag.ui.components.AgentAvatar
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.haptics.clickHaptics
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

/**
 * Dedicated full-screen Dota 2 Hero Arena & Lobby tab adapted for mobile phones.
 * Zero clutter copy: floating foreground PNG hero cutouts (no background),
 * custom PNG lobby backdrop, Dota 2 Talent Tree icon, Counterspell / Attribute Shift skills,
 * and a sleek 3x2 6-slot item HUD above the Liquid Glass dock.
 */
@Composable
fun HeroesScreen() {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val haptics = rememberHaptics()
    val appSettings by container.settings.settings.collectAsStateWithLifecycle(initialValue = null)

    val agents = appSettings?.agents ?: AgentSettings()
    val ui = appSettings?.ui ?: InterfaceSettings()
    val profileLevel = remember(appSettings?.profile) { (appSettings?.profile ?: ProfileProgress()).status().level }

    val hero = remember(agents, ui.lobbyAgentId) {
        agents.find(ui.lobbyAgentId)
            ?: agents.find(AgentProfile.MORPHLING_AGENT_ID)
            ?: agents.find(AgentProfile.ANTI_MAGE_AGENT_ID)
            ?: agents.active
    }
    val customBg = rememberLocalImageBitmap(ui.lobbyBackgroundPath)

    // Screen-level persistent image pickers (rememberSaveable survives Activity recreation in Gallery!)
    var pendingSlotAgentId by rememberSaveable { mutableStateOf<String?>(null) }
    var pendingSlotIndex by rememberSaveable { mutableIntStateOf(-1) }
    val bgPickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        container.applicationScope.launch {
            val savedPath = HeroMediaStorage.saveLobbyBackground(context, uri)
            if (savedPath != null) {
                container.settings.updateInterface { it.copy(lobbyBackgroundPath = savedPath) }
                withContext(Dispatchers.Main) {
                    Toast.makeText(context, R.string.lobby_bg_updated_toast, Toast.LENGTH_SHORT).show()
                }
            } else {
                withContext(Dispatchers.Main) {
                    Toast.makeText(context, R.string.lobby_image_load_failed_toast, Toast.LENGTH_LONG).show()
                }
            }
        }
    }
    val slotPickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val targetAgentId = pendingSlotAgentId
        val slotIndex = pendingSlotIndex
        pendingSlotAgentId = null
        pendingSlotIndex = -1
        if (uri == null || targetAgentId == null || slotIndex !in 0..5) return@rememberLauncherForActivityResult
        container.applicationScope.launch {
            val savedPath = HeroMediaStorage.saveInventorySlotImage(context, targetAgentId, slotIndex, uri)
            if (savedPath != null) {
                container.settings.updateAgents { cur ->
                    val found = cur.find(targetAgentId) ?: return@updateAgents cur
                    cur.upsert(found.withInventorySlot(slotIndex, savedPath))
                }
                withContext(Dispatchers.Main) {
                    Toast.makeText(context, R.string.lobby_slot_updated_toast, Toast.LENGTH_SHORT).show()
                }
            } else {
                withContext(Dispatchers.Main) {
                    Toast.makeText(context, R.string.lobby_image_load_failed_toast, Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    var editingSlot by remember(hero.id) { mutableStateOf<Int?>(null) }
    var showingTalents by remember { mutableStateOf(false) }
    var showingCustomize by remember { mutableStateOf(false) }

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
                AttributeShiftPulse.IDLE -> Color(0xFF34EAB9)
            }
            SpecialHeroKind.NONE -> MaterialTheme.colorScheme.primary
        },
        animationSpec = tween(300),
        label = "arenaAccent",
    )

    val arenaGradient = remember(hero.specialKind) {
        when (hero.specialKind) {
            SpecialHeroKind.ANTI_MAGE -> Brush.verticalGradient(
                listOf(Color(0xFF140926), Color(0xFF0A0D18), Color(0xFF1A0B2E), Color(0xFF070910)),
            )
            SpecialHeroKind.MORPHLING -> Brush.verticalGradient(
                listOf(Color(0xFF051C2B), Color(0xFF081421), Color(0xFF072622), Color(0xFF060B11)),
            )
            SpecialHeroKind.NONE -> Brush.verticalGradient(
                listOf(Color(0xFF16121C), Color(0xFF0C1018), Color(0xFF1A140C), Color(0xFF07090F)),
            )
        }
    }

    val heroSize = (204f * ui.clampedLobbyScale).coerceIn(132f, 300f).dp
    val isActiveChatAgent = hero.id == agents.active.id
    val allTalentsUnlocked = AgentTalents.isAllUnlocked(hero, profileLevel)

    Box(Modifier.fillMaxSize().background(Color(0xFF070A10))) {
        // 1. Full-bleed custom PNG Lobby Background OR Hero Arena Gradient
        if (customBg != null) {
            Image(
                bitmap = customBg,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            Box(
                Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to Color(0x8A060910),
                            0.35f to Color(0x28060910),
                            0.68f to Color(0x70060910),
                            1f to Color(0xE8060910),
                        ),
                    ),
            )
        } else {
            Box(Modifier.fillMaxSize().background(arenaGradient))
        }

        // 2. Main Phone-Adapted Hero Arena Layout
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 14.dp)
                .padding(top = 8.dp, bottom = MainNavBarClearance + 4.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // Top Compact Bar: Hero selector chips + Icon Controls (Active / Bg / Scale)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .weight(1f)
                        .horizontalScroll(rememberScrollState()),
                ) {
                    // Put Morphling & Anti-Mage prominently first!
                    val orderedHeroes = remember(agents.agents) {
                        agents.agents.sortedBy {
                            when (it.specialKind) {
                                SpecialHeroKind.MORPHLING -> 0
                                SpecialHeroKind.ANTI_MAGE -> 1
                                SpecialHeroKind.NONE -> 2
                            }
                        }
                    }
                    orderedHeroes.forEach { candidate ->
                        val selected = candidate.id == hero.id
                        val chipFill = when {
                            !selected -> Color(0x66101622)
                            candidate.isAntiMage -> Color(0x559333EA)
                            candidate.isMorphling -> Color(0x5510B981)
                            else -> Color(0x55EAB308)
                        }
                        Surface(
                            onClick = {
                                haptics.tick()
                                container.applicationScope.launch {
                                    container.settings.updateInterface { it.copy(lobbyAgentId = candidate.id) }
                                }
                            },
                            shape = CircleShape,
                            color = chipFill,
                            border = BorderStroke(
                                width = if (selected) 1.3.dp else 0.8.dp,
                                color = if (selected) accentColor else Color(0x38FFFFFF),
                            ),
                        ) {
                            Text(
                                text = candidate.name,
                                style = MaterialTheme.typography.labelLarge.copy(
                                    fontFamily = if (candidate.isSpecialHero) FontFamily.Serif else FontFamily.Default,
                                    letterSpacing = if (candidate.isSpecialHero) 0.7.sp else 0.sp,
                                ),
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                color = if (selected) Color.White else Color(0xCCCBD5E1),
                                maxLines = 1,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                            )
                        }
                    }
                }

                // Set Active in Chat button
                GlassRoundIconButton(
                    icon = MaterialSymbols.Rounded.Check,
                    contentDesc = stringResource(if (isActiveChatAgent) R.string.lobby_hero_active else R.string.lobby_hero_set_active),
                    highlighted = isActiveChatAgent,
                    accent = accentColor,
                    onClick = {
                        haptics.tap()
                        container.applicationScope.launch {
                            container.settings.updateAgents { it.activate(hero.id) }
                            withContext(Dispatchers.Main) {
                                Toast.makeText(
                                    context,
                                    context.getString(R.string.hero_activated_toast, hero.name),
                                    Toast.LENGTH_SHORT,
                                ).show()
                            }
                        }
                    },
                )
                // Direct 1-tap Lobby Background PNG picker
                GlassRoundIconButton(
                    icon = MaterialSymbols.Rounded.Image,
                    contentDesc = stringResource(R.string.lobby_bg_pick_btn),
                    highlighted = ui.lobbyBackgroundPath.isNotBlank(),
                    accent = Color(0xFFF5B841),
                    onClick = {
                        haptics.tick()
                        bgPickerLauncher.launch(arrayOf("image/*"))
                    },
                )
                // Hero Size & Background Settings
                GlassRoundIconButton(
                    icon = MaterialSymbols.Rounded.Tune,
                    contentDesc = stringResource(R.string.lobby_customize_title),
                    highlighted = false,
                    accent = accentColor,
                    onClick = {
                        haptics.tick()
                        showingCustomize = true
                    },
                )
            }

            // Center Open Foreground Hero Stage (Transparent PNG cutout — ZERO black background!)
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (hero.isSpecialHero) {
                        SpecialHeroCutoutStage(
                            kind = hero.specialKind,
                            size = heroSize,
                            isWorking = false,
                            morphlingAgility = hero.morphlingAgility,
                            shiftPulse = shiftPulse,
                            counterspellForced = counterspellActive,
                            skillTrigger = skillTrigger,
                            onTap = {
                                haptics.tap()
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
                            size = heroSize * 0.72f,
                            look = AgentLook.of(hero),
                            interactive = true,
                        )
                    }

                    AgentNameText(
                        agent = hero,
                        style = MaterialTheme.typography.headlineMedium,
                        showSpecialBadge = hero.isSpecialHero,
                        dotaFont = true,
                    )
                }
            }

            // Bottom Compact Dota 2 Mobile HUD (NO лишний текст!)
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                // Row 1: Uploaded Dota 2 Talent Medallion + Hero Skills
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    // Authentic uploaded Dota 2 Talent Tree Medallion button
                    Surface(
                        onClick = {
                            haptics.tick()
                            showingTalents = true
                        },
                        shape = CircleShape,
                        color = Color(0xCC0D131D),
                        border = BorderStroke(
                            width = if (allTalentsUnlocked) 2.dp else 1.2.dp,
                            color = if (allTalentsUnlocked) Color(0xFFF5B841) else Color(0x88EAB308),
                        ),
                        shadowElevation = 8.dp,
                        modifier = Modifier.size(56.dp),
                    ) {
                        Image(
                            painter = painterResource(R.drawable.ic_dota_talents),
                            contentDescription = stringResource(R.string.lobby_talents_btn),
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize(),
                        )
                    }

                    when (hero.specialKind) {
                        SpecialHeroKind.ANTI_MAGE -> CompactCounterspellBar(
                            active = counterspellActive,
                            onTrigger = {
                                haptics.tap()
                                counterspellActive = !counterspellActive
                                skillTrigger++
                            },
                            modifier = Modifier.weight(1f),
                        )
                        SpecialHeroKind.MORPHLING -> CompactAttributeShiftBar(
                            agility = hero.morphlingAgility,
                            activePulse = shiftPulse,
                            onShiftAgility = {
                                haptics.tick()
                                val next = (hero.morphlingAgility + 15).coerceAtMost(100)
                                shiftPulse = AttributeShiftPulse.AGILITY
                                skillTrigger++
                                container.applicationScope.launch {
                                    container.settings.updateAgents { cur ->
                                        val found = cur.find(hero.id) ?: return@updateAgents cur
                                        cur.upsert(found.withMorphlingAgility(next))
                                    }
                                }
                            },
                            onShiftStrength = {
                                haptics.tick()
                                val next = (hero.morphlingAgility - 15).coerceAtLeast(0)
                                shiftPulse = AttributeShiftPulse.STRENGTH
                                skillTrigger++
                                container.applicationScope.launch {
                                    container.settings.updateAgents { cur ->
                                        val found = cur.find(hero.id) ?: return@updateAgents cur
                                        cur.upsert(found.withMorphlingAgility(next))
                                    }
                                }
                            },
                            modifier = Modifier.weight(1f),
                        )
                        SpecialHeroKind.NONE -> Spacer(Modifier.weight(1f))
                    }
                }

                // Row 2: Pure 3x2 6-slot Dota item bar (zero noisy labels!)
                DotaInventoryGrid(
                    slots = hero.resolvedInventorySlots(),
                    accentColor = accentColor,
                    onSlotClick = { idx ->
                        haptics.tick()
                        editingSlot = idx
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }

    editingSlot?.let { idx ->
        InventorySlotPickerSheet(
            agent = hero,
            slotIndex = idx,
            onPickGalleryImage = {
                pendingSlotAgentId = hero.id
                pendingSlotIndex = idx
                slotPickerLauncher.launch(arrayOf("image/*"))
            },
            onSelectValue = { value ->
                container.applicationScope.launch {
                    container.settings.updateAgents { cur ->
                        val found = cur.find(hero.id) ?: return@updateAgents cur
                        cur.upsert(found.withInventorySlot(idx, value))
                    }
                }
            },
            onDismiss = { editingSlot = null },
        )
    }

    if (showingTalents) {
        HeroTalentTreeSheet(
            agent = hero,
            profileLevel = profileLevel,
            onToggleChoice = { tier, choice ->
                container.applicationScope.launch {
                    container.settings.updateAgents { cur ->
                        val found = cur.find(hero.id) ?: return@updateAgents cur
                        cur.upsert(found.withTalentChoice(tier, choice))
                    }
                }
            },
            onToggleLevel30All = { enabled ->
                container.applicationScope.launch {
                    container.settings.updateAgents { cur ->
                        val found = cur.find(hero.id) ?: return@updateAgents cur
                        cur.upsert(found.copy(level30AllTalents = enabled))
                    }
                }
            },
            onDismiss = { showingTalents = false },
        )
    }

    if (showingCustomize) {
        HeroArenaCustomizeSheet(
            ui = ui,
            onUpdateScale = { scale ->
                container.applicationScope.launch {
                    container.settings.updateInterface { it.copy(lobbyHeroScale = scale) }
                }
            },
            onPickBackground = {
                showingCustomize = false
                bgPickerLauncher.launch(arrayOf("image/*"))
            },
            onResetBackground = {
                container.applicationScope.launch {
                    HeroMediaStorage.clearLobbyBackground(context)
                    container.settings.updateInterface { it.copy(lobbyBackgroundPath = "") }
                }
            },
            onDismiss = { showingCustomize = false },
        )
    }
}

@Composable
private fun GlassRoundIconButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    contentDesc: String,
    highlighted: Boolean,
    accent: Color,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (highlighted) accent.copy(alpha = 0.28f) else Color(0x70101622),
        border = BorderStroke(1.dp, if (highlighted) accent else Color(0x3DFFFFFF)),
        modifier = Modifier.size(42.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                imageVector = icon,
                contentDescription = contentDesc,
                tint = if (highlighted) Color.White else Color(0xDDE2E8F0),
                modifier = Modifier.size(20.dp),
            )
        }
    }
}

@Composable
private fun CompactCounterspellBar(
    active: Boolean,
    onTrigger: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onTrigger,
        shape = RoundedCornerShape(16.dp),
        color = if (active) Color(0x529333EA) else Color(0xB8111622),
        border = BorderStroke(1.2.dp, if (active) Color(0xFFE879F9) else Color(0x66A855F7)),
        modifier = modifier.height(56.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.padding(horizontal = 12.dp),
        ) {
            Surface(
                shape = CircleShape,
                color = if (active) Color(0xFF9333EA) else Color(0x44A855F7),
                modifier = Modifier.size(36.dp),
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
            Text(
                text = stringResource(R.string.hero_skill_counterspell),
                style = MaterialTheme.typography.titleSmall.copy(fontFamily = FontFamily.Serif, letterSpacing = 0.6.sp),
                fontWeight = FontWeight.Bold,
                color = Color(0xFFF3E8FF),
                modifier = Modifier.weight(1f),
            )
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
private fun CompactAttributeShiftBar(
    agility: Int,
    activePulse: AttributeShiftPulse,
    onShiftAgility: () -> Unit,
    onShiftStrength: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val strength = (100 - agility).coerceIn(0, 100)
    val agiFraction by animateFloatAsState(targetValue = (agility / 100f).coerceIn(0.06f, 0.94f), label = "arenaAgiBar")
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = Color(0xB80E1622),
        border = BorderStroke(1.dp, Color(0x5534EAB9)),
        modifier = modifier.height(56.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(horizontal = 8.dp),
        ) {
            ArenaSkillIcon(
                drawableRes = R.drawable.skill_morph_agi,
                label = stringResource(R.string.hero_skill_agi_short),
                highlighted = activePulse == AttributeShiftPulse.AGILITY,
                borderColor = Color(0xFF22C55E),
                onClick = onShiftAgility,
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = "$agility",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.ExtraBold,
                        color = Color(0xFF4ADE80),
                    )
                    Text(
                        text = "$strength",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.ExtraBold,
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
            ArenaSkillIcon(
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
private fun ArenaSkillIcon(
    drawableRes: Int,
    label: String,
    highlighted: Boolean,
    borderColor: Color,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(if (highlighted) 2.dp else 1.dp, if (highlighted) borderColor else borderColor.copy(alpha = 0.6f)),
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
private fun HeroArenaCustomizeSheet(
    ui: InterfaceSettings,
    onUpdateScale: (Float) -> Unit,
    onPickBackground: () -> Unit,
    onResetBackground: () -> Unit,
    onDismiss: () -> Unit,
) {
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
                    onValueChange = {
                        scale = it
                        onUpdateScale(it)
                    },
                    valueRange = InterfaceSettings.MIN_LOBBY_HERO_SCALE..InterfaceSettings.MAX_LOBBY_HERO_SCALE,
                )
            }

            Button(
                onClick = onPickBackground,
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
                        onResetBackground()
                        onDismiss()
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
