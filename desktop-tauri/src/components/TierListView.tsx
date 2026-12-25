import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  ImagePlus,
  Plus,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  X,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import { ProviderFormatIcon, shortModelLabel } from "@/components/ProviderIcons";
import type { TierCard, TierListEntity, TierListPayload, TierRow } from "@/types";

const DEFAULT_TIERS: Array<{ id: string; label: string; color: string }> = [
  { id: "S", label: "S", color: "#ef4444" },
  { id: "A", label: "A", color: "#f97316" },
  { id: "B", label: "B", color: "#eab308" },
  { id: "C", label: "C", color: "#22c55e" },
  { id: "D", label: "D", color: "#38bdf8" },
  { id: "F", label: "F", color: "#a855f7" },
];

const TIER_COLORS = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#14b8a6",
  "#38bdf8",
  "#6366f1",
  "#a855f7",
  "#ec4899",
  "#64748b",
];

const CATEGORIES = ["Any", "AI Models", "Games", "Dota 2", "Movies", "Tech", "Food", "Custom"];

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function emptyPayload(): TierListPayload {
  return {
    tiers: DEFAULT_TIERS.map((t) => ({ ...t, items: [] })),
    unranked: [],
  };
}

function parsePayload(raw: string): TierListPayload {
  try {
    const parsed = JSON.parse(raw) as Partial<TierListPayload>;
    const tiers: TierRow[] =
      Array.isArray(parsed.tiers) && parsed.tiers.length > 0
        ? parsed.tiers.map((r, i) => ({
            id: r.id || `tier-${i}`,
            label: r.label || String(i + 1),
            color: r.color || TIER_COLORS[i % TIER_COLORS.length],
            items: Array.isArray(r.items) ? r.items : [],
          }))
        : DEFAULT_TIERS.map((t) => ({ ...t, items: [] }));
    const unranked: TierCard[] = Array.isArray(parsed.unranked) ? parsed.unranked : [];
    return { tiers, unranked };
  } catch {
    return emptyPayload();
  }
}

function dotaTemplatePayload(): TierListPayload {
  return {
    tiers: DEFAULT_TIERS.map((t) => ({ ...t, items: [] })),
    unranked: [
      { id: uid(), title: "Morphling", subtitle: "Carry · Agility", imageUrl: "/assets/heroes/avatar_morphling.jpg" },
      { id: uid(), title: "Invoker", subtitle: "Mid · Universal", imageUrl: "/assets/heroes/ic_launcher_invoker_fg.png" },
      { id: uid(), title: "Anti-Mage", subtitle: "Carry · Blink", imageUrl: "/assets/heroes/avatar_antimage.jpg" },
      { id: uid(), title: "Phantom Lancer", subtitle: "Carry · Illusions", imageUrl: "/assets/heroes/avatar_phantom_lancer.png" },
      { id: uid(), title: "Terrorblade", subtitle: "Carry · Meta", imageUrl: "/assets/heroes/avatar_terrorblade.png" },
      { id: uid(), title: "Tinker", subtitle: "Mid · Rearm", imageUrl: "/assets/heroes/avatar_tinker.png" },
      { id: uid(), title: "Blink Dagger", subtitle: "Item · 2250g", imageUrl: "/assets/heroes/item_blink_dagger.png" },
      { id: uid(), title: "Divine Rapier", subtitle: "Item · 5600g", imageUrl: "/assets/heroes/item_divine_rapier.png" },
      { id: uid(), title: "Ethereal Blade", subtitle: "Item · Magic", imageUrl: "/assets/heroes/item_ethereal_blade.png" },
      { id: uid(), title: "Eye of Skadi", subtitle: "Item · Stats", imageUrl: "/assets/heroes/item_eye_of_skadi.png" },
      { id: uid(), title: "Manta Style", subtitle: "Item · Dispel", imageUrl: "/assets/heroes/item_manta_style.png" },
    ],
  };
}

/**
 * Built-in Universal "Tier List Anything" Studio (v22.0.0)
 * Supports Drag-and-Drop, desktop image drop, Ctrl+V image paste, AI Model & Dota templates,
 * SQLite persistence, high-DPI PNG export, JSON export/import, and AI auto-ranking.
 */
