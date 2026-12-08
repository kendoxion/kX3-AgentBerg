package com.kendoxion.kx3ag.feature.settings

import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.SwipeAction
import com.kendoxion.kx3ag.ui.components.DropdownOption

@Composable
internal fun swipeOptions(): List<DropdownOption<SwipeAction>> = SwipeAction.entries.map { DropdownOption(it, stringResource(it.label)) }

@get:StringRes
private val SwipeAction.label: Int
    get() = when (this) {
        SwipeAction.NONE -> R.string.swipe_action_none
        SwipeAction.TRASH -> R.string.swipe_action_trash
        SwipeAction.ARCHIVE -> R.string.swipe_action_archive
        SwipeAction.MOVE -> R.string.swipe_action_move
    }
