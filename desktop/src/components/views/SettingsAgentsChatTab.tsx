import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  DEFAULT_MORPHLING_AGILITY,
  defaultInventorySlotsFor,
  type AgentProfile,
  type AgentShape,
  type ChatTint,
} from "@shared/types/agents";
import type { ViewDensityMode } from "@shared/types/claudeCode";
import type { ImageQuality, TypingMode } from "@shared/types/settings";
import { useWorkstationStore } from "@/store/useWorkstationStore";

const ALL_SHAPES: AgentShape[] = [
  "CIRCLE", "HEXAGON", "SQUARE", "SLANTED", "ARCH", "FAN", "ARROW", "SEMI_CIRCLE",
  "OVAL", "PILL", "TRIANGLE", "DIAMOND", "CLAM_SHELL", "PENTAGON", "GEM", "SUNNY",
  "VERY_SUNNY", "COOKIE_4", "COOKIE_6", "COOKIE_7", "COOKIE_9", "COOKIE_12", "GHOSTISH",
  "CLOVER_4", "CLOVER_8", "BURST", "SOFT_BURST", "BOOM", "SOFT_BOOM", "FLOWER", "PUFFY",
  "PUFFY_DIAMOND", "PIXEL_CIRCLE", "PIXEL_TRIANGLE", "BUN", "HEART",
];

const ALL_TINTS: Array<{ id: ChatTint; hex: string }> = [
  { id: "THEME", hex: "#F2C96B" }, { id: "GOLD", hex: "#EAB308" }, { id: "PURPLE", hex: "#A855F7" },
  { id: "BLUE", hex: "#3B82F6" }, { id: "CYAN", hex: "#06B6D4" }, { id: "TEAL", hex: "#14B8A6" },
  { id: "GREEN", hex: "#22C55E" }, { id: "AMBER", hex: "#F59E0B" }, { id: "ORANGE", hex: "#F97316" },
  { id: "RED", hex: "#EF4444" }, { id: "PINK", hex: "#EC4899" }, { id: "SLATE", hex: "#94A3B8" },
];