export function TierListView() {
  const settings = useAppStore((s) => s.settings);
  const modelsByProvider = useAppStore((s) => s.modelsByProvider);
  const tierLists = useAppStore((s) => s.tierLists);
  const refreshTierLists = useAppStore((s) => s.refreshTierLists);
  const saveTierList = useAppStore((s) => s.saveTierList);
  const deleteTierList = useAppStore((s) => s.deleteTierList);
  const createNewThread = useAppStore((s) => s.createNewThread);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const setMainView = useAppStore((s) => s.setMainView);
  const pushToast = useAppStore((s) => s.pushToast);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [title, setTitle] = useState("My Tier List");
  const [category, setCategory] = useState("Any");
  const [payload, setPayload] = useState<TierListPayload>(() => emptyPayload());

  // New card quick-add form
  const [cardTitle, setCardTitle] = useState("");
  const [cardSub, setCardSub] = useState("");
  const [cardImgUrl, setCardImgUrl] = useState("");
  const [cardModelId, setCardModelId] = useState("");

  // Drag state
  const [dragInfo, setDragInfo] = useState<{ cardId: string; fromZone: string } | null>(null);
  const [dropHover, setDropHover] = useState<string | null>(null);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const fileImportRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void refreshTierLists();
  }, [refreshTierLists]);

  useEffect(() => {
    if (!activeId && tierLists.length > 0) {
      selectExisting(tierLists[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tierLists]);

  const selectExisting = (item: TierListEntity) => {
    setActiveId(item.id);
    setTitle(item.title);
    setCategory(item.category);
    setPayload(parsePayload(item.dataJson));
  };

  const persist = async (
    nextTitle: string,
    nextCategory: string,
    nextPayload: TierListPayload,
    explicitId?: string | null,
  ) => {
    const saved = await saveTierList({
      id: explicitId !== undefined ? explicitId : activeId,
      title: nextTitle.trim() || "Untitled Tier List",
      category: nextCategory,
      dataJson: JSON.stringify(nextPayload),
    });
    if (saved) setActiveId(saved.id);
  };

  const updatePayloadAndSave = (updater: (prev: TierListPayload) => TierListPayload) => {
    const next = updater(structuredClone(payload));
    setPayload(next);
    void persist(title, category, next);
  };

  const buildModelsTemplate = (): TierListPayload => {
    const cards: TierCard[] = [];
    const seen = new Set<string>();
    const providers = settings?.providers ?? [];
    for (const p of providers) {
      const list = modelsByProvider[p.id] ?? [];
      const fallback = p.defaultModel ? [{ id: p.defaultModel, name: shortModelLabel(p.defaultModel) }] : [];
      for (const m of list.length > 0 ? list.slice(0, 6) : fallback) {
        if (seen.has(m.id)) continue;
        seen.add(m.id);
        cards.push({
          id: uid(),
          title: m.name || shortModelLabel(m.id),
          subtitle: p.name,
          iconModelId: m.id,
          badge: p.name,
        });
      }
    }
    if (cards.length === 0) {
      for (const id of ["gpt-6.3-astra", "claude-opus-5-5", "gemini-4-carbon", "deepseek-v4", "grok-4", "qwen3-coder"]) {
        cards.push({ id: uid(), title: shortModelLabel(id), iconModelId: id });
      }
    }
    return {
      tiers: DEFAULT_TIERS.map((t) => ({ ...t, items: [] })),
      unranked: cards,
    };
  };

  const createFromTemplate = async (kind: "empty" | "models" | "dota") => {
    const tTitle =
      kind === "models"
        ? "AI Models Tier List"
        : kind === "dota"
          ? "Dota 2 Heroes & Items"
          : `Tier List #${tierLists.length + 1}`;
    const tCat = kind === "models" ? "AI Models" : kind === "dota" ? "Dota 2" : "Any";
    const nextPayload =
      kind === "models" ? buildModelsTemplate() : kind === "dota" ? dotaTemplatePayload() : emptyPayload();
    setTitle(tTitle);
    setCategory(tCat);
    setPayload(nextPayload);
    await persist(tTitle, tCat, nextPayload, null);
    pushToast("Tier list created", tTitle, "success");
  };

  const addManualCard = () => {
    if (!cardTitle.trim() && !cardModelId.trim() && !cardImgUrl.trim()) return;
    const item: TierCard = {
      id: uid(),
      title: cardTitle.trim() || (cardModelId ? shortModelLabel(cardModelId) : "Item"),
      subtitle: cardSub.trim() || undefined,
      imageUrl: cardImgUrl.trim() || undefined,
      iconModelId: cardModelId.trim() || undefined,
    };
    updatePayloadAndSave((prev) => {
      prev.unranked.push(item);
      return prev;
    });
    setCardTitle("");
    setCardSub("");
    setCardImgUrl("");
    setCardModelId("");
  };

  const pickDiskImages = async () => {
    try {
      const picked = await tauriBridge.tierLists.pickImages();
      if (picked.length === 0) return;
      updatePayloadAndSave((prev) => {
        for (const img of picked) {
          prev.unranked.push({
            id: uid(),
            title: img.name,
            imageUrl: img.dataUrl,
          });
        }
        return prev;
      });
      pushToast("Images added", `${picked.length} card(s) added to Unranked`, "success");
    } catch (e) {
      pushToast("Image import failed", String(e), "error");
    }
  };

  // Support Ctrl+V pasting screenshots/images anywhere inside Tier List Studio
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === "string") {
              updatePayloadAndSave((prev) => {
                prev.unranked.push({
                  id: uid(),
                  title: `Image ${prev.unranked.length + 1}`,
                  imageUrl: reader.result as string,
                });
                return prev;
              });
              pushToast("Image pasted", "Added card from clipboard", "success");
            }
          };
          reader.readAsDataURL(blob);
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, title, category, activeId]);

  const moveCard = (cardId: string, targetZone: string, beforeCardId?: string) => {
    updatePayloadAndSave((prev) => {
      let found: TierCard | null = null;
      const uIdx = prev.unranked.findIndex((c) => c.id === cardId);
      if (uIdx >= 0) {
        found = prev.unranked.splice(uIdx, 1)[0];
      } else {
        for (const row of prev.tiers) {
          const idx = row.items.findIndex((c) => c.id === cardId);
          if (idx >= 0) {
            found = row.items.splice(idx, 1)[0];
            break;
          }
        }
      }
      if (!found) return prev;
      const destList =
        targetZone === "unranked"
          ? prev.unranked
          : prev.tiers.find((r) => r.id === targetZone)?.items ?? prev.unranked;
      if (beforeCardId) {
        const at = destList.findIndex((c) => c.id === beforeCardId);
        if (at >= 0) {
          destList.splice(at, 0, found);
          return prev;
        }
      }
      destList.push(found);
      return prev;
    });
  };

  const removeCard = (cardId: string) => {
    updatePayloadAndSave((prev) => {
      prev.unranked = prev.unranked.filter((c) => c.id !== cardId);
      for (const row of prev.tiers) {
        row.items = row.items.filter((c) => c.id !== cardId);
      }
      return prev;
    });
  };

  const handleDesktopFileDrop = (e: React.DragEvent, targetZone: string) => {
    e.preventDefault();
    setDropHover(null);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      Array.from(e.dataTransfer.files)
        .filter((f) => f.type.startsWith("image/"))
        .slice(0, 20)
        .forEach((file) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result !== "string") return;
            const cleanName = file.name.replace(/\.[^.]+$/, "").replace(/[_-]/g, " ");
            const card: TierCard = { id: uid(), title: cleanName, imageUrl: reader.result };
            updatePayloadAndSave((prev) => {
              const dest =
                targetZone === "unranked"
                  ? prev.unranked
                  : prev.tiers.find((r) => r.id === targetZone)?.items ?? prev.unranked;
              dest.push(card);
              return prev;
            });
          };
          reader.readAsDataURL(file);
        });
      return;
    }
    if (dragInfo) {
      moveCard(dragInfo.cardId, targetZone);
      setDragInfo(null);
    }
  };

  const exportPng = async () => {
    const scale = 2;
    const width = 1120;
    const headerH = 68;
    const rowPad = 12;
    const cardW = 104;
    const cardH = 88;
    const labelW = 104;
    const colsPerRow = Math.floor((width - labelW - 36) / (cardW + 8));

    const rowHeights = payload.tiers.map((r) => {
      const lines = Math.max(1, Math.ceil(r.items.length / Math.max(1, colsPerRow)));
      return Math.max(106, lines * (cardH + 8) + rowPad * 2);
    });
    const totalH = headerH + rowHeights.reduce((a, b) => a + b + 8, 0) + 28;

    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = totalH * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale, scale);

    ctx.fillStyle = "#070d18";
    ctx.fillRect(0, 0, width, totalH);

    ctx.fillStyle = "#e0f2fe";
    ctx.font = "700 22px Inter, Segoe UI, sans-serif";
    ctx.fillText(title, 20, 38);
    ctx.fillStyle = "#7dd3fc";
    ctx.font = "500 12px monospace";
    ctx.fillText(`KX3 Code Tier List · ${category}`, 20, 56);

    const loadImg = (src: string) =>
      new Promise<HTMLImageElement | null>((resolve) => {
        const im = new Image();
        im.crossOrigin = "anonymous";
        im.onload = () => resolve(im);
        im.onerror = () => resolve(null);
        im.src = src;
      });

    let y = headerH;
    for (let ri = 0; ri < payload.tiers.length; ri++) {
      const row = payload.tiers[ri];
      const rh = rowHeights[ri];

      ctx.fillStyle = "#0c1627";
      ctx.fillRect(16, y, width - 32, rh);
      ctx.strokeStyle = "rgba(56,189,248,0.18)";
      ctx.strokeRect(16, y, width - 32, rh);

      ctx.fillStyle = row.color;
      ctx.fillRect(16, y, labelW, rh);
      ctx.fillStyle = "#050a14";
      ctx.font = "800 26px Inter, Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(row.label.slice(0, 8), 16 + labelW / 2, y + rh / 2);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";

      for (let ci = 0; ci < row.items.length; ci++) {
        const card = row.items[ci];
        const col = ci % colsPerRow;
        const line = Math.floor(ci / colsPerRow);
        const cx = 16 + labelW + 10 + col * (cardW + 8);
        const cy = y + rowPad + line * (cardH + 8);

        ctx.fillStyle = "#112039";
        ctx.fillRect(cx, cy, cardW, cardH);
        ctx.strokeStyle = "rgba(255,255,255,0.14)";
        ctx.strokeRect(cx, cy, cardW, cardH);

        if (card.imageUrl) {
          const im = await loadImg(card.imageUrl);
          if (im) {
            ctx.drawImage(im, cx + 2, cy + 2, cardW - 4, cardH - 22);
          }
        }
        ctx.fillStyle = "rgba(5,10,20,0.85)";
        ctx.fillRect(cx, cy + cardH - 20, cardW, 20);
        ctx.fillStyle = "#f1f5f9";
        ctx.font = "600 11px Inter, Segoe UI, sans-serif";
        ctx.fillText(card.title.slice(0, 14), cx + 5, cy + cardH - 6);
      }

      y += rh + 8;
    }

    const dataUrl = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "tier-list"}.png`;
    a.click();
    pushToast("Exported PNG", "High-DPI Tier List downloaded", "success");
  };

  const exportJson = () => {
    const blob = new Blob(
      [JSON.stringify({ title, category, ...payload }, null, 2)],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "tier-list"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importJsonFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as {
          title?: string;
          category?: string;
          tiers?: TierRow[];
          unranked?: TierCard[];
        };
        const t = parsed.title || file.name.replace(/\.json$/i, "");
        const c = parsed.category || "Any";
        const p = parsePayload(JSON.stringify({ tiers: parsed.tiers, unranked: parsed.unranked }));
        setTitle(t);
        setCategory(c);
        setPayload(p);
        void persist(t, c, p, null);
        pushToast("Imported JSON", t, "success");
      } catch {
        pushToast("Invalid JSON", "Could not parse tier list file", "error");
      }
    };
    reader.readAsText(file);
  };

  const askAiToRank = async () => {
    const allItems = [
      ...payload.unranked.map((c) => c.title),
      ...payload.tiers.flatMap((r) => r.items.map((c) => c.title)),
    ];
    await createNewThread();
    setMainView("chat");
    const prompt =
      allItems.length > 0
        ? `Rank these items for my Tier List "${title}" (${category}) into tiers S, A, B, C, D, F with concise reasoning, and call the \`tier_list_save\` tool to update Tier List id="${activeId ?? ""}" directly:\n${allItems.map((x) => `- ${x}`).join("\n")}`
        : `Build an insightful Tier List titled "${title}" (category: ${category}) with S, A, B, C, D, F tiers and save it using the \`tier_list_save\` tool.`;
    await sendMessage(prompt);
  };

  const allTierIds = useMemo(() => payload.tiers.map((t) => ({ id: t.id, label: t.label, color: t.color })), [payload.tiers]);

  const renderCard = (card: TierCard, zoneId: string) => (
    <div
      key={card.id}
      draggable
      onDragStart={() => setDragInfo({ cardId: card.id, fromZone: zoneId })}
      onDragEnd={() => {
        setDragInfo(null);
        setDropHover(null);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (dragInfo && dragInfo.cardId !== card.id) {
          moveCard(dragInfo.cardId, zoneId, card.id);
          setDragInfo(null);
        }
      }}
      className="group relative flex h-[90px] w-[110px] shrink-0 cursor-grab flex-col overflow-hidden rounded-xl border border-white/[0.12] bg-[#0e1a2e] shadow-md transition-transform hover:-translate-y-0.5 active:cursor-grabbing"
    >
      <button
        type="button"
        onClick={() => removeCard(card.id)}
        title="Remove card"
        className="absolute right-1 top-1 z-20 flex h-4 w-4 items-center justify-center rounded-full bg-black/80 text-white/80 opacity-0 transition-opacity hover:bg-red-500 hover:text-white group-hover:opacity-100"
      >
        <X className="h-2.5 w-2.5" />
      </button>

      {card.imageUrl ? (
        <div className="relative h-[64px] w-full overflow-hidden bg-black/40">
          <img src={card.imageUrl} alt={card.title} className="h-full w-full object-cover" />
        </div>
      ) : (
        <div className="flex h-[64px] w-full flex-col items-center justify-center gap-1 bg-gradient-to-b from-sky-500/15 to-transparent px-1.5">
          {card.iconModelId ? (
            <ProviderFormatIcon modelId={card.iconModelId} className="h-6 w-6" />
          ) : (
            <Trophy className="h-5 w-5 text-primary/75" />
          )}
          {card.subtitle && (
            <span className="max-w-full truncate text-[9.5px] text-muted-foreground">
              {card.subtitle}
            </span>
          )}
        </div>
      )}

      <div className="flex flex-1 items-center justify-center bg-black/45 px-1.5 text-center">
        <span className="truncate text-[10.5px] font-medium text-foreground">{card.title}</span>
      </div>

      {/* Hover quick-rank chips (click without drag!) */}
      <div className="absolute inset-x-0 bottom-0 z-10 flex flex-wrap justify-center gap-0.5 bg-[#050b16]/95 p-1 opacity-0 transition-opacity group-hover:opacity-100">
        {allTierIds.slice(0, 6).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              moveCard(card.id, t.id);
            }}
            style={{ backgroundColor: t.color }}
            className="rounded px-1 py-0.5 text-[9px] font-bold text-black hover:brightness-110"
          >
            {t.label.slice(0, 2)}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Top Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-card/60 px-5 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-primary/35 bg-primary/15 text-primary">
            <Trophy className="h-4 w-4" />
          </div>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => void persist(title, category, payload)}
            className="h-8 w-56 rounded-lg border border-transparent bg-transparent px-2 text-[15px] font-semibold text-foreground outline-none hover:border-white/[0.1] focus:border-primary focus:bg-black/30"
          />
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              void persist(title, e.target.value, payload);
            }}
            className="h-8 rounded-lg border border-white/[0.1] bg-[#0b1322] px-2 text-[11.5px] text-foreground outline-none"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {tierLists.length > 0 && (
            <select
              value={activeId ?? ""}
              onChange={(e) => {
                const picked = tierLists.find((x) => x.id === e.target.value);
                if (picked) selectExisting(picked);
              }}
              className="h-8 max-w-[200px] rounded-lg border border-white/[0.1] bg-[#0b1322] px-2 text-[11.5px] text-muted-foreground outline-none"
            >
              {tierLists.map((tl) => (
                <option key={tl.id} value={tl.id}>
                  {tl.title} ({tl.category})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void createFromTemplate("empty")}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-[11.5px] text-foreground hover:bg-white/[0.09]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
          <button
            type="button"
            onClick={() => void createFromTemplate("models")}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2.5 text-[11.5px] text-sky-200 hover:bg-sky-500/20"
          >
            <span>AI Models</span>
          </button>
          <button
            type="button"
            onClick={() => void createFromTemplate("dota")}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2.5 text-[11.5px] text-cyan-200 hover:bg-cyan-500/20"
          >
            <span>Dota 2</span>
          </button>
          <button
            type="button"
            onClick={() => void askAiToRank()}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-[11.5px] font-semibold text-white hover:opacity-90"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Ask AI</span>
          </button>
          <button
            type="button"
            onClick={() => void exportPng()}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-[11.5px] text-foreground hover:bg-white/[0.09]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>PNG</span>
          </button>
          <button
            type="button"
            onClick={exportJson}
            title="Export JSON"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 text-[11.5px] text-muted-foreground hover:text-foreground"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>JSON</span>
          </button>
          <button
            type="button"
            onClick={() => fileImportRef.current?.click()}
            title="Import JSON"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 text-[11.5px] text-muted-foreground hover:text-foreground"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>
          <input
            ref={fileImportRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importJsonFile(f);
              e.target.value = "";
            }}
          />
          {activeId && (
            <button
              type="button"
              onClick={async () => {
                await deleteTierList(activeId);
                setActiveId(null);
                setPayload(emptyPayload());
                setTitle("My Tier List");
              }}
              title="Delete tier list"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Scrollable Tier Board */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-3">
        {/* Tier Rows */}
        <div className="space-y-2">
          {payload.tiers.map((row, rowIdx) => (
            <div
              key={row.id}
              onDragOver={(e) => {
                e.preventDefault();
                setDropHover(row.id);
              }}
              onDragLeave={() => setDropHover((cur) => (cur === row.id ? null : cur))}
              onDrop={(e) => handleDesktopFileDrop(e, row.id)}
              className={`flex min-h-[106px] overflow-hidden rounded-xl border transition-colors ${
                dropHover === row.id
                  ? "border-primary bg-primary/[0.08]"
                  : "border-white/[0.09] bg-card/75"
              }`}
            >
              {/* Tier Label Block */}
              <div
                style={{ backgroundColor: row.color }}
                className="flex w-[96px] shrink-0 flex-col items-center justify-center p-2 text-center text-[#050a14]"
              >
                {editingRowId === row.id ? (
                  <div className="w-full space-y-1">
                    <input
                      autoFocus
                      value={row.label}
                      onChange={(e) =>
                        updatePayloadAndSave((prev) => {
                          prev.tiers[rowIdx].label = e.target.value;
                          return prev;
                        })
                      }
                      onBlur={() => setEditingRowId(null)}
                      onKeyDown={(e) => e.key === "Enter" && setEditingRowId(null)}
                      className="w-full rounded bg-black/25 px-1 py-0.5 text-center text-[14px] font-bold text-white outline-none"
                    />
                    <div className="flex flex-wrap justify-center gap-1">
                      {TIER_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            updatePayloadAndSave((prev) => {
                              prev.tiers[rowIdx].color = c;
                              return prev;
                            });
                          }}
                          style={{ backgroundColor: c }}
                          className="h-3 w-3 rounded-full border border-black/40"
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingRowId(row.id)}
                    title="Click to rename tier or change color"
                    className="w-full break-words text-[22px] font-black tracking-tight hover:opacity-80"
                  >
                    {row.label}
                  </button>
                )}
              </div>

              {/* Cards Area */}
              <div className="flex min-h-[106px] min-w-0 flex-1 flex-wrap items-center gap-2 p-2">
                {row.items.length === 0 ? (
                  <span className="px-2 text-[11.5px] text-muted-foreground/45">
                    Drop cards or images here…
                  </span>
                ) : (
                  row.items.map((card) => renderCard(card, row.id))
                )}
              </div>

              {/* Row Controls */}
              <div className="flex w-9 shrink-0 flex-col items-center justify-center gap-1 border-l border-white/[0.06] bg-black/20 p-1">
                <button
                  type="button"
                  disabled={rowIdx === 0}
                  onClick={() =>
                    updatePayloadAndSave((prev) => {
                      const [m] = prev.tiers.splice(rowIdx, 1);
                      prev.tiers.splice(rowIdx - 1, 0, m);
                      return prev;
                    })
                  }
                  className="rounded p-1 text-muted-foreground hover:bg-white/[0.08] hover:text-foreground disabled:opacity-25"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={rowIdx === payload.tiers.length - 1}
                  onClick={() =>
                    updatePayloadAndSave((prev) => {
                      const [m] = prev.tiers.splice(rowIdx, 1);
                      prev.tiers.splice(rowIdx + 1, 0, m);
                      return prev;
                    })
                  }
                  className="rounded p-1 text-muted-foreground hover:bg-white/[0.08] hover:text-foreground disabled:opacity-25"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={payload.tiers.length <= 1}
                  onClick={() =>
                    updatePayloadAndSave((prev) => {
                      const [removed] = prev.tiers.splice(rowIdx, 1);
                      prev.unranked.push(...removed.items);
                      return prev;
                    })
                  }
                  title="Delete row (returns cards to Unranked)"
                  className="rounded p-1 text-muted-foreground hover:bg-red-500/20 hover:text-red-400 disabled:opacity-25"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            updatePayloadAndSave((prev) => {
              prev.tiers.push({
                id: uid(),
                label: `T${prev.tiers.length + 1}`,
                color: TIER_COLORS[prev.tiers.length % TIER_COLORS.length],
                items: [],
              });
              return prev;
            })
          }
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-white/[0.16] px-3 text-[12px] text-muted-foreground hover:border-primary hover:text-foreground"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Tier Row</span>
        </button>

        {/* Quick Add Card & Image Import Bar */}
        <div className="rounded-xl border border-white/[0.09] bg-card/85 p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold text-foreground">
              Add Anything to Pool ({payload.unranked.length} unranked)
            </span>
            <span className="text-[11px] text-muted-foreground">
              Tip: Drag local image files onto any row, or press <kbd className="rounded bg-white/[0.08] px-1">Ctrl+V</kbd> to paste a screenshot
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              value={cardTitle}
              onChange={(e) => setCardTitle(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addManualCard()}
              placeholder="Card title (e.g. Elden Ring, Rust, Pizza)…"
              className="h-8 min-w-[180px] flex-1 rounded-lg border border-white/[0.11] bg-[#08101e] px-2.5 text-[12px] text-foreground outline-none focus:border-primary"
            />
            <input
              value={cardSub}
              onChange={(e) => setCardSub(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addManualCard()}
              placeholder="Subtitle / note (optional)"
              className="h-8 w-40 rounded-lg border border-white/[0.11] bg-[#08101e] px-2.5 text-[12px] text-foreground outline-none focus:border-primary"
            />
            <input
              value={cardModelId}
              onChange={(e) => setCardModelId(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addManualCard()}
              placeholder="Auto icon (model/vendor, e.g. kimi, claude)"
              className="h-8 w-56 rounded-lg border border-white/[0.11] bg-[#08101e] px-2.5 font-mono text-[11.5px] text-foreground outline-none focus:border-primary"
            />
            <input
              value={cardImgUrl}
              onChange={(e) => setCardImgUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addManualCard()}
              placeholder="Image URL (optional)"
              className="h-8 w-44 rounded-lg border border-white/[0.11] bg-[#08101e] px-2.5 text-[11.5px] text-foreground outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={addManualCard}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-[12px] font-semibold text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
            <button
              type="button"
              onClick={() => void pickDiskImages()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 text-[12px] text-foreground hover:bg-white/[0.1]"
            >
              <ImagePlus className="h-3.5 w-3.5 text-primary" />
              <span>Upload Images</span>
            </button>
          </div>

          {/* Unranked Pool */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDropHover("unranked");
            }}
            onDragLeave={() => setDropHover((cur) => (cur === "unranked" ? null : cur))}
            onDrop={(e) => handleDesktopFileDrop(e, "unranked")}
            className={`mt-3 flex min-h-[112px] flex-wrap items-center gap-2 rounded-xl border p-2.5 transition-colors ${
              dropHover === "unranked"
                ? "border-primary bg-primary/[0.08]"
                : "border-white/[0.08] bg-black/25"
            }`}
          >
            {payload.unranked.length === 0 ? (
              <div className="w-full py-4 text-center text-[12px] text-muted-foreground/70">
                Unranked pool is empty — add text cards, upload photos, paste images (Ctrl+V), or click <strong>AI Models</strong> / <strong>Dota 2</strong> above.
              </div>
            ) : (
              payload.unranked.map((card) => renderCard(card, "unranked"))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
