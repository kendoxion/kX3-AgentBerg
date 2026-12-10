package com.kendoxion.kx3ag.feature.home

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.DrawableRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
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
import androidx.compose.foundation.shape.CutCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderState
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
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Auto_awesome
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Check
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Image
import com.composables.icons.materialsymbols.rounded.Shield
import com.composables.icons.materialsymbols.rounded.Speed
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
import com.kendoxion.kx3ag.ui.avatar.AttributeShiftPulse
import com.kendoxion.kx3ag.ui.avatar.SpecialHeroCutoutStage
import com.kendoxion.kx3ag.ui.avatar.heroAccentColor
import com.kendoxion.kx3ag.ui.avatar.heroPortraitDrawable
import com.kendoxion.kx3ag.ui.components.AgentAvatar
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.haptics.clickHaptics
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import com.kendoxion.kx3ag.ui.theme.TacticalDisplayFont
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import kotlin.math.roundToInt

private val CONSOLE_CHAMFER = CutCornerShape(topStart = 12.dp, bottomEnd = 12.dp)
private val TILE_CHAMFER = CutCornerShape(topStart = 6.dp, bottomEnd = 6.dp)
private val BAR_CHAMFER = CutCornerShape(topStart = 4.dp, bottomEnd = 4.dp)

/**
 * Private-Client Tactical Game HUD for InvokerKX3 Heroes tab:
 * - Pitch-black void obsidian aesthetic (zero muddy gray cards, zero emoji icons)
 * - Icon-only chamfered hero roster strip (ZERO hero name text clutter in the top menu!)
 * - 5 built-in Special Dota 2 Heroes: Morphling, Anti-Mage, Phantom Lancer, Tinker, Terrorblade
 * - Official Patch 7.42 live attribute & level 1..30 engine + custom editable 6-slot item stats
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

    // Persistent screen-level gallery launchers (survive sheet dismiss & Activity recreation)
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

    // Interactive signature ability toggle per hero (Counterspell / Doppelganger / Rearm / Metamorphosis)
    var signatureActive by remember(hero.id) { mutableStateOf(false) }
    var shiftPulse by remember(hero.id) { mutableStateOf(AttributeShiftPulse.IDLE) }
    var skillTrigger by remember(hero.id) { mutableIntStateOf(0) }

    LaunchedEffect(shiftPulse, skillTrigger) {
        if (shiftPulse != AttributeShiftPulse.IDLE) {
            delay(1_450L)
            shiftPulse = AttributeShiftPulse.IDLE
        }
    }

    val computedStats = remember(hero, effectiveLevel, signatureActive) {
        DotaHeroStats.compute(hero, effectiveLevel, counterspellActive = signatureActive, signatureAbilityActive = signatureActive)
    }

    val accentColor by animateColorAsState(
        targetValue = when {
            hero.specialKind == SpecialHeroKind.MORPHLING && shiftPulse == AttributeShiftPulse.AGILITY -> Color(0xFF00FF87)
            hero.specialKind == SpecialHeroKind.MORPHLING && shiftPulse == AttributeShiftPulse.STRENGTH -> Color(0xFFFF2A54)
            else -> heroAccentColor(hero.specialKind)
        },
        animationSpec = tween(240),
        label = "privateHudAccent",
    )

    val orderedHeroes = remember(agents.agents) {
        agents.agents.sortedBy {
            when (it.specialKind) {
                SpecialHeroKind.MORPHLING -> 0
                SpecialHeroKind.ANTI_MAGE -> 1
                SpecialHeroKind.PHANTOM_LANCER -> 2
                SpecialHeroKind.TINKER -> 3
                SpecialHeroKind.TERRORBLADE -> 4
                SpecialHeroKind.NONE -> 5
            }
        }
    }

    val heroSize = (204f * ui.clampedLobbyScale).coerceIn(132f, 276f).dp
    val isActiveChatAgent = hero.id == agents.active.id
    val allTalentsUnlocked = AgentTalents.isAllUnlocked(hero, effectiveLevel)

    Box(Modifier.fillMaxSize().background(Color(0xFF040508))) {
        // 1. Pitch-Black Obsidian Void Backdrop with Chromatic Hero Spotlight (or Custom PNG)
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
                            0f to Color(0xAA040508),
                            0.30f to Color(0x38040508),
                            0.55f to Color(0x88040508),
                            1f to Color(0xFA040508),
                        ),
                    ),
            )
        } else {
            Canvas(Modifier.fillMaxSize()) {
                // Focused chromatic overhead arena spotlight (never washed-out gray)
                drawRect(
                    brush = Brush.radialGradient(
                        colors = listOf(
                            accentColor.copy(alpha = 0.22f),
                            accentColor.copy(alpha = 0.06f),
                            Color(0xFF040508),
                        ),
                        center = Offset(size.width * 0.5f, size.height * 0.30f),
                        radius = size.maxDimension * 0.52f,
                    ),
                )
                // Ultra-subtle private-client tactical horizontal scanlines
                val lineColor = accentColor.copy(alpha = 0.032f)
                var y = 0f
                val step = 18.dp.toPx()
                while (y < size.height * 0.56f) {
                    drawLine(lineColor, Offset(0f, y), Offset(size.width, y), strokeWidth = 1f)
                    y += step
                }
            }
        }

        // 2. Main Vertical Tactical Game-Client Layout
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 10.dp)
                .padding(top = 6.dp, bottom = MainNavBarClearance),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // TOP BAR: Pure Icon-Only Chamfered Hero Roster (ZERO text hero names in menu!) + Vector Controls
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    modifier = Modifier
                        .weight(1f)
                        .horizontalScroll(rememberScrollState()),
                ) {
                    orderedHeroes.forEach { candidate ->
                        TacticalHeroIconTile(
                            agent = candidate,
                            selected = candidate.id == hero.id,
                            accent = heroAccentColor(candidate.specialKind),
                            onClick = {
                                haptics.tick()
                                container.applicationScope.launch {
                                    container.settings.updateInterface { it.copy(lobbyAgentId = candidate.id) }
                                }
                            },
                        )
                    }
                }

                TacticalUtilityButton(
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
                TacticalUtilityButton(
                    icon = MaterialSymbols.Rounded.Image,
                    contentDesc = stringResource(R.string.lobby_bg_pick_btn),
                    highlighted = ui.lobbyBackgroundPath.isNotBlank(),
                    accent = Color(0xFFFFB800),
                    onClick = {
                        haptics.tick()
                        bgPickerLauncher.launch(arrayOf("image/*"))
                    },
                )
                TacticalUtilityButton(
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

            // CENTER ARENA: Pure Uncluttered Transparent Hero Model (Zero noisy labels!)
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) {
                if (hero.isSpecialHero) {
                    SpecialHeroCutoutStage(
                        kind = hero.specialKind,
                        size = heroSize,
                        isWorking = false,
                        morphlingAgility = hero.morphlingAgility,
                        shiftPulse = shiftPulse,
                        counterspellForced = signatureActive,
                        skillTrigger = skillTrigger,
                        onTap = {
                            haptics.tap()
                            if (hero.isMorphling) {
                                shiftPulse = if (hero.morphlingAgility >= 50) AttributeShiftPulse.AGILITY else AttributeShiftPulse.STRENGTH
                            } else {
                                signatureActive = !signatureActive
                            }
                            skillTrigger++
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
            }

            // BOTTOM CONSOLE: Private-Software Chamfered Obsidian Tactical Game HUD
            PrivateClientGameHud(
                hero = hero,
                stats = computedStats,
                accentColor = accentColor,
                allTalentsUnlocked = allTalentsUnlocked,
                signatureActive = signatureActive,
                shiftPulse = shiftPulse,
                onTapLevel = {
                    haptics.tick()
                    showingCustomize = true
                },
                onOpenTalents = {
                    haptics.tick()
                    showingTalents = true
                },
                onToggleSignature = {
                    haptics.tap()
                    signatureActive = !signatureActive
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
 * Icon-ONLY chamfered tactical hero tile in top selector menu (ZERO text labels!).
 */
