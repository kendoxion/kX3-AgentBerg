import {
  createDefaultTelegramConfig,
  LOCAL_PROVIDER_ID,
  type ProviderProfile,
  type TelegramBridgeConfig,
  type TelegramBridgeStatus,
} from "../../shared/types/settings";
import { redactSecrets } from "../../shared/domain/secretRedactor";
import type { SettingsStore } from "../db/settingsStore";
import type { CompletionClient } from "../llm/completionClient";
import type { HttpPool } from "../llm/httpPool";
import type { ChatTurn } from "../llm/sseClient";
import type { LocalModelStore } from "../local/localModelStore";

export const TELEGRAM_API_DEFAULT_BASE = "https://api.telegram.org";
const MAX_TELEGRAM_MSG_LEN = 3900;
const MAX_SESSION_TURNS = 16;
const MAX_LOG_LINES = 40;

export interface TelegramIncomingMessage {
  updateId: number;
  chatId: number;
  fromName: string;
  text: string;
}

export function parseTelegramAllowedIds(raw: string): Set<number> {
  const out = new Set<number>();
  if (!raw || !raw.trim()) return out;
  for (const part of raw.split(/[\s,;]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (/^-?\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isSafeInteger(parsed)) out.add(parsed);
    }
  }
  return out;
}

export function chunkTelegramMessage(text: string, maxLen = MAX_TELEGRAM_MSG_LEN): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const cap = Math.max(200, maxLen);
  if (clean.length <= cap) return [clean];

  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < clean.length) {
    let end = Math.min(cursor + cap, clean.length);
    if (end < clean.length) {
      const nl = clean.lastIndexOf("\n", end);
      if (nl > cursor + Math.floor(cap * 0.4)) {
        end = nl + 1;
      } else {
        const sp = clean.lastIndexOf(" ", end);
        if (sp > cursor + Math.floor(cap * 0.4)) {
          end = sp + 1;
        }
      }
    }
    const piece = clean.slice(cursor, end).trim();
    if (piece) chunks.push(piece);
    cursor = end;
  }
  return chunks;
}

export function parseTelegramUpdates(payload: unknown): TelegramIncomingMessage[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as { ok?: boolean; result?: unknown };
  if (root.ok !== true || !Array.isArray(root.result)) return [];

  const out: TelegramIncomingMessage[] = [];
  for (const item of root.result) {
    if (!item || typeof item !== "object") continue;
    const upd = item as {
      update_id?: unknown;
      message?: {
        chat?: { id?: unknown };
        from?: { username?: unknown; first_name?: unknown };
        text?: unknown;
      };
    };
    const updateId = typeof upd.update_id === "number" ? upd.update_id : NaN;
    const chatId = typeof upd.message?.chat?.id === "number" ? upd.message.chat.id : NaN;
    const text = typeof upd.message?.text === "string" ? upd.message.text.trim() : "";
    if (!Number.isFinite(updateId) || !Number.isFinite(chatId) || !text) continue;
    const uname = typeof upd.message?.from?.username === "string" ? upd.message.from.username.trim() : "";
    const fname = typeof upd.message?.from?.first_name === "string" ? upd.message.from.first_name.trim() : "";
    const fromName = uname ? `@${uname}` : fname || `chat_${chatId}`;
    out.push({ updateId, chatId, fromName, text });
  }
  return out;
}

export interface TelegramBridgeManagerOptions {
  settings: SettingsStore;
  http: HttpPool;
  completions: CompletionClient;
  localModels?: LocalModelStore;
  onStatusChanged?: (status: TelegramBridgeStatus) => void;
  apiBaseUrl?: string;
  pollTimeoutSec?: number;
}

export class TelegramBridgeManager {
  private readonly apiBaseUrl: string;
  private readonly pollTimeoutSec: number;
  private running = false;
  private abortController: AbortController | null = null;
  private loopPromise: Promise<void> | null = null;
  private botUsername = "";
  private lastError = "";
  private messagesHandled = 0;
  private recentLog: string[] = [];
  private offset = 0;
  private readonly chatSessions = new Map<number, ChatTurn[]>();

  constructor(private readonly opts: TelegramBridgeManagerOptions) {
    this.apiBaseUrl = (opts.apiBaseUrl ?? TELEGRAM_API_DEFAULT_BASE).replace(/\/+$/, "");
    this.pollTimeoutSec = Math.max(1, Math.min(50, opts.pollTimeoutSec ?? 20));
    this.botUsername = this.getConfig().botUsername;
  }

