import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatLyricTime, type LyricLine } from "@honey-starlight/shared";
import {
  Check,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Undo2,
  X,
} from "lucide-react";
import { registerBackHandler } from "../lib/backHandler";
import {
  isTauriMobile,
  nativeGetAudioState,
  nativeSetKeepScreenOn,
} from "../lib/mobileBridge";

interface MobileTapSyncOverlayProps {
  open: boolean;
  trackTitle: string;
  lines: LyricLine[];
  isPlaying: boolean;
  currentTimeSec: number;
  speed: number;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onSetSpeed: (speed: number) => void;
  onChangeLines: (next: LyricLine[]) => void;
  onClose: () => void;
}

const SPEEDS = [0.75, 1, 1.25];

export const MobileTapSyncOverlay: React.FC<MobileTapSyncOverlayProps> = ({
  open,
  trackTitle,
  lines,
  isPlaying,
  currentTimeSec,
  speed,
  onTogglePlay,
  onSeek,
  onSetSpeed,
  onChangeLines,
  onClose,
}) => {
  const [cursor, setCursor] = useState(0);
  const [compensateLatency, setCompensateLatency] = useState(true);
  const [history, setHistory] = useState<Array<{ idx: number; prevMs: number }>>([]);
  const [lastStampedMs, setLastStampedMs] = useState<number | null>(null);
  const activeItemRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    void nativeSetKeepScreenOn(true);
    const unregisterBack = registerBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      void nativeSetKeepScreenOn(false);
      unregisterBack();
    };
  }, [onClose, open]);

  useEffect(() => {
    if (!open) return;
    const el = activeItemRef.current;
    const box = listRef.current;
    if (!el || !box) return;
    const top = el.offsetTop - box.clientHeight * 0.35 + el.clientHeight / 2;
    box.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [cursor, open]);

  if (!open) return null;

  const safeCursor = Math.max(0, Math.min(cursor, Math.max(0, lines.length - 1)));
  const currentLine = lines[safeCursor];

  const handleStampPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    if (lines.length === 0) return;

    const targetIdx = safeCursor;
    const fallbackMs = Math.round(currentTimeSec * 1000);
    const offset = compensateLatency ? -120 : 0;

    const applyStamp = (rawMs: number) => {
      const stamped = Math.max(0, Math.round(rawMs + offset));
      setLastStampedMs(stamped);
      setHistory((prev) => [...prev.slice(-30), { idx: targetIdx, prevMs: lines[targetIdx].time_ms }]);
      const next = lines.map((l, i) => (i === targetIdx ? { ...l, time_ms: stamped } : l));
      onChangeLines(next);
      if (targetIdx + 1 < lines.length) {
        setCursor(targetIdx + 1);
      }
    };

    if (isTauriMobile()) {
      void nativeGetAudioState()
        .then((snap) => applyStamp(snap.positionMs))
        .catch(() => applyStamp(fallbackMs));
    } else {
      applyStamp(fallbackMs);
    }
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    const next = lines.map((l, i) => (i === last.idx ? { ...l, time_ms: last.prevMs } : l));
    onChangeLines(next);
    setCursor(last.idx);
  };

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(speed);
    onSetSpeed(SPEEDS[(idx + 1) % SPEEDS.length]);
  };

  const overlay = (
    <div className="fixed inset-0 z-[110] flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Bar */}
      <div className="safe-pt flex items-center justify-between border-b border-[var(--border-subtle)] px-4 pb-3">
        <button
          type="button"
          onClick={onClose}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-elevated)]"
          aria-label="关闭打点台"
        >
          <X size={20} />
        </button>
        <div className="min-w-0 flex-1 px-3 text-center">
          <p className="truncate text-sm font-bold">{trackTitle}</p>
          <p className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            第 {safeCursor + 1}/{lines.length} 句 · {formatLyricTime(currentTimeSec * 1000)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-10 items-center gap-1 rounded-full bg-[var(--accent-honey)] px-3.5 text-xs font-semibold text-white"
        >
          <Check size={15} /> 完成
        </button>
      </div>

      {/* Scrollable Lyric Lines */}
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
        <div className="space-y-2.5 pb-16 pt-6">
          {lines.map((line, idx) => {
            const isCur = idx === safeCursor;
            const isDone = idx < safeCursor;
            return (
              <button
                key={idx}
                ref={isCur ? activeItemRef : null}
                type="button"
                onClick={() => setCursor(idx)}
                className={`block w-full rounded-2xl border p-3.5 text-left transition ${
                  isCur
                    ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)] shadow-sm"
                    : isDone
                      ? "border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 opacity-65"
                      : "border-transparent bg-[var(--bg-elevated)]/60 opacity-85"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="tabular-nums font-mono font-semibold text-[var(--accent-honey)]">
                    [{formatLyricTime(line.time_ms)}]
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {isCur ? "当前待打点" : `#${idx + 1}`}
                  </span>
                </div>
                <p className={`mt-1 ${isCur ? "text-base font-bold" : "text-sm font-medium"}`}>
                  {line.text}
                </p>
                {line.translation && (
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{line.translation}</p>
                )}
                {line.romaji && (
                  <p className="mt-0.5 text-[11px] italic text-[var(--text-secondary)] opacity-75">
                    {line.romaji}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Ergonomic Thumb Deck */}
      <div className="safe-pb space-y-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 pb-5 pt-3">
        {/* Mini Transport + Reaction Compensation */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSeek(Math.max(0, currentTimeSec - 3))}
              className="flex h-10 items-center gap-1 rounded-xl bg-[var(--bg-elevated)] px-2.5 text-xs font-medium"
            >
              <RotateCcw size={14} /> -3s
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="flex h-10 w-12 items-center justify-center rounded-xl bg-[var(--accent-honey)] text-white"
            >
              {isPlaying ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <button
              type="button"
              onClick={() => onSeek(currentTimeSec + 3)}
              className="flex h-10 items-center gap-1 rounded-xl bg-[var(--bg-elevated)] px-2.5 text-xs font-medium"
            >
              +3s <RotateCw size={14} />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={cycleSpeed}
              className="tabular-nums h-10 rounded-xl bg-[var(--bg-elevated)] px-2.5 text-xs font-semibold"
            >
              {speed}x
            </button>
            <button
              type="button"
              disabled={history.length === 0}
              onClick={handleUndo}
              className="flex h-10 items-center gap-1 rounded-xl bg-[var(--bg-elevated)] px-2.5 text-xs font-medium disabled:opacity-40"
            >
              <Undo2 size={14} /> 撤回
            </button>
          </div>
        </div>

        <label className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
          <span className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={compensateLatency}
              onChange={(e) => setCompensateLatency(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent-honey)]"
            />
            人耳反应提前补偿（-120ms）· 屏幕已常亮
          </span>
          {lastStampedMs !== null && (
            <span className="tabular-nums font-mono text-[var(--accent-honey)]">
              上次 {formatLyricTime(lastStampedMs)}
            </span>
          )}
        </label>

        {/* Huge Zero-Delay Thumb Stamp Button */}
        <button
          type="button"
          onPointerDown={handleStampPointerDown}
          className="touch-none select-none flex min-h-[108px] w-full flex-col items-center justify-center rounded-[26px] bg-gradient-to-br from-[#f5b041] to-[#d48817] px-4 text-white shadow-lg active:scale-[0.98]"
        >
          <span className="text-lg font-extrabold tracking-wide">按下打点 · 下一句</span>
          <span className="mt-1 line-clamp-1 max-w-full text-xs opacity-90">
            {currentLine ? `当前：${currentLine.text}` : "暂无歌词行"}
          </span>
        </button>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(overlay, document.body) : overlay;
};
