import React, { useState } from "react";
import { CalendarClock, ExternalLink, FolderGit2, Play, Plus, Trash2 } from "lucide-react";
import { PERMISSION_MODES, type PermissionMode, type ScheduleCadence } from "@shared/types/claudeCode";
import { useWorkstationStore } from "@/store/useWorkstationStore";

const CADENCE_OPTIONS: Array<{ id: ScheduleCadence; label: string }> = [
  { id: "15m", label: "Каждые 15 мин" },
  { id: "1h", label: "Каждый час" },
  { id: "6h", label: "Каждые 6 часов" },
  { id: "daily", label: "Ежедневно" },
  { id: "custom_minutes", label: "Свой интервал (мин)" },
];

export const ScheduledTasksView: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const folders = useWorkstationStore((s) => s.folders);
  const scheduledTasks = useWorkstationStore((s) => s.scheduledTasks);
  const refreshScheduledTasks = useWorkstationStore((s) => s.refreshScheduledTasks);
  const navigate = useWorkstationStore((s) => s.navigate);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [folderId, setFolderId] = useState<string>(folders[0]?.id ?? "");
  const [cadence, setCadence] = useState<ScheduleCadence>("daily");
  const [customMinutes, setCustomMinutes] = useState(60);
  const [permMode, setPermMode] = useState<PermissionMode>("acceptEdits");
  const [runningId, setRunningId] = useState<string | null>(null);

  if (!settings) return null;

  const createTask = async () => {
    if (!name.trim() || !prompt.trim()) return;
    await window.kx3.claude.createScheduledTask({
      name: name.trim(),
      prompt: prompt.trim(),
      folderId: folderId || null,
      agentId: settings.agents.activeAgentId,
      permissionMode: permMode,
      cadence,
      intervalMinutes: customMinutes,
    });
    await refreshScheduledTasks();
    setName("");
    setPrompt("");
    showToast("Регулярная задача создана");
  };

  const runNow = async (id: string) => {
    setRunningId(id);
    try {
      const updated = await window.kx3.claude.runScheduledTaskNow(id);
      await refreshScheduledTasks();
      await useWorkstationStore.getState().refreshFoldersAndChats();
      if (updated?.lastChatId) {
        showToast(`Задача «${updated.name}» запущена`);
      }
    } finally {
      setRunningId(null);
    }
  };

  return (
    <section className="flex h-full flex-1 flex-col overflow-y-auto p-6" style={{ background: "var(--kx-canvas)" }}>
      <div className="max-w-[1040px] space-y-6">
        <div className="border-b border-[var(--kx-hairline)] pb-4">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--kx-text)]">
            Задачи по расписанию (Automations)
          </h1>
          <p className="mt-1 text-[13px] text-[var(--kx-text-muted)]">
            Автоматические сессии Claude Code Desktop: аудит репозитория, мониторинг PR/зависимостей, сбор сводок через Firecrawl или ночные проверки тестов по расписанию.
          </p>
        </div>

        {/* Create Scheduled Task Card */}
        <div className="rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] p-4 text-xs">
          <div className="mb-3 text-[13px] font-semibold text-[var(--kx-text)]">Новая регулярная задача</div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Название (например, Утренний аудит git и тестов)"
              className="rounded-lg border border-[var(--kx-hairline)] bg-black/30 px-3 py-2 outline-none sm:col-span-2"
            />
            <select
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-2 outline-none"
            >
              <option value="" className="bg-[#1c1b19]">Без папки проекта</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id} className="bg-[#1c1b19]">{f.name}</option>
              ))}
            </select>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder="Инструкция для агента (например: Проверь git diff за последние 24 часа, прогони тесты и собери короткий отчёт)"
              className="rounded-lg border border-[var(--kx-hairline)] bg-black/30 p-3 outline-none sm:col-span-3"
            />
            <select
              value={cadence}
              onChange={(e) => setCadence(e.target.value as ScheduleCadence)}
              className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-2 outline-none"
            >
              {CADENCE_OPTIONS.map((c) => (
                <option key={c.id} value={c.id} className="bg-[#1c1b19]">{c.label}</option>
              ))}
            </select>
            {cadence === "custom_minutes" && (
              <input
                type="number"
                min={5}
                max={10080}
                value={customMinutes}
                onChange={(e) => setCustomMinutes(Number(e.target.value) || 60)}
                className="rounded-lg border border-[var(--kx-hairline)] bg-black/30 px-3 py-2 font-mono outline-none"
              />
            )}
            <select
              value={permMode}
              onChange={(e) => setPermMode(e.target.value as PermissionMode)}
              className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-2 outline-none"
            >
              {PERMISSION_MODES.map((m) => (
                <option key={m.id} value={m.id} className="bg-[#1c1b19]">Права: {m.shortRu}</option>
              ))}
            </select>
          </div>
          <button
            onClick={() => void createTask()}
            disabled={!name.trim() || !prompt.trim()}
            className="mt-3 flex items-center gap-1.5 rounded-lg px-4 py-1.5 font-semibold disabled:opacity-40"
            style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
          >
            <Plus size={13} /> Создать автоматизацию
          </button>
        </div>

        {/* Tasks List */}
        <div className="space-y-2.5">
          {scheduledTasks.length === 0 ? (
            <div className="rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] p-6 text-center text-xs text-[var(--kx-text-muted)]">
              <CalendarClock size={24} className="mx-auto mb-2 opacity-50" />
              Пока нет задач по расписанию. Создайте первую выше — она автоматически запустит сессию в указанной папке.
            </div>
          ) : (
            scheduledTasks.map((task) => {
              const folder = folders.find((f) => f.id === task.folderId);
              return (
                <div
                  key={task.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] p-4 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-semibold text-[var(--kx-text)]">{task.name}</span>
                      <span className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[10.5px] text-[var(--kx-primary)]">
                        {task.intervalMinutes >= 1440
                          ? `${Math.round(task.intervalMinutes / 1440)}d`
                          : task.intervalMinutes >= 60
                            ? `${Math.round(task.intervalMinutes / 60)}h`
                            : `${task.intervalMinutes}m`}
                      </span>
                      <span className="rounded bg-white/[0.05] px-2 py-0.5 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                        {task.permissionMode}
                      </span>
                      {folder && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--kx-text-muted)]">
                          <FolderGit2 size={11} /> {folder.name}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[12px] text-[var(--kx-text-muted)]">{task.prompt}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                      <span>Следующий запуск: {new Date(task.nextRunAt).toLocaleString()}</span>
                      {task.lastRunAt && <span>Последний: {new Date(task.lastRunAt).toLocaleTimeString()} ({task.lastStatus})</span>}
                    </div>
                    {task.lastError && <div className="mt-1 text-[11px] text-red-400">{task.lastError}</div>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {task.lastChatId && (
                      <button
                        onClick={() => void navigate("chat", task.lastChatId)}
                        className="flex items-center gap-1 rounded-md border border-[var(--kx-hairline)] px-2.5 py-1 text-[11px] hover:bg-white/10"
                      >
                        <ExternalLink size={11} /> Лог
                      </button>
                    )}
                    <button
                      onClick={() => void runNow(task.id)}
                      disabled={runningId === task.id}
                      className="flex items-center gap-1 rounded-md border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/40 px-2.5 py-1 text-[11px] font-medium text-[var(--kx-primary)] hover:bg-[var(--kx-primary-container)]/75 disabled:opacity-40"
                    >
                      <Play size={11} /> {runningId === task.id ? "Запуск…" : "Сейчас"}
                    </button>
                    <button
                      onClick={() => void window.kx3.claude.toggleScheduledTask(task.id, !task.enabled).then(refreshScheduledTasks)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] ${
                        task.enabled ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300" : "border-[var(--kx-hairline)] text-[var(--kx-text-muted)]"
                      }`}
                    >
                      {task.enabled ? "Вкл" : "Пауза"}
                    </button>
                    <button
                      onClick={() => void window.kx3.claude.deleteScheduledTask(task.id).then(refreshScheduledTasks)}
                      className="rounded p-1.5 text-red-400/75 hover:bg-red-500/15"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
};