@Composable
private fun TacticalHeroIconTile(
    agent: AgentProfile,
    selected: Boolean,
    accent: Color,
    onClick: () -> Unit,
) {
    val portraitRes = heroPortraitDrawable(agent.specialKind)
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp),
        modifier = Modifier
            .width(72.dp)
            .clickable(onClick = onClick),
    ) {
        Surface(
            shape = TILE_CHAMFER,
            color = Color(0xFF090B12),
            border = BorderStroke(
                width = if (selected) 2.dp else 1.dp,
                color = if (selected) accent else Color(0x3DFFFFFF),
            ),
            shadowElevation = if (selected) 8.dp else 0.dp,
            modifier = Modifier.size(width = 72.dp, height = 46.dp),
        ) {
            if (portraitRes != null) {
                Image(
                    painter = painterResource(portraitRes),
                    contentDescription = agent.name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            } else {
                Box(contentAlignment = Alignment.Center, modifier = Modifier.fillMaxSize()) {
                    AgentAvatar(isWorking = false, size = 32.dp, look = AgentLook.of(agent), interactive = false)
                }
            }
        }
        // Razor-thin accent indicator bar under selected hero icon
        Box(
            modifier = Modifier
                .width(if (selected) 40.dp else 12.dp)
                .height(2.5.dp)
                .background(if (selected) accent else Color.Transparent),
        )
    }
}

