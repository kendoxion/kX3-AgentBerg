import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Package,
  Play,
  Plug,
  PlugZap,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Unplug,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import type { MarketplaceItem, McpServerState, PluginItem, SkillDetail, SkillItem } from "@/types";

function Switch({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[20px] w-[36px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 ${
        checked ? "bg-primary" : "bg-white/[0.14]"
      } ${disabled ? "cursor-not-allowed opacity-40" : ""}`}
    >
      <span
        className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow transition-transform duration-150 ${
          checked ? "translate-x-[19px]" : "translate-x-[3px]"
        }`}
      />
    </button>
  );
}

function sourceBadgeStyle(source: string): string {
  if (source === "kx3") return "border-primary/40 bg-primary/15 text-primary";
  if (source === "workspace") return "border-emerald-500/35 bg-emerald-500/10 text-emerald-300";
  if (source.startsWith("plugin")) return "border-sky-500/35 bg-sky-500/10 text-sky-300";
  return "border-white/[0.12] bg-white/[0.04] text-muted-foreground";
}

// ============================================================================
// 1. SKILLS PANEL (Antigravity Progressive-Disclosure SKILL.md Engine)
// ============================================================================

export function SkillsSettingsPanel() {
  const skills = useAppStore((s) => s.skills);
  const extensionsState = useAppStore((s) => s.extensionsState);
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const refreshExtensions = useAppStore((s) => s.refreshExtensions);
  const pushToast = useAppStore((s) => s.pushToast);

  const activeWorkspace = projects.find((p) => p.id === activeProjectId)?.path ?? null;

  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"all" | "kx3" | "workspace" | "plugin" | "antigravity">("all");
  const [creating, setCreating] = useState(false);
  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formScope, setFormScope] = useState<"global" | "workspace">("global");
  const [formBody, setFormBody] = useState("# Instructions\n\n1. Inspect relevant files first.\n2. Apply minimal verified changes.\n");
  const [viewing, setViewing] = useState<SkillDetail | null>(null);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return skills.filter((s) => {
      if (sourceFilter !== "all" && s.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        (s.pluginId?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [skills, query, sourceFilter]);

  const enabledCount = skills.filter((s) => s.enabled).length;

  const openSkillDetail = async (item: SkillItem) => {
    try {
      const detail = await tauriBridge.extensions.readSkill(item.id, activeWorkspace);
      setViewing(detail);
    } catch (err) {
      pushToast("Read skill failed", String(err), "error");
    }
  };

  const handleSaveSkill = async () => {
    if (!formName.trim()) {
      pushToast("Skill name required", "Enter a slug name like code-review", "error");
      return;
    }
    setSaving(true);
    try {
      const saved = await tauriBridge.extensions.saveSkill({
        name: formName.trim(),
        description: formDesc.trim() || "Custom KX3 Code agent skill",
        body: formBody,
        scope: formScope,
        workspace: activeWorkspace,
      });
      await refreshExtensions();
      setCreating(false);
      setFormName("");
      setFormDesc("");
      pushToast("Skill saved", `$${saved.id} is ready in the composer`, "success");
    } catch (err) {
      pushToast("Save skill failed", String(err), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-xl border border-white/[0.08] bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
              <Sparkles className="h-4 w-4 text-primary" />
              <span>Agent Skills</span>
              <span className="rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                {enabledCount} / {skills.length} active
              </span>
            </div>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Antigravity-compatible <code className="font-mono text-foreground/85">SKILL.md</code> workflows with progressive disclosure. Trigger any skill directly in chat with <code className="font-mono text-primary">$skill-name</code>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-black/25 px-2.5 py-1.5 text-[11.5px] text-muted-foreground">
              <span>Sync Antigravity</span>
              <Switch
                checked={extensionsState?.syncAntigravity ?? true}
                onChange={async (v) => {
                  await tauriBridge.extensions.setSyncAntigravity(v);
                  await refreshExtensions();
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Skill</span>
            </button>
          </div>
        </div>
      </div>

      {/* Create Skill Drawer */}
      {creating && (
        <div className="space-y-3 rounded-xl border border-primary/35 bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-foreground">Create SKILL.md</span>
            <button type="button" onClick={() => setCreating(false)} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <input
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="Skill slug (e.g. rust-audit)"
              className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
            />
            <select
              value={formScope}
              onChange={(e) => setFormScope(e.target.value as "global" | "workspace")}
              className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 text-[12px] text-foreground outline-none"
            >
              <option value="global">Global (KX3 Code)</option>
              <option value="workspace" disabled={!activeWorkspace}>
                Workspace (.agents/skills)
              </option>
            </select>
            <input
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="When should the agent activate this skill?"
              className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 text-[12px] text-foreground outline-none focus:border-primary"
            />
          </div>
          <textarea
            value={formBody}
            onChange={(e) => setFormBody(e.target.value)}
            rows={7}
            className="w-full rounded-lg border border-white/[0.11] bg-[#111114] p-3 font-mono text-[12px] text-foreground outline-none focus:border-primary"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="h-8 rounded-lg border border-white/[0.1] px-3 text-[12px] text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveSkill()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[12px] font-medium text-white disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save SKILL.md</span>
            </button>
          </div>
        </div>
      )}

      {/* Search & Filter Row */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search skills by name, description, or plugin..."
            className="h-8 w-full rounded-lg border border-white/[0.09] bg-card pl-8 pr-3 text-[12.5px] text-foreground placeholder:text-muted-foreground/70 outline-none focus:border-primary/60"
          />
        </div>
        <div className="flex items-center gap-1">
          {(["all", "kx3", "workspace", "plugin", "antigravity"] as const).map((src) => (
            <button
              key={src}
              type="button"
              onClick={() => setSourceFilter(src)}
              className={`h-8 rounded-lg border px-2.5 text-[11.5px] capitalize transition-colors ${
                sourceFilter === src
                  ? "border-primary/60 bg-primary/15 text-foreground"
                  : "border-white/[0.08] bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              {src}
            </button>
          ))}
        </div>
      </div>

      {/* Skill Inspector Modal / Card */}
      {viewing && (
        <div className="rounded-xl border border-white/[0.12] bg-[#141017] p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[13px] font-semibold text-primary">${viewing.item.id}</span>
                <span className={`rounded border px-1.5 py-0.5 text-[10px] ${sourceBadgeStyle(viewing.item.source)}`}>
                  {viewing.item.pluginId ? `plugin:${viewing.item.pluginId}` : viewing.item.source}
                </span>
              </div>
              <div className="mt-0.5 truncate font-mono text-[10.5px] text-muted-foreground">{viewing.item.path}</div>
            </div>
            <button type="button" onClick={() => setViewing(null)} className="rounded-md p-1 text-muted-foreground hover:bg-white/10 hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
          <pre className="max-h-72 overflow-auto rounded-lg border border-white/[0.06] bg-black/50 p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-foreground/90">
            {viewing.content}
          </pre>
        </div>
      )}

      {/* Skills List */}
      <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-card">
        {filtered.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12.5px] text-muted-foreground">
            No skills match the current filter. Click <strong className="text-foreground">New Skill</strong> or install a plugin from Marketplace.
          </div>
        ) : (
          filtered.slice(0, 120).map((sk) => (
            <div key={`${sk.source}:${sk.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-white/[0.02]">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[12.5px] font-medium text-foreground">${sk.id}</span>
                  <span className={`rounded border px-1.5 py-0.5 text-[10px] ${sourceBadgeStyle(sk.source)}`}>
                    {sk.pluginId ? `plugin:${sk.pluginId}` : sk.source}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground">
                  {sk.description}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  title="Inspect SKILL.md"
                  onClick={() => void openSkillDetail(sk)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
                >
                  <Eye className="h-3.5 w-3.5" />
                </button>
                {sk.editable && (
                  <button
                    type="button"
                    title="Delete skill"
                    onClick={async () => {
                      try {
                        await tauriBridge.extensions.deleteSkill(sk.id, activeWorkspace);
                        await refreshExtensions();
                        pushToast("Skill deleted", sk.id, "info");
                      } catch (err) {
                        pushToast("Delete failed", String(err), "error");
                      }
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
                <Switch
                  checked={sk.enabled}
                  onChange={async (v) => {
                    await tauriBridge.extensions.toggleSkill(sk.id, v);
                    await refreshExtensions();
                  }}
                />
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 2. PLUGINS PANEL (Antigravity Plugins Manager + Marketplace)
// ============================================================================

export function PluginsSettingsPanel() {
  const plugins = useAppStore((s) => s.plugins);
  const marketplace = useAppStore((s) => s.marketplace);
  const extensionsState = useAppStore((s) => s.extensionsState);
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const refreshExtensions = useAppStore((s) => s.refreshExtensions);
  const pushToast = useAppStore((s) => s.pushToast);

  const activeWorkspace = projects.find((p) => p.id === activeProjectId)?.path ?? null;

  const [tab, setTab] = useState<"installed" | "marketplace">("installed");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>(["All"]);
    marketplace.forEach((m) => set.add(m.category));
    return Array.from(set);
  }, [marketplace]);

  const filteredPlugins = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return plugins;
    return plugins.filter(
      (p) =>
        p.id.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.skillNames.some((s) => s.toLowerCase().includes(q)) ||
        p.mcpServerNames.some((m) => m.toLowerCase().includes(q)),
    );
  }, [plugins, query]);

  const filteredMarket = useMemo(() => {
    const q = query.trim().toLowerCase();
    return marketplace.filter((m) => {
      if (category !== "All" && m.category !== category) return false;
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [marketplace, query, category]);

  const handleInstall = async (item: MarketplaceItem) => {
    setBusyId(item.id);
    try {
      if (item.kind === "mcp" && item.transport) {
        const rep = await tauriBridge.mcp.autoConnect(item.id, item.id, null, activeWorkspace);
        await refreshExtensions();
        pushToast(
          rep.ok ? `Connected ${item.name}` : `Saved ${item.name}`,
          rep.message,
          rep.ok ? "success" : "info",
        );
      } else {
        const pl = await tauriBridge.extensions.installPlugin(item.id, activeWorkspace);
        await refreshExtensions();
        pushToast("Plugin installed", `${pl.name} (${pl.skillNames.length} skills)`, "success");
      }
    } catch (err) {
      pushToast("Install failed", String(err), "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleImportAntigravity = async () => {
    setImporting(true);
    try {
      const rep = await tauriBridge.extensions.importFromAntigravity(activeWorkspace);
      await refreshExtensions();
      pushToast("Antigravity synced", rep.message, "success");
    } catch (err) {
      pushToast("Sync failed", String(err), "error");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-xl border border-white/[0.08] bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
              <Package className="h-4 w-4 text-primary" />
              <span>Plugins & Marketplace</span>
            </div>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Namespaced Antigravity bundles combining Skills, Rules, Hooks, and MCP servers. Automatically reads <code className="font-mono text-foreground/85">~/.gemini/config/plugins</code> read-only.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-black/25 px-2.5 py-1.5 text-[11.5px] text-muted-foreground">
              <span>Sync Antigravity</span>
              <Switch
                checked={extensionsState?.syncAntigravity ?? true}
                onChange={async (v) => {
                  await tauriBridge.extensions.setSyncAntigravity(v);
                  await refreshExtensions();
                }}
              />
            </label>
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImportAntigravity()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-[12px] text-foreground hover:bg-white/[0.08]"
            >
              {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              <span>Import Antigravity</span>
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="mt-3.5 flex items-center gap-2 border-t border-white/[0.06] pt-3">
          <button
            type="button"
            onClick={() => setTab("installed")}
            className={`rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
              tab === "installed"
                ? "bg-white/[0.1] text-foreground"
                : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
            }`}
          >
            Installed ({plugins.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("marketplace")}
            className={`rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
              tab === "marketplace"
                ? "bg-primary/20 text-foreground"
                : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
            }`}
          >
            Marketplace ({marketplace.length})
          </button>
          <div className="relative ml-auto w-60">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tab === "installed" ? "Filter installed plugins..." : "Search marketplace..."}
              className="h-8 w-full rounded-lg border border-white/[0.09] bg-[#111114] pl-8 pr-2.5 text-[12px] text-foreground placeholder:text-muted-foreground/70 outline-none focus:border-primary/60"
            />
          </div>
        </div>
      </div>

      {tab === "installed" ? (
        <div className="space-y-2">
          {filteredPlugins.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-card px-4 py-8 text-center text-[12.5px] text-muted-foreground">
              No plugins installed yet. Switch to the <button type="button" onClick={() => setTab("marketplace")} className="text-primary underline">Marketplace</button> tab or enable Sync Antigravity.
            </div>
          ) : (
            filteredPlugins.map((pl: PluginItem) => {
              const expanded = expandedId === pl.id;
              return (
                <div
                  key={`${pl.source}:${pl.id}`}
                  className="overflow-hidden rounded-xl border border-white/[0.08] bg-card"
                >
                  <div className="flex items-start justify-between gap-4 px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : pl.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {expanded ? (
                          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                        )}
                        <span className="text-[13px] font-semibold text-foreground">{pl.name}</span>
                        {pl.version && (
                          <span className="font-mono text-[10.5px] text-muted-foreground">v{pl.version}</span>
                        )}
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] ${sourceBadgeStyle(pl.source)}`}>
                          {pl.source}
                        </span>
                        {pl.skillNames.length > 0 && (
                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {pl.skillNames.length} skills
                          </span>
                        )}
                        {pl.mcpServerNames.length > 0 && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            {pl.mcpServerNames.length} MCP
                          </span>
                        )}
                        {pl.ruleFiles.length > 0 && (
                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {pl.ruleFiles.length} rules
                          </span>
                        )}
                      </div>
                      <p className="mt-1 pl-5 text-[12px] text-muted-foreground">{pl.description}</p>
                    </button>

                    <div className="flex shrink-0 items-center gap-2">
                      {pl.removable && (
                        <button
                          type="button"
                          title="Uninstall plugin"
                          onClick={async () => {
                            await tauriBridge.extensions.uninstallPlugin(pl.id);
                            await refreshExtensions();
                            pushToast("Plugin removed", pl.name, "info");
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <Switch
                        checked={pl.enabled}
                        onChange={async (v) => {
                          await tauriBridge.extensions.togglePlugin(pl.id, v);
                          await refreshExtensions();
                        }}
                      />
                    </div>
                  </div>

                  {expanded && (
                    <div className="space-y-2.5 border-t border-white/[0.06] bg-black/25 px-4 py-3 text-[11.5px]">
                      <div className="font-mono text-[10.5px] text-muted-foreground">Path: {pl.path}</div>
                      {pl.skillNames.length > 0 && (
                        <div>
                          <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground">
                            Bundled Skills
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {pl.skillNames.map((sn) => (
                              <span key={sn} className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-foreground/90">
                                ${sn}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      {pl.mcpServerNames.length > 0 && (
                        <div>
                          <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground">
                            Bundled MCP Servers
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {pl.mcpServerNames.map((mn) => (
                              <span key={mn} className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                                {mn}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      {pl.suggestedPrompts.length > 0 && (
                        <div>
                          <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground">
                            Suggested Prompts
                          </div>
                          <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
                            {pl.suggestedPrompts.map((sp, i) => (
                              <li key={i}>{sp}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Category pills */}
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-lg border px-2.5 py-1 text-[11.5px] transition-colors ${
                  category === cat
                    ? "border-primary/60 bg-primary/15 text-foreground"
                    : "border-white/[0.08] bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {filteredMarket.map((item) => {
              const isBusy = busyId === item.id;
              return (
                <div
                  key={item.id}
                  className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-card p-3.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {item.kind === "mcp" ? (
                          <Plug className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Package className="h-3.5 w-3.5 text-primary" />
                        )}
                        <span className="text-[13px] font-semibold text-foreground">{item.name}</span>
                      </div>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                        {item.transport ?? item.kind}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
                      {item.description}
                    </p>
                    {item.envKeys.length > 0 && (
                      <div className="mt-2 font-mono text-[10.5px] text-amber-300/85">
                        Env: {item.envKeys.join(", ")}
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5">
                    <span className="text-[11px] text-muted-foreground">{item.category}</span>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleInstall(item)}
                      className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors ${
                        item.installed
                          ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                          : "bg-primary text-white hover:opacity-90"
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : item.installed ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Plus className="h-3 w-3" />
                      )}
                      <span>
                        {isBusy
                          ? "Connecting..."
                          : item.installed
                            ? item.kind === "mcp"
                              ? "Reconnect"
                              : "Installed"
                            : item.kind === "mcp"
                              ? "Connect MCP"
                              : "Install"}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 3. MCP SERVERS PANEL (Live Stdio + Streamable HTTP + Chat Auto-Connect)
// ============================================================================

const QUICK_MCP_PRESETS = [
  { id: "context7", label: "Context7" },
  { id: "filesystem", label: "Filesystem" },
  { id: "memory", label: "Memory" },
  { id: "sequential-thinking", label: "Thinking" },
  { id: "playwright", label: "Playwright" },
  { id: "github", label: "GitHub" },
  { id: "figma", label: "Figma" },
  { id: "cloudflare", label: "Cloudflare" },
];

export function McpSettingsPanel() {
  const mcpServers = useAppStore((s) => s.mcpServers);
  const extensionsState = useAppStore((s) => s.extensionsState);
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const refreshExtensions = useAppStore((s) => s.refreshExtensions);
  const pushToast = useAppStore((s) => s.pushToast);

  const activeWorkspace = projects.find((p) => p.id === activeProjectId)?.path ?? null;

  const [quickSpec, setQuickSpec] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);
  const [busyServer, setBusyServer] = useState<string | null>(null);
  const [oauthBusyServer, setOauthBusyServer] = useState<string | null>(null);
  const [expandedServer, setExpandedServer] = useState<string | null>(null);
  const [authFormServer, setAuthFormServer] = useState<string | null>(null);
  const [authHeaderName, setAuthHeaderName] = useState("Authorization");
  const [authHeaderValue, setAuthHeaderValue] = useState("");

  // Add Custom Server state
  const [showAddForm, setShowAddForm] = useState(false);
  const [addName, setAddName] = useState("");
  const [addTransport, setAddTransport] = useState<"stdio" | "http">("stdio");
  const [addCmd, setAddCmd] = useState("npx");
  const [addArgs, setAddArgs] = useState("-y @modelcontextprotocol/server-memory");
  const [addUrl, setAddUrl] = useState("https://mcp.context7.com/mcp");
  const [addEnvText, setAddEnvText] = useState("");

  // Raw JSON editor state
  const [showRawJson, setShowRawJson] = useState(false);
  const [rawJson, setRawJson] = useState("");

  // Interactive Tool Tester state
  const [testingTool, setTestingTool] = useState<{ server: string; tool: string } | null>(null);
  const [toolArgsJson, setToolArgsJson] = useState("{}");
  const [toolResult, setToolResult] = useState<string | null>(null);
  const [toolRunning, setToolRunning] = useState(false);

  const connectedCount = mcpServers.filter((s) => s.status === "connected").length;
  const totalTools = mcpServers.reduce((acc, s) => acc + s.tools.length, 0);

  const handleAutoConnect = async (specInput?: string) => {
    const spec = (specInput ?? quickSpec).trim();
    if (!spec) return;
    setQuickBusy(true);
    try {
      const rep = await tauriBridge.mcp.autoConnect(spec, null, null, activeWorkspace);
      await refreshExtensions();
      setExpandedServer(rep.serverName);
      if (!specInput) setQuickSpec("");
      pushToast(
        rep.ok ? `MCP connected: ${rep.serverName}` : `MCP saved: ${rep.serverName}`,
        rep.message,
        rep.ok ? "success" : "error",
      );
    } catch (err) {
      pushToast("Auto-connect failed", String(err), "error");
    } finally {
      setQuickBusy(false);
    }
  };

  const handleSaveCustom = async () => {
    if (!addName.trim()) {
      pushToast("Server name required", "Give this MCP server an ID.", "error");
      return;
    }
    const env: Record<string, string> = {};
    for (const line of addEnvText.split("\n")) {
      const idx = line.indexOf("=");
      if (idx > 0) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k) env[k] = v;
      }
    }
    setQuickBusy(true);
    try {
      const cfg =
        addTransport === "http"
          ? { url: addUrl.trim(), headers: env }
          : {
              command: addCmd.trim(),
              args: addArgs
                .trim()
                .split(/\s+/)
                .filter(Boolean),
              env,
            };
      const st = await tauriBridge.mcp.upsertServer(addName.trim(), cfg, true, activeWorkspace);
      await refreshExtensions();
      setShowAddForm(false);
      setAddName("");
      setExpandedServer(st.name);
      pushToast(
        st.status === "connected" ? `Connected ${st.name}` : `Saved ${st.name}`,
        st.status === "connected"
          ? `Discovered ${st.tools.length} tool(s)`
          : st.lastError ?? "Saved to mcp_config.json",
        st.status === "connected" ? "success" : "info",
      );
    } catch (err) {
      pushToast("Save failed", String(err), "error");
    } finally {
      setQuickBusy(false);
    }
  };

  const openRawJson = async () => {
    if (showRawJson) {
      setShowRawJson(false);
      return;
    }
    const txt = await tauriBridge.mcp.readRawConfig();
    setRawJson(txt);
    setShowRawJson(true);
  };

  const handleRunTestTool = async () => {
    if (!testingTool) return;
    setToolRunning(true);
    setToolResult(null);
    try {
      const parsed = JSON.parse(toolArgsJson || "{}") as Record<string, unknown>;
      const out = await tauriBridge.mcp.callTool(
        testingTool.server,
        testingTool.tool,
        parsed,
        activeWorkspace,
      );
      setToolResult(out);
    } catch (err) {
      setToolResult(`ERROR: ${String(err)}`);
    } finally {
      setToolRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Quick Auto-Connect Hero Card */}
      <div className="rounded-xl border border-white/[0.08] bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
              <PlugZap className="h-4 w-4 text-emerald-400" />
              <span>MCP Servers</span>
              <span className="rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                {connectedCount} connected · {totalTools} tools
              </span>
            </div>
            <p className="mt-1 text-[12px] text-muted-foreground">
              Manual connections are remembered across restarts. Enable <strong className="text-foreground/90">Auto on command</strong> to automatically connect saved &amp; mentioned MCP servers before running prompts (never overwrites configs).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <label
              title="Automatically reconnect saved MCP servers & any configured MCP server mentioned in your prompt"
              className="inline-flex h-8 items-center gap-2 rounded-lg border border-white/[0.1] bg-black/25 px-2.5 text-[11.5px] text-foreground/90"
            >
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              <span>Auto on command</span>
              <Switch
                checked={extensionsState?.autoConnectOnPrompt ?? true}
                onChange={async (v) => {
                  await tauriBridge.mcp.setAutoConnectOnPrompt(v);
                  await refreshExtensions();
                  pushToast(
                    v ? "Auto-connect enabled" : "Manual MCP mode",
                    v
                      ? "Saved & mentioned MCP servers auto-connect before running commands."
                      : "Only explicitly pinned/manual MCP servers will connect.",
                    "info",
                  );
                }}
              />
            </label>
            <button
              type="button"
              onClick={async () => {
                const rep = await tauriBridge.extensions.importFromAntigravity(activeWorkspace);
                await refreshExtensions();
                pushToast("Antigravity MCP imported", rep.message, "success");
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-[11.5px] text-foreground hover:bg-white/[0.08]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Import Antigravity</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-[11.5px] text-foreground hover:bg-white/[0.08]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Custom</span>
            </button>
            <button
              type="button"
              onClick={() => void openRawJson()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-[11.5px] text-foreground hover:bg-white/[0.08]"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>mcp_config.json</span>
            </button>
          </div>
        </div>

        {/* Auto-Connect Input */}
        <div className="mt-3.5 flex gap-2">
          <input
            value={quickSpec}
            onChange={(e) => setQuickSpec(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleAutoConnect();
            }}
            placeholder="Preset (context7, filesystem, playwright...), https://.../mcp URL, npx command, or JSON..."
            className="h-9 flex-1 rounded-lg border border-white/[0.11] bg-[#111114] px-3 font-mono text-[12px] text-foreground placeholder:text-muted-foreground/70 outline-none focus:border-primary"
          />
          <button
            type="button"
            disabled={quickBusy || !quickSpec.trim()}
            onClick={() => void handleAutoConnect()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-[12px] font-medium text-white hover:opacity-90 disabled:opacity-45"
          >
            {quickBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
            <span>Auto-Connect</span>
          </button>
        </div>

        {/* One-click Popular Presets */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">Quick connect:</span>
          {QUICK_MCP_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={quickBusy}
              onClick={() => void handleAutoConnect(p.id)}
              className="rounded-md border border-white/[0.09] bg-white/[0.03] px-2 py-0.5 text-[11px] text-foreground/85 transition-colors hover:border-primary/60 hover:bg-primary/15"
            >
              + {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Add Custom MCP Server Form */}
      {showAddForm && (
        <div className="space-y-3 rounded-xl border border-primary/35 bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-foreground">Add Custom MCP Server</span>
            <button type="button" onClick={() => setShowAddForm(false)} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
              placeholder="Server ID (e.g. my-postgres)"
              className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
            />
            <div className="flex gap-1.5">
              {(["stdio", "http"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setAddTransport(t)}
                  className={`flex-1 rounded-lg border text-[12px] font-medium uppercase ${
                    addTransport === t
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-white/[0.1] bg-[#111114] text-muted-foreground"
                  }`}
                >
                  {t === "http" ? "Streamable HTTP" : "Stdio (Local)"}
                </button>
              ))}
            </div>
          </div>

          {addTransport === "stdio" ? (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <input
                value={addCmd}
                onChange={(e) => setAddCmd(e.target.value)}
                placeholder="Command (npx, uvx, node...)"
                className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
              />
              <input
                value={addArgs}
                onChange={(e) => setAddArgs(e.target.value)}
                placeholder="Arguments (space-separated)"
                className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary sm:col-span-2"
              />
            </div>
          ) : (
            <input
              value={addUrl}
              onChange={(e) => setAddUrl(e.target.value)}
              placeholder="https://mcp.example.com/mcp"
              className="h-8 w-full rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
            />
          )}

          <div>
            <div className="mb-1 text-[11px] text-muted-foreground">
              {addTransport === "stdio" ? "Environment variables (KEY=VALUE, one per line)" : "HTTP Headers (Header=Value, one per line)"}
            </div>
            <textarea
              value={addEnvText}
              onChange={(e) => setAddEnvText(e.target.value)}
              rows={3}
              placeholder={addTransport === "stdio" ? "GITHUB_PERSONAL_ACCESS_TOKEN=ghp_..." : "Authorization=Bearer ..."}
              className="w-full rounded-lg border border-white/[0.11] bg-[#111114] p-2.5 font-mono text-[11.5px] text-foreground outline-none focus:border-primary"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="h-8 rounded-lg border border-white/[0.1] px-3 text-[12px] text-muted-foreground"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={quickBusy}
              onClick={() => void handleSaveCustom()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[12px] font-medium text-white"
            >
              {quickBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save & Connect</span>
            </button>
          </div>
        </div>
      )}

      {/* Raw mcp_config.json Editor */}
      {showRawJson && (
        <div className="space-y-2.5 rounded-xl border border-white/[0.12] bg-[#141017] p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[12px] font-semibold text-foreground">
              KX3 Code · mcp_config.json
            </span>
            <button type="button" onClick={() => setShowRawJson(false)} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
          <textarea
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            rows={10}
            className="w-full rounded-lg border border-white/[0.1] bg-black/50 p-3 font-mono text-[11.5px] text-foreground outline-none focus:border-primary"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  await tauriBridge.mcp.saveRawConfig(rawJson);
                  await refreshExtensions();
                  setShowRawJson(false);
                  pushToast("Saved mcp_config.json", "Configuration updated.", "success");
                } catch (err) {
                  pushToast("Invalid JSON", String(err), "error");
                }
              }}
              className="h-8 rounded-lg bg-primary px-3.5 text-[12px] font-medium text-white"
            >
              Save JSON
            </button>
          </div>
        </div>
      )}

      {/* Configured & Live MCP Servers List */}
      <div className="space-y-2">
        {mcpServers.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-card px-4 py-8 text-center text-[12.5px] text-muted-foreground">
            No MCP servers configured yet. Click any Quick Connect chip above or ask KX3 Code in chat: <code className="font-mono text-foreground">"подключи mcp context7"</code>.
          </div>
        ) : (
          mcpServers.map((srv: McpServerState) => {
            const isBusy = busyServer === srv.name;
            const isExpanded = expandedServer === srv.name;
            const dotClass =
              srv.status === "connected"
                ? "bg-emerald-400"
                : srv.status === "connecting" || isBusy
                  ? "bg-amber-400 animate-pulse"
                  : srv.status === "error"
                    ? "bg-red-500"
                    : "bg-white/25";

            const endpointLabel =
              srv.transport === "http"
                ? srv.config.url ?? ""
                : [srv.config.command ?? "", ...(srv.config.args ?? [])].join(" ").trim();

            return (
              <div
                key={`${srv.source}:${srv.name}`}
                className="overflow-hidden rounded-xl border border-white/[0.08] bg-card"
              >
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setExpandedServer(isExpanded ? null : srv.name)}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                  >
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[13px] font-semibold text-foreground">{srv.name}</span>
                        <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                          {srv.transport}
                        </span>
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] ${sourceBadgeStyle(srv.source)}`}>
                          {srv.source}
                        </span>
                        {srv.serverVersion && (
                          <span className="font-mono text-[10.5px] text-muted-foreground">
                            {srv.serverVersion}
                          </span>
                        )}
                        {srv.oauthAuthenticated && (
                          <span className="rounded border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            OAuth
                          </span>
                        )}
                        {srv.tools.length > 0 && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            {srv.tools.length} tools
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground/85">
                        {endpointLabel}
                      </div>
                      {srv.lastError && (
                        <div className="mt-1 line-clamp-2 text-[11px] text-red-300">{srv.lastError}</div>
                      )}
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {/* Per-server persistent Auto-Connect toggle (remembered across restarts) */}
                    <button
                      type="button"
                      title={
                        srv.autoConnect
                          ? "Auto-connect saved (reconnects on startup & commands) — click to switch to manual"
                          : "Manual only — click to save for auto-connect on startup & commands"
                      }
                      onClick={async () => {
                        const nextAuto = !srv.autoConnect;
                        await tauriBridge.mcp.setAutoConnect(srv.name, nextAuto);
                        await refreshExtensions();
                        pushToast(
                          nextAuto ? `Auto-connect saved: ${srv.name}` : `Manual mode: ${srv.name}`,
                          nextAuto
                            ? "Will auto-connect on launch and before commands."
                            : "Will only connect when you click Connect.",
                          "info",
                        );
                      }}
                      className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                        srv.autoConnect
                          ? "border-amber-400/45 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25"
                          : "border-white/[0.08] bg-white/[0.03] text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Zap className="h-3 w-3" />
                      <span>{srv.autoConnect ? "Auto" : "Manual"}</span>
                    </button>

                    {/* OAuth 2.1 + PKCE Sign in / Sign out for all HTTP MCP servers */}
                    {srv.transport === "http" && (
                      srv.oauthAuthenticated ? (
                        <button
                          type="button"
                          disabled={oauthBusyServer === srv.name}
                          title="Sign out (clear stored OAuth token)"
                          onClick={async () => {
                            setOauthBusyServer(srv.name);
                            try {
                              await tauriBridge.mcp.oauthSignout(srv.name, activeWorkspace);
                              await refreshExtensions();
                              pushToast("OAuth signed out", `Cleared OAuth token for ${srv.name}`, "info");
                            } catch (err) {
                              pushToast("OAuth sign-out error", String(err), "error");
                            } finally {
                              setOauthBusyServer(null);
                            }
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          <LogOut className="h-3 w-3" />
                          <span>Sign out</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={oauthBusyServer === srv.name}
                          title="Sign in via OAuth 2.1 + PKCE in browser (auto-discovers RFC 9728 / 8414 / DCR)"
                          onClick={async () => {
                            setOauthBusyServer(srv.name);
                            pushToast(
                              `Opening OAuth for ${srv.name}`,
                              "Complete sign-in in your browser; KX3 Code will connect automatically.",
                              "info",
                            );
                            try {
                              const next = await tauriBridge.mcp.oauthSignin(srv.name, activeWorkspace);
                              await refreshExtensions();
                              setExpandedServer(srv.name);
                              pushToast(
                                `OAuth connected: ${next.name}`,
                                `Signed in and discovered ${next.tools.length} tool(s).`,
                                "success",
                              );
                            } catch (err) {
                              await refreshExtensions();
                              pushToast("OAuth sign-in failed", String(err), "error");
                            } finally {
                              setOauthBusyServer(null);
                            }
                          }}
                          className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-50 ${
                            srv.oauthRequired
                              ? "bg-emerald-500 text-black hover:bg-emerald-400"
                              : "border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                          }`}
                        >
                          {oauthBusyServer === srv.name ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <LogIn className="h-3 w-3" />
                          )}
                          <span>{oauthBusyServer === srv.name ? "Waiting browser…" : "Sign in OAuth"}</span>
                        </button>
                      )
                    )}

                    {srv.transport === "http" && (
                      <button
                        type="button"
                        title="Set API Key / Bearer Token header manually"
                        onClick={() => {
                          setExpandedServer(srv.name);
                          setAuthFormServer(authFormServer === srv.name ? null : srv.name);
                          setAuthHeaderName(
                            srv.name.includes("firecrawl") ? "x-firecrawl-api-key" : "Authorization",
                          );
                          setAuthHeaderValue("");
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.09] text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {srv.status === "connected" ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyServer(srv.name);
                          try {
                            await tauriBridge.mcp.disconnectServer(srv.name);
                            await refreshExtensions();
                          } finally {
                            setBusyServer(null);
                          }
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-[11.5px] text-muted-foreground hover:text-foreground"
                      >
                        <Unplug className="h-3 w-3" />
                        <span>Disconnect</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyServer(srv.name);
                          try {
                            const next = await tauriBridge.mcp.connectServer(srv.name, activeWorkspace);
                            await refreshExtensions();
                            setExpandedServer(srv.name);
                            pushToast("MCP connected", `${next.name}: ${next.tools.length} tools`, "success");
                          } catch (err) {
                            await refreshExtensions();
                            pushToast("MCP connection failed", String(err), "error");
                          } finally {
                            setBusyServer(null);
                          }
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary/90 px-2.5 text-[11.5px] font-medium text-white hover:bg-primary disabled:opacity-50"
                      >
                        {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                        <span>{isBusy ? "Connecting" : "Connect"}</span>
                      </button>
                    )}

                    {srv.removable && (
                      <button
                        type="button"
                        title="Remove MCP server"
                        onClick={async () => {
                          await tauriBridge.mcp.removeServer(srv.name);
                          await refreshExtensions();
                          pushToast("MCP removed", srv.name, "info");
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}

                    <Switch
                      checked={srv.enabled}
                      onChange={async (v) => {
                        await tauriBridge.mcp.toggleServer(srv.name, v);
                        await refreshExtensions();
                      }}
                    />
                  </div>
                </div>

                {/* Expanded Tools, Manual API Key/Bearer Auth & Live Runner */}
                {isExpanded && (
                  <div className="space-y-3 border-t border-white/[0.06] bg-black/25 px-4 py-3">
                    {srv.transport === "http" && authFormServer === srv.name && (
                      <div className="space-y-2 rounded-lg border border-primary/35 bg-[#120e16] p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11.5px] font-semibold text-foreground">
                            Manual Token / API Key Header ({srv.name})
                          </span>
                          <button
                            type="button"
                            onClick={() => setAuthFormServer(null)}
                            className="text-muted-foreground hover:text-foreground"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <input
                            value={authHeaderName}
                            onChange={(e) => setAuthHeaderName(e.target.value)}
                            placeholder="Header name (Authorization or x-firecrawl-api-key)"
                            className="h-8 w-52 rounded-lg border border-white/[0.1] bg-black/40 px-2.5 font-mono text-[11.5px] text-foreground outline-none focus:border-primary"
                          />
                          <input
                            type="password"
                            value={authHeaderValue}
                            onChange={(e) => setAuthHeaderValue(e.target.value)}
                            placeholder="Bearer token or API key..."
                            className="h-8 min-w-[200px] flex-1 rounded-lg border border-white/[0.1] bg-black/40 px-2.5 font-mono text-[11.5px] text-foreground outline-none focus:border-primary"
                          />
                          <button
                            type="button"
                            disabled={!authHeaderValue.trim() || busyServer === srv.name}
                            onClick={async () => {
                              setBusyServer(srv.name);
                              try {
                                const next = await tauriBridge.mcp.setHttpAuth(
                                  srv.name,
                                  authHeaderName,
                                  authHeaderValue,
                                  activeWorkspace,
                                );
                                await refreshExtensions();
                                setAuthFormServer(null);
                                setAuthHeaderValue("");
                                pushToast(
                                  `Connected ${next.name}`,
                                  `Auth header saved · ${next.tools.length} tools`,
                                  "success",
                                );
                              } catch (err) {
                                await refreshExtensions();
                                pushToast("Auth connect failed", String(err), "error");
                              } finally {
                                setBusyServer(null);
                              }
                            }}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[11.5px] font-medium text-white disabled:opacity-45"
                          >
                            <KeyRound className="h-3 w-3" />
                            <span>Save & Connect</span>
                          </button>
                        </div>
                      </div>
                    )}
                    {srv.tools.length === 0 ? (
                      <div className="text-[11.5px] text-muted-foreground">
                        {srv.status === "connected"
                          ? "Connected — this server exposes 0 tools."
                          : "Click Connect to perform the MCP handshake and discover tools."}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground">
                          Discovered Tools ({srv.tools.length})
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {srv.tools.map((t) => {
                            const isSelected =
                              testingTool?.server === srv.name && testingTool?.tool === t.name;
                            return (
                              <div
                                key={t.name}
                                className={`flex items-start justify-between gap-2 rounded-lg border p-2 text-[11.5px] ${
                                  isSelected
                                    ? "border-primary/60 bg-primary/10"
                                    : "border-white/[0.07] bg-white/[0.02]"
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 font-mono font-medium text-foreground">
                                    <Wrench className="h-3 w-3 shrink-0 text-emerald-400" />
                                    <span className="truncate">{t.name}</span>
                                  </div>
                                  {t.description && (
                                    <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                                      {t.description}
                                    </p>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTestingTool({ server: srv.name, tool: t.name });
                                    setToolArgsJson("{}");
                                    setToolResult(null);
                                  }}
                                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-white/[0.1] bg-white/[0.04] px-2 text-[10.5px] text-foreground hover:bg-white/[0.1]"
                                >
                                  <Play className="h-2.5 w-2.5" />
                                  <span>Test</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Interactive Tool Runner */}
                    {testingTool && testingTool.server === srv.name && (
                      <div className="space-y-2 rounded-lg border border-primary/35 bg-[#120e16] p-3">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[11.5px] font-semibold text-primary">
                            Call {testingTool.server}/{testingTool.tool}
                          </span>
                          <button
                            type="button"
                            onClick={() => setTestingTool(null)}
                            className="text-muted-foreground hover:text-foreground"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="flex gap-2">
                          <input
                            value={toolArgsJson}
                            onChange={(e) => setToolArgsJson(e.target.value)}
                            placeholder='{"key": "value"}'
                            className="h-8 flex-1 rounded-lg border border-white/[0.1] bg-black/40 px-2.5 font-mono text-[11.5px] text-foreground outline-none focus:border-primary"
                          />
                          <button
                            type="button"
                            disabled={toolRunning}
                            onClick={() => void handleRunTestTool()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[11.5px] font-medium text-white"
                          >
                            {toolRunning ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                            <span>Run</span>
                          </button>
                        </div>
                        {toolResult !== null && (
                          <pre className="max-h-48 overflow-auto rounded-lg border border-white/[0.06] bg-black/60 p-2.5 font-mono text-[11px] whitespace-pre-wrap text-foreground/90">
                            {toolResult}
                          </pre>
                        )}
                      </div>
                    )}

                    {srv.resources.length > 0 && (
                      <div>
                        <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground">
                          Resources ({srv.resources.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {srv.resources.map((r) => (
                            <span
                              key={r.uri}
                              className="inline-flex items-center gap-1 rounded border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground"
                            >
                              <FileCode2 className="h-3 w-3" />
                              <span>{r.name}</span>
                              <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
