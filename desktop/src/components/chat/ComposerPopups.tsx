import React, { useMemo, useState } from "react";
import { Brain, Check, ExternalLink, FolderGit2, FolderOpen, FolderPlus, ShieldAlert, ShieldCheck, Star, X } from "lucide-react";
import { PERMISSION_MODES, type PermissionMode } from "@shared/types/claudeCode";
import type { FolderEntity, ReasoningEffort } from "@shared/types/entities";
import type { AppSettings, ModelDescriptor, ModelSelection } from "@shared/types/settings";

export const THINKING_LEVELS: Array<{ value: ReasoningEffort | ""; labelRu: string; labelEn: string; descRu: string }> = [
  { value: "", labelRu: "Авто", labelEn: "Auto", descRu: "По умолчанию для модели" },
  { value: "none", labelRu: "Выкл", labelEn: "Off", descRu: "Без цепочки размышлений" },
  { value: "low", labelRu: "Low", labelEn: "Low", descRu: "Быстрые короткие рассуждения" },
  { value: "medium", labelRu: "Medium", labelEn: "Medium", descRu: "Сбалансированная глубина" },
  { value: "high", labelRu: "High", labelEn: "High", descRu: "Глубокий анализ и код" },
  { value: "xhigh", labelRu: "XHigh", labelEn: "XHigh", descRu: "Максимальный бюджет на сложные задачи" },
  { value: "max", labelRu: "Max", labelEn: "Max", descRu: "Предельный reasoning budget" },
];

export const MENTION_ITEMS = [
  { token: "@file ", desc: "Указать файл проекта для чтения" },
  { token: "@folder ", desc: "Ограничить контекст директорией" },
  { token: "@symbol ", desc: "Найти класс или функцию через .kx3-index.json" },
  { token: "@git ", desc: "Добавить git status, ветку и diff" },
  { token: "@memory ", desc: "Поиск по 2 уровням памяти" },
  { token: "@web ", desc: "Выполнить живой веб-поиск" },
];

export const SlashPopup: React.FC<{
  matches: Array<{ name: string; desc: string }>;
  activeIndex: number;
  onPick: (name: string) => void;
}> = ({ matches, activeIndex, onPick }) => {
  if (matches.length === 0) return null;
  return (
    <div
      className="absolute bottom-full left-6 right-6 z-30 mb-2 max-w-[540px] overflow-hidden rounded-xl border border-[var(--kx-hairline)] p-1.5 shadow-2xl"
      style={{ background: "var(--kx-surface-high)" }}
    >
      {matches.map((entry, idx) => (
        <button
          key={entry.name}
          onClick={() => onPick(entry.name)}
          className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-left text-xs transition ${
            idx === activeIndex ? "bg-white/[0.1]" : "hover:bg-white/[0.06]"
          }`}
        >
          <span className="font-mono font-semibold text-[var(--kx-primary)]">/{entry.name}</span>
          <span className="truncate text-[var(--kx-text-muted)]">{entry.desc}</span>
        </button>
      ))}
    </div>
  );
};

export const MentionPopup: React.FC<{
  query: string | null;
  activeIndex: number;
  onPick: (token: string) => void;
}> = ({ query, activeIndex, onPick }) => {
  const matches = useMemo(() => {
    if (query === null) return [];
    const q = query.toLowerCase();
    return MENTION_ITEMS.filter((m) => m.token.slice(1).toLowerCase().startsWith(q));
  }, [query]);

  if (matches.length === 0) return null;
  return (
    <div
      className="absolute bottom-full left-6 right-6 z-30 mb-2 max-w-[520px] overflow-hidden rounded-xl border border-[var(--kx-hairline)] p-1.5 shadow-2xl"
      style={{ background: "var(--kx-surface-high)" }}
    >
      <div className="px-3 py-1 text-[11px] font-medium text-[var(--kx-text-muted)]">Упоминания контекста</div>
      {matches.map((m, idx) => (
        <button
          key={m.token}
          onClick={() => onPick(m.token)}
          className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-left text-xs transition ${
            idx === activeIndex ? "bg-white/[0.1]" : "hover:bg-white/[0.06]"
          }`}
        >
          <span className="font-mono font-semibold text-[var(--kx-tertiary)]">{m.token.trim()}</span>
          <span className="truncate text-[var(--kx-text-muted)]">{m.desc}</span>
        </button>
      ))}
    </div>
  );
};

