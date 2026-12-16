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
  crimson: "\x1b[38;2;255;38;74m",
  ruby: "\x1b[38;2;214;28;64m",
  violet: "\x1b[38;2;167;139;250m",
  blue: "\x1b[38;2;123;167;255m",
  cyan: "\x1b[38;2;110;218;255m",
  green: "\x1b[38;2;52;211;153m",
  amber: "\x1b[38;2;251;191;36m",
  red: "\x1b[38;2;248;113;113m",
};

const MENTALIST_BANNER = [
  "                          .,::;;::::,, .                ",
  "                       :;iit1t1;11:,,:i:::              ",
  "                      :;i111fi:ii1i:,  ,,,              ",
  "                     ,;i1t1;1ftt111i;;:,,::             ",
  "                     ,;11tt;C##8000Cfti::::,            ",
  "                      ;11ttiG80888Cffti,,,              ",
  "                     ,;11111C0fL8LtCfti;,               ",
  "                     ,;1i111L8G00i1GCfti,               ",
  "                      :iiii;t8##Gi:fGL1;   ,            ",
  "    ,1LfLfi;,        ,,;i;i;iG00GLt1tL1:,               ",
  "   ;f8GCGtGti:      :;;;iiiiit00CCftfLi:                ",
  "  :GGGt:;iCLii      :i;;;iiii;f0GCLf1;::;;:.            ",
  "  :Gf1;1ffLCL;.    ,::::::,:1ffLCLfiittti:   ,.,,,,     ",
  "   GC1itG88GL:    :::,,,   ;fffLCCCfft:,   ,:::::,      ",
  "  ,CCtif000Ctt;:::,,,:. ;1fLLCCGCff1:   ,,::::,,,       ",
  " ,iGGfif@8CG8GLi:,,, ,  tGGLtiii1;,. ,::::::,  ,.       ",
  " ,f#01;i@##80Lt::;::;;,  11:::::, . ,:::::,   ,.,       ",
  "  1GCfLL#@@8GCfLCGCCLf1;;;,,.,,      .,,,,     ..       ",
  "   ,1f11ttttCG0CftCC1iii;iiii;,               ,,,       ",
]
  .map((line, i) => `${i < 9 ? ANSI.amber : ANSI.violet}${line}${ANSI.reset}`)
  .join("\n");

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
    console.log(`${ANSI.crimson}${ANSI.bold}InvokerKX3 Models${ANSI.reset} (active: ${data.activeSelection?.modelId ?? "none"})\n`);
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
    title: parsed.prompt ? parsed.prompt.slice(0, 48) : "kx3 Fast CLI Window",
    harnessMode: parsed.mode || "ultra_codex",
  });
  let chatId = created.chat.id;
  let currentMode = parsed.mode || "ultra_codex";
  let streamingNow = false;
  let activeAbort: AbortController | null = null;

  const streamTurn = async (triggerFn: () => Promise<void>): Promise<void> => {
    const tStart = performance.now();
    let firstTokenMs: number | null = null;
    let totalChars = 0;
    const ac = new AbortController();
    activeAbort = ac;
    streamingNow = true;

    try {
      const streamRes = await fetch(`${baseUrl}/v1/chats/${encodeURIComponent(chatId)}/stream`, {
        headers,
        signal: ac.signal,
      });
      if (!streamRes.body) throw new Error("SSE stream unavailable");
      await triggerFn();

      const reader = streamRes.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let printedLen = 0;
      let lastTool = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
          if (!dataLine) continue;
          let payload: {
            content?: string;
            activeToolName?: string | null;
            status?: string;
            errorText?: string;
          };
          try {
            payload = JSON.parse(dataLine.slice(5).trim());
          } catch {
            continue;
          }
          if (payload.activeToolName && payload.activeToolName !== lastTool) {
            lastTool = payload.activeToolName;
            process.stdout.write(`\n${ANSI.amber}⚡ [${payload.activeToolName}]${ANSI.reset}\n`);
          }
          if (typeof payload.content === "string" && payload.content.length > printedLen) {
            if (firstTokenMs === null) firstTokenMs = Math.round(performance.now() - tStart);
            const delta = payload.content.slice(printedLen);
            totalChars += delta.length;
            process.stdout.write(delta);
            printedLen = payload.content.length;
          }
          if (payload.status === "done" || payload.status === "error") {
            const elapsedSec = Math.max(0.05, (performance.now() - tStart) / 1000);
            const approxTokPerSec = Math.round(totalChars / 4 / elapsedSec);
            if (payload.status === "error") {
              process.stdout.write(`\n${ANSI.red}[error] ${payload.errorText ?? "failed"}${ANSI.reset}\n`);
            } else {
              process.stdout.write(
                `\n${ANSI.dim}── Work Summary · ${elapsedSec.toFixed(1)}s · TTFT ${firstTokenMs ?? 0}ms · ~${approxTokPerSec} tok/s ──${ANSI.reset}\n`,
              );
            }
            await reader.cancel();
            return;
          }
        }
      }
    } catch (err) {
      if (ac.signal.aborted) {
        process.stdout.write(`\n${ANSI.amber}[Cancelled]${ANSI.reset}\n`);
      } else {
        throw err;
      }
    } finally {
      streamingNow = false;
      activeAbort = null;
    }
  };

  if (parsed.model) {
    const modelsData = await apiGet<ModelsResp>("/v1/models");
    for (const p of modelsData.providers) {
      const hit = p.models.find((m) => m.id === parsed.model || m.id.endsWith(`/${parsed.model}`));
      if (hit) {
        await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/model`, { providerId: p.providerId, modelId: hit.id });
        break;
      }
    }
  }

  if (parsed.command === "run") {
    if (!parsed.prompt) {
      console.error("Usage: kx3 run \"<prompt>\" [--model <id>] [--mode ultra_codex|build|plan|debug]");
      process.exit(1);
    }
    await streamTurn(() => apiPost(`/v1/chats/${encodeURIComponent(chatId)}/send`, { text: parsed.prompt!, harnessMode: currentMode }));
    return;
  }

  // Interactive standalone ultra-fast CLI loop
  const health = await apiGet<{ activeSelection?: { modelId?: string; reasoningEffort?: string | null } }>("/v1/health");
  console.log("");
  console.log(MENTALIST_BANNER);
  console.log(
    `\n  ${ANSI.amber}${ANSI.bold}kx3${ANSI.reset}  ${ANSI.violet}${health.activeSelection?.modelId ?? "default"}${ANSI.reset}  ${ANSI.dim}${currentMode} · ${process.cwd()}${ANSI.reset}`,
  );
  console.log(
    `  ${ANSI.dim}/model  /orch  /effort  /mode  /new  /quit  (Ctrl+C cancel)${ANSI.reset}\n`,
  );

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: `${ANSI.crimson}kx3>${ANSI.reset} ` });

  // Preemptive Ctrl+C cancels active AI turn immediately without killing the CLI window
  rl.on("SIGINT", () => {
    if (streamingNow) {
      void apiPost(`/v1/chats/${encodeURIComponent(chatId)}/cancel`, {}).catch(() => undefined);
      activeAbort?.abort();
      return;
    }
    console.log(`\n${ANSI.dim}Type /quit or press Ctrl+C again to exit.${ANSI.reset}`);
    rl.prompt();
  });

  rl.prompt();

  const askLine = (q: string): Promise<string> => new Promise((resolve) => rl.question(q, resolve));

  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) {
      rl.prompt();
      continue;
    }
    if (line === "/quit" || line === "/exit") {
      rl.close();
      break;
    }
    if (line === "/new") {
      const next = await apiPost<{ chat: { id: string } }>("/v1/chats", { title: "kx3 Fast CLI", harnessMode: currentMode });
      chatId = next.chat.id;
      console.log(`${ANSI.green}Started fresh session (${chatId.slice(0, 8)})${ANSI.reset}`);
      rl.prompt();
      continue;
    }
    if (line.startsWith("/mode ")) {
      currentMode = line.slice(6).trim() || "ultra_codex";
      console.log(`${ANSI.blue}Mode → ${currentMode}${ANSI.reset}`);
      rl.prompt();
      continue;
    }
    if (line.startsWith("/effort ")) {
      const eff = line.slice(8).trim();
      const h = await apiGet<{ activeSelection?: { providerId: string; modelId: string } }>("/v1/health");
      if (h.activeSelection) {
        await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/model`, {
          providerId: h.activeSelection.providerId,
          modelId: h.activeSelection.modelId,
          reasoningEffort: eff === "off" || eff === "none" ? "none" : eff === "auto" ? null : eff,
        });
        console.log(`${ANSI.violet}Effort → ${eff}${ANSI.reset}`);
      }
      rl.prompt();
      continue;
    }
    if (line.startsWith("/orch ")) {
      const prompt = line.slice(6).trim();
      const data = await apiGet<ModelsResp>("/v1/models");
      const targets: Array<{ providerId: string; modelId: string; role: "architect" | "coder" | "reviewer" }> = [];
      const roles: Array<"architect" | "coder" | "reviewer"> = ["architect", "coder", "reviewer"];
      for (const p of data.providers) {
        if (!p.configured || p.models.length === 0) continue;
        targets.push({ providerId: p.providerId, modelId: p.models[0].id, role: roles[targets.length % roles.length] });
        if (targets.length >= 3) break;
      }
      if (targets.length < 2) {
        console.log(`${ANSI.amber}Need at least 2 configured models/providers for /orch — running single model instead.${ANSI.reset}`);
        await streamTurn(() => apiPost(`/v1/chats/${encodeURIComponent(chatId)}/send`, { text: prompt, harnessMode: currentMode }));
      } else {
        console.log(`${ANSI.crimson}Orchestrating ${targets.map((t) => t.modelId).join(" + ")}…${ANSI.reset}`);
        await streamTurn(() =>
          apiPost(`/v1/chats/${encodeURIComponent(chatId)}/orchestrate`, {
            prompt,
            strategy: "council_synthesis",
            targets,
            harnessMode: currentMode,
          }),
        );
      }
      rl.prompt();
      continue;
    }
    if (line === "/model" || line.startsWith("/model ")) {
      const filter = line.slice(6).trim().toLowerCase();
      const data = await apiGet<ModelsResp>("/v1/models");
      const flat: Array<{ providerId: string; providerName: string; id: string; policy: string }> = [];
      for (const p of data.providers) {
        for (const m of p.models) {
          if (filter && !m.id.toLowerCase().includes(filter) && (m.policy ?? "") !== filter && !p.providerName.toLowerCase().includes(filter)) {
            continue;
          }
          flat.push({ providerId: p.providerId, providerName: p.providerName, id: m.id, policy: m.policy ?? "censored" });
        }
      }
      const shown = flat.slice(0, 20);
      if (shown.length === 0) {
        console.log(`${ANSI.amber}No matching models.${ANSI.reset}`);
      } else {
        shown.forEach((m, i) => {
          console.log(`  ${ANSI.violet}${i + 1}.${ANSI.reset} ${m.id} ${ANSI.dim}(${m.providerName} · ${m.policy})${ANSI.reset}`);
        });
        const pick = await askLine(`${ANSI.blue}Pick number (Enter to cancel): ${ANSI.reset}`);
        const num = Number.parseInt(pick.trim(), 10);
        if (num >= 1 && num <= shown.length) {
          const chosen = shown[num - 1];
          await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/model`, { providerId: chosen.providerId, modelId: chosen.id });
          console.log(`${ANSI.green}Switched live → ${chosen.id}${ANSI.reset}`);
        }
      }
      rl.prompt();
      continue;
    }

    try {
      await streamTurn(() => apiPost(`/v1/chats/${encodeURIComponent(chatId)}/send`, { text: line, harnessMode: currentMode }));
    } catch (err) {
      console.error(`${ANSI.red}Error: ${err instanceof Error ? err.message : String(err)}${ANSI.reset}`);
    }
    rl.prompt();
  }
}

if (require.main === module) {
  void runMain().catch((err) => {
    console.error(`${ANSI.red}${err instanceof Error ? err.message : String(err)}${ANSI.reset}`);
    process.exit(1);
  });
}
