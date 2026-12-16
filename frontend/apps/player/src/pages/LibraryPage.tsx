import React, { useEffect, useMemo, useState } from "react";
import {
  CATEGORY_LABELS,
  EmptyState,
  HoneyStarLoader,
  VOCAL_LABELS,
  type PaginatedResponse,
  type TrackCategory,
  type TrackSummary,
  type VocalType,
} from "@honey-starlight/shared";
import { Download, Play } from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useSettings } from "../state/SettingsContext";

interface LibraryPageProps {
  onAddToPlaylist: (track: TrackSummary) => void;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({ onAddToPlaylist }) => {
  const { api } = useAuth();
  const { cachedIds } = useSettings();
  const { playTrack, manualCacheTracks } = usePlayer();

  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [category, setCategory] = useState<TrackCategory | "all">("all");
  const [vocal, setVocal] = useState<VocalType | "all">("all");
  const [sort, setSort] = useState<"newest" | "release_date" | "title">("newest");
  const [cachedOnly, setCachedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTracks = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: "1", page_size: "100", sort });
      if (category !== "all") params.set("category", category);
      if (vocal !== "all") params.set("vocal", vocal);
      const res = await api.get<PaginatedResponse<TrackSummary>>(`/api/v1/tracks?${params.toString()}`);
      setTracks(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载曲库失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTracks();
  }, [category, vocal, sort]);

  const visibleTracks = useMemo(
    () => (cachedOnly ? tracks.filter((t) => cachedIds.has(t.id)) : tracks),
    [cachedIds, cachedOnly, tracks]
  );

  return (
    <div className="space-y-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">全量曲库</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            共收录 {total} 首已上架作品 · 当前展示 {visibleTracks.length} 首
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={visibleTracks.length === 0}
            onClick={() => void playTrack(visibleTracks[0], visibleTracks)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3.5 py-2 text-xs font-semibold text-[#0b1020] disabled:opacity-40"
          >
            <Play size={13} /> 播放全部
          </button>
          <button
            type="button"
            disabled={visibleTracks.length === 0}
            onClick={() => void manualCacheTracks(visibleTracks)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent-star)] hover:text-[var(--accent-star)] disabled:opacity-40"
          >
            <Download size={13} /> 缓存当前列表
          </button>
        </div>
      </div>

      <div className="hs-glass flex flex-wrap items-center gap-3 rounded-2xl p-3 text-xs">
        <div className="flex items-center gap-1">
          {(["all", "original", "cover", "live", "collab"] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-lg px-2.5 py-1 transition ${
                category === cat
                  ? "bg-[var(--accent-honey)] font-medium text-[#0b1020]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              }`}
            >
              {cat === "all" ? "全部分类" : CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <select
          value={vocal}
          onChange={(e) => setVocal(e.target.value as VocalType | "all")}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[var(--text-primary)] outline-none"
        >
          <option value="all">全部演唱形式</option>
          {(["solo", "duet", "chorus"] as VocalType[]).map((v) => (
            <option key={v} value={v}>
              {VOCAL_LABELS[v]}
            </option>
          ))}
        </select>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as "newest" | "release_date" | "title")}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[var(--text-primary)] outline-none"
        >
          <option value="newest">最新上架</option>
          <option value="release_date">发行日期</option>
          <option value="title">曲名排序</option>
        </select>

        <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={cachedOnly}
            onChange={(e) => setCachedOnly(e.target.checked)}
            className="accent-[var(--accent-honey)]"
          />
          仅看已本地缓存
        </label>
      </div>

      {loading ? (
        <div className="py-16">
          <HoneyStarLoader label="正在加载曲库..." />
        </div>
      ) : error ? (
        <EmptyState title="加载失败" description={error} />
      ) : visibleTracks.length === 0 ? (
        <EmptyState title="没有匹配的曲目" description="试试切换筛选条件，或稍后在管理员端上架更多歌曲。" />
      ) : (
        <div className="space-y-1">
          {visibleTracks.map((track, idx) => (
            <TrackRow
              key={track.id}
              track={track}
              index={idx}
              queueContext={visibleTracks}
              onAddToPlaylist={onAddToPlaylist}
              onFavoriteChanged={(id, fav) =>
                setTracks((prev) =>
                  prev.map((item) => (item.id === id ? { ...item, is_favorited: fav } : item))
                )
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};
