package com.kendoxion.kx3ag.tools.multitool

import com.kendoxion.kx3ag.artifacts.ArtifactStore
import com.kendoxion.kx3ag.data.settings.NetworkSettings
import com.kendoxion.kx3ag.net.HttpClientProvider
import com.kendoxion.kx3ag.ssh.SshManager
import com.kendoxion.kx3ag.ssh.SshProfile
import com.kendoxion.kx3ag.system.shell.LinuxShell
import com.kendoxion.kx3ag.telegram.TelegramBridgeConfig
import com.kendoxion.kx3ag.telegram.TelegramBridgeManager
import com.kendoxion.kx3ag.terminal.TerminalSessionManager
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.TestScope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class MultitoolV10Test {

    @Test
    fun `alpine latest-releases yaml parser extracts exact minirootfs filename and sha256`() {
        val sampleYaml = """
            - arch: aarch64
              branch: v3.22
              flavor: alpine-standard
              file: alpine-standard-3.22.8-aarch64.iso
              sha256: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
            - arch: aarch64
              branch: v3.22
              flavor: alpine-minirootfs
              file: alpine-minirootfs-3.22.8-aarch64.tar.gz
              sha256: 36091efacd083c1cf5a8c837272530bff4fc72db1fbfdef559f52de0d890bca4
        """.trimIndent()

        val spec = LinuxShell.parseLatestReleasesYaml(sampleYaml, "v3.22")
        assertNotNull(spec)
        assertEquals("alpine-minirootfs-3.22.8-aarch64.tar.gz", spec!!.fileName)
        assertEquals("36091efacd083c1cf5a8c837272530bff4fc72db1fbfdef559f52de0d890bca4", spec.sha256)
        assertTrue(LinuxShell.ALPINE_MIRRORS.size >= 5)
    }

    @Test
    fun `terminal control noise stripper cleans ansi escape sequences cleanly`() {
        val raw = "\u001B]0;root@alpine\u0007\u001B[1;32mroot@alpine\u001B[0m:/workspace# ls\r\napp\r\n"
        assertEquals("root@alpine:/workspace# ls\napp\n", TerminalSessionManager.stripControlNoise(raw))
    }

    @Test
    fun `artifact store persists html wraps snippets safely and deletes cleanly`() {
        val dir = Files.createTempDirectory("kx3-artifacts-test").toFile()
        try {
            val store = ArtifactStore(dir)
            val saved = store.save("Dashboard", "<h1>Hello</h1>", kind = "html", chatId = "c1")
            assertEquals(1, store.artifacts.value.size)
            assertTrue(File(dir, "${saved.id}.html").exists())

            val wrapped = ArtifactStore.wrapForSandbox("<div>Chart</div>", "Chart <v1>", dark = true)
            assertTrue(wrapped.contains("<!DOCTYPE html>"))
            assertTrue(wrapped.contains("Chart &lt;v1&gt;"))

            // Reload from disk
            val reloaded = ArtifactStore(dir)
            assertEquals(1, reloaded.artifacts.value.size)
            assertEquals("Dashboard", reloaded.artifacts.value.first().title)

            reloaded.delete(saved.id)
            assertTrue(reloaded.artifacts.value.isEmpty())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun `ssh manager persists profiles and finds by name host or id`() {
        val dir = Files.createTempDirectory("kx3-ssh-test").toFile()
        try {
            val file = File(dir, "ssh.json")
            val mgr = SshManager(file, cipher = null)
            val added = mgr.upsert(SshProfile(name = "Prod VPS", host = "192.168.1.50", port = 2222, username = "ubuntu"))
            assertNotNull(mgr.find("Prod VPS"))
            assertNotNull(mgr.find("192.168.1.50"))
            assertEquals(added.id, mgr.find(added.id)?.id)

            val mgr2 = SshManager(file, cipher = null)
            assertEquals(1, mgr2.profiles.value.size)
            assertEquals(2222, mgr2.profiles.value.first().port)

            mgr2.delete(added.id)
            assertTrue(mgr2.profiles.value.isEmpty())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun `telegram bridge parses updates chunks long messages and parses allowed chat ids`() {
        val cfg = TelegramBridgeConfig(allowedChatIds = "111222, 333444; invalid 555666")
        assertEquals(setOf(111222L, 333444L, 555666L), cfg.parsedAllowedIds())

        val longText = "A".repeat(8200)
        val chunks = TelegramBridgeManager.chunkMessage(longText)
        assertEquals(3, chunks.size)
        assertEquals(8200, chunks.sumOf { it.length })

        val dir = Files.createTempDirectory("kx3-tg-test").toFile()
        try {
            val mgr = TelegramBridgeManager(
                File(dir, "tg.json"),
                cipher = null,
                httpClients = HttpClientProvider(MutableStateFlow(NetworkSettings()), TestScope()),
            )
            val parsed = mgr.parseUpdates(
                """
                {
                  "ok": true,
                  "result": [
                    {
                      "update_id": 42,
                      "message": {
                        "chat": {"id": 111222},
                        "from": {"first_name": "Alex"},
                        "text": "Run /doctor"
                      }
                    }
                  ]
                }
                """.trimIndent(),
            )
            assertEquals(1, parsed.size)
            assertEquals(42L, parsed[0].updateId)
            assertEquals(111222L, parsed[0].chatId)
            assertEquals("Alex", parsed[0].fromName)
            assertEquals("Run /doctor", parsed[0].text)
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun `workspace checkpoint saves and restores project files cleanly`() {
        val root = Files.createTempDirectory("kx3-ckpt-test").toFile()
        try {
            val ws = File(root, "workspace").apply { mkdirs() }
            val ckpts = File(root, "checkpoints").apply { mkdirs() }
            File(ws, "src").mkdirs()
            File(ws, "src/main.py").writeText("print('v1')")
            File(ws, "README.md").writeText("# Demo")

            val zip = File(ckpts, "snap1.zip")
            val count = WorkspaceCheckpointTool.saveCheckpoint(ws, zip)
            assertEquals(2, count)
            assertTrue(zip.exists())

            // Modify workspace then restore checkpoint
            File(ws, "src/main.py").writeText("print('BROKEN')")
            val restored = WorkspaceCheckpointTool.restoreCheckpoint(zip, ws)
            assertEquals(2, restored)
            assertEquals("print('v1')", File(ws, "src/main.py").readText())

            assertEquals("'a'\"'\"'b'", GitTool.shellQuote("a'b"))
            assertFalse(WorkspaceCheckpointTool.sanitizeName("../bad/name").contains('/'))
        } finally {
            root.deleteRecursively()
        }
    }
}
