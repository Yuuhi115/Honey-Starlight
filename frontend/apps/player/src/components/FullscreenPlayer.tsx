import React from "react";
import { CATEGORY_LABELS, formatDuration, isLocalTrack } from "@honey-starlight/shared";
import {
  CheckCircle2,
  ChevronDown,
  Download,
  HardDrive,
  Heart,
  MessageSquare,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Subtitles,
} from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useSettings } from "../state/SettingsContext";
import { CommentsSection } from "./CommentsSection";
import { SyncedLyricsPanel } from "./SyncedLyricsPanel";

export const FullscreenPlayer: React.FC = () => {
  const { api } = useAuth();
  const { settings, cachedIds } = useSettings();
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    fullscreenOpen,
    fullscreenTab,
    cachingTrackIds,
    setFullscreenOpen,
    setFullscreenTab,
    togglePlay,
    playNext,
    playPrev,
    seek,
    toggleFavorite,
    manualCacheTrack,
  } = usePlayer();

  if (!fullscreenOpen || !currentTrack) return null;

  const localMode = isLocalTrack(currentTrack);
  const coverUrl = api.resolveAssetUrl(currentTrack.cover_full_url ?? currentTrack.cover_thumb_url);
  const isCached = cachedIds.has(currentTrack.id);
  const isCaching = cachingTrackIds.has(currentTrack.id);

  return (
    <div className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {coverUrl && (
        <div
          className="pointer-events-none absolute inset-0 scale-110 bg-cover bg-center opacity-25 blur-3xl transition-all duration-700"
          style={{ backgroundImage: `url(${coverUrl})` }}
        />
      )}
      <div className="hs-ambient-canvas pointer-events-none absolute inset-0 opacity-75" />

      <header className="relative z-10 flex items-center justify-between px-8 py-5">
        <button
          type="button"
          onClick={() => setFullscreenOpen(false)}
          className="flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs text-[var(--text-primary)] transition hover:border-[var(--accent-honey)]"
        >
          <ChevronDown size={15} /> 收起沉浸播放
        </button>

        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <span className="rounded-full bg-[var(--bg-surface)] px-3 py-1">
            {CATEGORY_LABELS[currentTrack.category]}
          </span>
          {currentTrack.album_title && (
            <span className="rounded-full bg-[var(--bg-surface)] px-3 py-1">
              {currentTrack.album_title}
            </span>
          )}
        </div>
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 items-center gap-10 px-8 pb-8 md:grid-cols-2">
        <div className="flex flex-col items-center">
          <div className="relative flex h-72 w-72 items-center justify-center rounded-full border-4 border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-2xl">
            <div
              className="hs-glow-pulse pointer-events-none absolute -inset-5 -z-10 rounded-full blur-2xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(245,176,65,0.42) 0%, rgba(122,162,247,0.22) 55%, transparent 75%)",
              }}
            />
            <div
              className={`h-64 w-64 overflow-hidden rounded-full hs-spin-slow ${
                isPlaying ? "" : "hs-spin-paused"
              }`}
            >
              {coverUrl ? (
                <img src={coverUrl} alt={currentTrack.title} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
                  <Music2 size={56} />
                </div>
              )}
            </div>
            <div className="pointer-events-none absolute h-12 w-12 rounded-full border-2 border-[var(--accent-honey)]/60 bg-[var(--bg-canvas)]" />
          </div>

          <div className="mt-7 text-center">
            <h2 className="text-2xl font-semibold text-[var(--text-primary)]">{currentTrack.title}</h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {currentTrack.artist}
              {currentTrack.original_artist ? ` · 原唱: ${currentTrack.original_artist}` : ""}
            </p>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              onClick={() => void toggleFavorite(currentTrack)}
              className={`flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs transition ${
                currentTrack.is_favorited
                  ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
              }`}
            >
              <Heart size={13} fill={currentTrack.is_favorited ? "currentColor" : "none"} />
              {currentTrack.is_favorited ? "已收藏" : "收藏"}
            </button>

            {localMode ? (
              <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-4 py-1.5 text-xs text-emerald-300">
                <HardDrive size={13} /> 本机曲库
              </span>
            ) : isCached ? (
              <span className="flex items-center gap-1.5 rounded-full bg-[var(--accent-star-soft)] px-4 py-1.5 text-xs text-[var(--accent-star)]">
                <CheckCircle2 size={13} /> 已缓存到本地
              </span>
            ) : settings.cachePolicy !== "off" ? (
              <button
                type="button"
                disabled={isCaching}
                onClick={() => void manualCacheTrack(currentTrack)}
                className="flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-1.5 text-xs text-[var(--text-primary)] transition hover:border-[var(--accent-star)] hover:text-[var(--accent-star)]"
              >
                <Download size={13} /> {isCaching ? "缓存中..." : "手动缓存本地"}
              </button>
            ) : null}
          </div>

          <div className="mt-6 w-full max-w-sm">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span className="tabular-nums w-10 text-right">{formatDuration(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={Math.max(duration, 1)}
                step={0.5}
                value={Math.min(currentTime, Math.max(duration, 1))}
                onChange={(e) => seek(Number(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer accent-[var(--accent-honey)]"
              />
              <span className="tabular-nums w-10">{formatDuration(duration)}</span>
            </div>
            <div className="mt-4 flex items-center justify-center gap-6">
              <button
                type="button"
                onClick={playPrev}
                className="rounded-full p-2 text-[var(--text-primary)] hover:text-[var(--accent-honey)]"
              >
                <SkipBack size={22} />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-honey)] text-[#0b1020] shadow-lg transition hover:scale-105"
              >
                {isPlaying ? <Pause size={22} /> : <Play size={22} className="translate-x-0.5" />}
              </button>
              <button
                type="button"
                onClick={playNext}
                className="rounded-full p-2 text-[var(--text-primary)] hover:text-[var(--accent-honey)]"
              >
                <SkipForward size={22} />
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-center gap-1.5 self-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 p-1 text-xs">
            <button
              type="button"
              onClick={() => setFullscreenTab("lyrics")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 transition ${
                fullscreenTab === "lyrics"
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Subtitles size={13} /> 歌词
            </button>
            <button
              type="button"
              onClick={() => setFullscreenTab("comments")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 transition ${
                fullscreenTab === "comments"
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <MessageSquare size={13} /> 单曲评论
            </button>
          </div>

          {fullscreenTab === "lyrics" ? (
            <SyncedLyricsPanel
              track={currentTrack}
              currentTimeSec={currentTime}
              onSeekSec={seek}
            />
          ) : localMode ? (
            <div className="hs-glass flex h-[430px] flex-col items-center justify-center rounded-3xl p-8 text-center">
              <HardDrive size={26} className="mb-3 text-emerald-300" />
              <p className="text-base font-medium text-[var(--text-primary)]">本机曲目不参与云端评论区</p>
              <p className="mt-2 max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
                该歌曲仅保存在当前设备的本机曲库中，不会上传至云端，也仅对自己可见。
              </p>
            </div>
          ) : (
            <div className="hs-glass rounded-3xl p-5">
              <CommentsSection
                key={currentTrack.id}
                targetType="track"
                targetId={currentTrack.id}
                compact
              />
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