@Composable
private fun PrivateClientGameHud(
    hero: AgentProfile,
    stats: ComputedHeroStats,
    accentColor: Color,
    allTalentsUnlocked: Boolean,
    signatureActive: Boolean,
    shiftPulse: AttributeShiftPulse,
    onTapLevel: () -> Unit,
    onOpenTalents: () -> Unit,
    onToggleSignature: () -> Unit,
    onShiftAgility: () -> Unit,
    onShiftStrength: () -> Unit,
    onSlotClick: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val consoleFill = remember {
        Brush.verticalGradient(listOf(Color(0xF40B0D14), Color(0xFA07090F), Color(0xFF040508)))
    }
    val hpBrush = remember {
        Brush.horizontalGradient(listOf(Color(0xFF0A6E36), Color(0xFF16A34A), Color(0xFF22C55E), Color(0xFF10B981)))
    }
    val mpBrush = remember {
        Brush.horizontalGradient(listOf(Color(0xFF1E3A8A), Color(0xFF1D4ED8), Color(0xFF0EA5E9), Color(0xFF0284C7)))
    }

    Surface(
        shape = CONSOLE_CHAMFER,
        color = Color.Transparent,
        border = BorderStroke(1.dp, accentColor.copy(alpha = 0.45f)),
        shadowElevation = 14.dp,
        modifier = modifier.drawWithContent {
            drawContent()
            // Private-software corner L-brackets
            val len = 10.dp.toPx()
            val sw = 1.8.dp.toPx()
            val c = accentColor.copy(alpha = 0.9f)
            // Top-right corner bracket
            drawLine(c, Offset(size.width - len, 1f), Offset(size.width - 1f, 1f), sw, StrokeCap.Square)
            drawLine(c, Offset(size.width - 1f, 1f), Offset(size.width - 1f, len), sw, StrokeCap.Square)
            // Bottom-left corner bracket
            drawLine(c, Offset(1f, size.height - len), Offset(1f, size.height - 1f), sw, StrokeCap.Square)
            drawLine(c, Offset(1f, size.height - 1f), Offset(len, size.height - 1f), sw, StrokeCap.Square)
        },
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(7.dp),
            modifier = Modifier
                .fillMaxWidth()
                .background(consoleFill)
                .padding(8.dp),
        ) {
            // ROW 1: Chamfered Portrait + Gold Cut-Corner Level | Vector 4-Stat Matrix | 3 Attribute Orbs
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Box(
                    modifier = Modifier
                        .size(width = 82.dp, height = 62.dp)
                        .clickable(onClick = onTapLevel),
                ) {
                    val portrait = heroPortraitDrawable(hero.specialKind)
                    Surface(
                        shape = TILE_CHAMFER,
                        color = Color(0xFF06080D),
                        border = BorderStroke(1.2.dp, accentColor.copy(alpha = 0.72f)),
                        modifier = Modifier.fillMaxSize().padding(start = 5.dp, bottom = 3.dp),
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
                                AgentAvatar(isWorking = false, size = 38.dp, look = AgentLook.of(hero), interactive = false)
                            }
                        }
                    }
                    Surface(
                        shape = CutCornerShape(4.dp),
                        color = Color(0xFF0C0904),
                        border = BorderStroke(1.4.dp, Color(0xFFFFB800)),
                        modifier = Modifier
                            .align(Alignment.BottomStart)
                            .size(width = 26.dp, height = 22.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text(
                                text = stats.level.toString(),
                                fontSize = 11.sp,
                                fontFamily = TacticalMonoFont,
                                fontWeight = FontWeight.ExtraBold,
                                color = Color(0xFFFFE082),
                            )
                        }
                    }
                }

                // 4-Stat Tactical Matrix with crisp Vector Icons (ZERO emojis!)
                Column(
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                        VectorStatCell(
                            icon = MaterialSymbols.Rounded.Bolt,
                            value = stats.attackDamage.toString(),
                            bonus = stats.bonusDamage,
                            tint = Color(0xFFFFB800),
                            modifier = Modifier.weight(1f),
                        )
                        VectorStatCell(
                            icon = MaterialSymbols.Rounded.Shield,
                            value = String.format(Locale.US, "%.0f", stats.armor),
                            bonus = 0,
                            tint = Color(0xFFE2E8F0),
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                        VectorStatCell(
                            icon = MaterialSymbols.Rounded.Auto_awesome,
                            value = "${stats.magicResPct}%",
                            bonus = 0,
                            tint = if (signatureActive) accentColor else Color(0xFF38BDF8),
                            modifier = Modifier.weight(1f),
                        )
                        VectorStatCell(
                            icon = MaterialSymbols.Rounded.Speed,
                            value = stats.moveSpeed.toString(),
                            bonus = 0,
                            tint = Color(0xFF00FF87),
                            modifier = Modifier.weight(1f),
                        )
                    }
                }

                // 3 Crisp Attribute Telemetry Counters (STR / AGI / INT)
                Column(
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                    horizontalAlignment = Alignment.End,
                    modifier = Modifier
                        .clip(TILE_CHAMFER)
                        .background(Color(0xFF05070B))
                        .padding(horizontal = 8.dp, vertical = 5.dp),
                ) {
                    AttributeTelemetryRow(orbColor = Color(0xFFFF2A54), base = stats.baseStr, bonus = stats.bonusStr)
                    AttributeTelemetryRow(orbColor = Color(0xFF00FF87), base = stats.baseAgi, bonus = stats.bonusAgi)
                    AttributeTelemetryRow(orbColor = Color(0xFF00E5FF), base = stats.baseInt, bonus = stats.bonusInt)
                }
            }

            // ROW 2: Talent Tree Medallion + Bespoke 5-Hero Interactive Ability Bar
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                val hasLitTalents = allTalentsUnlocked || hero.talentChoices.isNotEmpty()
                Surface(
                    onClick = onOpenTalents,
                    shape = CircleShape,
                    color = Color(0xFF07090E),
                    border = BorderStroke(
                        width = if (allTalentsUnlocked) 1.9.dp else if (hasLitTalents) 1.5.dp else 1.1.dp,
                        color = if (allTalentsUnlocked) Color(0xFFFFE066) else if (hasLitTalents) Color(0xE0FFB800) else Color(0x66FFFFFF),
                    ),
                    shadowElevation = if (hasLitTalents) 8.dp else 0.dp,
                    modifier = Modifier.size(46.dp),
                ) {
                    AnimatedDotaTalentTreeEmblem(
                        talentChoices = hero.talentChoices,
                        allUnlocked = allTalentsUnlocked,
                        size = 46.dp,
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
                    SpecialHeroKind.ANTI_MAGE -> FourAbilityStrip(
                        qRes = R.drawable.ability_am_manabreak,
                        wRes = R.drawable.ability_am_blink, wBadge = "45",
                        eRes = R.drawable.ability_am_counterspell, eBadge = if (signatureActive) "ON" else "45",
                        rRes = R.drawable.ability_am_manavoid, rBadge = "200",
                        activeIndex = 2,
                        activeOn = signatureActive,
                        accent = accentColor,
                        onToggleActive = onToggleSignature,
                        modifier = Modifier.weight(1f),
                    )
                    SpecialHeroKind.PHANTOM_LANCER -> FourAbilityStrip(
                        qRes = R.drawable.ability_pl_lance, qBadge = "125",
                        wRes = R.drawable.ability_pl_doppel, wBadge = if (signatureActive) "ON" else "50",
                        eRes = R.drawable.ability_pl_rush, eBadge = if (signatureActive) "+36" else "",
                        rRes = R.drawable.ability_pl_juxtapose,
                        activeIndex = 1,
                        activeOn = signatureActive,
                        accent = accentColor,
                        onToggleActive = onToggleSignature,
                        modifier = Modifier.weight(1f),
                    )
                    SpecialHeroKind.TINKER -> FourAbilityStrip(
                        qRes = R.drawable.ability_tinker_laser, qBadge = "120",
                        wRes = R.drawable.ability_tinker_march, wBadge = "130",
                        eRes = R.drawable.ability_tinker_matrix, eBadge = if (signatureActive) "ON" else "90",
                        rRes = R.drawable.ability_tinker_rearm, rBadge = if (signatureActive) "0.5s" else "150",
                        activeIndex = 3,
                        activeOn = signatureActive,
                        accent = accentColor,
                        onToggleActive = onToggleSignature,
                        modifier = Modifier.weight(1f),
                    )
                    SpecialHeroKind.TERRORBLADE -> FourAbilityStrip(
                        qRes = R.drawable.ability_tb_reflection, qBadge = "45",
                        wRes = R.drawable.ability_tb_conjure, wBadge = "70",
                        eRes = R.drawable.ability_tb_meta, eBadge = if (signatureActive) "+60" else "100",
                        rRes = R.drawable.ability_tb_sunder, rBadge = "100",
                        activeIndex = 2,
                        activeOn = signatureActive,
                        accent = accentColor,
                        onToggleActive = onToggleSignature,
                        modifier = Modifier.weight(1f),
                    )
                    SpecialHeroKind.NONE -> {
                        Surface(
                            shape = TILE_CHAMFER,
                            color = Color(0xFF07090F),
                            border = BorderStroke(0.9.dp, accentColor.copy(alpha = 0.45f)),
                            modifier = Modifier.weight(1f).height(44.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(horizontal = 10.dp)) {
                                Text(
                                    text = hero.name.uppercase(),
                                    style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalDisplayFont, letterSpacing = 1.sp),
                                    color = accentColor,
                                )
                            }
                        }
                    }
                }
            }

            // ROW 3: Beveled Tactical Health & Mana Energy Blades
            Column(verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.fillMaxWidth()) {
                TacticalResourceBlade(
                    current = stats.maxHp,
                    max = stats.maxHp,
                    regen = stats.hpRegen,
                    barBrush = hpBrush,
                    regenColor = Color(0xFFBBF7D0),
                    borderColor = Color(0x7022C55E),
                    heightDp = 21,
                )
                TacticalResourceBlade(
                    current = stats.maxMana,
                    max = stats.maxMana,
                    regen = stats.manaRegen,
                    barBrush = mpBrush,
                    regenColor = Color(0xFFBAE6FD),
                    borderColor = Color(0x700EA5E9),
                    heightDp = 19,
                )
            }

            // ROW 4: 6-Slot Chamfered Tactical Arsenal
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
private fun FourAbilityStrip(
    @DrawableRes qRes: Int,
    @DrawableRes wRes: Int,
    @DrawableRes eRes: Int,
    @DrawableRes rRes: Int,
    activeIndex: Int,
    activeOn: Boolean,
    accent: Color,
    onToggleActive: () -> Unit,
    modifier: Modifier = Modifier,
    qBadge: String = "",
    wBadge: String = "",
    eBadge: String = "",
    rBadge: String = "",
) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier,
    ) {
        DotaAbilityModule(
            drawableRes = qRes, hotkey = "Q", pips = 4, badgeText = qBadge,
            highlighted = activeIndex == 0 && activeOn, highlightColor = accent,
            onClick = if (activeIndex == 0) onToggleActive else null,
            modifier = Modifier.weight(1f),
        )
        DotaAbilityModule(
            drawableRes = wRes, hotkey = "W", pips = 4, badgeText = wBadge,
            badgeColor = if (activeIndex == 1 && activeOn) accent else Color(0xFF7DD3FC),
            highlighted = activeIndex == 1 && activeOn, highlightColor = accent,
            onClick = if (activeIndex == 1) onToggleActive else null,
            modifier = Modifier.weight(1f),
        )
        DotaAbilityModule(
            drawableRes = eRes, hotkey = "E", pips = 4, badgeText = eBadge,
            badgeColor = if (activeIndex == 2 && activeOn) accent else Color(0xFF7DD3FC),
            highlighted = activeIndex == 2 && activeOn, highlightColor = accent,
            onClick = if (activeIndex == 2) onToggleActive else null,
            modifier = Modifier.weight(1f),
        )
        DotaAbilityModule(
            drawableRes = rRes, hotkey = "R", pips = 3, badgeText = rBadge,
            badgeColor = if (activeIndex == 3 && activeOn) accent else Color(0xFF7DD3FC),
            highlighted = activeIndex == 3 && activeOn, highlightColor = accent,
            onClick = if (activeIndex == 3) onToggleActive else null,
            modifier = Modifier.weight(1f),
        )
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
        DotaAbilityModule(drawableRes = R.drawable.ability_morph_waveform, hotkey = "Q", pips = 4, modifier = Modifier.weight(1f))
        DotaAbilityModule(drawableRes = R.drawable.ability_morph_adaptive_agi, hotkey = "W", pips = 4, modifier = Modifier.weight(1f))
        Column(verticalArrangement = Arrangement.spacedBy(2.dp), modifier = Modifier.weight(2.15f)) {
            Row(horizontalArrangement = Arrangement.spacedBy(3.dp), modifier = Modifier.fillMaxWidth()) {
                DotaAbilityModule(
                    drawableRes = R.drawable.skill_morph_agi,
                    hotkey = "D",
                    badgeText = baseAgi.toString(),
                    badgeColor = Color(0xFF00FF87),
                    highlighted = activePulse == AttributeShiftPulse.AGILITY,
                    highlightColor = Color(0xFF00FF87),
                    pips = 0,
                    onClick = onShiftAgility,
                    modifier = Modifier.weight(1f),
                )
                DotaAbilityModule(
                    drawableRes = R.drawable.skill_morph_str,
                    hotkey = "F",
                    badgeText = baseStr.toString(),
                    badgeColor = Color(0xFFFF2A54),
                    highlighted = activePulse == AttributeShiftPulse.STRENGTH,
                    highlightColor = Color(0xFFFF2A54),
                    pips = 0,
                    onClick = onShiftStrength,
                    modifier = Modifier.weight(1f),
                )
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(4.dp)
                    .background(Color(0xFF141822)),
            ) {
                Box(Modifier.weight(agiFraction).fillMaxSize().background(Color(0xFF00FF87)))
                Box(Modifier.weight((1f - agiFraction).coerceAtLeast(0.08f)).fillMaxSize().background(Color(0xFFFF2A54)))
            }
        }
        DotaAbilityModule(drawableRes = R.drawable.ability_morph_ult, hotkey = "R", pips = 3, modifier = Modifier.weight(1f))
    }
}

