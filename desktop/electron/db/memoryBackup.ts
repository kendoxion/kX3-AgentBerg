import crypto from "node:crypto";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { MemoryEntity, MemoryTier } from "../../shared/types/entities";

export interface ExportedMemory {
  id: string;
  tier: MemoryTier;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface MemoryArchivePayload {
  version: number;
  exportedAt: number;
  memories: ExportedMemory[];
}

const JSON_ENTRY = "memories.json";
const IV_BYTES = 12;
const TAG_BYTES = 16;

function slugOf(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function encodeMemoryJson(memories: MemoryEntity[], now = Date.now()): string {
  const payload: MemoryArchivePayload = {
    version: 1,
    exportedAt: now,
    memories: memories.map((m) => ({
      id: m.id,
      tier: m.tier,
      title: m.title,
      content: m.content,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function decodeMemoryJson(raw: string): ExportedMemory[] {
  const parsed = JSON.parse(raw) as Partial<MemoryArchivePayload>;
  if (!Array.isArray(parsed.memories)) return [];
  return parsed.memories.filter((m) => Boolean(m && m.title && m.content));
}

export function buildMemoryZipBytes(memories: MemoryEntity[], now = Date.now()): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>();

  files[JSON_ENTRY] = strToU8(encodeMemoryJson(memories, now));
  const instant = memories.filter((m) => m.tier === "INSTANT");
  const longTerm = memories.filter((m) => m.tier === "LONG_TERM");

  files["README.md"] = strToU8(
    [
      "# InvokerKX3 Memory Backup",
      "",
      `- Total memories: ${memories.length}`,
      `- Instant: ${instant.length}`,
      `- Long-term: ${longTerm.length}`,
      "",
      "Import `memories.json` or this `.zip` archive back into InvokerKX3 (Android or Desktop) at any time.",
    ].join("\n") + "\n",
  );

  for (const m of memories) {
    const folder = m.tier === "INSTANT" ? "instant" : "long-term";
    const slug = slugOf(m.title) || m.id;
    let filePath = `${folder}/${slug}.md`;
    let suffix = 2;
    while (usedNames.has(filePath)) {
      filePath = `${folder}/${slug}-${suffix}.md`;
      suffix++;
    }
    usedNames.add(filePath);
    files[filePath] = strToU8(
      `# ${m.title}\n\n_Tier: ${m.tier.toLowerCase()} · ID: ${m.id}_\n\n${m.content}\n`,
    );
  }

  return zipSync(files, { level: 6 });
}

export function parseMemoryZipOrJson(bytes: Uint8Array): ExportedMemory[] {
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const entries = unzipSync(bytes);
    const jsonBytes = entries[JSON_ENTRY];
    if (!jsonBytes) return [];
    return decodeMemoryJson(strFromU8(jsonBytes));
  }
  return decodeMemoryJson(strFromU8(bytes));
}

export function sha256Hex(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * 100% cross-compatible with Android MemoryBackup.kt:
 *   key = SHA-256("kx3ag-e2ee:" + secret)
 *   AES-256-GCM, 12-byte random IV prefix + ciphertext + 16-byte auth tag -> Base64
 */
export function encryptMemorySnapshot(plaintext: string, secret: string): string {
  const key = crypto.createHash("sha256").update(`kx3ag-e2ee:${secret}`, "utf8").digest();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, encrypted, tag]).toString("base64");
}

export function decryptMemorySnapshot(ciphertextBase64: string, secret: string): string {
  const combined = Buffer.from(ciphertextBase64, "base64");
  if (combined.length <= IV_BYTES + TAG_BYTES) {
    throw new Error("Invalid encrypted snapshot");
  }
  const iv = combined.subarray(0, IV_BYTES);
  const tag = combined.subarray(combined.length - TAG_BYTES);
  const payload = combined.subarray(IV_BYTES, combined.length - TAG_BYTES);
  const key = crypto.createHash("sha256").update(`kx3ag-e2ee:${secret}`, "utf8").digest();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(payload), decipher.final()]).toString("utf8");
}
