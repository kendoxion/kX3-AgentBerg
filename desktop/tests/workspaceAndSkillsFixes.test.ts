import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { groupSkillsByPack } from "../shared/domain/skillGrouping";
import { renderSystemPrompt } from "../shared/domain/systemPrompt";
import { createBuiltInAgents } from "../shared/types/agents";
import type { SkillEntry } from "../shared/types/harness";
import { HttpPool } from "../electron/llm/httpPool";
import { SSE_FINISH_GRACE_MS } from "../electron/llm/sseClient";
import { SkillManager } from "../electron/mcp/skillManager";

const tempDirs: string[] = [];
function makeTmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-fix-"));
  tempDirs.push(d);
  return d;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

describe("Skill pack grouping & directory pack installer", () => {
  it("groups firecrawl skills into a single Firecrawl pack and separates standalones", () => {
    const entries: SkillEntry[] = [
      { name: "firecrawl", description: "Main", enabled: true, path: "/a", files: ["SKILL.md"], body: "", source: "agents" },
      { name: "firecrawl-scrape", description: "Scrape", enabled: true, path: "/b", files: ["SKILL.md"], body: "", source: "agents" },
      { name: "firecrawl-crawl", description: "Crawl", enabled: false, path: "/c", files: ["SKILL.md"], body: "", source: "agents" },
      { name: "my-custom", description: "Single", enabled: true, path: "/d", files: ["SKILL.md"], body: "", source: "local" },
    ];
    const groups = groupSkillsByPack(entries);
    expect(groups.length).toBe(2);
    expect(groups[0].id).toBe("firecrawl");
    expect(groups[0].label).toBe("Firecrawl");
    expect(groups[0].isPack).toBe(true);
    expect(groups[0].skills.length).toBe(3);
    expect(groups[0].enabledCount).toBe(2);
    expect(groups[1].isPack).toBe(false);
    expect(groups[1].skills.map((s) => s.name)).toEqual(["my-custom"]);
  });

  it("installs a multi-skill pack folder recursively in one call", () => {
    const skillsRoot = makeTmp();
    const packRoot = makeTmp();

    fs.mkdirSync(path.join(packRoot, "demo-one"), { recursive: true });
    fs.writeFileSync(
      path.join(packRoot, "demo-one", "SKILL.md"),
      "---\nname: demo-one\ndescription: First demo skill\n---\nStep 1",
      "utf8",
    );
    fs.mkdirSync(path.join(packRoot, "nested", "demo-two"), { recursive: true });
    fs.writeFileSync(
      path.join(packRoot, "nested", "demo-two", "SKILL.md"),
      "---\nname: demo-two\ndescription: Second demo skill\n---\nStep 2",
      "utf8",
    );

    const mgr = new SkillManager(skillsRoot, new HttpPool(), []);
    const installed = mgr.installFromDirectory(packRoot);
    expect(installed).toBe(2);
    const listed = mgr.list();
    expect(listed.map((s) => s.name)).toEqual(["demo-one", "demo-two"]);
    expect(listed.every((s) => s.enabled)).toBe(true);
  });
});

describe("System prompt skills/MCP directives & low-latency streaming", () => {
  it("injects mandatory skill instructions, connected MCP plugins, and explicit PC project directory", () => {
    const agent = createBuiltInAgents()[0];
    const prompt = renderSystemPrompt({
      agent,
      profileLevel: 10,
      osLabel: "win32",
      deviceName: "DESKTOP",
      locale: "ru",
      projectPath: "D:\\Sites\\ASITE",
      skills: [
        { name: "firecrawl-scrape", description: "Scrape live sites", enabled: true, path: "/s", files: ["SKILL.md"], body: "" },
      ],
      mcpPlugins: [{ serverName: "Firecrawl", tools: ["mcp_firecrawl_scrape", "mcp_firecrawl_search"] }],
      accessNotes: ["ACTIVE PROJECT DIRECTORY: D:\\Sites\\ASITE"],
    });

    expect(prompt).toContain("INSTALLED SKILLS (ACTIVE — USE THEM!)");
    expect(prompt).toContain("firecrawl-scrape");
    expect(prompt).toContain("CONNECTED MCP PLUGINS");
    expect(prompt).toContain("mcp_firecrawl_scrape");
    expect(prompt).toContain("ACTIVE PROJECT DIRECTORY: D:\\Sites\\ASITE");
    expect(SSE_FINISH_GRACE_MS).toBeLessThanOrEqual(500);
  });
});
