import React from "react";
import {
  CATEGORY_LABELS,
  formatDuration,
  isLocalTrack,
  type TrackSummary,
} from "@honey-starlight/shared";
import { CheckCircle2, Cloud, Download, HardDrive, Heart, ListPlus, Music2, Play, Pause } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useSettings } from "../state/SettingsContext";

interface TrackRowProps {
  track: TrackSummary;
  index: number;
  queueContext: TrackSummary[];
  showSourceBadge?: boolean;
  onFavoriteChanged?: (trackId: string, favorited: boolean) => void;
  onAddToPlaylist?: (track: TrackSummary) => void;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  index,
  queueContext,
  showSourceBadge = false,
  onFavoriteChanged,
  onAddToPlaylist,
}) => {
  const { api, isOffline } = useAuth();
  const { settings, cachedIds } = useSettings();
  const {
    currentTrack,
    isPlaying,
    cachingTrackIds,
    playTrack,
    togglePlay,
    enqueueTrack,
    toggleFavorite,
    manualCacheTrack,
  } = usePlayer();

  const localMode = isLocalTrack(track);
  const isCurrent = currentTrack?.id === track.id;
  const isCached = cachedIds.has(track.id);
  const isCaching = cachingTrackIds.has(track.id);
  const disabledOffline = !localMode && isOffline && !isCached;
  const coverUrl = api.resolveAssetUrl(track.cover_thumb_url);

  const handlePlay = () => {
    if (disabledOffline) return;
    if (isCurrent) {
      togglePlay();
    } else {
      void playTrack(track, queueContext);
    }
  };

  return (
    <div
      className={`group flex items-center gap-3 rounded-xl px-3 py-2 transition ${
        isCurrent
          ? "bg-[var(--accent-honey-soft)] ring-1 ring-[var(--accent-honey)]/40"
          : "hover:bg-[var(--bg-elevated)]/70"
      } ${disabledOffline ? "opacity-45" : ""}`}
    >
      <button
        type="button"
        disabled={disabledOffline}
        onClick={handlePlay}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs text-[var(--text-secondary)] transition hover:bg-[var(--accent-honey)] hover:text-[#0b1020]"
        title={disabledOffline ? "离线且未缓存" : isCurrent && isPlaying ? "暂停" : "播放"}
      >
        {isCurrent && isPlaying ? (
          <Pause size={15} className="text-[var(--accent-honey)] group-hover:text-[#0b1020]" />
        ) : (
          <>
            <span className="tabular-nums group-hover:hidden">{index + 1}</span>
            <Play size={14} className="hidden group-hover:block" />
          </>
        )}
      </button>

      <div
        onClick={handlePlay}
        className="relative h-10 w-10 shrink-0 cursor-pointer overflow-hidden rounded-lg bg-[var(--bg-elevated)]"
      >
        {coverUrl ? (
          <img src={coverUrl} alt={track.title} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
            <Music2 size={16} />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1 cursor-pointer" onClick={handlePlay}>
        <div className="flex items-center gap-2">
          <p
            className={`truncate text-sm font-medium ${
              isCurrent ? "text-[var(--accent-honey)]" : "text-[var(--text-primary)]"
            }`}
          >
            {track.title}
          </p>
          {localMode ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
              <HardDrive size={9} /> 本机
            </span>
          ) : showSourceBadge ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[var(--accent-star-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent-star)]">
              <Cloud size={9} /> 云端
            </span>
          ) : (
            <span className="shrink-0 rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
              {CATEGORY_LABELS[track.category]}
            </span>
          )}
        </div>
        <p className="truncate text-xs text-[var(--text-secondary)]">
          {track.artist}
          {track.original_artist ? ` · 原唱: ${track.original_artist}` : ""}
          {track.album_title ? ` · ${track.album_title}` : ""}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {localMode ? null : isCached ? (
          <span
            className="flex items-center gap-1 rounded-full bg-[var(--accent-star-soft)] px-2 py-0.5 text-[10px] text-[var(--accent-star)]"
            title="已缓存到本地"
          >
            <CheckCircle2 size={11} /> 已缓存
          </span>
        ) : settings.cachePolicy !== "off" ? (
          <button
            type="button"
            disabled={isCaching || isOffline}
            onClick={() => void manualCacheTrack(track)}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] opacity-70 transition hover:bg-[var(--bg-elevated)] hover:text-[var(--accent-star)] hover:opacity-100 disabled:opacity-30"
            title={isCaching ? "缓存中..." : "手动缓存到本地"}
          >
            <Download size={14} className={isCaching ? "animate-bounce text-[var(--accent-honey)]" : ""} />
          </button>
        ) : null}

        <button
          type="button"
          onClick={async () => {
            const next = await toggleFavorite(track);
            onFavoriteChanged?.(track.id, next);
          }}
          className={`rounded-lg p-1.5 transition hover:bg-[var(--bg-elevated)] ${
            track.is_favorited ? "text-[var(--accent-honey)]" : "text-[var(--text-secondary)]"
          }`}
          title={track.is_favorited ? "取消收藏" : "收藏"}
        >
          <Heart size={14} fill={track.is_favorited ? "currentColor" : "none"} />
        </button>

        <button
          type="button"
          onClick={() => enqueueTrack(track)}
          className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          title="加入播放队列"
        >
          <ListPlus size={14} />
        </button>

        {onAddToPlaylist && (
          <button
            type="button"
            onClick={() => onAddToPlaylist(track)}
            className="rounded-lg border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] transition hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
          >
            +歌单
          </button>
        )}

        <span className="tabular-nums w-11 text-right text-xs text-[var(--text-secondary)]">
          {formatDuration(track.duration_sec)}
        </span>
      </div>
    </div>
  );
};
