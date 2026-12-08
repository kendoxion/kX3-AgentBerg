package com.kendoxion.kx3ag.data.media

import com.kendoxion.kx3ag.data.files.RemoteImages
import java.io.File

data class MediaSource(val location: String) {
    val file: File? = RemoteImages.localFile(location)

    val isPlayable: Boolean = file != null || location.startsWith("http://") || location.startsWith("https://")
}
