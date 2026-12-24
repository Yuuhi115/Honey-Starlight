import React, { useCallback, useEffect, useState } from "react";
import {
  CATEGORY_LABELS,
  HoneyStarLoader,
  type AlbumSummary,
  type OriginalArtistItem,
  type PaginatedResponse,
  type PlaylistDetail,
  type PlaylistSummary,
  type TrackCategory,
  type TrackSummary,
} from "@honey-starlight/shared";
import { ChevronLeft, Disc3, Download, ListMusic, Mic2, Play, Plus, Trash2 } from "lucide-react";
import { TrackListItem } from "../components/TrackListItem";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

export type LibrarySubTab = "tracks" | "playlists" | "favorites" | "albums" | "artists";

interface LibraryPageProps {
  initialTab?: LibrarySubTab;
  initialCategory?: TrackCategory | "all";
  initialArtist?: string | null;
  onOpenAlbum: (albumId: string) => void;
  onTrackMore: (track: TrackSummary) => void;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({
  initialTab = "tracks",
  initialCategory = "all",
  initialArtist = null,
  onOpenAlbum,
  onTrackMore,
}) => {
  const { api } = useAuth();
  const { playTrack, manualCacheTracks } = usePlayer();
  const { notify } = useToast();

  const [tab, setTab] = useState<LibrarySubTab>(initialTab);
  const [category, setCategory] = useState<TrackCategory | "all">(initialCategory);
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [favorites, setFavorites] = useState<TrackSummary[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [activePlaylist, setActivePlaylist] = useState<PlaylistDetail | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [artists, setArtists] = useState<OriginalArtistItem[]>([]);
  const [selectedArtist, setSelectedArtist] = useState<string | null>(initialArtist);
  const [artistTracks, setArtistTracks] = useState<TrackSummary[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setCategory(initialCategory);
  }, [initialCategory]);

  useEffect(() => {
    if (initialArtist !== undefined) setSelectedArtist(initialArtist);
  }, [initialArtist]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === "tracks") {
        const params = new URLSearchParams({ page: "1", page_size: "120", sort: "latest" });
        if (category !== "all") params.set("category", category);
        const res = await api.get<PaginatedResponse<TrackSummary>>(`/api/v1/tracks?${params.toString()}`);
        setTracks(res.items);
      } else if (tab === "favorites") {
        const res = await api.get<PaginatedResponse<TrackSummary>>("/api/v1/favorites?page=1&page_size=120");
        setFavorites(res.items);
      } else if (tab === "playlists") {
        const res = await api.get<{ items: PlaylistSummary[] }>("/api/v1/playlists");
        setPlaylists(res.items);
      } else if (tab === "albums") {
        const res = await api.get<{ items: AlbumSummary[] }>("/api/v1/albums");
        setAlbums(res.items);
      } else if (tab === "artists") {
        const res = await api.get<{ items: OriginalArtistItem[] }>("/api/v1/original-artists");
        setArtists(res.items);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载曲库失败", "error");
    } finally {
      setLoading(false);
    }
  }, [api, category, notify, tab]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (tab !== "artists" || !selectedArtist) return;
    void api
      .get<PaginatedResponse<TrackSummary>>(
        `/api/v1/tracks?page=1&page_size=100&original_artist=${encodeURIComponent(selectedArtist)}`
      )
      .then((res) => setArtistTracks(res.items))
      .catch(() => setArtistTracks([]));
  }, [api, selectedArtist, tab]);

  const openPlaylist = async (plId: string) => {
    try {
      const detail = await api.get<PlaylistDetail>(`/api/v1/playlists/${plId}`);
      setActivePlaylist(detail);
    } catch (err) {
      notify(err instanceof Error ? err.message : "打开歌单失败", "error");
    }
  };

  const createPlaylist = async () => {
    const name = newPlaylistName.trim();
    if (!name) return;
    try {
      await api.post("/api/v1/playlists", { name });
      setNewPlaylistName("");
      notify(`已创建歌单「${name}」`, "success");
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "创建歌单失败", "error");
    }
  };

  const deletePlaylist = async (plId: string) => {
    try {
      await api.delete(`/api/v1/playlists/${plId}`);
      setActivePlaylist(null);
      notify("歌单已删除", "info");
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  return (
    <div className="space-y-4 pb-8">
      <div className="space-y-2.5">
        <h1 className="text-xl font-bold text-[var(--text-primary)]">音乐库</h1>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {(
            [
              ["tracks", "全部曲目"],
              ["playlists", "我的歌单"],
              ["favorites", "我喜欢的"],
              ["albums", "专辑"],
              ["artists", "原唱索引"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                setActivePlaylist(null);
                if (key !== "artists") setSelectedArtist(null);
              }}
              className={`min-h-[38px] shrink-0 rounded-full px-4 text-xs font-semibold transition ${
                tab === key
                  ? "bg-[var(--accent-honey)] text-white shadow-sm"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "tracks" && (
        <div className="space-y-3">
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
            {(["all", "original", "cover", "live", "collab"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-[34px] shrink-0 rounded-xl px-3 text-xs font-medium ${
                  category === cat
                    ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                    : "bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                }`}
              >
                {cat === "all" ? "全部" : CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
          {loading ? (
            <div className="py-12">
              <HoneyStarLoader label="正在加载曲库..." />
            </div>
          ) : (
            <div className="space-y-1">
              {tracks.map((t) => (
                <TrackListItem key={t.id} track={t} queueContext={tracks} onMore={onTrackMore} />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "favorites" && (
        <div className="space-y-3">
          {favorites.length > 0 && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void playTrack(favorites[0], favorites)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--accent-honey)] px-4 text-xs font-semibold text-white"
              >
                <Play size={14} /> 播放全部 ({favorites.length})
              </button>
              <button
                type="button"
                onClick={() => void manualCacheTracks(favorites)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)]"
              >
                <Download size={14} /> 全部缓存
              </button>
            </div>
          )}
          {loading ? (
            <div className="py-12">
              <HoneyStarLoader label="正在加载收藏..." />
            </div>
          ) : favorites.length === 0 ? (
            <p className="py-12 text-center text-xs text-[var(--text-secondary)]">还没有收藏歌曲</p>
          ) : (
            <div className="space-y-1">
              {favorites.map((t) => (
                <TrackListItem key={t.id} track={t} queueContext={favorites} onMore={onTrackMore} />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "playlists" && (
        <div className="space-y-3">
          {activePlaylist ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setActivePlaylist(null)}
                  className="inline-flex min-h-[40px] items-center gap-1 text-xs font-medium text-[var(--accent-honey)]"
                >
                  <ChevronLeft size={16} /> 返回歌单列表
                </button>
                <button
                  type="button"
                  onClick={() => void deletePlaylist(activePlaylist.id)}
                  className="inline-flex min-h-[40px] items-center gap-1 text-xs text-[var(--status-danger)]"
                >
                  <Trash2 size={14} /> 删除歌单
                </button>
              </div>
              <div className="hs-glass rounded-2xl p-4">
                <h2 className="text-base font-bold text-[var(--text-primary)]">{activePlaylist.name}</h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  共 {activePlaylist.tracks.length} 首云端同步曲目
                </p>
                {activePlaylist.tracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void playTrack(activePlaylist.tracks[0], activePlaylist.tracks)}
                    className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[var(--accent-honey)] px-4 text-xs font-semibold text-white"
                  >
                    <Play size={14} /> 播放歌单
                  </button>
                )}
              </div>
              <div className="space-y-1">
                {activePlaylist.tracks.map((t) => (
                  <TrackListItem
                    key={t.id}
                    track={t}
                    queueContext={activePlaylist.tracks}
                    onMore={onTrackMore}
                  />
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="输入新云端歌单名称..."
                  className="h-11 flex-1 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3.5 text-sm text-[var(--text-primary)] outline-none"
                />
                <button
                  type="button"
                  onClick={() => void createPlaylist()}
                  className="inline-flex h-11 items-center gap-1 rounded-2xl bg-[var(--accent-honey)] px-4 text-xs font-semibold text-white"
                >
                  <Plus size={15} /> 新建
                </button>
              </div>
              {loading ? (
                <div className="py-10">
                  <HoneyStarLoader label="正在加载歌单..." />
                </div>
              ) : playlists.length === 0 ? (
                <p className="py-12 text-center text-xs text-[var(--text-secondary)]">还没有云端歌单</p>
              ) : (
                <div className="space-y-2">
                  {playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => void openPlaylist(pl.id)}
                      className="hs-glass flex min-h-[60px] w-full items-center gap-3 rounded-2xl px-4 py-3 text-left"
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
                        <ListMusic size={18} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{pl.name}</p>
                        <p className="text-xs text-[var(--text-secondary)]">{pl.track_count ?? 0} 首歌曲</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === "albums" && (
        <div className="grid grid-cols-2 gap-3">
          {albums.map((a) => {
            const cover = api.resolveAssetUrl(a.cover_thumb_url || a.cover_full_url);
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => onOpenAlbum(a.id)}
                className="hs-glass overflow-hidden rounded-2xl p-2.5 text-left active:scale-[0.98]"
              >
                <div className="aspect-square w-full overflow-hidden rounded-xl bg-[var(--bg-elevated)]">
                  {cover ? (
                    <img src={cover} alt={a.title} loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
                      <Disc3 size={28} />
                    </div>
                  )}
                </div>
                <p className="mt-2 truncate text-xs font-semibold text-[var(--text-primary)]">{a.title}</p>
                <p className="truncate text-[11px] text-[var(--text-secondary)]">
                  {a.track_count} 首 · {a.release_date || a.release_type}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {tab === "artists" && (
        <div className="space-y-3">
          {selectedArtist ? (
            <>
              <button
                type="button"
                onClick={() => setSelectedArtist(null)}
                className="inline-flex min-h-[40px] items-center gap-1 text-xs font-medium text-[var(--accent-honey)]"
              >
                <ChevronLeft size={16} /> 返回全部原唱歌手
              </button>
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                原唱：{selectedArtist} ({artistTracks.length} 首)
              </h2>
              <div className="space-y-1">
                {artistTracks.map((t) => (
                  <TrackListItem key={t.id} track={t} queueContext={artistTracks} onMore={onTrackMore} />
                ))}
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {artists.map((oa) => (
                <button
                  key={oa.name}
                  type="button"
                  onClick={() => setSelectedArtist(oa.name)}
                  className="hs-glass flex min-h-[56px] items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left"
                >
                  <Mic2 size={16} className="shrink-0 text-[var(--accent-honey)]" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{oa.name}</p>
                    <p className="text-[11px] text-[var(--text-secondary)]">{oa.track_count} 首翻唱</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
