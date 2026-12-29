import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { registerBackHandler } from "../lib/backHandler";
import { usePlayer } from "../state/PlayerContext";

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
}) => {
  const { currentTrack, fullscreenOpen } = usePlayer();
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

  // Keep BottomSheet strictly ABOVE the MiniPlayer + Bottom 4-Tab Nav (never covering them)
  // unless opened on top of FullscreenPlayer (which already hides the bottom dock).
  const dockOffsetPx = fullscreenOpen ? 0 : currentTrack ? 136 : 66;
  const zClass = fullscreenOpen ? "z-[100]" : "z-[25]";

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Do not hijack taps on the close button
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartYRef.current = e.clientY;
    setDragging(true);
    setDragDeltaY(0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    setDragDeltaY(Math.max(-220, dy));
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

    if (dy <= -40) {
      setExpanded(true);
    } else if (!expanded && dy >= 95) {
      onCloseRef.current();
    } else if (expanded && dy >= 145) {
      onCloseRef.current();
    } else if (expanded && dy >= 40) {
      setExpanded(false);
    }
  };

  // Compute live height / maxHeight so dragging up expands smoothly up to 92vh
  // while the bottom edge stays docked cleanly above MiniPlayer + Nav.
  const expandedHeightExpr = fullscreenOpen
    ? "92dvh"
    : `min(92dvh, calc(100dvh - env(safe-area-inset-top, 24px) - env(safe-area-inset-bottom, 0px) - ${dockOffsetPx + 14}px))`;
  const defaultMaxHeightExpr = fullscreenOpen
    ? "82dvh"
    : `calc(100dvh - env(safe-area-inset-top, 24px) - env(safe-area-inset-bottom, 0px) - ${dockOffsetPx + 72}px)`;

  const upwardPullPx = dragDeltaY < 0 ? Math.abs(dragDeltaY) : 0;
  const panelStyle: React.CSSProperties = {
    maxHeight: expanded ? expandedHeightExpr : upwardPullPx > 0 ? expandedHeightExpr : defaultMaxHeightExpr,
    height: expanded
      ? expandedHeightExpr
      : upwardPullPx > 12
        ? `min(${expandedHeightExpr}, calc(62dvh + ${upwardPullPx}px))`
        : undefined,
    transform: dragDeltaY > 0 ? `translateY(${dragDeltaY}px)` : undefined,
    transition: dragging ? "none" : "transform 180ms ease-out, height 200ms ease-out, max-height 200ms ease-out",
  };

  const backdropStyle: React.CSSProperties | undefined = fullscreenOpen
    ? undefined
    : { paddingBottom: `calc(env(safe-area-inset-bottom, 0px) + ${dockOffsetPx}px)` };

  const sheetNode = (
    <div
      className={`fixed inset-0 ${zClass} flex items-end justify-center bg-black/45 backdrop-blur-[2px]`}
      style={backdropStyle}
      onClick={onClose}
    >
      <div
        className={`hs-fade-in flex w-full max-w-lg flex-col border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] shadow-2xl ${
          fullscreenOpen ? "rounded-t-[26px] border-b-0" : "mx-2 rounded-[24px]"
        }`}
        style={panelStyle}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Interactive Drag Handle + Header Drag Zone */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => setExpanded((v) => !v)}
          className="touch-none select-none cursor-grab active:cursor-grabbing shrink-0"
          title="向上拖动展开，向下拖动收起或关闭"
        >
          <div className="flex justify-center pb-1.5 pt-3">
            <div className="h-1.5 w-12 rounded-full bg-[var(--border-strong)]" />
          </div>

          {(title || subtitle) && (
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 pb-3 pt-0.5">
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
        </div>

        <div
          className={`min-h-0 flex-1 overflow-y-auto px-4 pt-3 ${
            fullscreenOpen ? "pb-[calc(env(safe-area-inset-bottom,16px)+20px)]" : "pb-5"
          }`}
        >
          {children}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(sheetNode, document.body) : sheetNode;
};
