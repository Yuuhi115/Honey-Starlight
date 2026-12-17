import React from "react";
import { formatDuration } from "@honey-starlight/shared";
import {
  CheckCircle2,
  Heart,
  ListMusic,
  Maximize2,
  MessageSquare,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
} from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useSettings } from "../state/SettingsContext";

const RATES = [0.75, 1.0, 1.25, 1.5, 2.0];

export const MiniPlayer: React.FC = () => {
  const { api } = useAuth();
  const { cachedIds } = useSettings();
  const {
    currentTrack,
    isPlaying,
    isLoadingAudio,
    currentTime,
    duration,
    volume,
    playbackRate,
    playMode,
    queueOpen,
    togglePlay,
    playNext,
    playPrev,
    seek,
    setVolume,
    setPlaybackRate,
    cyclePlayMode,
    setFullscreenOpen,
    setFullscreenTab,
    setQueueOpen,
    toggleFavorite,
  } = usePlayer();

  const coverUrl = currentTrack ? api.resolveAssetUrl(currentTrack.cover_thumb_url) : null;
  const isCached = currentTrack ? cachedIds.has(currentTrack.id) : false;

  const cycleRate = () => {
    const idx = RATES.indexOf(playbackRate);
    setPlaybackRate(RATES[(idx + 1) % RATES.length]);
  };

  return (
    <footer className="hs-glass z-20 flex h-[76px] shrink-0 items-center justify-between gap-4 border-x-0 border-b-0 px-4">
      <div className="flex w-64 min-w-0 items-center gap-3">
        <button
          type="button"
          disabled={!currentTrack}
          onClick={() => setFullscreenOpen(true)}
          className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-elevated)] disabled:cursor-default"
          title="展开全屏沉浸播放"
        >
          {coverUrl ? (
            <img src={coverUrl} alt={currentTrack?.title ?? ""} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
              <Music2 size={18} />
            </div>
          )}
          {currentTrack && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
              <Maximize2 size={15} className="text-white" />
            </div>
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-medium text-[var(--text-primary)]">
              {currentTrack?.title ?? "未在播放"}
            </p>
            {isCached && <CheckCircle2 size={12} className="shrink-0 text-[var(--accent-star)]" />}
          </div>
          <p className="truncate text-xs text-[var(--text-secondary)]">
            {currentTrack
              ? `${currentTrack.artist}${currentTrack.original_artist ? ` · 原唱 ${currentTrack.original_artist}` : ""}`
              : "选择一首 HACHI 的歌开始听"}
          </p>
        </div>

        {currentTrack && (
          <button
            type="button"
            onClick={() => void toggleFavorite(currentTrack)}
            className={`rounded-lg p-1.5 transition hover:bg-[var(--bg-elevated)] ${
              currentTrack.is_favorited ? "text-[var(--accent-honey)]" : "text-[var(--text-secondary)]"
            }`}
          >
            <Heart size={15} fill={currentTrack.is_favorited ? "currentColor" : "none"} />
          </button>
        )}
      </div>

      <div className="flex max-w-xl flex-1 flex-col items-center gap-1">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={cyclePlayMode}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:text-[var(--accent-honey)]"
            title={`播放模式: ${playMode}`}
          >
            {playMode === "single" ? (
              <Repeat1 size={15} />
            ) : playMode === "shuffle" ? (
              <Shuffle size={15} />
            ) : (
              <Repeat size={15} />
            )}
          </button>
          <button
            type="button"
            onClick={playPrev}
            disabled={!currentTrack}
            className="rounded-lg p-1.5 text-[var(--text-primary)] transition hover:text-[var(--accent-honey)] disabled:opacity-40"
          >
            <SkipBack size={18} />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            disabled={!currentTrack || isLoadingAudio}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-honey)] text-[#0b1020] shadow-md transition hover:scale-105 hover:bg-[var(--accent-honey-hover)] disabled:opacity-50"
          >
            {isPlaying ? <Pause size={17} /> : <Play size={17} className="translate-x-0.5" />}
          </button>
          <button
            type="button"
            onClick={playNext}
            disabled={!currentTrack}
            className="rounded-lg p-1.5 text-[var(--text-primary)] transition hover:text-[var(--accent-honey)] disabled:opacity-40"
          >
            <SkipForward size={18} />
          </button>
        </div>

        <div className="flex w-full items-center gap-2 text-[11px] text-[var(--text-secondary)]">
          <span className="tabular-nums w-10 text-right">{formatDuration(currentTime)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(duration, 1)}
            step={0.5}
            value={Math.min(currentTime, Math.max(duration, 1))}
            disabled={!currentTrack}
            onChange={(e) => seek(Number(e.target.value))}
            className="h-1 flex-1 cursor-pointer accent-[var(--accent-honey)]"
          />
          <span className="tabular-nums w-10">{formatDuration(duration)}</span>
        </div>
      </div>

      <div className="flex w-56 items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={cycleRate}
          className="tabular-nums rounded-full border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] transition hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
          title="切换播放倍速"
        >
          {playbackRate.toFixed(playbackRate === 1 || playbackRate === 2 ? 1 : 2)}x
        </button>

        <div className="flex items-center gap-1.5">
          <Volume2 size={15} className="text-[var(--text-secondary)]" />
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="h-1 w-20 cursor-pointer accent-[var(--accent-honey)]"
          />
        </div>

        <button
          type="button"
          disabled={!currentTrack}
          onClick={() => {
            setFullscreenTab("comments");
            setFullscreenOpen(true);
          }}
          className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:text-[var(--accent-honey)] disabled:opacity-40"
          title="查看单曲评论"
        >
          <MessageSquare size={15} />
        </button>

        <button
          type="button"
          onClick={() => setQueueOpen(!queueOpen)}
          className={`rounded-lg p-1.5 transition ${
            queueOpen
              ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
          title="播放队列"
        >
          <ListMusic size={16} />
        </button>
      </div>
    </footer>
  );
};
