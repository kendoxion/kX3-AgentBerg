import fs from "node:fs";
import path from "node:path";

export interface GgufMetadata {
  version: number;
  tensorCount: number;
  architecture: string;
  name: string;
  quantization: string;
  contextLength: number;
  fileSizeBytes: number;
  estimatedRamMb: number;
}

const GGUF_MAGIC = 0x46554747; // "GGUF" little-endian
const MAX_KV_SCAN = 256;
const MAX_STRING_BYTES = 16 * 1024;
const MAX_SAFE_STRING_SKIP = 10_000_000;
const MAX_SAFE_ARRAY_COUNT = 2_000_000;

const TYPE_UINT8 = 0;
const TYPE_INT8 = 1;
const TYPE_UINT16 = 2;
const TYPE_INT16 = 3;
const TYPE_UINT32 = 4;
const TYPE_INT32 = 5;
const TYPE_FLOAT32 = 6;
const TYPE_BOOL = 7;
const TYPE_STRING = 8;
const TYPE_ARRAY = 9;
const TYPE_UINT64 = 10;
const TYPE_INT64 = 11;
const TYPE_FLOAT64 = 12;

const QUANT_REGEX = /(IQ[1-4]_[A-Z0-9]+|Q[2-8]_[0-9A-Z_]+|BF16|F16|F32)/;

class GgufEofError extends Error {
  constructor() {
    super("Unexpected EOF while reading GGUF header");
  }
}

class GgufSkipAbortError extends Error {
  constructor(msg: string) {
    super(msg);
  }
}

interface BinaryCursor {
  readBytes(len: number): Buffer;
  skip(len: number): void;
}

class BufferCursor implements BinaryCursor {
  private offset = 0;

  constructor(private readonly buf: Buffer) {}

  readBytes(len: number): Buffer {
    if (len < 0 || this.offset + len > this.buf.length) {
      throw new GgufEofError();
    }
    const slice = this.buf.subarray(this.offset, this.offset + len);
    this.offset += len;
    return slice;
  }

  skip(len: number): void {
    if (len < 0 || this.offset + len > this.buf.length) {
      throw new GgufEofError();
    }
    this.offset += len;
  }
}

class FdCursor implements BinaryCursor {
  private filePos = 0;
  private readonly chunk = Buffer.allocUnsafe(64 * 1024);
  private chunkPos = 0;
  private chunkLen = 0;

  constructor(
    private readonly fd: number,
    private readonly fileSize: number,
  ) {}

  private refill(): void {
    const read = fs.readSync(this.fd, this.chunk, 0, this.chunk.length, this.filePos);
    if (read <= 0) throw new GgufEofError();
    this.filePos += read;
    this.chunkPos = 0;
    this.chunkLen = read;
  }

  readBytes(len: number): Buffer {
    if (len === 0) return Buffer.alloc(0);
    if (len < 0) throw new GgufSkipAbortError("Negative read length");
    const avail = this.chunkLen - this.chunkPos;
    if (len <= avail) {
      const out = Buffer.from(this.chunk.subarray(this.chunkPos, this.chunkPos + len));
      this.chunkPos += len;
      return out;
    }
    const out = Buffer.allocUnsafe(len);
    let written = 0;
    if (avail > 0) {
      this.chunk.copy(out, 0, this.chunkPos, this.chunkLen);
      written += avail;
      this.chunkPos = this.chunkLen;
    }
    while (written < len) {
      const remaining = len - written;
      if (remaining >= this.chunk.length) {
        const read = fs.readSync(this.fd, out, written, remaining, this.filePos);
        if (read <= 0) throw new GgufEofError();
        this.filePos += read;
        written += read;
      } else {
        this.refill();
        const take = Math.min(remaining, this.chunkLen - this.chunkPos);
        this.chunk.copy(out, written, this.chunkPos, this.chunkPos + take);
        this.chunkPos += take;
        written += take;
      }
    }
    return out;
  }

  skip(len: number): void {
    if (len === 0) return;
    if (len < 0) throw new GgufSkipAbortError("Negative skip length");
    const avail = this.chunkLen - this.chunkPos;
    if (len <= avail) {
      this.chunkPos += len;
      return;
    }
    const beyondBuf = len - avail;
    this.chunkPos = 0;
    this.chunkLen = 0;
    const nextPos = this.filePos + beyondBuf;
    if (nextPos > this.fileSize) throw new GgufEofError();
    this.filePos = nextPos;
  }
}

function readUint32LE(cursor: BinaryCursor): number {
  return cursor.readBytes(4).readUInt32LE(0);
}

