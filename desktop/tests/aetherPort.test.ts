import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEEPSEEK_V4_CONTEXT_WINDOW,
  extractApiContextWindow,
  formatContextWindowLabel,
  inferModelTraits,
  resolveModelContextWindow,
} from "../shared/domain/modelSpecs";
import { parseQuickMcpInput } from "../shared/domain/mcpQuickInstall";
import { summarizeGlobalUsage } from "../shared/domain/usageStats";
import { redactSecrets } from "../shared/domain/secretRedactor";
import { buildCavemanPromptBlock } from "../shared/domain/cavemanPolicy";
import { computeContextBreakdown, computeTurnInputCostUsd } from "../shared/domain/contextBreakdown";
import {
  buildGoalContinuationPrompt,
  createInitialGoalState,
  foldGoalVerdict,
  parseGoalVerdict,
} from "../shared/domain/goalJudge";
import { renderSystemPromptParts } from "../shared/domain/systemPrompt";
import { createBuiltInAgents } from "../shared/types/agents";
import { createDefaultSettings } from "../electron/db/settingsStore";
import { ToolRegistry } from "../electron/harness/toolRegistry";
import { McpManager } from "../electron/mcp/mcpManager";
import type { MessageEntity } from "../shared/types/entities";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("Aether-ported engines (with upstream Aether bugs fixed)", () => {
  it("SecretRedactor scrubs hyphenated keys cleanly and preserves normal prose containing 'Bearer'", () => {
    const sample = [
      "ANTHROPIC=sk-ant-api03-AAAABBBBCCCC111122223333",
      "OPENAI=sk-proj-XYZ9876543210-secret-tail",
      "OPENROUTER=sk-or-v1-0123456789abcdef0123456789abcdef",
      "Authorization: Bearer abcdef0123456789ABCDEF9999",
      "Error: Bearer token is missing from config",
      "PWD=/home/rei/project",
      "DATABASE_URL=postgres://admin:supersecret99@db.local:5432/app",
      "SSHPASS=hunter2 ssh root@10.0.0.1",
    ].join("\n");

    const redacted = redactSecrets(sample);
    expect(redacted).not.toContain("AAAABBBBCCCC");
    expect(redacted).not.toContain("secret-tail");
    expect(redacted).not.toContain("0123456789abcdef");
    expect(redacted).not.toContain("abcdef0123456789ABCDEF9999");
    expect(redacted).not.toContain("supersecret99");
    expect(redacted).not.toContain("hunter2");

    // Fixes Aether bug: prose containing "Bearer token" is NOT corrupted
    expect(redacted).toContain("Error: Bearer token is missing from config");
    expect(redacted).toContain("Authorization: Bearer [redacted]");
    expect(redacted).toContain("PWD=/home/rei/project");
    expect(redacted).toContain("postgres://[redacted]@db.local:5432/app");
  });

  it("ContextBreakdown counts reasoning traces & vision attachments and fixes CacheUsage cost math", () => {
    const mkMsg = (patch: Partial<MessageEntity>): MessageEntity => ({
      id: "m1",
      chatId: "c1",
      role: "USER",
      content: "hello",
      reasoning: null,
      status: "COMPLETE",
      errorText: null,
      createdAt: 1,
      modelId: null,
      toolCallsJson: null,
      toolCallId: null,
      attachmentsJson: null,
      finishedAt: 2,
      promptTokens: null,
      completionTokens: null,
      cachedTokens: null,
      contextNote: null,
      reasoningTraceJson: null,
      parentId: null,
      costUsd: null,
      ...patch,
    });

    const res = computeContextBreakdown({
      modelContextLimit: 100_000,
      mcpToolCount: 10,
      messages: [
        mkMsg({
          id: "u1",
          role: "USER",
          content: "Inspect this screenshot",
          attachmentsJson: JSON.stringify([{ id: "a1", name: "shot.png", mimeType: "image/png", sizeBytes: 100, localPath: "/a.png" }]),
        }),
        mkMsg({
          id: "a1",
          role: "ASSISTANT",
          content: "Here is the analysis",
          reasoning: "x".repeat(4000),
          promptTokens: 10_000,
          cachedTokens: 6_000,
          completionTokens: 500,
          costUsd: 0.012,
        }),
      ],
    });

    expect(res.slices.some((s) => s.kind === "attachments" && s.tokens >= 1200)).toBe(true);
    expect(res.slices.some((s) => s.kind === "reasoning" && s.tokens >= 1000)).toBe(true);
    expect(res.cacheSummary.hitRatePct).toBe(60);
    expect(res.cacheSummary.hitLabel).toBe("Cache hit · 60%");

    // Fixes Aether CacheUsage bug: 500k cached ($0.5/M) + 500k uncached ($5/M) = $0.25 + $2.50 = $2.75
    const cost = computeTurnInputCostUsd({
      inputTokens: 1_000_000,
      cachedTokens: 500_000,
      pricePerMillionInput: 5,
      pricePerMillionCacheRead: 0.5,
    });
    expect(cost).toBeCloseTo(2.75, 6);
  });

  it("GoalJudge parses structured JSON verdicts safely and handles keepImproving + parts", () => {
    const raw = [
      "```json",
      JSON.stringify({
        verdict: "met",
        changed: "Added parser and unit tests",
        reason: "All tests pass cleanly.",
        next: "Optimize cold startup allocation.",
        parts: [
          { name: "Parser", done: true },
          { name: "Tests", done: true },
        ],
      }),
      "```",
    ].join("\n");

    const verdict = parseGoalVerdict(raw);
    expect(verdict).not.toBeNull();
    expect(verdict?.outcome).toBe("met");
    expect(verdict?.parts.length).toBe(2);

    const init = createInitialGoalState({
      chatId: "c1",
      text: "Build parser\nNext: ship clean tests",
      turnLimit: 5,
      keepImproving: true,
    });
    const next = foldGoalVerdict(init, verdict!);
    expect(next.turns).toBe(1);
    // keepImproving=true converts 'met' into an active polishing pass while turns remain
    expect(next.status).toBe("active");
    expect(next.reachedAtTurn).toBe(1);
    expect(next.parts.every((p) => p.done && p.doneAtTurn === 1)).toBe(true);

    const cont = buildGoalContinuationPrompt(next, verdict!);
    expect(cont).toContain("reached — polishing");
    expect(cont).toContain("Optimize cold startup allocation.");
  });

  it("CavemanPolicy integrates into stablePrefix without busting prompt cache across timestamps", () => {
    expect(buildCavemanPromptBlock("off")).toBe("");
    expect(buildCavemanPromptBlock("full")).toContain("Caveman Full");

    const mainAgent = createBuiltInAgents()[0];
    const t1 = renderSystemPromptParts({
      agent: mainAgent,
      profileLevel: 1,
      osLabel: "win32",
      deviceName: "DEV",
      locale: "ru",
      cavemanIntensity: "ultra",
      now: new Date("2026-12-16T10:00:00Z"),
    });
    const t2 = renderSystemPromptParts({
      agent: mainAgent,
      profileLevel: 1,
      osLabel: "win32",
      deviceName: "DEV",
      locale: "ru",
      cavemanIntensity: "ultra",
      now: new Date("2026-12-16T10:15:00Z"),
    });
    expect(t1.stablePrefix).toContain("Caveman Ultra");
    expect(t1.stablePrefix).toBe(t2.stablePrefix);
  });

  it("ToolRegistry automatically redacts secrets from tool outputs before returning", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-redact-"));
    tempDirs.push(tmp);
    const registry = new ToolRegistry(
      [
        {
          spec: { name: "dump_env", description: "test", parameters: { type: "object", properties: {} } },
          defaultPermission: "AUTO",
          readOnly: true,
          async execute() {
            return { output: "OPENAI_API_KEY=sk-proj-supersecretkey1234567890\nOK=true" };
          },
        },
      ],
      new McpManager(),
      tmp,
    );

    const settings = createDefaultSettings();
    const out = await registry.run(
      "dump_env",
      "{}",
      { chatId: "c1", toolCallId: "tc1", workspaceRoot: tmp, harnessMode: "chat", settings },
      {},
    );
    expect(out.output).not.toContain("supersecretkey1234567890");
    expect(out.output).toContain("OK=true");
  });
});

