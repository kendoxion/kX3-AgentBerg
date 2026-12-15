import React, { useState } from "react";
import { Globe, Layers } from "lucide-react";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import { DevBrowserPane } from "./browser/DevBrowserPane";
import { ArtifactSandboxPane } from "./browser/ArtifactSandboxPane";

export const BrowserArtifactsTab: React.FC = () => {
  const artifacts = useWorkstationStore((s) => s.artifacts);
  const [subTab, setSubTab] = useState<"browser" | "artifacts">(artifacts.length > 0 ? "artifacts" : "browser");
  const [browserMounted, setBrowserMounted] = useState(subTab === "browser");

  const switchSubTab = (next: "browser" | "artifacts") => {
    if (next === "browser" && !browserMounted) setBrowserMounted(true);
    setSubTab(next);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] bg-[var(--kx-sidebar)] px-2.5 py-1.5 text-xs">
        <div className="flex items-center gap-1 rounded-md bg-black/35 p-0.5">
          <button
            type="button"
            onClick={() => switchSubTab("browser")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition ${
              subTab === "browser"
                ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
            }`}
          >
            <Globe size={12} />
            <span>Dev Browser</span>
          </button>
          <button
            type="button"
            onClick={() => switchSubTab("artifacts")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition ${
              subTab === "artifacts"
                ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
            }`}
          >
            <Layers size={12} />
            <span>3D & Artifacts ({artifacts.length})</span>
          </button>
        </div>
        <span className="font-mono text-[10px] text-[var(--kx-text-muted)]">
          {subTab === "browser" ? "VPN-routed · DNA Cloner" : "Offline Three.js Sandbox"}
        </span>
      </div>

      <div className="relative flex-1 overflow-hidden">
        {browserMounted && (
          <div className={subTab === "browser" ? "flex h-full flex-col" : "hidden"}>
            <DevBrowserPane />
          </div>
        )}
        {subTab === "artifacts" && (
          <div className="flex h-full flex-col">
            <ArtifactSandboxPane />
          </div>
        )}
      </div>
    </div>
  );
};