export const ThinkingPopover: React.FC<{
  effort: ReasoningEffort | null;
  locale: string;
  onChangeEffort: (val: string) => void;
  onClose: () => void;
}> = ({ effort, locale, onChangeEffort, onClose }) => (
  <div
    className="absolute bottom-full left-6 z-30 mb-2 w-[310px] overflow-hidden rounded-xl border border-[var(--kx-hairline)] p-2 shadow-2xl"
    style={{ background: "var(--kx-surface-high)" }}
  >
    <div className="mb-1.5 flex items-center justify-between px-2 py-1">
      <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--kx-text)]">
        <Brain size={13} className="text-[var(--kx-secondary)]" />
        <span>{locale === "en" ? "Model thinking depth" : "Глубина размышления модели"}</span>
      </span>
      <button onClick={onClose} className="rounded p-0.5 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]">
        <X size={13} />
      </button>
    </div>
    <div className="space-y-0.5">
      {THINKING_LEVELS.map((lvl) => {
        const active = (effort ?? "") === lvl.value;
        return (
          <button
            key={lvl.labelEn}
            onClick={() => {
              onChangeEffort(lvl.value);
              onClose();
            }}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
              active
                ? "bg-[var(--kx-secondary)]/18 text-[var(--kx-secondary)]"
                : "text-[var(--kx-text)] hover:bg-white/[0.06]"
            }`}
          >
            <span className="font-medium">{locale === "en" ? lvl.labelEn : lvl.labelRu}</span>
            <span className="truncate pl-2 text-[11px] text-[var(--kx-text-muted)]">{lvl.descRu}</span>
          </button>
        );
      })}
    </div>
  </div>
);

export const PermissionModePopover: React.FC<{
  mode: PermissionMode;
  locale: string;
  onSelect: (mode: PermissionMode) => void;
  onClose: () => void;
}> = ({ mode, locale, onSelect, onClose }) => (
  <div
    className="absolute bottom-full left-6 z-30 mb-2 w-[340px] overflow-hidden rounded-xl border border-[var(--kx-hairline)] p-2 shadow-2xl"
    style={{ background: "var(--kx-surface-high)" }}
  >
    <div className="mb-1.5 flex items-center justify-between px-2 py-1">
      <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--kx-text)]">
        <ShieldCheck size={13} className="text-[var(--kx-primary)]" />
        <span>{locale === "en" ? "Permission mode" : "Режим разрешений"}</span>
      </span>
      <button onClick={onClose} className="rounded p-0.5 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]">
        <X size={13} />
      </button>
    </div>
    <div className="space-y-0.5">
      {PERMISSION_MODES.map((m) => {
        const active = mode === m.id;
        return (
          <button
            key={m.id}
            onClick={() => {
              onSelect(m.id);
              onClose();
            }}
            className={`flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left transition ${
              active
                ? m.danger
                  ? "bg-red-500/20 text-red-200"
                  : "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                : "text-[var(--kx-text)] hover:bg-white/[0.06]"
            }`}
          >
            <span className="flex items-center justify-between text-xs font-medium">
              <span>{locale === "en" ? m.labelEn : m.labelRu}</span>
              {m.danger && <ShieldAlert size={12} className="text-red-400" />}
            </span>
            <span className="text-[11px] leading-snug text-[var(--kx-text-muted)]">{m.descRu}</span>
          </button>
        );
      })}
    </div>
  </div>
);

export const ProjectFolderPopover: React.FC<{
  folders: FolderEntity[];
  activeFolder: FolderEntity | null;
  onPickNewPcFolder: () => void;
  onSelectFolder: (folderId: string | null) => void;
  onRelocateFolder: (folderId: string) => void;
  onOpenInExplorer: (dirPath: string) => void;
  onClose: () => void;
}> = ({ folders, activeFolder, onPickNewPcFolder, onSelectFolder, onRelocateFolder, onOpenInExplorer, onClose }) => {
  const isInAppData = Boolean(activeFolder?.workspacePath && /appdata[\\/]+roaming[\\/]+invokerkx3/i.test(activeFolder.workspacePath));
  return (
    <div
      className="absolute bottom-full left-6 z-30 mb-2 w-[380px] overflow-hidden rounded-xl border border-[var(--kx-hairline)] p-2.5 shadow-2xl"
      style={{ background: "var(--kx-surface-high)" }}
    >
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--kx-text)]">
          <FolderGit2 size={13} className="text-[var(--kx-primary)]" />
          <span>Папка сохранения проекта на ПК</span>
        </span>
        <button onClick={onClose} className="rounded p-0.5 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]">
          <X size={13} />
        </button>
      </div>

      {activeFolder?.workspacePath && (
        <div className="mb-2 rounded-lg border border-[var(--kx-hairline)] bg-black/25 p-2 text-[11px]">
          <div className="truncate font-mono text-[var(--kx-text)]" title={activeFolder.workspacePath}>
            {activeFolder.workspacePath}
          </div>
          {isInAppData && (
            <div className="mt-1 text-[10.5px] text-amber-300">
              Сейчас внутри AppData — выберите удобную папку на диске ниже.
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button
              onClick={() => {
                onOpenInExplorer(activeFolder.workspacePath!);
                onClose();
              }}
              className="flex items-center gap-1 rounded border border-[var(--kx-hairline)] bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-[var(--kx-text)] hover:bg-white/[0.09]"
            >
              <ExternalLink size={10} /> Открыть в Проводнике
            </button>
            <button
              onClick={() => {
                onRelocateFolder(activeFolder.id);
                onClose();
              }}
              className="flex items-center gap-1 rounded border border-[var(--kx-primary)]/45 bg-[var(--kx-primary-container)]/50 px-2 py-0.5 text-[10.5px] font-medium text-[var(--kx-primary)] hover:bg-[var(--kx-primary-container)]"
            >
              <FolderOpen size={10} /> Сменить путь на ПК…
            </button>
          </div>
        </div>
      )}

      <button
        onClick={() => {
          onPickNewPcFolder();
          onClose();
        }}
        className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition hover:brightness-110"
        style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
      >
        <FolderPlus size={13} />
        <span>Выбрать любую папку на ПК…</span>
      </button>

      {folders.length > 0 && (
        <div className="max-h-44 space-y-0.5 overflow-y-auto pr-0.5">
          {folders.map((f) => {
            const selected = activeFolder?.id === f.id;
            return (
              <button
                key={f.id}
                onClick={() => {
                  onSelectFolder(f.id);
                  onClose();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                  selected ? "bg-[var(--kx-primary-container)]/60 text-[var(--kx-primary)]" : "text-[var(--kx-text)] hover:bg-white/[0.06]"
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{f.name}</div>
                  {f.workspacePath && (
                    <div className="truncate font-mono text-[10px] text-[var(--kx-text-muted)]">{f.workspacePath}</div>
                  )}
                </div>
                {selected && <Check size={13} className="shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const ModelPickerPopover: React.FC<{
  settings: AppSettings;
  activeSelection: ModelSelection | null;
  modelsByProvider: Record<string, ModelDescriptor[]>;
  onLoadProvider: (providerId: string) => void;
  onSelectModel: (providerId: string, modelId: string) => void;
  onToggleFavorite: (providerId: string, modelId: string) => void;
  onClose: () => void;
}> = ({ settings, activeSelection, modelsByProvider, onLoadProvider, onSelectModel, onToggleFavorite, onClose }) => {
  const [search, setSearch] = useState("");
  const [filterVision, setFilterVision] = useState(false);
  const [filterReasoning, setFilterReasoning] = useState(false);
  const [filterImage, setFilterImage] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  const favorites = settings.favoriteModels ?? [];
  const isFav = (pid: string, mid: string) => favorites.some((f) => f.providerId === pid && f.modelId === mid);
  const locale = settings.ui.locale;

  return (
    <div
      className="absolute bottom-full left-6 z-30 mb-2 w-[430px] overflow-hidden rounded-xl border border-[var(--kx-hairline)] p-3 shadow-2xl"
      style={{ background: "var(--kx-surface)" }}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13px] font-semibold text-[var(--kx-text)]">
          {locale === "en" ? "Models & favorites" : "Модели и избранное"}
        </span>
        <button onClick={onClose} className="rounded p-0.5 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]">
          <X size={14} />
        </button>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={locale === "en" ? "Filter models…" : "Поиск модели…"}
        autoFocus
        className="mb-2 w-full rounded-lg border border-[var(--kx-hairline)] bg-black/35 px-2.5 py-1.5 text-xs outline-none"
      />

      <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
        <button
          onClick={() => setOnlyFavorites((v) => !v)}
          className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
            onlyFavorites
              ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
              : "bg-white/[0.05] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
          }`}
        >
          <Star size={11} className={onlyFavorites ? "fill-current" : ""} />
          <span>{locale === "en" ? "Favorites" : "Избранные"} ({favorites.length})</span>
        </button>
        <button
          onClick={() => setFilterReasoning((v) => !v)}
          className={`rounded-md px-2 py-1 font-medium transition ${
            filterReasoning
              ? "bg-[var(--kx-secondary)]/20 text-[var(--kx-secondary)]"
              : "bg-white/[0.05] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
          }`}
        >
          Reasoning
        </button>
        <button
          onClick={() => setFilterVision((v) => !v)}
          className={`rounded-md px-2 py-1 font-medium transition ${
            filterVision
              ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
              : "bg-white/[0.05] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
          }`}
        >
          Vision
        </button>
        <button
          onClick={() => setFilterImage((v) => !v)}
          className={`rounded-md px-2 py-1 font-medium transition ${
            filterImage
              ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
              : "bg-white/[0.05] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
          }`}
        >
          Image
        </button>
      </div>

      <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
        {/* Pinned Favorites Section */}
        {favorites.length > 0 && !filterVision && !filterReasoning && !filterImage && (
          <div className="rounded-lg border border-[var(--kx-primary)]/20 bg-[var(--kx-primary)]/[0.04] p-1.5">
            <div className="mb-1 flex items-center gap-1.5 px-1.5 text-[11px] font-medium text-[var(--kx-primary)]">
              <Star size={11} className="fill-current" />
              <span>{locale === "en" ? "Pinned favorites" : "Избранные модели"}</span>
            </div>
            {favorites
              .filter((f) => !search.trim() || f.modelId.toLowerCase().includes(search.toLowerCase()))
              .map((fav) => {
                const prov = settings.providers.find((p) => p.id === fav.providerId);
                const selected = activeSelection?.providerId === fav.providerId && activeSelection?.modelId === fav.modelId;
                return (
                  <div
                    key={`fav:${fav.providerId}:${fav.modelId}`}
                    className={`flex items-center justify-between gap-1 rounded-md px-2 py-1 transition ${
                      selected ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "hover:bg-white/[0.06]"
                    }`}
                  >
                    <button
                      onClick={() => onSelectModel(fav.providerId, fav.modelId)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                    >
                      <span className="truncate font-mono text-[11.5px]">{fav.modelId}</span>
                      <span className="shrink-0 text-[10.5px] text-[var(--kx-text-muted)]">{prov?.name ?? fav.providerId}</span>
                    </button>
                    <button
                      onClick={() => onToggleFavorite(fav.providerId, fav.modelId)}
                      className="rounded p-1 text-[var(--kx-primary)] hover:bg-white/10"
                      title="Убрать из избранного"
                    >
                      <Star size={12} className="fill-current" />
                    </button>
                  </div>
                );
              })}
          </div>
        )}

        {/* All Providers */}
        {!onlyFavorites &&
          settings.providers.map((p) => {
            const list = modelsByProvider[p.id] ?? [];
            const filtered = list.filter((m) => {
              if (search.trim() && !m.id.toLowerCase().includes(search.toLowerCase())) return false;
              if (filterVision && !m.vision) return false;
              if (filterReasoning && !m.reasoning) return false;
              if (filterImage && !m.imageOutput) return false;
              return true;
            });
            return (
              <div key={p.id}>
                <div className="flex items-center justify-between px-1.5 py-0.5 text-[11px] font-medium text-[var(--kx-text-muted)]">
                  <span>{p.name}</span>
                  <button onClick={() => onLoadProvider(p.id)} className="text-[11px] text-[var(--kx-primary)] hover:underline">
                    {list.length ? "Обновить" : "Загрузить список"}
                  </button>
                </div>
                {filtered.map((m) => {
                  const starred = isFav(p.id, m.id);
                  const selected = activeSelection?.providerId === p.id && activeSelection?.modelId === m.id;
                  return (
                    <div
                      key={`${p.id}:${m.id}`}
                      className={`flex items-center justify-between gap-1 rounded-md px-2 py-1 transition ${
                        selected ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "hover:bg-white/[0.06]"
                      }`}
                    >
                      <button
                        onClick={() => onSelectModel(p.id, m.id)}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                      >
                        <span className="truncate font-mono text-[11.5px]">{m.id}</span>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--kx-text-muted)]">
                          {m.reasoning ? "R " : ""}
                          {m.vision ? "V " : ""}
                          {m.imageOutput ? "IMG" : ""}
                        </span>
                      </button>
                      <button
                        onClick={() => onToggleFavorite(p.id, m.id)}
                        className={`rounded p-1 transition hover:bg-white/10 ${
                          starred ? "text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]/45 hover:text-[var(--kx-primary)]"
                        }`}
                        title={starred ? "Убрать из избранного" : "В избранное"}
                      >
                        <Star size={12} className={starred ? "fill-current" : ""} />
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
      </div>
    </div>
  );
};
