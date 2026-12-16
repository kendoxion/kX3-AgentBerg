import React, { useEffect, useRef } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

/**
 * Floating Liquid Glass In-Chat Search bar (Ctrl+F), inspired by Aether's FindInChatBar.
 */
export const FindInChatBar: React.FC<{
  query: string;
  matchCount: number;
  activeMatchIndex: number;
  locale: string;
  onChangeQuery: (q: string) => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}> = ({ query, matchCount, activeMatchIndex, locale, onChangeQuery, onNext, onPrev, onClose }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isRu = locale !== "en";

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <div className="kx-glass-surface absolute right-6 top-3 z-30 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs">
      <Search size={13} className="shrink-0 text-pink-300" />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => onChangeQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (e.shiftKey) onPrev();
            else onNext();
          }
        }}
        placeholder={isRu ? "Поиск в чате…" : "Find in chat…"}
        className="w-44 bg-transparent text-[12px] text-zinc-100 outline-none placeholder:text-zinc-500"
      />
      <span className="min-w-[44px] text-right font-mono text-[10.5px] text-zinc-400">
        {query.trim() ? (matchCount > 0 ? `${activeMatchIndex + 1}/${matchCount}` : "0/0") : ""}
      </span>
      <button
        type="button"
        disabled={matchCount === 0}
        onClick={onPrev}
        className="kx-glass-icon h-6 w-6 rounded-full disabled:opacity-35"
        title="Shift+Enter"
      >
        <ChevronUp size={12} />
      </button>
      <button
        type="button"
        disabled={matchCount === 0}
        onClick={onNext}
        className="kx-glass-icon h-6 w-6 rounded-full disabled:opacity-35"
        title="Enter"
      >
        <ChevronDown size={12} />
      </button>
      <button
        type="button"
        onClick={onClose}
        className="kx-glass-icon h-6 w-6 rounded-full"
        title="Esc"
      >
        <X size={12} />
      </button>
    </div>
  );
};
