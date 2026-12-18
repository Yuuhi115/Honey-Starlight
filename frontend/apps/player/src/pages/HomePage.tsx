import React, { useEffect, useState } from "react";
import {
  EmptyState,
  HoneyStarLoader,
  type AlbumSummary,
  type PaginatedResponse,
  type TrackSummary,
} from "@honey-starlight/shared";
import { Disc3, Play, RefreshCw, Shuffle } from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useRemoteTheme } from "../state/RemoteThemeContext";

interface HomePageProps {
  onOpenAlbum: (albumId: string) => void;
  onAddToPlaylist: (track: TrackSummary) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onOpenAlbum, onAddToPlaylist }) => {
  const { api } = useAuth();
  const { playTrack } = usePlayer();
  const { themeConfig } = useRemoteTheme();
  const heroImageUrl = api.resolveAssetUrl(themeConfig.hero_image_url);
  const heroOverlayOpacity = Math.max(0, Math.min(0.9, themeConfig.hero_overlay_opacity ?? 0.45));
  const isCreamOverlay = Boolean(heroImageUrl) && themeConfig.hero_overlay_color === "cream";
  const useDarkHeroText = isCreamOverlay && heroOverlayOpacity >= 0.35;
  const overlayRgb = isCreamOverlay ? "250, 246, 239" : "11, 16, 32";
  const heroOverlayBg = `linear-gradient(90deg, rgba(${overlayRgb}, ${heroOverlayOpacity}) 0%, rgba(${overlayRgb}, ${(heroOverlayOpacity * 0.72).toFixed(3)}) 52%, rgba(${overlayRgb}, ${(heroOverlayOpacity * 0.28).toFixed(3)}) 100%)`;
  const [latestTracks, setLatestTracks] = useState<TrackSummary[]>([]);
  const [roamPoolTracks, setRoamPoolTracks] = useState<TrackSummary[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [recentTracks, setRecentTracks] = useState<TrackSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [tracksRes, albumsRes, recentRes] = await Promise.all([
        api.get<PaginatedResponse<TrackSummary>>("/api/v1/tracks?page=1&page_size=20&sort=newest"),
        api.get<{ items: AlbumSummary[]; total: number }>("/api/v1/albums"),
        api.get<{ items: TrackSummary[] } | TrackSummary[]>("/api/v1/history/plays?limit=10").catch(() => []),
      ]);
      setRoamPoolTracks(tracksRes.items);
      setLatestTracks(tracksRes.items.slice(0, 5));
      setAlbums(albumsRes.items.slice(0, 6));
      setRecentTracks(Array.isArray(recentRes) ? recentRes : recentRes.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载首页数据失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleRandomMidnight = () => {
    const source = roamPoolTracks.length > 0 ? roamPoolTracks : latestTracks;
    if (source.length === 0) return;
    const shuffled = [...source].sort(() => Math.random() - 0.5);
    void playTrack(shuffled[0], shuffled);
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <HoneyStarLoader label="正在点亮深夜星光..." />
      </div>
    );
  }

  if (error) {
    return (
      <EmptyState
        title="首页加载失败"
        description={error}
        action={
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-4 py-2 text-xs font-semibold text-[#0b1020]"
          >
            <RefreshCw size={13} /> 重试
          </button>
        }
      />
    );
  }

  return (
    <div className="space-y-8 pb-6">
      <section className="relative overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-gradient-to-br from-[#162044] via-[#121933] to-[#2a1f2d] p-7 shadow-xl">
        {heroImageUrl && (
          <>
            <img
              src={heroImageUrl}
              alt={themeConfig.hero_title}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-100"
            />
            {heroOverlayOpacity > 0 && (
              <div
                className="pointer-events-none absolute inset-0 transition-all duration-300"
                style={{ background: heroOverlayBg }}
              />
            )}
          </>
        )}
        {!heroImageUrl && (
          <div className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-[var(--accent-honey)]/20 blur-3xl" />
        )}
        <div className="relative z-10 max-w-xl">
          <span
            className={`inline-block rounded-full px-3 py-1 text-[11px] font-medium ${
              useDarkHeroText
                ? "bg-[#1e2235]/10 text-[#9a5e08] backdrop-blur-sm"
                : "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)] backdrop-blur-sm"
            }`}
          >
            {themeConfig.app_name || "Honey & Starlight"} · HACHI
          </span>
          <h1
            className={`mt-3 text-2xl font-bold tracking-wide ${
              useDarkHeroText ? "text-[#1e2235]" : "text-[#f4f6fb] drop-shadow-sm"
            }`}
          >
            {themeConfig.hero_title || "Midnight Singing Stream"}
          </h1>
          <p
            className={`mt-2 text-xs leading-relaxed ${
              useDarkHeroText ? "text-[#3f465e]" : "text-[#e1e7f7] drop-shadow-sm"
            }`}
          >
            {themeConfig.hero_subtitle ||
              "在深夜星光与暖琥珀蜂蜜旋律里慢慢听歌。全部曲库支持本地离线缓存与无损进度拖拽。"}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={latestTracks.length === 0}
              onClick={handleRandomMidnight}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent-honey)] px-4 py-2 text-xs font-semibold text-[#0b1020] shadow-sm transition hover:bg-[var(--accent-honey-hover)] disabled:opacity-40"
            >
              <Shuffle size={14} /> 随机漫游深夜歌单
            </button>
            {latestTracks[0] && (
              <button
                type="button"
                onClick={() => void playTrack(latestTracks[0], latestTracks)}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium backdrop-blur-sm transition hover:border-[var(--accent-honey)] ${
                  useDarkHeroText
                    ? "border-[#1e2235]/25 bg-white/55 text-[#1e2235]"
                    : "border-white/25 bg-black/25 text-white"
                }`}
              >
                <Play size={14} /> 播放最新上架
              </button>
            )}
          </div>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">最新上架曲目</h2>
          <span className="text-xs text-[var(--text-secondary)]">最新 {latestTracks.length} 首</span>
        </div>
        {latestTracks.length === 0 ? (
          <EmptyState title="曲库暂时为空" description="请先在管理员端（Honey & Starlight Studio）采集或上传并上架歌曲。" />
        ) : (
          <div className="space-y-1">
            {latestTracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                queueContext={latestTracks}
                onAddToPlaylist={onAddToPlaylist}
                onFavoriteChanged={(id, fav) =>
                  setLatestTracks((prev) =>
                    prev.map((item) => (item.id === id ? { ...item, is_favorited: fav } : item))
                  )
                }
              />
            ))}
          </div>
        )}
      </section>

      {albums.length > 0 && (
        <section>
          <h2 className="mb-3 text-base font-semibold text-[var(--text-primary)]">精选专辑</h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            {albums.map((album) => {
              const cover = api.resolveAssetUrl(album.cover_thumb_url);
              return (
                <button
                  key={album.id}
                  type="button"
                  onClick={() => onOpenAlbum(album.id)}
                  className="hs-glass group flex flex-col overflow-hidden rounded-2xl p-2.5 text-left transition hover:-translate-y-0.5 hover:border-[var(--accent-honey)]/50"
                >
                  <div className="aspect-square w-full overflow-hidden rounded-xl bg-[var(--bg-elevated)]">
                    {cover ? (
                      <img src={cover} alt={album.title} className="h-full w-full object-cover transition group-hover:scale-105" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
                        <Disc3 size={28} />
                      </div>
                    )}
                  </div>
                  <p className="mt-2.5 truncate text-xs font-medium text-[var(--text-primary)]">
                    {album.title}
                  </p>
                  <p className="truncate text-[11px] text-[var(--text-secondary)]">
                    {album.release_date ?? "未知日期"} · {album.track_count} 首
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {recentTracks.length > 0 && (
        <section>
          <h2 className="mb-3 text-base font-semibold text-[var(--text-primary)]">最近播放</h2>
          <div className="space-y-1">
            {recentTracks.map((track, idx) => (
              <TrackRow
                key={`${track.id}-${idx}`}
                track={track}
                index={idx}
                queueContext={recentTracks}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
