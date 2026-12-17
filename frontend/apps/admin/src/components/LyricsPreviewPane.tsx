import React, { useEffect, useRef } from "react";
import { findActiveLyricIndex, formatLyricTime, type LyricLine } from "@honey-starlight/shared";

interface LyricsPreviewPaneProps {
  lines: LyricLine[];
  currentTimeMs: number;
  offsetMs: number;
  onSeekMs: (ms: number) => void;
}

export const LyricsPreviewPane: React.FC<LyricsPreviewPaneProps> = ({
  lines,
  currentTimeMs,
  offsetMs,
  onSeekMs,
}) => {
  const activeIdx = findActiveLyricIndex(lines, currentTimeMs, offsetMs);
  const listRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const container = listRef.current;
    const target = activeRef.current;
    if (!container || !target) return;
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const nextTop =
      container.scrollTop +
      (targetRect.top - containerRect.top) -
      container.clientHeight / 2 +
      targetRect.height / 2;
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    container.scrollTo({
      top: Math.max(0, Math.min(nextTop, maxScroll)),
      behavior: "smooth",
    });
  }, [activeIdx]);

  return (
    <div className="hs-glass flex h-full flex-col rounded-2xl p-4">
      <div className="mb-2 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
        <span className="text-xs font-semibold text-[var(--text-primary)]">实时同步预览（用户端效果）</span>
        <span className="font-mono text-[11px] text-[var(--accent-honey)]">
          {formatLyricTime(currentTimeMs)} {offsetMs !== 0 ? `(${offsetMs > 0 ? "+" : ""}${offsetMs}ms)` : ""}
        </span>
      </div>

      {lines.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-xs text-[var(--text-secondary)]">
          暂无歌词行，请先检索或添加
        </div>
      ) : (
        <div
          ref={listRef}
          className="relative min-h-0 flex-1 space-y-2.5 overflow-y-auto pt-10 pb-20 text-center"
        >
          {lines.map((line, idx) => {
            const active = idx === activeIdx;
            return (
              <button
                key={`${idx}-${line.time_ms}`}
                ref={active ? activeRef : null}
                type="button"
                onClick={() => onSeekMs(Math.max(0, line.time_ms - offsetMs))}
                className={`block w-full rounded-xl px-3 py-1.5 transition-all ${
                  active
                    ? "scale-[1.03] bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <p className={active ? "text-sm font-bold" : "text-xs"}>{line.text || "…"}</p>
                {line.romaji && (
                  <p className="mt-0.5 text-[10px] opacity-75">{line.romaji}</p>
                )}
                {line.translation && (
                  <p className="mt-0.5 text-[11px] opacity-90">{line.translation}</p>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
