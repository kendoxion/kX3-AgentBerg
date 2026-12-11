import React from "react";
import { X } from "lucide-react";
import { DOTA_TIERS, evaluateProfile, totalXpForLevel } from "@shared/domain/profileProgress";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export const DotaProfileModal: React.FC = () => {
  const open = useWorkstationStore((s) => s.dotaProfileOpen);
  const setOpen = useWorkstationStore((s) => s.setDotaProfileOpen);
  const settings = useWorkstationStore((s) => s.settings);

  if (!open || !settings) return null;
  const status = evaluateProfile(settings.profile.totalRequests, settings.profile.totalXp);
  const isRu = settings.ui.locale !== "en";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs" onClick={() => setOpen(false)}>
      <div
        className="w-full max-w-[540px] rounded-xl border border-[var(--kx-hairline)] p-5 shadow-2xl"
        style={{ background: "var(--kx-surface)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src={`./assets/heroes/${status.tier.iconFile}`} alt="" className="h-10 w-10 object-contain" />
            <div>
              <h2 className="font-tactical text-base tracking-wide" style={{ color: status.tier.accentHex }}>
                {isRu ? status.tier.nameRu : status.tier.nameEn} · Lv. {status.level}
              </h2>
              <p className="font-mono text-xs text-[var(--kx-text-muted)]">
                {status.totalXp.toLocaleString()} XP · {status.totalRequests} requests (+500 XP / prompt)
              </p>
            </div>
          </div>
          <button onClick={() => setOpen(false)} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10">
            <X size={16} />
          </button>
        </div>

        <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full"
            style={{
              width: `${Math.round(status.progressFraction * 100)}%`,
              background: `linear-gradient(90deg, ${status.tier.accentHex}, ${status.tier.secondaryHex})`,
            }}
          />
        </div>

        <div className="space-y-2">
          {DOTA_TIERS.map((tier) => {
            const reqXp = totalXpForLevel(tier.minLevel);
            const reached = status.level >= tier.minLevel;
            const current = status.tier.id === tier.id;
            return (
              <div
                key={tier.id}
                className="flex items-center justify-between rounded-lg border px-3 py-2"
                style={{
                  borderColor: current ? tier.accentHex : "var(--kx-hairline)",
                  background: current ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.015)",
                  opacity: reached ? 1 : 0.6,
                }}
              >
                <div className="flex items-center gap-2.5">
                  <img src={`./assets/heroes/${tier.iconFile}`} alt="" className="h-7 w-7 object-contain" />
                  <div>
                    <div className="text-xs font-semibold" style={{ color: tier.accentHex }}>
                      {isRu ? tier.nameRu : tier.nameEn}
                    </div>
                    <div className="font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                      Lv. {tier.minLevel}
                      {tier.maxLevel > tier.minLevel ? `–${tier.maxLevel}` : " (MAX)"}
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] text-[var(--kx-text-muted)]">
                  <div>{reqXp.toLocaleString()} XP</div>
                  <div className="text-[10px] opacity-70">{Math.ceil(reqXp / 500)} req</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
