import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface SecretVault {
  encrypt(plainText: string): string;
  decrypt(encoded: string): string;
  readonly backend: "dpapi" | "aes-fallback";
}

interface ElectronSafeStorageLike {
  isEncryptionAvailable?: () => boolean;
  encryptString?: (plainText: string) => Buffer;
  decryptString?: (encrypted: Buffer) => string;
  isAsyncEncryptionAvailable?: () => Promise<boolean>;
  encryptStringAsync?: (plainText: string) => Promise<Buffer>;
  decryptStringAsync?: (encrypted: Buffer) => Promise<string | { result: string; shouldReencrypt?: boolean }>;
}

function unwrapDecryptAsync(val: string | { result: string; shouldReencrypt?: boolean }): string {
  return typeof val === "string" ? val : val.result;
}

const DPAPI_PREFIX = "dpapi:";
const DPAPI_AES_PREFIX = "dpapi-aes:";
const FALLBACK_PREFIX = "aes:";

function encryptAesGcm(plainText: string, key: Buffer, prefix: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return prefix + Buffer.concat([iv, enc, tag]).toString("base64");
}

function decryptAesGcm(payloadB64: string, key: Buffer): string {
  try {
    const raw = Buffer.from(payloadB64, "base64");
    if (raw.length <= 28) return "";
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(raw.length - 16);
    const data = raw.subarray(12, raw.length - 16);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

/**
 * Synchronous SecretVault (used in headless Node/unit tests and legacy sync callers).
 */
export function createSecretVault(safeStorage?: ElectronSafeStorageLike | null, machineSeed = "kx3ag-desktop-vault"): SecretVault {
  const canUseOs = Boolean(
    safeStorage &&
      typeof safeStorage.isEncryptionAvailable === "function" &&
      typeof safeStorage.encryptString === "function" &&
      typeof safeStorage.decryptString === "function" &&
      safeStorage.isEncryptionAvailable(),
  );
  const fallbackKey = crypto.createHash("sha256").update(`kx3ag-local:${machineSeed}`).digest();

  return {
    backend: canUseOs ? "dpapi" : "aes-fallback",
    encrypt(plainText: string): string {
      if (!plainText) return "";
      if (canUseOs && safeStorage?.encryptString) {
        return DPAPI_PREFIX + safeStorage.encryptString(plainText).toString("base64");
      }
      return encryptAesGcm(plainText, fallbackKey, FALLBACK_PREFIX);
    },
    decrypt(encoded: string): string {
      if (!encoded) return "";
      if (encoded.startsWith(DPAPI_PREFIX) && safeStorage?.decryptString) {
        try {
          const buf = Buffer.from(encoded.slice(DPAPI_PREFIX.length), "base64");
          return safeStorage.decryptString(buf);
        } catch {
          return "";
        }
      }
      if (encoded.startsWith(FALLBACK_PREFIX)) {
        return decryptAesGcm(encoded.slice(FALLBACK_PREFIX.length), fallbackKey);
      }
      return encoded;
    },
  };
}

/**
 * Electron 45+ non-deprecated async vault initializer:
 * Uses `safeStorage.isAsyncEncryptionAvailable` / `encryptStringAsync` / `decryptStringAsync`
 * (zero deprecation warnings!) to unwrap a DPAPI-protected 256-bit master key and pre-decrypt
 * any legacy `dpapi:` entries from `settings.json` before synchronous `SettingsStore` boots.
 */
export async function createSecretVaultAsync(
  safeStorage: ElectronSafeStorageLike | null | undefined,
  userDataDir: string,
  settingsFilePath?: string,
  machineSeed = "kx3ag-desktop-vault",
): Promise<SecretVault> {
  const fallbackKey = crypto.createHash("sha256").update(`kx3ag-local:${machineSeed}`).digest();

  const hasAsyncApi = Boolean(
    safeStorage &&
      typeof safeStorage.isAsyncEncryptionAvailable === "function" &&
      typeof safeStorage.encryptStringAsync === "function" &&
      typeof safeStorage.decryptStringAsync === "function",
  );

  if (!hasAsyncApi) {
    return createSecretVault(safeStorage, machineSeed);
  }

  let canUseOs = false;
  try {
    canUseOs = await safeStorage!.isAsyncEncryptionAvailable!();
  } catch {
    canUseOs = false;
  }

  if (!canUseOs) {
    return createSecretVault(null, machineSeed);
  }

  // 1. Load or generate DPAPI-wrapped 32-byte master key (`userData/vault.dpapi.key`)
  fs.mkdirSync(userDataDir, { recursive: true });
  const keyFile = path.join(userDataDir, "vault.dpapi.key");
  let masterKey: Buffer | null = null;
  if (fs.existsSync(keyFile)) {
    try {
      const encBuf = fs.readFileSync(keyFile);
      const hex = unwrapDecryptAsync(await safeStorage!.decryptStringAsync!(encBuf));
      if (/^[0-9a-f]{64}$/i.test(hex.trim())) {
        masterKey = Buffer.from(hex.trim(), "hex");
      }
    } catch {
      masterKey = null;
    }
  }
  if (!masterKey) {
    masterKey = crypto.randomBytes(32);
    try {
      const wrapped = await safeStorage!.encryptStringAsync!(masterKey.toString("hex"));
      fs.writeFileSync(keyFile, wrapped);
    } catch {
      // fallback if disk write fails
    }
  }

  // 2. Pre-decrypt any legacy `dpapi:<b64>` tokens found in settings.json asynchronously
  const legacyCache = new Map<string, string>();
  if (settingsFilePath && fs.existsSync(settingsFilePath)) {
    try {
      const rawJson = fs.readFileSync(settingsFilePath, "utf8");
      const matches = rawJson.match(/dpapi:[A-Za-z0-9+/=]+/g) ?? [];
      for (const token of new Set(matches)) {
        try {
          const buf = Buffer.from(token.slice(DPAPI_PREFIX.length), "base64");
          const plain = unwrapDecryptAsync(await safeStorage!.decryptStringAsync!(buf));
          legacyCache.set(token, plain);
        } catch {
          // ignore unreadable legacy token
        }
      }
    } catch {
      // ignore unreadable settings file
    }
  }

  const activeKey = masterKey;
  return {
    backend: "dpapi",
    encrypt(plainText: string): string {
      if (!plainText) return "";
      return encryptAesGcm(plainText, activeKey, DPAPI_AES_PREFIX);
    },
    decrypt(encoded: string): string {
      if (!encoded) return "";
      if (encoded.startsWith(DPAPI_AES_PREFIX)) {
        return decryptAesGcm(encoded.slice(DPAPI_AES_PREFIX.length), activeKey);
      }
      if (encoded.startsWith(DPAPI_PREFIX)) {
        return legacyCache.get(encoded) ?? "";
      }
      if (encoded.startsWith(FALLBACK_PREFIX)) {
        return decryptAesGcm(encoded.slice(FALLBACK_PREFIX.length), fallbackKey);
      }
      return encoded;
    },
  };
}