  getConfig(): TelegramBridgeConfig {
    const saved = this.opts.settings.get().telegram;
    return {
      ...createDefaultTelegramConfig(),
      ...(saved ?? {}),
    };
  }

  getStatus(): TelegramBridgeStatus {
    return {
      running: this.running,
      botUsername: this.botUsername || this.getConfig().botUsername,
      lastError: this.lastError,
      messagesHandled: this.messagesHandled,
      recentLog: [...this.recentLog],
    };
  }

  saveConfig(patch: Partial<TelegramBridgeConfig>): { config: TelegramBridgeConfig; status: TelegramBridgeStatus } {
    const cur = this.getConfig();
    const next: TelegramBridgeConfig = {
      ...cur,
      ...patch,
      botToken: patch.botToken !== undefined ? patch.botToken.trim() : cur.botToken,
      allowedChatIds: patch.allowedChatIds !== undefined ? patch.allowedChatIds.trim() : cur.allowedChatIds,
      systemPrefix:
        patch.systemPrefix !== undefined
          ? patch.systemPrefix.trim() || createDefaultTelegramConfig().systemPrefix
          : cur.systemPrefix,
    };
    this.opts.settings.update((s) => ({ ...s, telegram: next }));
    if (next.botUsername) this.botUsername = next.botUsername;
    this.emitStatus();
    return { config: next, status: this.getStatus() };
  }

  clearLog(): TelegramBridgeStatus {
    this.recentLog = [];
    this.lastError = "";
    this.emitStatus();
    return this.getStatus();
  }

  async testConnection(tokenOverride?: string): Promise<{ ok: boolean; username?: string; error?: string }> {
    const token = (tokenOverride ?? this.getConfig().botToken).trim();
    if (!token) {
      return { ok: false, error: "Bot token is empty. Create a bot via @BotFather and paste the token." };
    }
    try {
      const username = await this.fetchBotUsername(token);
      if (!username) {
        return { ok: false, error: "Telegram API returned invalid getMe payload." };
      }
      this.botUsername = username;
      this.lastError = "";
      if (!tokenOverride || tokenOverride.trim() === this.getConfig().botToken) {
        this.opts.settings.update((s) => ({
          ...s,
          telegram: { ...this.getConfig(), botUsername: username },
        }));
      }
      this.appendLog(`Verified bot @${username}`);
      this.emitStatus();
      return { ok: true, username };
    } catch (err) {
      const msg = redactSecrets(err instanceof Error ? err.message : String(err));
      this.lastError = msg;
      this.appendLog(`Test failed: ${msg}`);
      this.emitStatus();
      return { ok: false, error: msg };
    }
  }

  async start(): Promise<{ ok: boolean; status: TelegramBridgeStatus; error?: string }> {
    if (this.running) {
      return { ok: true, status: this.getStatus() };
    }
    const cfg = this.getConfig();
    if (!cfg.botToken.trim()) {
      const error = "Configure a Telegram Bot Token first.";
      this.lastError = error;
      this.emitStatus();
      return { ok: false, status: this.getStatus(), error };
    }

    const check = await this.testConnection(cfg.botToken);
    if (!check.ok) {
      return { ok: false, status: this.getStatus(), error: check.error };
    }

    this.opts.settings.update((s) => ({
      ...s,
      telegram: {
        ...this.getConfig(),
        enabled: true,
        botUsername: check.username ?? this.botUsername,
      },
    }));

    this.running = true;
    this.lastError = "";
    this.abortController = new AbortController();
    this.appendLog(`Bridge started as @${this.botUsername} (long-polling)`);
    this.emitStatus();

    const signal = this.abortController.signal;
    this.loopPromise = this.pollLoop(signal).finally(() => {
      if (this.abortController?.signal === signal) {
        this.running = false;
        this.abortController = null;
        this.emitStatus();
      }
    });

    return { ok: true, status: this.getStatus() };
  }

