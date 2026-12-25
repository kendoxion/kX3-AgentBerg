import { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Bot,
  CalendarClock,
  Check,
  Download,
  FileDiff,
  FlaskConical,
  FolderKanban,
  FolderPlus,
  GitBranch,
  GitFork,
  Globe,
  Info,
  KeyRound,
  Keyboard,
  MessageSquare,
  MessagesSquare,
  Mic,
  Package,
  Palette,
  Play,
  PlugZap,
  Plus,
  RefreshCw,
  RotateCcw,
  Scan,
  Search,
  Server,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Webhook,
  Workflow,
  Wrench,
  X,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import { ProvidersSettingsPanel } from "@/components/ProvidersSettingsPanel";
import { AppearanceSettingsPanel } from "@/components/AppearanceSettingsPanel";
import { ProjectExtensionsEditor } from "@/components/ProjectExtensionsEditor";
import { HooksSettingsPanel } from "@/components/HooksAndLineagePanels";
import { MobileRemoteSettingsPanel } from "@/components/AntigravityAndRemotePanels";
import {
  McpSettingsPanel,
  PluginsSettingsPanel,
  SkillsSettingsPanel,
} from "@/components/ExtensionsSettingsPanel";
import {
  DotaHeroArsenalStage,
  SecretsSettingsPanel,
  ToolsSettingsPanel,
  WorkflowsSettingsPanel,
} from "@/components/T3ParityPanels";
import { playSnapshotSound } from "@/utils/sounds";
import { DOTA_TIERS, evaluateProfile } from "@/domain/profileProgress";
import type { AppSettings, SettingsSectionId } from "@/types";

interface NavItem {
  id: SettingsSectionId;
  label: string;
  icon: typeof SlidersHorizontal;
  group?: "Agents" | "Code" | "Connections" | "Bottom";
  keywords: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: "general", label: "General", icon: SlidersHorizontal, keywords: "notifications sidebar grouping order background" },
  { id: "appearance", label: "Appearance", icon: Palette, keywords: "theme dark light grove ocean ember iris font glow" },
  { id: "chat", label: "Chat", icon: MessageSquare, keywords: "stream reasoning tokens enter auto title compact harness" },
  { id: "diffs", label: "Diffs & pull requests", icon: FileDiff, keywords: "unified split line numbers word wrap stage" },
  { id: "keybindings", label: "Keybindings", icon: Keyboard, keywords: "shortcuts hotkeys keys" },
  { id: "voice", label: "Voice", icon: Mic, keywords: "whisper speech language microphone" },
  { id: "snapshots", label: "SnapShots", icon: Scan, keywords: "checkpoint backup restore snapshot" },

  { id: "providers", label: "Providers", icon: Bot, group: "Agents", keywords: "openai anthropic claude gemini deepseek openrouter local gateway api key" },
  { id: "skills", label: "Skills", icon: Sparkles, group: "Agents", keywords: "skills skill.md antigravity workflow progressive disclosure $skill" },
  { id: "plugins", label: "Plugins", icon: Package, group: "Agents", keywords: "plugins marketplace extensions antigravity bundle install" },
  { id: "mcp", label: "MCP Servers", icon: PlugZap, group: "Agents", keywords: "mcp server stdio http context7 filesystem playwright github tools mcp_config" },
  { id: "tools", label: "Tools", icon: Wrench, group: "Agents", keywords: "harness tools permissions mutating read safe mcp" },
  { id: "hooks", label: "Hooks", icon: Webhook, group: "Agents", keywords: "hooks pretooluse posttooluse lifecycle webhook shell" },
  { id: "workflows", label: "Workflows", icon: Workflow, group: "Agents", keywords: "workflow playbook automation recipe template" },
  { id: "threads", label: "Threads", icon: MessagesSquare, group: "Agents", keywords: "title instructions settle shell pwsh agent preset heroes dota" },
  { id: "browser", label: "Browser", icon: Globe, group: "Agents", keywords: "viewport zoom links search engine" },
  { id: "devices", label: "Devices", icon: Smartphone, group: "Agents", keywords: "mobile connect trusted devices" },
  { id: "scheduled-tasks", label: "Scheduled tasks", icon: CalendarClock, group: "Agents", keywords: "cron automation schedule task" },

  { id: "projects", label: "Projects", icon: FolderKanban, group: "Code", keywords: "workspace folder repository" },
  { id: "source-control", label: "Source control & issues", icon: GitBranch, group: "Code", keywords: "git github token remote pull commit" },
  { id: "worktrees", label: "Worktrees", icon: GitFork, group: "Code", keywords: "git worktree branch directory" },

  { id: "environments", label: "Environments", icon: Server, group: "Connections", keywords: "local wsl ssh cloud gateway" },
  { id: "sharing", label: "Sharing & access", icon: Shield, group: "Connections", keywords: "relay exposure tailscale proxy doh gateway" },
  { id: "secrets", label: "Secrets", icon: KeyRound, group: "Connections", keywords: "secrets vault api keys env token github firecrawl" },

  { id: "maintenance", label: "Maintenance", icon: Wrench, group: "Bottom", keywords: "sqlite vacuum storage diagnostics database memory" },
  { id: "labs", label: "Labs", icon: FlaskConical, group: "Bottom", keywords: "experimental parallel subagents xml tool bridge self healing" },
  { id: "about", label: "About", icon: Info, group: "Bottom", keywords: "version rust tauri diagnostics copy" },
  { id: "archive", label: "Archive", icon: Archive, group: "Bottom", keywords: "archived threads restore clear" },
];

interface SettingSearchHit {
  id: string;
  title: string;
  section: SettingsSectionId;
  sectionLabel: string;
  searchTerms: string;
}

/* Reverse-engineered granular setting search index matching T3 Code Nightly 1:1 */
const SETTINGS_SEARCH_INDEX: SettingSearchHit[] = [
  { id: "ui-scale", title: "Interface & buttons scale", section: "appearance", sectionLabel: "Appearance", searchTerms: "scale zoom slider enlarge bigger buttons ui" },
  { id: "button-density", title: "Button size & density", section: "appearance", sectionLabel: "Appearance", searchTerms: "button size compact comfortable large" },
  { id: "appearance-mode", title: "Appearance mode", section: "appearance", sectionLabel: "Appearance", searchTerms: "theme dark light system" },
  { id: "color-palette", title: "Color palette", section: "appearance", sectionLabel: "Appearance", searchTerms: "theme plum t3-chat obsidian grove ocean ember iris oklch" },
  { id: "thread-details", title: "Thread details", section: "appearance", sectionLabel: "Appearance", searchTerms: "thread details card explorer scripts git" },
  { id: "sidebar-row-layout", title: "Sidebar thread rows", section: "appearance", sectionLabel: "Appearance", searchTerms: "customize layout sidebar thread row card hostname provider badge draft dota" },
  { id: "effort-display", title: "Effort display", section: "appearance", sectionLabel: "Appearance", searchTerms: "reasoning effort thinking bars word label level composer" },
  { id: "math-rendering", title: "Render math", section: "appearance", sectionLabel: "Appearance", searchTerms: "latex tex katex equations formulas markdown" },
  { id: "nightly-glow", title: "Nightly starfield sidebar art", section: "appearance", sectionLabel: "Appearance", searchTerms: "nightly glow stars nebula aurora header" },
  { id: "panel-animations", title: "Panel animations", section: "appearance", sectionLabel: "Appearance", searchTerms: "motion transitions smooth panel" },
  { id: "font-smoothing", title: "Font smoothing", section: "appearance", sectionLabel: "Appearance", searchTerms: "typography text grayscale anti aliasing font" },
  { id: "interface-font", title: "Interface font", section: "appearance", sectionLabel: "Appearance", searchTerms: "typography font family size inter manrope golos system sans" },
  { id: "prompt-font", title: "Prompt font", section: "appearance", sectionLabel: "Appearance", searchTerms: "typography font family size composer input box" },
  { id: "code-font", title: "Code font", section: "appearance", sectionLabel: "Appearance", searchTerms: "typography font family size monospace consolas jetbrains code blocks diffs previews" },
  { id: "terminal-font", title: "Terminal font", section: "appearance", sectionLabel: "Appearance", searchTerms: "typography font family size monospace output xterm" },
  { id: "word-wrap", title: "Word wrap", section: "appearance", sectionLabel: "Appearance", searchTerms: "long lines code blocks diffs file previews wrap" },
  { id: "separate-fonts", title: "Separate fonts", section: "appearance", sectionLabel: "Appearance", searchTerms: "typography advanced prompt code terminal font family size individually" },

  { id: "general-notifications", title: "Thread notifications", section: "general", sectionLabel: "General", searchTerms: "alerts sound chime toast" },
  { id: "general-navigation", title: "Navigation entries", section: "general", sectionLabel: "General", searchTerms: "sidebar footer git connections usage" },
  { id: "general-project-grouping", title: "Project grouping", section: "general", sectionLabel: "General", searchTerms: "combine repositories environments sidebar" },
  { id: "general-project-order", title: "Project order", section: "general", sectionLabel: "General", searchTerms: "sort projects sidebar manual created recent" },
  { id: "general-time-format", title: "Time format", section: "general", sectionLabel: "General", searchTerms: "clock relative 24h 12h timestamp" },

  { id: "chat-stream", title: "Response display mode", section: "chat", sectionLabel: "Chat", searchTerms: "stream tokens paragraphs wait" },
  { id: "chat-reasoning", title: "Show reasoning traces", section: "chat", sectionLabel: "Chat", searchTerms: "thinking chain of thought reasoning" },
  { id: "providers-cli", title: "Codex & Claude CLI providers", section: "providers", sectionLabel: "Providers", searchTerms: "codex claude openai anthropic api key model" },
  { id: "skills-library", title: "Skills ($skill library)", section: "skills", sectionLabel: "Skills", searchTerms: "skill.md antigravity prompt workflow" },
  { id: "plugins-marketplace", title: "Plugins & Marketplace", section: "plugins", sectionLabel: "Plugins", searchTerms: "extensions bundle install marketplace" },
  { id: "mcp-servers", title: "MCP Servers (Stdio & HTTP)", section: "mcp", sectionLabel: "MCP Servers", searchTerms: "context7 filesystem playwright github mcp_config tools" },
  { id: "tools-catalog", title: "Harness & MCP Tools", section: "tools", sectionLabel: "Tools", searchTerms: "permissions approval mutating read" },
  { id: "workflows-templates", title: "Workflows & Playbooks", section: "workflows", sectionLabel: "Workflows", searchTerms: "automation template playbook" },
  { id: "threads-dota", title: "Dota Hero Arsenal & Rank", section: "threads", sectionLabel: "Threads", searchTerms: "dota rank tier level xp invoker morphling" },
  { id: "secrets-vault", title: "Secrets Vault", section: "secrets", sectionLabel: "Secrets", searchTerms: "api keys tokens env vault github" },
  { id: "about-updates", title: "Software updates & About", section: "about", sectionLabel: "About", searchTerms: "version github release restart update" },
];

