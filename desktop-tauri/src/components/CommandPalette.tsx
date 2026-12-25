import { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  FolderPlus,
  GitBranch,
  GitPullRequest,
  Globe,
  MessageSquare,
  Package,
  PlugZap,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  Terminal,
  Trophy,
  Workflow,
  X,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import { playSnapshotSound } from "@/utils/sounds";

interface PaletteCommand {
  id: string;
  group: "Actions" | "Threads" | "Workspaces" | "Extensions";
  title: string;
  subtitle?: string;
  shortcut?: string;
  icon: typeof Search;
  run: () => void | Promise<void>;
}

export function CommandPalette() {
  const open = useAppStore((s) => s.commandPaletteOpen);
  const setOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const threads = useAppStore((s) => s.threads);
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const skills = useAppStore((s) => s.skills);
  const mcpServers = useAppStore((s) => s.mcpServers);
  const selectThread = useAppStore((s) => s.selectThread);
  const selectProject = useAppStore((s) => s.selectProject);
  const createNewThread = useAppStore((s) => s.createNewThread);
  const pickAndAddProject = useAppStore((s) => s.pickAndAddProject);
  const openSettings = useAppStore((s) => s.openSettings);
  const toggleRightPanel = useAppStore((s) => s.toggleRightPanel);
  const setMainView = useAppStore((s) => s.setMainView);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const refreshExtras = useAppStore((s) => s.refreshExtras);
  const pushToast = useAppStore((s) => s.pushToast);

  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCursor(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 15);
    return () => window.clearTimeout(id);
  }, [open]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
    const base: PaletteCommand[] = [
      {
        id: "act-new-thread",
        group: "Actions",
        title: "New thread",
        subtitle: "Start a fresh conversation in the active workspace",
        shortcut: "Ctrl+N",
        icon: SquarePen,
        run: () => void createNewThread(),
      },
      {
        id: "act-tier-list",
        group: "Actions",
        title: "Open Tier List Studio",
        subtitle: "Rank AI models, Dota heroes, games, movies, or anything with images & PNG export",
        icon: Trophy,
        run: () => setMainView("tier_list"),
      },
      {
        id: "act-preview",
        group: "Actions",
        title: "Toggle Live Browser Preview",
        subtitle: "Inspect localhost dev servers & HTML/SVG artifacts",
        icon: Globe,
        run: () => toggleRightPanel("preview"),
      },
      {
        id: "act-github",
        group: "Actions",
        title: "Toggle Pull Requests & Issues",
        subtitle: "Browse open GitHub PRs & issues for this repository",
        icon: GitPullRequest,
        run: () => toggleRightPanel("github"),
      },
      {
        id: "act-diff",
        group: "Actions",
        title: "Toggle Source Control & Diffs",
        shortcut: "Ctrl+Shift+G",
        icon: GitBranch,
        run: () => toggleRightPanel("diff"),
      },
      {
        id: "act-terminal",
        group: "Actions",
        title: "Toggle Integrated Terminal (portable-pty)",
        shortcut: "Ctrl+`",
        icon: Terminal,
        run: () => toggleRightPanel("terminal"),
      },
      {
        id: "act-snapshot",
        group: "Actions",
        title: "Capture Workspace SnapShot",
        subtitle: "Save instant checkpoint with T3 SnapShot chime",
        shortcut: "Ctrl+Shift+S",
        icon: Camera,
        run: async () => {
          const label = `SnapShot ${new Date().toLocaleTimeString()}`;
          await tauriBridge.extras.createSnapshot(activeProject?.id ?? null, activeThreadId, label);
          playSnapshotSound();
          await refreshExtras();
          pushToast("SnapShot captured", label, "success");
        },
      },
      {
        id: "act-add-workspace",
        group: "Actions",
        title: "Add workspace folder…",
        icon: FolderPlus,
        run: () => void pickAndAddProject(),
      },
      {
        id: "act-check-updates",
        group: "Actions",
        title: "Check for GitHub Release updates",
        icon: RefreshCw,
        run: () => void checkForUpdates(false),
      },
      {
        id: "ext-mcp",
        group: "Extensions",
        title: "Manage MCP Servers",
        subtitle: `${mcpServers.filter((s) => s.status === "connected").length} connected · ${mcpServers.length} configured`,
        icon: PlugZap,
        run: () => openSettings("mcp"),
      },
      {
        id: "ext-plugins",
        group: "Extensions",
        title: "Plugins & Marketplace",
        subtitle: "Install Antigravity bundles & MCP connectors",
        icon: Package,
        run: () => openSettings("plugins"),
      },
      {
        id: "ext-skills",
        group: "Extensions",
        title: "Agent Skills ($skill-name)",
        subtitle: `${skills.filter((s) => s.enabled).length} enabled skills`,
        icon: Sparkles,
        run: () => openSettings("skills"),
      },
      {
        id: "ext-workflows",
        group: "Extensions",
        title: "Workflows & Automations",
        subtitle: "Run reusable multi-step agent playbooks",
        icon: Workflow,
        run: () => openSettings("workflows"),
      },
      {
        id: "ext-settings",
        group: "Extensions",
        title: "Open Settings",
        shortcut: "Ctrl+,",
        icon: Settings,
        run: () => openSettings("general"),
      },
    ];

    for (const p of projects) {
      base.push({
        id: `ws-${p.id}`,
        group: "Workspaces",
        title: p.name,
        subtitle: p.path,
        icon: FolderPlus,
        run: () => void selectProject(p.id),
      });
    }

    for (const t of threads.slice(0, 20)) {
      base.push({
        id: `thr-${t.id}`,
        group: "Threads",
        title: t.title,
        subtitle: t.modelId ?? undefined,
        icon: MessageSquare,
        run: () => void selectThread(t.id),
      });
    }

    return base;
  }, [
    projects,
    threads,
    activeProjectId,
    activeThreadId,
    skills,
    mcpServers,
    createNewThread,
    toggleRightPanel,
    refreshExtras,
    pushToast,
    pickAndAddProject,
    checkForUpdates,
    openSettings,
    selectProject,
    selectThread,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands.slice(0, 14);
    return commands
      .filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          (c.subtitle?.toLowerCase().includes(q) ?? false) ||
          c.group.toLowerCase().includes(q),
      )
      .slice(0, 18);
  }, [commands, query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  if (!open) return null;

  const execute = (cmd: PaletteCommand) => {
    setOpen(false);
    void cmd.run();
  };

  return (
    <div
      onClick={() => setOpen(false)}
      className="fixed inset-0 z-[80] flex items-start justify-center bg-black/65 pt-[12vh] backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[min(600px,92vw)] overflow-hidden rounded-2xl border border-white/[0.11] bg-[#1c1620] shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
      >
        <div className="flex items-center gap-2.5 border-b border-white/[0.08] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) => Math.min(filtered.length - 1, c + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => Math.max(0, c - 1));
              } else if (e.key === "Enter" && filtered[cursor]) {
                e.preventDefault();
                execute(filtered[cursor]);
              }
            }}
            placeholder="Type a command, thread, workspace, or extension…"
            className="w-full bg-transparent text-[13.5px] text-foreground placeholder:text-muted-foreground/70 outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-muted-foreground hover:bg-white/10 hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12.5px] text-muted-foreground">
              No matching commands or threads.
            </div>
          ) : (
            filtered.map((cmd, idx) => {
              const Icon = cmd.icon;
              const selected = idx === cursor;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onMouseEnter={() => setCursor(idx)}
                  onClick={() => execute(cmd)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                    selected ? "bg-white/[0.09] text-white" : "text-foreground/85 hover:bg-white/[0.05]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Icon className={`h-4 w-4 shrink-0 ${selected ? "text-primary" : "text-muted-foreground"}`} />
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium">{cmd.title}</div>
                      {cmd.subtitle && (
                        <div className="truncate text-[11px] text-muted-foreground">{cmd.subtitle}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {cmd.group}
                    </span>
                    {cmd.shortcut && (
                      <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85">
                        {cmd.shortcut}
                      </kbd>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.07] bg-black/25 px-4 py-2 text-[11px] text-muted-foreground">
          <span>↑↓ navigate · Enter select · Esc close</span>
          <span className="font-mono">KX3 Command Palette</span>
        </div>
      </div>
    </div>
  );
}
