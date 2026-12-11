import { describe, expect, it } from "vitest";
import { computeSetupSignatureHex, parseSetupDeepLink } from "../electron/security/setupDeepLink";
import {
  buildMemoryZipBytes,
  decryptMemorySnapshot,
  encodeMemoryJson,
  encryptMemorySnapshot,
  parseMemoryZipOrJson,
} from "../electron/db/memoryBackup";
import type { MemoryEntity } from "../shared/types/entities";

describe("Signed kx3://setup Deep Link HMAC-SHA256 contract", () => {
  it("verifies valid signed setup links identically to backend/scripts/setup-link.mjs", () => {
    const url = "https://kx3ag-gateway.kendoxion.workers.dev";
    const key = "kx3_test_secret_token_987654321";
    const ts = 1796916600;
    const sig = computeSetupSignatureHex(url, ts, key);
    const link = `kx3://setup?url=${encodeURIComponent(url + "/")}&key=${encodeURIComponent(key)}&ts=${ts}&sig=${sig}`;

    const parsed = parseSetupDeepLink(link);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.payload.gatewayUrl).toBe(url);
      expect(parsed.payload.accessKey).toBe(key);
      expect(parsed.payload.timestampSeconds).toBe(ts);
      expect(parsed.payload.displayHost).toBe("kx3ag-gateway.kendoxion.workers.dev");
    }
  });

  it("rejects tampered signatures and insecure non-localhost HTTP links", () => {
    const url = "https://kx3ag-gateway.kendoxion.workers.dev";
    const key = "kx3_secret";
    const ts = 1796916600;
    const sig = computeSetupSignatureHex(url, ts, key);
    const tampered = `kx3://setup?url=${encodeURIComponent(url)}&key=${encodeURIComponent(key)}&ts=${ts}&sig=${"0".repeat(64)}`;
    expect(parseSetupDeepLink(tampered)).toEqual({ ok: false, error: "INVALID_SIGNATURE" });

    const httpUrl = "http://evil.example.com";
    const httpSig = computeSetupSignatureHex(httpUrl, ts, key);
    const insecure = `kx3://setup?url=${encodeURIComponent(httpUrl)}&key=${encodeURIComponent(key)}&ts=${ts}&sig=${httpSig}`;
    expect(parseSetupDeepLink(insecure, true)).toEqual({ ok: false, error: "INSECURE_URL" });
    expect(sig.length).toBe(64);
  });
});

describe("MemoryBackup AES-256-GCM E2EE & ZIP Compatibility", () => {
  const sample: MemoryEntity[] = [
    { id: "m1", tier: "INSTANT", title: "Stack", content: "Prefers TypeScript and Kotlin", createdAt: 1000, updatedAt: 2000, embedding: null, embeddingModel: null },
    { id: "m2", tier: "LONG_TERM", title: "Проект", content: "InvokerKX3 Desktop Workstation", createdAt: 1000, updatedAt: 3000, embedding: null, embeddingModel: null },
  ];

  it("round-trips AES-256-GCM E2EE snapshots and rejects wrong passphrases", () => {
    const json = encodeMemoryJson(sample, 1700000000000);
    const ciphertext = encryptMemorySnapshot(json, "super-secret-pass");
    const decrypted = decryptMemorySnapshot(ciphertext, "super-secret-pass");
    expect(decrypted).toBe(json);
    expect(() => decryptMemorySnapshot(ciphertext, "wrong-pass")).toThrow();
  });

  it("round-trips ZIP backup archive containing memories.json and Markdown files", () => {
    const zipBytes = buildMemoryZipBytes(sample, 1700000000000);
    const parsed = parseMemoryZipOrJson(zipBytes);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].title).toBe("Stack");
    expect(parsed[1].title).toBe("Проект");
  });
});
