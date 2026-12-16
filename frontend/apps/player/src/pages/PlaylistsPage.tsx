import React, { useEffect, useState } from "react";
import {
  buildM3UContent,
  EmptyState,
  HoneyStarLoader,
  type PaginatedResponse,
  type PlaylistDetail,
  type PlaylistSummary,
  type TrackSummary,
} from "@honey-starlight/shared";
import { Download, FileDown, Play, Plus, Trash2 } from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

export const FavoritesPage: React.FC<{ onAddToPlaylist: (track: TrackSummary) => void }> = ({
  onAddToPlaylist,
}) => {
  const { api } = useAuth();
  const { playTrack, manualCacheTracks } = usePlayer();
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const loadFavorites = async () => {
    setLoading(true);
    try {
      const res = await api.get<PaginatedResponse<TrackSummary>>("/api/v1/favorites?page=1&page_size=100");
      setTracks(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFavorites();
  }, []);

  if (loading) {
    return (
      <div className="py-16">
        <HoneyStarLoader label="正在加载收藏..." />
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">我喜欢的</h1>
          <p className="text-xs text-[var(--text-secondary)]">共 {tracks.length} 首收藏曲目</p>
        </div>
        {tracks.length > 0 && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void playTrack(tracks[0], tracks)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3.5 py-2 text-xs font-semibold text-[#0b1020]"
            >
              <Play size={13} /> 播放全部
            </button>
            <button
              type="button"
              onClick={() => void manualCacheTracks(tracks)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-xs text-[var(--text-primary)]"
            >
              <Download size={13} /> 全部缓存
            </button>
          </div>
        )}
      </div>

      {tracks.length === 0 ? (
        <EmptyState title="还没有收藏任何歌曲" description="点击曲目右侧的爱心即可加入这里。" />
      ) : (
        <div className="space-y-1">
          {tracks.map((track, idx) => (
            <TrackRow
              key={track.id}
              track={track}
              index={idx}
              queueContext={tracks}
              onAddToPlaylist={onAddToPlaylist}
              onFavoriteChanged={(id, fav) => {
                if (!fav) setTracks((prev) => prev.filter((item) => item.id !== id));
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const PlaylistsPage: React.FC = () => {
  const { api } = useAuth();
  const { playTrack } = usePlayer();
  const { notify } = useToast();

  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PlaylistDetail | null>(null);
  const [newName, setNewName] = useState("");
  const [loading, setLoading] = useState(true);

  const loadPlaylists = async () => {
    setLoading(true);
    try {
      const res = await api.get<{ items: PlaylistSummary[] } | PlaylistSummary[]>("/api/v1/playlists");
      const list = Array.isArray(res) ? res : res.items ?? [];
      setPlaylists(list);
      if (list.length > 0 && !selectedId) {
        setSelectedId(list[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPlaylists();
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    api
      .get<PlaylistDetail>(`/api/v1/playlists/${selectedId}`)
      .then((d) => setDetail(d))
      .catch(() => setDetail(null));
  }, [api, selectedId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const created = await api.post<PlaylistSummary>("/api/v1/playlists", {
        name: newName.trim(),
        description: "",
      });
      setPlaylists((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setNewName("");
      notify(`已创建歌单「${created.name}」`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "创建歌单失败", "error");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/api/v1/playlists/${id}`);
      setPlaylists((prev) => prev.filter((p) => p.id !== id));
      if (selectedId === id) {
        setSelectedId(null);
        setDetail(null);
      }
      notify("歌单已删除", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  const handleExportM3U = () => {
    if (!detail) return;
    const content = buildM3UContent(detail.name, detail.tracks);
    const blob = new Blob([content], { type: "audio/x-mpegurl;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${detail.name}.m3u8`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`已导出 ${detail.name}.m3u8`, "success");
  };

  const handleRemoveTrack = async (trackId: string) => {
    if (!detail) return;
    await api.delete(`/api/v1/playlists/${detail.id}/tracks/${trackId}`);
    setDetail({ ...detail, tracks: detail.tracks.filter((t) => t.id !== trackId) });
    notify("已从歌单移出", "info");
  };

  if (loading) {
    return (
      <div className="py-16">
        <HoneyStarLoader label="正在加载歌单..." />
      </div>
    );
  }

  return (
    <div className="grid h-full grid-cols-1 gap-5 pb-6 md:grid-cols-12">
      <div className="hs-glass flex flex-col rounded-2xl p-4 md:col-span-4">
        <h1 className="text-base font-semibold text-[var(--text-primary)]">我的歌单</h1>
        <form onSubmit={handleCreate} className="mt-3 flex gap-2">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="新建歌单名称..."
            className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs outline-none focus:border-[var(--accent-honey)]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-honey)] px-3 py-1.5 text-xs font-semibold text-[#0b1020]"
          >
            <Plus size={13} /> 新建
          </button>
        </form>

        <div className="mt-4 flex-1 space-y-1.5 overflow-y-auto">
          {playlists.map((pl) => (
            <div
              key={pl.id}
              onClick={() => setSelectedId(pl.id)}
              className={`flex cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs transition ${
                selectedId === pl.id
                  ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              }`}
            >
              <span className="truncate font-medium">{pl.name}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDelete(pl.id);
                }}
                className="rounded p-1 text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="md:col-span-8">
        {!detail ? (
          <EmptyState title="选择一个歌单查看曲目" description="也可以点击左侧输入框创建一个全新的深夜歌单。" />
        ) : (
          <div className="space-y-4">
            <div className="hs-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
              <div>
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">{detail.name}</h2>
                <p className="text-xs text-[var(--text-secondary)]">共 {detail.tracks.length} 首曲目</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={detail.tracks.length === 0}
                  onClick={() => void playTrack(detail.tracks[0], detail.tracks)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3.5 py-2 text-xs font-semibold text-[#0b1020] disabled:opacity-40"
                >
                  <Play size={13} /> 播放歌单
                </button>
                <button
                  type="button"
                  disabled={detail.tracks.length === 0}
                  onClick={handleExportM3U}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent-star)]"
                >
                  <FileDown size={13} /> 导出 M3U
                </button>
              </div>
            </div>

            {detail.tracks.length === 0 ? (
              <EmptyState title="歌单还是空的" description="在曲库或首页点击曲目行的「+歌单」即可添加。" />
            ) : (
              <div className="space-y-1">
                {detail.tracks.map((track, idx) => (
                  <div key={track.id} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <TrackRow track={track} index={idx} queueContext={detail.tracks} />
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemoveTrack(track.id)}
                      className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                      title="移出歌单"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
