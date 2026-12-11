import React, { useState } from "react";
import { Bell, CloudDownload, CloudUpload, Download, Plus, Search, Trash2, Upload } from "lucide-react";
import type { MemoryTier } from "@shared/types/entities";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export const MemoryRemindersView: React.FC = () => {
  const memories = useWorkstationStore((s) => s.memories);
  const reminders = useWorkstationStore((s) => s.reminders);
  const refreshMemories = useWorkstationStore((s) => s.refreshMemories);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [tier, setTier] = useState<MemoryTier>("INSTANT");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<Array<{ id: string; score: number }> | null>(null);
  const [e2eeSecret, setE2eeSecret] = useState("");

  const [remText, setRemText] = useState("");
  const [remWhen, setRemWhen] = useState("");

  const addMemory = async () => {
    if (!title.trim() || !content.trim()) return;
    await window.kx3.memory.save(tier, title.trim(), content.trim());
    setTitle("");
    setContent("");
    await refreshMemories();
    showToast("Memory saved");
  };

  const runSearch = async () => {
    if (!searchQ.trim()) {
      setSearchResults(null);
      return;
    }
    const res = await window.kx3.memory.search(searchQ.trim(), 20);
    setSearchResults(res.map((r) => ({ id: r.item.id, score: r.score })));
  };

  const displayed = searchResults
    ? searchResults
        .map((r) => ({ item: memories.find((m) => m.id === r.id), score: r.score }))
        .filter((x): x is { item: NonNullable<typeof x.item>; score: number } => Boolean(x.item))
    : memories.map((item) => ({ item, score: null as number | null }));

  const addReminder = async () => {
    if (!remText.trim() || !remWhen) return;
    const ms = Date.parse(remWhen);
    if (!Number.isFinite(ms)) return;
    await window.kx3.memory.createReminder(remText.trim(), ms);
    setRemText("");
    setRemWhen("");
    await refreshMemories();
    showToast("Desktop reminder scheduled");
  };

  return (
    <section className="flex h-full flex-1 flex-col overflow-y-auto p-5 text-xs" style={{ background: "var(--kx-canvas)" }}>
      <div className="max-w-[1040px] space-y-5">
        {/* Header + Export / Import + E2EE Cloud Sync */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold">2-Tier Memory & Desktop Reminders</h1>
            <p className="text-[var(--kx-text-muted)]">Instant memories stay in prompt · Long-term memories use hybrid semantic vector search · Cross-compatible AES-256-GCM E2EE sync with Android</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => void window.kx3.memory.exportZip().then((r) => r.ok && showToast(`Exported to ${r.path}`))}
              className="flex items-center gap-1 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1.5 hover:bg-white/[0.08]"
            >
              <Download size={13} />
              <span>Export .ZIP</span>
            </button>
            <button
              onClick={() => void window.kx3.memory.importZipOrJson().then(async (r) => { await refreshMemories(); if (r.ok) showToast(`Imported ${r.count} memories`); })}
              className="flex items-center gap-1 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1.5 hover:bg-white/[0.08]"
            >
              <Upload size={13} />
              <span>Import .ZIP/JSON</span>
            </button>
          </div>
        </div>

        {/* E2EE Cloud Sync Bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-3">
          <input
            type="password"
            value={e2eeSecret}
            onChange={(e) => setE2eeSecret(e.target.value)}
            placeholder="AES-256-GCM E2EE sync passphrase (same as Android)…"
            className="min-w-[260px] flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 outline-none"
          />
          <button
            onClick={() => void window.kx3.memory.cloudSyncPush(e2eeSecret).then((r) => showToast(r.ok ? "Encrypted snapshot pushed to God Mode" : r.error ?? "Push failed"))}
            disabled={!e2eeSecret}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/40 px-3 py-1.5 text-[var(--kx-primary)] disabled:opacity-35"
          >
            <CloudUpload size={13} />
            <span>Push E2EE</span>
          </button>
          <button
            onClick={() => void window.kx3.memory.cloudSyncPull(e2eeSecret).then(async (r) => { await refreshMemories(); showToast(r.ok ? `Pulled ${r.count} memories` : r.error ?? "Pull failed"); })}
            disabled={!e2eeSecret}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.05] px-3 py-1.5 hover:bg-white/[0.1] disabled:opacity-35"
          >
            <CloudDownload size={13} />
            <span>Pull E2EE</span>
          </button>
        </div>

        {/* Add Memory + Search */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-3.5">
            <div className="mb-2 flex items-center justify-between font-semibold">
              <span>Add Memory</span>
              <div className="flex gap-1">
                {(["INSTANT", "LONG_TERM"] as const).map((tr) => (
                  <button
                    key={tr}
                    onClick={() => setTier(tr)}
                    className={`rounded px-2 py-0.5 text-[10.5px] ${tier === tr ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "bg-white/5 text-[var(--kx-text-muted)]"}`}
                  >
                    {tr === "INSTANT" ? "Instant" : "Long-term"}
                  </button>
                ))}
              </div>
            </div>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (e.g. Preferred stack)"
              className="mb-2 w-full rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 outline-none"
            />
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={2}
              placeholder="Fact about user, project, or preference…"
              className="mb-2 w-full rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 outline-none"
            />
            <button
              onClick={() => void addMemory()}
              className="flex items-center gap-1 rounded-lg px-3 py-1.5 font-medium"
              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
            >
              <Plus size={13} />
              <span>Save Memory</span>
            </button>
          </div>

          <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-3.5">
            <div className="mb-2 flex items-center gap-1.5 font-semibold">
              <Bell size={13} className="text-[var(--kx-tertiary)]" />
              <span>Desktop Reminders ({reminders.length})</span>
            </div>
            <div className="mb-2 flex gap-1.5">
              <input
                value={remText}
                onChange={(e) => setRemText(e.target.value)}
                placeholder="Reminder text…"
                className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1.5 outline-none"
              />
              <input
                type="datetime-local"
                value={remWhen}
                onChange={(e) => setRemWhen(e.target.value)}
                className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2 py-1.5 font-mono outline-none"
              />
              <button
                onClick={() => void addReminder()}
                className="rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/15"
              >
                <Plus size={13} />
              </button>
            </div>
            <div className="max-h-28 space-y-1 overflow-y-auto">
              {reminders.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded bg-black/35 px-2.5 py-1.5">
                  <div>
                    <div className="text-[var(--kx-text)]">{r.text}</div>
                    <div className="font-mono text-[10px] text-[var(--kx-text-muted)]">{new Date(r.triggerAt).toLocaleString()}</div>
                  </div>
                  <button
                    onClick={() => void window.kx3.memory.deleteReminder(r.id).then(refreshMemories)}
                    className="text-red-400/70 hover:text-red-300"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Search Bar + Memory List */}
        <div className="flex items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-lg border border-[var(--kx-hairline)] bg-black/35 px-3 py-1.5">
            <Search size={13} className="text-[var(--kx-text-muted)]" />
            <input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void runSearch()}
              placeholder="Semantic + keyword search across memories…"
              className="flex-1 bg-transparent outline-none"
            />
          </div>
          <button onClick={() => void runSearch()} className="rounded-lg border border-[var(--kx-hairline)] bg-white/[0.05] px-3 py-1.5 hover:bg-white/[0.1]">
            Search
          </button>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {displayed.map(({ item, score }) => (
            <div key={item.id} className="flex items-start justify-between gap-2 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] ${
                      item.tier === "INSTANT" ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "bg-white/10 text-[var(--kx-text-muted)]"
                    }`}
                  >
                    {item.tier}
                  </span>
                  <span className="truncate font-semibold text-[var(--kx-text)]">{item.title}</span>
                  {score !== null && <span className="font-mono text-[10px] text-emerald-400">{(score * 100).toFixed(0)}%</span>}
                </div>
                <p className="mt-1 text-[11.5px] text-[var(--kx-text-muted)]">{item.content}</p>
              </div>
              <button
                onClick={() => void window.kx3.memory.remove(item.id).then(refreshMemories)}
                className="shrink-0 rounded p-1 text-red-400/70 hover:bg-red-500/15 hover:text-red-300"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
