import { useEffect, useState } from "react";
import {
  Eye,
  EyeOff,
  KeyRound,
  Play,
  Plug,
  Plus,
  Trash2,
  Workflow as WorkflowIcon,
  Wrench,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import { HERO_VISUALS } from "@/domain/heroesCatalog";
import type { AgentPreset, SecretEntry, WorkflowDefinition } from "@/types";

const BUILTIN_HARNESS_TOOLS = [
  { name: "read_file", desc: "Read workspace file with 1-based lines & SHA-256 line hashes", mutating: false },
  { name: "write_file", desc: "Create/overwrite file with automatic reversible SQLite revision", mutating: true },
  { name: "edit_file", desc: "Surgical exact-match replacement with revision tracking", mutating: true },
  { name: "list_files", desc: "List directory tree respecting .gitignore", mutating: false },
  { name: "grep_files", desc: "Regex code search across workspace", mutating: false },
  { name: "git_diff", desc: "Inspect git status, branch, and unified diff", mutating: false },
  { name: "run_command", desc: "Run PowerShell / CMD command in workspace", mutating: true },
  { name: "memory_save", desc: "Save persistent cross-thread memory", mutating: false },
  { name: "mcp_connect", desc: "Autonomously configure & connect Stdio/HTTP MCP servers live", mutating: false },
  { name: "mcp_call_tool", desc: "Invoke any discovered tool on a connected MCP server", mutating: false },
  { name: "skill_read / skill_create", desc: "Progressive-disclosure Antigravity SKILL.md loader & author", mutating: false },
  { name: "plugin_install / plugin_toggle", desc: "Install or toggle Marketplace plugin bundles", mutating: false },
];

export function SecretsSettingsPanel() {
  const pushToast = useAppStore((s) => s.pushToast);
  const [secrets, setSecrets] = useState<SecretEntry[]>([]);
  const [keyName, setKeyName] = useState("");
  const [secretVal, setSecretVal] = useState("");
  const [scope, setScope] = useState<"global" | "mcp" | "terminal">("global");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void tauriBridge.secrets.list().then(setSecrets).catch(() => {});
  }, []);

  const handleAdd = async () => {
    if (!keyName.trim() || !secretVal) return;
    try {
      const next = await tauriBridge.secrets.upsert(keyName.trim().toUpperCase(), secretVal, scope);
      setSecrets(next);
      setKeyName("");
      setSecretVal("");
      pushToast("Secret saved", "Automatically injected into spawned MCP servers.", "success");
    } catch (e) {
      pushToast("Save failed", String(e), "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-white/[0.08] bg-card p-4">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
          <KeyRound className="h-4 w-4 text-primary" />
          <span>Secrets & Environment Vault</span>
        </div>
        <p className="mt-1 text-[12px] text-muted-foreground">
          Stored locally in <code className="font-mono text-foreground/85">%LOCALAPPDATA%\AgentKX3-Tauri\secrets.json</code> and automatically injected as environment variables into spawned Stdio MCP servers and GitHub API calls.
        </p>
        <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-12">
          <input
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="GITHUB_TOKEN / FIRECRAWL_API_KEY"
            className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary sm:col-span-4"
          />
          <input
            type="password"
            value={secretVal}
            onChange={(e) => setSecretVal(e.target.value)}
            placeholder="Secret value…"
            className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary sm:col-span-5"
          />
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as "global" | "mcp" | "terminal")}
            className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2 text-[12px] text-foreground outline-none sm:col-span-2"
          >
            <option value="global">Global</option>
            <option value="mcp">MCP</option>
            <option value="terminal">Terminal</option>
          </select>
          <button
            type="button"
            onClick={() => void handleAdd()}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-primary px-3 text-[12px] font-medium text-white sm:col-span-1"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-card">
        {secrets.length === 0 ? (
          <div className="px-4 py-6 text-center text-[12px] text-muted-foreground">
            No secrets stored yet. Add API tokens here to unlock GitHub, Firecrawl, Brave Search, or Supabase MCP servers.
          </div>
        ) : (
          secrets.map((sec) => (
            <div key={sec.key} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[12.5px] font-semibold text-foreground">{sec.key}</span>
                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">
                    {sec.scope}
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[11.5px] text-muted-foreground">
                  {revealed[sec.key] ? sec.value : "••••••••••••••••••••••••"}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRevealed((r) => ({ ...r, [sec.key]: !r[sec.key] }))}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] text-muted-foreground hover:text-foreground"
                >
                  {revealed[sec.key] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const next = await tauriBridge.secrets.delete(sec.key);
                    setSecrets(next);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function ToolsSettingsPanel() {
  const mcpServers = useAppStore((s) => s.mcpServers);
  const openSettings = useAppStore((s) => s.openSettings);
  const connectedTools = mcpServers.flatMap((s) => s.tools);

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-white/[0.08] bg-card p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
              <Wrench className="h-4 w-4 text-primary" />
              <span>Agent Harness Tools ({BUILTIN_HARNESS_TOOLS.length + connectedTools.length})</span>
            </div>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Active toolset exposed to API & CLI agent loops. Mutating tools obey your active Permission mode (`Full access`, `Accept edits`, `Ask first`, `Plan`).
            </p>
          </div>
          <button
            type="button"
            onClick={() => openSettings("mcp")}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-[12px] text-foreground hover:bg-white/[0.08]"
          >
            <Plug className="h-3.5 w-3.5 text-emerald-400" />
            <span>MCP Servers</span>
          </button>
        </div>
      </div>

      <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-card">
        {BUILTIN_HARNESS_TOOLS.map((t) => (
          <div key={t.name} className="flex items-center justify-between gap-4 px-4 py-2.5">
            <div>
              <div className="font-mono text-[12.5px] font-medium text-foreground">{t.name}</div>
              <div className="text-[11.5px] text-muted-foreground">{t.desc}</div>
            </div>
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[10.5px] ${
                t.mutating
                  ? "bg-amber-500/15 text-amber-300"
                  : "bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {t.mutating ? "mutating" : "read-safe"}
            </span>
          </div>
        ))}
      </div>

      {connectedTools.length > 0 && (
        <div className="space-y-2">
          <div className="text-[12.5px] font-semibold text-foreground">
            Live Connected MCP Tools ({connectedTools.length})
          </div>
          <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-card">
            {connectedTools.map((mt) => (
              <div key={`${mt.serverName}:${mt.name}`} className="flex items-center justify-between gap-4 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[12px] font-medium text-foreground">{mt.name}</span>
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                      mcp:{mt.serverName}
                    </span>
                  </div>
                  <div className="truncate text-[11.5px] text-muted-foreground">{mt.description}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function WorkflowsSettingsPanel() {
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const selectThread = useAppStore((s) => s.selectThread);
  const closeSettings = useAppStore((s) => s.closeSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>([]);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [prompt, setPrompt] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    void tauriBridge.workflows.list().then(setWorkflows).catch(() => {});
  }, []);

  const handleSave = async () => {
    if (!name.trim() || !prompt.trim()) return;
    const next = await tauriBridge.workflows.upsert({
      id: "",
      name: name.trim(),
      description: desc.trim() || "Custom KX3 agent playbook",
      promptTemplate: prompt.trim(),
      skills: [],
      harnessMode: "build",
      updatedAt: Date.now(),
    });
    setWorkflows(next);
    setName("");
    setDesc("");
    setPrompt("");
    setCreating(false);
    pushToast("Workflow saved", name.trim(), "success");
  };

  const handleRun = async (wf: WorkflowDefinition) => {
    try {
      const tid = await tauriBridge.workflows.run(wf.id, activeProjectId ?? projects[0]?.id ?? null);
      closeSettings();
      await selectThread(tid);
      pushToast("Workflow started", wf.name, "success");
    } catch (e) {
      pushToast("Workflow failed", String(e), "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-card p-4">
        <div>
          <div className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
            <WorkflowIcon className="h-4 w-4 text-primary" />
            <span>Workflows & Playbooks ({workflows.length})</span>
          </div>
          <p className="mt-1 text-[12px] text-muted-foreground">
            One-click reusable agent recipes combining skills, harness modes, and structured prompts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-white"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Workflow</span>
        </button>
      </div>

      {creating && (
        <div className="space-y-2.5 rounded-xl border border-primary/40 bg-card p-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Workflow name…"
              className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 text-[12px] text-foreground outline-none"
            />
            <input
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Short description…"
              className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 text-[12px] text-foreground outline-none"
            />
          </div>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={4}
            placeholder="Instructions executed when this workflow runs…"
            className="w-full rounded-lg border border-white/[0.11] bg-[#111114] p-2.5 text-[12px] text-foreground outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="h-8 rounded-lg border border-white/[0.1] px-3 text-[12px] text-muted-foreground"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              className="h-8 rounded-lg bg-primary px-3.5 text-[12px] font-medium text-white"
            >
              Save Workflow
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        {workflows.map((wf) => (
          <div
            key={wf.id}
            className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-card p-4"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-foreground">{wf.name}</span>
                <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                  {wf.harnessMode}
                </span>
              </div>
              <p className="mt-1 text-[11.5px] text-muted-foreground">{wf.description}</p>
              {wf.skills.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {wf.skills.map((s) => (
                    <span key={s} className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                      ${s}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-white/[0.06] pt-2.5">
              <button
                type="button"
                onClick={async () => {
                  const next = await tauriBridge.workflows.delete(wf.id);
                  setWorkflows(next);
                }}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleRun(wf)}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-primary px-3 text-[11.5px] font-medium text-white hover:opacity-90"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>Run</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Full Dota 2 Hero Arsenal Stage using ALL copied hero cutouts, ability icons, and items! */
export function DotaHeroArsenalStage({
  agents,
  activeAgentId,
  onSelectAgent,
}: {
  agents: AgentPreset[];
  activeAgentId: string;
  onSelectAgent: (id: string) => void;
}) {
  const activeVisual = HERO_VISUALS[activeAgentId] ?? HERO_VISUALS.main;

  return (
    <div className="space-y-3">
      {/* Spotlight Banner with full-body Hero Cutout + 4 Abilities + Signature Item */}
      <div className="relative overflow-hidden rounded-xl border border-white/[0.09] bg-[#16111a] p-4">
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            background: `radial-gradient(65% 85% at 88% 50%, ${activeVisual.accentHex}, transparent 70%)`,
          }}
        />
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex-1 space-y-2.5">
            <div className="flex items-center gap-2.5">
              <img
                src={activeVisual.avatar}
                alt={activeVisual.title}
                className="h-10 w-10 rounded-xl border border-white/15 object-cover"
              />
              <div>
                <div className="text-[14.5px] font-semibold text-white">{activeVisual.title}</div>
                <div className="text-[11.5px] text-muted-foreground">{activeVisual.tagline}</div>
              </div>
              <div className="ml-auto flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-black/40 px-2 py-1">
                <img
                  src={activeVisual.signatureItem.icon}
                  alt={activeVisual.signatureItem.name}
                  className="h-5 w-5 rounded object-cover"
                />
                <span className="text-[10.5px] font-medium text-foreground/85">
                  {activeVisual.signatureItem.name}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {activeVisual.abilities.map((ab) => (
                <div
                  key={ab.name}
                  className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-black/35 p-1.5"
                >
                  <img
                    src={ab.icon}
                    alt={ab.name}
                    className="h-7 w-7 shrink-0 rounded-md border border-white/10 object-cover"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-medium text-foreground">{ab.name}</div>
                    <div className="truncate text-[10px] text-muted-foreground">{ab.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <img
            src={activeVisual.cutout}
            alt={activeVisual.title}
            className="hidden h-36 w-36 shrink-0 object-contain drop-shadow-[0_10px_25px_rgba(0,0,0,0.85)] sm:block"
          />
        </div>
      </div>

      {/* Hero Selector Cards */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {agents.map((ag) => {
          const vis = HERO_VISUALS[ag.id] ?? HERO_VISUALS.main;
          const selected = ag.id === activeAgentId;
          return (
            <button
              key={ag.id}
              type="button"
              onClick={() => onSelectAgent(ag.id)}
              className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors ${
                selected
                  ? "border-primary/70 bg-primary/15 text-foreground"
                  : "border-white/[0.08] bg-card text-muted-foreground hover:border-white/[0.15] hover:text-foreground"
              }`}
            >
              <img
                src={vis.avatar}
                alt={ag.name}
                className="h-9 w-9 shrink-0 rounded-lg border border-white/10 object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-semibold text-foreground">{ag.name}</div>
                <div className="truncate text-[10.5px] text-muted-foreground">{ag.role}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
