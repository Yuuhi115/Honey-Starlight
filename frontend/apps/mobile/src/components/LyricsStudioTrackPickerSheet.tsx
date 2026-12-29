import React, { useMemo, useState } from "react";
import type { TrackSummary } from "@honey-starlight/shared";
import { Check, Music2, Search, X } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { BottomSheet } from "./BottomSheet";

interface LyricsStudioTrackPickerSheetProps {
  open: boolean;
  onClose: () => void;
  tracks: TrackSummary[];
  selectedId: string;
  onSelect: (track: TrackSummary) => void;
}

type LyricFilter = "all" | "missing" | "done";

export const LyricsStudioTrackPickerSheet: React.FC<LyricsStudioTrackPickerSheetProps> = ({
  open,
  onClose,
  tracks,
  selectedId,
  onSelect,
}) => {
  const { api } = useAuth();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LyricFilter>("all");

  const stats = useMemo(() => {
    let done = 0;
    for (const t of tracks) {
      if (t.has_lyrics) done++;
    }
    return { total: tracks.length, done, missing: tracks.length - done };
  }, [tracks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter((t) => {
      if (filter === "done" && !t.has_lyrics) return false;
      if (filter === "missing" && t.has_lyrics) return false;
      if (!q) return true;
      const hay = [t.title, t.artist, t.original_artist ?? "", t.album_title ?? ""]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [filter, query, tracks]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="选择配词曲目"
      subtitle="支持按歌名或歌手搜索，已配词曲目也可重新搜索与编辑"
      maxHeightClass="max-h-[82dvh]"
    >
      <div className="space-y-3 pb-2">
        {/* Search Input */}
        <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3">
          <Search size={15} className="shrink-0 text-[var(--text-secondary)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索本机歌名、歌手或原唱..."
            className="h-11 w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)]"
              aria-label="清空搜索"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Filter Chips */}
        <div className="flex items-center gap-2">
          {(
            [
              ["all", `全部 (${stats.total})`],
              ["missing", `未配词 (${stats.missing})`],
              ["done", `已配词 (${stats.done})`],
            ] as [LyricFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[34px] rounded-full px-3 text-[11px] font-semibold transition ${
                filter === key
                  ? "bg-[var(--accent-honey)] text-white shadow-sm"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Track List */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-[var(--bg-elevated)]/60 px-4 py-8 text-center text-xs text-[var(--text-secondary)]">
            没有找到匹配的本机曲目
          </div>
        ) : (
          <div className="space-y-1.5">
            {filtered.map((track) => {
              const active = track.id === selectedId;
              const coverUrl = api.resolveAssetUrl(track.cover_thumb_url || track.cover_full_url);
              const sub = track.original_artist
                ? `${track.artist} · 原唱 ${track.original_artist}`
                : track.album_title || track.artist;

              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => {
                    onSelect(track);
                    onClose();
                  }}
                  className={`flex min-h-[60px] w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left transition active:scale-[0.99] ${
                    active
                      ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)]/55"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55"
                  }`}
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--bg-surface-solid)] text-[var(--accent-honey)]">
                    {coverUrl ? (
                      <img src={coverUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <Music2 size={18} />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {track.title}
                      </p>
                      {active && <Check size={14} className="shrink-0 text-[var(--accent-honey)]" />}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">{sub}</p>
                  </div>

                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                      track.has_lyrics
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-[var(--bg-surface-solid)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {track.has_lyrics ? "已配词" : "未配词"}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
