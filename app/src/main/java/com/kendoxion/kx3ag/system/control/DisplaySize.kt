package com.kendoxion.kx3ag.system.control

import android.graphics.Point
import android.os.Build
import android.view.WindowManager
import androidx.annotation.RequiresApi

fun WindowManager.realDisplaySize(): Point =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        DisplaySizeApi30.realDisplaySize(this)
    } else {
        @Suppress("DEPRECATION")
        Point().also { defaultDisplay.getRealSize(it) }
    }

@RequiresApi(Build.VERSION_CODES.R)
private object DisplaySizeApi30 {
    fun realDisplaySize(windowManager: WindowManager): Point =
        windowManager.maximumWindowMetrics.bounds.let { Point(it.width(), it.height()) }
}