function readInt32LE(cursor: BinaryCursor): number {
  return cursor.readBytes(4).readInt32LE(0);
}

function readBigUint64LE(cursor: BinaryCursor): bigint {
  return cursor.readBytes(8).readBigUInt64LE(0);
}

function readBigInt64LE(cursor: BinaryCursor): bigint {
  return cursor.readBytes(8).readBigInt64LE(0);
}

function readGgufString(cursor: BinaryCursor): string | null {
  const lenBig = readBigUint64LE(cursor);
  if (lenBig < 0n || lenBig > BigInt(MAX_SAFE_STRING_SKIP)) {
    throw new GgufSkipAbortError("Invalid GGUF string length");
  }
  const len = Number(lenBig);
  if (len > MAX_STRING_BYTES) {
    cursor.skip(len);
    return null;
  }
  return cursor.readBytes(len).toString("utf8");
}

function fixedSizeOf(type: number): number {
  switch (type) {
    case TYPE_UINT8:
    case TYPE_INT8:
    case TYPE_BOOL:
      return 1;
    case TYPE_UINT16:
    case TYPE_INT16:
      return 2;
    case TYPE_UINT32:
    case TYPE_INT32:
    case TYPE_FLOAT32:
      return 4;
    case TYPE_UINT64:
    case TYPE_INT64:
    case TYPE_FLOAT64:
      return 8;
    default:
      return -1;
  }
}

function skipValue(cursor: BinaryCursor, type: number): void {
  const fixed = fixedSizeOf(type);
  if (fixed > 0) {
    cursor.skip(fixed);
    return;
  }
  if (type === TYPE_STRING) {
    readGgufString(cursor);
    return;
  }
  if (type === TYPE_ARRAY) {
    const elemType = readUint32LE(cursor);
    const countBig = readBigUint64LE(cursor);
    if (countBig < 0n || countBig > BigInt(MAX_SAFE_ARRAY_COUNT)) {
      throw new GgufSkipAbortError("Oversized GGUF array");
    }
    const count = Number(countBig);
    const elemFixed = fixedSizeOf(elemType);
    if (elemFixed > 0) {
      cursor.skip(count * elemFixed);
    } else {
      // Abort scanning huge dynamic arrays (e.g. tokenizer vocab); metadata we need precedes them.
      if (count > 256) throw new GgufSkipAbortError("Skip large dynamic array");
      for (let i = 0; i < count; i++) {
        skipValue(cursor, elemType);
      }
    }
    return;
  }
  throw new GgufSkipAbortError(`Unknown GGUF value type: ${type}`);
}

export function isValidGgufMagic(firstBytes: Uint8Array): boolean {
  if (firstBytes.length < 4) return false;
  const buf = Buffer.isBuffer(firstBytes) ? firstBytes : Buffer.from(firstBytes.buffer, firstBytes.byteOffset, 4);
  return buf.readUInt32LE(0) === GGUF_MAGIC;
}

export function computeEstimatedRamMb(fileSizeBytes: number, contextLength = 4096): number {
  const weightsMb = Math.max(64, Math.floor(fileSizeBytes / (1024 * 1024)));
  const kvOverheadMb = Math.floor(Math.max(1024, contextLength) / 1024) * 48 + 320;
  return Math.floor((weightsMb * 120) / 100) + kvOverheadMb;
}

export function inferQuantFromFileName(fileName: string): string {
  const upper = fileName.toUpperCase();
  const match = QUANT_REGEX.exec(upper);
  return match ? match[1] : "GGUF";
}

export function inferArchitectureFromName(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.includes("qwen")) return "qwen2";
  if (lower.includes("deepseek")) return "deepseek";
  if (lower.includes("llama")) return "llama";
  if (lower.includes("gemma")) return "gemma";
  if (lower.includes("phi")) return "phi3";
  if (lower.includes("mistral") || lower.includes("mixtral")) return "mistral";
  if (lower.includes("smollm")) return "llama";
  return "llm";
}

export function fileTypeLabel(type: number): string | null {
  switch (type) {
    case 0: return "F32";
    case 1: return "F16";
    case 2: return "Q4_0";
    case 3: return "Q4_1";
    case 7: return "Q8_0";
    case 8: return "Q5_0";
    case 9: return "Q5_1";
    case 10: return "Q2_K";
    case 11: return "Q3_K_S";
    case 12: return "Q3_K_M";
    case 13: return "Q3_K_L";
    case 14: return "Q4_K_S";
    case 15: return "Q4_K_M";
    case 16: return "Q5_K_S";
    case 17: return "Q5_K_M";
    case 18: return "Q6_K";
    case 19: return "IQ2_XXS";
    case 20: return "IQ2_XS";
    case 21: return "Q2_K_S";
    case 22: return "IQ3_XS";
    case 23: return "IQ3_XXS";
    case 24: return "IQ1_S";
    case 25: return "IQ4_NL";
    case 26: return "IQ3_S";
    case 27: return "IQ3_M";
    case 28: return "IQ2_S";
    case 29: return "IQ2_M";
    case 30: return "IQ4_XS";
    case 31: return "IQ1_M";
    case 32: return "BF16";
    default: return null;
  }
}

