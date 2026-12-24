import React, { useCallback, useEffect, useState } from "react";
import {
  CATEGORY_LABELS,
  HoneyStarLoader,
  type PaginatedResponse,
  type RankingSort,
  type TrackCategory,
  type TrackRankingItem,
  type TrackSummary,
} from "@honey-starlight/shared";
import { Award, MoreHorizontal, Music2, Play, Search, Star } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

interface MobileCommunityRankingsProps {
  refreshVersion: number;
  onJumpToRank: (track: TrackSummary) => void;
  onTrackMore: (track: TrackSummary) => void;
}

export const MobileCommunityRankings: React.FC<MobileCommunityRankingsProps> = ({
  refreshVersion,
  onJumpToRank,
  onTrackMore,
}) => {
  const { api } = useAuth();
  const { playTrack, currentTrack } = usePlayer();
  const { notify } = useToast();

  const [category, setCategory] = useState<TrackCategory | "all">("all");
  const [sort, setSort] = useState<RankingSort>("score_desc");
  const [includeUnrated, setIncludeUnrated] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<TrackRankingItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadRankings = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: "30",
        sort,
        min_ratings: includeUnrated ? "0" : "1",
      });
      if (category !== "all") params.set("category", category);
      if (query.trim()) params.set("q", query.trim());
      const res = await api.get<PaginatedResponse<TrackRankingItem>>(
        `/api/v1/rankings/tracks?${params.toString()}`
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载全站均分榜失败", "error");
    } finally {
      setLoading(false);
    }
  }, [api, category, includeUnrated, notify, page, query, sort]);

  useEffect(() => {
    void loadRankings();
  }, [loadRankings, refreshVersion]);

  const queueTracks = items.map((i) => i.track);
  const totalPages = Math.max(1, Math.ceil(total / 30));

  return (
    <div className="space-y-3">
      {/* Filter Controls */}
      <div className="hs-glass space-y-2.5 rounded-2xl p-3">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {(["all", "original", "cover", "live", "collab"] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                setPage(1);
              }}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                category === cat
                  ? "bg-[var(--accent-honey)] text-white"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              {cat === "all" ? "全部" : CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex min-h-[38px] flex-1 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5">
            <Search size={14} className="shrink-0 text-[var(--text-secondary)]" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="搜曲名 / 别名 / 原唱"
              className="w-full bg-transparent text-xs text-[var(--text-primary)] outline-none"
            />
          </div>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as RankingSort);
              setPage(1);
            }}
            className="min-h-[38px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] outline-none"
          >
            <option value="score_desc">均分降序</option>
            <option value="count_desc">人数最多</option>
            <option value="score_asc">均分升序</option>
          </select>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={includeUnrated}
              onChange={(e) => {
                setIncludeUnrated(e.target.checked);
                setPage(1);
              }}
              className="accent-[var(--accent-honey)]"
            />
            包含暂未评分曲目
          </label>
          <span className="tabular-nums">共 {total} 首</span>
        </div>
      </div>

      {loading ? (
        <div className="py-12">
          <HoneyStarLoader label="正在加载全站均分榜..." />
        </div>
      ) : items.length === 0 ? (
        <div className="hs-glass rounded-2xl py-12 text-center text-xs text-[var(--text-secondary)]">
          暂无符合条件的上榜曲目
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((item) => {
            const cover = api.resolveAssetUrl(
              item.track.cover_thumb_url || item.track.cover_full_url
            );
            const active = currentTrack?.id === item.track.id;
            const rankBadgeColor =
              item.rank === 1
                ? "bg-[#f59e0b] text-white"
                : item.rank === 2
                  ? "bg-[#94a3b8] text-white"
                  : item.rank === 3
                    ? "bg-[#d97706] text-white"
                    : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]";

            return (
              <div
                key={item.track.id}
                className="hs-glass flex items-center gap-2.5 rounded-2xl p-2.5"
              >
                <div
                  className={`tabular-nums flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${rankBadgeColor}`}
                >
                  {item.rank}
                </div>

                <button
                  type="button"
                  onClick={() => void playTrack(item.track, queueTracks)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-elevated)]">
                    {cover ? (
                      <img src={cover} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
                        <Music2 size={18} />
                      </div>
                    )}
                    {active && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
                        <Play size={14} fill="currentColor" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-sm font-semibold ${
                        active ? "text-[var(--accent-honey)]" : "text-[var(--text-primary)]"
                      }`}
                    >
                      {item.track.title}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent-honey)]">
                        <Star size={11} fill="currentColor" />
                        {item.avg_score !== null ? item.avg_score.toFixed(2) : "—"}
                      </span>
                      <span>· {item.rating_count} 人评</span>
                      {item.my_tier_label && (
                        <span className="rounded bg-[var(--accent-honey-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-honey)]">
                          我: {item.my_tier_label}
                        </span>
                      )}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onJumpToRank(item.track)}
                  className="shrink-0 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)]"
                >
                  <Award size={12} className="mr-0.5 inline" />
                  {item.my_tier_label ? "改级" : "评级"}
                </button>

                <button
                  type="button"
                  onClick={() => onTrackMore(item.track)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)]"
                  aria-label="更多"
                >
                  <MoreHorizontal size={16} />
                </button>
              </div>
            );
          })}

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-2 text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-xl bg-[var(--bg-elevated)] px-3.5 py-2 text-[var(--text-primary)] disabled:opacity-40"
              >
                上一页
              </button>
              <span className="tabular-nums text-[var(--text-secondary)]">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-xl bg-[var(--bg-elevated)] px-3.5 py-2 text-[var(--text-primary)] disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
