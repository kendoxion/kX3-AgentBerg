import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { openKx3Database } from "../electron/db/database";
import { ChatStore } from "../electron/db/chatStore";
import { RevisionStore } from "../electron/db/revisionStore";
import { createDefaultSettings } from "../electron/db/settingsStore";
import { createHarnessTools } from "../electron/harness/toolsHarness";
import { HttpPool } from "../electron/llm/httpPool";
import { SkillManager } from "../electron/mcp/skillManager";

const tmpDirs: string[] = [];
function makeTmpDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-test-"));
  tmpDirs.push(d);
  return d;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

describe("SQLite WAL + FTS5 + Revisions Undo/Redo + Windows-Safe Harness", () => {
  it("supports FTS5 search, project folders, and atomic revision Undo/Redo with conflict check", () => {
    const dir = makeTmpDir();
    const kx3db = openKx3Database(path.join(dir, "test.db"));
    const chats = new ChatStore(kx3db.db);
    const revisions = new RevisionStore(kx3db.db, path.join(dir, "blobs"));

    const folder = chats.createFolder({ name: "MyApp", workspacePath: dir, gitBranch: "main" });
    const chat = chats.createChat({ title: "Refactor Plan", folderId: folder.id });
    chats.appendMessage({
      chatId: chat.id,
      role: "USER",
      content: "Implement quantum flux capacitor in Rust",
      reasoning: null,
      status: "COMPLETE",
      errorText: null,
      modelId: null,
      toolCallsJson: null,
      toolCallId: null,
      attachmentsJson: null,
      finishedAt: Date.now(),
      promptTokens: null,
      completionTokens: null,
      cachedTokens: null,
      contextNote: null,
      reasoningTraceJson: null,
      costUsd: null,
    });

    const hits = chats.searchMessages("capacitor");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].chatId).toBe(chat.id);

    // Record a modification & verify Undo / Redo + CHANGED_SINCE guard
    const targetFile = path.join(dir, "hello.ts");
    fs.writeFileSync(targetFile, "export const v = 1;\n", "utf8");
    const before = fs.readFileSync(targetFile);
    fs.writeFileSync(targetFile, "export const v = 2;\nexport const w = 3;\n", "utf8");
    const after = fs.readFileSync(targetFile);

    const rev = revisions.recordChange({
      chatId: chat.id,
      toolCallId: "tc1",
      filePath: targetFile,
      beforeBytes: before,
      afterBytes: after,
    });
    expect(rev.added).toBeGreaterThanOrEqual(2);

    // External edit triggers CHANGED_SINCE protection
    fs.writeFileSync(targetFile, "export const v = 999;\n", "utf8");
    const blocked = revisions.rollback([rev.id], "undo", false);
    expect(blocked[0].status).toBe("skipped_changed_since");

    // Force undo restores original
    const forced = revisions.rollback([rev.id], "undo", true);
    expect(forced[0].status).toBe("done");
    expect(fs.readFileSync(targetFile, "utf8")).toBe("export const v = 1;\n");

    // Redo restores modified version
    const redone = revisions.rollback([rev.id], "redo", false);
    expect(redone[0].status).toBe("done");
    expect(fs.readFileSync(targetFile, "utf8")).toContain("v = 2");

    kx3db.close();
  });

  it("blocks zip path traversal in SkillManager and runs Windows-safe index_project / grep_files / progress_tracker", async () => {
    const dir = makeTmpDir();
    const skills = new SkillManager(path.join(dir, "skills"), new HttpPool());

    const evilZip = zipSync({
      "../escape.txt": strToU8("pwned"),
      "safe-skill/SKILL.md": strToU8('---\nname: safe-skill\ndescription: "Clean skill"\n---\n\nDo safe work.\n'),
    });
    const count = skills.installFromZipBytes(evilZip, false);
    expect(count).toBe(1);
    expect(fs.existsSync(path.join(dir, "escape.txt"))).toBe(false);
    expect(skills.find("safe-skill")?.description).toBe("Clean skill");

    // Test harness tools on Windows paths
    const proj = path.join(dir, "sample-proj");
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, "app.ts"), "export class InvokerEngine {\n  castSpell() { return 42; }\n}\n", "utf8");

    const tools = createHarnessTools(skills, null);
    const ctx = { chatId: "c1", toolCallId: "t1", workspaceRoot: proj, harnessMode: "build" as const, settings: createDefaultSettings() };

    const idxRes = await tools.find((t) => t.spec.name === "index_project")!.execute({}, ctx);
    expect(idxRes.output).toContain("class InvokerEngine");
    expect(fs.existsSync(path.join(proj, ".kx3-index.json"))).toBe(true);

    const grepRes = await tools.find((t) => t.spec.name === "grep_files")!.execute({ pattern: "castSpell" }, ctx);
    expect(grepRes.output).toContain("app.ts:2");

    const progTool = tools.find((t) => t.spec.name === "progress_tracker")!;
    await progTool.execute({ action: "init", goal: "Ship Desktop", steps: ["Step A", "Step B"] }, ctx);
    await progTool.execute({ action: "update_step", step_number: 1, status: "done", note: "Verified" }, ctx);
    const progRead = await progTool.execute({ action: "read" }, ctx);
    expect(progRead.output).toContain("1. - [x] Step A");
    expect(progRead.output).toContain("Verified");
  });
});
