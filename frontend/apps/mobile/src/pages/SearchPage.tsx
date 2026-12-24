import React, { useEffect, useState } from "react";
import {
  HoneyStarLoader,
  type SearchResponse,
  type TrackCategory,
  type TrackSummary,
} from "@honey-starlight/shared";
import { Award, Disc3, Mic2, Music2, Radio, Search, Sparkles, X } from "lucide-react";
import { TrackListItem } from "../components/TrackListItem";
import { useAuth } from "../state/AuthContext";

interface SearchPageProps {
  onOpenAlbum: (albumId: string) => void;
  onOpenCategory: (category: TrackCategory) => void;
  onOpenOriginalArtist: (artistName: string) => void;
  onOpenTierRankings: () => void;
  onTrackMore: (track: TrackSummary) => void;
}

export const SearchPage: React.FC<SearchPageProps> = ({
  onOpenAlbum,
  onOpenCategory,
  onOpenOriginalArtist,
  onOpenTierRankings,
  onTrackMore,
}) => {
  const { api } = useAuth();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResult(null);
      setLoading(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setLoading(true);
      void api
        .get<SearchResponse>(`/api/v1/search?q=${encodeURIComponent(trimmed)}`)
        .then(setResult)
        .catch(() => setResult({ tracks: [], albums: [], original_artists: [] }))
        .finally(() => setLoading(false));
    }, 260);
    return () => window.clearTimeout(timer);
  }, [api, query]);

  return (
    <div className="space-y-5 pb-8">
      <div className="sticky top-0 z-20 -mx-4 bg-[var(--bg-canvas)]/90 px-4 pb-2 pt-1 backdrop-blur-md">
        <h1 className="mb-2.5 text-xl font-bold text-[var(--text-primary)]">搜索与探索</h1>
        <div className="flex h-12 items-center gap-2.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3.5 shadow-sm">
          <Search size={18} className="shrink-0 text-[var(--text-secondary)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜曲名 / 日文 / 中文 / 罗马音别名 / 原唱"
            className="w-full bg-transparent text-sm text-[var(--text-primary)] outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)]"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {!query.trim() ? (
        <div className="space-y-3">
          <p className="text-xs font-semibold text-[var(--text-secondary)]">按分类探索</p>
          <div className="grid grid-cols-2 gap-3">
            <ExploreCard
              title="原创作品"
              sub="Original Songs"
              gradient="from-[#f5b041]/25 to-[#d48817]/10"
              icon={<Sparkles size={20} />}
              onClick={() => onOpenCategory("original")}
            />
            <ExploreCard
              title="翻唱精选"
              sub="Cover Songs"
              gradient="from-[#7aa2f7]/25 to-[#3b63b8]/10"
              icon={<Mic2 size={20} />}
              onClick={() => onOpenCategory("cover")}
            />
            <ExploreCard
              title="歌回与现场"
              sub="Live & Stream Cuts"
              gradient="from-[#a78bfa]/25 to-[#7c3aed]/10"
              icon={<Radio size={20} />}
              onClick={() => onOpenCategory("live")}
            />
            <ExploreCard
              title="合作曲目"
              sub="Collaborations"
              gradient="from-[#4ade80]/25 to-[#1f9d55]/10"
              icon={<Music2 size={20} />}
              onClick={() => onOpenCategory("collab")}
            />
            <ExploreCard
              title="全站均分榜"
              sub="主观梯度排行榜"
              gradient="from-[#fb7185]/25 to-[#e11d48]/10"
              icon={<Award size={20} />}
              onClick={onOpenTierRankings}
            />
            <ExploreCard
              title="原唱歌手"
              sub="翻唱原唱索引"
              gradient="from-[#38bdf8]/25 to-[#0284c7]/10"
              icon={<Disc3 size={20} />}
              onClick={() => onOpenOriginalArtist("")}
            />
          </div>
        </div>
      ) : loading ? (
        <div className="py-12">
          <HoneyStarLoader label="正在搜索..." />
        </div>
      ) : result &&
        result.tracks.length === 0 &&
        result.albums.length === 0 &&
        result.original_artists.length === 0 ? (
        <p className="py-14 text-center text-xs text-[var(--text-secondary)]">
          没有找到与「{query}」匹配的歌曲、专辑或原唱
        </p>
      ) : (
        <div className="space-y-5">
          {result && result.tracks.length > 0 && (
            <section className="space-y-1.5">
              <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                曲目 ({result.tracks.length})
              </h3>
              {result.tracks.map((t) => (
                <TrackListItem key={t.id} track={t} queueContext={result.tracks} onMore={onTrackMore} />
              ))}
            </section>
          )}

          {result && result.albums.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                专辑 ({result.albums.length})
              </h3>
              <div className="grid grid-cols-2 gap-2.5">
                {result.albums.map((a) => {
                  const cover = api.resolveAssetUrl(a.cover_thumb_url || a.cover_full_url);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onOpenAlbum(a.id)}
                      className="hs-glass flex items-center gap-2.5 rounded-2xl p-2.5 text-left"
                    >
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-elevated)]">
                        {cover ? (
                          <img src={cover} alt={a.title} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
                            <Disc3 size={18} />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{a.title}</p>
                        <p className="truncate text-[11px] text-[var(--text-secondary)]">{a.track_count} 首</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {result && result.original_artists.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                原唱歌手 ({result.original_artists.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {result.original_artists.map((oa) => (
                  <button
                    key={oa.name}
                    type="button"
                    onClick={() => onOpenOriginalArtist(oa.name)}
                    className="min-h-[40px] rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)]"
                  >
                    {oa.name} · {oa.track_count}首
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};

const ExploreCard: React.FC<{
  title: string;
  sub: string;
  gradient: string;
  icon: React.ReactNode;
  onClick: () => void;
}> = ({ title, sub, gradient, icon, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex min-h-[86px] flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-gradient-to-br ${gradient} p-4 text-left shadow-sm active:scale-[0.98]`}
  >
    <span className="text-[var(--accent-honey)]">{icon}</span>
    <div className="mt-2">
      <p className="text-sm font-bold text-[var(--text-primary)]">{title}</p>
      <p className="text-[11px] text-[var(--text-secondary)]">{sub}</p>
    </div>
  </button>
);
