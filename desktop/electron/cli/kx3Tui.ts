import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

export interface Kx3CliArgs {
  command: "interactive" | "run" | "models";
  prompt?: string;
  model?: string;
  mode?: string;
  policy?: "all" | "uncensored" | "censored" | "local";
}

export function parseKx3CliArgs(argv: string[]): Kx3CliArgs {
  const args = [...argv];
  let model: string | undefined;
  let mode: string | undefined;
  let policy: Kx3CliArgs["policy"] = "all";
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--model" || a === "-m") {
      model = args[++i];
    } else if (a === "--mode") {
      mode = args[++i];
    } else if (a === "--policy") {
      const p = args[++i] as Kx3CliArgs["policy"];
      if (p) policy = p;
    } else {
      positional.push(a);
    }
  }

  if (positional[0] === "run") {
    return { command: "run", prompt: positional.slice(1).join(" ").trim(), model, mode, policy };
  }
  if (positional[0] === "models") {
    return { command: "models", model, mode, policy };
  }
  return { command: "interactive", model, mode, policy };
}

export function buildRpcAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

function discoverEndpoint(): { baseUrl: string; token: string } {
  const candidates = [
    process.env.KX3_USER_DATA,
    path.join(os.homedir(), "AppData", "Roaming", "InvokerKX3"),
    path.join(os.homedir(), "AppData", "Roaming", "invokerkx3-desktop"),
    path.join(os.homedir(), ".config", "InvokerKX3"),
  ].filter((x): x is string => Boolean(x));

  for (const dir of candidates) {
    const epFile = path.join(dir, "rpc-endpoint.json");
    const tokFile = path.join(dir, "rpc-token");
    if (fs.existsSync(epFile) && fs.existsSync(tokFile)) {
      const ep = JSON.parse(fs.readFileSync(epFile, "utf8")) as { host?: string; port: number };
      const token = fs.readFileSync(tokFile, "utf8").trim();
      return { baseUrl: `http://${ep.host || "127.0.0.1"}:${ep.port}`, token };
    }
  }
  throw new Error("InvokerKX3 Desktop RPC server not found. Launch InvokerKX3 Desktop first.");
}

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  violet: "\x1b[38;2;167;139;250m",
  blue: "\x1b[38;2;123;167;255m",
  green: "\x1b[38;2;52;211;153m",
  amber: "\x1b[38;2;251;191;36m",
  red: "\x1b[38;2;248;113;113m",
};

