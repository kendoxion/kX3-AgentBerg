import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { RevisionStore } from "../db/revisionStore";
import type { SshManager } from "../ssh/sshManager";
import { type AgentTool, resolveSafePath } from "./toolRegistry";

const MAX_READ_BYTES = 1024 * 1024;

export interface FileToolsHooks {
  onFileModified?: (filePath: string, workspaceRoot: string, harnessMode: string) => Promise<string | null>;
  ssh?: SshManager;
}

export function parseSshWorkspaceUri(uri: string): { serverId: string; remoteRoot: string } | null {
  if (!uri.startsWith("ssh://")) return null;
  const rest = uri.slice("ssh://".length);
  const slash = rest.indexOf("/");
  if (slash < 0) return { serverId: rest, remoteRoot: "/" };
  return { serverId: rest.slice(0, slash), remoteRoot: rest.slice(slash) || "/" };
}

function joinRemotePath(root: string, relOrAbs?: string): string {
  const p = (relOrAbs ?? "").trim();
  if (!p) return root;
  if (p.startsWith("/")) return p;
  return root.endsWith("/") ? `${root}${p}` : `${root}/${p}`;
}

/**
 * Computes a deterministic 4-hex-char content anchor hash for a single line (Oh My Pi pattern).
 * Normalized against trailing CR so Windows CRLF and Unix LF match identically.
 */
export function computeLineHash(line: string): string {
  const normalized = line.replace(/\r+$/, "");
  return crypto.createHash("sha256").update(normalized, "utf8").digest("hex").slice(0, 4);
}

export interface HashPatchOperation {
  start_line: number;
  start_hash: string;
  end_line?: number;
  end_hash?: string;
  new_text: string;
}

export interface HashPatchResult {
  ok: boolean;
  content?: string;
  appliedCount?: number;
  error?: string;
}

/**
 * Applies hash-anchored edits to text lines with automatic +/-15 line unique relocation
 * when surrounding lines shifted due to concurrent edits.
 */
export function applyHashPatches(originalText: string, edits: HashPatchOperation[]): HashPatchResult {
  if (edits.length === 0) return { ok: false, error: "edits array must not be empty" };
  const eol = originalText.includes("\r\n") ? "\r\n" : "\n";
  const lines = originalText.split(/\r?\n/);

  interface ResolvedRange {
    startIdx: number;
    endIdx: number;
    newLines: string[];
  }

  const resolved: ResolvedRange[] = [];

  for (let ei = 0; ei < edits.length; ei++) {
    const ed = edits[ei];
    const startLine = Math.floor(Number(ed.start_line));
    const endLine = ed.end_line != null ? Math.floor(Number(ed.end_line)) : startLine;
    const startHash = String(ed.start_hash ?? "").trim().toLowerCase();
    const endHash = String(ed.end_hash ?? startHash).trim().toLowerCase();

    if (!Number.isFinite(startLine) || startLine < 1 || endLine < startLine) {
      return { ok: false, error: `Edit #${ei + 1}: invalid line range ${startLine}-${endLine}` };
    }
    if (!startHash) {
      return { ok: false, error: `Edit #${ei + 1}: start_hash is required` };
    }

    const span = endLine - startLine;
    const exactStart = startLine - 1;
    const exactEnd = endLine - 1;

    let matchStart = -1;
    if (
      exactStart >= 0 &&
      exactEnd < lines.length &&
      computeLineHash(lines[exactStart]) === startHash &&
      computeLineHash(lines[exactEnd]) === endHash
    ) {
      matchStart = exactStart;
    } else {
      // Fuzzy relocation within +/-15 lines if unique match exists
      const minCand = Math.max(0, exactStart - 15);
      const maxCand = Math.min(lines.length - 1 - span, exactStart + 15);
      const candidates: number[] = [];
      for (let c = minCand; c <= maxCand; c++) {
        if (computeLineHash(lines[c]) === startHash && computeLineHash(lines[c + span]) === endHash) {
          candidates.push(c);
        }
      }
      if (candidates.length === 1) {
        matchStart = candidates[0];
      } else {
        const previewStart = Math.max(0, exactStart - 2);
        const previewEnd = Math.min(lines.length - 1, exactEnd + 2);
        const snippet: string[] = [];
        for (let i = previewStart; i <= previewEnd; i++) {
          snippet.push(`${String(i + 1).padStart(4, " ")}#${computeLineHash(lines[i])} | ${lines[i]}`);
        }
        return {
          ok: false,
          error:
            `Edit #${ei + 1} hash mismatch at lines ${startLine}-${endLine} ` +
            `(expected #${startHash}..#${endHash}; ${candidates.length > 1 ? "ambiguous drift" : "no nearby match"}).\n` +
            `Fresh lines around target:\n${snippet.join("\n")}`,
        };
      }
    }

    const newLines = ed.new_text === "" ? [] : String(ed.new_text).split(/\r?\n/);
    resolved.push({ startIdx: matchStart, endIdx: matchStart + span, newLines });
  }

  // Sort bottom-up and verify non-overlapping ranges
  resolved.sort((a, b) => b.startIdx - a.startIdx);
  for (let i = 1; i < resolved.length; i++) {
    if (resolved[i].endIdx >= resolved[i - 1].startIdx) {
      return { ok: false, error: "Overlapping hash_patch_file ranges are not allowed in a single call" };
    }
  }

  const outLines = [...lines];
  for (const r of resolved) {
    outLines.splice(r.startIdx, r.endIdx - r.startIdx + 1, ...r.newLines);
  }

  return { ok: true, content: outLines.join(eol), appliedCount: resolved.length };
}

