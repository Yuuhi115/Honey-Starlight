import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  extractLocalTrackId,
  findActiveLyricIndex,
  LOCAL_TRACK_PREFIX,
  type TrackLyricsResponse,
} from "@honey-starlight/shared";
import { Minus, Plus, RotateCcw, Sparkles } from "lucide-react";
import { floatingLyricsPushLyrics } from "../lib/floatingLyricsBridge";
import { localGetLyrics } from "../lib/lyricsBridge";
import { useAuth } from "../state/AuthContext";
import { useSettings, type LyricFontSize } from "../state/SettingsContext";

interface MobileLyricsViewProps {
  trackId: string;
  currentTimeSec: number;
  onSeek: (sec: number) => void;
  onOpenLyricsStudio?: () => void;
}

const FONT_CLASS: Record<LyricFontSize, { main: string; sub: string }> = {
  sm: { main: "text-base", sub: "text-xs" },
  md: { main: "text-lg", sub: "text-sm" },
  lg: { main: "text-xl", sub: "text-base" },
};

export const MobileLyricsView: React.FC<MobileLyricsViewProps> = ({
  trackId,
  currentTimeSec,
  onSeek,
  onOpenLyricsStudio,
}) => {
  const { api } = useAuth();
  const { settings, updateSettings } = useSettings();
  const [lyrics, setLyrics] = useState<TrackLyricsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [localOffsetMs, setLocalOffsetMs] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const isLocal = trackId.startsWith(LOCAL_TRACK_PREFIX);

  useEffect(() => {
    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ trackId?: string }>).detail;
      if (!detail?.trackId || detail.trackId === trackId) {
        setReloadTick((v) => v + 1);
      }
    };
    window.addEventListener("hs-local-lyrics-updated", onUpdated);
    return () => window.removeEventListener("hs-local-lyrics-updated", onUpdated);
  }, [trackId]);

  useEffect(() => {
    let alive = true;
    setLocalOffsetMs(0);
    setLoading(true);
    if (isLocal) {
      const rawId = extractLocalTrackId(trackId);
      void localGetLyrics(rawId)
        .then((rec) => {
          if (!alive) return;
          if (!rec || rec.lines.length === 0) {
            setLyrics(null);
            return;
          }
          setLyrics({
            track_id: trackId,
            lyrics_supported: true,
            has_lyrics: true,
            has_translation: rec.lines.some((l) => Boolean(l.translation?.trim())),
            has_romaji: rec.lines.some((l) => Boolean(l.romaji?.trim())),
            offset_ms: rec.offset_ms || 0,
            source: rec.source || "manual",
            updated_at: rec.updated_at || null,
            lines: rec.lines,
          });
        })
        .catch(() => {
          if (alive) setLyrics(null);
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
      return () => {
        alive = false;
      };
    }
    void api
      .get<TrackLyricsResponse>(`/api/v1/tracks/${trackId}/lyrics`)
      .then((res) => {
        if (alive) setLyrics(res);
      })
      .catch(() => {
        if (alive) setLyrics(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, isLocal, reloadTick, trackId]);

  const effectiveMs = Math.round(currentTimeSec * 1000) + (lyrics?.offset_ms ?? 0) + localOffsetMs;

  useEffect(() => {
    if (!lyrics || !lyrics.has_lyrics) return;
    void floatingLyricsPushLyrics({
      trackId,
      offsetMs: lyrics.offset_ms ?? 0,
      localOffsetMs,
      lines: lyrics.lines,
    });
  }, [localOffsetMs, lyrics, trackId]);

  const activeIndex = useMemo(() => {
    if (!lyrics?.lines?.length) return -1;
    return findActiveLyricIndex(lyrics.lines, effectiveMs);
  }, [lyrics, effectiveMs]);

  useEffect(() => {
    if (activeIndex < 0) return;
    const el = lineRefs.current[activeIndex];
    const box = containerRef.current;
    if (!el || !box) return;
    // Scroll container directly instead of scrollIntoView to avoid lifting fixed parent overlay
    const targetTop = el.offsetTop - box.clientHeight * 0.36 + el.clientHeight / 2;
    box.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
  }, [activeIndex]);

  const fontCfg = FONT_CLASS[settings.lyricFontSize];

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center text-xs text-[var(--text-secondary)]">
        正在加载同步歌词...
      </div>
    );
  }

  if (!lyrics || !lyrics.has_lyrics || lyrics.lines.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="text-sm font-medium text-[var(--text-primary)]">
          {isLocal ? "本机曲目暂未配词" : "暂无同步歌词"}
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          {isLocal
            ? "可在手机歌词工作室搜索网易云/LRCLIB、导入 .lrc 或用 BYOK AI 听歌生成三轨并拇指打点 ♪"
            : "管理员在 Studio 配词后将自动同步到这里；沉浸聆听 HACHI 的声音吧 ♪"}
        </p>
        {isLocal && onOpenLyricsStudio && (
          <button
            type="button"
            onClick={onOpenLyricsStudio}
            className="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--accent-honey)] px-5 text-xs font-semibold text-white shadow-sm"
          >
            <Sparkles size={14} /> 去歌词工作室配词
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={containerRef}
        className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto px-4 py-12"
      >
        <div className="space-y-5 pb-36 pt-16">
          {lyrics.lines.map((line, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={`${line.time_ms}-${idx}`}
                ref={(node) => {
                  lineRefs.current[idx] = node;
                }}
                type="button"
                onClick={() => onSeek(Math.max(0, (line.time_ms - (lyrics.offset_ms ?? 0)) / 1000))}
                className={`block w-full text-center transition-all duration-300 ${
                  isActive
                    ? "scale-[1.02] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] opacity-60"
                }`}
              >
                <p className={`${fontCfg.main} font-semibold leading-snug`}>{line.text}</p>
                {settings.showTranslation && line.translation && (
                  <p className={`mt-1 ${fontCfg.sub} leading-snug opacity-85`}>{line.translation}</p>
                )}
                {settings.showRomaji && line.romaji && (
                  <p className="mt-0.5 text-xs italic opacity-70">{line.romaji}</p>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact mobile lyric controls */}
      <div className="flex flex-wrap items-center justify-center gap-2 border-t border-[var(--border-subtle)] px-3 py-2.5 text-xs">
        {lyrics.has_translation && (
          <button
            type="button"
            onClick={() => updateSettings({ showTranslation: !settings.showTranslation })}
            className={`min-h-[34px] rounded-full px-3 font-medium ${
              settings.showTranslation
                ? "bg-[var(--accent-honey)] text-white"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            译
          </button>
        )}
        {lyrics.has_romaji && (
          <button
            type="button"
            onClick={() => updateSettings({ showRomaji: !settings.showRomaji })}
            className={`min-h-[34px] rounded-full px-3 font-medium ${
              settings.showRomaji
                ? "bg-[var(--accent-honey)] text-white"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            音
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            const next: LyricFontSize =
              settings.lyricFontSize === "sm" ? "md" : settings.lyricFontSize === "md" ? "lg" : "sm";
            updateSettings({ lyricFontSize: next });
          }}
          className="min-h-[34px] rounded-full bg-[var(--bg-elevated)] px-3 text-[var(--text-primary)]"
        >
          字号 {settings.lyricFontSize.toUpperCase()}
        </button>
        <div className="flex items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2 py-1">
          <button
            type="button"
            onClick={() => setLocalOffsetMs((v) => v - 500)}
            className="flex h-6 w-6 items-center justify-center rounded-full"
            aria-label="提前 0.5 秒"
          >
            <Minus size={13} />
          </button>
          <span className="tabular-nums min-w-[44px] text-center text-[11px] text-[var(--text-secondary)]">
            {localOffsetMs === 0 ? "0.0s" : `${localOffsetMs > 0 ? "+" : ""}${(localOffsetMs / 1000).toFixed(1)}s`}
          </span>
          <button
            type="button"
            onClick={() => setLocalOffsetMs((v) => v + 500)}
            className="flex h-6 w-6 items-center justify-center rounded-full"
            aria-label="延后 0.5 秒"
          >
            <Plus size={13} />
          </button>
          {localOffsetMs !== 0 && (
            <button
              type="button"
              onClick={() => setLocalOffsetMs(0)}
              className="ml-0.5 text-[var(--accent-honey)]"
              aria-label="复位偏移"
            >
              <RotateCcw size={12} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
