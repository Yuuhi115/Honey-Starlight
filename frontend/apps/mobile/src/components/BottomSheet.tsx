import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { registerBackHandler } from "../lib/backHandler";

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
  maxHeightClass = "max-h-[85vh]",
}) => {
  const [expanded, setExpanded] = useState(false);
  const [dragDeltaY, setDragDeltaY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStartYRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setExpanded(false);
      setDragDeltaY(0);
      setDragging(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    const unregisterBack = registerBackHandler(() => {
      onCloseRef.current();
      return true;
    });
    return () => {
      window.removeEventListener("keydown", onKey);
      unregisterBack();
    };
  }, [open]);

  if (!open) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartYRef.current = e.clientY;
    setDragging(true);
    setDragDeltaY(0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    // Allow upward pull slightly to feel responsive, and downward drag to dismiss/collapse
    setDragDeltaY(Math.max(-90, dy));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    dragStartYRef.current = null;
    setDragging(false);
    setDragDeltaY(0);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (dy <= -45) {
      setExpanded(true);
    } else if (dy >= 110) {
      onCloseRef.current();
    } else if (dy >= 45 && expanded) {
      setExpanded(false);
    }
  };

  const sheetNode = (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className={`hs-fade-in flex w-full max-w-lg flex-col rounded-t-[26px] border-t border-[var(--border-strong)] bg-[var(--bg-surface-solid)] shadow-2xl ${
          expanded ? "h-[92vh] max-h-[92vh]" : maxHeightClass
        }`}
        style={{
          transform: dragDeltaY > 0 ? `translateY(${dragDeltaY}px)` : undefined,
          transition: dragging ? "none" : "transform 180ms ease-out, height 180ms ease-out",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Interactive Drag Handle Area */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => setExpanded((v) => !v)}
          className="touch-none select-none cursor-grab active:cursor-grabbing flex flex-col items-center pb-2 pt-3"
          title="向上拖动展开，向下拖动收起或关闭"
        >
          <div className="h-1.5 w-12 rounded-full bg-[var(--border-strong)]" />
        </div>

        {(title || subtitle) && (
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5 pb-3 pt-0.5">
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

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,16px)+28px)]">
          {children}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(sheetNode, document.body) : sheetNode;
};
