import React, { useRef, useState } from "react";
import {
  ArrowUp,
  Ban,
  Camera,
  ChevronDown,
  Cpu,
  Flame,
  FolderGit2,
  Layers,
  ListPlus,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Stethoscope,
  Target,
  Zap,
} from "lucide-react";
import type { PermissionMode } from "@shared/types/claudeCode";
import type { FolderEntity, HarnessMode, MessageEntity } from "@shared/types/entities";
import type { CavemanIntensity } from "@shared/domain/cavemanPolicy";
import type { AppLocale, AppSettings, EngineMode, ModelSelection } from "@shared/types/settings";
import { HERO_VISUALS } from "@shared/domain/dotaHeroStats";
import { specialKindOf } from "@shared/types/agents";
import { AnchoredPortal } from "@/components/ui/AnchoredPortal";
import { ContextRingButton } from "./ContextRingButton";
import { t } from "@/i18n/dict";

export const COMPOSER_HARNESS_MODES: Array<{ id: HarnessMode; label: string; hintEn: string; hintRu: string }> = [
  { id: "chat", label: "Chat", hintEn: "Direct conversation", hintRu: "Обычный диалог" },
  { id: "plan", label: "Plan", hintEn: "Read-only architecture & plan", hintRu: "План без правки файлов" },
  { id: "build", label: "Build", hintEn: "Write, patch & test code", hintRu: "Реализация и тесты" },
  { id: "ultra_codex", label: "Ultra Codex", hintEn: "Parallel agents + LSP + critic", hintRu: "Субагенты + LSP + ревью" },
  { id: "debug", label: "Debug", hintEn: "Root-cause tracing & fixes", hintRu: "Отладка и диагностика" },
  { id: "design_3d", label: "3D / UI", hintEn: "Interactive UI & Three.js", hintRu: "Интерфейсы и 3D-сцены" },
  { id: "creator", label: "Creator", hintEn: "Media & visual assets", hintRu: "Генерация медиа" },
];

interface Props {
  settings: AppSettings | null;
  locale: AppLocale;
  harnessMode: HarnessMode;
  onSelectHarnessMode: (mode: HarnessMode) => void;
  activeFolder: FolderEntity | null;
  engineMode: EngineMode;
  onCycleEngineMode: () => void;
  activeAgentId: string;
  onChangeAgent: (agentId: string) => void;
  permissionMode: PermissionMode;
  permMeta: { shortRu: string; shortEn?: string; danger?: boolean };
  activeSelection: ModelSelection | null;
  activeVendorKey: string;
  isCurrentFavorite: boolean;
  onToggleFavorite: () => void;
  thinkingLabel: string;
  orchestratorEnabled: boolean;
  orchestratorCount: number;
  totalTokens: number;
  cacheHitPct: number | null;
  messages: MessageEntity[];
  modelContextLimit: number;
  mcpToolCount: number;
  cavemanIntensity: CavemanIntensity;
  recording: boolean;
  isRunning: boolean;
  canSend: boolean;
  extrasBtnRef: React.RefObject<HTMLButtonElement | null>;
  folderBtnRef: React.RefObject<HTMLButtonElement | null>;
  permBtnRef: React.RefObject<HTMLButtonElement | null>;
  modelBtnRef: React.RefObject<HTMLDivElement | null>;
  effortBtnRef: React.RefObject<HTMLButtonElement | null>;
  orchBtnRef: React.RefObject<HTMLButtonElement | null>;
  onOpenFolderPicker: () => void;
  onOpenPermPicker: () => void;
  onOpenModelPicker: () => void;
  onOpenEffortPicker: () => void;
  onOpenOrchestrator: () => void;
  onOpenGoalModal: () => void;
  onOpenFindInChat: () => void;
  onRunDoctor: () => void;
  onCycleCaveman: () => void;
  onCompactChat: () => void;
  onAttachFiles: () => void;
  onScreenshot: () => void;
  onOpenUsage: () => void;
  onToggleVoice: () => void;
  onCancel: () => void;
  onSend: () => void;
}

