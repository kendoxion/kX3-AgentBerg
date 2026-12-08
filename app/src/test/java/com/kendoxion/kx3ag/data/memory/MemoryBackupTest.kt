package com.kendoxion.kx3ag.data.memory

import com.kendoxion.kx3ag.data.db.MemoryEntity
import com.kendoxion.kx3ag.data.db.MemoryTier
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MemoryBackupTest {
    private val sample = listOf(
        MemoryEntity("m1", MemoryTier.INSTANT, "User Preferences", "Prefers Kotlin & Cloudflare Workers", 100L, 200L),
        MemoryEntity("m2", MemoryTier.LONG_TERM, "Project Kx3AG", "Android AI assistant with Perplexity Sonar", 300L, 400L),
    )

    @Test
    fun `exports ZIP containing JSON and Markdown and restores losslessly`() {
        val zip = MemoryBackup.buildZipBytes(sample, now = 999L)
        assertTrue(zip.size > 50)
        val restored = MemoryBackup.parseZipOrJson(zip)
        assertEquals(2, restored.size)
        assertEquals("User Preferences", restored[0].title)
        assertEquals(MemoryTier.LONG_TERM, restored[1].tier)
        assertEquals("Android AI assistant with Perplexity Sonar", restored[1].content)
    }

    @Test
    fun `encrypts and decrypts E2EE snapshot cleanly with AES-256-GCM`() {
        val json = MemoryBackup.encodeJson(sample, now = 999L)
        val ciphertext = MemoryBackup.encryptSnapshot(json, "my-secret-token")
        assertNotEquals(json, ciphertext)
        val decrypted = MemoryBackup.decryptSnapshot(ciphertext, "my-secret-token")
        assertEquals(json, decrypted)
    }
}
