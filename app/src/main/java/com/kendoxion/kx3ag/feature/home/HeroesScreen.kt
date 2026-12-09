package com.kendoxion.kx3ag.feature.home

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.DrawableRes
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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Check
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Image
import com.composables.icons.materialsymbols.rounded.Tune
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.AgentSettings
import com.kendoxion.kx3ag.data.settings.AgentTalents
import com.kendoxion.kx3ag.data.settings.ComputedHeroStats
import com.kendoxion.kx3ag.data.settings.DotaHeroStats
import com.kendoxion.kx3ag.data.settings.DotaLevelCurve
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
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Completely rebuilt authentic Dota 2 Hero Arena & HUD tab adapted for mobile screens:
 * - Official Dota 2 hero selector portraits (Morphling & Anti-Mage)
 * - Transparent foreground hero cutout over custom PNG lobby background
 * - Live Dota 2 HUD Console: Portrait + Gold Level Ring (1..30 synced to Profile XP),
 *   5-Stat Matrix (DMG / AS / ARM / MR% / MS), 3 Colored Attribute Orbs (STR / AGI / INT),
 *   Talent Tree Medallion + Official Ability Icons (interactive Counterspell & Attribute Shift),
 *   Vibrant Glowing Green HP Bar (+Regen) & Blue Mana Bar (+Regen), and 3x2 6-Slot Editable Item HUD!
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
    var previewLevelOverride by rememberSaveable { mutableIntStateOf(0) }
    val effectiveLevel = if (previewLevelOverride in DotaLevelCurve.MIN_LEVEL..DotaLevelCurve.MAX_LEVEL) previewLevelOverride else profileLevel

    val hero = remember(agents, ui.lobbyAgentId) {
        agents.find(ui.lobbyAgentId)
            ?: agents.find(AgentProfile.MORPHLING_AGENT_ID)
            ?: agents.find(AgentProfile.ANTI_MAGE_AGENT_ID)
            ?: agents.active
    }
    val customBg = rememberLocalImageBitmap(ui.lobbyBackgroundPath)

    // Screen-level persistent image pickers (survive sheet dismissal & Activity recreation!)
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

    // Live Official Dota 2 Patch Attributes & Derived HP/Mana/Armor/DMG Calculator
    val computedStats = remember(hero, effectiveLevel, counterspellActive) {
        DotaHeroStats.compute(hero, effectiveLevel, counterspellActive)
    }

    val accentColor by animateColorAsState(
        targetValue = when (hero.specialKind) {
            SpecialHeroKind.ANTI_MAGE -> Color(0xFFC084FC)
            SpecialHeroKind.MORPHLING -> when (shiftPulse) {
                AttributeShiftPulse.AGILITY -> Color(0xFF22C55E)
                AttributeShiftPulse.STRENGTH -> Color(0xFFEF4444)
                AttributeShiftPulse.IDLE -> Color(0xFF38BDF8)
            }
            SpecialHeroKind.NONE -> Color(0xFFF5B841)
        },
        animationSpec = tween(260),
        label = "dotaHudAccent",
    )

    val arenaGradient = remember(hero.specialKind) {
        when (hero.specialKind) {
            SpecialHeroKind.ANTI_MAGE -> Brush.verticalGradient(
                listOf(Color(0xFF190B2E), Color(0xFF0B0E18), Color(0xFF1C0C30), Color(0xFF06080E)),
            )
            SpecialHeroKind.MORPHLING -> Brush.verticalGradient(
                listOf(Color(0xFF042030), Color(0xFF07131E), Color(0xFF062524), Color(0xFF050910)),
            )
            SpecialHeroKind.NONE -> Brush.verticalGradient(
                listOf(Color(0xFF1C140A), Color(0xFF0C1018), Color(0xFF1B130B), Color(0xFF06080E)),
            )
        }
    }

    val heroSize = (168f * ui.clampedLobbyScale).coerceIn(112f, 240f).dp
    val isActiveChatAgent = hero.id == agents.active.id
    val allTalentsUnlocked = AgentTalents.isAllUnlocked(hero, effectiveLevel)

    Box(Modifier.fillMaxSize().background(Color(0xFF06080E))) {
        // 1. Full-bleed Custom PNG Lobby Backdrop or Atmospheric Arena Gradient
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
                            0f to Color(0x88060910),
                            0.30f to Color(0x26060910),
                            0.55f to Color(0x78060910),
                            1f to Color(0xF2060910),
                        ),
                    ),
            )
        } else {
            Box(Modifier.fillMaxSize().background(arenaGradient))
        }

        // 2. Main Phone-Adapted Dota 2 Arena + Authentic Bottom HUD Console
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 10.dp)
                .padding(top = 6.dp, bottom = MainNavBarClearance),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // Top Bar: Official Dota 2 Hero Portrait Selector Cards + Utility Icons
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
                        HeroSelectorPortraitCard(
                            agent = candidate,
                            selected = candidate.id == hero.id,
                            accent = when (candidate.specialKind) {
                                SpecialHeroKind.MORPHLING -> Color(0xFF38BDF8)
                                SpecialHeroKind.ANTI_MAGE -> Color(0xFFC084FC)
                                SpecialHeroKind.NONE -> Color(0xFFF5B841)
                            },
                            onClick = {
                                haptics.tick()
                                container.applicationScope.launch {
                                    container.settings.updateInterface { it.copy(lobbyAgentId = candidate.id) }
                                }
                            },
                        )
                    }
                }

                HudRoundUtilityButton(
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
                HudRoundUtilityButton(
                    icon = MaterialSymbols.Rounded.Image,
                    contentDesc = stringResource(R.string.lobby_bg_pick_btn),
                    highlighted = ui.lobbyBackgroundPath.isNotBlank(),
                    accent = Color(0xFFF5B841),
                    onClick = {
                        haptics.tick()
                        bgPickerLauncher.launch(arrayOf("image/*"))
                    },
                )
                HudRoundUtilityButton(
                    icon = MaterialSymbols.Rounded.Tune,
                    contentDesc = stringResource(R.string.lobby_customize_title),
                    highlighted = previewLevelOverride > 0,
                    accent = accentColor,
                    onClick = {
                        haptics.tick()
                        showingCustomize = true
                    },
                )
            }

            // Center Open Hero Stage (Transparent Foreground Cutout — Zero Black Box!)
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp),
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
                        style = MaterialTheme.typography.titleLarge,
                        showSpecialBadge = hero.isSpecialHero,
                        dotaFont = true,
                    )
                }
            }

            // 3. Authentic Dota 2 Bottom Console HUD (Modeled after Reference Screenshots!)
            Dota2LiveHudConsole(
                hero = hero,
                stats = computedStats,
                accentColor = accentColor,
                allTalentsUnlocked = allTalentsUnlocked,
                counterspellActive = counterspellActive,
                shiftPulse = shiftPulse,
                onTapLevel = {
                    haptics.tick()
                    showingCustomize = true
                },
                onOpenTalents = {
                    haptics.tick()
                    showingTalents = true
                },
                onTriggerCounterspell = {
                    haptics.tap()
                    counterspellActive = !counterspellActive
                    skillTrigger++
                },
                onShiftAgility = {
                    haptics.tick()
                    val next = (hero.morphlingAgility + 12).coerceAtMost(100)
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
                    val next = (hero.morphlingAgility - 12).coerceAtLeast(0)
                    shiftPulse = AttributeShiftPulse.STRENGTH
                    skillTrigger++
                    container.applicationScope.launch {
                        container.settings.updateAgents { cur ->
                            val found = cur.find(hero.id) ?: return@updateAgents cur
                            cur.upsert(found.withMorphlingAgility(next))
                        }
                    }
                },
                onSlotClick = { idx ->
                    haptics.tick()
                    editingSlot = idx
                },
                modifier = Modifier.fillMaxWidth(),
            )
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
            onSaveStats = { newStats ->
                container.applicationScope.launch {
                    container.settings.updateAgents { cur ->
                        val found = cur.find(hero.id) ?: return@updateAgents cur
                        cur.upsert(found.withInventorySlotStats(idx, newStats))
                    }
                }
            },
            onDismiss = { editingSlot = null },
        )
    }

    if (showingTalents) {
        HeroTalentTreeSheet(
            agent = hero,
            profileLevel = effectiveLevel,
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
            profileLevel = profileLevel,
            effectiveLevel = effectiveLevel,
            isPreviewingLevel = previewLevelOverride > 0,
            onChangePreviewLevel = { previewLevelOverride = it },
            onResetLevelToProfile = { previewLevelOverride = 0 },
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

/**
 * Official Dota 2 Hero Selector Card using the real Anti-Mage & Morphling portraits from AITEMS.zip!
 */
@Composable
private fun HeroSelectorPortraitCard(
    agent: AgentProfile,
    selected: Boolean,
    accent: Color,
    onClick: () -> Unit,
) {
    val portraitRes = heroPortraitDrawable(agent.specialKind)
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(10.dp),
        color = if (selected) accent.copy(alpha = 0.24f) else Color(0x99101622),
        border = BorderStroke(if (selected) 1.5.dp else 0.9.dp, if (selected) accent else Color(0x40FFFFFF)),
        modifier = Modifier.height(40.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp),
            modifier = Modifier.padding(start = 4.dp, end = 10.dp, top = 3.dp, bottom = 3.dp),
        ) {
            if (portraitRes != null) {
                Image(
                    painter = painterResource(portraitRes),
                    contentDescription = agent.name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(width = 46.dp, height = 32.dp)
                        .clip(RoundedCornerShape(7.dp)),
                )
            } else {
                AgentAvatar(isWorking = false, size = 28.dp, look = AgentLook.of(agent), interactive = false)
            }
            Text(
                text = agent.name.uppercase(),
                style = MaterialTheme.typography.labelMedium.copy(
                    fontFamily = FontFamily.Serif,
                    fontWeight = if (selected) FontWeight.Black else FontWeight.SemiBold,
                    letterSpacing = 0.7.sp,
                ),
                color = if (selected) Color.White else Color(0xCCCBD5E1),
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun Dota2LiveHudConsole(
    hero: AgentProfile,
    stats: ComputedHeroStats,
    accentColor: Color,
    allTalentsUnlocked: Boolean,
    counterspellActive: Boolean,
    shiftPulse: AttributeShiftPulse,
    onTapLevel: () -> Unit,
    onOpenTalents: () -> Unit,
    onTriggerCounterspell: () -> Unit,
    onShiftAgility: () -> Unit,
    onShiftStrength: () -> Unit,
    onSlotClick: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val hudPanelBrush = Brush.verticalGradient(
        listOf(Color(0xEB1A212E), Color(0xF2111620), Color(0xFA0B0F17)),
    )
    val hudBorderBrush = Brush.verticalGradient(
        listOf(Color(0x99D4AF37), accentColor.copy(alpha = 0.55f), Color(0x66475569)),
    )

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = Color.Transparent,
        border = BorderStroke(1.2.dp, hudBorderBrush),
        shadowElevation = 12.dp,
        modifier = modifier,
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(7.dp),
            modifier = Modifier
                .fillMaxWidth()
                .background(hudPanelBrush)
                .padding(8.dp),
        ) {
            // ROW 1: Dota 2 Portrait + Gold Level Ring | 5-Stat Matrix | STR / AGI / INT Orbs
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                // Hero Portrait Box + Gold Level Circle Badge (bottom-left just like Dota 2!)
                Box(
                    modifier = Modifier
                        .size(width = 76.dp, height = 64.dp)
                        .clickable(onClick = onTapLevel),
                ) {
                    val portrait = heroPortraitDrawable(hero.specialKind)
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = Color(0xFF090D14),
                        border = BorderStroke(1.2.dp, Color(0x99D4AF37)),
                        modifier = Modifier.fillMaxSize().padding(start = 6.dp, bottom = 4.dp),
                    ) {
                        if (portrait != null) {
                            Image(
                                painter = painterResource(portrait),
                                contentDescription = hero.name,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxSize(),
                            )
                        } else {
                            Box(contentAlignment = Alignment.Center) {
                                AgentAvatar(isWorking = false, size = 42.dp, look = AgentLook.of(hero), interactive = false)
                            }
                        }
                    }
                    // Gold Level Ring (matches Dota 2 "19" / "21" circle badge!)
                    Surface(
                        shape = CircleShape,
                        color = Color(0xFF140E08),
                        border = BorderStroke(1.8.dp, Color(0xFFF5B841)),
                        shadowElevation = 6.dp,
                        modifier = Modifier
                            .align(Alignment.BottomStart)
                            .size(28.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text(
                                text = stats.level.toString(),
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Black,
                                fontFamily = FontFamily.Serif,
                                color = Color(0xFFFEF08A),
                            )
                        }
                    }
                }

                // 5-Stat Dota Matrix (DMG, ARM, MR%, MS, AS)
                Column(
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        HudStatCell(
                            glyph = "⚔",
                            value = stats.attackDamage.toString(),
                            bonus = stats.bonusDamage,
                            glyphColor = Color(0xFFF59E0B),
                            modifier = Modifier.weight(1f),
                        )
                        HudStatCell(
                            glyph = "🛡",
                            value = String.format(Locale.US, "%.0f", stats.armor),
                            bonus = 0,
                            glyphColor = Color(0xFFCBD5E1),
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        HudStatCell(
                            glyph = "✦",
                            value = "${stats.magicResPct}%",
                            bonus = 0,
                            glyphColor = if (counterspellActive) Color(0xFFE879F9) else Color(0xFF60A5FA),
                            modifier = Modifier.weight(1f),
                        )
                        HudStatCell(
                            glyph = "⚡",
                            value = stats.moveSpeed.toString(),
                            bonus = 0,
                            glyphColor = Color(0xFF4ADE80),
                            modifier = Modifier.weight(1f),
                        )
                    }
                }

                // 3 Authentic Dota Attribute Orbs (Red STR, Green AGI, Blue INT)
                Column(
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                    horizontalAlignment = Alignment.End,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(Color(0x8A080C12))
                        .padding(horizontal = 8.dp, vertical = 5.dp),
                ) {
                    AttributeOrbRow(orbColor = Color(0xFFEF4444), base = stats.baseStr, bonus = stats.bonusStr)
                    AttributeOrbRow(orbColor = Color(0xFF22C55E), base = stats.baseAgi, bonus = stats.bonusAgi)
                    AttributeOrbRow(orbColor = Color(0xFF38BDF8), base = stats.baseInt, bonus = stats.bonusInt)
                }
            }

            // ROW 2: Authentic Dota Talent Tree Medallion + Hero Ability Icons Bar
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Surface(
                    onClick = onOpenTalents,
                    shape = CircleShape,
                    color = Color(0xFF0D131D),
                    border = BorderStroke(
                        width = if (allTalentsUnlocked) 1.8.dp else 1.2.dp,
                        color = if (allTalentsUnlocked) Color(0xFFFDE047) else Color(0xB8EAB308),
                    ),
                    shadowElevation = 6.dp,
                    modifier = Modifier.size(46.dp),
                ) {
                    Image(
                        painter = painterResource(R.drawable.ic_dota_talents),
                        contentDescription = stringResource(R.string.lobby_talents_btn),
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize(),
                    )
                }

                when (hero.specialKind) {
                    SpecialHeroKind.MORPHLING -> MorphlingAbilityStrip(
                        agilitySlider = hero.morphlingAgility,
                        activePulse = shiftPulse,
                        baseAgi = stats.totalAgi,
                        baseStr = stats.totalStr,
                        onShiftAgility = onShiftAgility,
                        onShiftStrength = onShiftStrength,
                        modifier = Modifier.weight(1f),
                    )
                    SpecialHeroKind.ANTI_MAGE -> AntiMageAbilityStrip(
                        counterspellActive = counterspellActive,
                        onToggleCounterspell = onTriggerCounterspell,
                        modifier = Modifier.weight(1f),
                    )
                    SpecialHeroKind.NONE -> {
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = Color(0x66121824),
                            border = BorderStroke(0.8.dp, Color(0x40F5B841)),
                            modifier = Modifier.weight(1f).height(46.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 10.dp)) {
                                Text(
                                    text = hero.name.uppercase(),
                                    style = MaterialTheme.typography.labelMedium.copy(fontFamily = FontFamily.Serif, letterSpacing = 1.sp),
                                    color = Color(0xFFFEF08A),
                                )
                            }
                        }
                    }
                }
            }

            // ROW 3: Authentic Glowing Green Health Bar & Glowing Blue Mana Bar (+ Live Regen!)
            Column(verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.fillMaxWidth()) {
                DotaResourceBar(
                    current = stats.maxHp,
                    max = stats.maxHp,
                    regen = stats.hpRegen,
                    barBrush = Brush.horizontalGradient(
                        listOf(Color(0xFF15803D), Color(0xFF22C55E), Color(0xFF4ADE80), Color(0xFF16A34A)),
                    ),
                    regenColor = Color(0xFFBBF7D0),
                    borderColor = Color(0x884ADE80),
                    heightDp = 21,
                )
                DotaResourceBar(
                    current = stats.maxMana,
                    max = stats.maxMana,
                    regen = stats.manaRegen,
                    barBrush = Brush.horizontalGradient(
                        listOf(Color(0xFF1E40AF), Color(0xFF2563EB), Color(0xFF38BDF8), Color(0xFF1D4ED8)),
                    ),
                    regenColor = Color(0xFFBAE6FD),
                    borderColor = Color(0x8838BDF8),
                    heightDp = 19,
                )
            }

            // ROW 4: Compact 3x2 6-Slot Dota 2 Editable Item Inventory
            DotaInventoryGrid(
                slots = hero.resolvedInventorySlots(),
                accentColor = accentColor,
                slotStats = { idx, value -> hero.resolvedSlotStats(idx, value) },
                onSlotClick = onSlotClick,
                compact = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun MorphlingAbilityStrip(
    agilitySlider: Int,
    activePulse: AttributeShiftPulse,
    baseAgi: Int,
    baseStr: Int,
    onShiftAgility: () -> Unit,
    onShiftStrength: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val agiFraction by animateFloatAsState(
        targetValue = (agilitySlider / 100f).coerceIn(0.08f, 0.92f),
        label = "morphShiftBar",
    )
    Row(
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier,
    ) {
        DotaAbilityTile(
            drawableRes = R.drawable.ability_morph_waveform,
            hotkey = "Q",
            pips = 4,
            modifier = Modifier.weight(1f),
        )
        DotaAbilityTile(
            drawableRes = R.drawable.ability_morph_adaptive_agi,
            hotkey = "W",
            pips = 4,
            modifier = Modifier.weight(1f),
        )
        // Interactive Attribute Shift pair (D = AGI, F = STR) with live Green/Red bar underneath!
        Column(
            verticalArrangement = Arrangement.spacedBy(2.dp),
            modifier = Modifier.weight(2.15f),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(3.dp), modifier = Modifier.fillMaxWidth()) {
                DotaAbilityTile(
                    drawableRes = R.drawable.skill_morph_agi,
                    hotkey = "D",
                    badgeText = baseAgi.toString(),
                    badgeColor = Color(0xFF4ADE80),
                    highlighted = activePulse == AttributeShiftPulse.AGILITY,
                    highlightColor = Color(0xFF22C55E),
                    pips = 0,
                    onClick = onShiftAgility,
                    modifier = Modifier.weight(1f),
                )
                DotaAbilityTile(
                    drawableRes = R.drawable.skill_morph_str,
                    hotkey = "F",
                    badgeText = baseStr.toString(),
                    badgeColor = Color(0xFFF87171),
                    highlighted = activePulse == AttributeShiftPulse.STRENGTH,
                    highlightColor = Color(0xFFEF4444),
                    pips = 0,
                    onClick = onShiftStrength,
                    modifier = Modifier.weight(1f),
                )
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(5.dp)
                    .clip(RoundedCornerShape(3.dp))
                    .background(Color(0xFF1F2937)),
            ) {
                Box(
                    Modifier
                        .weight(agiFraction)
                        .fillMaxSize()
                        .background(Brush.horizontalGradient(listOf(Color(0xFF16A34A), Color(0xFF4ADE80)))),
                )
                Box(
                    Modifier
                        .weight((1f - agiFraction).coerceAtLeast(0.08f))
                        .fillMaxSize()
                        .background(Brush.horizontalGradient(listOf(Color(0xFFF87171), Color(0xFFB91C1C)))),
                )
            }
        }
        DotaAbilityTile(
            drawableRes = R.drawable.ability_morph_ult,
            hotkey = "R",
            pips = 3,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun AntiMageAbilityStrip(
    counterspellActive: Boolean,
    onToggleCounterspell: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier,
    ) {
        DotaAbilityTile(
            drawableRes = R.drawable.ability_am_manabreak,
            hotkey = "Q",
            pips = 4,
            modifier = Modifier.weight(1f),
        )
        DotaAbilityTile(
            drawableRes = R.drawable.ability_am_blink,
            hotkey = "W",
            badgeText = "45",
            badgeColor = Color(0xFF7DD3FC),
            pips = 4,
            modifier = Modifier.weight(1f),
        )
        DotaAbilityTile(
            drawableRes = R.drawable.ability_am_counterspell,
            hotkey = "E",
            badgeText = if (counterspellActive) "ON" else "45",
            badgeColor = if (counterspellActive) Color(0xFFF0ABFC) else Color(0xFF7DD3FC),
            highlighted = counterspellActive,
            highlightColor = Color(0xFFE879F9),
            pips = 4,
            onClick = onToggleCounterspell,
            modifier = Modifier.weight(1f),
        )
        DotaAbilityTile(
            drawableRes = R.drawable.ability_am_manavoid,
            hotkey = "R",
            badgeText = "200",
            badgeColor = Color(0xFF7DD3FC),
            pips = 3,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun DotaAbilityTile(
    @DrawableRes drawableRes: Int,
    hotkey: String,
    pips: Int,
    modifier: Modifier = Modifier,
    badgeText: String = "",
    badgeColor: Color = Color(0xFF7DD3FC),
    highlighted: Boolean = false,
    highlightColor: Color = Color(0xFFF5B841),
    onClick: (() -> Unit)? = null,
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp),
        modifier = modifier,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(41.dp)
                .clip(RoundedCornerShape(6.dp))
                .background(Color(0xFF0A0E16))
                .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
        ) {
            Image(
                painter = painterResource(drawableRes),
                contentDescription = hotkey,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            // Corner hotkey pill
            Box(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .background(Color(0xCC060910), RoundedCornerShape(bottomEnd = 4.dp))
                    .padding(horizontal = 3.dp, vertical = 0.5.dp),
            ) {
                Text(
                    text = hotkey,
                    fontSize = 8.sp,
                    lineHeight = 9.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = Color(0xFFE2E8F0),
                )
            }
            if (badgeText.isNotEmpty()) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .background(Color(0xC2060910), RoundedCornerShape(topStart = 4.dp))
                        .padding(horizontal = 3.dp, vertical = 0.5.dp),
                ) {
                    Text(
                        text = badgeText,
                        fontSize = 8.5.sp,
                        lineHeight = 9.5.sp,
                        fontWeight = FontWeight.Black,
                        color = badgeColor,
                    )
                }
            }
            Surface(
                color = Color.Transparent,
                shape = RoundedCornerShape(6.dp),
                border = BorderStroke(
                    width = if (highlighted) 1.7.dp else 0.9.dp,
                    color = if (highlighted) highlightColor else Color(0x6694A3B8),
                ),
                modifier = Modifier.fillMaxSize(),
            ) {}
        }
        if (pips > 0) {
            Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                repeat(pips) {
                    Box(
                        modifier = Modifier
                            .size(width = 7.dp, height = 3.dp)
                            .clip(RoundedCornerShape(1.dp))
                            .background(Color(0xFFEAB308)),
                    )
                }
            }
        }
    }
}

