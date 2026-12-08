package com.kendoxion.kx3ag.data.memory

import com.kendoxion.kx3ag.data.db.MemoryEntity
import com.kendoxion.kx3ag.data.db.MemoryTier
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

@Serializable
data class ExportedMemory(
    val id: String,
    val tier: MemoryTier,
    val title: String,
    val content: String,
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L,
)

@Serializable
data class MemoryArchivePayload(
    val version: Int = 1,
    val exportedAt: Long,
    val memories: List<ExportedMemory>,
)

object MemoryBackup {
    private val json = Json { ignoreUnknownKeys = true; prettyPrint = true; encodeDefaults = true }
    private const val JSON_ENTRY = "memories.json"
    private const val AES_GCM = "AES/GCM/NoPadding"
    private const val IV_BYTES = 12
    private const val TAG_BITS = 128

    fun encodeJson(memories: List<MemoryEntity>, now: Long = System.currentTimeMillis()): String {
        val payload = MemoryArchivePayload(
            exportedAt = now,
            memories = memories.map { ExportedMemory(it.id, it.tier, it.title, it.content, it.createdAt, it.updatedAt) },
        )
        return json.encodeToString(MemoryArchivePayload.serializer(), payload)
    }

    fun decodeJson(raw: String): List<ExportedMemory> =
        json.decodeFromString(MemoryArchivePayload.serializer(), raw).memories

    fun buildZipBytes(memories: List<MemoryEntity>, now: Long = System.currentTimeMillis()): ByteArray {
        val baos = ByteArrayOutputStream()
        val usedNames = mutableSetOf<String>()
        ZipOutputStream(baos).use { zip ->
            zip.writeUtf8(JSON_ENTRY, encodeJson(memories, now))
            val instant = memories.filter { it.tier == MemoryTier.INSTANT }
            val longTerm = memories.filter { it.tier == MemoryTier.LONG_TERM }
            zip.writeUtf8(
                "README.md",
                buildString {
                    appendLine("# InvokerKX3 Memory Backup")
                    appendLine()
                    appendLine("- Total memories: ${memories.size}")
                    appendLine("- Instant: ${instant.size}")
                    appendLine("- Long-term: ${longTerm.size}")
                    appendLine()
                    appendLine("Import `memories.json` or this `.zip` archive back into InvokerKX3 at any time.")
                },
            )
            memories.forEach { memory ->
                val folder = if (memory.tier == MemoryTier.INSTANT) "instant" else "long-term"
                val slug = slugOf(memory.title).ifBlank { memory.id }
                var path = "$folder/$slug.md"
                var suffix = 2
                while (!usedNames.add(path)) {
                    path = "$folder/$slug-$suffix.md"
                    suffix++
                }
                zip.writeUtf8(
                    path,
                    buildString {
                        appendLine("# ${memory.title}")
                        appendLine()
                        appendLine("_Tier: ${memory.tier.name.lowercase()} · ID: ${memory.id}_")
                        appendLine()
                        appendLine(memory.content)
                    },
                )
            }
        }
        return baos.toByteArray()
    }

    fun parseZipOrJson(bytes: ByteArray): List<ExportedMemory> {
        if (bytes.size >= 2 && bytes[0] == 'P'.code.toByte() && bytes[1] == 'K'.code.toByte()) {
            ZipInputStream(bytes.inputStream()).use { zip ->
                var entry = zip.nextEntry
                while (entry != null) {
                    if (entry.name == JSON_ENTRY) {
                        return decodeJson(zip.readBytes().toString(Charsets.UTF_8))
                    }
                    entry = zip.nextEntry
                }
            }
            return emptyList()
        }
        return decodeJson(bytes.toString(Charsets.UTF_8))
    }

    fun sha256Hex(text: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(text.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    /**
     * Client-side AES-256-GCM E2EE snapshot encryption so the backend stores opaque ciphertext only.
     */
    fun encryptSnapshot(plaintext: String, secret: String): String {
        val keyBytes = MessageDigest.getInstance("SHA-256").digest("kx3ag-e2ee:$secret".toByteArray(Charsets.UTF_8))
        val iv = ByteArray(IV_BYTES).also { SecureRandom().nextBytes(it) }
        val cipher = Cipher.getInstance(AES_GCM)
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(TAG_BITS, iv))
        val encrypted = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        val combined = ByteArray(iv.size + encrypted.size)
        System.arraycopy(iv, 0, combined, 0, iv.size)
        System.arraycopy(encrypted, 0, combined, iv.size, encrypted.size)
        return Base64.getEncoder().encodeToString(combined)
    }

    fun decryptSnapshot(ciphertextBase64: String, secret: String): String {
        val combined = Base64.getDecoder().decode(ciphertextBase64)
        require(combined.size > IV_BYTES) { "Invalid encrypted snapshot" }
        val iv = combined.copyOfRange(0, IV_BYTES)
        val payload = combined.copyOfRange(IV_BYTES, combined.size)
        val keyBytes = MessageDigest.getInstance("SHA-256").digest("kx3ag-e2ee:$secret".toByteArray(Charsets.UTF_8))
        val cipher = Cipher.getInstance(AES_GCM)
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(TAG_BITS, iv))
        return String(cipher.doFinal(payload), Charsets.UTF_8)
    }

    private fun ZipOutputStream.writeUtf8(name: String, content: String) {
        putNextEntry(ZipEntry(name))
        write(content.toByteArray(Charsets.UTF_8))
        closeEntry()
    }

    private fun slugOf(title: String): String = title
        .lowercase()
        .replace(Regex("[^a-z0-9а-яё]+"), "-")
        .trim('-')
        .take(48)
}