async function runMain(): Promise<void> {
  const parsed = parseKx3CliArgs(process.argv.slice(2));
  const { baseUrl, token } = discoverEndpoint();
  const headers = buildRpcAuthHeaders(token);

  const apiGet = async <T>(p: string): Promise<T> => {
    const r = await fetch(`${baseUrl}${p}`, { headers });
    if (!r.ok) throw new Error(`RPC HTTP ${r.status}`);
    return (await r.json()) as T;
  };

  const apiPost = async <T>(p: string, body: unknown): Promise<T> => {
    const r = await fetch(`${baseUrl}${p}`, { method: "POST", headers, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`RPC HTTP ${r.status}: ${await r.text()}`);
    return (await r.json()) as T;
  };

  interface ModelsResp {
    activeSelection?: { providerId: string; modelId: string; reasoningEffort?: string | null } | null;
    providers: Array<{
      providerId: string;
      providerName: string;
      configured: boolean;
      models: Array<{ id: string; policy?: string; healthStatus?: string; ttftMs?: number | null }>;
    }>;
  }

  if (parsed.command === "models") {
    const data = await apiGet<ModelsResp>("/v1/models");
    console.log(`${ANSI.violet}${ANSI.bold}InvokerKX3 Models${ANSI.reset} (active: ${data.activeSelection?.modelId ?? "none"})\n`);
    for (const p of data.providers) {
      if (p.models.length === 0) continue;
      console.log(`${ANSI.blue}${p.providerName}${ANSI.reset} (${p.models.length})`);
      for (const m of p.models.slice(0, 25)) {
        if (parsed.policy !== "all" && m.policy !== parsed.policy) continue;
        console.log(`  - ${m.id} ${ANSI.dim}[${m.policy ?? "censored"}${m.ttftMs ? ` · ${m.ttftMs}ms` : ""}]${ANSI.reset}`);
      }
    }
    return;
  }

  const created = await apiPost<{ chat: { id: string; title: string } }>("/v1/chats", {
    title: parsed.prompt ? parsed.prompt.slice(0, 48) : "kx3 Terminal TUI",
    harnessMode: parsed.mode || "build",
  });
  let chatId = created.chat.id;
  let currentMode = parsed.mode || "build";

  const streamOnce = async (text: string): Promise<void> => {
    const streamRes = await fetch(`${baseUrl}/v1/chats/${encodeURIComponent(chatId)}/stream`, { headers });
    if (!streamRes.body) throw new Error("SSE stream unavailable");
    await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/send`, { text, harnessMode: currentMode });

    const reader = streamRes.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let printedLen = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        try {
          const ev = JSON.parse(line.slice(5).trim()) as {
            content?: string;
            activeToolName?: string | null;
            status?: string;
            errorText?: string;
          };
          if (ev.content && ev.content.length > printedLen) {
            process.stdout.write(ev.content.slice(printedLen));
            printedLen = ev.content.length;
          }
          if (ev.activeToolName) {
            process.stdout.write(`\n${ANSI.dim}[tool: ${ev.activeToolName}]${ANSI.reset}\n`);
          }
          if (ev.status === "done" || ev.status === "error") {
            if (ev.errorText) process.stdout.write(`\n${ANSI.red}Error: ${ev.errorText}${ANSI.reset}`);
            process.stdout.write("\n");
            await reader.cancel();
            return;
          }
        } catch {
          // ignore keepalive
        }
      }
    }
  };

  if (parsed.command === "run" && parsed.prompt) {
    await streamOnce(parsed.prompt);
    return;
  }

  // Interactive Crush/OpenCode-style ANSI TUI
  const health = await apiGet<{ version: string; activeSelection?: { providerId: string; modelId: string; reasoningEffort?: string | null } }>("/v1/health");
  console.log(
    `\n${ANSI.violet}${ANSI.bold}⚡ InvokerKX3 TUI v${health.version}${ANSI.reset} ` +
      `${ANSI.dim}(connected to Desktop RPC · synced live)${ANSI.reset}`,
  );
  console.log(
    `${ANSI.dim}Model: ${ANSI.reset}${ANSI.green}${health.activeSelection?.modelId ?? "unset"}${ANSI.reset} ` +
      `${ANSI.dim}| Mode: ${ANSI.blue}${currentMode}${ANSI.reset} ` +
      `${ANSI.dim}| Commands: /model [filter], /effort <lvl>, /mode <m>, /new, /quit${ANSI.reset}\n`,
  );

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q: string) => new Promise<string>((r) => rl.question(q, r));

  try {
    while (true) {
      const line = (await ask(`${ANSI.violet}kx3>${ANSI.reset} `)).trim();
      if (!line) continue;
      if (line === "/quit" || line === "/exit") break;

      if (line.startsWith("/model")) {
        const filter = line.slice("/model".length).trim().toLowerCase();
        const data = await apiGet<ModelsResp>("/v1/models");
        const flat: Array<{ providerId: string; providerName: string; modelId: string; policy: string }> = [];
        for (const p of data.providers) {
          for (const m of p.models) {
            const pol = m.policy ?? "censored";
            if (!filter || m.id.toLowerCase().includes(filter) || pol.includes(filter) || p.providerName.toLowerCase().includes(filter)) {
              flat.push({ providerId: p.providerId, providerName: p.providerName, modelId: m.id, policy: pol });
            }
          }
        }
        const shown = flat.slice(0, 20);
        if (shown.length === 0) {
          console.log(`${ANSI.amber}No matching models.${ANSI.reset}`);
          continue;
        }
        shown.forEach((m, i) => {
          console.log(`  ${ANSI.violet}${i + 1}.${ANSI.reset} ${m.modelId} ${ANSI.dim}(${m.providerName} · ${m.policy})${ANSI.reset}`);
        });
        const pickRaw = (await ask(`${ANSI.dim}Select # (Enter to cancel): ${ANSI.reset}`)).trim();
        const idx = Number(pickRaw) - 1;
        if (idx >= 0 && idx < shown.length) {
          const picked = shown[idx];
          await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/model`, {
            providerId: picked.providerId,
            modelId: picked.modelId,
          });
          console.log(`${ANSI.green}Switched live model -> ${picked.modelId} (${picked.providerName})${ANSI.reset}`);
        }
        continue;
      }

      if (line.startsWith("/effort ")) {
        const lvl = line.slice("/effort ".length).trim();
        const h = await apiGet<{ activeSelection?: { providerId: string; modelId: string } }>("/v1/health");
        if (h.activeSelection) {
          await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/model`, {
            providerId: h.activeSelection.providerId,
            modelId: h.activeSelection.modelId,
            reasoningEffort: lvl === "auto" ? null : lvl,
          });
          console.log(`${ANSI.green}Effort set to: ${lvl}${ANSI.reset}`);
        }
        continue;
      }

      if (line.startsWith("/mode ")) {
        currentMode = line.slice("/mode ".length).trim() || "build";
        console.log(`${ANSI.blue}Mode -> ${currentMode}${ANSI.reset}`);
        continue;
      }

      if (line === "/new") {
        const next = await apiPost<{ chat: { id: string } }>("/v1/chats", { title: "kx3 Terminal TUI", harnessMode: currentMode });
        chatId = next.chat.id;
        console.log(`${ANSI.green}Started fresh session ${chatId}${ANSI.reset}`);
        continue;
      }

      await streamOnce(line);
    }
  } finally {
    rl.close();
  }
}

// Only auto-execute when invoked directly via Node CLI (never during Vitest imports)
if (require.main === module) {
  void runMain().catch((err) => {
    console.error(`${ANSI.red}${err instanceof Error ? err.message : String(err)}${ANSI.reset}`);
    process.exitCode = 1;
  });
}
