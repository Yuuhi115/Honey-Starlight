import React, { useEffect, useState } from "react";
import { HoneyStarLoader, type AlbumDetailResponse, type TrackSummary } from "@honey-starlight/shared";
import { ChevronLeft, Disc3, Download, MessageSquare, Play } from "lucide-react";
import { MobileCommentsSheet } from "../components/MobileCommentsSheet";
import { TrackListItem } from "../components/TrackListItem";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

interface AlbumDetailPageProps {
  albumId: string;
  onBack: () => void;
  onTrackMore: (track: TrackSummary) => void;
}

export const AlbumDetailPage: React.FC<AlbumDetailPageProps> = ({ albumId, onBack, onTrackMore }) => {
  const { api } = useAuth();
  const { playTrack, manualCacheTracks } = usePlayer();
  const { notify } = useToast();

  const [detail, setDetail] = useState<AlbumDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [commentsOpen, setCommentsOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void api
      .get<AlbumDetailResponse>(`/api/v1/albums/${albumId}`)
      .then((res) => {
        if (alive) setDetail(res);
      })
      .catch((err) => {
        if (alive) notify(err instanceof Error ? err.message : "加载专辑失败", "error");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [albumId, api, notify]);

  if (loading) {
    return (
      <div className="py-16">
        <HoneyStarLoader label="正在加载专辑..." />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="space-y-4 py-8 text-center">
        <p className="text-xs text-[var(--text-secondary)]">未找到该专辑</p>
        <button type="button" onClick={onBack} className="text-xs text-[var(--accent-honey)]">
          返回上一页
        </button>
      </div>
    );
  }

  const cover = api.resolveAssetUrl(detail.album.cover_full_url || detail.album.cover_thumb_url);

  return (
    <div className="space-y-5 pb-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-[42px] items-center gap-1 text-sm font-medium text-[var(--accent-honey)]"
      >
        <ChevronLeft size={18} /> 返回
      </button>

      <div className="flex flex-col items-center text-center">
        <div className="h-48 w-48 overflow-hidden rounded-[26px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-xl">
          {cover ? (
            <img src={cover} alt={detail.album.title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
              <Disc3 size={48} />
            </div>
          )}
        </div>
        <h1 className="mt-4 text-xl font-bold text-[var(--text-primary)]">{detail.album.title}</h1>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          {detail.album.release_date || detail.album.release_type} · 共 {detail.tracks.length} 首
        </p>
        {detail.album.description && (
          <p className="mt-2 max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
            {detail.album.description}
          </p>
        )}

        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {detail.tracks.length > 0 && (
            <button
              type="button"
              onClick={() => void playTrack(detail.tracks[0], detail.tracks)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--accent-honey)] px-5 text-xs font-semibold text-white shadow-sm"
            >
              <Play size={14} /> 播放整专
            </button>
          )}
          <button
            type="button"
            onClick={() => void manualCacheTracks(detail.tracks)}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)]"
          >
            <Download size={14} /> 缓存整专
          </button>
          <button
            type="button"
            onClick={() => setCommentsOpen(true)}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)]"
          >
            <MessageSquare size={14} /> 专辑评论 ({detail.comment_count})
          </button>
        </div>
      </div>

      <div className="space-y-1">
        {detail.tracks.map((track, idx) => (
          <TrackListItem
            key={track.id}
            track={track}
            index={idx}
            showIndex
            queueContext={detail.tracks}
            onMore={onTrackMore}
          />
        ))}
      </div>

      <MobileCommentsSheet
        open={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        targetType="album"
        targetId={detail.album.id}
        title={detail.album.title}
      />
    </div>
  );
};
