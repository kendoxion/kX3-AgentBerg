import fs from "node:fs";
import path from "node:path";
import type { RevisionStore } from "../db/revisionStore";
import { type AgentTool, resolveSafePath } from "./toolRegistry";

const MAX_READ_BYTES = 1024 * 1024;

export function createFileTools(revisions: RevisionStore): AgentTool[] {
  const listFiles: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "list_files",
      description: "Lists files and folders inside the project workspace or a subdirectory.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Directory path (relative to workspace or absolute)" },
          max_entries: { type: "integer", description: "Maximum entries to return (default 100)" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, args.path as string | undefined, allowAll);
      if (!fs.existsSync(target)) return { output: `Directory not found: ${target}`, isError: true };
      const limit = Math.max(1, Math.min(500, Number(args.max_entries ?? 100)));
      const entries = fs.readdirSync(target, { withFileTypes: true }).sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      const lines = entries.slice(0, limit).map((e) => {
        const full = path.join(target, e.name);
        if (e.isDirectory()) return `[DIR]  ${e.name}/`;
        const size = fs.statSync(full).size;
        return `[FILE] ${e.name} (${size} B)`;
      });
      if (entries.length > limit) lines.push(`… +${entries.length - limit} more entries`);
      return { output: `Listing ${target}:\n${lines.join("\n") || "(empty directory)"}` };
    },
  };

  const readFile: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "read_file",
      description: "Reads a text file with line numbers and optional start_line / end_line pagination.",
      parameters: {
        type: "object",
        required: ["path"],
        properties: {
          path: { type: "string", description: "File path relative to workspace or absolute" },
          start_line: { type: "integer", description: "1-based start line (default 1)" },
          end_line: { type: "integer", description: "1-based inclusive end line (default start_line + 300)" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, String(args.path ?? ""), allowAll);
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        return { output: `File not found: ${target}`, isError: true };
      }
      const stat = fs.statSync(target);
      if (stat.size > MAX_READ_BYTES) {
        return { output: `File is too large (${stat.size} bytes; max ${MAX_READ_BYTES}). Use grep_files or run_command.`, isError: true };
      }
      const raw = fs.readFileSync(target, "utf8");
      const allLines = raw.split(/\r?\n/);
      const start = Math.max(1, Number(args.start_line ?? 1));
      const end = Math.min(allLines.length, Number(args.end_line ?? start + 299));
      const numbered = [];
      for (let i = start; i <= end; i++) {
        numbered.push(`${String(i).padStart(4, " ")} | ${allLines[i - 1]}`);
      }
      return { output: `File: ${target} (lines ${start}-${end} of ${allLines.length})\n${numbered.join("\n")}` };
    },
  };

  const writeFile: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "write_file",
      description: "Creates, overwrites, or appends to a text file and records a reversible revision snapshot.",
      parameters: {
        type: "object",
        required: ["path", "content"],
        properties: {
          path: { type: "string", description: "Target file path" },
          content: { type: "string", description: "Text content to write" },
          append: { type: "boolean", description: "Append instead of overwrite (default false)" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, String(args.path ?? ""), allowAll);
      const append = Boolean(args.append);
      const content = String(args.content ?? "");

      const beforeBytes = fs.existsSync(target) ? fs.readFileSync(target) : null;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const afterBytes =
        append && beforeBytes ? Buffer.concat([beforeBytes, Buffer.from(content, "utf8")]) : Buffer.from(content, "utf8");
      fs.writeFileSync(target, afterBytes);

      const rev = revisions.recordChange({
        chatId: ctx.chatId,
        toolCallId: ctx.toolCallId,
        filePath: target,
        beforeBytes,
        afterBytes,
      });

      return {
        output: `Wrote ${target} (${rev.operation}, +${rev.added}/-${rev.removed} lines, revision ${rev.id.slice(0, 8)}).`,
      };
    },
  };

  const editFile: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "edit_file",
      description: "Replaces an exact target substring in a file and records a reversible revision snapshot.",
      parameters: {
        type: "object",
        required: ["path", "old_text", "new_text"],
        properties: {
          path: { type: "string", description: "Target file path" },
          old_text: { type: "string", description: "Exact existing text to replace" },
          new_text: { type: "string", description: "Replacement text" },
          replace_all: { type: "boolean", description: "Replace all occurrences (default false)" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, String(args.path ?? ""), allowAll);
      if (!fs.existsSync(target)) return { output: `File not found: ${target}`, isError: true };
      const oldText = String(args.old_text ?? "");
      const newText = String(args.new_text ?? "");
      if (!oldText) return { output: "old_text cannot be empty", isError: true };

      const beforeBytes = fs.readFileSync(target);
      const beforeText = beforeBytes.toString("utf8");
      if (!beforeText.includes(oldText)) {
        return { output: `old_text not found in ${target}. Read the file first to verify exact whitespace.`, isError: true };
      }

      const replaceAll = Boolean(args.replace_all);
      const afterText = replaceAll ? beforeText.split(oldText).join(newText) : beforeText.replace(oldText, newText);
      const afterBytes = Buffer.from(afterText, "utf8");
      fs.writeFileSync(target, afterBytes);

      const rev = revisions.recordChange({
        chatId: ctx.chatId,
        toolCallId: ctx.toolCallId,
        filePath: target,
        beforeBytes,
        afterBytes,
      });
      return { output: `Edited ${target} (+${rev.added}/-${rev.removed} lines, revision ${rev.id.slice(0, 8)}).` };
    },
  };

  const sendFiles: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "send_files",
      description: "Shares workspace files or images as clickable links/previews in the chat.",
      parameters: {
        type: "object",
        required: ["paths"],
        properties: {
          paths: { type: "array", items: { type: "string" }, description: "File paths to present to the user" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const rawPaths = Array.isArray(args.paths) ? (args.paths as string[]) : [];
      const links: string[] = [];
      for (const p of rawPaths) {
        const resolved = resolveSafePath(ctx.workspaceRoot, p, allowAll);
        if (fs.existsSync(resolved)) {
          const url = "file:///" + resolved.replace(/\\/g, "/").replace(/ /g, "%20");
          links.push(`[${path.basename(resolved)}](${url})`);
        }
      }
      return { output: links.length > 0 ? `Shared files:\n${links.join("\n")}` : "No existing files found." };
    },
  };

  return [listFiles, readFile, writeFile, editFile, sendFiles];
}
