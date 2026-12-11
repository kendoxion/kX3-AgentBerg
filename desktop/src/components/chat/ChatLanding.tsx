import React from "react";
import {
  Bug,
  CalendarClock,
  CheckCircle2,
  Clock,
  Code2,
  FolderGit2,
  FolderPlus,
  GitBranch,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Swords,
  Wrench,
} from "lucide-react";
import { PERMISSION_MODES } from "@shared/types/claudeCode";
import { HERO_VISUALS } from "@shared/domain/dotaHeroStats";
import { effectiveEngineMode } from "@shared/domain/engineModeSwitcher";
import { specialKindOf, type SpecialHeroKind } from "@shared/types/agents";
import { useWorkstationStore } from "@/store/useWorkstationStore";

const QUICK_HERO_KINDS: Exclude<SpecialHeroKind, "NONE">[] = ["MORPHLING", "ANTI_MAGE", "PHANTOM_LANCER", "TINKER", "TERRORBLADE"];

function shortAge(ms: number): string {
  const mins = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (mins < 1) return "сейчас";
  if (mins < 60) return `${mins}м`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}ч`;
  return `${Math.floor(hrs / 24)}д`;
}

interface Props {
  onSendQuick: (prompt: string) => void;
}

export const ChatLanding: React.FC<Props> = ({ onSendQuick }) => {
  const settings = useWorkstationStore((s) => s.settings);
  const folders = useWorkstationStore((s) => s.folders);
  const chats = useWorkstationStore((s) => s.chats);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const mcpStates = useWorkstationStore((s) => s.mcpStates);
  const skills = useWorkstationStore((s) => s.skills);
  const scheduledTasks = useWorkstationStore((s) => s.scheduledTasks);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const openProjectDirectory = useWorkstationStore((s) => s.openProjectDirectory);
  const navigate = useWorkstationStore((s) => s.navigate);
  const toggleFavoriteModel = useWorkstationStore((s) => s.toggleFavoriteModel);
  const loadModelsForProvider = useWorkstationStore((s) => s.loadModelsForProvider);
  const showToast = useWorkstationStore((s) => s.showToast);

  if (!settings) return null;

  const locale = settings.ui.locale;
  const activeFolder = folders.find((f) => f.id === activeFolderId) ?? null;
  const activeAgent = settings.agents.agents.find((a) => a.id === settings.agents.activeAgentId) ?? settings.agents.agents[0];
  const activeHeroKind = specialKindOf(activeAgent);
  const lobbyAgent = settings.agents.agents.find((a) => a.id === settings.ui.lobbyAgentId) ?? activeAgent;
  const displayKind = activeHeroKind !== "NONE" ? activeHeroKind : specialKindOf(lobbyAgent);
  const heroMeta = displayKind !== "NONE" ? HERO_VISUALS[displayKind] : null;

  const mode = effectiveEngineMode(settings.cloud);
  const modeLabel = mode === "GOD_MODE" ? "God Mode" : mode === "HYBRID" ? "Hybrid" : "GrandMaster";
  const connectedMcp = mcpStates.filter((m) => m.status === "connected").length;
  const favorites = settings.favoriteModels ?? [];
  const recentChats = chats.slice(0, 4);
  const permMeta = PERMISSION_MODES.find((p) => p.id === (settings.tools.permissionMode ?? "acceptEdits")) ?? PERMISSION_MODES[1];
  const enabledHooksCount = (settings.tools.hooks ?? []).filter((h) => h.enabled).length;
  const enabledTasksCount = scheduledTasks.filter((tk) => tk.enabled).length;

  const selectFavorite = async (providerId: string, modelId: string) => {
    const provider = settings.providers.find((p) => p.id === providerId);
    if (!provider) {
      showToast(locale === "en" ? "Provider removed — check Models settings" : "Провайдер не найден — проверьте настройки моделей");
      return;
    }
    const sel = { providerId, modelId, reasoningEffort: settings.activeSelection?.reasoningEffort ?? null };
    await saveSettings({
      ...settings,
      activeSelection: sel,
      rememberedModels: { ...settings.rememberedModels, [providerId]: { modelId, reasoningEffort: sel.reasoningEffort } },
    });
    void loadModelsForProvider(providerId);
    showToast(`${provider.name}: ${modelId}`);
  };

  const deployHeroQuick = async (kind: SpecialHeroKind) => {
    const agent = settings.agents.agents.find((a) => specialKindOf(a) === kind);
    if (!agent) return;
    await saveSettings({
      ...settings,
      agents: { ...settings.agents, activeAgentId: agent.id },
      ui: { ...settings.ui, lobbyAgentId: agent.id },
    });
    showToast(`${agent.name} активен`);
  };

  const workflows = [
    {
      icon: <FolderPlus size={15} className="text-[var(--kx-primary)]" />,
      title: locale === "en" ? "Bind project directory" : "Привязать папку проекта",
      desc: locale === "en" ? "Connect any local folder, Git branch, and worktrees" : "Локальная директория, Git-ветка и изоляция worktree",
      tag: "OS",
      onClick: () => void openProjectDirectory(),
    },
    {
      icon: <Sparkles size={15} className="text-[var(--kx-secondary)]" />,
      title: locale === "en" ? "Index & analyze codebase" : "Индексация и разбор кода",
      desc: locale === "en" ? "Map symbols, dependencies, and architecture risks" : "Карта файлов, символов и узких мест репозитория",
      tag: "/harness",
      onClick: () => onSendQuick("/harness Проиндексируй текущий проект и покажи ключевую архитектуру"),
    },
    {
      icon: <Code2 size={15} className="text-[var(--kx-tertiary)]" />,
      title: locale === "en" ? "Read-only architecture plan" : "План изменений до правки кода",
      desc: locale === "en" ? "Inspect files first, propose ordered steps before edits" : "Режим Plan без записей на диск до вашего подтверждения",
      tag: "/plan",
      onClick: () => onSendQuick("/plan Составь пошаговый план рефакторинга этого проекта"),
    },
    {
      icon: <Bug size={15} className="text-red-400" />,
      title: locale === "en" ? "Trace bug & git diff" : "Поиск причины бага и diff",
      desc: locale === "en" ? "Correlate stack traces with recent commits before patching" : "Анализ стектрейса и последних правок перед фиксом",
      tag: "/debug",
      onClick: () => onSendQuick("/debug Проверь git status и последние ошибки"),
    },
  ];

  return (
    <div className="@container mx-0 flex min-h-full w-full max-w-[1120px] flex-col justify-center gap-6 py-4">
      {/* Row 1: Editorial Identity + Active Hero Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--kx-hairline)] pb-5">
        <div className="flex items-center gap-4">
          {settings.ui.showLobbyHero && heroMeta ? (
            <div
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-[var(--kx-hairline)] p-1.5"
              style={{ background: "var(--kx-surface-low)" }}
            >
              <img src={`./assets/heroes/${heroMeta.cutoutFile}`} alt={heroMeta.name} className="h-full w-full object-contain" />
            </div>
          ) : (
            <img src="./assets/invoker-icon.png" alt="InvokerKX3" className="h-12 w-12 shrink-0 object-contain" />
          )}

          <div>
            <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.025em] text-[var(--kx-text)]">
              {activeFolder
                ? locale === "en"
                  ? `Workspace: ${activeFolder.name}`
                  : `Проект: ${activeFolder.name}`
                : locale === "en"
                  ? "What are we building today?"
                  : "Что собираем сегодня?"}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--kx-text-muted)]">
              <span>{activeAgent.name}</span>
              <span className="opacity-35">/</span>
              <span className="text-[var(--kx-primary)]">{modeLabel}</span>
              {activeFolder?.gitBranch && (
                <>
                  <span className="opacity-35">/</span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11.5px]">
                    <GitBranch size={12} />
                    {activeFolder.gitBranch}
                  </span>
                </>
              )}
              {settings.activeSelection?.modelId && (
                <>
                  <span className="opacity-35">/</span>
                  <span className="font-mono text-[11.5px] text-[var(--kx-text)]">{settings.activeSelection.modelId}</span>
                </>
              )}
              <span className="opacity-35">/</span>
              <button
                onClick={() => void navigate("hooks")}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--kx-hairline)] bg-white/[0.025] px-1.5 py-0.5 text-[11px] text-[var(--kx-text)] transition hover:border-[var(--kx-primary)]/40"
              >
                <ShieldCheck size={11} className="text-[var(--kx-primary)]" />
                <span>{permMeta.shortRu}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Inline 5-Hero Tactical Switcher */}
        <div className="flex items-center gap-1.5">
          {QUICK_HERO_KINDS.map((kind) => {
            const m = HERO_VISUALS[kind];
            const selected = activeHeroKind === kind;
            return (
              <button
                key={kind}
                onClick={() => void deployHeroQuick(kind)}
                title={m.name}
                aria-label={m.name}
                className={`h-9 w-12 overflow-hidden rounded-lg border transition ${
                  selected
                    ? "border-[var(--kx-primary)] ring-1 ring-[var(--kx-primary)]/40"
                    : "border-[var(--kx-hairline)] opacity-70 hover:opacity-100"
                }`}
              >
                <img src={`./assets/heroes/${m.iconFile}`} alt={m.name} className="h-full w-full object-cover" />
              </button>
            );
          })}
          <button
            onClick={() => void navigate("heroes")}
            className="ml-1 flex h-9 items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.025] px-2.5 text-xs font-medium text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
            title="Открыть тактический HUD героев"
          >
            <Swords size={13} className="text-[var(--kx-primary)]" />
            <span>HUD</span>
          </button>
        </div>
      </div>

      {/* Row 2: Starred Favorite Models Quick-Switch Strip */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--kx-text-muted)]">
            <Star size={13} className="fill-[var(--kx-primary)] text-[var(--kx-primary)]" />
            <span>{locale === "en" ? "Favorite models" : "Избранные модели"}</span>
          </span>
          <button
            onClick={() => void navigate("settings")}
            className="text-[12px] text-[var(--kx-text-muted)] transition hover:text-[var(--kx-primary)]"
          >
            {locale === "en" ? "Configure keys & providers" : "Настроить ключи и модели"}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {favorites.length === 0 ? (
            <div className="text-xs text-[var(--kx-text-muted)]">
              {locale === "en"
                ? "Star any model in the selector below to pin it here for 1-click switching."
                : "Нажмите ★ рядом с любой моделью в выборе снизу, чтобы закрепить её здесь."}
            </div>
          ) : (
            favorites.map((fav) => {
              const prov = settings.providers.find((p) => p.id === fav.providerId);
              const isSelected =
                settings.activeSelection?.providerId === fav.providerId &&
                settings.activeSelection?.modelId === fav.modelId;
              const isConfigured = Boolean(prov?.apiKey.trim()) || fav.providerId === "kx3ag-cloud-gateway";
              return (
                <div
                  key={`${fav.providerId}:${fav.modelId}`}
                  className={`group flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 transition ${
                    isSelected
                      ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)]/50 text-[var(--kx-primary)]"
                      : "border-[var(--kx-hairline)] bg-white/[0.025] text-[var(--kx-text)] hover:border-white/20 hover:bg-white/[0.05]"
                  }`}
                >
                  <button
                    onClick={() => void selectFavorite(fav.providerId, fav.modelId)}
                    className="flex items-center gap-2 text-left"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ background: isConfigured ? "#3CE87B" : "var(--kx-text-muted)" }}
                      title={isConfigured ? "API ключ задан" : "Нужен API ключ"}
                    />
                    <span className="font-mono text-[12px] font-medium">{fav.modelId}</span>
                    {prov && <span className="text-[11px] text-[var(--kx-text-muted)]">{prov.name}</span>}
                  </button>
                  <button
                    onClick={() => void toggleFavoriteModel(fav.providerId, fav.modelId)}
                    className="ml-0.5 rounded p-0.5 text-[var(--kx-primary)] opacity-55 transition hover:bg-white/10 hover:opacity-100"
                    title="Убрать из избранного"
                    aria-label="Убрать из избранного"
                  >
                    <Star size={11} className="fill-current" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Row 3: Asymmetric 60/40 Operational Split (Container-responsive when Workbench is open!) */}
      <div className="grid gap-6 @[820px]:grid-cols-[1.35fr_1fr]">
        {/* Left 60%: Tactical Launch Workflows */}
        <div>
          <div className="mb-2 text-[12.5px] font-medium text-[var(--kx-text-muted)]">
            {locale === "en" ? "Quick workflows" : "Быстрые сценарии"}
          </div>
          <div className="divide-y divide-[var(--kx-hairline)] overflow-hidden rounded-xl border border-[var(--kx-hairline)] bg-white/[0.015]">
            {workflows.map((wf) => (
              <button
                key={wf.title}
                onClick={wf.onClick}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-white/[0.04]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.04]">
                    {wf.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-[var(--kx-text)]">{wf.title}</div>
                    <div className="truncate text-[11.5px] text-[var(--kx-text-muted)]">{wf.desc}</div>
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-[var(--kx-hairline)] bg-black/30 px-2 py-0.5 font-mono text-[11px] text-[var(--kx-text-muted)]">
                  {wf.tag}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Right 40%: Recent Sessions or Live Workstation Readiness */}
        <div className="flex flex-col gap-3">
          {recentChats.length > 0 ? (
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--kx-text-muted)]">
                <Clock size={13} />
                <span>{locale === "en" ? "Resume recent" : "Продолжить работу"}</span>
              </div>
              <div className="divide-y divide-[var(--kx-hairline)] overflow-hidden rounded-xl border border-[var(--kx-hairline)] bg-white/[0.015]">
                {recentChats.map((c) => {
                  const f = folders.find((fl) => fl.id === c.folderId);
                  return (
                    <button
                      key={c.id}
                      onClick={() => void navigate("chat", c.id)}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition hover:bg-white/[0.04]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[var(--kx-text)]">{c.title}</div>
                        {f && (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--kx-text-muted)]">
                            <FolderGit2 size={11} />
                            <span className="truncate">{f.name}</span>
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--kx-text-muted)]">{shortAge(c.updatedAt)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--kx-text-muted)]">
                <Wrench size={13} />
                <span>{locale === "en" ? "Workstation status" : "Состояние станции"}</span>
              </div>
              <div className="space-y-2 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.015] p-3.5 text-[12.5px]">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--kx-text-muted)]">Embedded Python 3.13 + Ripgrep</span>
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                    <CheckCircle2 size={13} /> Готово
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--kx-text-muted)]">Monaco IDE + ConPTY терминал</span>
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                    <CheckCircle2 size={13} /> Офлайн
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--kx-text-muted)]">MCP серверы и навыки</span>
                  <button
                    onClick={() => void navigate("skills_mcp")}
                    className="font-mono text-[11.5px] text-[var(--kx-primary)] hover:underline"
                  >
                    {connectedMcp} MCP / {skills.length} skills
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--kx-text-muted)]">Хуки и расписание (Claude Code)</span>
                  <div className="flex items-center gap-2 font-mono text-[11.5px]">
                    <button onClick={() => void navigate("hooks")} className="inline-flex items-center gap-1 text-[var(--kx-primary)] hover:underline">
                      <ShieldCheck size={12} /> {enabledHooksCount} hooks
                    </button>
                    <button onClick={() => void navigate("scheduled")} className="inline-flex items-center gap-1 text-[var(--kx-tertiary)] hover:underline">
                      <CalendarClock size={12} /> {enabledTasksCount} tasks
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-[var(--kx-hairline)] pt-2">
                  <span className="text-[var(--kx-text-muted)]">Веб-поиск и чтение страниц</span>
                  <button
                    onClick={() => onSendQuick("/search Главные обновления AI-инструментов разработки 2026")}
                    className="inline-flex items-center gap-1 text-[12px] text-[var(--kx-tertiary)] hover:underline"
                  >
                    <Search size={12} /> Запустить /search
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