  stop(): TelegramBridgeStatus {
    this.opts.settings.update((s) => ({
      ...s,
      telegram: {
        ...this.getConfig(),
        enabled: false,
      },
    }));
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.running) {
      this.running = false;
      this.appendLog("Bridge stopped.");
    }
    this.emitStatus();
    return this.getStatus();
  }

  /**
   * Stops the active loop without modifying the persisted `enabled` flag
   * (used during app shutdown so auto-start remains intact on next launch).
   */
  dispose(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.running = false;
  }

  /**
   * Processes one update directly (also convenient for deterministic unit tests).
   */
  async handleIncomingMessage(msg: TelegramIncomingMessage, signal?: AbortSignal): Promise<void> {
    const cfg = this.getConfig();
    const allowed = parseTelegramAllowedIds(cfg.allowedChatIds);
    if (allowed.size > 0 && !allowed.has(msg.chatId)) {
      this.appendLog(`Blocked unauthorized chat ${msg.chatId} (${msg.fromName})`);
      this.emitStatus();
      return;
    }

    this.appendLog(`<- [${msg.chatId}] ${msg.fromName}: ${msg.text.slice(0, 120)}`);
    this.emitStatus();

    const lower = msg.text.trim().toLowerCase();
    if (lower === "/clear") {
      this.chatSessions.delete(msg.chatId);
      await this.sendTextChunks(cfg.botToken, msg.chatId, "Session context cleared.", signal);
      this.messagesHandled++;
      this.emitStatus();
      return;
    }

    if (lower === "/start" || lower === "/status") {
      const target = this.resolveActiveProviderAndModel();
      const turns = this.chatSessions.get(msg.chatId)?.length ?? 0;
      const modelLabel = target ? `${target.provider.name} / ${target.modelId}` : "Not configured";
      const reply = [
        `InvokerKX3 Desktop Bridge (@${this.botUsername || "bot"})`,
        `Active AI: ${modelLabel}`,
        `Session memory: ${turns} turns`,
        `Commands: /status, /clear`,
      ].join("\n");
      await this.sendTextChunks(cfg.botToken, msg.chatId, reply, signal);
      this.messagesHandled++;
      this.emitStatus();
      return;
    }

    await this.sendTyping(cfg.botToken, msg.chatId, signal).catch(() => undefined);

    const target = this.resolveActiveProviderAndModel();
    if (!target) {
      const errReply = "No AI provider or Local GGUF model is configured in InvokerKX3 Desktop yet.";
      await this.sendTextChunks(cfg.botToken, msg.chatId, errReply, signal);
      this.appendLog(`-> [${msg.chatId}] skipped (no active model)`);
      this.emitStatus();
      return;
    }

    const history = this.chatSessions.get(msg.chatId) ?? [];
    const turns: ChatTurn[] = [
      { role: "system", content: cfg.systemPrefix },
      ...history,
      { role: "user", content: msg.text },
    ];

    let replyText = "";
    try {
      for await (const ev of this.opts.completions.stream(
        target.provider,
        {
          model: target.modelId,
          turns,
          tools: [],
        },
        signal,
      )) {
        if (ev.type === "content") {
          replyText += ev.text;
        }
      }
    } catch (err) {
      const errMsg = redactSecrets(err instanceof Error ? err.message : String(err));
      this.lastError = errMsg;
      this.appendLog(`AI error [${msg.chatId}]: ${errMsg}`);
      await this.sendTextChunks(cfg.botToken, msg.chatId, `InvokerKX3 error: ${errMsg}`, signal).catch(() => undefined);
      this.emitStatus();
      return;
    }

    const finalText = redactSecrets(replyText.trim() || "(Empty response)");
    const updatedHistory: ChatTurn[] = [
      ...history,
      { role: "user" as const, content: msg.text },
      { role: "assistant" as const, content: finalText },
    ].slice(-MAX_SESSION_TURNS);
    this.chatSessions.set(msg.chatId, updatedHistory);

    await this.sendTextChunks(cfg.botToken, msg.chatId, finalText, signal);
    this.messagesHandled++;
    this.lastError = "";
    this.appendLog(`-> [${msg.chatId}] replied (${finalText.length} chars via ${target.modelId})`);
    this.emitStatus();
  }

  private resolveActiveProviderAndModel(): { provider: ProviderProfile; modelId: string } | null {
    const s = this.opts.settings.get();
    if (s.activeSelection) {
      const provider = s.providers.find((p) => p.id === s.activeSelection!.providerId);
      if (provider && s.activeSelection.modelId) {
        return { provider, modelId: s.activeSelection.modelId };
      }
    }

    // Fallback to installed local GGUF model if available
    const installedLocal = this.opts.localModels?.listModels() ?? [];
    if (installedLocal.length > 0) {
      const localProvider = s.providers.find((p) => p.id === LOCAL_PROVIDER_ID || p.format === "LOCAL_GGUF");
      if (localProvider) {
        return { provider: localProvider, modelId: installedLocal[0].id };
      }
    }

    // Fallback to first configured cloud provider with remembered model
    for (const provider of s.providers) {
      const hasAuth = Boolean(provider.apiKey.trim() || provider.chatGptAuth?.accessToken?.trim());
      if (!hasAuth) continue;
      const remembered = s.rememberedModels[provider.id]?.modelId;
      if (remembered) return { provider, modelId: remembered };
    }
    return null;
  }

  private async pollLoop(signal: AbortSignal): Promise<void> {
    while (!signal.aborted && this.running) {
      const cfg = this.getConfig();
      const token = cfg.botToken.trim();
      if (!token) {
        this.lastError = "Bot token cleared.";
        this.running = false;
        break;
      }

      try {
        const url = `${this.apiBaseUrl}/bot${encodeURIComponent(token)}/getUpdates?timeout=${this.pollTimeoutSec}&offset=${this.offset}&allowed_updates=${encodeURIComponent('["message"]')}`;
        const res = await this.opts.http.fetchWithTimeout(url, {
          method: "GET",
          timeoutMs: (this.pollTimeoutSec + 10) * 1000,
          externalSignal: signal,
        });
        if (!res.ok) {
          throw new Error(`Telegram HTTP ${res.status}`);
        }
        const json = (await res.json()) as unknown;
        const updates = parseTelegramUpdates(json);
        for (const msg of updates) {
          if (msg.updateId >= this.offset) {
            this.offset = msg.updateId + 1;
          }
          if (signal.aborted) break;
          await this.handleIncomingMessage(msg, signal);
        }
      } catch (err) {
        if (signal.aborted) break;
        const msg = redactSecrets(err instanceof Error ? err.message : String(err));
        this.lastError = msg;
        this.appendLog(`Poll error: ${msg}`);
        this.emitStatus();
        await this.sleepCancellable(3000, signal);
      }
    }
  }

  private async fetchBotUsername(token: string): Promise<string | null> {
    const url = `${this.apiBaseUrl}/bot${encodeURIComponent(token)}/getMe`;
    const res = await this.opts.http.fetchWithTimeout(url, {
      method: "GET",
      timeoutMs: 12_000,
    });
    if (!res.ok) {
      throw new Error(`Telegram getMe failed with HTTP ${res.status}`);
    }
    const data = (await res.json()) as { ok?: boolean; result?: { username?: string }; description?: string };
    if (!data.ok || !data.result?.username) {
      throw new Error(data.description || "Invalid Telegram token");
    }
    return data.result.username;
  }

  private async sendTyping(token: string, chatId: number, signal?: AbortSignal): Promise<void> {
    const url = `${this.apiBaseUrl}/bot${encodeURIComponent(token)}/sendChatAction`;
    await this.opts.http.fetchWithTimeout(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, action: "typing" }),
      timeoutMs: 8_000,
      externalSignal: signal,
    });
  }

  private async sendTextChunks(token: string, chatId: number, text: string, signal?: AbortSignal): Promise<void> {
    const chunks = chunkTelegramMessage(text, MAX_TELEGRAM_MSG_LEN);
    const url = `${this.apiBaseUrl}/bot${encodeURIComponent(token)}/sendMessage`;
    for (const chunk of chunks) {
      if (signal?.aborted) break;
      const res = await this.opts.http.fetchWithTimeout(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: chunk,
          disable_web_page_preview: true,
        }),
        timeoutMs: 15_000,
        externalSignal: signal,
      });
      if (!res.ok) {
        throw new Error(`Telegram sendMessage HTTP ${res.status}`);
      }
    }
  }

  private appendLog(line: string): void {
    const stamp = new Date().toTimeString().slice(0, 8);
    const safe = redactSecrets(line);
    this.recentLog = [...this.recentLog.slice(-(MAX_LOG_LINES - 1)), `[${stamp}] ${safe}`];
  }

  private emitStatus(): void {
    this.opts.onStatusChanged?.(this.getStatus());
  }

  private sleepCancellable(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }
}
