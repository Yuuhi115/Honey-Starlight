import React, { useEffect, useState } from "react";
import type { PlaylistSummary, TrackSummary } from "@honey-starlight/shared";
import {
  Award,
  Check,
  Disc3,
  Download,
  Heart,
  ListMusic,
  ListPlus,
  MessageSquare,
  Play,
  Plus,
} from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";
import { BottomSheet } from "./BottomSheet";

interface TrackActionSheetProps {
  track: TrackSummary | null;
  onClose: () => void;
  onOpenAlbum?: (albumId: string) => void;
  onOpenComments?: (track: TrackSummary) => void;
  onOpenTierRank?: (track: TrackSummary) => void;
  onFavoriteChanged?: (trackId: string, favorited: boolean) => void;
}

export const TrackActionSheet: React.FC<TrackActionSheetProps> = ({
  track,
  onClose,
  onOpenAlbum,
  onOpenComments,
  onOpenTierRank,
  onFavoriteChanged,
}) => {
  const { api } = useAuth();
  const { enqueueTrack, manualCacheTrack, cachedTrackIds, toggleFavorite } = usePlayer();
  const { notify } = useToast();

  const [pickingPlaylist, setPickingPlaylist] = useState(false);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingPl, setLoadingPl] = useState(false);

  useEffect(() => {
    if (!track) {
      setPickingPlaylist(false);
    }
  }, [track]);

  const loadPlaylists = async () => {
    setPickingPlaylist(true);
    setLoadingPl(true);
    try {
      const res = await api.get<{ items: PlaylistSummary[] }>("/api/v1/playlists");
      setPlaylists(res.items);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载歌单失败", "error");
      setPickingPlaylist(false);
    } finally {
      setLoadingPl(false);
    }
  };

  const addToPlaylist = async (pl: PlaylistSummary) => {
    if (!track) return;
    try {
      await api.post(`/api/v1/playlists/${pl.id}/tracks`, { track_ids: [track.id] });
      notify(`已加入歌单「${pl.name}」`, "success");
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : "加入歌单失败", "error");
    }
  };

  if (!track) return null;
  const cached = cachedTrackIds.has(track.id);

  return (
    <BottomSheet
      open={Boolean(track)}
      onClose={onClose}
      title={pickingPlaylist ? "选择目标歌单" : track.title}
      subtitle={
        pickingPlaylist
          ? `将「${track.title}」加入云端歌单`
          : track.original_artist
            ? `${track.artist} · 原唱 ${track.original_artist}`
            : track.album_title || track.artist
      }
    >
      {pickingPlaylist ? (
        <div className="space-y-2 pb-2">
          {loadingPl ? (
            <p className="py-6 text-center text-xs text-[var(--text-secondary)]">正在加载歌单...</p>
          ) : playlists.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
              还没有云端歌单，请先在「曲库 → 我的歌单」中创建
            </p>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => void addToPlaylist(pl)}
                className="flex min-h-[48px] w-full items-center justify-between rounded-2xl bg-[var(--bg-elevated)] px-4 py-3 text-left text-sm font-medium text-[var(--text-primary)] active:opacity-80"
              >
                <span className="flex items-center gap-2.5 truncate">
                  <ListMusic size={17} className="shrink-0 text-[var(--accent-honey)]" />
                  <span className="truncate">{pl.name}</span>
                </span>
                <Plus size={16} className="shrink-0 text-[var(--text-secondary)]" />
              </button>
            ))
          )}
          <button
            type="button"
            onClick={() => setPickingPlaylist(false)}
            className="mt-2 min-h-[44px] w-full rounded-2xl border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)]"
          >
            返回曲目操作
          </button>
        </div>
      ) : (
        <div className="space-y-1.5 pb-2">
          <ActionRow
            icon={<Play size={18} />}
            label="下一首播放"
            onClick={() => {
              enqueueTrack(track, true);
              onClose();
            }}
          />
          <ActionRow
            icon={<ListPlus size={18} />}
            label="加入播放队列"
            onClick={() => {
              enqueueTrack(track, false);
              onClose();
            }}
          />
          <ActionRow
            icon={
              <Heart
                size={18}
                className={track.is_favorited ? "fill-[var(--accent-honey)] text-[var(--accent-honey)]" : ""}
              />
            }
            label={track.is_favorited ? "取消收藏" : "收藏到「我喜欢的」"}
            onClick={async () => {
              const nextFav = await toggleFavorite(track);
              onFavoriteChanged?.(track.id, nextFav);
              onClose();
            }}
          />
          <ActionRow
            icon={<ListMusic size={18} />}
            label="添加到云端歌单"
            onClick={() => void loadPlaylists()}
          />
          <ActionRow
            icon={cached ? <Check size={18} className="text-[var(--status-success)]" /> : <Download size={18} />}
            label={cached ? "已离线缓存（可无网播放）" : "下载到本地离线缓存"}
            onClick={() => {
              void manualCacheTrack(track);
              onClose();
            }}
          />
          {onOpenComments && (
            <ActionRow
              icon={<MessageSquare size={18} />}
              label="查看 / 发表曲目评论"
              onClick={() => {
                onClose();
                onOpenComments(track);
              }}
            />
          )}
          {onOpenTierRank && (
            <ActionRow
              icon={<Award size={18} />}
              label="去个人梯度表为这首歌评分"
              onClick={() => {
                onClose();
                onOpenTierRank(track);
              }}
            />
          )}
          {track.album_id && onOpenAlbum && (
            <ActionRow
              icon={<Disc3 size={18} />}
              label={`查看所属专辑：${track.album_title || "专辑详情"}`}
              onClick={() => {
                onClose();
                onOpenAlbum(track.album_id!);
              }}
            />
          )}
        </div>
      )}
    </BottomSheet>
  );
};

const ActionRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}> = ({ icon, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex min-h-[48px] w-full items-center gap-3.5 rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium text-[var(--text-primary)] active:bg-[var(--bg-elevated)]"
  >
    <span className="shrink-0 text-[var(--accent-honey)]">{icon}</span>
    <span className="truncate">{label}</span>
  </button>
);
