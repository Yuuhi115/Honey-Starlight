import React from "react";
import { ListMusic, Music2, Pause, Play } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";

interface MiniPlayerProps {
  onOpenQueue: () => void;
}

export const MiniPlayer: React.FC<MiniPlayerProps> = ({ onOpenQueue }) => {
  const { api } = useAuth();
  const { currentTrack, isPlaying, isBuffering, currentTime, duration, togglePlay, setFullscreenOpen } =
    usePlayer();

  if (!currentTrack) return null;

  const coverUrl = api.resolveAssetUrl(currentTrack.cover_thumb_url || currentTrack.cover_full_url);
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="pointer-events-auto mx-3 mb-2 overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-lg backdrop-blur-xl">
      <div className="flex h-[58px] items-center gap-3 px-2.5">
        <button
          type="button"
          onClick={() => setFullscreenOpen(true)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-elevated)] shadow-sm">
            {coverUrl ? (
              <img src={coverUrl} alt={currentTrack.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
                <Music2 size={18} />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {currentTrack.title}
            </p>
            <p className="truncate text-xs text-[var(--text-secondary)]">
              {isBuffering
                ? "正在缓冲音频..."
                : currentTrack.original_artist
                  ? `${currentTrack.artist} · 原唱 ${currentTrack.original_artist}`
                  : currentTrack.album_title || currentTrack.artist}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={togglePlay}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent-honey)] text-white shadow-sm active:scale-95"
          aria-label={isPlaying ? "暂停" : "播放"}
        >
          {isPlaying ? <Pause size={19} /> : <Play size={19} className="translate-x-[1px]" />}
        </button>

        <button
          type="button"
          onClick={onOpenQueue}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] active:bg-[var(--bg-elevated)]"
          aria-label="播放队列"
        >
          <ListMusic size={20} />
        </button>
      </div>

      {/* Thin Honey-Gold bottom progress line */}
      <div className="h-[2.5px] w-full bg-[var(--border-subtle)]">
        <div
          className="h-full bg-[var(--accent-honey)] transition-[width] duration-150"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
};
