import React, { useEffect } from "react";
import { formatDuration } from "@honey-starlight/shared";
import { Pause, Play, RotateCcw, Sparkles } from "lucide-react";

interface LyricsAudioBarProps {
  audioRef: React.RefObject<HTMLAudioElement>;
  streamUrl: string | null;
  playing: boolean;
  currentTimeSec: number;
  durationSec: number;
  rate: number;
  tapMode: boolean;
  onTogglePlay: () => void;
  onRewind3s: () => void;
  onRateChange: (rate: number) => void;
  onSeekSec: (sec: number) => void;
  onToggleTapMode: () => void;
  onStampCurrentRow: () => void;
  onStepBackAndRewind?: () => void;
}

const RATES = [0.5, 0.75, 1, 1.25, 1.5];

export const LyricsAudioBar: React.FC<LyricsAudioBarProps> = ({
  audioRef,
  streamUrl,
  playing,
  currentTimeSec,
  durationSec,
  rate,
  tapMode,
  onTogglePlay,
  onRewind3s,
  onRateChange,
  onSeekSec,
  onToggleTapMode,
  onStampCurrentRow,
  onStepBackAndRewind,
}) => {
  useEffect(() => {
    if (!tapMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Space") {
        e.preventDefault();
        onStampCurrentRow();
      } else if (e.code === "Backspace" || e.code === "ArrowLeft") {
        e.preventDefault();
        onStepBackAndRewind?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tapMode, onStampCurrentRow, onStepBackAndRewind]);

  return (
    <div className="hs-glass flex flex-wrap items-center gap-3 rounded-2xl px-4 py-2.5 text-xs">
      <audio ref={audioRef} src={streamUrl ?? undefined} preload="metadata" />
      <button
        type="button"
        disabled={!streamUrl}
        onClick={onTogglePlay}
        className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-honey)] text-[#120d05] disabled:opacity-40"
        title="播放 / 暂停"
      >
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </button>
      <button
        type="button"
        disabled={!streamUrl}
        onClick={onRewind3s}
        className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
        title="快退 3 秒"
      >
        <RotateCcw size={12} /> -3s
      </button>

      <div className="flex min-w-[180px] flex-1 items-center gap-2">
        <span className="font-mono text-[11px] text-[var(--text-secondary)]">{formatDuration(currentTimeSec)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(1, durationSec)}
          step={0.05}
          value={Math.min(currentTimeSec, Math.max(1, durationSec))}
          onChange={(e) => onSeekSec(Number(e.target.value))}
          disabled={!streamUrl}
          className="h-1.5 flex-1 accent-[var(--accent-honey)]"
        />
        <span className="font-mono text-[11px] text-[var(--text-secondary)]">{formatDuration(durationSec)}</span>
      </div>

      <div className="flex items-center gap-1">
        {RATES.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => onRateChange(r)}
            className={`rounded px-1.5 py-0.5 text-[11px] ${
              rate === r
                ? "bg-[var(--accent-honey-soft)] font-semibold text-[var(--accent-honey)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {r}x
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={onToggleTapMode}
        className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-medium transition ${
          tapMode
            ? "border-[var(--accent-honey)] bg-[var(--accent-honey)] text-[#120d05]"
            : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
        title="开启后：按 Space 把当前时间打入选中行并下移，按 Backspace 回退上一行并倒带 1.5s 重打"
      >
        <Sparkles size={13} />
        {tapMode ? "打点中（Space 打点 / Backspace 退回）" : "开启空格打点"}
      </button>
    </div>
  );
};
