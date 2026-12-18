import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  extractLocalTrackId,
  findActiveLyricIndex,
  isLocalTrack,
  type TrackLyricsResponse,
  type TrackSummary,
} from "@honey-starlight/shared";
import { RotateCcw, Sparkles } from "lucide-react";
import { localGetLyrics } from "../lib/localDesktop";
import { useAuth } from "../state/AuthContext";

interface SyncedLyricsPanelProps {
  track: TrackSummary;
  currentTimeSec: number;
  onSeekSec: (sec: number) => void;
}

type FontSize = "sm" | "md" | "lg";

const SIZE_CLASSES: Record<FontSize, { active: string; idle: string; sub: string }> = {
  sm: { active: "text-base font-bold", idle: "text-xs", sub: "text-[11px]" },
  md: { active: "text-lg font-bold", idle: "text-sm", sub: "text-xs" },
  lg: { active: "text-xl font-bold", idle: "text-base", sub: "text-sm" },
};

export const SyncedLyricsPanel: React.FC<SyncedLyricsPanelProps> = ({
  track,
  currentTimeSec,
  onSeekSec,
}) => {
  const { api } = useAuth();
  const [lyrics, setLyrics] = useState<TrackLyricsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [showTranslation, setShowTranslation] = useState(true);
  const [showRomaji, setShowRomaji] = useState(false);
  const [fontSize, setFontSize] = useState<FontSize>("md");
  const [localOffsetMs, setLocalOffsetMs] = useState(0);

  const listRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setLocalOffsetMs(0);
    if (!track.lyrics_supported) {
      setLyrics(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        if (isLocalTrack(track)) {
          const rec = await localGetLyrics(extractLocalTrackId(track.id));
          if (!cancelled) {
            setLyrics(
              rec
                ? {
                    track_id: track.id,
                    lyrics_supported: true,
                    has_lyrics: rec.lines.length > 0,
                    offset_ms: rec.offset_ms ?? 0,
                    has_translation: rec.lines.some((l) => Boolean(l.translation)),
                    has_romaji: rec.lines.some((l) => Boolean(l.romaji)),
                    source: rec.source,
                    lines: rec.lines,
                  }
                : null
            );
          }
        } else {
          const res = await api.get<TrackLyricsResponse>(`/api/v1/tracks/${track.id}/lyrics`);
          if (!cancelled) setLyrics(res);
        }
      } catch {
        if (!cancelled) setLyrics(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, track.id, track.lyrics_supported]);

  const totalOffsetMs = (lyrics?.offset_ms ?? 0) + localOffsetMs;
  const activeIdx = useMemo(
    () => findActiveLyricIndex(lyrics?.lines ?? [], currentTimeSec * 1000, totalOffsetMs),
    [lyrics?.lines, currentTimeSec, totalOffsetMs]
  );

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

  if (!track.lyrics_supported) {
    return (
      <div className="hs-glass flex h-[430px] flex-col items-center justify-center rounded-3xl p-8 text-center">
        <Sparkles size={26} className="mb-3 text-[var(--accent-honey)]" />
        <p className="text-base font-medium text-[var(--text-primary)]">现场 / 歌回版暂不提供歌词同步</p>
        <p className="mt-2 max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
          当前版本歌词系统仅面向 HACHI 原创曲（Original）与翻唱曲（Cover），愿你在深夜星光里静静听歌。
        </p>
        {track.notes && (
          <p className="mt-5 rounded-xl bg-[var(--bg-elevated)] px-4 py-2 text-xs text-[var(--text-secondary)]">
            备注：{track.notes}
          </p>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="hs-glass flex h-[430px] items-center justify-center rounded-3xl text-xs text-[var(--text-secondary)]">
        正在载入同步歌词...
      </div>
    );
  }

  if (!lyrics || !lyrics.has_lyrics || lyrics.lines.length === 0) {
    return (
      <div className="hs-glass flex h-[430px] flex-col items-center justify-center rounded-3xl p-8 text-center">
        <Sparkles size={24} className="mb-3 text-[var(--accent-honey)]/80" />
        <p className="text-base font-medium text-[var(--text-primary)]">暂无时间轴歌词</p>
        <p className="mt-2 max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
          {isLocalTrack(track)
            ? "可在「本地曲库与工作室 → 本地歌词工作室」中检索网易云/LRCLIB 或导入 .lrc 配词。"
            : "管理员在 Studio 歌词工作室配置并保存后，这里将自动呈现日文原文、中文译文与罗马音同步滚动歌词。"}
        </p>
      </div>
    );
  }

  const sz = SIZE_CLASSES[fontSize];

  return (
    <div className="hs-glass flex h-[430px] flex-col overflow-hidden rounded-3xl">
      <div
        ref={listRef}
        className="relative min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pt-20 pb-28 text-center"
      >
        {lyrics.lines.map((line, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={`${idx}-${line.time_ms}`}
              ref={isActive ? activeRef : null}
              type="button"
              onClick={() => onSeekSec(Math.max(0, (line.time_ms - totalOffsetMs) / 1000))}
              className={`block w-full rounded-2xl px-4 py-2 transition-all duration-300 ${
                isActive
                  ? "scale-[1.03] bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                  : "text-[var(--text-secondary)] opacity-70 hover:opacity-100"
              }`}
            >
              <p className={isActive ? sz.active : sz.idle}>{line.text}</p>
              {showRomaji && line.romaji && (
                <p className={`mt-1 opacity-75 ${sz.sub}`}>{line.romaji}</p>
              )}
              {showTranslation && line.translation && (
                <p className={`mt-1 ${isActive ? "opacity-95" : "opacity-80"} ${sz.sub}`}>
                  {line.translation}
                </p>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-4 py-2.5 text-[11px]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!lyrics.has_translation}
            onClick={() => setShowTranslation((v) => !v)}
            className={`rounded-lg px-2.5 py-1 font-medium transition disabled:opacity-35 ${
              showTranslation && lyrics.has_translation
                ? "bg-[var(--accent-honey)] text-[#120d05]"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            译文
          </button>
          <button
            type="button"
            disabled={!lyrics.has_romaji}
            onClick={() => setShowRomaji((v) => !v)}
            className={`rounded-lg px-2.5 py-1 font-medium transition disabled:opacity-35 ${
              showRomaji && lyrics.has_romaji
                ? "bg-[var(--accent-honey)] text-[#120d05]"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            罗马音
          </button>
        </div>

        <div className="flex items-center gap-1">
          {(["sm", "md", "lg"] as FontSize[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setFontSize(s)}
              className={`rounded px-2 py-0.5 uppercase ${
                fontSize === s
                  ? "bg-[var(--accent-honey-soft)] font-semibold text-[var(--accent-honey)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {s === "sm" ? "S" : s === "md" ? "M" : "L"}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 text-[var(--text-secondary)]">
          <button
            type="button"
            onClick={() => setLocalOffsetMs((v) => v - 500)}
            className="rounded bg-[var(--bg-elevated)] px-2 py-0.5 hover:text-[var(--text-primary)]"
            title="歌词提前 0.5 秒"
          >
            -0.5s
          </button>
          <button
            type="button"
            onClick={() => setLocalOffsetMs((v) => v + 500)}
            className="rounded bg-[var(--bg-elevated)] px-2 py-0.5 hover:text-[var(--text-primary)]"
            title="歌词延后 0.5 秒"
          >
            +0.5s
          </button>
          {localOffsetMs !== 0 && (
            <button
              type="button"
              onClick={() => setLocalOffsetMs(0)}
              className="flex items-center gap-0.5 rounded bg-[var(--accent-honey-soft)] px-2 py-0.5 text-[var(--accent-honey)]"
              title="复位本地歌词偏移"
            >
              <RotateCcw size={10} /> {(localOffsetMs / 1000).toFixed(1)}s
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