@Composable
private fun DotaAbilityModule(
    @DrawableRes drawableRes: Int,
    hotkey: String,
    pips: Int,
    modifier: Modifier = Modifier,
    badgeText: String = "",
    badgeColor: Color = Color(0xFF7DD3FC),
    highlighted: Boolean = false,
    highlightColor: Color = Color(0xFFFFB800),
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
                .height(40.dp)
                .clip(TILE_CHAMFER)
                .background(Color(0xFF06080D))
                .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
        ) {
            Image(
                painter = painterResource(drawableRes),
                contentDescription = hotkey,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            Box(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .background(Color(0xD904060A))
                    .padding(horizontal = 3.dp, vertical = 0.5.dp),
            ) {
                Text(
                    text = hotkey,
                    fontSize = 8.sp,
                    lineHeight = 9.sp,
                    fontFamily = TacticalMonoFont,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFFE2E8F0),
                )
            }
            if (badgeText.isNotEmpty()) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .background(Color(0xD904060A))
                        .padding(horizontal = 3.dp, vertical = 0.5.dp),
                ) {
                    Text(
                        text = badgeText,
                        fontSize = 8.sp,
                        lineHeight = 9.sp,
                        fontFamily = TacticalMonoFont,
                        fontWeight = FontWeight.ExtraBold,
                        color = badgeColor,
                    )
                }
            }
            Surface(
                color = Color.Transparent,
                shape = TILE_CHAMFER,
                border = BorderStroke(
                    width = if (highlighted) 1.6.dp else 0.85.dp,
                    color = if (highlighted) highlightColor else Color(0x4DFFFFFF),
                ),
                modifier = Modifier.fillMaxSize(),
            ) {}
        }
        if (pips > 0) {
            Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                repeat(pips) {
                    Box(Modifier.size(width = 7.dp, height = 2.5.dp).background(Color(0xFFFFB800)))
                }
            }
        }
    }
}

