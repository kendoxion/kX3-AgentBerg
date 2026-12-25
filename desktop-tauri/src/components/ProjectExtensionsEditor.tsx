import { useMemo, useState } from "react";
import { Check, PlugZap, Search, Sparkles } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import type { ProjectExtensionsConfig } from "@/types";

export function ProjectExtensionsEditor({
  projectId,
  projectName,
  compact = false,
}: {
  projectId: string;
  projectName: string;
  compact?: boolean;
}) {
  const skills = useAppStore((s) => s.skills);
  const mcpServers = useAppStore((s) => s.mcpServers);
  const projectExtensions = useAppStore((s) => s.projectExtensions);
  const saveProjectExtensions = useAppStore((s) => s.saveProjectExtensions);

  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [tab, setTab] = useState<"skills" | "mcp">("skills");

  const current: ProjectExtensionsConfig = projectExtensions[projectId] ?? {
    projectId,
    skillMode: "inherit",
    enabledSkills: [],
    disabledSkills: [],
    autoMcpServers: [],
    updatedAt: 0,
  };

  const sources = useMemo(() => {
    const set = new Set<string>(["all"]);
    skills.forEach((s) => set.add(s.source));
    return Array.from(set);
  }, [skills]);

  const filteredSkills = useMemo(() => {
    const q = query.trim().toLowerCase();
    return skills.filter((sk) => {
      if (sourceFilter !== "all" && sk.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        sk.id.toLowerCase().includes(q) ||
        sk.name.toLowerCase().includes(q) ||
        sk.description.toLowerCase().includes(q)
      );
    });
  }, [skills, query, sourceFilter]);

  const isSkillActive = (skillId: string, globallyEnabled: boolean) => {
    if (current.skillMode === "custom") {
      return current.enabledSkills.includes(skillId);
    }
    if (current.disabledSkills.includes(skillId)) return false;
    return globallyEnabled || current.enabledSkills.includes(skillId);
  };

  const setMode = (mode: "inherit" | "custom") => {
    const next: ProjectExtensionsConfig = {
      ...current,
      projectId,
      skillMode: mode,
      enabledSkills:
        mode === "custom" && current.enabledSkills.length === 0
          ? skills.filter((s) => s.enabled).slice(0, 6).map((s) => s.id)
          : current.enabledSkills,
    };
    void saveProjectExtensions(next);
  };

  const toggleSkill = (skillId: string, globallyEnabled: boolean) => {
    const next: ProjectExtensionsConfig = {
      ...current,
      projectId,
      enabledSkills: [...current.enabledSkills],
      disabledSkills: [...current.disabledSkills],
    };
    if (next.skillMode === "custom") {
      if (next.enabledSkills.includes(skillId)) {
        next.enabledSkills = next.enabledSkills.filter((id) => id !== skillId);
      } else {
        next.enabledSkills.push(skillId);
      }
    } else {
      const active = isSkillActive(skillId, globallyEnabled);
      if (active) {
        next.enabledSkills = next.enabledSkills.filter((id) => id !== skillId);
        if (!next.disabledSkills.includes(skillId)) next.disabledSkills.push(skillId);
      } else {
        next.disabledSkills = next.disabledSkills.filter((id) => id !== skillId);
        if (!globallyEnabled && !next.enabledSkills.includes(skillId)) {
          next.enabledSkills.push(skillId);
        }
      }
    }
    void saveProjectExtensions(next);
  };

  const toggleProjectMcp = (serverName: string) => {
    const exists = current.autoMcpServers.includes(serverName);
    const next: ProjectExtensionsConfig = {
      ...current,
      projectId,
      autoMcpServers: exists
        ? current.autoMcpServers.filter((n) => n !== serverName)
        : [...current.autoMcpServers, serverName],
    };
    void saveProjectExtensions(next);
  };

  return (
    <div className={compact ? "space-y-2.5" : "space-y-3 rounded-xl border border-white/[0.08] bg-[#16111a] p-3.5"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[12.5px] font-semibold text-foreground">
            {projectName} · Project Skills & MCP
          </div>
          <div className="text-[11px] text-muted-foreground">
            {current.skillMode === "custom"
              ? `Custom whitelist: ${current.enabledSkills.length} skill(s) · ${current.autoMcpServers.length} pinned MCP`
              : `Inherits global skills · ${current.autoMcpServers.length} pinned MCP`}
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-white/[0.1] bg-black/30 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode("inherit")}
            className={`rounded-md px-2 py-1 transition-colors ${
              current.skillMode === "inherit"
                ? "bg-white/[0.12] font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Inherit global
          </button>
          <button
            type="button"
            onClick={() => setMode("custom")}
            className={`rounded-md px-2 py-1 transition-colors ${
              current.skillMode === "custom"
                ? "bg-primary/30 font-medium text-white"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Custom for project
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-white/[0.08] bg-black/25 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setTab("skills")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${
              tab === "skills" ? "bg-white/[0.1] font-medium text-foreground" : "text-muted-foreground"
            }`}
          >
            <Sparkles className="h-3 w-3 text-primary" />
            <span>Skills ({current.skillMode === "custom" ? current.enabledSkills.length : skills.filter((s) => isSkillActive(s.id, s.enabled)).length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("mcp")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${
              tab === "mcp" ? "bg-white/[0.1] font-medium text-foreground" : "text-muted-foreground"
            }`}
          >
            <PlugZap className="h-3 w-3 text-emerald-400" />
            <span>Auto MCP ({current.autoMcpServers.length})</span>
          </button>
        </div>

        {tab === "skills" && current.skillMode === "custom" && (
          <button
            type="button"
            onClick={() =>
              void saveProjectExtensions({
                ...current,
                projectId,
                enabledSkills: [],
              })
            }
            className="text-[11px] text-muted-foreground hover:text-foreground"
          >
            Clear all
          </button>
        )}
      </div>

      {tab === "skills" ? (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative min-w-[160px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter skills for this project…"
                className="h-7 w-full rounded-lg border border-white/[0.1] bg-black/30 pl-8 pr-2.5 text-[11.5px] text-foreground outline-none focus:border-primary"
              />
            </div>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="h-7 rounded-lg border border-white/[0.1] bg-[#1a141d] px-2 text-[11px] text-foreground outline-none"
            >
              {sources.map((src) => (
                <option key={src} value={src} className="bg-[#1a141d]">
                  {src === "all" ? "All sources" : src}
                </option>
              ))}
            </select>
          </div>

          <div className={`${compact ? "max-h-56" : "max-h-64"} space-y-1 overflow-y-auto pr-1`}>
            {filteredSkills.slice(0, 120).map((sk) => {
              const checked = isSkillActive(sk.id, sk.enabled);
              return (
                <button
                  key={`${sk.source}:${sk.id}`}
                  type="button"
                  onClick={() => toggleSkill(sk.id, sk.enabled)}
                  className={`flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                    checked
                      ? "border-primary/40 bg-primary/10 text-foreground"
                      : "border-white/[0.06] bg-white/[0.02] text-muted-foreground hover:bg-white/[0.04]"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                      checked
                        ? "border-primary bg-primary text-white"
                        : "border-white/20 bg-transparent"
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-mono text-[11.5px] font-medium text-foreground">
                        ${sk.id}
                      </span>
                      <span className="rounded bg-white/[0.07] px-1 py-0.2 text-[9.5px] text-muted-foreground">
                        {sk.source}
                      </span>
                    </div>
                    {sk.description && (
                      <div className="truncate text-[10.5px] text-muted-foreground">
                        {sk.description}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <div className={`${compact ? "max-h-56" : "max-h-60"} space-y-1 overflow-y-auto pr-1`}>
          {mcpServers.length === 0 ? (
            <div className="py-3 text-[11.5px] text-muted-foreground">
              No MCP servers configured yet.
            </div>
          ) : (
            mcpServers.map((srv) => {
              const pinned = current.autoMcpServers.includes(srv.name);
              return (
                <button
                  key={`${srv.source}:${srv.name}`}
                  type="button"
                  onClick={() => toggleProjectMcp(srv.name)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-[12px] transition-colors ${
                    pinned
                      ? "border-emerald-500/45 bg-emerald-500/12 text-foreground"
                      : "border-white/[0.06] bg-white/[0.02] text-muted-foreground hover:bg-white/[0.05]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        pinned
                          ? "border-emerald-400 bg-emerald-500 text-black"
                          : "border-white/20"
                      }`}
                    >
                      {pinned && <Check className="h-3 w-3" />}
                    </span>
                    <span className="truncate font-mono font-medium text-foreground">{srv.name}</span>
                    <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-muted-foreground">
                      {srv.transport}
                    </span>
                  </div>
                  <span className="shrink-0 text-[10.5px] text-muted-foreground">
                    {pinned ? "Auto-connect in project" : "Optional"}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