describe("Canonical model specs (DeepSeek-V4.1-Flash-1214 1M), 1-click MCP installer, and APK UsageStats port", () => {
  it("maps DeepSeek-V4.1-Flash-1214 to exact 1,048,576 tokens (1024K) and extracts all provider context keys", () => {
    expect(resolveModelContextWindow({ modelId: "DeepSeek-V4.1-Flash-1214" })).toBe(1_048_576);
    expect(resolveModelContextWindow({ modelId: "deepseek-v4.1-flash-1214", apiContextWindow: 128_000 })).toBe(
      DEEPSEEK_V4_CONTEXT_WINDOW,
    );
    expect(formatContextWindowLabel(1_048_576)).toBe("1024K");

    const traits = inferModelTraits("DeepSeek-V4.1-Flash-1214");
    expect(traits.contextWindow).toBe(1_048_576);
    expect(traits.vision).toBe(true);
    expect(traits.reasoning).toBe(true);

    expect(extractApiContextWindow({ inputTokenLimit: 1_048_576 })).toBe(1_048_576);
    expect(extractApiContextWindow({ top_provider: { context_length: 200_000 } })).toBe(200_000);
    expect(extractApiContextWindow({ limits: { context: 262_144 } })).toBe(262_144);
    expect(resolveModelContextWindow({ modelId: "claude-sonnet-4-20250514" })).toBe(200_000);
    expect(resolveModelContextWindow({ modelId: "gpt-4.1" })).toBe(1_048_576);
  });

  it("parses 1-click MCP install inputs across JSON, URL, claude mcp add, and npx commands", () => {
    const fromJson = parseQuickMcpInput(
      JSON.stringify({
        mcpServers: {
          github: { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_TOKEN: "tok" } },
        },
      }),
    );
    expect(fromJson.ok).toBe(true);
    expect(fromJson.servers[0].name).toBe("github");
    expect(fromJson.servers[0].command).toBe("npx");
    expect(fromJson.servers[0].env?.GITHUB_TOKEN).toBe("tok");

    const fromUrl = parseQuickMcpInput("https://mcp.context7.com/mcp");
    expect(fromUrl.ok).toBe(true);
    expect(fromUrl.servers[0].transport).toBe("streamable_http");
    expect(fromUrl.servers[0].name).toBe("Context7");

    const fromClaudeCli = parseQuickMcpInput("claude mcp add memory -- npx -y @modelcontextprotocol/server-memory");
    expect(fromClaudeCli.ok).toBe(true);
    expect(fromClaudeCli.servers[0].name).toBe("memory");
    expect(fromClaudeCli.servers[0].command).toBe("npx");

    const fromNpx = parseQuickMcpInput("npx -y @modelcontextprotocol/server-filesystem E:\\proj");
    expect(fromNpx.ok).toBe(true);
    expect(fromNpx.servers[0].transport).toBe("stdio");
    expect(fromNpx.servers[0].args).toEqual(["-y", "@modelcontextprotocol/server-filesystem", "E:\\proj"]);
  });

  it("summarizes global cross-session usage stats by period and model share", () => {
    const now = 1_700_000_000_000;
    const summary = summarizeGlobalUsage(
      [
        { modelId: "deepseek/DeepSeek-V4.1-Flash-1214", promptTokens: 100_000, completionTokens: 20_000, cachedTokens: 80_000, costUsd: 0.05, createdAt: now - 3_600_000 },
        { modelId: "claude-opus-5-5", promptTokens: 40_000, completionTokens: 10_000, cachedTokens: 20_000, costUsd: 0.2, createdAt: now - 2 * 86_400_000 },
      ],
      "week",
      now,
    );
    expect(summary.replies).toBe(2);
    expect(summary.totalTokens).toBe(170_000);
    expect(summary.cachedTokens).toBe(100_000);
    expect(summary.models[0].modelId).toBe("claude-opus-5-5");
    expect(summary.models[1].modelId).toBe("DeepSeek-V4.1-Flash-1214");

    const dayOnly = summarizeGlobalUsage(
      [
        { modelId: "DeepSeek-V4.1-Flash-1214", promptTokens: 50_000, completionTokens: 5_000, cachedTokens: 25_000, costUsd: 0.02, createdAt: now - 1000 },
        { modelId: "old-model", promptTokens: 50_000, completionTokens: 5_000, cachedTokens: 0, costUsd: 0.02, createdAt: now - 3 * 86_400_000 },
      ],
      "day",
      now,
    );
    expect(dayOnly.replies).toBe(1);
    expect(dayOnly.models[0].modelId).toBe("DeepSeek-V4.1-Flash-1214");
  });
});