@Composable
private fun TacticalResourceBlade(
    current: Int,
    max: Int,
    regen: Double,
    barBrush: Brush,
    regenColor: Color,
    borderColor: Color,
    heightDp: Int,
) {
    Surface(
        shape = BAR_CHAMFER,
        color = Color(0xFF06080E),
        border = BorderStroke(0.9.dp, borderColor),
        modifier = Modifier.fillMaxWidth().height(heightDp.dp),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(barBrush)
                .background(
                    Brush.verticalGradient(
                        0f to Color.White.copy(alpha = 0.22f),
                        0.42f to Color.Transparent,
                        1f to Color.Black.copy(alpha = 0.28f),
                    ),
                ),
        ) {
            Text(
                text = "$current / $max",
                fontSize = 11.sp,
                fontFamily = TacticalMonoFont,
                fontWeight = FontWeight.ExtraBold,
                color = Color.White,
                style = MaterialTheme.typography.labelMedium.copy(
                    shadow = Shadow(Color(0xE6000000), Offset(0f, 1.2f), 3f),
                ),
                modifier = Modifier.align(Alignment.Center),
            )
            Text(
                text = String.format(Locale.US, "+%.1f", regen),
                fontSize = 9.5.sp,
                fontFamily = TacticalMonoFont,
                fontWeight = FontWeight.Bold,
                color = regenColor,
                style = MaterialTheme.typography.labelSmall.copy(
                    shadow = Shadow(Color(0xE6000000), Offset(0f, 1f), 2f),
                ),
                modifier = Modifier.align(Alignment.CenterEnd).padding(end = 7.dp),
            )
        }
    }
}

