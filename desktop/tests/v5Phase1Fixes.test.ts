import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NativeCoreBridge, resolveKx3CoreBinary } from "../electron/harness/nativeCoreBridge";
import { computeLineHash } from "../electron/harness/toolsFiles";
import { parseFileLinkTarget, renderMarkdownWithKatex } from "../src/utils/markdownRenderer";

describe("Phase 1 correctness fixes", () => {
  it("keeps math and highlight syntax inside fenced and inline code untouched", () => {
    const html = renderMarkdownWithKatex([
      "```powershell",
      "$PATH $$ a == b == c",
      "```",
      "",
      "> ```powershell",
      "> $PATH $$ a == b == c",
      "> ```",
      "",
      "- ```powershell",
      "  $PATH $$ a == b == c",
      "  ```",
      "",
      "Inline: `$PATH $$ a == b == c`",
      "",
      "Real math: $x^2 + y^2$",
    ].join("\n"));

    expect(html).toContain("$PATH $$ a == b == c");
    expect(html.match(/\$PATH/g)?.length).toBe(4);
    expect(html).toContain("<code>$PATH $$ a == b == c</code>");
    expect(html).toContain("class=\"katex\"");
    expect(html).toContain("language-powershell");
    expect(html).toContain("data-kx-copy-code=\"true\"");
  });

  it("renders raw HTML as inert text", () => {
    const html = renderMarkdownWithKatex('<script>alert(1)</script><img src="x" onerror="alert(1)">');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror=");
  });

  it("parses a file URL line anchor into its exact path and first line", () => {
    expect(parseFileLinkTarget("file:///E:/repo/a.ts#L42-L50")).toEqual({
      localPath: "E:\\repo\\a.ts",
      line: 42,
    });
  });

  it("matches Rust hash_file output for LF and CRLF files", async () => {
    const binary = resolveKx3CoreBinary();
    expect(binary, "build:rust must produce kx3-core before this integration test").toBeTruthy();
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "kx3-phase1-hash-"));
    try {
      const bridge = new NativeCoreBridge(binary);
      for (const [name, eol] of [["lf", "\n"], ["crlf", "\r\n"]] as const) {
        const filePath = path.join(tempDir, `${name}.txt`);
        await fs.writeFile(filePath, ["alpha", "beta", ""].join(eol), "utf8");
        const result = await bridge.hashFileLines(filePath);
        expect(result.engine).toBe("rust");
        expect(result.lines.map((line) => line.hash)).toEqual(["alpha", "beta", ""].map(computeLineHash));
      }
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});
