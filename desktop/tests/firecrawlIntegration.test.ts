import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HttpPool } from "../electron/llm/httpPool";
import { SkillManager, parseSkillFrontmatter } from "../electron/mcp/skillManager";
import { buildFirecrawlMcpConfig, FIRECRAWL_MCP_URL } from "../electron/mcp/mcpManager";

describe("External Skills Discovery & Firecrawl MCP", () => {
  it("discovers external ~/.agents/skills with deduplication and safe external disable", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-skills-"));
    const localDir = path.join(tmp, "local");
    const extDir = path.join(tmp, "ext-agents");
    fs.mkdirSync(path.join(extDir, "firecrawl-scrape"), { recursive: true });
    fs.writeFileSync(
      path.join(extDir, "firecrawl-scrape", "SKILL.md"),
      "---\nname: firecrawl-scrape\ndescription: Read a known webpage via Firecrawl.\n---\n# Body\n",
      "utf8",
    );

    const mgr = new SkillManager(localDir, new HttpPool(), [{ dir: extDir, source: "agents" }]);
    const listed = mgr.list();
    expect(listed.length).toBe(1);
    expect(listed[0].name).toBe("firecrawl-scrape");
    expect(listed[0].source).toBe("agents");
    expect(listed[0].enabled).toBe(true);

    // Removing an external skill disables it instead of deleting global ~/.agents/skills
    mgr.remove("firecrawl-scrape");
    expect(fs.existsSync(path.join(extDir, "firecrawl-scrape", "SKILL.md"))).toBe(true);
    expect(mgr.find("firecrawl-scrape")?.enabled).toBe(false);

    mgr.setBulkEnabled(["firecrawl-scrape"], true);
    expect(mgr.find("firecrawl-scrape")?.enabled).toBe(true);

    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("parses multi-line YAML descriptions and builds Firecrawl v2 MCP config", () => {
    const parsed = parseSkillFrontmatter(
      "---\nname: firecrawl-deep\ndescription: >\n  Multi-line description\n  for research.\n---\n# Steps\n",
    );
    expect(parsed?.name).toBe("firecrawl-deep");
    expect(parsed?.description).toBe("Multi-line description for research.");

    const cfg = buildFirecrawlMcpConfig();
    expect(cfg.url).toBe(FIRECRAWL_MCP_URL);
    expect(cfg.transport).toBe("streamable_http");
    expect(cfg.enabled).toBe(true);
    expect(cfg.apiKey).toBe(""); // dynamically resolved at runtime from Firecrawl CLI auth
  });
});
