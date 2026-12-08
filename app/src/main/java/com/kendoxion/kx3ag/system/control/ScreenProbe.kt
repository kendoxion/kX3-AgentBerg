package com.kendoxion.kx3ag.system.control

data class ScreenProbe(val packageName: String?, val fingerprint: Long, val labels: List<String>, val loading: Boolean = false) {
    fun shows(text: String): Boolean = labels.any { it.contains(text, ignoreCase = true) }
}