export const ComposerToolbar: React.FC<Props> = ({
  settings,
  locale,
  harnessMode,
  onSelectHarnessMode,
  activeFolder,
  engineMode,
  onCycleEngineMode,
  activeAgentId,
  onChangeAgent,
  permissionMode,
  permMeta,
  activeSelection,
  activeVendorKey,
  isCurrentFavorite,
  onToggleFavorite,
  thinkingLabel,
  orchestratorEnabled,
  orchestratorCount,
  totalTokens,
  cacheHitPct,
  messages,
  modelContextLimit,
  mcpToolCount,
  cavemanIntensity,
  recording,
  isRunning,
  canSend,
  extrasBtnRef,
  folderBtnRef,
  permBtnRef,
  modelBtnRef,
  effortBtnRef,
  orchBtnRef,
  onOpenFolderPicker,
  onOpenPermPicker,
  onOpenModelPicker,
  onOpenEffortPicker,
  onOpenOrchestrator,
  onOpenGoalModal,
  onOpenFindInChat,
  onRunDoctor,
  onCycleCaveman,
  onCompactChat,
  onAttachFiles,
  onScreenshot,
  onOpenUsage,
  onToggleVoice,
  onCancel,
  onSend,
}) => {
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [extrasOpen, setExtrasOpen] = useState(false);
  const modeBtnRef = useRef<HTMLButtonElement | null>(null);

  const currentMode = COMPOSER_HARNESS_MODES.find((m) => m.id === harnessMode) ?? COMPOSER_HARNESS_MODES[0];
  const activeAgent =
    settings?.agents.agents.find((a) => a.id === activeAgentId) ?? settings?.agents.agents[0];
  const heroKind = activeAgent ? specialKindOf(activeAgent) : "NONE";
  const heroMeta = heroKind !== "NONE" ? HERO_VISUALS[heroKind] : null;
  const showPermChip = permMeta.danger || permissionMode === "plan";
  const showOrchChip = orchestratorEnabled && orchestratorCount >= 2;

  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.06] px-2.5 py-2">
      {/* Left: Calm 2-level hierarchy — Mode, Model, Effort, + Extras, and conditional status chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {/* + Extras Menu Trigger */}
        <button
          ref={extrasBtnRef}
          type="button"
          onClick={() => {
            setModeMenuOpen(false);
            setExtrasOpen((v) => !v);
          }}
          className={`kx-btn-icon h-[26px] w-[26px] ${extrasOpen ? "border-pink-300/45 text-white" : ""}`}
          title={locale === "en" ? "Tools, /goal, /doctor, Caveman, attachments" : "Файлы, /goal, /doctor, Caveman, права"}
        >
          <Plus size={13} />
        </button>

        {/* Aether-Inspired Radial Context Window Ring & Cache Breakdown */}
        <ContextRingButton
          messages={messages}
          modelContextLimit={modelContextLimit}
          mcpToolCount={mcpToolCount}
          locale={locale}
          canCompact={!isRunning && messages.length > 0}
          onCompact={onCompactChat}
        />

        {/* Compact Mode Dropdown Pill (Shift+Tab cycles modes) */}
        <button
          ref={modeBtnRef}
          type="button"
          onClick={() => {
            setExtrasOpen(false);
            setModeMenuOpen((v) => !v);
          }}
          className={`flex h-[26px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium ${
            harnessMode !== "chat" ? "kx-btn-active" : "kx-btn text-zinc-200"
          }`}
          title={locale === "en" ? "Harness mode (Shift+Tab to cycle)" : "Режим работы (Shift+Tab)"}
        >
          <span>{currentMode.label}</span>
          <ChevronDown size={10} className="opacity-65" />
        </button>

        {/* Model Selector Pill + Favorite Star */}
        <div ref={modelBtnRef} className="kx-btn flex h-[26px] items-center overflow-hidden rounded-lg">
          <button
            type="button"
            onClick={onOpenModelPicker}
            className="flex h-full items-center gap-1.5 px-2 text-[11px] text-[var(--kx-text)] transition hover:bg-white/[0.05]"
          >
            <img src={`./assets/vendors/ic_vendor_${activeVendorKey}.svg`} alt="" className="h-3.5 w-3.5 shrink-0 object-contain" />
            <span className="max-w-[175px] truncate font-mono text-[11px]">
              {settings?.chat.autoTaskRouting
                ? `Auto · ${activeSelection?.modelId ?? "Smart"}`
                : activeSelection?.modelId ?? (locale === "en" ? "Model" : "Модель")}
            </span>
            <ChevronDown size={10} className="opacity-65" />
          </button>
          {activeSelection && (
            <button
              type="button"
              onClick={onToggleFavorite}
              className={`flex h-full w-6 items-center justify-center border-l border-white/[0.08] transition hover:bg-white/[0.06] ${
                isCurrentFavorite ? "text-[var(--kx-primary)]" : "text-zinc-500 hover:text-zinc-200"
              }`}
              title={locale === "en" ? "Pin favorite model" : "В избранное"}
            >
              <Star size={10} className={isCurrentFavorite ? "fill-current" : ""} />
            </button>
          )}
        </div>

        {/* Reasoning Effort Pill */}
        <button
          ref={effortBtnRef}
          type="button"
          onClick={onOpenEffortPicker}
          className={`flex h-[26px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium ${
            activeSelection?.reasoningEffort && activeSelection.reasoningEffort !== "none"
              ? "kx-btn-active"
              : "kx-btn"
          }`}
          title={locale === "en" ? "Reasoning effort" : "Глубина размышления"}
        >
          <Zap size={10} className="text-[var(--kx-primary)]" />
          <span>{thinkingLabel}</span>
          <ChevronDown size={10} className="opacity-65" />
        </button>

        {/* Active Folder Chip (keeps workspace context visible & clickable) */}
        <button
          ref={folderBtnRef}
          type="button"
          onClick={onOpenFolderPicker}
          className="kx-btn hidden h-[26px] items-center gap-1 rounded-lg px-2 text-[11px] sm:flex"
          title={activeFolder?.workspacePath ?? (locale === "en" ? "Select project folder" : "Выбрать папку проекта")}
        >
          <FolderGit2 size={11} className="text-zinc-400" />
          <span className="max-w-[130px] truncate text-zinc-200">{activeFolder?.name ?? (locale === "en" ? "Folder" : "Папка")}</span>
          {activeFolder?.gitBranch && <span className="font-mono text-[10px] text-zinc-500">/{activeFolder.gitBranch}</span>}
        </button>

        {/* Conditional Non-Default Permission Chip */}
        {showPermChip && (
          <button
            ref={permBtnRef}
            type="button"
            onClick={onOpenPermPicker}
            className={`flex h-[26px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium ${
              permMeta.danger ? "kx-btn-danger" : "kx-btn-active"
            }`}
          >
            {permMeta.danger ? <ShieldAlert size={11} /> : <ShieldCheck size={11} />}
            <span>{locale === "en" ? permMeta.shortEn ?? permMeta.shortRu : permMeta.shortRu}</span>
          </button>
        )}

        {/* Conditional Active Orchestrator Chip */}
        {showOrchChip && (
          <button
            ref={orchBtnRef}
            type="button"
            onClick={onOpenOrchestrator}
            className="kx-btn-active flex h-[26px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium"
          >
            <Layers size={10} />
            <span>Orch ×{orchestratorCount}</span>
          </button>
        )}
      </div>

      {/* Right: Quiet Context/Cache Telemetry, Voice Mic, High-Contrast Send / Cancel */}
      <div className="flex items-center gap-1.5">
        {totalTokens > 0 && (
          <button
            type="button"
            onClick={onOpenUsage}
            className="kx-btn flex h-[26px] items-center gap-1 rounded-lg px-2 font-mono text-[10.5px]"
            title={locale === "en" ? "Context & cache usage" : "Использование контекста и кэша"}
          >
            <span>{totalTokens >= 1000 ? `${(totalTokens / 1000).toFixed(1)}k` : totalTokens}</span>
            {cacheHitPct !== null && cacheHitPct > 0 && (
              <span className="text-emerald-400">· {cacheHitPct}%</span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onToggleVoice}
          className={`h-[26px] w-[26px] ${
            recording ? "kx-btn-danger flex items-center justify-center rounded-lg" : "kx-btn-icon"
          }`}
          title={locale === "en" ? "Voice input" : "Голосовой ввод"}
        >
          {recording ? <MicOff size={12} /> : <Mic size={12} />}
        </button>

        {isRunning ? (
          <div className="flex items-center gap-1">
            {canSend && (
              <button
                type="button"
                onClick={onSend}
                className="kx-btn-active flex h-[26px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium"
                title={locale === "en" ? "Queue message for next turn" : "Добавить сообщение в очередь"}
              >
                <ListPlus size={11} />
                <span>{locale === "en" ? "Queue" : "В очередь"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="kx-btn-danger flex h-[26px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium"
              title="Esc"
            >
              <Ban size={11} />
              <span>{locale === "en" ? "Stop" : "Стоп"}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSend}
            disabled={!canSend}
            className="kx-btn-primary flex h-[26px] w-[28px] items-center justify-center rounded-lg disabled:opacity-30"
            title={t(locale, "send")}
          >
            <ArrowUp size={14} />
          </button>
        )}
      </div>

      {/* Mode Dropdown Portal */}
      <AnchoredPortal open={modeMenuOpen} anchorRef={modeBtnRef} align="left" onClose={() => setModeMenuOpen(false)}>
        <div
          className="kx-surface-pop w-[240px] rounded-xl p-1.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="mb-1 flex items-center justify-between px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
            <span>{locale === "en" ? "Mode" : "Режим"}</span>
            <kbd className="rounded border border-white/10 bg-black/40 px-1 font-mono text-[9.5px] text-zinc-400">Shift+Tab</kbd>
          </div>
          <div className="space-y-0.5">
            {COMPOSER_HARNESS_MODES.map((m) => {
              const active = m.id === harnessMode;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelectHarnessMode(m.id);
                    setModeMenuOpen(false);
                  }}
                  className={`flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left transition ${
                    active ? "kx-btn-active" : "text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  <span className="text-[11.5px] font-medium">{m.label}</span>
                  <span className="text-[10px] text-zinc-400">{locale === "en" ? m.hintEn : m.hintRu}</span>
                </button>
              );
            })}
          </div>
        </div>
      </AnchoredPortal>

      {/* + Extras Menu Portal */}
      <AnchoredPortal open={extrasOpen} anchorRef={extrasBtnRef} align="left" onClose={() => setExtrasOpen(false)}>
        <div
          className="kx-surface-pop w-[250px] space-y-1 rounded-xl p-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              setExtrasOpen(false);
              onAttachFiles();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-zinc-200 transition hover:bg-white/[0.06]"
          >
            <Paperclip size={12} className="text-zinc-400" />
            <span>{locale === "en" ? "Attach files…" : "Прикрепить файлы…"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setExtrasOpen(false);
              onScreenshot();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-zinc-200 transition hover:bg-white/[0.06]"
          >
            <Camera size={12} className="text-zinc-400" />
            <span>{locale === "en" ? "Capture screen" : "Скриншот экрана"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setExtrasOpen(false);
              onOpenFolderPicker();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-zinc-200 transition hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2 truncate">
              <FolderGit2 size={12} className="shrink-0 text-zinc-400" />
              <span className="truncate">{activeFolder?.name ?? (locale === "en" ? "Project folder…" : "Папка проекта…")}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setExtrasOpen(false);
              onOpenPermPicker();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-zinc-200 transition hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2">
              {permMeta.danger ? <ShieldAlert size={12} className="text-rose-400" /> : <ShieldCheck size={12} className="text-zinc-400" />}
              <span>{locale === "en" ? "Permissions" : "Разрешения"}</span>
            </span>
            <span className="font-mono text-[10px] text-zinc-400">{permMeta.shortRu}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setExtrasOpen(false);
              onOpenOrchestrator();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-zinc-200 transition hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2">
              <Layers size={12} className="text-zinc-400" />
              <span>{locale === "en" ? "Multi-Model Orchestrator" : "Оркестратор моделей"}</span>
            </span>
            <span className="font-mono text-[10px] text-zinc-400">
              {showOrchChip ? `×${orchestratorCount}` : "Off"}
            </span>
          </button>

          <div className="my-1 border-t border-white/[0.07]" />

          <button
            type="button"
            onClick={() => {
              setExtrasOpen(false);
              onOpenGoalModal();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-zinc-200 transition hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2">
              <Target size={12} className="text-emerald-300" />
              <span>{locale === "en" ? "Autonomous Goal (/goal)" : "Автономная цель (/goal)"}</span>
            </span>
            <span className="font-mono text-[10px] text-emerald-300/80">Loop</span>
          </button>

          <button
            type="button"
            onClick={() => onCycleCaveman()}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-zinc-200 transition hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2">
              <Flame size={12} className={cavemanIntensity !== "off" ? "text-amber-300" : "text-zinc-400"} />
              <span>{locale === "en" ? "Caveman Terse Mode" : "Режим Caveman (сжато)"}</span>
            </span>
            <span className="font-mono text-[10px] uppercase text-pink-300">{cavemanIntensity}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setExtrasOpen(false);
              onOpenFindInChat();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-zinc-200 transition hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2">
              <Search size={12} className="text-zinc-400" />
              <span>{locale === "en" ? "Find in chat" : "Поиск в чате"}</span>
            </span>
            <kbd className="font-mono text-[9.5px] text-zinc-400">Ctrl+F</kbd>
          </button>

          <button
            type="button"
            onClick={() => {
              setExtrasOpen(false);
              onRunDoctor();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-zinc-200 transition hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2">
              <Stethoscope size={12} className="text-pink-300" />
              <span>{locale === "en" ? "Environment Doctor" : "Диагностика (/doctor)"}</span>
            </span>
            <span className="font-mono text-[10px] text-zinc-400">Check</span>
          </button>

          <div className="my-1 border-t border-white/[0.07]" />

          <button
            type="button"
            onClick={() => onCycleEngineMode()}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-zinc-300 transition hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2">
              <Cpu size={12} className="text-zinc-400" />
              <span>{locale === "en" ? "Engine" : "Движок"}</span>
            </span>
            <span className="font-mono text-[10px] text-zinc-200">
              {engineMode === "GOD_MODE" ? "God Mode" : engineMode === "HYBRID" ? "Hybrid" : "GrandMaster"}
            </span>
          </button>

          {settings && (
            <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5">
              <span className="flex items-center gap-1.5 text-zinc-400">
                {heroMeta && <img src={`./assets/heroes/${heroMeta.iconFile}`} alt="" className="h-3.5 w-3.5 rounded-sm object-cover" />}
                <span>{locale === "en" ? "Persona" : "Агент"}</span>
              </span>
              <select
                value={activeAgent?.id ?? "main"}
                onChange={(e) => onChangeAgent(e.target.value)}
                className="max-w-[130px] rounded border border-white/10 bg-black/50 px-1.5 py-0.5 text-[11px] text-zinc-200 outline-none"
              >
                {settings.agents.agents.map((a) => (
                  <option key={a.id} value={a.id} className="bg-[#111]">
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </AnchoredPortal>
    </div>
  );
};
