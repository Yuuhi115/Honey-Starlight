import React, { useEffect, useState } from "react";
import {
  HoneyStarLoader,
  type AlbumSummary,
  type PaginatedResponse,
  type TrackSummary,
} from "@honey-starlight/shared";
import { Award, Disc3, Download, Mic2, Play, Shuffle, Sparkles } from "lucide-react";
import { TrackListItem } from "../components/TrackListItem";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useRemoteTheme } from "../state/RemoteThemeContext";
import { useToast } from "../state/ToastContext";

interface HomePageProps {
  onOpenAlbum: (albumId: string) => void;
  onOpenTierRankings: () => void;
  onOpenOriginalArtists: () => void;
  onOpenCache: () => void;
  onTrackMore: (track: TrackSummary) => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  onOpenAlbum,
  onOpenTierRankings,
  onOpenOriginalArtists,
  onOpenCache,
  onTrackMore,
}) => {
  const { api } = useAuth();
  const { recentTracks, playTrack } = usePlayer();
  const { themeConfig } = useRemoteTheme();
  const { notify } = useToast();

  const [latestTracks, setLatestTracks] = useState<TrackSummary[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void Promise.all([
      api.get<PaginatedResponse<TrackSummary>>("/api/v1/tracks?page=1&page_size=5&sort=latest"),
      api.get<{ items: AlbumSummary[] }>("/api/v1/albums"),
    ])
      .then(([trackRes, albumRes]) => {
        if (!alive) return;
        setLatestTracks(trackRes.items.slice(0, 5));
        setAlbums(albumRes.items.slice(0, 12));
      })
      .catch((err) => {
        if (alive) notify(err instanceof Error ? err.message : "加载首页失败", "error");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, notify]);

  const handleRandomRoam = async () => {
    try {
      const res = await api.get<PaginatedResponse<TrackSummary>>("/api/v1/tracks?page=1&page_size=60");
      if (res.items.length === 0) {
        notify("曲库暂无可播放曲目", "info");
        return;
      }
      const shuffled = [...res.items].sort(() => Math.random() - 0.5);
      await playTrack(shuffled[0], shuffled);
    } catch (err) {
      notify(err instanceof Error ? err.message : "开启随机漫游失败", "error");
    }
  };

  const heroImageUrl = api.resolveAssetUrl(themeConfig.hero_image_url);
  const isCreamOverlay = themeConfig.hero_overlay_color === "cream";
  const overlayAlpha = Math.max(0, Math.min(0.9, themeConfig.hero_overlay_opacity ?? 0.4));

  return (
    <div className="space-y-6 pb-8">
      {/* HACHI Hero Visual Card */}
      <div className="relative overflow-hidden rounded-[26px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-md">
        {heroImageUrl && (
          <img
            src={heroImageUrl}
            alt="Hero"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: heroImageUrl
              ? isCreamOverlay
                ? `linear-gradient(135deg, rgba(250,245,235,${Math.min(0.95, overlayAlpha + 0.18)}), rgba(244,234,214,${overlayAlpha}))`
                : `linear-gradient(135deg, rgba(11,16,32,${Math.min(0.95, overlayAlpha + 0.2)}), rgba(18,25,51,${overlayAlpha}))`
              : "linear-gradient(135deg, rgba(245,176,65,0.22), rgba(212,136,23,0.08))",
          }}
        />
        <div className="relative z-10 p-5">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              heroImageUrl && !isCreamOverlay
                ? "bg-white/15 text-[#f5b041]"
                : "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
            }`}
          >
            <Sparkles size={12} /> {themeConfig.app_name || "Honey & Starlight"}
          </span>
          <h2
            className={`mt-3 text-xl font-bold leading-snug ${
              heroImageUrl && !isCreamOverlay ? "text-white" : "text-[var(--text-primary)]"
            }`}
          >
            {themeConfig.hero_title || "Midnight Singing Stream"}
          </h2>
          <p
            className={`mt-1 line-clamp-2 text-xs leading-relaxed ${
              heroImageUrl && !isCreamOverlay ? "text-white/80" : "text-[var(--text-secondary)]"
            }`}
          >
            {themeConfig.hero_subtitle}
          </p>
          <div className="mt-4 flex gap-2.5">
            <button
              type="button"
              onClick={() => void handleRandomRoam()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--accent-honey)] px-4 text-xs font-semibold text-white shadow-sm active:scale-95"
            >
              <Shuffle size={14} /> 随机漫游
            </button>
            {latestTracks[0] && (
              <button
                type="button"
                onClick={() => void playTrack(latestTracks[0], latestTracks)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)]/90 px-4 text-xs font-semibold text-[var(--text-primary)] active:scale-95"
              >
                <Play size={14} /> 播放最新
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Spotify-style 2x2 Quick Shortcuts */}
      <div className="grid grid-cols-2 gap-2.5">
        <QuickCard
          icon={<Shuffle size={18} />}
          label="深夜漫游"
          sub="全曲库随机连播"
          onClick={() => void handleRandomRoam()}
        />
        <QuickCard
          icon={<Award size={18} />}
          label="梯度排行"
          sub="我的评分与均分榜"
          onClick={onOpenTierRankings}
        />
        <QuickCard
          icon={<Mic2 size={18} />}
          label="原唱索引"
          sub="按翻唱原唱浏览"
          onClick={onOpenOriginalArtists}
        />
        <QuickCard
          icon={<Download size={18} />}
          label="离线缓存"
          sub="无网照样听歌"
          onClick={onOpenCache}
        />
      </div>

      {loading ? (
        <div className="py-10">
          <HoneyStarLoader label="正在加载音乐馆..." />
        </div>
      ) : (
        <>
          {/* Latest 5 Tracks */}
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-base font-bold text-[var(--text-primary)]">最新上架</h3>
              <span className="text-xs text-[var(--text-secondary)]">精选最新 5 首</span>
            </div>
            <div className="space-y-1">
              {latestTracks.map((t) => (
                <TrackListItem
                  key={t.id}
                  track={t}
                  queueContext={latestTracks}
                  onMore={onTrackMore}
                />
              ))}
            </div>
          </section>

          {/* Featured Albums Horizontal Scroll */}
          {albums.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-base font-bold text-[var(--text-primary)]">精选专辑</h3>
                <span className="text-xs text-[var(--text-secondary)]">左右滑动浏览</span>
              </div>
              <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
                {albums.map((album) => {
                  const cover = api.resolveAssetUrl(album.cover_thumb_url || album.cover_full_url);
                  return (
                    <button
                      key={album.id}
                      type="button"
                      onClick={() => onOpenAlbum(album.id)}
                      className="w-32 shrink-0 text-left active:scale-[0.98]"
                    >
                      <div className="aspect-square w-32 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-sm">
                        {cover ? (
                          <img src={cover} alt={album.title} loading="lazy" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
                            <Disc3 size={28} />
                          </div>
                        )}
                      </div>
                      <p className="mt-2 truncate text-xs font-semibold text-[var(--text-primary)]">
                        {album.title}
                      </p>
                      <p className="truncate text-[11px] text-[var(--text-secondary)]">
                        {album.track_count} 首 · {album.release_date || "专辑"}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Recent Played */}
          {recentTracks.length > 0 && (
            <section className="space-y-2">
              <h3 className="px-1 text-base font-bold text-[var(--text-primary)]">最近播放</h3>
              <div className="space-y-1">
                {recentTracks.slice(0, 6).map((t) => (
                  <TrackListItem
                    key={t.id}
                    track={t}
                    queueContext={recentTracks}
                    onMore={onTrackMore}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};

const QuickCard: React.FC<{
  icon: React.ReactNode;
  label: string;
  sub: string;
  onClick: () => void;
}> = ({ icon, label, sub, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="hs-glass flex min-h-[62px] items-center gap-3 rounded-2xl px-3.5 py-3 text-left shadow-sm active:scale-[0.98]"
  >
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
      {icon}
    </div>
    <div className="min-w-0">
      <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{label}</p>
      <p className="truncate text-[11px] text-[var(--text-secondary)]">{sub}</p>
    </div>
  </button>
);
