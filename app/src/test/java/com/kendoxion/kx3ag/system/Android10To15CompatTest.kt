package com.kendoxion.kx3ag.system

import com.kendoxion.kx3ag.data.settings.FileScope
import com.kendoxion.kx3ag.data.settings.Kx3GlassMode
import com.kendoxion.kx3ag.system.files.DeviceFiles
import com.kendoxion.kx3ag.system.files.FileAccessException
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class Android10To15CompatTest {
    @get:Rule
    val temp = TemporaryFolder()

    @Test
    fun `Android 10 (API 29) uses legacy READ_WRITE storage permission for shared storage`() = runTest {
        val sdcard = temp.newFolder("sdcard-api29")
        val target = sdcard.resolve("note.txt").apply { writeText("hello android 10") }

        var granted = false
        val files = DeviceFiles(
            workspace = temp.newFolder("ws-api29"),
            attachments = temp.newFolder("att-api29"),
            staging = temp.newFolder("stg-api29"),
            uploads = temp.newFolder("upl-api29"),
            sharedStorage = sdcard,
            hasLegacyStorageAccess = { granted },
            sdkInt = { 29 },
        )

        assertFalse(files.hasSharedStorageAccess())
        assertThrows(FileAccessException::class.java) {
            runBlocking { files.withLocalCopy(target, FileScope.SHARED_STORAGE, 1024) { it.readText() } }
        }

        granted = true
        assertTrue(files.hasSharedStorageAccess())
        val text = files.withLocalCopy(target, FileScope.SHARED_STORAGE, 1024) { it.readText() }
        assertEquals("hello android 10", text)
    }

    @Test
    fun `glass mode degrades gracefully across Android 10 through Android 15 (API 29-35)`() {
        for (sdk in 29..30) {
            assertEquals(Kx3GlassMode.OFF, Kx3GlassMode.resolve(Kx3GlassMode.LIQUID, sdk = sdk, liteEffects = false))
            assertEquals(Kx3GlassMode.OFF, Kx3GlassMode.resolve(Kx3GlassMode.FROSTED, sdk = sdk, liteEffects = false))
        }
        for (sdk in 31..32) {
            assertEquals(Kx3GlassMode.FROSTED, Kx3GlassMode.resolve(Kx3GlassMode.LIQUID, sdk = sdk, liteEffects = false))
            assertEquals(Kx3GlassMode.FROSTED, Kx3GlassMode.resolve(Kx3GlassMode.FROSTED, sdk = sdk, liteEffects = false))
        }
        for (sdk in 33..35) {
            assertEquals(Kx3GlassMode.LIQUID, Kx3GlassMode.resolve(Kx3GlassMode.LIQUID, sdk = sdk, liteEffects = false))
            assertEquals(Kx3GlassMode.FROSTED, Kx3GlassMode.resolve(Kx3GlassMode.FROSTED, sdk = sdk, liteEffects = false))
            assertEquals(Kx3GlassMode.OFF, Kx3GlassMode.resolve(Kx3GlassMode.LIQUID, sdk = sdk, liteEffects = true))
        }
    }
}