export function createFileTools(revisions: RevisionStore, hooks?: FileToolsHooks): AgentTool[] {
  const maybeAppendLspNote = async (
    baseOutput: string,
    filePath: string,
    workspaceRoot: string,
    harnessMode: string,
  ): Promise<string> => {
    if (!hooks?.onFileModified) return baseOutput;
    if (harnessMode !== "build" && harnessMode !== "ultra_codex") return baseOutput;
    try {
      const note = await hooks.onFileModified(filePath, workspaceRoot, harnessMode);
      if (note && note.trim()) {
        return `${baseOutput}\n\n[LSP Diagnostics]\n${note.trim()}`;
      }
    } catch {
      // LSP diagnostic enrichment must never fail a file edit
    }
    return baseOutput;
  };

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
      const sshWs = parseSshWorkspaceUri(ctx.workspaceRoot);
      if (sshWs && hooks?.ssh) {
        const remoteDir = joinRemotePath(sshWs.remoteRoot, args.path as string | undefined);
        const { resolvedPath, entries } = await hooks.ssh.sftpListDir(sshWs.serverId, remoteDir);
        const limit = Math.max(1, Math.min(500, Number(args.max_entries ?? 100)));
        const lines = entries.slice(0, limit).map((e) => (e.isDir ? `[DIR]  ${e.name}/` : `[FILE] ${e.name} (${e.size} B)`));
        return { output: `Remote SSH Listing ${sshWs.serverId}:${resolvedPath}:\n${lines.join("\n") || "(empty)"}` };
      }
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
      description:
        "Reads a text file with line numbers, 4-char content anchor hashes (e.g. '  42#a9f1 | ...') for hash_patch_file, and optional start_line / end_line pagination.",
      parameters: {
        type: "object",
        required: ["path"],
        properties: {
          path: { type: "string", description: "File path relative to workspace or absolute" },
          start_line: { type: "integer", description: "1-based start line (default 1)" },
          end_line: { type: "integer", description: "1-based inclusive end line (default start_line + 300)" },
          hashes: { type: "boolean", description: "Include 4-char line content hashes (default true)" },
        },
      },
    },
    async execute(args, ctx) {
      const sshWs = parseSshWorkspaceUri(ctx.workspaceRoot);
      if (sshWs && hooks?.ssh) {
        const remotePath = joinRemotePath(sshWs.remoteRoot, String(args.path ?? ""));
        const { content, hashedContent } = await hooks.ssh.sftpReadFile(sshWs.serverId, remotePath, args.hashes !== false);
        const body = args.hashes !== false && hashedContent ? hashedContent : content;
        const lines = body.split(/\r?\n/);
        const start = Math.max(1, Number(args.start_line ?? 1));
        const end = Math.min(lines.length, Number(args.end_line ?? start + 299));
        return { output: `Remote SSH File: ${sshWs.serverId}:${remotePath} (lines ${start}-${end} of ${lines.length})\n${lines.slice(start - 1, end).join("\n")}` };
      }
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
      const withHashes = args.hashes !== false;
      const numbered: string[] = [];
      for (let i = start; i <= end; i++) {
        const line = allLines[i - 1];
        if (withHashes) {
          numbered.push(`${String(i).padStart(4, " ")}#${computeLineHash(line)} | ${line}`);
        } else {
          numbered.push(`${String(i).padStart(4, " ")} | ${line}`);
        }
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
      const sshWs = parseSshWorkspaceUri(ctx.workspaceRoot);
      if (sshWs && hooks?.ssh) {
        const remotePath = joinRemotePath(sshWs.remoteRoot, String(args.path ?? ""));
        const content = String(args.content ?? "");
        await hooks.ssh.sftpWriteFile(sshWs.serverId, remotePath, content);
        return { output: `Wrote remote SSH file ${sshWs.serverId}:${remotePath} (${Buffer.byteLength(content, "utf8")} bytes).` };
      }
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

      const baseOut = `Wrote ${target} (${rev.operation}, +${rev.added}/-${rev.removed} lines, revision ${rev.id.slice(0, 8)}).`;
      return { output: await maybeAppendLspNote(baseOut, target, ctx.workspaceRoot, ctx.harnessMode) };
    },
  };

  const editFile: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "edit_file",
      description:
        "Replaces an exact target substring (or hash-anchored line range when start_line + start_hash are given) in a file and records a reversible revision snapshot.",
      parameters: {
        type: "object",
        required: ["path"],
        properties: {
          path: { type: "string", description: "Target file path" },
          old_text: { type: "string", description: "Exact existing text to replace" },
          new_text: { type: "string", description: "Replacement text" },
          replace_all: { type: "boolean", description: "Replace all occurrences (default false)" },
          start_line: { type: "integer", description: "Optional 1-based start line for hash-anchored replacement" },
          start_hash: { type: "string", description: "Optional 4-char start line hash from read_file" },
          end_line: { type: "integer", description: "Optional 1-based inclusive end line" },
          end_hash: { type: "string", description: "Optional 4-char end line hash from read_file" },
        },
      },
    },
    async execute(args, ctx) {
      const sshWs = parseSshWorkspaceUri(ctx.workspaceRoot);
      if (sshWs && hooks?.ssh) {
        const remotePath = joinRemotePath(sshWs.remoteRoot, String(args.path ?? ""));
        const { content: beforeText } = await hooks.ssh.sftpReadFile(sshWs.serverId, remotePath, false);
        let afterText: string;
        if (args.start_line != null && args.start_hash) {
          const r = applyHashPatches(beforeText, [
            {
              start_line: Number(args.start_line),
              start_hash: String(args.start_hash),
              end_line: args.end_line != null ? Number(args.end_line) : undefined,
              end_hash: args.end_hash ? String(args.end_hash) : undefined,
              new_text: String(args.new_text ?? ""),
            },
          ]);
          if (!r.ok || r.content == null) return { output: r.error ?? "Remote hash edit failed", isError: true };
          afterText = r.content;
        } else {
          const oldText = String(args.old_text ?? "");
          const newText = String(args.new_text ?? "");
          if (!oldText || !beforeText.includes(oldText)) {
            return { output: `old_text not found in remote file ${remotePath}`, isError: true };
          }
          afterText = args.replace_all ? beforeText.split(oldText).join(newText) : beforeText.replace(oldText, newText);
        }
        await hooks.ssh.sftpWriteFile(sshWs.serverId, remotePath, afterText);
        return { output: `Edited remote SSH file ${sshWs.serverId}:${remotePath}.` };
      }
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, String(args.path ?? ""), allowAll);
      if (!fs.existsSync(target)) return { output: `File not found: ${target}`, isError: true };

      const beforeBytes = fs.readFileSync(target);
      const beforeText = beforeBytes.toString("utf8");
      let afterText: string;

      if (args.start_line != null && args.start_hash) {
        const res = applyHashPatches(beforeText, [
          {
            start_line: Number(args.start_line),
            start_hash: String(args.start_hash),
            end_line: args.end_line != null ? Number(args.end_line) : undefined,
            end_hash: args.end_hash ? String(args.end_hash) : undefined,
            new_text: String(args.new_text ?? ""),
          },
        ]);
        if (!res.ok || res.content == null) return { output: res.error ?? "Hash edit failed", isError: true };
        afterText = res.content;
      } else {
        const oldText = String(args.old_text ?? "");
        const newText = String(args.new_text ?? "");
        if (!oldText) return { output: "old_text (or start_line + start_hash) is required", isError: true };
        if (!beforeText.includes(oldText)) {
          return { output: `old_text not found in ${target}. Read the file first to verify exact whitespace or line hashes.`, isError: true };
        }
        const replaceAll = Boolean(args.replace_all);
        afterText = replaceAll ? beforeText.split(oldText).join(newText) : beforeText.replace(oldText, newText);
      }

      const afterBytes = Buffer.from(afterText, "utf8");
      fs.writeFileSync(target, afterBytes);

      const rev = revisions.recordChange({
        chatId: ctx.chatId,
        toolCallId: ctx.toolCallId,
        filePath: target,
        beforeBytes,
        afterBytes,
      });
      const baseOut = `Edited ${target} (+${rev.added}/-${rev.removed} lines, revision ${rev.id.slice(0, 8)}).`;
      return { output: await maybeAppendLspNote(baseOut, target, ctx.workspaceRoot, ctx.harnessMode) };
    },
  };

  const hashPatchFile: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "hash_patch_file",
      description:
        "Applies one or more collision-safe, hash-anchored line range edits to a file using 4-char hashes from read_file. Auto-relocates unique +/-15 line drift and saves an atomic revision snapshot.",
      parameters: {
        type: "object",
        required: ["path", "edits"],
        properties: {
          path: { type: "string", description: "Target file path" },
          edits: {
            type: "array",
            description: "Non-overlapping list of hash-anchored edits",
            items: {
              type: "object",
              required: ["start_line", "start_hash", "new_text"],
              properties: {
                start_line: { type: "integer" },
                start_hash: { type: "string" },
                end_line: { type: "integer" },
                end_hash: { type: "string" },
                new_text: { type: "string" },
              },
            },
          },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, String(args.path ?? ""), allowAll);
      if (!fs.existsSync(target)) return { output: `File not found: ${target}`, isError: true };
      const edits = Array.isArray(args.edits) ? (args.edits as HashPatchOperation[]) : [];
      const beforeBytes = fs.readFileSync(target);
      const res = applyHashPatches(beforeBytes.toString("utf8"), edits);
      if (!res.ok || res.content == null) {
        return { output: res.error ?? "hash_patch_file failed", isError: true };
      }
      const afterBytes = Buffer.from(res.content, "utf8");
      fs.writeFileSync(target, afterBytes);
      const rev = revisions.recordChange({
        chatId: ctx.chatId,
        toolCallId: ctx.toolCallId,
        filePath: target,
        beforeBytes,
        afterBytes,
      });
      const baseOut = `Hash-patched ${target} (${res.appliedCount} hunk(s), +${rev.added}/-${rev.removed} lines, revision ${rev.id.slice(0, 8)}).`;
      return { output: await maybeAppendLspNote(baseOut, target, ctx.workspaceRoot, ctx.harnessMode) };
    },
  };

  const multiEditFiles: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "multi_edit_files",
      description:
        "Atomically edits multiple files in a single transaction (supports exact old_text/new_text, hash_edits, or full content write). If ANY file check fails, ZERO files are modified.",
      parameters: {
        type: "object",
        required: ["changes"],
        properties: {
          changes: {
            type: "array",
            items: {
              type: "object",
              required: ["path"],
              properties: {
                path: { type: "string" },
                old_text: { type: "string" },
                new_text: { type: "string" },
                replace_all: { type: "boolean" },
                content: { type: "string" },
                hash_edits: { type: "array", items: { type: "object" } },
              },
            },
          },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const changes = Array.isArray(args.changes) ? (args.changes as Array<Record<string, unknown>>) : [];
      if (changes.length === 0) return { output: "changes array must not be empty", isError: true };

      interface StagedWrite {
        target: string;
        beforeBytes: Buffer | null;
        afterBytes: Buffer;
      }

      // Phase 1: Validate & stage all writes in memory before touching disk
      const staged: StagedWrite[] = [];
      const stagedByPath = new Map<string, Buffer>();

      for (let i = 0; i < changes.length; i++) {
        const ch = changes[i];
        const target = resolveSafePath(ctx.workspaceRoot, String(ch.path ?? ""), allowAll);
        const existingBytes =
          stagedByPath.get(target) ?? (fs.existsSync(target) ? fs.readFileSync(target) : null);

        let nextText: string;
        if (typeof ch.content === "string") {
          nextText = ch.content;
        } else if (Array.isArray(ch.hash_edits)) {
          if (!existingBytes) {
            return { output: `Transaction aborted at change #${i + 1}: file not found (${target})`, isError: true };
          }
          const r = applyHashPatches(existingBytes.toString("utf8"), ch.hash_edits as HashPatchOperation[]);
          if (!r.ok || r.content == null) {
            return { output: `Transaction aborted at change #${i + 1} (${target}): ${r.error}`, isError: true };
          }
          nextText = r.content;
        } else {
          if (!existingBytes) {
            return { output: `Transaction aborted at change #${i + 1}: file not found (${target})`, isError: true };
          }
          const oldText = String(ch.old_text ?? "");
          const newText = String(ch.new_text ?? "");
          const beforeText = existingBytes.toString("utf8");
          if (!oldText || !beforeText.includes(oldText)) {
            return { output: `Transaction aborted at change #${i + 1} (${target}): old_text not found`, isError: true };
          }
          nextText = ch.replace_all ? beforeText.split(oldText).join(newText) : beforeText.replace(oldText, newText);
        }

        const afterBytes = Buffer.from(nextText, "utf8");
        stagedByPath.set(target, afterBytes);
        staged.push({
          target,
          beforeBytes: fs.existsSync(target) ? fs.readFileSync(target) : null,
          afterBytes,
        });
      }

      // Phase 2: Commit staged writes with automatic rollback on unexpected IO error
      const committed: StagedWrite[] = [];
      const summaries: string[] = [];
      try {
        for (const item of staged) {
          fs.mkdirSync(path.dirname(item.target), { recursive: true });
          fs.writeFileSync(item.target, item.afterBytes);
          committed.push(item);
          const rev = revisions.recordChange({
            chatId: ctx.chatId,
            toolCallId: ctx.toolCallId,
            filePath: item.target,
            beforeBytes: item.beforeBytes,
            afterBytes: item.afterBytes,
          });
          summaries.push(`- ${item.target} (+${rev.added}/-${rev.removed}, rev ${rev.id.slice(0, 8)})`);
        }
      } catch (err) {
        // Rollback already-written files in reverse order
        for (const done of committed.reverse()) {
          try {
            if (done.beforeBytes === null) {
              if (fs.existsSync(done.target)) fs.unlinkSync(done.target);
            } else {
              fs.writeFileSync(done.target, done.beforeBytes);
            }
          } catch {
            // best-effort rollback
          }
        }
        return {
          output: `multi_edit_files failed and rolled back cleanly: ${err instanceof Error ? err.message : String(err)}`,
          isError: true,
        };
      }

      let out = `Atomically updated ${staged.length} file(s):\n${summaries.join("\n")}`;
      if (staged.length > 0) {
        out = await maybeAppendLspNote(out, staged[staged.length - 1].target, ctx.workspaceRoot, ctx.harnessMode);
      }
      return { output: out };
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

  return [listFiles, readFile, writeFile, editFile, hashPatchFile, multiEditFiles, sendFiles];
}
