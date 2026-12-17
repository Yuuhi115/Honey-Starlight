import React, { useCallback, useEffect, useState } from "react";
import {
  CATEGORY_LABELS,
  EmptyState,
  HoneyStarLoader,
  type PaginatedResponse,
  type RankingSort,
  type SystemStatsResponse,
  type TrackCategory,
  type TrackRankingItem,
} from "@honey-starlight/shared";
import { Award, BarChart3, RefreshCw, Search, Star, Users } from "lucide-react";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

export const RankingsOverviewPage: React.FC = () => {
  const { api } = useAdminAuth();
  const { notify } = useToast();

  const [stats, setStats] = useState<SystemStatsResponse | null>(null);
  const [category, setCategory] = useState<TrackCategory | "all">("all");
  const [sort, setSort] = useState<RankingSort>("score_desc");
  const [includeUnrated, setIncludeUnrated] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<TrackRankingItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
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
      const [statsRes, rankRes] = await Promise.all([
        api.get<SystemStatsResponse>("/api/v1/admin/system/stats"),
        api.get<PaginatedResponse<TrackRankingItem>>(`/api/v1/rankings/tracks?${params.toString()}`),
      ]);
      setStats(statsRes);
      setItems(rankRes.items);
      setTotal(rankRes.total);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载全站评分洞察失败", "error");
    } finally {
      setLoading(false);
    }
  }, [api, category, includeUnrated, notify, page, query, sort]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const coveragePct =
    stats && stats.published_track_count > 0
      ? Math.round(((stats.rated_track_count ?? 0) / stats.published_track_count) * 100)
      : 0;

  return (
    <div className="space-y-5 pb-6 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">全站评分洞察</h1>
          <p className="text-[var(--text-secondary)]">
            汇总全站活跃用户的 10 分制归一化梯度均分（被封禁用户评分自动剔除）
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3 py-1.5 hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
        >
          <RefreshCw size={13} /> 刷新数据
        </button>
      </div>

      {stats && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="hs-glass rounded-2xl p-4">
            <div className="flex items-center justify-between text-[var(--text-secondary)]">
              <span>已获评分曲目覆盖率</span>
              <BarChart3 size={16} className="text-[var(--accent-honey)]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {coveragePct}%
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              已评 {stats.rated_track_count ?? 0} / 已上架 {stats.published_track_count} 首
            </p>
          </div>
          <div className="hs-glass rounded-2xl p-4">
            <div className="flex items-center justify-between text-[var(--text-secondary)]">
              <span>有效评分总条目</span>
              <Award size={16} className="text-[var(--accent-star)]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {stats.total_rating_entries ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">按 3~10 层自动归一化 10 分制</p>
          </div>
          <div className="hs-glass rounded-2xl p-4">
            <div className="flex items-center justify-between text-[var(--text-secondary)]">
              <span>参与分级活跃用户</span>
              <Users size={16} className="text-[var(--status-success)]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {stats.active_rater_count ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              总注册用户 {stats.user_count} 人
            </p>
          </div>
        </div>
      )}

      <div className="hs-glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3.5">
        <div className="flex flex-wrap gap-1.5">
          {(["all", "original", "cover", "live", "collab"] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                setPage(1);
              }}
              className={`rounded-xl px-3 py-1 ${
                category === cat
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              {cat === "all" ? "全部" : CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1">
            <Search size={12} className="text-[var(--text-secondary)]" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="搜曲名 / 原唱"
              className="w-36 bg-transparent text-[var(--text-primary)] outline-none"
            />
          </div>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as RankingSort);
              setPage(1);
            }}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[var(--text-primary)] outline-none"
          >
            <option value="score_desc">均分降序</option>
            <option value="count_desc">参评人数降序</option>
            <option value="score_asc">均分升序</option>
          </select>
          <label className="flex cursor-pointer items-center gap-1 text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={includeUnrated}
              onChange={(e) => {
                setIncludeUnrated(e.target.checked);
                setPage(1);
              }}
              className="accent-[var(--accent-honey)]"
            />
            含未评曲目
          </label>
        </div>
      </div>

      {loading ? (
        <div className="py-12">
          <HoneyStarLoader label="正在加载均分排行..." />
        </div>
      ) : items.length === 0 ? (
        <EmptyState title="暂无符合条件的排行曲目" />
      ) : (
        <div className="hs-glass overflow-hidden rounded-2xl">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">排名</th>
                <th className="px-4 py-2.5">曲目</th>
                <th className="px-4 py-2.5">分类 / 原唱</th>
                <th className="px-4 py-2.5 text-right">归一化均分</th>
                <th className="px-4 py-2.5 text-right">评分人数</th>
                <th className="px-4 py-2.5 text-right">评论数</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {items.map((row) => (
                <tr key={row.track.id} className="hover:bg-[var(--bg-elevated)]/40">
                  <td className="tabular-nums px-4 py-2.5 font-semibold text-[var(--accent-honey)]">
                    #{row.rank}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-[var(--text-primary)]">
                    {row.track.title}
                  </td>
                  <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                    {CATEGORY_LABELS[row.track.category]}
                    {row.track.original_artist ? ` · ${row.track.original_artist}` : ""}
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right font-semibold text-[var(--accent-honey)]">
                    <span className="inline-flex items-center gap-1">
                      <Star size={11} fill="currentColor" />
                      {row.avg_score !== null ? `${row.avg_score.toFixed(2)} / 10` : "—"}
                    </span>
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--text-secondary)]">
                    {row.rating_count}
                  </td>
                  <td className="tabular-nums px-4 py-2.5 text-right text-[var(--text-secondary)]">
                    {row.track.comment_count ?? 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {total > 30 && (
            <div className="flex items-center justify-center gap-3 border-t border-[var(--border-subtle)] py-3">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded-xl border border-[var(--border-subtle)] px-3 py-1 disabled:opacity-40"
              >
                上一页
              </button>
              <span className="text-[var(--text-secondary)]">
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