@Composable
private fun VectorStatCell(
    icon: ImageVector,
    value: String,
    bonus: Int,
    tint: Color,
    modifier: Modifier = Modifier,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(3.dp),
        modifier = modifier,
    ) {
        Icon(imageVector = icon, contentDescription = null, tint = tint, modifier = Modifier.size(13.dp))
        Text(
            text = value,
            fontSize = 11.5.sp,
            fontFamily = TacticalMonoFont,
            fontWeight = FontWeight.Bold,
            color = Color(0xFFF8FAFC),
            maxLines = 1,
        )
        if (bonus != 0) {
            Text(
                text = if (bonus > 0) "+$bonus" else "$bonus",
                fontSize = 9.5.sp,
                fontFamily = TacticalMonoFont,
                fontWeight = FontWeight.ExtraBold,
                color = if (bonus > 0) Color(0xFF00FF87) else Color(0xFFFF2A54),
                maxLines = 1,
                overflow = TextOverflow.Clip,
            )
        }
    }
}

@Composable
private fun AttributeTelemetryRow(
    orbColor: Color,
    base: Int,
    bonus: Int,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Box(Modifier.size(7.dp).clip(CutCornerShape(2.dp)).background(orbColor))
        Text(
            text = (base + bonus).coerceAtLeast(1).toString(),
            fontSize = 11.sp,
            fontFamily = TacticalMonoFont,
            fontWeight = FontWeight.ExtraBold,
            color = Color.White,
        )
        if (bonus != 0) {
            Text(
                text = if (bonus > 0) "+$bonus" else "$bonus",
                fontSize = 9.sp,
                fontFamily = TacticalMonoFont,
                fontWeight = FontWeight.Bold,
                color = if (bonus > 0) Color(0xFF00FF87) else Color(0xFFFF2A54),
            )
        }
    }
}

