import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CATEGORY_LABELS,
  formatBytes,
  HoneyStarLoader,
  isLocalTrack,
  type AlbumSummary,
  type LocalPlaylist,
  type OriginalArtistItem,
  type PaginatedResponse,
  type PlaylistDetail,
  type PlaylistSummary,
  type TrackCategory,
  type TrackSummary,
} from "@honey-starlight/shared";
import {
  ChevronLeft,
  Disc3,
  Download,
  FolderPlus,
  HardDrive,
  ListMusic,
  Mic2,
  Play,
  Plus,
  Scissors,
  Trash2,
} from "lucide-react";
import { TrackListItem } from "../components/TrackListItem";
import { registerBackHandler } from "../lib/backHandler";
import { useAuth } from "../state/AuthContext";
import { useLocalLibrary } from "../state/LocalLibraryContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

export type LibrarySubTab = "tracks" | "local" | "playlists" | "favorites" | "albums" | "artists";

interface LibraryPageProps {
  initialTab?: LibrarySubTab;
  initialCategory?: TrackCategory | "all";
  initialArtist?: string | null;
  onOpenAlbum: (albumId: string) => void;
  onOpenCrawlStudio: () => void;
  onTrackMore: (track: TrackSummary) => void;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({
  initialTab = "tracks",
  initialCategory = "all",
  initialArtist = null,
  onOpenAlbum,
  onOpenCrawlStudio,
  onTrackMore,
}) => {
  const { api } = useAuth();
  const {
    localTracks,
    localTrackByKey,
    hybridState,
    storageStats,
    importAudioFromDevice,
    createLocalPlaylist,
    deleteLocalPlaylist,
    getCloudPlaylistLocalTracks,
  } = useLocalLibrary();
  const { playTrack, manualCacheTracks } = usePlayer();
  const { notify } = useToast();

  const [tab, setTab] = useState<LibrarySubTab>(initialTab);
  const [category, setCategory] = useState<TrackCategory | "all">(initialCategory);
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [favorites, setFavorites] = useState<TrackSummary[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [activePlaylist, setActivePlaylist] = useState<PlaylistDetail | null>(null);
  const [activeLocalPlaylist, setActiveLocalPlaylist] = useState<LocalPlaylist | null>(null);
  const [cloudTrackCache, setCloudTrackCache] = useState<Map<string, TrackSummary>>(new Map());
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [newPlaylistType, setNewPlaylistType] = useState<"cloud" | "local">("cloud");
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

  useEffect(() => {
    if (!activePlaylist && !activeLocalPlaylist && !selectedArtist) return;
    return registerBackHandler(() => {
      if (activePlaylist) {
        setActivePlaylist(null);
        return true;
      }
      if (activeLocalPlaylist) {
        setActiveLocalPlaylist(null);
        return true;
      }
      if (selectedArtist) {
        setSelectedArtist(null);
        return true;
      }
      return false;
    });
  }, [activeLocalPlaylist, activePlaylist, selectedArtist]);

  const loadData = useCallback(async () => {
    if (tab === "local") return;
    setLoading(true);
    try {
      if (tab === "tracks") {
        const params = new URLSearchParams({ page: "1", page_size: "200", sort: "newest" });
        if (category !== "all") params.set("category", category);
        const res = await api.get<PaginatedResponse<TrackSummary>>(`/api/v1/tracks?${params.toString()}`);
        setTracks(res.items);
        setCloudTrackCache((prev) => {
          const next = new Map(prev);
          res.items.forEach((t) => next.set(t.id, t));
          return next;
        });
      } else if (tab === "favorites") {
        const res = await api.get<PaginatedResponse<TrackSummary>>("/api/v1/favorites?page=1&page_size=120");
        setFavorites(res.items);
      } else if (tab === "playlists") {
        const res = await api.get<{ items: PlaylistSummary[] }>("/api/v1/playlists");
        setPlaylists(res.items);
        if (cloudTrackCache.size === 0) {
          void api
            .get<PaginatedResponse<TrackSummary>>("/api/v1/tracks?page=1&page_size=200&sort=newest")
            .then((all) => {
              const map = new Map<string, TrackSummary>();
              all.items.forEach((t) => map.set(t.id, t));
              setCloudTrackCache(map);
            })
            .catch(() => undefined);
        }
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
  }, [api, category, cloudTrackCache.size, notify, tab]);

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
      if (newPlaylistType === "local") {
        await createLocalPlaylist(name, "手机本机混合歌单");
        setNewPlaylistName("");
        notify(`已创建本机混合歌单「${name}」`, "success");
      } else {
        await api.post("/api/v1/playlists", { name });
        setNewPlaylistName("");
        notify(`已创建云端歌单「${name}」`, "success");
        await loadData();
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "创建歌单失败", "error");
    }
  };

  const mergedFavorites = useMemo(() => {
    const localFavs = localTracks.filter((t) => t.is_favorited);
    return [...localFavs, ...favorites];
  }, [favorites, localTracks]);

  const activeCloudMergedTracks = useMemo(() => {
    if (!activePlaylist) return [];
    const localOverlays = getCloudPlaylistLocalTracks(activePlaylist.id);
    return [...activePlaylist.tracks, ...localOverlays];
  }, [activePlaylist, getCloudPlaylistLocalTracks]);

  const activeLocalPlaylistTracks = useMemo(() => {
    if (!activeLocalPlaylist) return [];
    return activeLocalPlaylist.track_ids
      .map((id) => localTrackByKey.get(id) ?? cloudTrackCache.get(id))
      .filter((t): t is TrackSummary => Boolean(t));
  }, [activeLocalPlaylist, cloudTrackCache, localTrackByKey]);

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
              ["local", `本地曲库 (${localTracks.length})`],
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
                setActiveLocalPlaylist(null);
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

      {tab === "local" && (
        <div className="space-y-3">
          <div className="hs-glass space-y-3 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HardDrive size={18} className="text-[var(--accent-honey)]" />
                <div>
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    手机纯本地曲库（{localTracks.length} 首）
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    仅存于本设备私有目录 · 已占用 {formatBytes(storageStats.totalBytes)}
                  </p>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void importAudioFromDevice()}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3 text-xs font-semibold text-white"
              >
                <FolderPlus size={15} /> 导入手机音频
              </button>
              <button
                type="button"
                onClick={onOpenCrawlStudio}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)]"
              >
                <Scissors size={15} className="text-[var(--accent-honey)]" /> 采集 / 歌回切片
              </button>
            </div>
          </div>

          {localTracks.length > 0 && (
            <button
              type="button"
              onClick={() => void playTrack(localTracks[0], localTracks)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[var(--accent-honey)] px-4 text-xs font-semibold text-white"
            >
              <Play size={14} /> 播放全部本地曲目 ({localTracks.length})
            </button>
          )}

          {localTracks.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-secondary)]">
              <p>还没有本机曲目</p>
              <p className="mt-1">可点击上方「导入手机音频」或「采集 / 歌回切片」添加</p>
            </div>
          ) : (
            <div className="space-y-1">
              {localTracks.map((t) => (
                <TrackListItem key={t.id} track={t} queueContext={localTracks} onMore={onTrackMore} />
              ))}
            </div>
          )}
        </div>
      )}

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
          {mergedFavorites.length > 0 && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void playTrack(mergedFavorites[0], mergedFavorites)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--accent-honey)] px-4 text-xs font-semibold text-white"
              >
                <Play size={14} /> 播放全部 ({mergedFavorites.length})
              </button>
              <button
                type="button"
                onClick={() =>
                  void manualCacheTracks(mergedFavorites.filter((t) => !isLocalTrack(t)))
                }
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)]"
              >
                <Download size={14} /> 缓存云端曲目
              </button>
            </div>
          )}
          {loading ? (
            <div className="py-12">
              <HoneyStarLoader label="正在加载收藏..." />
            </div>
          ) : mergedFavorites.length === 0 ? (
            <p className="py-12 text-center text-xs text-[var(--text-secondary)]">还没有收藏歌曲</p>
          ) : (
            <div className="space-y-1">
              {mergedFavorites.map((t) => (
                <TrackListItem
                  key={t.id}
                  track={t}
                  queueContext={mergedFavorites}
                  onMore={onTrackMore}
                />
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
                  共 {activeCloudMergedTracks.length} 首曲目（云端 {activePlaylist.tracks.length} 首
                  {activeCloudMergedTracks.length > activePlaylist.tracks.length
                    ? ` + 本机混排 ${activeCloudMergedTracks.length - activePlaylist.tracks.length} 首`
                    : ""}
                  ）
                </p>
                {activeCloudMergedTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void playTrack(activeCloudMergedTracks[0], activeCloudMergedTracks)}
                    className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[var(--accent-honey)] px-4 text-xs font-semibold text-white"
                  >
                    <Play size={14} /> 播放歌单
                  </button>
                )}
              </div>
              <div className="space-y-1">
                {activeCloudMergedTracks.map((t) => (
                  <TrackListItem
                    key={t.id}
                    track={t}
                    queueContext={activeCloudMergedTracks}
                    onMore={onTrackMore}
                  />
                ))}
              </div>
            </div>
          ) : activeLocalPlaylist ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setActiveLocalPlaylist(null)}
                  className="inline-flex min-h-[40px] items-center gap-1 text-xs font-medium text-[var(--accent-honey)]"
                >
                  <ChevronLeft size={16} /> 返回歌单列表
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteLocalPlaylist(activeLocalPlaylist.id);
                    setActiveLocalPlaylist(null);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1 text-xs text-[var(--status-danger)]"
                >
                  <Trash2 size={14} /> 删除歌单
                </button>
              </div>
              <div className="hs-glass rounded-2xl p-4">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {activeLocalPlaylist.name}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  本机混合歌单 · 共 {activeLocalPlaylistTracks.length} 首（支持云端+本机混播）
                </p>
                {activeLocalPlaylistTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void playTrack(activeLocalPlaylistTracks[0], activeLocalPlaylistTracks)
                    }
                    className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[var(--accent-honey)] px-4 text-xs font-semibold text-white"
                  >
                    <Play size={14} /> 播放歌单
                  </button>
                )}
              </div>
              <div className="space-y-1">
                {activeLocalPlaylistTracks.map((t) => (
                  <TrackListItem
                    key={t.id}
                    track={t}
                    queueContext={activeLocalPlaylistTracks}
                    onMore={onTrackMore}
                  />
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setNewPlaylistType("cloud")}
                    className={`rounded-lg px-3 py-1 text-[11px] font-semibold ${
                      newPlaylistType === "cloud"
                        ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                    }`}
                  >
                    云端同步歌单
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewPlaylistType("local")}
                    className={`rounded-lg px-3 py-1 text-[11px] font-semibold ${
                      newPlaylistType === "local"
                        ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                    }`}
                  >
                    本机混合歌单
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder={
                      newPlaylistType === "local" ? "输入新本机混合歌单名称..." : "输入新云端歌单名称..."
                    }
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
              </div>

              {hybridState.local_playlists.length > 0 && (
                <div className="space-y-2">
                  <p className="px-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                    本机混合歌单（{hybridState.local_playlists.length}）
                  </p>
                  {hybridState.local_playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => setActiveLocalPlaylist(pl)}
                      className="hs-glass flex min-h-[60px] w-full items-center gap-3 rounded-2xl px-4 py-3 text-left"
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
                        <HardDrive size={18} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{pl.name}</p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          本机混合 · {pl.track_ids.length} 首歌曲
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <p className="px-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                  云端歌单（{playlists.length}）
                </p>
                {loading ? (
                  <div className="py-8">
                    <HoneyStarLoader label="正在加载歌单..." />
                  </div>
                ) : playlists.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[var(--text-secondary)]">还没有云端歌单</p>
                ) : (
                  playlists.map((pl) => {
                    const extraLocal = (hybridState.cloud_overlays[pl.id] ?? []).length;
                    return (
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
                          <p className="text-xs text-[var(--text-secondary)]">
                            {(pl.track_count ?? 0) + extraLocal} 首歌曲
                            {extraLocal > 0 ? `（含 ${extraLocal} 首本机）` : ""}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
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