@Composable
private fun DotaResourceBar(
    current: Int,
    max: Int,
    regen: Double,
    barBrush: Brush,
    regenColor: Color,
    borderColor: Color,
    heightDp: Int,
) {
    Surface(
        shape = RoundedCornerShape(5.dp),
        color = Color(0xFF0A0F18),
        border = BorderStroke(0.9.dp, borderColor),
        modifier = Modifier.fillMaxWidth().height(heightDp.dp),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(barBrush)
                .background(
                    Brush.verticalGradient(
                        0f to Color.White.copy(alpha = 0.24f),
                        0.45f to Color.Transparent,
                        1f to Color.Black.copy(alpha = 0.22f),
                    ),
                ),
        ) {
            Text(
                text = "$current / $max",
                fontSize = 11.5.sp,
                fontWeight = FontWeight.Black,
                color = Color.White,
                style = MaterialTheme.typography.labelMedium.copy(
                    fontFeatureSettings = "tnum",
                    shadow = Shadow(Color(0xDD000000), Offset(0f, 1.2f), 3f),
                ),
                modifier = Modifier.align(Alignment.Center),
            )
            Text(
                text = String.format(Locale.US, "+%.1f", regen),
                fontSize = 10.sp,
                fontWeight = FontWeight.ExtraBold,
                color = regenColor,
                style = MaterialTheme.typography.labelSmall.copy(
                    fontFeatureSettings = "tnum",
                    shadow = Shadow(Color(0xDD000000), Offset(0f, 1f), 2f),
                ),
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .padding(end = 7.dp),
            )
        }
    }
}

