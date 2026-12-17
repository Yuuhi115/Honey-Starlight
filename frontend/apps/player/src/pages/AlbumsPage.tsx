import React, { useEffect, useState } from "react";
import {
  EmptyState,
  HoneyStarLoader,
  RELEASE_TYPE_LABELS,
  type AlbumDetailResponse,
  type AlbumSummary,
  type TrackSummary,
} from "@honey-starlight/shared";
import { ArrowLeft, Disc3, Download, Play } from "lucide-react";
import { CommentsSection } from "../components/CommentsSection";
import { TrackRow } from "../components/TrackRow";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";

interface AlbumsPageProps {
  selectedAlbumId: string | null;
  onSelectAlbum: (id: string | null) => void;
  onAddToPlaylist: (track: TrackSummary) => void;
}

export const AlbumsPage: React.FC<AlbumsPageProps> = ({
  selectedAlbumId,
  onSelectAlbum,
  onAddToPlaylist,
}) => {
  const { api } = useAuth();
  const { playTrack, manualCacheTracks } = usePlayer();
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [detail, setDetail] = useState<AlbumDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        if (selectedAlbumId) {
          const res = await api.get<AlbumDetailResponse>(`/api/v1/albums/${selectedAlbumId}`);
          setDetail(res);
        } else {
          setDetail(null);
          const res = await api.get<{ items: AlbumSummary[]; total: number }>("/api/v1/albums");
          setAlbums(res.items);
        }
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [api, selectedAlbumId]);

  if (loading) {
    return (
      <div className="py-16">
        <HoneyStarLoader label="正在加载专辑..." />
      </div>
    );
  }

  if (selectedAlbumId && detail) {
    const cover = api.resolveAssetUrl(detail.album.cover_full_url ?? detail.album.cover_thumb_url);
    return (
      <div className="space-y-6 pb-6">
        <button
          type="button"
          onClick={() => onSelectAlbum(null)}
          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-honey)]"
        >
          <ArrowLeft size={14} /> 返回专辑列表
        </button>

        <div className="hs-glass flex flex-col gap-6 rounded-3xl p-6 md:flex-row md:items-end">
          <div className="h-44 w-44 shrink-0 overflow-hidden rounded-2xl bg-[var(--bg-elevated)] shadow-lg">
            {cover ? (
              <img src={cover} alt={detail.album.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
                <Disc3 size={48} />
              </div>
            )}
          </div>
          <div className="flex-1">
            <span className="rounded-full bg-[var(--accent-honey-soft)] px-2.5 py-0.5 text-[11px] text-[var(--accent-honey)]">
              {RELEASE_TYPE_LABELS[detail.album.release_type]}
            </span>
            <h1 className="mt-2 text-2xl font-bold text-[var(--text-primary)]">{detail.album.title}</h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              发行日期：{detail.album.release_date ?? "未知"} · 共 {detail.tracks.length} 首曲目
            </p>
            {detail.album.description && (
              <p className="mt-3 max-w-2xl text-xs leading-relaxed text-[var(--text-secondary)]">
                {detail.album.description}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={detail.tracks.length === 0}
                onClick={() => void playTrack(detail.tracks[0], detail.tracks)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-4 py-2 text-xs font-semibold text-[#0b1020] disabled:opacity-40"
              >
                <Play size={14} /> 播放整张专辑
              </button>
              <button
                type="button"
                disabled={detail.tracks.length === 0}
                onClick={() => void manualCacheTracks(detail.tracks)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-4 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent-star)] hover:text-[var(--accent-star)] disabled:opacity-40"
              >
                <Download size={14} /> 一键缓存整专
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-1">
          {detail.tracks.length === 0 ? (
            <EmptyState title="该专辑暂无已上架曲目" />
          ) : (
            detail.tracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                queueContext={detail.tracks}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))
          )}
        </div>

        <section className="hs-glass rounded-3xl p-5">
          <CommentsSection
            key={detail.album.id}
            targetType="album"
            targetId={detail.album.id}
          />
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-6">
      <h1 className="text-xl font-semibold text-[var(--text-primary)]">专辑</h1>
      {albums.length === 0 ? (
        <EmptyState title="暂无专辑" description="管理员可在 Honey & Starlight Studio 中创建专辑并关联曲目。" />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {albums.map((album) => {
            const cover = api.resolveAssetUrl(album.cover_thumb_url);
            return (
              <button
                key={album.id}
                type="button"
                onClick={() => onSelectAlbum(album.id)}
                className="hs-glass group flex flex-col overflow-hidden rounded-2xl p-3 text-left transition hover:-translate-y-0.5 hover:border-[var(--accent-honey)]/50"
              >
                <div className="aspect-square w-full overflow-hidden rounded-xl bg-[var(--bg-elevated)]">
                  {cover ? (
                    <img src={cover} alt={album.title} className="h-full w-full object-cover transition group-hover:scale-105" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
                      <Disc3 size={34} />
                    </div>
                  )}
                </div>
                <p className="mt-3 truncate text-sm font-medium text-[var(--text-primary)]">{album.title}</p>
                <p className="truncate text-xs text-[var(--text-secondary)]">
                  {album.release_date ?? "未知"} · {album.track_count} 首
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