function Toggle({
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
      } ${disabled ? "opacity-40 cursor-not-allowed" : ""}`}
    >
      <span
        className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow transition-transform duration-150 ${
          checked ? "translate-x-[19px]" : "translate-x-[3px]"
        }`}
      />
    </button>
  );
}

function SettingCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h3 className="mb-2.5 text-[13.5px] font-semibold text-foreground">{title}</h3>
      <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-card">
        {children}
      </div>
    </section>
  );
}

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-foreground">{title}</div>
        {description && (
          <div className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function SelectBox<T extends string>({
  value,
  onChange,
  options,
  className = "w-48",
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
  className?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className={`h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 text-[12.5px] text-foreground outline-none transition-colors focus:border-primary ${className}`}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} className="bg-[#111114] text-foreground">
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function SettingsModal() {
  const open = useAppStore((s) => s.settingsOpen);
  const close = useAppStore((s) => s.closeSettings);
  const section = useAppStore((s) => s.settingsSection);
  const setSection = useAppStore((s) => s.setSettingsSection);
  const search = useAppStore((s) => s.settingsSearch);
  const setSearch = useAppStore((s) => s.setSettingsSearch);
  const highlightId = useAppStore((s) => s.settingsHighlightId);
  const highlightNonce = useAppStore((s) => s.settingsHighlightNonce);
  const jumpToSetting = useAppStore((s) => s.jumpToSetting);
  const clearSettingsHighlight = useAppStore((s) => s.clearSettingsHighlight);
  const settings = useAppStore((s) => s.settings);
  const saveSettings = useAppStore((s) => s.saveSettings);
  const restoreDefaultSettings = useAppStore((s) => s.restoreDefaultSettings);
  const importLegacyKx3Settings = useAppStore((s) => s.importLegacyKx3Settings);
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const archivedThreads = useAppStore((s) => s.archivedThreads);
  const snapshots = useAppStore((s) => s.snapshots);
  const scheduledTasks = useAppStore((s) => s.scheduledTasks);
  const memories = useAppStore((s) => s.memories);
  const diagnostics = useAppStore((s) => s.diagnostics);
  const gitSummary = useAppStore((s) => s.gitSummary);
  const projectExtensions = useAppStore((s) => s.projectExtensions);
  const sshProfiles = useAppStore((s) => s.sshProfiles);
  const pickAndAddProject = useAppStore((s) => s.pickAndAddProject);
  const removeProject = useAppStore((s) => s.removeProject);
  const updateThread = useAppStore((s) => s.updateThread);
  const deleteThread = useAppStore((s) => s.deleteThread);
  const refreshExtras = useAppStore((s) => s.refreshExtras);
  const refreshGit = useAppStore((s) => s.refreshGit);
  const updateInfo = useAppStore((s) => s.updateInfo);
  const updateChecking = useAppStore((s) => s.updateChecking);
  const updateDownloading = useAppStore((s) => s.updateDownloading);
  const updateProgress = useAppStore((s) => s.updateProgress);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const downloadUpdate = useAppStore((s) => s.downloadUpdate);
  const restartToUpdate = useAppStore((s) => s.restartToUpdate);
  const pushToast = useAppStore((s) => s.pushToast);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [newTaskName, setNewTaskName] = useState("");
  const [newTaskPrompt, setNewTaskPrompt] = useState("");
  const [newTaskCron, setNewTaskCron] = useState("0 9 * * *");
  const [newSnapName, setNewSnapName] = useState("");
  const [newWorktreeBranch, setNewWorktreeBranch] = useState("");
  const [newMemoryTitle, setNewMemoryTitle] = useState("");
  const [newMemoryContent, setNewMemoryContent] = useState("");
  const [copiedVersion, setCopiedVersion] = useState(false);
  const [expandedProjectId, setExpandedProjectId] = useState<string | null>(null);
  const [custom1mModel, setCustom1mModel] = useState("");
  const [gatewayMsg, setGatewayMsg] = useState<string | null>(null);

  // `/` shortcut focuses settings search
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const filteredNav = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return NAV_ITEMS;
    return NAV_ITEMS.filter(
      (i) => i.label.toLowerCase().includes(q) || i.keywords.toLowerCase().includes(q),
    );
  }, [search]);

  const granularHits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return SETTINGS_SEARCH_INDEX.filter((item) => {
      const hay = `${item.title} ${item.sectionLabel} ${item.searchTerms}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [search]);

  // Smooth scroll + 2-pulse magenta highlight when jumping to a searched setting
  useEffect(() => {
    if (!open || !highlightId) return;
    const raf = requestAnimationFrame(() => {
      const target = document.getElementById(`setting-${highlightId}`);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
    const clearTimer = window.setTimeout(() => {
      clearSettingsHighlight();
    }, 1500);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(clearTimer);
    };
  }, [open, highlightId, highlightNonce, section, clearSettingsHighlight]);

  if (!open || !settings) return null;

  const patch = (updater: (cur: AppSettings) => AppSettings) => {
    void saveSettings(updater(structuredClone(settings)));
  };

  const activeNavItem = NAV_ITEMS.find((i) => i.id === section) ?? NAV_ITEMS[0];
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;

  const navCount = [
    settings.general.navigationEntries.git,
    settings.general.navigationEntries.connections,
    settings.general.navigationEntries.usage,
  ].filter(Boolean).length;

  const renderGroup = (group: NavItem["group"], label?: string) => {
    const items = filteredNav.filter((i) => i.group === group);
    if (items.length === 0) return null;
    return (
      <div key={group ?? "top"} className={group === "Bottom" ? "mt-2 border-t border-white/[0.07] pt-2" : "mt-3 first:mt-0"}>
        {label && (
          <div className="mb-1 px-2.5 text-[11px] font-medium text-muted-foreground/75">{label}</div>
        )}
        <div className="space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon;
            const active = item.id === section;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                  active
                    ? "bg-white/[0.09] font-medium text-foreground"
                    : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 opacity-85" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      onClick={close}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[min(88vh,880px)] w-[min(1260px,96vw)] overflow-hidden rounded-2xl border border-white/[0.1] bg-background shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
      >
        {/* Left Navigation matching Screenshots 2 & 3 */}
        <aside className="flex w-[228px] shrink-0 flex-col border-r border-white/[0.08] bg-sidebar">
          <div className="p-2.5">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <input
                ref={searchRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search"
                className="h-8 w-full rounded-lg bg-white/[0.04] pl-8 pr-7 text-[12.5px] text-foreground placeholder:text-muted-foreground/75 outline-none focus:bg-white/[0.07]"
              />
              {search.trim() ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear settings search"
                  className="absolute right-2 flex h-4 w-4 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-2 rounded border border-white/[0.12] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  /
                </kbd>
              )}
            </div>
          </div>

          <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {search.trim() ? (
              <div className="space-y-1">
                {granularHits.map((hit) => {
                  const navMeta = NAV_ITEMS.find((n) => n.id === hit.section);
                  const Icon = navMeta?.icon ?? SlidersHorizontal;
                  const isHighlighted = highlightId === hit.id && section === hit.section;
                  return (
                    <button
                      key={hit.id}
                      type="button"
                      onClick={() => jumpToSetting(hit.section, hit.id)}
                      className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                        isHighlighted
                          ? "bg-[#2c212f] text-foreground"
                          : "text-foreground/90 hover:bg-white/[0.05]"
                      }`}
                    >
                      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12.5px] font-medium leading-tight text-foreground">
                          {hit.title}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          {hit.sectionLabel}
                        </div>
                      </div>
                    </button>
                  );
                })}

                {granularHits.length === 0 && filteredNav.length > 0 && (
                  <>
                    {renderGroup(undefined)}
                    {renderGroup("Agents", "Agents")}
                    {renderGroup("Code", "Code")}
                    {renderGroup("Connections", "Connections")}
                    {renderGroup("Bottom")}
                  </>
                )}

                {granularHits.length === 0 && filteredNav.length === 0 && (
                  <div className="px-3 py-6 text-center text-[12px] text-muted-foreground">
                    No matching settings
                  </div>
                )}
              </div>
            ) : (
              <>
                {renderGroup(undefined)}
                {renderGroup("Agents", "Agents")}
                {renderGroup("Code", "Code")}
                {renderGroup("Connections", "Connections")}
                {renderGroup("Bottom")}
              </>
            )}
          </nav>

          {/* Bottom-left KX3 Code icon badge */}
          <div className="flex items-center gap-2.5 border-t border-white/[0.06] px-3 py-2.5">
            <img
              src="/kx3-icon.png"
              alt="KX3 Code"
              className="h-7 w-7 shrink-0 rounded-lg shadow"
            />
            <div className="min-w-0">
              <div className="truncate text-[12px] font-semibold text-foreground">KX3 Code</div>
              <div className="truncate text-[10px] text-muted-foreground">Tauri v2 · Rust Core</div>
            </div>
          </div>
        </aside>

        {/* Right Panel */}
        <div className="flex min-w-0 flex-1 flex-col bg-background">
          {/* Header matching Screenshots 2 & 3 */}
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.07] px-7">
            <div className="flex items-center gap-2 text-[13.5px]">
              <span className="text-muted-foreground">Settings</span>
              <span className="text-muted-foreground/50">/</span>
              <span className="font-medium text-foreground">{activeNavItem.label}</span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void restoreDefaultSettings()}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore device defaults</span>
              </button>
              <button
                type="button"
                onClick={close}
                aria-label="Close settings"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Active Section Content */}
          <div
            ref={scrollContainerRef}
            data-settings-page-scroll=""
            className="min-h-0 flex-1 overflow-y-auto px-7 py-6"
          >
            {section === "general" && (
              <>
                <SettingCard title="Notifications">
                  <SettingRow
                    title="Thread notifications"
                    description="System alerts when a thread finishes, fails, or needs input or approval. Applies to this device while Agent KX3 is open."
                  >
                    <SelectBox
                      value={settings.general.threadNotifications}
                      onChange={(v) => patch((s) => { s.general.threadNotifications = v; return s; })}
                      options={[
                        { value: "off", label: "Off" },
                        { value: "notifications", label: "Notifications" },
                        { value: "sound", label: "Sound only" },
                        { value: "notifications-and-sound", label: "Notifications & sound" },
                      ]}
                    />
                  </SettingRow>
                  <SettingRow
                    title="Only when a thread needs you"
                    description="Approvals, questions and failures. Finished turns stay quiet."
                  >
                    <Toggle
                      checked={settings.general.onlyWhenThreadNeedsYou}
                      onChange={(v) => patch((s) => { s.general.onlyWhenThreadNeedsYou = v; return s; })}
                    />
                  </SettingRow>
                  <SettingRow
                    title="In-app notifications"
                    description="Show a toast when another thread finishes, fails, or needs input or approval while this app has focus."
                  >
                    <Toggle
                      checked={settings.general.inAppNotifications}
                      onChange={(v) => patch((s) => { s.general.inAppNotifications = v; return s; })}
                    />
                  </SettingRow>
                  <SettingRow
                    title="KX3 Connect join requests"
                    description="Show a notification when a machine asks to join. Dismissing or rejecting a request silences new notifications for 24 hours."
                  >
                    <Toggle
                      checked={settings.general.connectJoinRequests}
                      onChange={(v) => patch((s) => { s.general.connectJoinRequests = v; return s; })}
                    />
                  </SettingRow>
                </SettingCard>

                <SettingCard title="Sidebar">
                  <SettingRow
                    title="Navigation entries"
                    description="Choose which links appear in the sidebar footer. Settings always stays visible. Saved on this device."
                  >
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg border border-white/[0.1] bg-[#111114] px-2.5 py-1 text-[12px] text-foreground">
                        {navCount} of 3 on
                      </span>
                      {(
                        [
                          { key: "git", label: "Pull requests" },
                          { key: "connections", label: "Issues" },
                          { key: "usage", label: "Usage" },
                        ] as const
                      ).map((entry) => (
                        <button
                          key={entry.key}
                          type="button"
                          onClick={() =>
                            patch((s) => {
                              s.general.navigationEntries[entry.key] = !s.general.navigationEntries[entry.key];
                              return s;
                            })
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] ${
                            settings.general.navigationEntries[entry.key]
                              ? "border-primary/60 bg-primary/15 text-foreground"
                              : "border-border text-muted-foreground"
                          }`}
                        >
                          {entry.label}
                        </button>
                      ))}
                    </div>
                  </SettingRow>
                  <SettingRow
                    title="Project grouping"
                    description="Combine matching repositories across environments."
                  >
                    <Toggle
                      checked={settings.general.projectGrouping}
                      onChange={(v) => patch((s) => { s.general.projectGrouping = v; return s; })}
                    />
                  </SettingRow>
                  <SettingRow
                    title="Project order"
                    description="Order of projects in the sidebar project picker and command palette."
                  >
                    <SelectBox
                      value={settings.general.projectOrder}
                      onChange={(v) => patch((s) => { s.general.projectOrder = v; return s; })}
                      options={[
                        { value: "last_user_message", label: "Last user message" },
                        { value: "created_at", label: "Created at" },
                        { value: "manual", label: "Manual" },
                        { value: "alphabetical", label: "Alphabetical" },
                      ]}
                    />
                  </SettingRow>
                </SettingCard>

                <SettingCard title="Background Activity & Clock">
                  <SettingRow
                    title="Time format"
                    description="Displayed timestamp format in sidebar thread cards and timelines."
                  >
                    <SelectBox
                      value={settings.general.timeFormat ?? "relative"}
                      onChange={(v) => patch((s) => { s.general.timeFormat = v; return s; })}
                      options={[
                        { value: "relative", label: "Relative (now, 5m, 2d)" },
                        { value: "24h", label: "24-hour (17:20)" },
                        { value: "12h", label: "12-hour (5:20 PM)" },
                      ]}
                    />
                  </SettingRow>
                  <SettingRow
                    title="Background activity profile"
                    description="Controls remote git fetch and provider health check frequency."
                  >
                    <SelectBox
                      value={settings.general.backgroundActivityProfile}
                      onChange={(v) => patch((s) => { s.general.backgroundActivityProfile = v; return s; })}
                      options={[
                        { value: "balanced", label: "Balanced" },
                        { value: "performance", label: "Performance" },
                        { value: "battery_saver", label: "Battery saver" },
                      ]}
                    />
                  </SettingRow>
                </SettingCard>
              </>
            )}

            {section === "appearance" && (
              <AppearanceSettingsPanel
                settings={settings}
                patch={patch}
                highlightId={highlightId}
                highlightNonce={highlightNonce}
              />
            )}

            {section === "chat" && (
              <>
                <SettingCard title="Conversation & Streaming">
                  <SettingRow title="Response display mode" description="Stream tokens live, show finished paragraphs, or wait for the full response.">
                    <SelectBox
                      value={settings.chat.streamMode}
                      onChange={(v) => patch((s) => { s.chat.streamMode = v; return s; })}
                      options={[
                        { value: "live", label: "Stream live tokens" },
                        { value: "paragraphs", label: "Show finished paragraphs" },
                        { value: "wait_full", label: "Wait for the full response" },
                      ]}
                    />
                  </SettingRow>
                  <SettingRow title="Show reasoning traces" description="Display model thinking/reasoning tokens in a collapsible panel.">
                    <Toggle
                      checked={settings.chat.showReasoning}
                      onChange={(v) => patch((s) => { s.chat.showReasoning = v; return s; })}
                    />
                  </SettingRow>
                  <SettingRow title="Auto-expand reasoning" description="Expand thinking blocks automatically during generation.">
                    <Toggle
                      checked={settings.chat.autoExpandReasoning}
                      onChange={(v) => patch((s) => { s.chat.autoExpandReasoning = v; return s; })}
                    />
                  </SettingRow>
                  <SettingRow title="Show token usage" description="Display input/output token counts under assistant turns.">
                    <Toggle
                      checked={settings.chat.showTokenUsage}
                      onChange={(v) => patch((s) => { s.chat.showTokenUsage = v; return s; })}
                    />
                  </SettingRow>
                  <SettingRow title="Enter to send" description="Press Enter to send messages, Shift+Enter for a newline.">
                    <Toggle
                      checked={settings.chat.enterToSend}
                      onChange={(v) => patch((s) => { s.chat.enterToSend = v; return s; })}
                    />
                  </SettingRow>
                </SettingCard>

                <SettingCard title="Context Window & 1M Models">
                  <SettingRow
                    title="Chat column width"
                    description="Widen the conversation timeline and composer box across the screen."
                  >
                    <SelectBox
                      value={settings.chat.chatWidth ?? "wide"}
                      onChange={(v) =>
                        patch((s) => {
                          s.chat.chatWidth = v as "standard" | "wide" | "full";
                          return s;
                        })
                      }
                      options={[
                        { value: "standard", label: "Standard (760 px)" },
                        { value: "wide", label: "Wide (1040 px)" },
                        { value: "full", label: "Full width (100%)" },
                      ]}
                    />
                  </SettingRow>
                  <SettingRow
                    title="Default context compaction limit"
                    description="Fallback limit for models without an explicit 1M context window."
                  >
                    <SelectBox
                      value={String(settings.chat.autoCompactThreshold || 256_000)}
                      onChange={(v) =>
                        patch((s) => {
                          s.chat.autoCompactThreshold = Number(v) || 256_000;
                          return s;
                        })
                      }
                      options={[
                        { value: "128000", label: "128k tokens" },
                        { value: "256000", label: "256k tokens" },
                        { value: "512000", label: "512k tokens" },
                        { value: "1000000", label: "1M tokens (1,000,000)" },
                      ]}
                    />
                  </SettingRow>
                  <div className="px-4 py-3.5">
                    <div className="text-[13px] font-medium text-foreground">
                      1M Context Window per model
                    </div>
                    <div className="mt-0.5 text-[12px] text-muted-foreground">
                      Toggle 1M token context for specific models (also sends Anthropic <code className="font-mono text-foreground/85">context-1m-2025-08-07</code> beta header for Claude API).
                    </div>
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          { id: "gpt-6.3-astra", label: "GPT-6.3-Astra", defaultCtx: 1_050_000 },
                          { id: "gpt-6.2-sol", label: "GPT-6.2-Sol", defaultCtx: 1_050_000 },
                          { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", defaultCtx: 1_050_000 },
                          { id: "gpt-6-luna", label: "GPT-6-Luna", defaultCtx: 256_000 },
                          { id: "gpt-5.3-codex", label: "GPT-5.3-Codex", defaultCtx: 400_000 },
                          { id: "claude-opus-5-5", label: "Claude Opus 5.5", defaultCtx: 1_000_000 },
                          { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", defaultCtx: 1_000_000 },
                          { id: "claude-fable-5-2", label: "Claude Fable 5.2", defaultCtx: 1_000_000 },
                          { id: "gemini-4-carbon", label: "Gemini 4 Carbon", defaultCtx: 1_000_000 },
                          { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", defaultCtx: 1_000_000 },
                        ] as const
                      ).map((m) => {
                        const overrides = settings.chat.modelContextWindows ?? {};
                        const effective = overrides[m.id] ?? m.defaultCtx;
                        const is1M = effective >= 1_000_000;
                        return (
                          <div
                            key={m.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-black/20 px-3 py-2 text-[12px]"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium text-foreground">{m.label}</div>
                              <div className="font-mono text-[10.5px] text-muted-foreground">
                                {(effective / 1000).toLocaleString()}k tokens
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                patch((s) => {
                                  const map = { ...(s.chat.modelContextWindows ?? {}) };
                                  map[m.id] = is1M ? 256_000 : 1_000_000;
                                  s.chat.modelContextWindows = map;
                                  return s;
                                })
                              }
                              className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                                is1M
                                  ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300"
                                  : "border-white/[0.1] bg-white/[0.04] text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {is1M ? "1M ON" : "256k"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <input
                        value={custom1mModel}
                        onChange={(e) => setCustom1mModel(e.target.value)}
                        placeholder="Add custom model ID for 1M context (e.g. claude-sonnet-4-6)"
                        className="h-8 flex-1 rounded-lg border border-white/[0.11] bg-[#140f18] px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const mid = custom1mModel.trim();
                          if (!mid) return;
                          patch((s) => {
                            s.chat.modelContextWindows = {
                              ...(s.chat.modelContextWindows ?? {}),
                              [mid]: 1_000_000,
                            };
                            return s;
                          });
                          setCustom1mModel("");
                          pushToast("1M context enabled", `${mid} → 1,000,000 tokens`, "success");
                        }}
                        className="h-8 rounded-lg bg-primary px-3 text-[12px] font-medium text-white"
                      >
                        Enable 1M
                      </button>
                    </div>
                  </div>
                </SettingCard>

                <SettingCard title="Agent KX3 Harness Defaults">
                  <SettingRow title="Default harness mode" description="Mode applied to newly created threads.">
                    <SelectBox
                      value={settings.chat.defaultHarnessMode}
                      onChange={(v) => patch((s) => { s.chat.defaultHarnessMode = v; return s; })}
                      options={[
                        { value: "build", label: "Build (Autonomous)" },
                        { value: "chat", label: "Chat" },
                        { value: "plan", label: "Plan (Read-only)" },
                        { value: "ultra_codex", label: "Ultra Codex" },
                        { value: "debug", label: "Auto-Debug" },
                      ]}
                    />
                  </SettingRow>
                  <SettingRow title="Default permission mode" description="Controls tool execution approval policy for new threads.">
                    <SelectBox
                      value={settings.chat.defaultPermissionMode}
                      onChange={(v) => patch((s) => { s.chat.defaultPermissionMode = v; return s; })}
                      options={[
                        { value: "full_access", label: "Full access" },
                        { value: "accept_edits", label: "Accept edits" },
                        { value: "ask", label: "Ask first" },
                        { value: "plan", label: "Plan (read-only)" },
                      ]}
                    />
                  </SettingRow>
                  <SettingRow title="Prompt profile" description="System prompt envelope style ported from Agent KX3.">
                    <SelectBox
                      value={settings.chat.promptProfile}
                      onChange={(v) => patch((s) => { s.chat.promptProfile = v; return s; })}
                      options={[
                        { value: "standard", label: "Standard (Full KX3 Harness)" },
                        { value: "direct_unrestricted", label: "Direct concise" },
                        { value: "raw", label: "Raw minimal" },
                      ]}
                    />
                  </SettingRow>
                </SettingCard>
              </>
            )}

            {section === "diffs" && (
              <SettingCard title="Diffs & Pull Requests">
                <SettingRow title="Diff layout" description="Choose unified stacked diff or side-by-side split view.">
                  <SelectBox
                    value={settings.diffs.layout}
                    onChange={(v) => patch((s) => { s.diffs.layout = v; return s; })}
                    options={[
                      { value: "unified", label: "Stacked (Unified)" },
                      { value: "split", label: "Split" },
                    ]}
                  />
                </SettingRow>
                <SettingRow title="Word wrap" description="Wrap long lines inside the diff viewer.">
                  <Toggle checked={settings.diffs.wordWrap} onChange={(v) => patch((s) => { s.diffs.wordWrap = v; return s; })} />
                </SettingRow>
                <SettingRow title="Show line numbers" description="Display source line numbers in diff gutters.">
                  <Toggle checked={settings.diffs.showLineNumbers} onChange={(v) => patch((s) => { s.diffs.showLineNumbers = v; return s; })} />
                </SettingRow>
                <SettingRow title="Open pull requests in Agent KX3" description="Inspect PR diffs inside the built-in Source Control workbench.">
                  <Toggle checked={settings.diffs.openPullRequestsInApp} onChange={(v) => patch((s) => { s.diffs.openPullRequestsInApp = v; return s; })} />
                </SettingRow>
              </SettingCard>
            )}

            {section === "keybindings" && (
              <SettingCard title="Keyboard Shortcuts">
                {settings.keybindings.map((kb, idx) => (
                  <SettingRow key={kb.id} title={kb.label} description={kb.category}>
                    <input
                      value={kb.keys}
                      onChange={(e) =>
                        patch((s) => {
                          s.keybindings[idx].keys = e.target.value;
                          return s;
                        })
                      }
                      className="h-8 w-36 rounded-lg border border-white/[0.1] bg-[#111114] px-2.5 text-center font-mono text-[12px] text-foreground outline-none"
                    />
                  </SettingRow>
                ))}
              </SettingCard>
            )}

            {section === "voice" && (
              <SettingCard title="Voice Input & Speech">
                <SettingRow title="Enable voice input" description="Allow microphone dictation in the thread composer.">
                  <Toggle checked={settings.voice.enabled} onChange={(v) => patch((s) => { s.voice.enabled = v; return s; })} />
                </SettingRow>
                <SettingRow title="Dictation language" description="BCP-47 locale tag (e.g. ru-RU, en-US).">
                  <input
                    value={settings.voice.language}
                    onChange={(e) => patch((s) => { s.voice.language = e.target.value; return s; })}
                    className="h-8 w-36 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none"
                  />
                </SettingRow>
                <SettingRow title="Activation mode" description="How microphone push-to-talk activates.">
                  <SelectBox
                    value={settings.voice.activationMode}
                    onChange={(v) => patch((s) => { s.voice.activationMode = v; return s; })}
                    options={[
                      { value: "toggle", label: "Direct toggle" },
                      { value: "hold", label: "Hold" },
                      { value: "double_press", label: "Double press" },
                    ]}
                  />
                </SettingRow>
                <SettingRow title="Prefer local Whisper" description="Use local transcription engine when installed.">
                  <Toggle checked={settings.voice.useLocalWhisper} onChange={(v) => patch((s) => { s.voice.useLocalWhisper = v; return s; })} />
                </SettingRow>
              </SettingCard>
            )}

            {section === "snapshots" && (
              <>
                <SettingCard title="SnapShots Configuration">
                  <SettingRow title="Enable SnapShots" description="Capture lightweight workspace checkpoints before major edits.">
                    <Toggle checked={settings.snapshots.enabled} onChange={(v) => patch((s) => { s.snapshots.enabled = v; return s; })} />
                  </SettingRow>
                  <SettingRow title="Auto-snapshot before edits" description="Record file revisions automatically whenever the agent writes files.">
                    <Toggle checked={settings.snapshots.autoBeforeEdits} onChange={(v) => patch((s) => { s.snapshots.autoBeforeEdits = v; return s; })} />
                  </SettingRow>
                  <SettingRow title="Capture new snapshot" description="Save a named snapshot of the active workspace state.">
                    <div className="flex items-center gap-2">
                      <input
                        value={newSnapName}
                        onChange={(e) => setNewSnapName(e.target.value)}
                        placeholder="Snapshot label…"
                        className="h-8 w-44 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 text-[12px] text-foreground outline-none"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const label = newSnapName.trim() || `Snapshot ${new Date().toLocaleTimeString()}`;
                          await tauriBridge.extras.createSnapshot(activeProject?.id ?? null, activeThreadId, label);
                          playSnapshotSound();
                          setNewSnapName("");
                          await refreshExtras();
                          pushToast("Snapshot saved", label, "success");
                        }}
                        className="h-8 rounded-lg bg-primary px-3 text-[12px] font-medium text-white"
                      >
                        Capture
                      </button>
                    </div>
                  </SettingRow>
                </SettingCard>

                <SettingCard title={`Saved SnapShots (${snapshots.length})`}>
                  {snapshots.length === 0 ? (
                    <div className="px-4 py-4 text-[12px] text-muted-foreground">No snapshots captured yet.</div>
                  ) : (
                    snapshots.map((sn) => (
                      <SettingRow
                        key={sn.id}
                        title={sn.name}
                        description={`${sn.summary} · ${sn.fileCount} files · ${new Date(sn.createdAt).toLocaleString()}`}
                      >
                        <button
                          type="button"
                          onClick={async () => {
                            await tauriBridge.extras.deleteSnapshot(sn.id);
                            await refreshExtras();
                          }}
                          className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </SettingRow>
                    ))
                  )}
                </SettingCard>
              </>
            )}

            {section === "providers" && (
              <ProvidersSettingsPanel settings={settings} patch={patch} />
            )}

            {section === "skills" && <SkillsSettingsPanel />}

            {section === "plugins" && <PluginsSettingsPanel />}

            {section === "mcp" && <McpSettingsPanel />}

            {section === "tools" && <ToolsSettingsPanel />}

            {section === "hooks" && <HooksSettingsPanel />}

            {section === "workflows" && <WorkflowsSettingsPanel />}

            {section === "secrets" && <SecretsSettingsPanel />}

            {section === "threads" && (
              <>
                <SettingCard title="Thread Behavior">
                  <SettingRow
                    title="Thread title instructions"
                    description="Appended to the prompt for new and regenerated thread titles."
                  >
                    <input
                      value={settings.threads.titleInstructions}
                      onChange={(e) => patch((s) => { s.threads.titleInstructions = e.target.value; return s; })}
                      className="h-8 w-64 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 text-[12px] text-foreground outline-none"
                    />
                  </SettingRow>
                  <SettingRow title="Default integrated shell" description="Shell spawned by portable-pty and agent run_command.">
                    <SelectBox
                      value={settings.threads.defaultShell}
                      onChange={(v) => patch((s) => { s.threads.defaultShell = v; return s; })}
                      options={[
                        { value: "pwsh", label: "PowerShell 7 (pwsh)" },
                        { value: "powershell", label: "Windows PowerShell" },
                        { value: "cmd", label: "Command Prompt (cmd)" },
                        { value: "bash", label: "Git Bash" },
                        { value: "wsl", label: "WSL Linux" },
                      ]}
                    />
                  </SettingRow>
                </SettingCard>

                {(() => {
                  const prof = evaluateProfile(
                    settings.profile?.totalRequests ?? 0,
                    settings.profile?.totalXp ?? 0,
                  );
                  return (
                    <SettingCard title="Dota Rank & XP Progression">
                      <div className="p-4">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center gap-3.5">
                            <div
                              className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.1] bg-black/40"
                              style={{ boxShadow: `0 0 28px ${prof.tier.accentHex}44` }}
                            >
                              <img src={prof.tier.iconUrl} alt={prof.tier.nameEn} className="h-11 w-11 object-contain" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-[16px] font-semibold" style={{ color: prof.tier.secondaryHex }}>
                                  Level {prof.level} · {prof.tier.nameEn} ({prof.tier.nameRu})
                                </span>
                              </div>
                              <div className="mt-0.5 text-[12px] text-muted-foreground">
                                {prof.totalRequests.toLocaleString()} requests · {prof.totalXp.toLocaleString()} XP (+500 XP per prompt)
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => void importLegacyKx3Settings()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 text-[12px] font-medium text-foreground hover:bg-white/[0.1]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Import XP & History from Electron KX3</span>
                          </button>
                        </div>

                        <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.max(3, Math.round(prof.progressFraction * 100))}%`,
                              background: `linear-gradient(90deg, ${prof.tier.accentHex}, ${prof.tier.secondaryHex})`,
                            }}
                          />
                        </div>

                        {/* All 6 Tiers Medal Bar */}
                        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
                          {DOTA_TIERS.map((t) => {
                            const unlocked = prof.level >= t.minLevel;
                            const isCurrent = prof.tier.id === t.id;
                            return (
                              <div
                                key={t.id}
                                className={`flex flex-col items-center rounded-xl border p-2 text-center transition-all ${
                                  isCurrent
                                    ? "border-primary bg-primary/10"
                                    : unlocked
                                      ? "border-white/[0.09] bg-white/[0.02]"
                                      : "border-white/[0.05] opacity-40"
                                }`}
                              >
                                <img src={t.iconUrl} alt={t.nameEn} className="h-8 w-8 object-contain" />
                                <div className="mt-1 text-[11px] font-medium" style={{ color: t.secondaryHex }}>
                                  {t.nameEn}
                                </div>
                                <div className="font-mono text-[9.5px] text-muted-foreground">
                                  Lvl {t.minLevel}{t.maxLevel > t.minLevel ? `–${t.maxLevel}` : ""}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </SettingCard>
                  );
                })()}

                <SettingCard title="Hero Agents (Full Dota 2 Roster & Abilities)">
                  <div className="p-4">
                    <DotaHeroArsenalStage
                      agents={settings.agents}
                      activeAgentId={settings.activeAgentId}
                      onSelectAgent={(id) => patch((s) => { s.activeAgentId = id; return s; })}
                    />
                  </div>
                </SettingCard>
              </>
            )}

            {section === "browser" && (
              <SettingCard title="Browser Preview & Automation">
                <SettingRow title="Enable built-in preview settings" description="Configure viewport defaults for agent web inspection.">
                  <Toggle checked={settings.browser.enabled} onChange={(v) => patch((s) => { s.browser.enabled = v; return s; })} />
                </SettingRow>
                <SettingRow title="Browser viewport" description="Default emulation size when inspecting web layouts.">
                  <SelectBox
                    value={settings.browser.viewport}
                    onChange={(v) => patch((s) => { s.browser.viewport = v; return s; })}
                    options={[
                      { value: "desktop", label: "Desktop (1440×900)" },
                      { value: "tablet", label: "Tablet (820×1180)" },
                      { value: "mobile", label: "Mobile (390×844)" },
                    ]}
                  />
                </SettingRow>
                <SettingRow title="Default browser zoom" description="Initial zoom scale for the native embedded WebView2 browser (50%–200%).">
                  <SelectBox
                    value={String(settings.browser.zoomPercent || 100)}
                    onChange={(v) => patch((s) => { s.browser.zoomPercent = Number(v) || 100; return s; })}
                    className="w-36"
                    options={[
                      { value: "75", label: "75%" },
                      { value: "90", label: "90%" },
                      { value: "100", label: "100%" },
                      { value: "110", label: "110%" },
                      { value: "125", label: "125%" },
                      { value: "150", label: "150%" },
                    ]}
                  />
                </SettingRow>
                <SettingRow title="Open links in" description="Where clicked links in chat, PRs, and Issues open.">
                  <SelectBox
                    value={settings.browser.openLinksIn}
                    onChange={(v) => patch((s) => { s.browser.openLinksIn = v; return s; })}
                    options={[
                      { value: "app", label: "In-app native WebView2 browser" },
                      { value: "system", label: "System default browser" },
                    ]}
                  />
                </SettingRow>
                <SettingRow title="Search engine" description="Default search backend for web queries.">
                  <SelectBox
                    value={settings.browser.searchEngine}
                    onChange={(v) => patch((s) => { s.browser.searchEngine = v; return s; })}
                    options={[
                      { value: "duckduckgo", label: "DuckDuckGo" },
                      { value: "google", label: "Google" },
                      { value: "searxng", label: "SearXNG" },
                    ]}
                  />
                </SettingRow>
              </SettingCard>
            )}

            {section === "devices" && (
              <div className="space-y-4">
                <SettingCard title="Device Identity">
                  <SettingRow title="Device name" description="Label identifying this workstation across remote sessions and QR pairing.">
                    <input
                      value={settings.devices.deviceName}
                      onChange={(e) => patch((s) => { s.devices.deviceName = e.target.value; return s; })}
                      className="h-8 w-52 rounded-lg border border-white/[0.11] bg-[#0b1220] px-2.5 text-[12.5px] text-foreground outline-none"
                    />
                  </SettingRow>
                </SettingCard>
                <MobileRemoteSettingsPanel />
              </div>
            )}

            {section === "scheduled-tasks" && (
              <>
                <SettingCard title="Create Scheduled Agent Task">
                  <div className="space-y-2.5 p-4">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        value={newTaskName}
                        onChange={(e) => setNewTaskName(e.target.value)}
                        placeholder="Task name (e.g. Nightly repo audit)"
                        className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 text-[12.5px] text-foreground outline-none"
                      />
                      <input
                        value={newTaskCron}
                        onChange={(e) => setNewTaskCron(e.target.value)}
                        placeholder="Cron expression (0 9 * * *)"
                        className="h-8 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none"
                      />
                    </div>
                    <textarea
                      value={newTaskPrompt}
                      onChange={(e) => setNewTaskPrompt(e.target.value)}
                      placeholder="Prompt to execute autonomously…"
                      rows={2}
                      className="w-full rounded-lg border border-white/[0.11] bg-[#111114] p-2.5 text-[12.5px] text-foreground outline-none"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!newTaskName.trim() || !newTaskPrompt.trim()) return;
                        await tauriBridge.extras.upsertScheduledTask({
                          name: newTaskName.trim(),
                          prompt: newTaskPrompt.trim(),
                          cron: newTaskCron.trim() || "0 9 * * *",
                          projectId: activeProject?.id ?? null,
                          enabled: true,
                        });
                        setNewTaskName("");
                        setNewTaskPrompt("");
                        await refreshExtras();
                        pushToast("Scheduled task saved", newTaskName, "success");
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add task
                    </button>
                  </div>
                </SettingCard>

                <SettingCard title={`Scheduled Tasks (${scheduledTasks.length})`}>
                  {scheduledTasks.length === 0 ? (
                    <div className="px-4 py-4 text-[12px] text-muted-foreground">No scheduled tasks configured.</div>
                  ) : (
                    scheduledTasks.map((task) => (
                      <SettingRow
                        key={task.id}
                        title={task.name}
                        description={`${task.cron} · ${task.prompt.slice(0, 80)}`}
                      >
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const tid = await tauriBridge.extras.runScheduledTaskNow(task.id);
                              pushToast("Task triggered", `Running in thread ${tid.slice(0, 8)}`, "success");
                              close();
                            }}
                            title="Run now"
                            className="rounded-lg border border-border p-1.5 text-foreground hover:bg-white/[0.08]"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await tauriBridge.extras.deleteScheduledTask(task.id);
                              await refreshExtras();
                            }}
                            className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </SettingRow>
                    ))
                  )}
                </SettingCard>
              </>
            )}

            {section === "projects" && (
              <SettingCard title={`Workspaces & Projects (${projects.length})`}>
                <SettingRow title="Add local workspace" description="Register a folder so agents can read, edit, diff, and run commands inside it.">
                  <button
                    type="button"
                    onClick={() => void pickAndAddProject()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-white"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    Choose folder…
                  </button>
                </SettingRow>
                {projects.map((p) => {
                  const pext = projectExtensions[p.id];
                  const isOpen = expandedProjectId === p.id;
                  return (
                    <div key={p.id} className="px-4 py-3.5">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-medium text-foreground">{p.name}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                                pext?.skillMode === "custom"
                                  ? "bg-primary/20 text-primary"
                                  : "bg-white/[0.07] text-muted-foreground"
                              }`}
                            >
                              {pext?.skillMode === "custom"
                                ? `Custom: ${pext.enabledSkills.length} skills · ${pext.autoMcpServers.length} MCP`
                                : `Inherit global${pext?.autoMcpServers.length ? ` · ${pext.autoMcpServers.length} MCP` : ""}`}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[12px] text-muted-foreground">
                            {p.path}
                            {p.gitBranch ? ` · branch: ${p.gitBranch}` : ""}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedProjectId(isOpen ? null : p.id)}
                            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] transition-colors ${
                              isOpen
                                ? "border-primary bg-primary/15 text-foreground"
                                : "border-white/[0.11] bg-white/[0.04] text-foreground/90 hover:bg-white/[0.08]"
                            }`}
                          >
                            <Sparkles className="h-3.5 w-3.5 text-primary" />
                            <span>Skills & MCP</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void removeProject(p.id)}
                            className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="mt-3">
                          <ProjectExtensionsEditor projectId={p.id} projectName={p.name} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </SettingCard>
            )}

            {section === "source-control" && (
              <SettingCard title="Source Control & Issues">
                <SettingRow title="Default Git remote" description="Remote used for branch tracking and pushes.">
                  <input
                    value={settings.sourceControl.defaultRemote}
                    onChange={(e) => patch((s) => { s.sourceControl.defaultRemote = e.target.value; return s; })}
                    className="h-8 w-40 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none"
                  />
                </SettingRow>
                <SettingRow title="Auto-pull on workspace open" description="Run fast-forward git pull when switching projects.">
                  <Toggle
                    checked={settings.sourceControl.autoPullOnOpen}
                    onChange={(v) => patch((s) => { s.sourceControl.autoPullOnOpen = v; return s; })}
                  />
                </SettingRow>
                <SettingRow title="GitHub Personal Access Token" description="Used for PR/issue metadata and private repo operations.">
                  <input
                    type="password"
                    value={settings.sourceControl.githubToken}
                    placeholder="ghp_..."
                    onChange={(e) => patch((s) => { s.sourceControl.githubToken = e.target.value; return s; })}
                    className="h-8 w-56 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none"
                  />
                </SettingRow>
              </SettingCard>
            )}

            {section === "worktrees" && (
              <>
                <SettingCard title="Worktree Settings">
                  <SettingRow title="Default thread environment mode" description="Run agents directly in the project or isolate each thread in a Git worktree.">
                    <SelectBox
                      value={settings.worktrees.defaultEnvMode}
                      onChange={(v) => patch((s) => { s.worktrees.defaultEnvMode = v; return s; })}
                      options={[
                        { value: "local", label: "Local workspace" },
                        { value: "worktree", label: "Isolated Git worktree" },
                      ]}
                    />
                  </SettingRow>
                  <SettingRow title="Worktree base directory" description="Leave empty to create sibling worktrees beside the repo.">
                    <input
                      value={settings.worktrees.directory}
                      placeholder="Default"
                      onChange={(e) => patch((s) => { s.worktrees.directory = e.target.value; return s; })}
                      className="h-8 w-56 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none"
                    />
                  </SettingRow>
                  {activeProject && (
                    <SettingRow title="Create worktree" description={`New branch worktree for ${activeProject.name}.`}>
                      <div className="flex items-center gap-2">
                        <input
                          value={newWorktreeBranch}
                          onChange={(e) => setNewWorktreeBranch(e.target.value)}
                          placeholder="feat/my-branch"
                          className="h-8 w-44 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[12px] text-foreground outline-none"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!newWorktreeBranch.trim()) return;
                            try {
                              const out = await tauriBridge.git.createWorktree(
                                activeProject.path,
                                newWorktreeBranch.trim(),
                                settings.worktrees.directory || null,
                              );
                              setNewWorktreeBranch("");
                              await refreshGit();
                              pushToast("Worktree created", out, "success");
                            } catch (e) {
                              pushToast("Worktree error", String(e), "error");
                            }
                          }}
                          className="h-8 rounded-lg bg-primary px-3 text-[12px] font-medium text-white"
                        >
                          Create
                        </button>
                      </div>
                    </SettingRow>
                  )}
                </SettingCard>

                <SettingCard title={`Active Git Worktrees (${gitSummary?.worktrees.length ?? 0})`}>
                  {!gitSummary?.worktrees.length ? (
                    <div className="px-4 py-4 text-[12px] text-muted-foreground">No worktrees detected for the current workspace.</div>
                  ) : (
                    gitSummary.worktrees.map((wt) => (
                      <SettingRow key={wt.path} title={wt.branch || "(detached)"} description={wt.path}>
                        {wt.isMain ? (
                          <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[11px] text-muted-foreground">Main</span>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!activeProject) return;
                              await tauriBridge.git.removeWorktree(activeProject.path, wt.path);
                              await refreshGit();
                            }}
                            className="rounded-lg border border-border px-2.5 py-1 text-[11.5px] text-red-400 hover:bg-red-500/15"
                          >
                            Remove
                          </button>
                        )}
                      </SettingRow>
                    ))
                  )}
                </SettingCard>
              </>
            )}

            {section === "environments" && (
              <>
                <SettingCard title="Execution Environments">
                  {settings.environments.map((env, idx) => (
                    <SettingRow key={env.id} title={env.name} description={`${env.kind.toUpperCase()} · ${env.endpoint}`}>
                      <Toggle
                        checked={env.enabled}
                        onChange={(v) =>
                          patch((s) => {
                            s.environments[idx].enabled = v;
                            return s;
                          })
                        }
                      />
                    </SettingRow>
                  ))}
                  <SettingRow
                    title="KX3 Cloud Gateway health check"
                    description={gatewayMsg ?? `Verify connectivity to ${settings.sharing.gatewayUrl || "configured gateway"}.`}
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        const rep = await tauriBridge.gateway.checkHealth();
                        setGatewayMsg(rep.message);
                        pushToast("KX3 Cloud Gateway", rep.message, rep.ok ? "success" : "error");
                      }}
                      className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 text-[12px] text-foreground hover:bg-white/[0.1]"
                    >
                      Test Gateway
                    </button>
                  </SettingRow>
                </SettingCard>

                <SettingCard title={`Discovered SSH Profiles (~/.ssh/config · ${sshProfiles.length})`}>
                  {sshProfiles.length === 0 ? (
                    <div className="px-4 py-4 text-[12px] text-muted-foreground">
                      No hosts found in <code className="font-mono">~/.ssh/config</code>.
                    </div>
                  ) : (
                    sshProfiles.map((hp) => (
                      <SettingRow
                        key={hp.alias}
                        title={hp.alias}
                        description={`${hp.user ? `${hp.user}@` : ""}${hp.hostName}:${hp.port}`}
                      >
                        <span className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                          ssh {hp.alias}
                        </span>
                      </SettingRow>
                    ))
                  )}
                </SettingCard>
              </>
            )}

            {section === "sharing" && (
              <SettingCard title="Sharing, Access & KX3 Cloud Gateway (All Environments in Scope)">
                <SettingRow
                  title="Enable all environments in scope"
                  description="Release 6733 parity: toggle Sharing & execution access across every configured environment at once."
                >
                  <Toggle
                    checked={settings.environments.every((e) => e.enabled)}
                    onChange={(v) =>
                      patch((s) => {
                        s.environments = s.environments.map((e) => ({ ...e, enabled: v }));
                        return s;
                      })
                    }
                  />
                </SettingRow>
                <SettingRow title="Server exposure mode" description="Controls local binding scope for companion clients.">
                  <SelectBox
                    value={settings.sharing.exposureMode}
                    onChange={(v) => patch((s) => { s.sharing.exposureMode = v; return s; })}
                    options={[
                      { value: "loopback", label: "Localhost only (127.0.0.1)" },
                      { value: "lan", label: "Local network (LAN)" },
                      { value: "tailscale", label: "Tailscale Serve" },
                    ]}
                  />
                </SettingRow>
                <SettingRow title="KX3 Cloud Gateway URL" description="Cloudflare Workers gateway from e:\\agentkx3\\backend.">
                  <input
                    value={settings.sharing.gatewayUrl}
                    onChange={(e) => patch((s) => { s.sharing.gatewayUrl = e.target.value; return s; })}
                    className="h-8 w-64 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[11.5px] text-foreground outline-none"
                  />
                </SettingRow>
                <SettingRow title="HTTP/SOCKS Proxy URL" description="Optional outbound proxy for LLM requests (e.g. socks5://127.0.0.1:10808).">
                  <input
                    value={settings.sharing.proxyUrl}
                    placeholder="Direct connection"
                    onChange={(e) => patch((s) => { s.sharing.proxyUrl = e.target.value; return s; })}
                    className="h-8 w-64 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 font-mono text-[11.5px] text-foreground outline-none"
                  />
                </SettingRow>
                <SettingRow title="DNS-over-HTTPS (DoH)" description="Prefer encrypted DNS resolution when supported.">
                  <Toggle
                    checked={settings.sharing.dohEnabled}
                    onChange={(v) => patch((s) => { s.sharing.dohEnabled = v; return s; })}
                  />
                </SettingRow>
              </SettingCard>
            )}

            {section === "maintenance" && (
              <>
                <SettingCard title="Storage & SQLite Maintenance">
                  <SettingRow
                    title="Full migration from Electron InvokerKX3"
                    description="Imports custom providers, workspaces, chat history, memories, and your Dota Tier XP from %APPDATA%\\invokerkx3-desktop."
                  >
                    <button
                      type="button"
                      onClick={() => void importLegacyKx3Settings()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-white hover:opacity-90"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Import Everything
                    </button>
                  </SettingRow>
                  <SettingRow
                    title="SQLite database"
                    description={
                      diagnostics
                        ? `${diagnostics.dbPath} (${(diagnostics.dbSizeBytes / 1024).toFixed(1)} KB)`
                        : "Loading database status…"
                    }
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await tauriBridge.extras.vacuumDb();
                        await refreshExtras();
                        pushToast("Database compacted", `Current size: ${(res.dbSizeBytes / 1024).toFixed(1)} KB`, "success");
                      }}
                      className="h-8 rounded-lg border border-white/[0.12] bg-[#111114] px-3 text-[12px] text-foreground hover:bg-white/[0.08]"
                    >
                      Vacuum DB
                    </button>
                  </SettingRow>
                </SettingCard>

                <SettingCard title={`Agent Memories (${memories.length})`}>
                  <div className="space-y-2 p-4">
                    <div className="flex gap-2">
                      <input
                        value={newMemoryTitle}
                        onChange={(e) => setNewMemoryTitle(e.target.value)}
                        placeholder="Memory title…"
                        className="h-8 w-44 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 text-[12px] text-foreground outline-none"
                      />
                      <input
                        value={newMemoryContent}
                        onChange={(e) => setNewMemoryContent(e.target.value)}
                        placeholder="Fact or instruction persisted across all threads…"
                        className="h-8 flex-1 rounded-lg border border-white/[0.11] bg-[#111114] px-2.5 text-[12px] text-foreground outline-none"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!newMemoryTitle.trim() || !newMemoryContent.trim()) return;
                          await tauriBridge.extras.saveMemory("instant", newMemoryTitle.trim(), newMemoryContent.trim());
                          setNewMemoryTitle("");
                          setNewMemoryContent("");
                          await refreshExtras();
                        }}
                        className="h-8 rounded-lg bg-primary px-3 text-[12px] font-medium text-white"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                  {memories.map((m) => (
                    <SettingRow key={m.id} title={m.title} description={m.content}>
                      <button
                        type="button"
                        onClick={async () => {
                          await tauriBridge.extras.deleteMemory(m.id);
                          await refreshExtras();
                        }}
                        className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </SettingRow>
                  ))}
                </SettingCard>
              </>
            )}

            {section === "labs" && (
              <SettingCard title="Experimental Harness Features">
                <SettingRow title="Self-healing LLM wire" description="Automatically strip rejected stream_options / reasoning_effort parameters and persist quirks per model in SQLite.">
                  <Toggle checked={settings.labs.selfHealingWire} onChange={(v) => patch((s) => { s.labs.selfHealingWire = v; return s; })} />
                </SettingRow>
                <SettingRow title="XML tool bridge fallback" description="Fallback to XML-framed tool calls for local models without native function calling.">
                  <Toggle checked={settings.labs.xmlToolBridge} onChange={(v) => patch((s) => { s.labs.xmlToolBridge = v; return s; })} />
                </SettingRow>
                <SettingRow title="Parallel subagent fan-out" description="Enable multi-task decomposition across concurrent Rust worker loops.">
                  <Toggle checked={settings.labs.parallelSubagents} onChange={(v) => patch((s) => { s.labs.parallelSubagents = v; return s; })} />
                </SettingRow>
              </SettingCard>
            )}

            {section === "about" && (
              <SettingCard title="About KX3 Code">
                <div className="flex items-center gap-3.5 border-b border-white/[0.06] px-4 py-3.5">
                  <img
                    src="/kx3-icon.png"
                    alt="KX3 Code"
                    className="h-12 w-12 shrink-0 rounded-2xl shadow-[0_6px_24px_rgba(14,165,233,0.35)]"
                  />
                  <div>
                    <div className="text-[14px] font-semibold text-foreground">
                      KX3 Code · Morphling Ocean Edition
                    </div>
                    <div className="text-[12px] text-muted-foreground">
                      Native Tauri v2 + Rust Harness · Antigravity Engine · Rust Mobile Remote API v1
                    </div>
                  </div>
                </div>
                <SettingRow title="Version" description="Native Tauri v2 + Rust Harness (Antigravity Parity + Rust Mobile Remote + Direct Claude & Codex CLI)">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(`KX3 Code v${diagnostics?.appVersion ?? "21.0.0"} (Tauri v2 + Rust)`);
                      setCopiedVersion(true);
                      setTimeout(() => setCopiedVersion(false), 1500);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.11] bg-[#111114] px-3 py-1 font-mono text-[12px] text-foreground hover:bg-white/[0.08]"
                  >
                    {copiedVersion ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : null}
                    <span>v{diagnostics?.appVersion ?? "21.0.0"}</span>
                  </button>
                </SettingRow>
                <SettingRow
                  title="GitHub Releases Auto-Updater"
                  description={
                    updateInfo?.updateAvailable
                      ? updateInfo.downloaded
                        ? `v${updateInfo.latestVersion} is downloaded and ready to install.`
                        : updateDownloading
                          ? `Downloading v${updateInfo.latestVersion} (${updateProgress ?? 0}%)…`
                          : `New release v${updateInfo.latestVersion} is available on github.com/kendoxion/kX3-AgentBerg.`
                      : updateInfo
                        ? `Up to date (latest on GitHub: v${updateInfo.latestVersion}).`
                        : "Checks github.com/kendoxion/kX3-AgentBerg/releases/latest automatically."
                  }
                >
                  <div className="flex items-center gap-2">
                    {updateInfo?.updateAvailable && updateInfo.downloaded ? (
                      <button
                        type="button"
                        onClick={() => void restartToUpdate()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-white hover:opacity-90"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Restart to update</span>
                      </button>
                    ) : updateInfo?.updateAvailable && updateInfo.downloadUrl ? (
                      <button
                        type="button"
                        disabled={updateDownloading}
                        onClick={() => void downloadUpdate()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-white disabled:opacity-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{updateDownloading ? `${updateProgress ?? 0}%` : `Download v${updateInfo.latestVersion}`}</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={updateChecking}
                      onClick={() => void checkForUpdates(false)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.11] bg-[#111114] px-3 text-[12px] text-foreground hover:bg-white/[0.08] disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${updateChecking ? "animate-spin" : ""}`} />
                      <span>{updateChecking ? "Checking…" : "Check for updates"}</span>
                    </button>
                  </div>
                </SettingRow>
                {diagnostics && (
                  <>
                    <SettingRow title="Host platform" description={`${diagnostics.os} (${diagnostics.arch}) · ${diagnostics.cpuCount} CPU threads · ${diagnostics.usedMemoryMb} / ${diagnostics.totalMemoryMb} MB RAM`}>
                      <span className="font-mono text-[11.5px] text-muted-foreground">Native Rust</span>
                    </SettingRow>
                    <SettingRow title="Detected toolchain" description={`Git: ${diagnostics.gitVersion ?? "n/a"} · Rust: ${diagnostics.rustVersion ?? "n/a"} · Node: ${diagnostics.nodeVersion ?? "n/a"}`}>
                      <span className="font-mono text-[11.5px] text-emerald-400">
                        {diagnostics.pwshAvailable ? "pwsh ready" : "powershell"}
                      </span>
                    </SettingRow>
                  </>
                )}
              </SettingCard>
            )}

            {section === "archive" && (
              <SettingCard title={`Archived Threads (${archivedThreads.length})`}>
                {archivedThreads.length > 0 && (
                  <SettingRow title="Purge archived threads" description="Permanently delete all archived threads and their messages.">
                    <button
                      type="button"
                      onClick={async () => {
                        const n = await tauriBridge.extras.clearArchived();
                        pushToast("Archive cleared", `Deleted ${n} archived thread(s).`, "success");
                        window.location.reload();
                      }}
                      className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1 text-[12px] text-red-300 hover:bg-red-500/20"
                    >
                      Clear archive
                    </button>
                  </SettingRow>
                )}
                {archivedThreads.length === 0 ? (
                  <div className="px-4 py-4 text-[12px] text-muted-foreground">No archived threads.</div>
                ) : (
                  archivedThreads.map((t) => (
                    <SettingRow
                      key={t.id}
                      title={t.title}
                      description={`Archived ${t.archivedAt ? new Date(t.archivedAt).toLocaleString() : ""}`}
                    >
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void updateThread(t.id, { archived: false })}
                          className="rounded-lg border border-border px-2.5 py-1 text-[11.5px] text-foreground hover:bg-white/[0.08]"
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteThread(t.id)}
                          className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </SettingRow>
                  ))
                )}
              </SettingCard>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
