import React from "react";
import { X } from "lucide-react";
import type { Attachment } from "@shared/types/entities";

interface Props {
  attachments: Attachment[];
  onRemove: (id: string) => void;
}

export const ComposerAttachments: React.FC<Props> = React.memo(({ attachments, onRemove }) => {
  if (attachments.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5 px-3 pt-2.5">
      {attachments.map((att) => (
        <div
          key={att.id}
          className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-black/35 px-2 py-1 text-xs"
        >
          {att.previewDataUrl && <img src={att.previewDataUrl} alt="" className="h-5 w-5 rounded object-cover" />}
          <span className="max-w-[150px] truncate font-mono text-[11px] text-zinc-200">{att.name}</span>
          <button
            type="button"
            onClick={() => onRemove(att.id)}
            className="text-zinc-500 transition hover:text-zinc-100"
            aria-label={`Remove ${att.name}`}
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
});
