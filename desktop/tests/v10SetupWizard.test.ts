import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsStore, createDefaultSettings } from "../electron/db/settingsStore";
import { createSecretVault } from "../electron/security/secretVault";
import { shouldAutoOpenSetupWizard } from "../shared/types/settings";
import { t } from "../src/i18n/dict";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe("Phase 3 — First-Launch Global Setup Wizard (v10)", () => {
  it("auto-opens on fresh install with zero providers, skips when completed or already configured", () => {
    const fresh = createDefaultSettings();
    expect(fresh.setupV10Completed).toBe(false);
    expect(shouldAutoOpenSetupWizard(fresh, 0)).toBe(true);

    // Completed wizard should never re-open automatically
    expect(shouldAutoOpenSetupWizard({ ...fresh, setupV10Completed: true }, 0)).toBe(false);

    // Upgraded v7 user with an API key should not be blocked by auto-wizard
    const withByok = {
      ...fresh,
      providers: fresh.providers.map((p, idx) => (idx === 0 ? { ...p, apiKey: "sk-existing-user" } : p)),
    };
    expect(shouldAutoOpenSetupWizard(withByok, 0)).toBe(false);

    // Upgraded user with God Mode cloud token
    const withCloud = { ...fresh, cloud: { ...fresh.cloud, accessToken: "kx3-token" } };
    expect(shouldAutoOpenSetupWizard(withCloud, 0)).toBe(false);

    // User who already has local GGUF models
    expect(shouldAutoOpenSetupWizard(fresh, 1)).toBe(false);
  });

  it("persists setupV10Completed safely across SettingsStore restarts and v7 upgrades", () => {
    const dir = makeTempDir("kx3-wizard-settings-");
    const file = path.join(dir, "settings.json");
    // Simulate legacy v7 settings file with no setupV10Completed key
    fs.writeFileSync(file, JSON.stringify({ ui: { locale: "uk" } }), "utf8");

    const vault = createSecretVault(null, "wizard-seed");
    const store = new SettingsStore(file, vault);
    expect(store.get().setupV10Completed).toBe(false);

    store.update((s) => ({ ...s, setupV10Completed: true }));
    const reloaded = new SettingsStore(file, vault).get();
    expect(reloaded.setupV10Completed).toBe(true);
    expect(reloaded.ui.locale).toBe("uk");
  });

  it("provides full RU, UK, and EN translations for all 5 wizard steps", () => {
    const keys = [
      "wizardBadge",
      "wizardWelcomeTitle",
      "wizardPermsTitle",
      "wizardLinuxTitle",
      "wizardAiTitle",
      "wizardReadyTitle",
      "wizardLaunch",
      "wizardReopenBtn",
    ] as const;

    for (const locale of ["ru", "uk", "en"] as const) {
      for (const k of keys) {
        expect(t(locale, k).length).toBeGreaterThan(2);
      }
    }
  });
});
