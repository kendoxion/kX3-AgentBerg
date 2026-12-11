import crypto from "node:crypto";

export interface SecretVault {
  encrypt(plainText: string): string;
  decrypt(encoded: string): string;
  readonly backend: "dpapi" | "aes-fallback";
}

interface ElectronSafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

const DPAPI_PREFIX = "dpapi:";
const FALLBACK_PREFIX = "aes:";

/**
 * Wraps Electron's OS-backed safeStorage (Windows DPAPI / macOS Keychain / Linux Secret Service).
 * Falls back to a machine-scoped AES-256-GCM cipher only in headless Node/test environments
 * where Electron's safeStorage is unavailable.
 */
export function createSecretVault(safeStorage?: ElectronSafeStorageLike | null, machineSeed = "kx3ag-desktop-vault"): SecretVault {
  const canUseOs = Boolean(safeStorage && safeStorage.isEncryptionAvailable());
  const fallbackKey = crypto.createHash("sha256").update(`kx3ag-local:${machineSeed}`).digest();

  return {
    backend: canUseOs ? "dpapi" : "aes-fallback",
    encrypt(plainText: string): string {
      if (!plainText) return "";
      if (canUseOs && safeStorage) {
        return DPAPI_PREFIX + safeStorage.encryptString(plainText).toString("base64");
      }
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", fallbackKey, iv);
      const enc = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return FALLBACK_PREFIX + Buffer.concat([iv, enc, tag]).toString("base64");
    },
    decrypt(encoded: string): string {
      if (!encoded) return "";
      if (encoded.startsWith(DPAPI_PREFIX) && safeStorage) {
        try {
          const buf = Buffer.from(encoded.slice(DPAPI_PREFIX.length), "base64");
          return safeStorage.decryptString(buf);
        } catch {
          return "";
        }
      }
      if (encoded.startsWith(FALLBACK_PREFIX)) {
        try {
          const raw = Buffer.from(encoded.slice(FALLBACK_PREFIX.length), "base64");
          if (raw.length <= 28) return "";
          const iv = raw.subarray(0, 12);
          const tag = raw.subarray(raw.length - 16);
          const data = raw.subarray(12, raw.length - 16);
          const decipher = crypto.createDecipheriv("aes-256-gcm", fallbackKey, iv);
          decipher.setAuthTag(tag);
          return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
        } catch {
          return "";
        }
      }
      // Plain legacy value
      return encoded;
    },
  };
}
