package com.kendoxion.kx3ag

import android.app.Application
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.disk.directory
import coil3.gif.AnimatedImageDecoder
import coil3.memory.MemoryCache
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import com.kendoxion.kx3ag.system.notifications.AppNotifications
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.io.File

class App : Application(), SingletonImageLoader.Factory {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        registerActivityLifecycleCallbacks(container.visibility)
        AppNotifications.registerChannels(this)
        container.applicationScope.launch(Dispatchers.IO) {
            container.chats.purgeExpiredTrash()
            trimStaleCacheFiles(cacheDir)
        }
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader =
        ImageLoader.Builder(context)
            .crossfade(true)
            .memoryCache {
                MemoryCache.Builder()
                    .maxSizePercent(context, MEMORY_CACHE_PERCENT)
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(File(cacheDir, IMAGE_CACHE_DIR))
                    .maxSizeBytes(DISK_CACHE_MAX_BYTES)
                    .build()
            }
            .components {
                add(OkHttpNetworkFetcherFactory(callFactory = { container.httpClients.current() }))
                add(AnimatedImageDecoder.Factory())
            }
            .build()

    private fun trimStaleCacheFiles(dir: File) {
        val cutoff = System.currentTimeMillis() - STALE_CACHE_MS
        dir.listFiles()?.forEach { child ->
            if (child.isFile && child.lastModified() < cutoff) {
                runCatching { child.delete() }
            }
        }
    }

    private companion object {
        const val MEMORY_CACHE_PERCENT = 0.20
        const val DISK_CACHE_MAX_BYTES = 50L * 1024L * 1024L
        const val IMAGE_CACHE_DIR = "image_cache"
        const val STALE_CACHE_MS = 7L * 24L * 60L * 60L * 1000L
    }
}
