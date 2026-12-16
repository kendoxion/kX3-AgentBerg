import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { splitStableMarkdownBlocks } from "../src/utils/markdownRenderer";
import { NativeCoreBridge } from "../electron/harness/nativeCoreBridge";
import { useWorkstationStore } from "../src/store/useWorkstationStore";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("v5 Phase 2 — streaming markdown memoization", () => {
  it("freezes completed blocks and never splits inside an open code fence", () => {
    const streaming = [
      "First completed paragraph.",
      "",
      "```ts",
      "export function alpha() {",
      "",
      "  return 42;",
    ].join("\n");

    const parts = splitStableMarkdownBlocks(streaming);
    expect(parts.stableBlocks).toEqual(["First completed paragraph."]);
    expect(parts.tailBlock).toContain("```ts");
    expect(parts.tailBlock).toContain("return 42;");
  });

  it("moves a closed code fence into stableBlocks once followed by a blank line and new text", () => {
    const streaming = [
      "# Summary",
      "",
      "```rust",
      "fn main() {}",
      "```",
      "",
      "Now explaining the next step...",
    ].join("\n");

    const parts = splitStableMarkdownBlocks(streaming);
    expect(parts.stableBlocks).toEqual([
      "# Summary",
      "```rust\nfn main() {}\n```",
    ]);
    expect(parts.tailBlock).toBe("Now explaining the next step...");
  });

  it("keeps open $$ display math blocks intact in tailBlock", () => {
    const streaming = "Intro\n\n$$\nE = mc^2\n\n+ p^2 c^2";
    const parts = splitStableMarkdownBlocks(streaming);
    expect(parts.stableBlocks).toEqual(["Intro"]);
    expect(parts.tailBlock).toContain("E = mc^2");
  });
});

describe("v5 Phase 2 — persistent Rust --stdio worker & repo_map", () => {
  it("handles concurrent stdio RPC calls and bounded repo_map", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-phase2-"));
    tempDirs.push(tmp);
    fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "demo", version: "1.0.0" }), "utf8");
    fs.mkdirSync(path.join(tmp, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, "src", "engine.ts"),
      "export class CombatEngine {\n  tick() { return 1; }\n}\nexport function computeDamage(base: number) { return base * 2; }\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(tmp, "src", "helper.rs"),
      "pub struct FastIndex;\npub fn build_map() -> usize { 7 }\n",
      "utf8",
    );

    const bridge = new NativeCoreBridge();
    try {
      const [indexRes, filesRes, mapRes] = await Promise.all([
        bridge.indexWorkspace(tmp, 100),
        bridge.searchFiles(tmp, "engine", 10),
        bridge.generateRepoMap(tmp, 20, 4000),
      ]);

      expect(indexRes.engine).toBe("rust");
      expect(indexRes.files.length).toBeGreaterThanOrEqual(3);
      expect(filesRes.some((f) => f.includes("engine.ts"))).toBe(true);
      expect(mapRes.engine).toBe("rust");
      expect(mapRes.text).toContain("CombatEngine");
      expect(mapRes.text).toContain("computeDamage");
      expect(Buffer.byteLength(mapRes.text, "utf8")).toBeLessThanOrEqual(4096);

      // Cached searchFiles hit returns matching items fast
      const cachedFiles = await bridge.searchFiles(tmp, "helper", 10);
      expect(cachedFiles.some((f) => f.includes("helper.rs"))).toBe(true);
    } finally {
      bridge.dispose();
    }
  });
});

describe("v5 Phase 2 — isolated activeStreamingChatIds reference stability", () => {
  it("preserves activeStreamingChatIds array identity across repeated token chunks", () => {
    const store = useWorkstationStore.getState();

    // First token enters streaming
    store._onStreamUpdate({
      chatId: "chat-perf-1",
      messageId: "m1",
      content: "Hello",
      reasoning: "",
      toolCalls: [],
      activeToolName: null,
      awaitingApprovalId: null,
      status: "streaming",
    });

    const idsAfterFirst = useWorkstationStore.getState().activeStreamingChatIds;
    expect(idsAfterFirst).toEqual(["chat-perf-1"]);

    // Subsequent token chunks must NOT create a new activeStreamingChatIds array reference
    store._onStreamUpdate({
      chatId: "chat-perf-1",
      messageId: "m1",
      content: "Hello world",
      reasoning: "",
      toolCalls: [],
      activeToolName: null,
      awaitingApprovalId: null,
      status: "streaming",
    });
    store._onStreamUpdate({
      chatId: "chat-perf-1",
      messageId: "m1",
      content: "Hello world!!!",
      reasoning: "",
      toolCalls: [],
      activeToolName: null,
      awaitingApprovalId: null,
      status: "streaming",
    });

    const idsAfterMore = useWorkstationStore.getState().activeStreamingChatIds;
    expect(idsAfterMore).toBe(idsAfterFirst);
    expect(useWorkstationStore.getState().streamingDrafts["chat-perf-1"]?.content).toBe("Hello world!!!");

    // Cleanup via error status (avoids calling window.kx3.settings.get in node test env)
    store._onStreamUpdate({
      chatId: "chat-perf-1",
      messageId: "m1",
      content: "Hello world!!!",
      reasoning: "",
      toolCalls: [],
      activeToolName: null,
      awaitingApprovalId: null,
      status: "error",
      errorText: "Cancelled",
    });

    expect(useWorkstationStore.getState().activeStreamingChatIds).toEqual([]);
    expect(useWorkstationStore.getState().streamingDrafts["chat-perf-1"]).toBeUndefined();
  });
});
