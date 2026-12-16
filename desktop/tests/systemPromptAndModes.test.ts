import { describe, expect, it } from "vitest";
import { createBuiltInAgents, MORPHLING_AGENT_ID } from "../shared/types/agents";
import { createDefaultSettings } from "../electron/db/settingsStore";
import {
  applyEngineModeSwitch,
  effectiveEngineMode,
  resolveHybridFallback,
} from "../shared/domain/engineModeSwitcher";
import { renderSystemPrompt } from "../shared/domain/systemPrompt";
import { BUILTIN_SLASH_COMMANDS, expandSlashPrompt, projectNameFromSlash } from "../shared/domain/slashCommands";
import { MANAGED_PROVIDER_ID } from "../shared/types/settings";

describe("Engine Mode Switcher & System Prompt Renderer", () => {
  it("switches cleanly between GrandMaster, Hybrid, and God Mode and resolves Hybrid fallback", () => {
    const base = createDefaultSettings();
    expect(effectiveEngineMode(base.cloud)).toBe("GRANDMASTER");

    // Without accessToken, switching to GOD_MODE requests backend setup
    const blocked = applyEngineModeSwitch(base, "GOD_MODE");
    expect(blocked.ok).toBe(false);
    expect(blocked.needsBackendSetup).toBe(true);

    // With connected token + BYOK provider
    const connected = {
      ...base,
      providers: [
        {
          id: "deepseek",
          name: "DeepSeek",
          baseUrl: "https://api.deepseek.com/v1",
          apiKey: "sk-ds-test",
          extraHeaders: [],
          format: "DEEPSEEK" as const,
          autoBaseUrl: true,
        },
      ],
      rememberedModels: {
        deepseek: { modelId: "deepseek-reasoner", reasoningEffort: null },
      },
      activeSelection: { providerId: "deepseek", modelId: "deepseek-reasoner", reasoningEffort: null },
      cloud: {
        ...base.cloud,
        accessToken: "jwt_live_token",
        hybridAutoFallback: true,
      },
    };

    const god = applyEngineModeSwitch(connected, "GOD_MODE");
    expect(god.ok).toBe(true);
    expect(effectiveEngineMode(god.settings.cloud)).toBe("GOD_MODE");
    expect(god.settings.providers.some((p) => p.id === MANAGED_PROVIDER_ID)).toBe(true);
    expect(god.settings.activeSelection?.modelId).toBe("kx3/auto");

    const hybrid = applyEngineModeSwitch(god.settings, "HYBRID");
    expect(hybrid.ok).toBe(true);
    expect(effectiveEngineMode(hybrid.settings.cloud)).toBe("HYBRID");

    // Fallback from cloud -> BYOK and BYOK -> cloud
    const toByok = resolveHybridFallback(hybrid.settings, MANAGED_PROVIDER_ID);
    expect(toByok?.provider.id).toBe("deepseek");
    expect(toByok?.modelId).toBe("deepseek-reasoner");

    const toCloud = resolveHybridFallback(hybrid.settings, "deepseek");
    expect(toCloud?.provider.id).toBe(MANAGED_PROVIDER_ID);
    expect(toCloud?.modelId).toBe("kx3/auto");

    const gm = applyEngineModeSwitch(hybrid.settings, "GRANDMASTER");
    expect(gm.ok).toBe(true);
    expect(effectiveEngineMode(gm.settings.cloud)).toBe("GRANDMASTER");
    expect(gm.settings.activeSelection?.providerId).toBe("deepseek");
  });

  it("renders system prompt with Dota hero talents, Morphling stance, workspace context, and harness mode", () => {
    const agents = createBuiltInAgents();
    const morph = { ...agents.find((a) => a.id === MORPHLING_AGENT_ID)!, morphlingAgility: 82 };
    const out = renderSystemPrompt({
      agent: morph,
      profileLevel: 30,
      osLabel: "Windows 11 x64",
      deviceName: "KX3-STATION",
      locale: "ru",
      projectPath: "e:\\agentkx3",
      gitBranch: "main",
      projectRulesMd: "Follow strict modular architecture.",
      harnessMode: "plan",
      instantMemories: [
        {
          id: "mem_1",
          tier: "INSTANT",
          title: "Language",
          content: "User prefers concise Russian responses.",
          embedding: null,
          embeddingModel: null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ],
      skills: [
        {
          name: "code-review",
          description: "Reviews git diffs thoroughly",
          enabled: true,
          path: "skills/code-review/SKILL.md",
          files: ["SKILL.md"],
          body: "# Code Review",
        },
      ],
    });

    expect(out).toContain("Windows 11 x64");
    expect(out).toContain("KX3-STATION");
    expect(out).toContain("e:\\agentkx3");
    expect(out).toContain("main");
    expect(out).toContain("HARNESS MODE: PLAN (READ-ONLY)");
    expect(out).toContain("Follow strict modular architecture.");
    expect(out).toContain("User prefers concise Russian responses.");
    expect(out).toContain("Active hero talents & stance:");
    expect(out).toContain("Morphling Attribute Shift is tuned toward Agility (82%)");
    expect(out).toContain("code-review: Reviews git diffs thoroughly");
  });

  it("exposes all 15 built-in slash commands (including /goal, /doctor, /caveman), expands /plan & /harness, and parses /project", () => {
    expect(BUILTIN_SLASH_COMMANDS.length).toBe(15);
    expect(BUILTIN_SLASH_COMMANDS.map((c) => c.name)).toEqual(expect.arrayContaining(["goal", "doctor", "caveman"]));
    expect(expandSlashPrompt("/plan audit auth flow")).toContain("Enter Plan Mode");
    expect(expandSlashPrompt("/harness fix build")).toContain("Autonomous Agent Harness Mode");
    expect(projectNameFromSlash("/project my-demo-app")).toBe("my-demo-app");
    expect(projectNameFromSlash("/plan do something")).toBeNull();
  });
});
