import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Clapperboard, Download, FileArchive, Flame, FolderInput, Gamepad2, GitBranch, KeyRound, Layers, Plug, Plus, RefreshCw, Search, Terminal, Trash2 } from "lucide-react";
import {
  catalogEntryToServerConfig,
  filterMcpCatalog,
  type McpPluginCategory,
} from "@shared/domain/mcpCatalog";
import { CURATED_SKILL_PACKS, parseQuickMcpInput } from "@shared/domain/mcpQuickInstall";
import { groupSkillsByPack } from "@shared/domain/skillGrouping";
import { useWorkstationStore } from "@/store/useWorkstationStore";

const CATEGORIES: McpPluginCategory[] = ["ALL", "MEDIA", "DEV", "SEARCH", "DOCS", "PRODUCTIVITY", "CLOUD"];

export const SkillsMcpView: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const mcpStates = useWorkstationStore((s) => s.mcpStates);
  const skills = useWorkstationStore((s) => s.skills);
  const refreshSkillsMcp = useWorkstationStore((s) => s.refreshSkillsMcp);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [tab, setTab] = useState<"mcp" | "catalog" | "skills">("skills");
  const [catQuery, setCatQuery] = useState("");
  const [catFilter, setCatFilter] = useState<McpPluginCategory>("ALL");
  const [freeOnly, setFreeOnly] = useState(false);

  // Skills filter, search & pack accordions
  const [skillQuery, setSkillQuery] = useState("");
  const [skillFilter, setSkillFilter] = useState<"all" | "firecrawl" | "higgsfield" | "local">("all");
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Firecrawl status
  const [rbStatus, setRbStatus] = useState<Awaited<ReturnType<typeof window.kx3.mcp.getRobloxStatus>> | null>(null);
  const [connectingRb, setConnectingRb] = useState<"official" | "community" | "plugin" | null>(null);
  const [fcStatus, setFcStatus] = useState<{
    authenticated: boolean;
    configured: boolean;
    status: string;
    toolCount: number;
    firecrawlSkillsCount: number;
    error?: string;
  } | null>(null);
  const [connectingFc, setConnectingFc] = useState(false);

  // Higgsfield status
  const [hfStatus, setHfStatus] = useState<{
    authenticated: boolean;
    method: "oauth" | "cli" | "api_key" | "none";
    configured: boolean;
    status: string;
    toolCount: number;
    higgsfieldSkillsCount: number;
    error?: string;
  } | null>(null);
  const [hfModels, setHfModels] = useState<{
    connected: boolean;
    requiresAuth: boolean;
    models: Array<{ id: string; name: string; category: "image" | "video" | "audio" | "tool"; toolName?: string }>;
    accountSummary?: string;
    error?: string;
  } | null>(null);
  const [connectingHf, setConnectingHf] = useState(false);
  const [installingHfSkills, setInstallingHfSkills] = useState(false);
  const [authorizingServerId, setAuthorizingServerId] = useState<string | null>(null);

  // New stdio/HTTP MCP form
  const [srvName, setSrvName] = useState("");
  const [srvTransport, setSrvTransport] = useState<"stdio" | "streamable_http">("stdio");
  const [srvCmdOrUrl, setSrvCmdOrUrl] = useState("");
  const [srvArgs, setSrvArgs] = useState("");
  const [srvKey, setSrvKey] = useState("");

  // GitHub skill importer + Quick MCP paste installer
  const [ghUrl, setGhUrl] = useState("");
  const [importingGh, setImportingGh] = useState(false);
  const [installingPackId, setInstallingPackId] = useState<string | null>(null);
  const [quickMcpInput, setQuickMcpInput] = useState("");
  const [installingQuickMcp, setInstallingQuickMcp] = useState(false);

  const loadIntegrationStatuses = (forceHfModels = false) => {
    void window.kx3.mcp.getFirecrawlStatus().then(setFcStatus);
    void window.kx3.mcp.getRobloxStatus().then(setRbStatus).catch(() => undefined);
    void window.kx3.mcp.getHiggsfieldStatus().then(setHfStatus);
    void window.kx3.mcp.listHiggsfieldModels(forceHfModels).then(setHfModels).catch(() => undefined);
  };

  useEffect(() => {
    loadIntegrationStatuses();
  }, [mcpStates.length, skills.length]);

  const filteredSkills = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    return skills.filter((sk) => {
      if (skillFilter === "firecrawl" && !sk.name.startsWith("firecrawl")) return false;
      if (skillFilter === "higgsfield" && !sk.name.toLowerCase().includes("higgsfield")) return false;
      if (skillFilter === "local" && sk.source !== "local") return false;
      if (q && !sk.name.toLowerCase().includes(q) && !sk.description.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [skills, skillQuery, skillFilter]);

  const skillGroups = useMemo(() => groupSkillsByPack(filteredSkills), [filteredSkills]);

  if (!settings) return null;
  const isRu = settings.ui.locale !== "en";
  const catalogEntries = filterMcpCatalog(catQuery, catFilter, freeOnly);
  const firecrawlSkillsCount = skills.filter((s) => s.name.startsWith("firecrawl")).length;
  const higgsfieldSkillsCount = skills.filter((s) => s.name.toLowerCase().includes("higgsfield")).length;

  const syncMcp = async (nextServers: typeof settings.tools.mcpServers) => {
    await saveSettings({ ...settings, tools: { ...settings.tools, mcpServers: nextServers } });
    await window.kx3.mcp.syncServers(nextServers);
    await refreshSkillsMcp();
    loadIntegrationStatuses();
  };

  const connectRobloxNow = async (kind: "official" | "community") => {
    setConnectingRb(kind);
    try {
      const res = await window.kx3.mcp.connectRoblox(kind);
      await useWorkstationStore.getState().refreshSettings();
      await refreshSkillsMcp();
      loadIntegrationStatuses();
      showToast(
        res.ok
          ? `Roblox Studio MCP подключён (${res.toolCount} инстр.)`
          : `Roblox Studio MCP: ${res.hint ?? res.error ?? res.status}`,
      );
    } finally {
      setConnectingRb(null);
    }
  };

  const installRobloxPluginNow = async () => {
    setConnectingRb("plugin");
    try {
      const res = await window.kx3.mcp.installRobloxPlugin();
      loadIntegrationStatuses();
      showToast(res.ok ? `Плагин установлен: ${res.path}. Перезапустите Studio.` : `Плагин: ${res.error}`);
    } finally {
      setConnectingRb(null);
    }
  };

  const connectFirecrawlNow = async () => {
    setConnectingFc(true);
    try {
      const res = await window.kx3.mcp.connectFirecrawl();
      await useWorkstationStore.getState().refreshSettings();
      await refreshSkillsMcp();
      loadIntegrationStatuses();
      if (res.ok) {
        showToast(`Firecrawl MCP подключён (${res.toolCount} инстр., ${res.skillsCount} скиллов)`);
      } else {
        showToast(res.error ? `Firecrawl MCP: ${res.error}` : `Статус Firecrawl MCP: ${res.status}`);
      }
    } finally {
      setConnectingFc(false);
    }
  };

  const connectHiggsfieldNow = async (forceReauth = false) => {
    setConnectingHf(true);
    try {
      if (!hfStatus?.authenticated || forceReauth) {
        showToast(isRu ? "Открыт браузер для входа в Higgsfield OAuth…" : "Browser opened for Higgsfield OAuth sign-in…");
      }
      const res = await window.kx3.mcp.connectHiggsfield(forceReauth);
      await useWorkstationStore.getState().refreshSettings();
      await refreshSkillsMcp();
      loadIntegrationStatuses(true);
      if (res.ok) {
        showToast(
          isRu
            ? `Higgsfield MCP подключён (${res.toolCount} инстр.)`
            : `Higgsfield MCP connected (${res.toolCount} tools)`,
        );
      } else {
        showToast(res.error ? `Higgsfield MCP: ${res.error}` : `Higgsfield MCP: ${res.status}`);
      }
    } finally {
      setConnectingHf(false);
    }
  };

  const installHiggsfieldSkills = async () => {
    setInstallingHfSkills(true);
    try {
      const res = await window.kx3.skills.importGithub("higgsfield-ai/skills");
      await refreshSkillsMcp();
      loadIntegrationStatuses();
      showToast(
        res.ok
          ? isRu
            ? `Установлено скиллов Higgsfield: ${res.count}`
            : `Installed Higgsfield skills: ${res.count}`
          : res.error ?? "Не удалось установить higgsfield-ai/skills",
      );
    } finally {
      setInstallingHfSkills(false);
    }
  };

  const authorizeOAuthNow = async (serverId: string, forceReauth = false) => {
    setAuthorizingServerId(serverId);
    try {
      showToast(isRu ? "Открыт браузер для OAuth-входа…" : "Browser opened for OAuth sign-in…");
      const res = await window.kx3.mcp.authorizeOAuth(serverId, forceReauth);
      await useWorkstationStore.getState().refreshSettings();
      await refreshSkillsMcp();
      loadIntegrationStatuses();
      if (res.ok) {
        showToast(isRu ? `OAuth подключён (${res.toolCount} инстр.)` : `OAuth connected (${res.toolCount} tools)`);
      } else {
        showToast(res.error ?? `OAuth status: ${res.status}`);
      }
    } finally {
      setAuthorizingServerId(null);
    }
  };

  const addServer = async () => {
    if (!srvName.trim() || !srvCmdOrUrl.trim()) return;
    const next = [
      ...settings.tools.mcpServers,
      {
        id: `mcp_${Date.now().toString(36)}`,
        name: srvName.trim(),
        transport: srvTransport,
        url: srvTransport === "streamable_http" ? srvCmdOrUrl.trim() : "",
        command: srvTransport === "stdio" ? srvCmdOrUrl.trim() : undefined,
        args: srvTransport === "stdio" ? srvArgs.trim().split(/\s+/).filter(Boolean) : undefined,
        apiKey: srvKey.trim(),
        headers: [],
        enabled: true,
      },
    ];
    setSrvName("");
    setSrvCmdOrUrl("");
    setSrvArgs("");
    setSrvKey("");
    await syncMcp(next);
    showToast("MCP-сервер добавлен и синхронизирован");
  };

  const importExternal = async () => {
    const res = await window.kx3.mcp.importExternalConfig();
    await useWorkstationStore.getState().refreshSettings();
    await refreshSkillsMcp();
    showToast(
      res.imported > 0
        ? `Импортировано ${res.imported} MCP из ${res.source}`
        : "Конфиги Claude Desktop / Cursor / Gemini MCP не найдены",
    );
  };

  const importGithubSkill = async (overrideRepo?: string, packId?: string) => {
    const target = (overrideRepo ?? ghUrl).trim();
    if (!target) return;
    setImportingGh(true);
    if (packId) setInstallingPackId(packId);
    try {
      const res = await window.kx3.skills.importGithub(target);
      await refreshSkillsMcp();
      loadIntegrationStatuses();
      showToast(res.ok ? `Установлено скиллов: ${res.count}` : res.error ?? "Ошибка импорта с GitHub");
      if (res.ok && !overrideRepo) setGhUrl("");
    } finally {
      setImportingGh(false);
      setInstallingPackId(null);
    }
  };

  const quickInstallMcp = async () => {
    const parsed = parseQuickMcpInput(quickMcpInput);
    if (!parsed.ok) {
      showToast(parsed.error ?? "Не удалось распознать MCP-конфиг");
      return;
    }
    setInstallingQuickMcp(true);
    try {
      const existingByKey = new Set(
        settings.tools.mcpServers.map((s) =>
          s.transport === "streamable_http" ? `url:${s.url.toLowerCase()}` : `cmd:${s.command}:${(s.args ?? []).join(" ")}`,
        ),
      );
      const fresh = parsed.servers.filter((s) => {
        const key =
          s.transport === "streamable_http" ? `url:${s.url.toLowerCase()}` : `cmd:${s.command}:${(s.args ?? []).join(" ")}`;
        return !existingByKey.has(key);
      });
      if (fresh.length === 0) {
        showToast(isRu ? "Эти MCP-серверы уже добавлены" : "These MCP servers are already configured");
        return;
      }
      await syncMcp([...settings.tools.mcpServers, ...fresh]);
      setQuickMcpInput("");
      showToast(
        isRu
          ? `Установлено и подключено MCP: ${fresh.map((s) => s.name).join(", ")}`
          : `Installed & connected MCP: ${fresh.map((s) => s.name).join(", ")}`,
      );
    } finally {
      setInstallingQuickMcp(false);
    }
  };

  return (
    <section className="flex h-full flex-1 flex-col overflow-hidden p-5" style={{ background: "var(--kx-canvas)" }}>
      {/* Featured Native MCP Integrations: Higgsfield AI (OAuth 2.1) & Firecrawl */}
      <div className="mb-4 grid max-w-[1040px] gap-3 text-xs lg:grid-cols-2">
        {/* Higgsfield AI MCP (Official Hosted OAuth 2.1 PKCE + CLI) */}
        <div className="kx-surface-card flex flex-col justify-between gap-3 rounded-xl px-4 py-3">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-[var(--kx-primary)]">
              <Clapperboard size={17} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[13px] font-semibold text-[var(--kx-text)]">Higgsfield AI MCP</span>
                {hfStatus?.authenticated && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10.5px] font-medium text-emerald-300">
                    <CheckCircle2 size={10} /> {hfStatus.method === "oauth" ? "OAuth" : hfStatus.method === "cli" ? "CLI" : "Key"}
                  </span>
                )}
                {hfStatus?.status === "connected" && (
                  <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10.5px] text-emerald-300">
                    {hfStatus.toolCount} tools
                  </span>
                )}
                {hfModels?.connected && hfModels.models.length > 0 && (
                  <span className="rounded-md bg-pink-500/15 px-1.5 py-0.5 font-mono text-[10.5px] text-pink-200">
                    {hfModels.models.length} {isRu ? "моделей" : "models"}
                  </span>
                )}
                {higgsfieldSkillsCount > 0 && (
                  <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--kx-primary)]">
                    {higgsfieldSkillsCount} скиллов
                  </span>
                )}
              </div>
              <div className="mt-1 text-[11.5px] leading-snug text-[var(--kx-text-muted)]">
                Генерация видео и изображений через{" "}
                <code className="font-mono text-[10.5px]">mcp.higgsfield.ai/mcp</code> (OAuth 2.1 PKCE или{" "}
                <code className="font-mono text-[10.5px]">@higgsfield/cli</code>).
              </div>
              {hfModels?.accountSummary && (
                <div className="mt-1 truncate font-mono text-[10.5px] text-emerald-300/90">
                  {hfModels.accountSummary}
                </div>
              )}
              {hfModels?.connected && hfModels.models.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {hfModels.models.slice(0, 8).map((m) => (
                    <button
                      key={`hf-card:${m.id}`}
                      type="button"
                      onClick={() => {
                        useWorkstationStore.getState().openMediaStudioWithPreset({
                          backend: "higgsfield",
                          model: m.id,
                          mode: m.category === "video" ? "video" : "image",
                        });
                        void useWorkstationStore.getState().navigate("chat");
                      }}
                      className="kx-glass-btn rounded-md px-1.5 py-0.5 font-mono text-[10px] text-zinc-200"
                      title={m.name}
                    >
                      <span className="mr-1 text-[9px] uppercase text-pink-300">
                        {m.category === "video" ? "VID" : m.category === "image" ? "IMG" : "MCP"}
                      </span>
                      {m.name}
                    </button>
                  ))}
                  {hfModels.models.length > 8 && (
                    <span className="px-1 py-0.5 font-mono text-[10px] text-[var(--kx-text-muted)]">
                      +{hfModels.models.length - 8}
                    </span>
                  )}
                </div>
              )}
              {hfStatus?.error && <div className="mt-1 text-[11px] text-rose-400">{hfStatus.error}</div>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => void connectHiggsfieldNow(false)}
              disabled={connectingHf}
              className="kx-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-medium disabled:opacity-45"
            >
              <Clapperboard size={12} />
              <span>
                {connectingHf
                  ? isRu ? "Авторизация…" : "Authorizing…"
                  : hfStatus?.status === "connected"
                    ? isRu ? "Переподключить" : "Reconnect"
                    : hfStatus?.authenticated
                      ? isRu ? "Подключить Higgsfield MCP" : "Connect Higgsfield MCP"
                      : isRu ? "Войти и подключить" : "Sign in & Connect"}
              </span>
            </button>
            {hfStatus?.authenticated && (
              <button
                onClick={() => void connectHiggsfieldNow(true)}
                disabled={connectingHf}
                className="kx-btn flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] disabled:opacity-45"
                title={isRu ? "Сменить аккаунт Higgsfield через браузер" : "Re-authenticate in browser"}
              >
                <KeyRound size={11} />
                <span>OAuth</span>
              </button>
            )}
            <button
              onClick={() => void installHiggsfieldSkills()}
              disabled={installingHfSkills}
              className="kx-btn ml-auto flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] disabled:opacity-45"
              title="higgsfield-ai/skills"
            >
              <Download size={11} />
              <span>{installingHfSkills ? "…" : isRu ? "Скиллы" : "Skills"}</span>
            </button>
          </div>
        </div>

        {/* Firecrawl CLI + MCP + Skills */}
        <div className="kx-surface-card flex flex-col justify-between gap-3 rounded-xl px-4 py-3">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Flame size={17} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[13px] font-semibold text-[var(--kx-text)]">Firecrawl MCP</span>
                {fcStatus?.authenticated && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10.5px] font-medium text-emerald-300">
                    <CheckCircle2 size={10} /> CLI
                  </span>
                )}
                {fcStatus?.status === "connected" && (
                  <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10.5px] text-emerald-300">
                    {fcStatus.toolCount} tools
                  </span>
                )}
                <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--kx-primary)]">
                  {firecrawlSkillsCount} скиллов
                </span>
              </div>
              <div className="mt-1 text-[11.5px] leading-snug text-[var(--kx-text-muted)]">
                Скиллы из <code className="font-mono text-[10.5px]">~/.agents/skills</code> и шлюз{" "}
                <code className="font-mono text-[10.5px]">mcp.firecrawl.dev/v2/mcp</code> через авторизацию Firecrawl CLI.
              </div>
              {fcStatus?.error && <div className="mt-1 text-[11px] text-rose-400">{fcStatus.error}</div>}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => void connectFirecrawlNow()}
              disabled={connectingFc}
              className="kx-btn flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-medium text-zinc-100 disabled:opacity-45"
            >
              <Flame size={12} className="text-amber-400" />
              <span>
                {connectingFc
                  ? "Подключение…"
                  : fcStatus?.status === "connected"
                    ? "Переподключить Firecrawl"
                    : "Подключить Firecrawl MCP"}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Roblox Studio MCP (official built-in + community bridge) */}
      <div className="kx-surface-card mb-4 flex max-w-[1040px] flex-col gap-3 rounded-xl px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
            <Gamepad2 size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[13px] font-semibold text-[var(--kx-text)]">Roblox Studio MCP</span>
              <span className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-medium ${rbStatus?.env.studioInstalled ? "bg-emerald-500/15 text-emerald-300" : "bg-white/[0.06] text-[var(--kx-text-muted)]"}`}>
                {rbStatus?.env.studioInstalled ? "Studio найдена" : "Studio не найдена"}
              </span>
              {rbStatus?.official.status === "connected" && (
                <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10.5px] text-emerald-300">
                  Official · {rbStatus.official.toolCount} tools
                </span>
              )}
              {rbStatus?.community.status === "connected" && (
                <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10.5px] text-emerald-300">
                  Community · {rbStatus.community.toolCount} tools
                </span>
              )}
            </div>
            <div className="mt-1 text-[11.5px] leading-snug text-[var(--kx-text-muted)]">
              <b>Official</b> — встроенный MCP Roblox Studio (<code className="font-mono text-[10.5px]">mcp.bat</code>): включите в Studio → Assistant → Manage MCP Servers. <b>Community</b> — <code className="font-mono text-[10.5px]">robloxstudio-mcp</code> через npx + плагин Studio (нужен Enable HTTP Requests).
            </div>
            {[rbStatus?.official, rbStatus?.community].map((i, idx) =>
              i?.hint && i.status !== "connected" ? (
                <div key={idx} className="mt-1 text-[11px] text-amber-300">{i.hint}</div>
              ) : null,
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => void connectRobloxNow("official")}
            disabled={connectingRb !== null}
            className="kx-btn flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-medium text-zinc-100 disabled:opacity-45"
          >
            <Gamepad2 size={12} className="text-sky-400" />
            {connectingRb === "official" ? "Подключение…" : "Подключить Official"}
          </button>
          <button
            onClick={() => void connectRobloxNow("community")}
            disabled={connectingRb !== null}
            className="kx-btn flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-medium text-zinc-100 disabled:opacity-45"
          >
            <Plug size={12} className="text-sky-400" />
            {connectingRb === "community" ? "Подключение…" : "Подключить Community"}
          </button>
          <button
            onClick={() => void installRobloxPluginNow()}
            disabled={connectingRb !== null}
            className="kx-btn flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-medium text-zinc-100 disabled:opacity-45"
          >
            <Download size={12} className="text-sky-400" />
            {connectingRb === "plugin" ? "Установка…" : rbStatus?.env.communityPluginInstalled ? "Обновить плагин" : "Плагин Studio"}
          </button>
        </div>
      </div>

      {/* Header Tabs + External Importer */}
      <div className="mb-4 flex max-w-[1040px] flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.02] p-1 text-xs">
          {(["skills", "mcp", "catalog"] as const).map((id) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`rounded-md px-3 py-1 font-medium transition ${
                tab === id ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
              }`}
            >
              {id === "skills"
                ? `${isRu ? "Навыки" : "Skills"} (${skills.length})`
                : id === "mcp"
                  ? `MCP (${settings.tools.mcpServers.length})`
                  : isRu
                    ? "Каталог MCP (14+)"
                    : "MCP Catalog (14+)"}
            </button>
          ))}
        </div>

        <button
          onClick={() => void importExternal()}
          className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.03] px-3 py-1.5 text-xs transition hover:bg-white/[0.07]"
        >
          <Download size={13} className="text-[var(--kx-primary)]" />
          <span>Импорт Claude Desktop / Cursor / Gemini MCP</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {tab === "mcp" && (
          <div className="max-w-[1040px] space-y-4">
            {/* 1-Click Universal MCP Quick-Installer (URL / npx / uvx / claude mcp add / JSON) */}
            <div className="kx-surface-card rounded-xl p-4 text-xs">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--kx-text)]">
                  {isRu ? "Быстрая установка MCP в 1 клик" : "1-Click Universal MCP Installer"}
                </span>
                <span className="font-mono text-[10px] text-[var(--kx-text-muted)]">
                  URL · npx · uvx · claude mcp add · JSON
                </span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <textarea
                  rows={2}
                  value={quickMcpInput}
                  onChange={(e) => setQuickMcpInput(e.target.value)}
                  placeholder={
                    isRu
                      ? 'Вставьте команду (npx -y @modelcontextprotocol/server-github), URL (https://.../mcp), claude mcp add или JSON { "mcpServers": ... }'
                      : 'Paste npx/uvx command, https://.../mcp URL, claude mcp add, or { "mcpServers": ... } JSON'
                  }
                  className="flex-1 resize-none rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-2 font-mono text-[11px] outline-none focus:border-pink-400/50"
                />
                <button
                  type="button"
                  onClick={() => void quickInstallMcp()}
                  disabled={installingQuickMcp || !quickMcpInput.trim()}
                  className="kx-btn-primary shrink-0 rounded-lg px-4 py-2 font-semibold disabled:opacity-40"
                >
                  {installingQuickMcp ? "…" : isRu ? "Установить MCP" : "Install MCP"}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4 text-xs">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="font-semibold text-[var(--kx-text)]">Добавить MCP-сервер (stdio или Streamable HTTP)</span>
                <div className="flex gap-1 rounded bg-black/40 p-0.5">
                  <button
                    onClick={() => setSrvTransport("stdio")}
                    className={`rounded px-2 py-0.5 text-[11px] ${srvTransport === "stdio" ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]"}`}
                  >
                    stdio (npx / uvx)
                  </button>
                  <button
                    onClick={() => setSrvTransport("streamable_http")}
                    className={`rounded px-2 py-0.5 text-[11px] ${srvTransport === "streamable_http" ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]"}`}
                  >
                    Streamable HTTP
                  </button>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  value={srvName}
                  onChange={(e) => setSrvName(e.target.value)}
                  placeholder="Название (например, Filesystem, Postgres)"
                  className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 outline-none"
                />
                <input
                  value={srvCmdOrUrl}
                  onChange={(e) => setSrvCmdOrUrl(e.target.value)}
                  placeholder={srvTransport === "stdio" ? "Команда (npx, uvx, node)" : "https://mcp.example.com/mcp"}
                  className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono outline-none"
                />
                {srvTransport === "stdio" ? (
                  <input
                    value={srvArgs}
                    onChange={(e) => setSrvArgs(e.target.value)}
                    placeholder="Аргументы (например, -y @modelcontextprotocol/server-memory)"
                    className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono outline-none sm:col-span-2"
                  />
                ) : (
                  <input
                    type="password"
                    value={srvKey}
                    onChange={(e) => setSrvKey(e.target.value)}
                    placeholder="Bearer token (опционально; для Firecrawl подхватится из CLI)"
                    className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono outline-none sm:col-span-2"
                  />
                )}
              </div>
              <button
                onClick={() => void addServer()}
                className="mt-3 flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-medium"
                style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
              >
                <Plus size={13} />
                <span>Добавить и подключить</span>
              </button>
            </div>

            <div className="space-y-2">
              {settings.tools.mcpServers.map((srv) => {
                const st = mcpStates.find((m) => m.serverId === srv.id);
                return (
                  <div
                    key={srv.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {srv.transport === "stdio" ? <Terminal size={13} className="text-[var(--kx-tertiary)]" /> : <Plug size={13} className="text-[var(--kx-primary)]" />}
                        <span className="font-semibold text-[var(--kx-text)]">{srv.name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] ${
                            st?.status === "connected"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : st?.status === "error"
                                ? "bg-red-500/20 text-red-300"
                                : "bg-white/10 text-[var(--kx-text-muted)]"
                          }`}
                        >
                          {st?.status ?? "idle"} {st?.toolCount ? `(${st.toolCount} tools)` : ""}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--kx-text-muted)]">
                        {srv.transport === "stdio" ? `${srv.command} ${(srv.args ?? []).join(" ")}` : srv.url}
                      </div>
                      {st?.tools && st.tools.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {st.tools.slice(0, 8).map((tool) => (
                            <span key={tool} className="rounded bg-black/35 px-1.5 py-0.5 font-mono text-[10px] text-[var(--kx-text-muted)]">
                              {tool}
                            </span>
                          ))}
                          {st.tools.length > 8 && (
                            <span className="px-1 font-mono text-[10px] text-[var(--kx-text-muted)]">+{st.tools.length - 8}</span>
                          )}
                        </div>
                      )}
                      {st?.error && <div className="mt-0.5 text-[11px] text-red-400">{st.error}</div>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {srv.transport === "streamable_http" && (
                        <button
                          onClick={() => void authorizeOAuthNow(srv.id, Boolean(srv.oauth?.accessToken))}
                          disabled={authorizingServerId === srv.id}
                          className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] disabled:opacity-45 ${
                            st?.status === "error" ? "kx-btn-active" : "kx-btn"
                          }`}
                          title={isRu ? "Войти через OAuth 2.1 (откроет браузер)" : "Sign in via OAuth 2.1"}
                        >
                          <KeyRound size={11} />
                          <span>{authorizingServerId === srv.id ? "…" : "OAuth"}</span>
                        </button>
                      )}
                      <button
                        onClick={() =>
                          void syncMcp(
                            settings.tools.mcpServers.map((x) => (x.id === srv.id ? { ...x, enabled: !x.enabled } : x)),
                          )
                        }
                        className="rounded border border-[var(--kx-hairline)] px-2.5 py-1 text-[11px] hover:bg-white/10"
                      >
                        {srv.enabled ? "Выкл" : "Вкл"}
                      </button>
                      <button
                        onClick={() => void syncMcp(settings.tools.mcpServers.filter((x) => x.id !== srv.id))}
                        className="rounded p-1.5 text-red-400/70 hover:bg-red-500/15 hover:text-red-300"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === "catalog" && (
          <div className="max-w-[1040px] space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={catQuery}
                onChange={(e) => setCatQuery(e.target.value)}
                placeholder="Поиск в каталоге MCP…"
                className="w-64 rounded-lg border border-[var(--kx-hairline)] bg-black/35 px-3 py-1.5 outline-none"
              />
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  onClick={() => setCatFilter(c)}
                  className={`rounded-full px-2.5 py-1 text-[11px] ${
                    catFilter === c ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "bg-white/[0.04] text-[var(--kx-text-muted)]"
                  }`}
                >
                  {c}
                </button>
              ))}
              <label className="ml-auto flex items-center gap-1.5 text-[11px] text-[var(--kx-text-muted)]">
                <input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} />
                <span>Без ключа</span>
              </label>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {catalogEntries.map((entry) => (
                <div key={entry.id} className="flex flex-col justify-between rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--kx-text)]">{entry.name}</span>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--kx-text-muted)]">
                        {entry.auth === "FREE_NO_AUTH" ? "FREE" : entry.auth}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--kx-text-muted)]">
                      {isRu ? entry.summaryRu : entry.summaryEn}
                    </p>
                  </div>
                  <button
                    onClick={async () => {
                      if (entry.id === "higgsfield") {
                        await connectHiggsfieldNow(false);
                        return;
                      }
                      const cfg = catalogEntryToServerConfig(entry);
                      const next = [...settings.tools.mcpServers, cfg];
                      await saveSettings({ ...settings, tools: { ...settings.tools, mcpServers: next } });
                      if (entry.auth === "OAUTH") {
                        await authorizeOAuthNow(cfg.id, false);
                      } else {
                        await window.kx3.mcp.syncServers(next);
                        await refreshSkillsMcp();
                        loadIntegrationStatuses();
                        showToast(`Установлен ${entry.name}`);
                      }
                    }}
                    className="mt-3 w-full rounded-lg border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/40 py-1.5 font-medium text-[var(--kx-primary)] hover:bg-[var(--kx-primary-container)]/75"
                  >
                    {entry.auth === "OAUTH"
                      ? isRu ? "Установить и войти (OAuth)" : "Install & Sign In (OAuth)"
                      : isRu ? "Установить в 1 клик" : "Install in 1 click"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "skills" && (
          <div className="max-w-[1040px] space-y-3.5 text-xs">
            {/* Import Bar: Install Skill Pack from Folder, Multi-ZIP, or GitHub/ZIP URL */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-3">
              <button
                onClick={() =>
                  void window.kx3.skills.importFolder().then(async (r) => {
                    await refreshSkillsMcp();
                    if (r.ok) showToast(`Установлен пакет скиллов из папки: ${r.count}`);
                    else if (r.error) showToast(r.error);
                  })
                }
                className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/35 px-3 py-1.5 font-medium text-[var(--kx-primary)] transition hover:bg-[var(--kx-primary-container)]/65"
                title="Выбрать папку с одним скиллом или сразу целым пакетом скиллов (все подпапки с SKILL.md)"
              >
                <FolderInput size={13} />
                <span>Пакет из папки</span>
              </button>
              <button
                onClick={() =>
                  void window.kx3.skills.importZip().then(async (r) => {
                    await refreshSkillsMcp();
                    if (r.ok) showToast(`Установлено скиллов из ZIP: ${r.count}`);
                    else if (r.error) showToast(r.error);
                  })
                }
                className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.05] px-3 py-1.5 hover:bg-white/[0.1]"
                title="Можно выбрать один или сразу несколько .zip архивов со скиллами"
              >
                <FileArchive size={13} className="text-[var(--kx-primary)]" />
                <span>Импорт .ZIP</span>
              </button>
              <div className="flex min-w-[260px] flex-1 items-center gap-1.5">
                <GitBranch size={14} className="shrink-0 text-[var(--kx-text-muted)]" />
                <input
                  value={ghUrl}
                  onChange={(e) => setGhUrl(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") void importGithubSkill(); }}
                  placeholder="owner/repo, GitHub URL (можно с /tree/main/skills) или ссылка на .zip"
                  className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono outline-none"
                />
                <button
                  onClick={() => void importGithubSkill()}
                  disabled={importingGh}
                  className="shrink-0 rounded-lg px-3 py-1.5 font-medium disabled:opacity-40"
                  style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                >
                  {importingGh ? "Загрузка…" : "Установить пакет"}
                </button>
              </div>
              <button onClick={() => void refreshSkillsMcp()} className="rounded p-1.5 hover:bg-white/10" title="Пересканировать скиллы">
                <RefreshCw size={13} />
              </button>
            </div>

            {/* 1-Click Curated Skill & Plugin Packs */}
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {CURATED_SKILL_PACKS.map((pack) => {
                const busy = installingPackId === pack.id;
                return (
                  <div
                    key={pack.id}
                    className="kx-surface-card flex flex-col justify-between gap-2 rounded-xl p-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-[var(--kx-text)]">{pack.name}</span>
                        <span className="rounded bg-white/[0.07] px-1.5 py-0.2 font-mono text-[9.5px] text-pink-300">
                          {pack.badge}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] leading-snug text-[var(--kx-text-muted)]">
                        {isRu ? pack.descRu : pack.descEn}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={importingGh}
                      onClick={() => void importGithubSkill(pack.repo, pack.id)}
                      className="kx-btn flex items-center justify-center gap-1 rounded-lg py-1 text-[11px] font-medium text-zinc-100 disabled:opacity-45"
                    >
                      <Download size={11} />
                      <span>{busy ? (isRu ? "Установка…" : "Installing…") : isRu ? "Установить в 1 клик" : "1-Click Install"}</span>
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Search + Filter + Bulk Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-black/35 px-2.5 py-1">
                  <Search size={13} className="text-[var(--kx-text-muted)]" />
                  <input
                    value={skillQuery}
                    onChange={(e) => setSkillQuery(e.target.value)}
                    placeholder="Поиск среди скиллов…"
                    className="w-48 bg-transparent text-xs outline-none"
                  />
                </div>
                {(
                  [
                    { id: "all", label: `Все (${skills.length})` },
                    { id: "higgsfield", label: `Higgsfield (${higgsfieldSkillsCount})` },
                    { id: "firecrawl", label: `Firecrawl (${firecrawlSkillsCount})` },
                    { id: "local", label: `Локальные (${skills.filter((s) => s.source === "local").length})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setSkillFilter(f.id)}
                    className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
                      skillFilter === f.id
                        ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                        : "bg-white/[0.04] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredSkills.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() =>
                      void window.kx3.skills
                        .setBulkEnabled(filteredSkills.map((s) => s.name), true)
                        .then(refreshSkillsMcp)
                    }
                    className="rounded-md border border-[var(--kx-hairline)] px-2.5 py-1 text-[11px] text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]"
                  >
                    Вкл все
                  </button>
                  <button
                    onClick={() =>
                      void window.kx3.skills
                        .setBulkEnabled(filteredSkills.map((s) => s.name), false)
                        .then(refreshSkillsMcp)
                    }
                    className="rounded-md border border-[var(--kx-hairline)] px-2.5 py-1 text-[11px] text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]"
                  >
                    Выкл все
                  </button>
                </div>
              )}
            </div>

            {/* Grouped Skills Packs & Standalone Skills */}
            <div className="space-y-2.5">
              {filteredSkills.length === 0 ? (
                <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.015] p-6 text-center text-[var(--kx-text-muted)]">
                  Скиллы не найдены. Установите пакет из папки, .ZIP, GitHub-репозитория или используйте /creator в чате.
                </div>
              ) : (
                skillGroups.map((group) => {
                  const isSearching = skillQuery.trim().length > 0;
                  const isOpen = !group.isPack || isSearching || Boolean(expandedGroups[group.id]);
                  const allEnabled = group.enabledCount === group.skills.length;

                  if (!group.isPack) {
                    return (
                      <div key={group.id} className="space-y-1.5">
                        {skillGroups.length > 1 && (
                          <div className="px-1 pt-1 text-[11.5px] font-medium text-[var(--kx-text-muted)]">
                            {group.label} ({group.skills.length})
                          </div>
                        )}
                        {group.skills.map((sk) => (
                          <div key={sk.name} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] px-3.5 py-2.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-[var(--kx-primary)]">/{sk.name}</span>
                                {sk.source && (
                                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[var(--kx-text-muted)]">
                                    {sk.source === "agents" ? "~/.agents" : sk.source}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[11.5px] leading-snug text-[var(--kx-text-muted)]">{sk.description}</div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                onClick={() => void window.kx3.skills.setEnabled(sk.name, !sk.enabled).then(refreshSkillsMcp)}
                                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                                  sk.enabled
                                    ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                                    : "border-[var(--kx-hairline)] bg-white/[0.03] text-[var(--kx-text-muted)]"
                                }`}
                              >
                                {sk.enabled ? "Вкл" : "Выкл"}
                              </button>
                              {sk.source === "local" && (
                                <button
                                  onClick={() => void window.kx3.skills.remove(sk.name).then(refreshSkillsMcp)}
                                  className="rounded p-1.5 text-red-400/75 hover:bg-red-500/15"
                                  title="Удалить локальный скилл"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  }

                  return (
                    <div key={group.id} className="overflow-hidden rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)]">
                      {/* Collapsible Skill Pack Header (e.g. Firecrawl · 32) */}
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                        <button
                          onClick={() => setExpandedGroups((prev) => ({ ...prev, [group.id]: !isOpen }))}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          {isOpen ? (
                            <ChevronDown size={15} className="shrink-0 text-[var(--kx-primary)]" />
                          ) : (
                            <ChevronRight size={15} className="shrink-0 text-[var(--kx-text-muted)]" />
                          )}
                          {group.id === "firecrawl" ? (
                            <Flame size={15} className="shrink-0 text-amber-400" />
                          ) : (
                            <Layers size={15} className="shrink-0 text-[var(--kx-primary)]" />
                          )}
                          <span className="text-[13px] font-semibold text-[var(--kx-text)]">{group.label}</span>
                          <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[10.5px] text-[var(--kx-primary)]">
                            {group.enabledCount}/{group.skills.length} вкл
                          </span>
                          <span className="hidden truncate text-[11px] text-[var(--kx-text-muted)] sm:inline">
                            {group.skills.slice(0, 3).map((s) => `/${s.name}`).join(", ")}
                            {group.skills.length > 3 ? ` +${group.skills.length - 3}` : ""}
                          </span>
                        </button>

                        <button
                          onClick={() =>
                            void window.kx3.skills
                              .setBulkEnabled(group.skills.map((s) => s.name), !allEnabled)
                              .then(refreshSkillsMcp)
                          }
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                            allEnabled
                              ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                              : "border-[var(--kx-hairline)] bg-white/[0.04] text-[var(--kx-text)] hover:bg-white/[0.08]"
                          }`}
                        >
                          {allEnabled ? "Выкл пакет" : "Вкл пакет"}
                        </button>
                      </div>

                      {isOpen && (
                        <div className="divide-y divide-[var(--kx-hairline)] border-t border-[var(--kx-hairline)] bg-black/15">
                          {group.skills.map((sk) => (
                            <div key={sk.name} className="flex items-center justify-between gap-3 px-4 py-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-[11.5px] font-semibold text-[var(--kx-primary)]">/{sk.name}</span>
                                  {sk.source && (
                                    <span className="rounded bg-white/[0.05] px-1.5 py-0.2 font-mono text-[9.5px] text-[var(--kx-text-muted)]">
                                      {sk.source === "agents" ? "~/.agents" : sk.source}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 text-[11px] leading-snug text-[var(--kx-text-muted)]">{sk.description}</div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  onClick={() => void window.kx3.skills.setEnabled(sk.name, !sk.enabled).then(refreshSkillsMcp)}
                                  className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition ${
                                    sk.enabled
                                      ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                                      : "border-[var(--kx-hairline)] bg-white/[0.03] text-[var(--kx-text-muted)]"
                                  }`}
                                >
                                  {sk.enabled ? "Вкл" : "Выкл"}
                                </button>
                                {sk.source === "local" && (
                                  <button
                                    onClick={() => void window.kx3.skills.remove(sk.name).then(refreshSkillsMcp)}
                                    className="rounded p-1 text-red-400/75 hover:bg-red-500/15"
                                    title="Удалить локальный скилл"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