@Composable
private fun HudStatCell(
    glyph: String,
    value: String,
    bonus: Int,
    glyphColor: Color,
    modifier: Modifier = Modifier,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(3.dp),
        modifier = modifier,
    ) {
        Text(text = glyph, fontSize = 11.sp, color = glyphColor)
        Text(
            text = value,
            fontSize = 11.5.sp,
            fontWeight = FontWeight.Bold,
            color = Color(0xFFF1F5F9),
            style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"),
            maxLines = 1,
        )
        if (bonus != 0) {
            Text(
                text = if (bonus > 0) "+$bonus" else "$bonus",
                fontSize = 10.sp,
                fontWeight = FontWeight.ExtraBold,
                color = if (bonus > 0) Color(0xFF4ADE80) else Color(0xFFF87171),
                style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
                maxLines = 1,
                overflow = TextOverflow.Clip,
            )
        }
    }
}

@Composable
private fun AttributeOrbRow(
    orbColor: Color,
    base: Int,
    bonus: Int,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Box(
            modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(orbColor),
        )
        Text(
            text = (base + bonus).coerceAtLeast(1).toString(),
            fontSize = 11.5.sp,
            fontWeight = FontWeight.ExtraBold,
            color = Color.White,
            style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"),
        )
        if (bonus != 0) {
            Text(
                text = if (bonus > 0) "+$bonus" else "$bonus",
                fontSize = 9.5.sp,
                fontWeight = FontWeight.Bold,
                color = if (bonus > 0) Color(0xFF4ADE80) else Color(0xFFF87171),
                style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
            )
        }
    }
}

