import React, { useEffect } from "react";
import { X } from "lucide-react";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  maxHeightClass?: string;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxHeightClass = "max-h-[82vh]",
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className={`hs-fade-in safe-pb flex w-full max-w-lg flex-col rounded-t-[26px] border-t border-[var(--border-strong)] bg-[var(--bg-surface-solid)] shadow-2xl ${maxHeightClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pb-1 pt-2.5">
          <div className="h-1 w-10 rounded-full bg-[var(--border-strong)]" />
        </div>
        {(title || subtitle) && (
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 pb-3 pt-1">
            <div className="min-w-0 pr-3">
              {title && (
                <h3 className="truncate text-base font-semibold text-[var(--text-primary)]">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="truncate text-xs text-[var(--text-secondary)]">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              aria-label="关闭"
            >
              <X size={18} />
            </button>
          </div>
        )}
        <div className="overflow-y-auto px-4 py-3">{children}</div>
      </div>
    </div>
  );
};
