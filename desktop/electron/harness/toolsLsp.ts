import { fileURLToPath } from "node:url";
import type { LspDiagnostic, LspManager } from "./lspManager";
import { type AgentTool, resolveSafePath } from "./toolRegistry";

function formatDiagnostics(diags: LspDiagnostic[]): string {
  if (diags.length === 0) return "No LSP diagnostics (0 errors/warnings).";
  return diags
    .slice(0, 60)
    .map((d) => `[${d.severity.toUpperCase()}] ${d.file}:${d.line}:${d.character} — ${d.message}${d.code ? ` (${d.code})` : ""}`)
    .join("\n");
}

function formatLocations(raw: unknown): string {
  if (!raw) return "No locations found (or no LSP server installed for this file type).";
  const items = Array.isArray(raw) ? raw : [raw];
  const lines: string[] = [];
  for (const item of items.slice(0, 40)) {
    const loc = item as { uri?: string; targetUri?: string; range?: { start?: { line?: number; character?: number } }; targetRange?: { start?: { line?: number; character?: number } } };
    const uri = loc.uri ?? loc.targetUri;
    const range = loc.range ?? loc.targetRange;
    if (!uri) continue;
    let fp = uri;
    try { fp = fileURLToPath(uri); } catch { /* keep uri */ }
    const line = (range?.start?.line ?? 0) + 1;
    const col = (range?.start?.character ?? 0) + 1;
    lines.push(`${fp}:${line}:${col}`);
  }
  return lines.length > 0 ? lines.join("\n") : "No locations found.";
}

export function createLspTools(lsp: LspManager): AgentTool[] {
  const lspDiagnostics: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "lsp_diagnostics",
      description: "Returns live compiler/type diagnostics from the workspace Language Server (TypeScript, Rust, Python, Go, C++, Lua).",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Optional file path to check (omit for all cached workspace diagnostics)" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      if (args.path) {
        const target = resolveSafePath(ctx.workspaceRoot, String(args.path), allowAll);
        const res = await lsp.notifyAndGetDiagnostics(ctx.workspaceRoot, target, 550);
        if (!res.available) {
          return { output: `No Language Server binary found on PATH for ${target}. Run compiler/typecheck command instead.` };
        }
        return { output: `LSP (${res.serverId}) diagnostics for ${target}:\n${formatDiagnostics(res.diagnostics)}` };
      }
      const all = await lsp.getAllCachedDiagnostics(ctx.workspaceRoot);
      return { output: formatDiagnostics(all) };
    },
  };

  const lspDefinition: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "lsp_definition",
      description: "Go to symbol definition at file:line:character via active Language Server.",
      parameters: {
        type: "object",
        required: ["path", "line", "character"],
        properties: {
          path: { type: "string" },
          line: { type: "integer", description: "1-based line number" },
          character: { type: "integer", description: "1-based column number" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, String(args.path ?? ""), allowAll);
      const res = await lsp.definition(ctx.workspaceRoot, target, Number(args.line ?? 1), Number(args.character ?? 1));
      return { output: formatLocations(res) };
    },
  };

  const lspReferences: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "lsp_references",
      description: "Find all workspace references to the symbol at file:line:character via active Language Server.",
      parameters: {
        type: "object",
        required: ["path", "line", "character"],
        properties: {
          path: { type: "string" },
          line: { type: "integer" },
          character: { type: "integer" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, String(args.path ?? ""), allowAll);
      const res = await lsp.references(ctx.workspaceRoot, target, Number(args.line ?? 1), Number(args.character ?? 1));
      return { output: formatLocations(res) };
    },
  };

  const lspHover: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "lsp_hover",
      description: "Returns inferred type signature and hover documentation at file:line:character via Language Server.",
      parameters: {
        type: "object",
        required: ["path", "line", "character"],
        properties: {
          path: { type: "string" },
          line: { type: "integer" },
          character: { type: "integer" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, String(args.path ?? ""), allowAll);
      const res = (await lsp.hover(ctx.workspaceRoot, target, Number(args.line ?? 1), Number(args.character ?? 1))) as
        | { contents?: unknown }
        | null;
      if (!res?.contents) return { output: "No hover information available." };
      const c = res.contents;
      if (typeof c === "string") return { output: c };
      if (typeof c === "object" && c && "value" in c) return { output: String((c as { value: unknown }).value) };
      return { output: JSON.stringify(c).slice(0, 4000) };
    },
  };

  const lspSymbols: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "lsp_symbols",
      description: "Lists document symbols in a file or searches workspace symbols by query via Language Server.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "File path for document symbols (omit for workspace symbol search)" },
          query: { type: "string", description: "Symbol query string when searching workspace symbols" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = args.path ? resolveSafePath(ctx.workspaceRoot, String(args.path), allowAll) : undefined;
      const res = await lsp.symbols(ctx.workspaceRoot, target, String(args.query ?? ""));
      if (!Array.isArray(res) || res.length === 0) {
        return { output: "No symbols returned (LSP server may not be running or installed)." };
      }
      const lines = (res as Array<Record<string, unknown>>).slice(0, 80).map((s) => {
        const name = String(s.name ?? "");
        const range = (s.range ?? (s.location as Record<string, unknown> | undefined)?.range) as
          | { start?: { line?: number } }
          | undefined;
        const line = range?.start?.line != null ? `:${range.start.line + 1}` : "";
        return `- ${name}${line}`;
      });
      return { output: lines.join("\n") };
    },
  };

  return [lspDiagnostics, lspDefinition, lspReferences, lspHover, lspSymbols];
}