function inspectCursor(cursor: BinaryCursor, fallbackName: string, fileSizeBytes: number): GgufMetadata | null {
  let magicBytes: Buffer;
  try {
    magicBytes = cursor.readBytes(4);
  } catch {
    return null;
  }
  if (!isValidGgufMagic(magicBytes)) return null;

  let version: number;
  let tensorCountBig: bigint;
  let kvCountBig: bigint;
  try {
    version = readUint32LE(cursor);
    if (version !== 2 && version !== 3) return null;
    tensorCountBig = readBigUint64LE(cursor);
    kvCountBig = readBigUint64LE(cursor);
  } catch {
    return null;
  }

  const kvCount = Number(kvCountBig > BigInt(MAX_KV_SCAN) ? BigInt(MAX_KV_SCAN) : kvCountBig);

  let architecture = "";
  let name = "";
  let fileType = -1;
  const archContextByKey = new Map<string, number>();

  try {
    for (let i = 0; i < kvCount; i++) {
      const key = readGgufString(cursor);
      const valueType = readUint32LE(cursor);
      if (!key) {
        skipValue(cursor, valueType);
        continue;
      }
      switch (valueType) {
        case TYPE_STRING: {
          const val = readGgufString(cursor);
          if (val !== null) {
            if (key === "general.architecture") architecture = val;
            else if (key === "general.name") name = val;
          }
          break;
        }
        case TYPE_UINT32: {
          const v = readUint32LE(cursor);
          if (key === "general.file_type") fileType = v;
          if (key.endsWith(".context_length") && v > 0) archContextByKey.set(key, v);
          break;
        }
        case TYPE_INT32: {
          const v = readInt32LE(cursor);
          if (key === "general.file_type") fileType = v;
          if (key.endsWith(".context_length") && v > 0) archContextByKey.set(key, v);
          break;
        }
        case TYPE_UINT64: {
          const v = readBigUint64LE(cursor);
          if (key.endsWith(".context_length") && v >= 1n && v <= 1_048_576n) {
            archContextByKey.set(key, Number(v));
          }
          break;
        }
        case TYPE_INT64: {
          const v = readBigInt64LE(cursor);
          if (key.endsWith(".context_length") && v >= 1n && v <= 1_048_576n) {
            archContextByKey.set(key, Number(v));
          }
          break;
        }
        default:
          skipValue(cursor, valueType);
          break;
      }
    }
  } catch (err) {
    if (!(err instanceof GgufEofError) && !(err instanceof GgufSkipAbortError)) {
      // Any unexpected binary error stops scanning; partial metadata collected so far remains usable.
    }
  }

  const resolvedArch = architecture.trim() || inferArchitectureFromName(fallbackName);
  const contextLength =
    archContextByKey.get(`${resolvedArch}.context_length`) ??
    archContextByKey.values().next().value ??
    4096;
  const quantization = fileTypeLabel(fileType) ?? inferQuantFromFileName(fallbackName);
  const cleanName =
    name.trim() ||
    fallbackName
      .replace(/\.gguf$/i, "")
      .replace(/[-_]+/g, " ")
      .trim();

  return {
    version,
    tensorCount: Number(tensorCountBig > BigInt(Number.MAX_SAFE_INTEGER) ? BigInt(Number.MAX_SAFE_INTEGER) : tensorCountBig),
    architecture: resolvedArch,
    name: cleanName || fallbackName,
    quantization,
    contextLength,
    fileSizeBytes,
    estimatedRamMb: computeEstimatedRamMb(fileSizeBytes, contextLength),
  };
}

export function inspectGgufBuffer(
  buffer: Buffer | Uint8Array,
  fallbackName = "model.gguf",
  fileSizeBytes?: number,
): GgufMetadata | null {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < 24) return null;
  return inspectCursor(new BufferCursor(buf), fallbackName, fileSizeBytes ?? buf.length);
}

export function inspectGgufFile(filePath: string): GgufMetadata | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 24) return null;
    const fd = fs.openSync(filePath, "r");
    try {
      return inspectCursor(new FdCursor(fd, stat.size), path.basename(filePath), stat.size);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}
