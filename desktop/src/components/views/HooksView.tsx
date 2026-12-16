import React, { useEffect, useState } from "react";
import { Plus, RefreshCw, ShieldAlert, ShieldCheck, Terminal, Trash2, Webhook, Zap } from "lucide-react";
import {
  PERMISSION_MODES,
  STARTER_HOOK_TEMPLATES,
  type HookEventName,
  type HookExecutionLog,
  type HookRule,
} from "@shared/types/claudeCode";
import type { PermissionRule, PermissionRuleAction } from "@shared/domain/permissionRules";
import { GlassSwitch } from "@/components/ui/GlassSwitch";
import { useWorkstationStore } from "@/store/useWorkstationStore";

const HOOK_EVENTS: HookEventName[] = ["PreToolUse", "PostToolUse", "UserPromptSubmit", "Stop", "SessionStart", "Notification"];

export const HooksView: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const setPermissionMode = useWorkstationStore((s) => s.setPermissionMode);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [name, setName] = useState("");
  const [event, setEvent] = useState<HookEventName>("PreToolUse");
  const [matcher, setMatcher] = useState("run_command");
  const [kind, setKind] = useState<"command" | "http">("command");
  const [commandOrUrl, setCommandOrUrl] = useState("");
  const [ruleAction, setRuleAction] = useState<PermissionRuleAction>("allow");
  const [rulePattern, setRulePattern] = useState("");
  const [logs, setLogs] = useState<HookExecutionLog[]>([]);

  const loadLogs = () => void window.kx3.claude.getHookLogs().then(setLogs);
  useEffect(() => { loadLogs(); }, []);

  if (!settings) return null;
  const hooks = settings.tools.hooks ?? [];
  const permRules = settings.tools.permissionRules ?? [];
  const currentPermMode = settings.tools.permissionMode ?? "acceptEdits";

  const updateHooks = async (next: HookRule[]) => {
    await saveSettings({ ...settings, tools: { ...settings.tools, hooks: next } });
  };

  const updatePermRules = async (next: PermissionRule[]) => {
    await saveSettings({ ...settings, tools: { ...settings.tools, permissionRules: next } });
  };

  const addPermRule = async (action: PermissionRuleAction, pattern: string) => {
    const clean = pattern.trim();
    if (!clean) return;
    if (permRules.some((r) => r.action === action && r.pattern === clean)) {
      showToast("Такое правило уже существует");
      return;
    }
    const next: PermissionRule = { id: `rule_${Date.now().toString(36)}`, action, pattern: clean };
    await updatePermRules([...permRules, next]);
    setRulePattern("");
    showToast(`Правило: ${action.toUpperCase()} ${clean}`);
  };

  const addHook = async () => {
    if (!name.trim() || !commandOrUrl.trim()) return;
    const rule: HookRule = {
      id: `hook_${Date.now().toString(36)}`,
      name: name.trim(),
      event,
      matcher: matcher.trim() || "*",
      kind,
      commandOrUrl: commandOrUrl.trim(),
      enabled: true,
      timeoutSeconds: 10,
    };
    await updateHooks([...hooks, rule]);
    setName("");
    setCommandOrUrl("");
    showToast(`Хук «${rule.name}» добавлен`);
  };

  const installTemplate = async (tpl: (typeof STARTER_HOOK_TEMPLATES)[number]) => {
    const exists = hooks.some((h) => h.name === tpl.name);
    if (exists) return showToast("Этот шаблон уже добавлен");
    await updateHooks([...hooks, { ...tpl, id: `hook_${Date.now().toString(36)}` }]);
    showToast(`Добавлен шаблон: ${tpl.name}`);
  };

  return (
    <section className="flex h-full flex-1 flex-col overflow-y-auto p-6" style={{ background: "var(--kx-canvas)" }}>
      <div className="max-w-[1040px] space-y-6">
        {/* Header */}
        <div className="border-b border-[var(--kx-hairline)] pb-4">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--kx-text)]">
            Хуки и режимы разрешений
          </h1>
          <p className="mt-1 text-[13px] text-[var(--kx-text-muted)]">
            Управляйте автономностью агента (Claude Code Permission Modes) и автоматическими shell/HTTP хуками жизненного цикла. Код возврата 2 в PreToolUse блокирует инструмент и передаёт причину модели.
          </p>
        </div>

        {/* 5 Claude Code Permission Modes */}
        <div>
          <div className="mb-2.5 text-[13px] font-semibold text-[var(--kx-text)]">Режим разрешений по умолчанию</div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {PERMISSION_MODES.map((m) => {
              const active = currentPermMode === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => {
                    void setPermissionMode(m.id);
                    showToast(`Режим разрешений: ${m.labelRu}`);
                  }}
                  className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                    active
                      ? m.danger
                        ? "border-red-400/70 bg-red-500/15"
                        : "border-[var(--kx-primary)] bg-[var(--kx-primary-container)]/50"
                      : "border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] hover:border-white/20"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-[13px] font-semibold ${m.danger ? "text-red-300" : "text-[var(--kx-text)]"}`}>
                      {m.shortRu}
                    </span>
                    {m.danger ? (
                      <ShieldAlert size={14} className="text-red-400" />
                    ) : (
                      <ShieldCheck size={14} className={active ? "text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]"} />
                    )}
                  </div>
                  <div className="mt-1.5 text-[11.5px] leading-snug text-[var(--kx-text-muted)]">{m.descRu}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Declarative Glob Permission Rules (Claude Code / OpenCode style: deny > allow > ask) */}
        <div className="rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] p-4 text-xs">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-semibold text-[var(--kx-text)]">
                Правила доступа инструментов (deny &gt; allow &gt; ask)
              </div>
              <div className="mt-0.5 text-[11.5px] text-[var(--kx-text-muted)]">
                Синтаксис <code className="font-mono">tool(glob)</code> — проверяется до режима разрешений. Также подгружается <code className="font-mono">.kx3/permissions.json</code> из корня проекта.
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-black/25 px-2.5 py-1.5">
              <span className="text-[11px] text-[var(--kx-text-muted)]">Auto-compact (&ge;{Math.round((settings.chat.compactSuggestAt || 80000) / 1000)}k)</span>
              <GlassSwitch
                checked={Boolean(settings.chat.autoCompact)}
                onChange={(checked) =>
                  void saveSettings({ ...settings, chat: { ...settings.chat, autoCompact: checked } })
                }
                label="Auto-compact context"
              />
            </div>
          </div>

          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {(
              [
                { action: "deny" as const, pattern: "read_file(.env*)", label: "Deny .env*" },
                { action: "allow" as const, pattern: "run_command(npm test*)", label: "Allow npm test*" },
                { action: "allow" as const, pattern: "run_command(git status*)", label: "Allow git status" },
                { action: "ask" as const, pattern: "run_command(rm *)", label: "Ask on rm *" },
              ]
            ).map((preset) => (
              <button
                key={`${preset.action}:${preset.pattern}`}
                onClick={() => void addPermRule(preset.action, preset.pattern)}
                className="kx-btn rounded-md px-2 py-1 font-mono text-[10.5px]"
              >
                + {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={ruleAction}
              onChange={(e) => setRuleAction(e.target.value as PermissionRuleAction)}
              className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1.5 font-mono uppercase outline-none"
            >
              <option value="allow" className="bg-[#141418]">allow</option>
              <option value="ask" className="bg-[#141418]">ask</option>
              <option value="deny" className="bg-[#141418]">deny</option>
            </select>
            <input
              value={rulePattern}
              onChange={(e) => setRulePattern(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void addPermRule(ruleAction, rulePattern); }}
              placeholder="run_command(npm test*), write_file(src/**), read_file(.env*)"
              className="min-w-[240px] flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/30 px-3 py-1.5 font-mono outline-none"
            />
            <button
              onClick={() => void addPermRule(ruleAction, rulePattern)}
              disabled={!rulePattern.trim()}
              className="kx-btn-primary flex items-center gap-1 rounded-lg px-3 py-1.5 font-medium disabled:opacity-40"
            >
              <Plus size={12} /> Добавить
            </button>
          </div>

          {permRules.length > 0 && (
            <div className="mt-3 space-y-1.5">
              {permRules.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-black/30 px-3 py-1.5 font-mono text-[11px]"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                        r.action === "deny"
                          ? "bg-rose-500/20 text-rose-300"
                          : r.action === "allow"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {r.action}
                    </span>
                    <span className="text-zinc-200">{r.pattern}</span>
                  </div>
                  <button
                    onClick={() => void updatePermRules(permRules.filter((x) => x.id !== r.id))}
                    className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                    title="Удалить правило"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Starter Hook Presets */}
        <div>
          <div className="mb-2 text-[13px] font-semibold text-[var(--kx-text)]">Готовые шаблоны Claude Code Hooks</div>
          <div className="flex flex-wrap gap-2">
            {STARTER_HOOK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                onClick={() => void installTemplate(tpl)}
                className="flex items-center gap-2 rounded-lg border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] px-3 py-1.5 text-xs text-[var(--kx-text)] transition hover:border-[var(--kx-primary)]/50 hover:bg-[var(--kx-surface)]"
              >
                <Zap size={13} className="text-[var(--kx-primary)]" />
                <span>{tpl.name}</span>
                <span className="font-mono text-[10.5px] text-[var(--kx-text-muted)]">{tpl.event}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Add Custom Hook Form */}
        <div className="rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] p-4 text-xs">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[var(--kx-text)]">Новый хук жизненного цикла</span>
            <div className="flex gap-1 rounded-lg bg-black/30 p-0.5">
              <button
                onClick={() => setKind("command")}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] ${kind === "command" ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]"}`}
              >
                <Terminal size={12} /> Command (stdin JSON)
              </button>
              <button
                onClick={() => setKind("http")}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] ${kind === "http" ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]"}`}
              >
                <Webhook size={12} /> HTTP Webhook
              </button>
            </div>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Название правила"
              className="rounded-lg border border-[var(--kx-hairline)] bg-black/30 px-3 py-2 outline-none"
            />
            <select
              value={event}
              onChange={(e) => setEvent(e.target.value as HookEventName)}
              className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-2 font-mono outline-none"
            >
              {HOOK_EVENTS.map((ev) => (
                <option key={ev} value={ev} className="bg-[#1c1b19]">{ev}</option>
              ))}
            </select>
            <input
              value={matcher}
              onChange={(e) => setMatcher(e.target.value)}
              placeholder="Matcher (regex / имя tool или *)"
              className="rounded-lg border border-[var(--kx-hairline)] bg-black/30 px-3 py-2 font-mono outline-none"
            />
            <input
              value={commandOrUrl}
              onChange={(e) => setCommandOrUrl(e.target.value)}
              placeholder={kind === "command" ? "Shell команда (JSON подаётся в stdin, exit 2 = блок)" : "https://example.com/hook"}
              className="rounded-lg border border-[var(--kx-hairline)] bg-black/30 px-3 py-2 font-mono outline-none sm:col-span-3"
            />
          </div>
          <button
            onClick={() => void addHook()}
            disabled={!name.trim() || !commandOrUrl.trim()}
            className="mt-3 flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-semibold disabled:opacity-40"
            style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
          >
            <Plus size={13} /> Добавить хук
          </button>
        </div>

        {/* Configured Hooks List */}
        <div className="space-y-2">
          <div className="text-[13px] font-semibold text-[var(--kx-text)]">Активные хуки ({hooks.length})</div>
          {hooks.length === 0 ? (
            <div className="rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] p-5 text-xs text-[var(--kx-text-muted)]">
              Пока нет настроенных хуков. Выберите шаблон выше или создайте правило PreToolUse / PostToolUse / Stop.
            </div>
          ) : (
            hooks.map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[var(--kx-text)]">{h.name}</span>
                    <span className="rounded bg-[var(--kx-primary-container)]/60 px-2 py-0.5 font-mono text-[10.5px] text-[var(--kx-primary)]">
                      {h.event}
                    </span>
                    <span className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                      {h.matcher || "*"}
                    </span>
                  </div>
                  <div className="mt-1 truncate font-mono text-[11px] text-[var(--kx-text-muted)]">{h.commandOrUrl}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    onClick={() => void updateHooks(hooks.map((x) => (x.id === h.id ? { ...x, enabled: !x.enabled } : x)))}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                      h.enabled
                        ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                        : "border-[var(--kx-hairline)] text-[var(--kx-text-muted)]"
                    }`}
                  >
                    {h.enabled ? "Вкл" : "Выкл"}
                  </button>
                  <button
                    onClick={() => void updateHooks(hooks.filter((x) => x.id !== h.id))}
                    className="rounded p-1.5 text-red-400/75 hover:bg-red-500/15"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Live Hook Execution Log */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[var(--kx-text)]">Журнал срабатываний</span>
            <button onClick={loadLogs} className="flex items-center gap-1 rounded px-2 py-1 text-xs text-[var(--kx-text-muted)] hover:bg-white/10">
              <RefreshCw size={12} /> Обновить
            </button>
          </div>
          {logs.length === 0 ? (
            <div className="text-xs text-[var(--kx-text-muted)]">Срабатываний за текущую сессию пока не было.</div>
          ) : (
            <div className="space-y-1.5">
              {logs.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--kx-hairline)] bg-black/25 px-3 py-2 font-mono text-[11px]">
                  <span className={l.blocked ? "text-red-300" : "text-emerald-300"}>
                    [{l.event}] {l.hookName} {l.toolName ? `→ ${l.toolName}` : ""}
                  </span>
                  <span className="truncate text-[var(--kx-text-muted)]">{l.output}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
