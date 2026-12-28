import React from "react";
import { formatDuration, isLocalTrack, type TrackSummary } from "@honey-starlight/shared";
import { CheckCircle2, MoreHorizontal, Music2 } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";

interface TrackListItemProps {
  track: TrackSummary;
  queueContext?: TrackSummary[];
  index?: number;
  showIndex?: boolean;
  onMore?: (track: TrackSummary) => void;
}

export const TrackListItem: React.FC<TrackListItemProps> = ({
  track,
  queueContext,
  index,
  showIndex = false,
  onMore,
}) => {
  const { api } = useAuth();
  const { currentTrack, isPlaying, cachedTrackIds, playTrack } = usePlayer();
  const active = currentTrack?.id === track.id;
  const cached = cachedTrackIds.has(track.id);
  const coverUrl = api.resolveAssetUrl(track.cover_thumb_url || track.cover_full_url);

  return (
    <div
      className={`flex min-h-[60px] items-center gap-3 rounded-2xl px-2.5 py-2 transition active:scale-[0.99] ${
        active ? "bg-[var(--accent-honey-soft)]" : "active:bg-[var(--bg-elevated)]"
      }`}
    >
      <button
        type="button"
        onClick={() => void playTrack(track, queueContext)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        {showIndex && typeof index === "number" ? (
          <span
            className={`tabular-nums w-6 shrink-0 text-center text-xs font-semibold ${
              active ? "text-[var(--accent-honey)]" : "text-[var(--text-secondary)]"
            }`}
          >
            {index + 1}
          </span>
        ) : (
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-elevated)]">
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={track.title}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
                <Music2 size={18} />
              </div>
            )}
            {active && isPlaying && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/35">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--accent-honey)]" />
              </div>
            )}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p
              className={`truncate text-sm font-medium ${
                active ? "text-[var(--accent-honey)]" : "text-[var(--text-primary)]"
              }`}
            >
              {track.title}
            </p>
            {isLocalTrack(track) ? (
              <span className="shrink-0 rounded-md bg-[var(--accent-honey-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-honey)]">
                本机
              </span>
            ) : cached ? (
              <CheckCircle2
                size={13}
                className="shrink-0 text-[var(--status-success)]"
                aria-label="已离线缓存"
              />
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
            {track.original_artist
              ? `${track.artist} · 原唱 ${track.original_artist}`
              : track.album_title || track.artist}
            {track.duration_sec > 0 ? ` · ${formatDuration(track.duration_sec)}` : ""}
          </p>
        </div>
      </button>

      {onMore && (
        <button
          type="button"
          onClick={() => onMore(track)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] active:bg-[var(--bg-elevated)]"
          aria-label="更多操作"
        >
          <MoreHorizontal size={20} />
        </button>
      )}
    </div>
  );
};