export const SettingsAgentsTab: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [selectedId, setSelectedId] = useState<string>(settings?.agents.activeAgentId ?? "main");
  if (!settings) return null;

  const current = settings.agents.agents.find((a) => a.id === selectedId) ?? settings.agents.agents[0];

  const updateCurrent = (patch: Partial<AgentProfile>) => {
    const nextAgents = settings.agents.agents.map((a) => (a.id === current.id ? { ...a, ...patch } : a));
    void saveSettings({ ...settings, agents: { ...settings.agents, agents: nextAgents } });
  };

  const createCustomAgent = () => {
    const id = `custom_${Date.now().toString(36)}`;
    const next: AgentProfile = {
      id,
      name: "Custom Specialist",
      systemPromptTemplate:
        "You are {agent_name}, a specialized AI engineer inside InvokerKX3 on {os}.\n" +
        "Today is {weekday}, {date} ({timezone}). Workspace: {project} ({git_branch}).\n" +
        "Deliver crisp, accurate, verified answers.",
      shape: "HEXAGON",
      tint: "CYAN",
      workingShapes: ["COOKIE_7", "COOKIE_9", "GEM"],
      toolPermissions: {},
      voice: { providerId: null, voiceId: "", voiceName: "" },
      special: false,
      inventorySlots: defaultInventorySlotsFor("NONE"),
      inventorySlotStats: {},
      talentChoices: {},
      level30AllTalents: false,
      morphlingAgility: DEFAULT_MORPHLING_AGILITY,
    };
    void saveSettings({ ...settings, agents: { ...settings.agents, agents: [...settings.agents.agents, next] } });
    setSelectedId(id);
    showToast("Created custom agent");
  };

  const deleteCustomAgent = (id: string) => {
    const target = settings.agents.agents.find((a) => a.id === id);
    if (!target || target.special || target.id === "main") return;
    const rest = settings.agents.agents.filter((a) => a.id !== id);
    const activeAgentId = settings.agents.activeAgentId === id ? "main" : settings.agents.activeAgentId;
    void saveSettings({ ...settings, agents: { agents: rest, activeAgentId } });
    setSelectedId("main");
  };

  return (
    <div className="grid max-w-[920px] gap-4 text-xs md:grid-cols-[220px_1fr]">
      <div className="space-y-1.5 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-semibold">Agents & Heroes</span>
          <button
            onClick={createCustomAgent}
            className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold"
            style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
          >
            <Plus size={12} /> New
          </button>
        </div>
        {settings.agents.agents.map((a) => (
          <div
            key={a.id}
            onClick={() => setSelectedId(a.id)}
            className={`flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 ${
              current.id === a.id ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "hover:bg-white/[0.05]"
            }`}
          >
            <span className="truncate font-medium">{a.name}</span>
            {!a.special && a.id !== "main" && (
              <button
                onClick={(e) => { e.stopPropagation(); deleteCustomAgent(a.id); }}
                className="text-red-400/70 hover:text-red-400"
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="space-y-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] text-[var(--kx-text-muted)]">Agent Name</label>
            <input
              value={current.name}
              onChange={(e) => updateCurrent({ name: e.target.value })}
              className="w-full rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--kx-text-muted)]">Avatar Shape (36 Material Shapes)</label>
            <select
              value={current.shape}
              onChange={(e) => updateCurrent({ shape: e.target.value as AgentShape })}
              className="w-full rounded-lg border border-[var(--kx-hairline)] bg-black/50 px-2.5 py-1.5 font-mono"
            >
              {ALL_SHAPES.map((sh) => (
                <option key={sh} value={sh} className="bg-[#111]">{sh}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--kx-text-muted)]">Tint Color (12 Palettes)</label>
          <div className="flex flex-wrap gap-1.5">
            {ALL_TINTS.map((tint) => (
              <button
                key={tint.id}
                onClick={() => updateCurrent({ tint: tint.id })}
                className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] ${
                  current.tint === tint.id ? "border-[var(--kx-primary)] bg-white/10" : "border-[var(--kx-hairline)]"
                }`}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: tint.hex }} />
                <span>{tint.id}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--kx-text-muted)]">
            System Prompt Template (supports {"{agent_name}"}, {"{os}"}, {"{date}"}, {"{time}"}, {"{weekday}"}, {"{timezone}"}, {"{device}"}, {"{locale}"}, {"{project}"}, {"{git_branch}"})
          </label>
          <textarea
            value={current.systemPromptTemplate}
            onChange={(e) => updateCurrent({ systemPromptTemplate: e.target.value })}
            rows={6}
            className="w-full rounded-lg border border-[var(--kx-hairline)] bg-black/40 p-2.5 font-mono text-[11.5px] leading-relaxed outline-none"
          />
        </div>
      </div>
    </div>
  );
};

export const SettingsChatTab: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  if (!settings) return null;

  const setChat = (patch: Partial<typeof settings.chat>) =>
    void saveSettings({ ...settings, chat: { ...settings.chat, ...patch } });

  return (
    <div className="max-w-[780px] space-y-4 text-xs">
      <div className="grid gap-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4 sm:grid-cols-2">
        <label className="flex items-center justify-between">
          <span>Enter to Send (Shift+Enter newline)</span>
          <input type="checkbox" checked={settings.chat.enterToSend} onChange={(e) => setChat({ enterToSend: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between">
          <span>Show Token Usage & Cost</span>
          <input type="checkbox" checked={settings.chat.showTokenUsage} onChange={(e) => setChat({ showTokenUsage: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between">
          <span>Показывать размышления модели (Thinking)</span>
          <input type="checkbox" checked={settings.chat.showReasoning !== false} onChange={(e) => setChat({ showReasoning: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between">
          <span>Авто-раскрывать мысли при стриминге</span>
          <input type="checkbox" checked={settings.chat.autoExpandReasoning !== false} onChange={(e) => setChat({ autoExpandReasoning: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between">
          <span>Плотность ленты (Claude Code View Mode)</span>
          <select
            value={settings.chat.viewMode ?? "normal"}
            onChange={(e) => setChat({ viewMode: e.target.value as ViewDensityMode })}
            className="rounded border border-[var(--kx-hairline)] bg-black/50 px-2 py-1"
          >
            <option value="summary" className="bg-[#1c1b19]">Кратко (Summary)</option>
            <option value="normal" className="bg-[#1c1b19]">Обычно (Normal)</option>
            <option value="verbose" className="bg-[#1c1b19]">Подробно (Verbose)</option>
          </select>
        </label>
        <label className="flex items-center justify-between">
          <span>Подсказки следующего шага (Tab)</span>
          <input type="checkbox" checked={settings.chat.promptSuggestions !== false} onChange={(e) => setChat({ promptSuggestions: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between">
          <span>Группировать сессии в сайдбаре по проектам</span>
          <input
            type="checkbox"
            checked={settings.ui.groupSidebarByProject !== false}
            onChange={(e) => void saveSettings({ ...settings, ui: { ...settings.ui, groupSidebarByProject: e.target.checked } })}
          />
        </label>
        <label className="flex items-center justify-between">
          <span>Show Context Window Meter</span>
          <input type="checkbox" checked={settings.chat.showContext} onChange={(e) => setChat({ showContext: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between">
          <span>Auto-Generate Chat Titles</span>
          <input type="checkbox" checked={settings.chat.autoTitle} onChange={(e) => setChat({ autoTitle: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between">
          <span>Auto-Retry Transient Errors</span>
          <input type="checkbox" checked={settings.chat.autoRetry} onChange={(e) => setChat({ autoRetry: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between">
          <span>Streaming Render Mode</span>
          <select
            value={settings.chat.typingMode}
            onChange={(e) => setChat({ typingMode: e.target.value as TypingMode })}
            className="rounded border border-[var(--kx-hairline)] bg-black/50 px-2 py-1"
          >
            <option value="RAW" className="bg-[#111]">Instant 60 FPS</option>
            <option value="FADE" className="bg-[#111]">Smooth Fade</option>
            <option value="TYPEWRITER" className="bg-[#111]">Typewriter</option>
          </select>
        </label>
        <label className="flex items-center justify-between">
          <span>Image Upload Quality</span>
          <select
            value={settings.chat.imageQuality}
            onChange={(e) => setChat({ imageQuality: e.target.value as ImageQuality })}
            className="rounded border border-[var(--kx-hairline)] bg-black/50 px-2 py-1"
          >
            <option value="SMALL" className="bg-[#111]">Small</option>
            <option value="BALANCED" className="bg-[#111]">Balanced</option>
            <option value="HIGH" className="bg-[#111]">High</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-2">
          <span>Suggest /compact at %</span>
          <input
            type="number"
            min={40}
            max={98}
            value={settings.chat.compactSuggestAt}
            onChange={(e) => setChat({ compactSuggestAt: Number(e.target.value) || 80 })}
            className="w-20 rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono"
          />
        </label>
      </div>
    </div>
  );
};
