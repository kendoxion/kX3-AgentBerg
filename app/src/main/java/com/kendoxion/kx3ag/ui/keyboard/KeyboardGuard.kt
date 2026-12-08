package com.kendoxion.kx3ag.ui.keyboard

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.ime
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalWindowInfo
import kotlinx.coroutines.flow.distinctUntilChanged

@Composable
fun KeyboardGuard() {
    val focusManager = LocalFocusManager.current
    val windowInfo = LocalWindowInfo.current
    val density = LocalDensity.current
    val keyboard = WindowInsets.ime
    var wasImeVisible by remember { mutableStateOf(false) }

    LaunchedEffect(windowInfo, focusManager, density) {
        snapshotFlow {
            windowInfo.isWindowFocused to (keyboard.getBottom(density) > 0)
        }.distinctUntilChanged().collect { (focused, imeVisible) ->
            if ((wasImeVisible && !imeVisible) || (!focused && !imeVisible)) {
                focusManager.clearFocus()
            }
            wasImeVisible = imeVisible
        }
    }
}
