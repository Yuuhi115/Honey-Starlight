import React, { useCallback, useEffect, useState } from "react";
import {
  CATEGORY_LABELS,
  EmptyState,
  HoneyStarLoader,
  type PaginatedResponse,
  type RankingSort,
  type TrackCategory,
  type TrackRankingItem,
} from "@honey-starlight/shared";
import { Award, Music2, Play, Search, SlidersHorizontal, Star } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

interface CommunityRankingsTabProps {
  refreshVersion: number;
  onJumpToRank: (trackTitle: string) => void;
}

export const CommunityRankingsTab: React.FC<CommunityRankingsTabProps> = ({
  refreshVersion,
  onJumpToRank,
}) => {
  const { api } = useAuth();
  const { playTrack } = usePlayer();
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

  return (
    <div className="space-y-4">
      <div className="hs-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", "original", "cover", "live", "collab"] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                setPage(1);
              }}
              className={`rounded-xl px-3 py-1.5 transition ${
                category === cat
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {cat === "all" ? "全部" : CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
            <Search size={12} className="text-[var(--text-secondary)]" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="搜曲名 / 别名 / 原唱"
              className="w-36 bg-transparent text-[var(--text-primary)] outline-none"
            />
          </div>

          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as RankingSort);
              setPage(1);
            }}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
          >
            <option value="score_desc">均分从高到低</option>
            <option value="count_desc">评分人数最多</option>
            <option value="score_asc">均分从低到高</option>
          </select>

          <label className="flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={includeUnrated}
              onChange={(e) => {
                setIncludeUnrated(e.target.checked);
                setPage(1);
              }}
              className="accent-[var(--accent-honey)]"
            />
            显示未评曲目
          </label>
        </div>
      </div>

      {loading ? (
        <div className="py-16">
          <HoneyStarLoader label="正在汇总全站 10 分制均分..." />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="暂无上榜曲目"
          description="切到「我的梯度表」给喜欢的 HACHI 曲目分级保存，即可参与全站均分统计。"
        />
      ) : (
        <div className="space-y-2">
          {items.map((row) => {
            const thumb = api.resolveAssetUrl(row.track.cover_thumb_url);
            const medalClass =
              row.rank === 1
                ? "text-[#F5B041]"
                : row.rank === 2
                  ? "text-[#C0C8D8]"
                  : row.rank === 3
                    ? "text-[#D98A4E]"
                    : "text-[var(--text-secondary)]";
            return (
              <div
                key={row.track.id}
                className="hs-glass flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs transition hover:border-[var(--accent-honey)]/50"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className={`tabular-nums w-8 text-center text-sm font-bold ${medalClass}`}>
                    {row.rank <= 3 ? <Award size={17} className="mx-auto" /> : `#${row.rank}`}
                  </span>
                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-elevated)]">
                    {thumb ? (
                      <img src={thumb} alt={row.track.title} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
                        <Music2 size={16} />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                      {row.track.title}
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-secondary)]">
                      {CATEGORY_LABELS[row.track.category]}
                      {row.track.original_artist ? ` · 原唱: ${row.track.original_artist}` : ""}
                      {row.track.album_title ? ` · ${row.track.album_title}` : ""}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-4">
                  <div className="text-right">
                    <div className="flex items-center justify-end gap-1 text-sm font-bold text-[var(--accent-honey)]">
                      <Star size={13} fill="currentColor" />
                      <span className="tabular-nums">
                        {row.avg_score !== null ? `${row.avg_score.toFixed(2)} / 10` : "暂无评分"}
                      </span>
                    </div>
                    <p className="tabular-nums text-[10px] text-[var(--text-secondary)]">
                      {row.rating_count} 人参评
                    </p>
                  </div>

                  {row.my_tier_label ? (
                    <span className="rounded-full bg-[var(--accent-star-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-star)]">
                      我评 {row.my_tier_label} ({row.my_raw_score}/{row.my_tier_count})
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onJumpToRank(row.track.title)}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
                    >
                      <SlidersHorizontal size={11} /> 去分级
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void playTrack(row.track, queueTracks)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-honey-soft)] text-[var(--accent-honey)] transition hover:bg-[var(--accent-honey)] hover:text-[#0b1020]"
                    title="播放此曲"
                  >
                    <Play size={14} className="translate-x-0.5" />
                  </button>
                </div>
              </div>
            );
          })}

          {total > 30 && (
            <div className="flex items-center justify-center gap-3 pt-2 text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded-xl border border-[var(--border-subtle)] px-3 py-1 disabled:opacity-40"
              >
                上一页
              </button>
              <span className="tabular-nums text-[var(--text-secondary)]">
                第 {page} 页 · 共 {total} 首
              </span>
              <button
                type="button"
                disabled={page * 30 >= total}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-xl border border-[var(--border-subtle)] px-3 py-1 disabled:opacity-40"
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
