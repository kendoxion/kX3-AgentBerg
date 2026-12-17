package com.kendoxion.kx3ag.local

import java.io.BufferedInputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.File
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

data class GgufMetadata(
    val version: Int,
    val tensorCount: Long,
    val architecture: String,
    val name: String,
    val quantization: String,
    val contextLength: Int,
    val fileSizeBytes: Long,
) {
    val estimatedRamMb: Long
        get() {
            val weightsMb = (fileSizeBytes / (1024L * 1024L)).coerceAtLeast(64L)
            val kvOverheadMb = (contextLength.toLong() / 1024L) * 48L + 320L
            return (weightsMb * 120L / 100L) + kvOverheadMb
        }
}

/**
 * Fast, pure-Kotlin GGUF v2/v3 header reader.
 * Validates GGUF magic bytes and extracts architecture, display name, quantization,
 * and native context length in milliseconds without loading tensor weights.
 */
object GgufHeaderReader {
    private const val MAGIC = 0x46554747 // "GGUF" little-endian
    private const val MAX_KV_SCAN = 256
    private const val MAX_STRING_BYTES = 16 * 1024

    fun isValidMagic(firstFourBytes: ByteArray): Boolean {
        if (firstFourBytes.size < 4) return false
        val magic = ByteBuffer.wrap(firstFourBytes, 0, 4).order(ByteOrder.LITTLE_ENDIAN).int
        return magic == MAGIC
    }

    fun inspect(file: File): GgufMetadata? {
        if (!file.exists() || !file.isFile || file.length() < 24L) return null
        return runCatching {
            file.inputStream().use { raw ->
                inspectStream(BufferedInputStream(raw, 64 * 1024), file.name, file.length())
            }
        }.getOrNull()
    }

    fun inspectStream(input: InputStream, fallbackName: String, fileSizeBytes: Long): GgufMetadata? {
        val dis = DataInputStream(input)
        val header = ByteArray(4)
        dis.readFully(header)
        if (!isValidMagic(header)) return null

        val version = readIntLE(dis)
        if (version !in 2..3) return null
        val tensorCount = readLongLE(dis)
        val kvCount = readLongLE(dis).coerceAtMost(MAX_KV_SCAN.toLong()).toInt()

        var architecture = ""
        var name = ""
        var fileType = -1
        val archContextByKey = mutableMapOf<String, Int>()

        try {
            repeat(kvCount) {
                val key = readGgufString(dis) ?: return@repeat
                val valueType = readIntLE(dis)
                when (valueType) {
                    TYPE_STRING -> {
                        val value = readGgufString(dis)
                        if (value != null) {
                            when (key) {
                                "general.architecture" -> architecture = value
                                "general.name" -> name = value
                            }
                        }
                    }
                    TYPE_UINT32 -> {
                        val v = readIntLE(dis)
                        if (key == "general.file_type") fileType = v
                        if (key.endsWith(".context_length") && v > 0) archContextByKey[key] = v
                    }
                    TYPE_INT32 -> {
                        val v = readIntLE(dis)
                        if (key == "general.file_type") fileType = v
                        if (key.endsWith(".context_length") && v > 0) archContextByKey[key] = v
                    }
                    TYPE_UINT64, TYPE_INT64 -> {
                        val v = readLongLE(dis)
                        if (key.endsWith(".context_length") && v in 1L..1_048_576L) {
                            archContextByKey[key] = v.toInt()
                        }
                    }
                    else -> skipValue(dis, valueType)
                }
            }
        } catch (_: EOFException) {
            // Partial header metadata already gathered is still useful.
        } catch (_: IllegalArgumentException) {
            // Large array or unknown type encountered; stop scanning safely.
        }

        val resolvedArch = architecture.ifBlank { inferArchitectureFromName(fallbackName) }
        val contextLength = archContextByKey["$resolvedArch.context_length"]
            ?: archContextByKey.values.firstOrNull()
            ?: 4096
        val quant = fileTypeLabel(fileType) ?: inferQuantFromFileName(fallbackName)
        val cleanName = name.ifBlank { fallbackName.removeSuffix(".gguf").replace('-', ' ').replace('_', ' ') }

        return GgufMetadata(
            version = version,
            tensorCount = tensorCount,
            architecture = resolvedArch,
            name = cleanName,
            quantization = quant,
            contextLength = contextLength,
            fileSizeBytes = fileSizeBytes,
        )
    }

    fun inferQuantFromFileName(fileName: String): String {
        val upper = fileName.uppercase()
        val match = QUANT_REGEX.find(upper)
        return match?.value ?: "GGUF"
    }

    private fun inferArchitectureFromName(fileName: String): String {
        val lower = fileName.lowercase()
        return when {
            "qwen" in lower -> "qwen2"
            "deepseek" in lower -> "deepseek"
            "llama" in lower -> "llama"
            "gemma" in lower -> "gemma"
            "phi" in lower -> "phi3"
            "mistral" in lower -> "mistral"
            "smollm" in lower -> "llama"
            else -> "llm"
        }
    }

