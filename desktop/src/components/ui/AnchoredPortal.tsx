import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface AnchoredPortalProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  fallbackAnchorRef?: React.RefObject<HTMLElement | null>;
  align?: "left" | "center" | "right";
  gap?: number;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Renders a floating popover in document.body via React Portal, anchored directly above
 * `anchorRef` with automatic viewport clamping so parent overflow-hidden or backdrop-filter
 * contexts can NEVER clip or displace the popover.
 */
export const AnchoredPortal: React.FC<AnchoredPortalProps> = ({
  open,
  anchorRef,
  fallbackAnchorRef,
  align = "center",
  gap = 8,
  onClose,
  children,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; bottom: number; ready: boolean }>({
    left: 16,
    bottom: 72,
    ready: false,
  });

  useLayoutEffect(() => {
    if (!open) return;

    const update = () => {
      const anchor = anchorRef.current ?? fallbackAnchorRef?.current ?? null;
      const panel = panelRef.current;
      if (!panel) return;

      const pRect = panel.getBoundingClientRect();
      const pad = 12;

      if (!anchor) {
        setCoords({
          left: Math.max(pad, Math.round((window.innerWidth - pRect.width) / 2)),
          bottom: 84,
          ready: true,
        });
        return;
      }

      const aRect = anchor.getBoundingClientRect();

      let left = aRect.left;
      if (align === "center") {
        left = aRect.left + aRect.width / 2 - pRect.width / 2;
      } else if (align === "right") {
        left = aRect.right - pRect.width;
      }

      left = Math.max(pad, Math.min(window.innerWidth - pRect.width - pad, left));
      const bottom = Math.max(pad, window.innerHeight - aRect.top + gap);

      setCoords({ left: Math.round(left), bottom: Math.round(bottom), ready: true });
    };

    update();
    const ro = new ResizeObserver(update);
    if (panelRef.current) ro.observe(panelRef.current);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, anchorRef, fallbackAnchorRef, align, gap]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      if (fallbackAnchorRef?.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onClose();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, anchorRef, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      ref={panelRef}
      style={{
        position: "fixed",
        left: coords.left,
        bottom: coords.bottom,
        zIndex: 9999,
        maxHeight: "calc(100vh - 84px)",
        opacity: coords.ready ? 1 : 0,
        transform: coords.ready ? "translateY(0) scale(1)" : "translateY(6px) scale(0.975)",
        transformOrigin: "bottom center",
        transition: "opacity 130ms cubic-bezier(0.22, 1, 0.36, 1), transform 145ms cubic-bezier(0.22, 1, 0.36, 1)",
        willChange: "transform, opacity",
      }}
    >
      {children}
    </div>,
    document.body,
  );
};
