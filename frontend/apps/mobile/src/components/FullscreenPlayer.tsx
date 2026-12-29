import React, { useEffect, useState } from "react";
import { formatDuration, isLocalTrack, type TrackSummary } from "@honey-starlight/shared";
import {
  CheckCircle2,
  ChevronDown,
  Download,
  Heart,
  ListMusic,
  MessageSquare,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Subtitles,
} from "lucide-react";
import { registerBackHandler } from "../lib/backHandler";
import {
  DEFAULT_FLOATING_LYRICS_STATE,
  floatingLyricsGetState,
  type FloatingLyricsState,
} from "../lib/floatingLyricsBridge";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { MobileLyricsView } from "./MobileLyricsView";

interface FullscreenPlayerProps {
  onOpenQueue: () => void;
  onOpenComments: (track: TrackSummary) => void;
  onOpenActions: (track: TrackSummary) => void;
  onOpenLyricsStudio?: (track: TrackSummary) => void;
  onOpenFloatingLyrics: () => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5];

export const FullscreenPlayer: React.FC<FullscreenPlayerProps> = ({
  onOpenQueue,
  onOpenComments,
  onOpenActions,
  onOpenLyricsStudio,
  onOpenFloatingLyrics,
}) => {
  const { api } = useAuth();
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    playMode,
    speed,
    fullscreenOpen,
    setFullscreenOpen,
    cachedTrackIds,
    togglePlay,
    seek,
    next,
    previous,
    cyclePlayMode,
    setSpeed,
    manualCacheTrack,
    toggleFavorite,
  } = usePlayer();

  const [tab, setTab] = useState<"cover" | "lyrics">("cover");
  const [draggingTime, setDraggingTime] = useState<number | null>(null);
  const [floatingState, setFloatingState] = useState<FloatingLyricsState>(
    DEFAULT_FLOATING_LYRICS_STATE
  );

  useEffect(() => {
    if (!fullscreenOpen) return;
    const sync = () => void floatingLyricsGetState().then(setFloatingState);
    sync();
    window.addEventListener("hs-floating-lyrics-changed", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("hs-floating-lyrics-changed", sync);
      window.removeEventListener("focus", sync);
    };
  }, [fullscreenOpen]);

  useEffect(() => {
    if (!fullscreenOpen) return;
    return registerBackHandler(() => {
      setFullscreenOpen(false);
      return true;
    });
  }, [fullscreenOpen, setFullscreenOpen]);

  if (!fullscreenOpen || !currentTrack) return null;

  const coverUrl = api.resolveAssetUrl(currentTrack.cover_full_url || currentTrack.cover_thumb_url);
  const displayTime = draggingTime !== null ? draggingTime : currentTime;
  const maxDur = Math.max(duration, currentTrack.duration_sec || 1);
  const local = isLocalTrack(currentTrack);
  const cached = local || cachedTrackIds.has(currentTrack.id);

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(speed);
    const nextSpeed = SPEEDS[(idx + 1) % SPEEDS.length];
    setSpeed(nextSpeed);
  };

  return (
    <div className="fixed inset-0 z-[80] flex flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Soft ambient cover backdrop */}
      {coverUrl && (
        <div
          className="pointer-events-none absolute inset-0 scale-110 bg-cover bg-center opacity-25 blur-3xl"
          style={{ backgroundImage: `url(${coverUrl})` }}
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[var(--bg-canvas)]/75 via-[var(--bg-canvas)]/88 to-[var(--bg-canvas)]" />

      {/* Header */}
      <div className="safe-pt relative z-10 flex items-center justify-between px-4 pb-2">
        <button
          type="button"
          onClick={() => setFullscreenOpen(false)}
          className="flex h-11 w-11 items-center justify-center rounded-full active:bg-[var(--bg-elevated)]"
          aria-label="收起播放器"
        >
          <ChevronDown size={24} />
        </button>

        <div className="flex rounded-full bg-[var(--bg-elevated)] p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab("cover")}
            className={`rounded-full px-4 py-1.5 transition ${
              tab === "cover"
                ? "bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm"
                : "text-[var(--text-secondary)]"
            }`}
          >
            歌曲
          </button>
          <button
            type="button"
            onClick={() => setTab("lyrics")}
            className={`rounded-full px-4 py-1.5 transition ${
              tab === "lyrics"
                ? "bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm"
                : "text-[var(--text-secondary)]"
            }`}
          >
            歌词
          </button>
        </div>

        <button
          type="button"
          onClick={() => onOpenActions(currentTrack)}
          className="flex h-11 w-11 items-center justify-center rounded-full active:bg-[var(--bg-elevated)]"
          aria-label="曲目操作"
        >
          <MoreHorizontal size={22} />
        </button>
      </div>

      {/* Main Content: Cover OR Lyrics */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        {tab === "cover" ? (
          <div className="flex flex-1 flex-col justify-evenly px-6 py-2">
            <button
              type="button"
              onClick={() => setTab("lyrics")}
              className="mx-auto aspect-square w-full max-w-[300px] overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl"
            >
              {coverUrl ? (
                <img src={coverUrl} alt={currentTrack.title} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
                  <Music2 size={64} />
                </div>
              )}
            </button>

            <div className="flex items-start justify-between gap-3 pt-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-bold text-[var(--text-primary)]">
                  {currentTrack.title}
                </h2>
                <p className="mt-1 truncate text-sm text-[var(--text-secondary)]">
                  {currentTrack.original_artist
                    ? `${currentTrack.artist} · 原唱 ${currentTrack.original_artist}`
                    : currentTrack.album_title || currentTrack.artist}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void toggleFavorite(currentTrack)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:scale-95"
                aria-label="收藏"
              >
                <Heart
                  size={24}
                  className={
                    currentTrack.is_favorited
                      ? "fill-[var(--accent-honey)] text-[var(--accent-honey)]"
                      : "text-[var(--text-secondary)]"
                  }
                />
              </button>
            </div>
          </div>
        ) : (
          <MobileLyricsView
            trackId={currentTrack.id}
            currentTimeSec={currentTime}
            onSeek={seek}
            onOpenLyricsStudio={
              local && onOpenLyricsStudio
                ? () => {
                    setFullscreenOpen(false);
                    onOpenLyricsStudio(currentTrack);
                  }
                : undefined
            }
          />
        )}
      </div>

      {/* Bottom Controls */}
      <div className="safe-pb relative z-10 space-y-4 px-6 pb-5 pt-2">
        {/* Progress bar */}
        <div>
          <input
            type="range"
            min={0}
            max={maxDur}
            step={0.5}
            value={Math.min(displayTime, maxDur)}
            onChange={(e) => setDraggingTime(Number(e.target.value))}
            onMouseUp={() => {
              if (draggingTime !== null) {
                seek(draggingTime);
                setDraggingTime(null);
              }
            }}
            onTouchEnd={() => {
              if (draggingTime !== null) {
                seek(draggingTime);
                setDraggingTime(null);
              }
            }}
            className="h-1.5 w-full cursor-pointer accent-[var(--accent-honey)]"
          />
          <div className="tabular-nums mt-1 flex justify-between text-[11px] text-[var(--text-secondary)]">
            <span>{formatDuration(Math.floor(displayTime))}</span>
            <span>{isBuffering ? "缓冲中..." : formatDuration(Math.floor(maxDur))}</span>
          </div>
        </div>

        {/* Transport buttons */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={cyclePlayMode}
            className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-secondary)] active:bg-[var(--bg-elevated)]"
            aria-label="切换播放模式"
          >
            {playMode === "single_loop" ? (
              <Repeat1 size={21} className="text-[var(--accent-honey)]" />
            ) : playMode === "shuffle" ? (
              <Shuffle size={21} className="text-[var(--accent-honey)]" />
            ) : (
              <Repeat size={21} className={playMode === "list_loop" ? "text-[var(--accent-honey)]" : ""} />
            )}
          </button>

          <button
            type="button"
            onClick={previous}
            className="flex h-12 w-12 items-center justify-center rounded-full text-[var(--text-primary)] active:scale-95"
            aria-label="上一首"
          >
            <SkipBack size={28} />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent-honey)] text-white shadow-lg active:scale-95"
            aria-label={isPlaying ? "暂停" : "播放"}
          >
            {isPlaying ? <Pause size={30} /> : <Play size={30} className="translate-x-[2px]" />}
          </button>

          <button
            type="button"
            onClick={next}
            className="flex h-12 w-12 items-center justify-center rounded-full text-[var(--text-primary)] active:scale-95"
            aria-label="下一首"
          >
            <SkipForward size={28} />
          </button>

          <button
            type="button"
            onClick={cycleSpeed}
            className="tabular-nums flex h-11 min-w-[44px] items-center justify-center rounded-full bg-[var(--bg-elevated)] px-2 text-xs font-semibold text-[var(--text-primary)]"
          >
            {speed}x
          </button>
        </div>

        {/* Quick actions row */}
        <div className="flex items-center justify-around pt-1 text-xs text-[var(--text-secondary)]">
          <button
            type="button"
            onClick={() => setTab(tab === "cover" ? "lyrics" : "cover")}
            className={`flex min-h-[44px] items-center gap-1 px-2 ${
              tab === "lyrics" ? "text-[var(--accent-honey)]" : ""
            }`}
          >
            <Sparkles size={15} /> 歌词
          </button>
          <button
            type="button"
            onClick={onOpenFloatingLyrics}
            className={`flex min-h-[44px] items-center gap-1 px-2 ${
              floatingState.enabled ? "text-[var(--accent-honey)] font-semibold" : ""
            }`}
          >
            <Subtitles size={15} /> {floatingState.enabled && floatingState.locked ? "已穿透" : "悬浮词"}
          </button>
          {!local && (
            <>
              <button
                type="button"
                onClick={() => onOpenComments(currentTrack)}
                className="flex min-h-[44px] items-center gap-1 px-2"
              >
                <MessageSquare size={15} /> 评论
              </button>
              <button
                type="button"
                onClick={() => void manualCacheTrack(currentTrack)}
                className={`flex min-h-[44px] items-center gap-1 px-2 ${
                  cached ? "text-[var(--status-success)]" : ""
                }`}
              >
                {cached ? <CheckCircle2 size={15} /> : <Download size={15} />}
                {cached ? "已缓存" : "缓存"}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onOpenQueue}
            className="flex min-h-[44px] items-center gap-1 px-2"
          >
            <ListMusic size={15} /> 队列
          </button>
        </div>
      </div>
    </div>
  );
};