@DrawableRes
private fun heroPortraitDrawable(kind: SpecialHeroKind): Int? = when (kind) {
    SpecialHeroKind.MORPHLING -> R.drawable.icon_hero_morphling
    SpecialHeroKind.ANTI_MAGE -> R.drawable.icon_hero_antimage
    SpecialHeroKind.NONE -> null
}

@Composable
private fun HudRoundUtilityButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    contentDesc: String,
    highlighted: Boolean,
    accent: Color,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (highlighted) accent.copy(alpha = 0.28f) else Color(0x88101622),
        border = BorderStroke(1.dp, if (highlighted) accent else Color(0x40FFFFFF)),
        modifier = Modifier.size(38.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                imageVector = icon,
                contentDescription = contentDesc,
                tint = if (highlighted) Color.White else Color(0xDDE2E8F0),
                modifier = Modifier.size(19.dp),
            )
        }
    }
}

@Composable
private fun HeroArenaCustomizeSheet(
    ui: InterfaceSettings,
    profileLevel: Int,
    effectiveLevel: Int,
    isPreviewingLevel: Boolean,
    onChangePreviewLevel: (Int) -> Unit,
    onResetLevelToProfile: () -> Unit,
    onUpdateScale: (Float) -> Unit,
    onPickBackground: () -> Unit,
    onResetBackground: () -> Unit,
    onDismiss: () -> Unit,
) {
    var scale by remember(ui.lobbyHeroScale) { mutableStateOf(ui.clampedLobbyScale) }
    var levelSlider by remember(effectiveLevel) { mutableStateOf(effectiveLevel.toFloat()) }

    AppBottomSheet(onDismissRequest = onDismiss, modifier = Modifier.clickHaptics()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .navigationBarsPadding()
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(
                text = stringResource(R.string.lobby_customize_title),
                style = MaterialTheme.typography.titleLargeEmphasized.copy(fontFamily = FontFamily.Serif),
            )

            // Live Hero Level Preview (1..30) — syncs with Profile Level by default
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = stringResource(R.string.hero_hud_level_label, profileLevel),
                        style = MaterialTheme.typography.titleSmall,
                    )
                    Text(
                        text = "Lv. ${levelSlider.roundToInt()}",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Black,
                        color = Color(0xFFF5B841),
                    )
                }
                Slider(
                    value = levelSlider,
                    onValueChange = {
                        levelSlider = it
                        onChangePreviewLevel(it.roundToInt())
                    },
                    valueRange = DotaLevelCurve.MIN_LEVEL.toFloat()..DotaLevelCurve.MAX_LEVEL.toFloat(),
                    steps = DotaLevelCurve.MAX_LEVEL - 2,
                )
                if (isPreviewingLevel) {
                    OutlinedButton(
                        onClick = {
                            levelSlider = profileLevel.toFloat()
                            onResetLevelToProfile()
                        },
                        shape = MaterialTheme.shapes.extraLarge,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(stringResource(R.string.hero_hud_level_sync_btn, profileLevel))
                    }
                }
            }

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
                contentPadding = PaddingValues(vertical = 13.dp),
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
