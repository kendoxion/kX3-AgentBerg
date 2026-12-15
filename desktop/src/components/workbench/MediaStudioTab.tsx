import React, { useEffect, useState } from "react";
import { Film, FolderOpen, Image as ImageIcon, Loader2, Paperclip, RefreshCw, Sparkles, Video, X } from "lucide-react";
import { useWorkstationStore } from "@/store/useWorkstationStore";

type BackendOption = "auto" | "openai" | "gemini" | "openrouter" | "flux_rest" | "a1111" | "comfyui" | "runway_rest";
type AspectOption = "1:1" | "16:9" | "9:16" | "4:3" | "3:4";

interface MediaEntry {
  id: string;
  kind: "image" | "video";
  prompt: string;
  backend: string;
  model: string;
  localPath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  aspectRatio?: string;
  seed?: number;
  dataUrl?: string;
}

export const MediaStudioTab: React.FC = () => {
  const folders = useWorkstationStore((s) => s.folders);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const activeWorkspace = folders.find((f) => f.id === activeFolderId)?.workspacePath ?? null;
  const addDraftAttachments = useWorkstationStore((s) => s.addDraftAttachments);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [mode, setMode] = useState<"image" | "video">("image");
  const [backend, setBackend] = useState<BackendOption>("auto");
  const [model, setModel] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [prompt, setPrompt] = useState("");
  const [negativePrompt, setNegativePrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<AspectOption>("16:9");
  const [durationSec, setDurationSec] = useState(5);
  const [seedInput, setSeedInput] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [videoProgress, setVideoProgress] = useState<{ pct: number; message: string } | null>(null);
  const [gallery, setGallery] = useState<MediaEntry[]>([]);
  const [lightbox, setLightbox] = useState<MediaEntry | null>(null);

  const refreshGallery = async () => {
    try {
      const items = await window.kx3.media.listGenerated(activeWorkspace);
      setGallery(items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshGallery();
  }, [activeWorkspace]);

  useEffect(() => {
    const unsub = window.kx3.media.onVideoProgress((p) => {
      if (p.status === "done" || p.status === "error") {
        setVideoProgress(null);
      } else {
        setVideoProgress({ pct: p.progressPct, message: p.message });
      }
    });
    return () => unsub();
  }, []);

  const runGeneration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || generating) return;
    setGenerating(true);
    try {
      const parsedSeed = seedInput.trim() ? Number.parseInt(seedInput.trim(), 10) : undefined;
      if (mode === "image") {
        const res = await window.kx3.media.generateImage({
          prompt: prompt.trim(),
          negativePrompt: negativePrompt.trim() || undefined,
          backend,
          model: model.trim() || undefined,
          aspectRatio,
          seed: Number.isFinite(parsedSeed) ? parsedSeed : undefined,
          localEndpoint: endpoint.trim() || undefined,
          workspaceDir: activeWorkspace,
        });
        if (!res.ok || !res.entry) {
          showToast(res.error || "Image generation failed");
        } else {
          showToast(`Saved image: ${res.entry.fileName}`);
          setGallery((prev) => [res.entry!, ...prev]);
        }
      } else {
        const res = await window.kx3.media.generateVideo({
          prompt: prompt.trim(),
          negativePrompt: negativePrompt.trim() || undefined,
          backend: backend === "auto" ? "gemini" : backend,
          model: model.trim() || undefined,
          aspectRatio,
          durationSec,
          seed: Number.isFinite(parsedSeed) ? parsedSeed : undefined,
          localEndpoint: endpoint.trim() || undefined,
          workspaceDir: activeWorkspace,
        });
        if (!res.ok || !res.entry) {
          showToast(res.error || "Video generation failed");
        } else {
          showToast(`Saved video: ${res.entry.fileName}`);
          setGallery((prev) => [res.entry!, ...prev]);
        }
      }
    } finally {
      setGenerating(false);
      setVideoProgress(null);
    }
  };

  const attachToChat = (item: MediaEntry) => {
    addDraftAttachments([
      {
        id: `med_${item.id}`,
        name: item.fileName,
        mimeType: item.mimeType,
        sizeBytes: item.sizeBytes,
        localPath: item.localPath,
        previewDataUrl: item.dataUrl,
      },
    ]);
    showToast(`Attached ${item.fileName} to Composer`);
  };

  const toFileUrl = (p: string) => `file:///${p.replace(/\\/g, "/").replace(/^\/+/, "")}`;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--kx-canvas)] text-xs">
      {/* Mode Switcher */}
      <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] bg-[var(--kx-sidebar)] px-3 py-2">
        <div className="flex items-center gap-1 rounded-md bg-black/35 p-0.5">
          <button
            type="button"
            onClick={() => setMode("image")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition ${
              mode === "image"
                ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
            }`}
          >
            <ImageIcon size={12} />
            <span>Image Gen</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("video")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition ${
              mode === "video"
                ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
            }`}
          >
            <Film size={12} />
            <span>Video Gen</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void refreshGallery()}
          className="rounded border border-[var(--kx-hairline)] p-1 text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
          title="Refresh workspace gallery"
        >
          <RefreshCw size={12} />
        </button>
      </div>

      {/* Prompt & Controls Form */}
      <form onSubmit={(e) => void runGeneration(e)} className="space-y-2 border-b border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] p-3">
        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            mode === "image"
              ? "Describe lighting, camera, materials, composition…"
              : "Describe cinematic camera movement, scene lighting, subject motion…"
          }
          className="w-full resize-none rounded-lg border border-[var(--kx-hairline)] bg-[var(--kx-surface)] p-2.5 text-[12px] text-[var(--kx-text)] outline-none placeholder:text-[var(--kx-text-muted)] focus:border-[var(--kx-primary)]/50"
        />

        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={backend}
            onChange={(e) => setBackend(e.target.value as BackendOption)}
            className="rounded-md border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 text-[11px] text-[var(--kx-text)]"
          >
            <option value="auto">Auto (Active Provider)</option>
            <option value="openai">OpenAI Images</option>
            <option value="gemini">Google Imagen / Veo</option>
            <option value="openrouter">OpenRouter Flux</option>
            <option value="flux_rest">Flux / fal.ai REST</option>
            <option value="a1111">Local A1111 / Forge (:7860)</option>
            <option value="comfyui">Local ComfyUI (:8188)</option>
            <option value="runway_rest">Runway / Kling / Luma REST</option>
          </select>

          <div className="flex items-center gap-1">
            {(["1:1", "16:9", "9:16", "4:3"] as AspectOption[]).map((ar) => (
              <button
                key={ar}
                type="button"
                onClick={() => setAspectRatio(ar)}
                className={`flex-1 rounded border py-1 font-mono text-[10px] transition ${
                  aspectRatio === ar
                    ? "border-[var(--kx-primary)]/50 bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                    : "border-[var(--kx-hairline)] bg-black/30 text-[var(--kx-text-muted)]"
                }`}
              >
                {ar}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-[10.5px] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
          >
            {showAdvanced ? "Hide" : "Model / Endpoint / Seed / Negative"}
          </button>

          <button
            type="submit"
            disabled={generating || !prompt.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--kx-primary)] px-3 py-1.5 text-[11px] font-semibold text-black transition hover:brightness-110 disabled:opacity-40"
          >
            {generating ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
            <span>{generating ? (mode === "video" ? "Rendering…" : "Generating…") : mode === "video" ? "Generate Video" : "Generate Image"}</span>
          </button>
        </div>

        {showAdvanced && (
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={mode === "video" ? "Model (e.g. veo-2.0-generate-001)" : "Model (e.g. gpt-image-1 / flux)"}
              className="rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[10.5px] text-[var(--kx-text)]"
            />
            <input
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              placeholder="Endpoint (e.g. http://127.0.0.1:7860)"
              className="rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[10.5px] text-[var(--kx-text)]"
            />
            <input
              value={negativePrompt}
              onChange={(e) => setNegativePrompt(e.target.value)}
              placeholder="Negative prompt…"
              className="rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 text-[10.5px] text-[var(--kx-text)]"
            />
            <div className="flex items-center gap-1.5">
              <input
                value={seedInput}
                onChange={(e) => setSeedInput(e.target.value)}
                placeholder="Seed (-1 random)"
                className="w-full rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[10.5px] text-[var(--kx-text)]"
              />
              {mode === "video" && (
                <input
                  type="number"
                  min={2}
                  max={15}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value) || 5)}
                  className="w-16 rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[10.5px] text-[var(--kx-text)]"
                  title="Duration seconds"
                />
              )}
            </div>
          </div>
        )}

        {videoProgress && (
          <div className="space-y-1 pt-1">
            <div className="flex justify-between text-[10px] text-[var(--kx-text-muted)]">
              <span>{videoProgress.message}</span>
              <span className="font-mono">{videoProgress.pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-[var(--kx-primary)] transition-all duration-300"
                style={{ width: `${Math.max(4, videoProgress.pct)}%` }}
              />
            </div>
          </div>
        )}
      </form>

      {/* Workspace Gallery */}
      <div className="flex-1 overflow-y-auto p-3">
        {gallery.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-[var(--kx-text-muted)]">
            <Video size={24} className="mb-2 opacity-35" />
            <p className="font-medium text-[var(--kx-text)]">No generated media yet</p>
            <p className="mt-1 max-w-[240px] text-[11px] opacity-75">
              Generate images or video via cloud APIs or local uncensored A1111/ComfyUI. Outputs save into <code>generated/</code>.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {gallery.map((item) => (
              <div
                key={item.id}
                className="group flex flex-col overflow-hidden rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface)]"
              >
                <div
                  onClick={() => setLightbox(item)}
                  className="relative aspect-video w-full cursor-pointer overflow-hidden bg-black/60"
                >
                  {item.kind === "image" && item.dataUrl ? (
                    <img src={item.dataUrl} alt={item.prompt} className="h-full w-full object-cover transition group-hover:scale-[1.02]" />
                  ) : item.kind === "video" ? (
                    <video src={toFileUrl(item.localPath)} muted loop playsInline className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center font-mono text-[10px] text-[var(--kx-text-muted)]">
                      {item.fileName}
                    </div>
                  )}
                  <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] uppercase text-white/90">
                    {item.kind} · {item.backend}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                  <span className="truncate text-[10.5px] text-[var(--kx-text-muted)]" title={item.prompt}>
                    {item.prompt}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => attachToChat(item)}
                      className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]"
                      title="Attach to Chat Composer"
                    >
                      <Paperclip size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void window.kx3.window.showInFolder(item.localPath)}
                      className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]"
                      title="Show in Explorer"
                    >
                      <FolderOpen size={11} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Lightbox Modal */}
      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--kx-hairline)] bg-[#0C0C0F] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] px-4 py-2.5">
              <div className="truncate text-xs font-medium text-[var(--kx-text)]">{lightbox.prompt}</div>
              <button onClick={() => setLightbox(null)} className="ml-3 rounded p-1 text-[var(--kx-text-muted)] hover:text-white">
                <X size={14} />
              </button>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-black p-3">
              {lightbox.kind === "image" && lightbox.dataUrl ? (
                <img src={lightbox.dataUrl} alt={lightbox.prompt} className="max-h-[65vh] rounded-lg object-contain" />
              ) : (
                <video src={toFileUrl(lightbox.localPath)} controls loop autoPlay className="max-h-[65vh] rounded-lg" />
              )}
            </div>
            <div className="flex items-center justify-between border-t border-[var(--kx-hairline)] px-4 py-2 text-[11px] text-[var(--kx-text-muted)]">
              <span className="font-mono">
                {lightbox.backend} / {lightbox.model} · {(lightbox.sizeBytes / 1024).toFixed(1)} KB
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => attachToChat(lightbox)}
                  className="rounded border border-[var(--kx-hairline)] px-2.5 py-1 text-[var(--kx-text)] hover:bg-white/[0.06]"
                >
                  Attach to Chat
                </button>
                <button
                  onClick={() => void window.kx3.window.showInFolder(lightbox.localPath)}
                  className="rounded border border-[var(--kx-hairline)] px-2.5 py-1 text-[var(--kx-text)] hover:bg-white/[0.06]"
                >
                  Open in Explorer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