@Composable
private fun TacticalUtilityButton(
    icon: ImageVector,
    contentDesc: String,
    highlighted: Boolean,
    accent: Color,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = TILE_CHAMFER,
        color = if (highlighted) accent.copy(alpha = 0.22f) else Color(0xCC090B12),
        border = BorderStroke(1.dp, if (highlighted) accent else Color(0x3DFFFFFF)),
        modifier = Modifier.size(38.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                imageVector = icon,
                contentDescription = contentDesc,
                tint = if (highlighted) Color.White else Color(0xDDE2E8F0),
                modifier = Modifier.size(18.dp),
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
    val levelSliderState = remember(effectiveLevel) {
        SliderState(
            value = effectiveLevel.toFloat(),
            steps = DotaLevelCurve.MAX_LEVEL - 2,
            trackRange = DotaLevelCurve.MIN_LEVEL.toFloat()..DotaLevelCurve.MAX_LEVEL.toFloat(),
        )
    }
    val scaleSliderState = remember(ui.lobbyHeroScale) {
        SliderState(
            value = ui.clampedLobbyScale,
            trackRange = InterfaceSettings.MIN_LOBBY_HERO_SCALE..InterfaceSettings.MAX_LOBBY_HERO_SCALE,
        )
    }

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
                text = stringResource(R.string.lobby_customize_title).uppercase(),
                style = MaterialTheme.typography.titleLargeEmphasized.copy(fontFamily = TacticalDisplayFont, letterSpacing = 0.8.sp),
            )

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(stringResource(R.string.hero_hud_level_label, profileLevel), style = MaterialTheme.typography.titleSmall)
                    Text(
                        text = "LV. ${levelSliderState.value.roundToInt()}",
                        style = MaterialTheme.typography.labelLarge.copy(fontFamily = TacticalMonoFont),
                        fontWeight = FontWeight.ExtraBold,
                        color = Color(0xFFFFB800),
                    )
                }
                Slider(
                    state = levelSliderState,
                    onValueChange = {
                        levelSliderState.value = it
                        onChangePreviewLevel(it.roundToInt())
                    },
                )
                if (isPreviewingLevel) {
                    OutlinedButton(
                        onClick = {
                            levelSliderState.value = profileLevel.toFloat()
                            onResetLevelToProfile()
                        },
                        shape = CutCornerShape(topStart = 10.dp, bottomEnd = 10.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(stringResource(R.string.hero_hud_level_sync_btn, profileLevel))
                    }
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(R.string.lobby_hero_size_label), style = MaterialTheme.typography.titleSmall)
                    Text(
                        "${(scaleSliderState.value * 100).roundToInt()}%",
                        style = MaterialTheme.typography.labelLarge.copy(fontFamily = TacticalMonoFont),
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                Slider(
                    state = scaleSliderState,
                    onValueChange = {
                        scaleSliderState.value = it
                        onUpdateScale(it)
                    },
                )
            }

            Button(
                onClick = onPickBackground,
                shape = CutCornerShape(topStart = 10.dp, bottomEnd = 10.dp),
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
                    shape = CutCornerShape(topStart = 10.dp, bottomEnd = 10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(MaterialSymbols.Rounded.Delete, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                    Text(stringResource(R.string.lobby_bg_reset_btn), modifier = Modifier.padding(start = ButtonDefaults.IconSpacing))
                }
            }
        }
    }
}