    private fun fileTypeLabel(type: Int): String? = when (type) {
        0 -> "F32"
        1 -> "F16"
        2 -> "Q4_0"
        3 -> "Q4_1"
        7 -> "Q8_0"
        8 -> "Q5_0"
        9 -> "Q5_1"
        10 -> "Q2_K"
        11 -> "Q3_K_S"
        12 -> "Q3_K_M"
        13 -> "Q3_K_L"
        14 -> "Q4_K_S"
        15 -> "Q4_K_M"
        16 -> "Q5_K_S"
        17 -> "Q5_K_M"
        18 -> "Q6_K"
        19 -> "IQ2_XXS"
        20 -> "IQ2_XS"
        21 -> "Q2_K_S"
        22 -> "IQ3_XS"
        23 -> "IQ3_XXS"
        24 -> "IQ1_S"
        25 -> "IQ4_NL"
        26 -> "IQ3_S"
        27 -> "IQ3_M"
        28 -> "IQ2_S"
        29 -> "IQ2_M"
        30 -> "IQ4_XS"
        31 -> "IQ1_M"
        32 -> "BF16"
        else -> null
    }

    private fun readGgufString(dis: DataInputStream): String? {
        val len = readLongLE(dis)
        if (len < 0L || len > 10_000_000L) throw IllegalArgumentException("Invalid GGUF string length")
        if (len > MAX_STRING_BYTES) {
            skipFully(dis, len)
            return null
        }
        val buf = ByteArray(len.toInt())
        dis.readFully(buf)
        return String(buf, Charsets.UTF_8)
    }

    private fun skipValue(dis: DataInputStream, type: Int) {
        when (type) {
            TYPE_UINT8, TYPE_INT8, TYPE_BOOL -> skipFully(dis, 1)
            TYPE_UINT16, TYPE_INT16 -> skipFully(dis, 2)
            TYPE_UINT32, TYPE_INT32, TYPE_FLOAT32 -> skipFully(dis, 4)
            TYPE_UINT64, TYPE_INT64, TYPE_FLOAT64 -> skipFully(dis, 8)
            TYPE_STRING -> readGgufString(dis)
            TYPE_ARRAY -> {
                val elemType = readIntLE(dis)
                val count = readLongLE(dis)
                if (count < 0L || count > 2_000_000L) throw IllegalArgumentException("Oversized GGUF array")
                val fixed = fixedSizeOf(elemType)
                if (fixed > 0) {
                    skipFully(dis, count * fixed)
                } else {
                    // Abort scanning huge string arrays (e.g. tokenizer vocab) — metadata we care about precedes them.
                    if (count > 256L) throw IllegalArgumentException("Skip large dynamic array")
                    repeat(count.toInt()) { skipValue(dis, elemType) }
                }
            }
            else -> throw IllegalArgumentException("Unknown GGUF value type: $type")
        }
    }

    private fun fixedSizeOf(type: Int): Int = when (type) {
        TYPE_UINT8, TYPE_INT8, TYPE_BOOL -> 1
        TYPE_UINT16, TYPE_INT16 -> 2
        TYPE_UINT32, TYPE_INT32, TYPE_FLOAT32 -> 4
        TYPE_UINT64, TYPE_INT64, TYPE_FLOAT64 -> 8
        else -> -1
    }

    private fun skipFully(dis: DataInputStream, bytes: Long) {
        var remaining = bytes
        while (remaining > 0L) {
            val skipped = dis.skip(remaining)
            if (skipped <= 0L) {
                if (dis.read() == -1) throw EOFException()
                remaining -= 1L
            } else {
                remaining -= skipped
            }
        }
    }

    private fun readIntLE(dis: DataInputStream): Int {
        val b = ByteArray(4)
        dis.readFully(b)
        return ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).int
    }

    private fun readLongLE(dis: DataInputStream): Long {
        val b = ByteArray(8)
        dis.readFully(b)
        return ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).long
    }

    private const val TYPE_UINT8 = 0
    private const val TYPE_INT8 = 1
    private const val TYPE_UINT16 = 2
    private const val TYPE_INT16 = 3
    private const val TYPE_UINT32 = 4
    private const val TYPE_INT32 = 5
    private const val TYPE_FLOAT32 = 6
    private const val TYPE_BOOL = 7
    private const val TYPE_STRING = 8
    private const val TYPE_ARRAY = 9
    private const val TYPE_UINT64 = 10
    private const val TYPE_INT64 = 11
    private const val TYPE_FLOAT64 = 12

    private val QUANT_REGEX = Regex("""(IQ[1-4]_[A-Z0-9]+|Q[2-8]_[0-9A-Z_]+|BF16|F16|F32)""")
}
