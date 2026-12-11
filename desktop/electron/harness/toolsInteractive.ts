import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AskUserRequest, AskUserResponse } from "../../shared/types/harness";
import type { ChatStore } from "../db/chatStore";
import type { MemoryStore } from "../db/memoryStore";
import { type AgentTool, resolveSafePath } from "./toolRegistry";

export interface InteractiveToolsDeps {
  chats: ChatStore;
  memories: MemoryStore;
  askUser: (req: AskUserRequest) => Promise<AskUserResponse>;
}

export function createInteractiveTools(deps: InteractiveToolsDeps): AgentTool[] {
  const showUi: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    endsTurn: true,
    spec: {
      name: "show_ui",
      description: "Shows quick-reply suggestion chips and/or action buttons below your answer.",
      parameters: {
        type: "object",
        properties: {
          suggestions: { type: "array", items: { type: "string" } },
          buttons: {
            type: "array",
            items: {
              type: "object",
              required: ["label", "action", "value"],
              properties: {
                label: { type: "string" },
                action: { type: "string", enum: ["open_url", "copy", "send"] },
                value: { type: "string" },
              },
            },
          },
        },
      },
    },
    async execute() {
      return { output: "Shown to the user" };
    },
  };

  const showChart: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "show_chart",
      description: "Draws an interactive line, bar, or pie chart in the chat.",
      parameters: {
        type: "object",
        required: ["type", "labels", "series"],
        properties: {
          type: { type: "string", enum: ["line", "bar", "pie"] },
          title: { type: "string" },
          unit: { type: "string" },
          labels: { type: "array", items: { type: "string" } },
          series: {
            type: "array",
            items: {
              type: "object",
              required: ["values"],
              properties: {
                name: { type: "string" },
                values: { type: "array", items: { type: "number" } },
              },
            },
          },
        },
      },
    },
    async execute(args, ctx) {
      ctx.emitArtifact?.({
        id: crypto.randomUUID().slice(0, 8),
        title: String(args.title ?? "Chart"),
        kind: "chart",
        content: JSON.stringify(args),
      });
      return { output: "The chart is shown to the user" };
    },
  };

  const showDiagram: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "show_diagram",
      description: "Draws a flow diagram (blocks & arrows) in the chat and right Artifacts pane.",
      parameters: {
        type: "object",
        required: ["nodes", "edges"],
        properties: {
          title: { type: "string" },
          direction: { type: "string", enum: ["down", "right"] },
          nodes: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "label"],
              properties: { id: { type: "string" }, label: { type: "string" }, kind: { type: "string" } },
            },
          },
          edges: {
            type: "array",
            items: {
              type: "object",
              required: ["from", "to"],
              properties: { from: { type: "string" }, to: { type: "string" }, label: { type: "string" } },
            },
          },
        },
      },
    },
    async execute(args, ctx) {
      const dir = args.direction === "right" ? "LR" : "TD";
      const nodes = (args.nodes as Array<{ id: string; label: string }>) ?? [];
      const edges = (args.edges as Array<{ from: string; to: string; label?: string }>) ?? [];
      const mermaid = [
        `flowchart ${dir}`,
        ...nodes.map((n) => `  ${n.id}["${String(n.label).replace(/"/g, "'")}"]`),
        ...edges.map((e) => (e.label ? `  ${e.from} -->|${e.label}| ${e.to}` : `  ${e.from} --> ${e.to}`)),
      ].join("\n");
      ctx.emitArtifact?.({
        id: crypto.randomUUID().slice(0, 8),
        title: String(args.title ?? "Diagram"),
        kind: "mermaid",
        content: mermaid,
      });
      return { output: "The diagram is shown to the user" };
    },
  };

  const showArtifact: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "show_artifact",
      description: "Opens a rich interactive live preview artifact (HTML, SVG, Mermaid, Markdown, or Code) in the right Desktop Workbench.",
      parameters: {
        type: "object",
        required: ["title", "kind", "content"],
        properties: {
          title: { type: "string" },
          kind: { type: "string", enum: ["html", "svg", "mermaid", "markdown", "code"] },
          content: { type: "string" },
          language: { type: "string" },
        },
      },
    },
    async execute(args, ctx) {
      const artifact = {
        id: crypto.randomUUID().slice(0, 8),
        title: String(args.title ?? "Artifact"),
        kind: (args.kind as "html" | "svg" | "mermaid" | "markdown" | "code") ?? "html",
        content: String(args.content ?? ""),
        language: args.language as string | undefined,
      };
      ctx.emitArtifact?.(artifact);
      return { output: `Artifact "${artifact.title}" (${artifact.kind}) opened in the Workbench.`, artifact };
    },
  };

  const askUser: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "ask_user",
      description: "Asks the user a structured multiple-choice question and waits for their selection.",
      parameters: {
        type: "object",
        required: ["question", "options"],
        properties: {
          question: { type: "string" },
          header: { type: "string" },
          options: {
            type: "array",
            items: {
              type: "object",
              required: ["label"],
              properties: { label: { type: "string" }, description: { type: "string" } },
            },
          },
          multi_select: { type: "boolean" },
          allow_custom: { type: "boolean" },
        },
      },
    },
    async execute(args, ctx) {
      const opts = Array.isArray(args.options)
        ? (args.options as Array<{ label: string; description?: string } | string>).map((o) =>
            typeof o === "string" ? { label: o } : o,
          )
        : [];
      const ans = await deps.askUser({
        id: crypto.randomUUID().slice(0, 8),
        chatId: ctx.chatId,
        question: String(args.question ?? ""),
        header: args.header as string | undefined,
        options: opts,
        multiSelect: Boolean(args.multi_select),
        allowCustom: args.allow_custom !== false,
      });
      if (ans.skipped) return { output: "The user skipped the question." };
      const parts = [];
      if (ans.chosen.length > 0) parts.push(`The user chose: ${ans.chosen.join("; ")}`);
      if (ans.custom) parts.push(`The user wrote: ${ans.custom}`);
      return { output: parts.join(". ") || "The user skipped the question." };
    },
  };

  const memorySave: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "memory_save",
      description: "Saves a persistent user fact into instant or long_term memory.",
      parameters: {
        type: "object",
        required: ["tier", "title", "content"],
        properties: {
          tier: { type: "string", enum: ["instant", "long_term"] },
          title: { type: "string" },
          content: { type: "string" },
        },
      },
    },
    async execute(args) {
      const tier = String(args.tier).toLowerCase() === "instant" ? "INSTANT" : "LONG_TERM";
      const m = await deps.memories.save(tier, String(args.title ?? ""), String(args.content ?? ""));
      return { output: `Saved [${m.id}] (${m.tier.toLowerCase()}) ${m.title}: ${m.content}` };
    },
  };

  const memoryUpdate: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "memory_update",
      description: "Updates an existing saved memory by id.",
      parameters: {
        type: "object",
        required: ["id"],
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          content: { type: "string" },
          tier: { type: "string", enum: ["instant", "long_term"] },
        },
      },
    },
    async execute(args) {
      const tier = args.tier ? (String(args.tier).toLowerCase() === "instant" ? "INSTANT" : "LONG_TERM") : undefined;
      const m = await deps.memories.update(String(args.id ?? ""), {
        tier,
        title: args.title as string | undefined,
        content: args.content as string | undefined,
      });
      return m ? { output: `Updated [${m.id}] ${m.title}` } : { output: `Memory ${String(args.id)} not found.`, isError: true };
    },
  };

  const memoryDelete: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "memory_delete",
      description: "Deletes a saved memory by id.",
      parameters: { type: "object", required: ["id"], properties: { id: { type: "string" } } },
    },
    async execute(args) {
      const ok = deps.memories.delete(String(args.id ?? ""));
      return ok ? { output: `Deleted memory ${String(args.id)}` } : { output: "Memory not found", isError: true };
    },
  };

  const memorySearch: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "memory_search",
      description: "Searches long-term and instant memories using hybrid vector + keyword matching.",
      parameters: {
        type: "object",
        required: ["query"],
        properties: { query: { type: "string" }, limit: { type: "integer" } },
      },
    },
    async execute(args) {
      const res = await deps.memories.search(String(args.query ?? ""), Number(args.limit ?? 8));
      if (res.length === 0) return { output: "No matching memories." };
      return { output: res.map((r) => `[${r.item.id}] (${r.item.tier.toLowerCase()}) ${r.item.title}: ${r.item.content}`).join("\n") };
    },
  };

  const listChats: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "list_chats",
      description: "Lists recent conversations with their ids and titles.",
      parameters: { type: "object", properties: { limit: { type: "integer" } } },
    },
    async execute(args) {
      const list = deps.chats.listChats().slice(0, Number(args.limit ?? 20));
      return { output: list.map((c) => `- [${c.title}](chat://${c.id}) (updated ${new Date(c.updatedAt).toISOString()})`).join("\n") || "No chats." };
    },
  };

  const readChat: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "read_chat",
      description: "Reads messages from another chat or pages back earlier messages in the current chat.",
      parameters: {
        type: "object",
        properties: { chat_id: { type: "string" }, offset: { type: "integer" }, limit: { type: "integer" } },
      },
    },
    async execute(args, ctx) {
      const targetId = (args.chat_id as string | undefined) || ctx.chatId;
      const msgs = deps.chats.getActiveBranch(targetId);
      const offset = Math.max(0, Number(args.offset ?? 0));
      const limit = Math.max(1, Math.min(50, Number(args.limit ?? 20)));
      return {
        output:
          msgs
            .slice(offset, offset + limit)
            .map((m) => `[${m.role}] ${m.content.slice(0, 1200)}`)
            .join("\n\n") || "(no messages in range)",
      };
    },
  };

  const searchMessages: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "search_messages",
      description: "Full-text FTS5 search across all saved conversations.",
      parameters: { type: "object", required: ["query"], properties: { query: { type: "string" } } },
    },
    async execute(args) {
      const hits = deps.chats.searchMessages(String(args.query ?? ""), 15);
      return { output: hits.map((h) => `- [${h.chatTitle}](chat://${h.chatId}): ${h.snippet}`).join("\n") || "No matching messages." };
    },
  };

  const exportChat: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "export_chat",
      description: "Exports the current conversation as a Markdown file inside the workspace.",
      parameters: { type: "object", properties: { path: { type: "string" } } },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, String(args.path ?? `chat-${ctx.chatId.slice(0, 8)}.md`), allowAll);
      const md = deps.chats.exportMarkdown(ctx.chatId);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, md, "utf8");
      return { output: `Exported chat to ${target}` };
    },
  };

  const setReminder: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "set_reminder",
      description: "Creates a desktop notification reminder at a Unix timestamp (ms) or ISO datetime.",
      parameters: {
        type: "object",
        required: ["text", "trigger_at"],
        properties: { text: { type: "string" }, trigger_at: { type: "string", description: "ISO date string or Unix ms" } },
      },
    },
    async execute(args, ctx) {
      const raw = String(args.trigger_at ?? "");
      const ms = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
      if (!Number.isFinite(ms)) return { output: `Invalid trigger_at: ${raw}`, isError: true };
      const r = deps.memories.createReminder(String(args.text ?? ""), ms, ctx.chatId);
      return { output: `Reminder [${r.id}] scheduled for ${new Date(r.triggerAt).toLocaleString()}: ${r.text}` };
    },
  };

  const listReminders: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: { name: "list_reminders", description: "Lists active reminders.", parameters: { type: "object", properties: {} } },
    async execute() {
      const list = deps.memories.listReminders();
      return { output: list.map((r) => `- [${r.id}] ${new Date(r.triggerAt).toLocaleString()}: ${r.text}`).join("\n") || "No reminders." };
    },
  };

  const cancelReminder: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "cancel_reminder",
      description: "Cancels a reminder by id.",
      parameters: { type: "object", required: ["id"], properties: { id: { type: "string" } } },
    },
    async execute(args) {
      return deps.memories.deleteReminder(String(args.id ?? ""))
        ? { output: `Cancelled reminder ${String(args.id)}` }
        : { output: "Reminder not found", isError: true };
    },
  };

  return [
    showUi,
    showChart,
    showDiagram,
    showArtifact,
    askUser,
    memorySave,
    memoryUpdate,
    memoryDelete,
    memorySearch,
    listChats,
    readChat,
    searchMessages,
    exportChat,
    setReminder,
    listReminders,
    cancelReminder,
  ];
}
