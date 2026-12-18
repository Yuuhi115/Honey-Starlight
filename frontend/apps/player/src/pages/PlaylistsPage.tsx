import React, { useEffect, useMemo, useState } from "react";
import {
  buildM3UContent,
  EmptyState,
  HoneyStarLoader,
  isLocalTrack,
  LOCAL_PLAYLIST_PREFIX,
  type PaginatedResponse,
  type PlaylistDetail,
  type PlaylistSummary,
  type TrackSummary,
} from "@honey-starlight/shared";
import { Cloud, Download, FileDown, HardDrive, Play, Plus, Trash2 } from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { loadCachedMetaList } from "../lib/desktop";
import { useAuth } from "../state/AuthContext";
import { useLocalLibrary } from "../state/LocalLibraryContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

export const FavoritesPage: React.FC<{ onAddToPlaylist: (track: TrackSummary) => void }> = ({
  onAddToPlaylist,
}) => {
  const { api, isOffline } = useAuth();
  const { localTrackSummaries } = useLocalLibrary();
  const { playTrack, manualCacheTracks } = usePlayer();
  const [cloudTracks, setCloudTracks] = useState<TrackSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const loadFavorites = async () => {
    setLoading(true);
    try {
      if (!isOffline) {
        const res = await api.get<PaginatedResponse<TrackSummary>>("/api/v1/favorites?page=1&page_size=100");
        setCloudTracks(res.items);
      }
    } catch {
      setCloudTracks([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFavorites();
  }, [isOffline]);

  const localFavs = useMemo(
    () => localTrackSummaries.filter((t) => t.is_favorited),
    [localTrackSummaries]
  );

  const allTracks = useMemo(() => [...localFavs, ...cloudTracks], [localFavs, cloudTracks]);
  const hasMixed = localFavs.length > 0 && cloudTracks.length > 0;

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
          <p className="text-xs text-[var(--text-secondary)]">
            共 {allTracks.length} 首收藏曲目（云端 {cloudTracks.length} 首 · 本机 {localFavs.length} 首）
          </p>
        </div>
        {allTracks.length > 0 && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void playTrack(allTracks[0], allTracks)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3.5 py-2 text-xs font-semibold text-[#0b1020]"
            >
              <Play size={13} /> 播放全部
            </button>
            {cloudTracks.length > 0 && (
              <button
                type="button"
                onClick={() => void manualCacheTracks(cloudTracks)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-xs text-[var(--text-primary)]"
              >
                <Download size={13} /> 缓存云端曲目
              </button>
            )}
          </div>
        )}
      </div>

      {allTracks.length === 0 ? (
        <EmptyState title="还没有收藏任何歌曲" description="点击曲目右侧的爱心即可加入这里（云端与本机曲目均支持）。" />
      ) : (
        <div className="space-y-1">
          {allTracks.map((track, idx) => (
            <TrackRow
              key={track.id}
              track={track}
              index={idx}
              queueContext={allTracks}
              showSourceBadge={hasMixed}
              onAddToPlaylist={onAddToPlaylist}
              onFavoriteChanged={(id, fav) => {
                if (!fav && !isLocalTrack(track)) {
                  setCloudTracks((prev) => prev.filter((item) => item.id !== id));
                }
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const PlaylistsPage: React.FC = () => {
  const { api, isOffline } = useAuth();
  const {
    desktopReady,
    hybridState,
    localSummaryMap,
    createLocalPlaylist,
    deleteLocalPlaylist,
    removeLocalFromCloudPlaylist,
    removeTrackFromLocalPlaylist,
  } = useLocalLibrary();
  const { playTrack } = usePlayer();
  const { notify } = useToast();

  const [cloudPlaylists, setCloudPlaylists] = useState<PlaylistSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cloudDetail, setCloudDetail] = useState<PlaylistDetail | null>(null);
  const [cloudTrackCache, setCloudTrackCache] = useState<Map<string, TrackSummary>>(new Map());
  const [newName, setNewName] = useState("");
  const [createKind, setCreateKind] = useState<"cloud" | "local">("cloud");
  const [loading, setLoading] = useState(true);

  const loadPlaylists = async () => {
    setLoading(true);
    try {
      if (!isOffline) {
        const res = await api.get<{ items: PlaylistSummary[] } | PlaylistSummary[]>("/api/v1/playlists");
        const list = Array.isArray(res) ? res : res.items ?? [];
        setCloudPlaylists(list);
        if (list.length > 0 && !selectedId) {
          setSelectedId(list[0].id);
        }
      }
    } catch {
      setCloudPlaylists([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPlaylists();
  }, [isOffline]);

  useEffect(() => {
    if (!selectedId && hybridState.local_playlists.length > 0 && cloudPlaylists.length === 0) {
      setSelectedId(hybridState.local_playlists[0].id);
    }
  }, [cloudPlaylists.length, hybridState.local_playlists, selectedId]);

  const isLocalSelected = Boolean(selectedId?.startsWith(LOCAL_PLAYLIST_PREFIX));
  const activeLocalPlaylist = useMemo(
    () => hybridState.local_playlists.find((p) => p.id === selectedId) ?? null,
    [hybridState.local_playlists, selectedId]
  );

  useEffect(() => {
    if (!selectedId || isLocalSelected) {
      setCloudDetail(null);
      return;
    }
    api
      .get<PlaylistDetail>(`/api/v1/playlists/${selectedId}`)
      .then((d) => setCloudDetail(d))
      .catch(() => setCloudDetail(null));
  }, [api, isLocalSelected, selectedId]);

  useEffect(() => {
    if (!activeLocalPlaylist) return;
    const cloudIds = activeLocalPlaylist.track_ids.filter((id) => !id.startsWith("local:"));
    if (cloudIds.length === 0) return;

    const cachedMap = new Map<string, TrackSummary>();
    for (const meta of loadCachedMetaList()) {
      if (meta.track) cachedMap.set(meta.trackId, meta.track);
    }
    const missing = cloudIds.filter((id) => !cloudTrackCache.has(id));
    if (missing.length === 0) return;

    void (async () => {
      const next = new Map(cloudTrackCache);
      for (const id of missing) {
        if (cachedMap.has(id)) {
          next.set(id, cachedMap.get(id)!);
          continue;
        }
        if (!isOffline) {
          try {
            const tr = await api.get<TrackSummary>(`/api/v1/tracks/${id}`);
            next.set(id, tr);
          } catch {
            // ignore missing track
          }
        }
      }
      setCloudTrackCache(next);
    })();
  }, [activeLocalPlaylist, api, cloudTrackCache, isOffline]);

  const mergedCloudTracks = useMemo(() => {
    if (!cloudDetail) return [];
    const overlayIds = hybridState.cloud_overlays[cloudDetail.id] ?? [];
    const overlayTracks = overlayIds
      .map((key) => localSummaryMap.get(key))
      .filter((t): t is TrackSummary => Boolean(t));
    return [...cloudDetail.tracks, ...overlayTracks];
  }, [cloudDetail, hybridState.cloud_overlays, localSummaryMap]);

  const activeLocalTracks = useMemo(() => {
    if (!activeLocalPlaylist) return [];
    return activeLocalPlaylist.track_ids
      .map((id) => (id.startsWith("local:") ? localSummaryMap.get(id) : cloudTrackCache.get(id)))
      .filter((t): t is TrackSummary => Boolean(t));
  }, [activeLocalPlaylist, cloudTrackCache, localSummaryMap]);

  const displayName = isLocalSelected ? activeLocalPlaylist?.name ?? "" : cloudDetail?.name ?? "";
  const displayTracks = isLocalSelected ? activeLocalTracks : mergedCloudTracks;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      if (createKind === "local" || isOffline) {
        const created = await createLocalPlaylist(newName.trim());
        setSelectedId(created.id);
        setNewName("");
        notify(`已创建纯本机歌单「${created.name}」`, "success");
      } else {
        const created = await api.post<PlaylistSummary>("/api/v1/playlists", {
          name: newName.trim(),
          description: "",
        });
        setCloudPlaylists((prev) => [created, ...prev]);
        setSelectedId(created.id);
        setNewName("");
        notify(`已创建云端歌单「${created.name}」（支持混放本机曲目）`, "success");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "创建歌单失败", "error");
    }
  };

  const handleDelete = async (id: string, localPl: boolean) => {
    try {
      if (localPl) {
        await deleteLocalPlaylist(id);
      } else {
        await api.delete(`/api/v1/playlists/${id}`);
        setCloudPlaylists((prev) => prev.filter((p) => p.id !== id));
      }
      if (selectedId === id) {
        setSelectedId(null);
        setCloudDetail(null);
      }
      notify("歌单已删除", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  const handleExportM3U = () => {
    if (!displayName) return;
    const content = buildM3UContent(displayName, displayTracks);
    const blob = new Blob([content], { type: "audio/x-mpegurl;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${displayName}.m3u8`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`已导出 ${displayName}.m3u8`, "success");
  };

  const handleRemoveTrack = async (track: TrackSummary) => {
    if (!selectedId) return;
    if (isLocalSelected) {
      await removeTrackFromLocalPlaylist(selectedId, track.id);
    } else if (isLocalTrack(track)) {
      await removeLocalFromCloudPlaylist(selectedId, track.id);
    } else if (cloudDetail) {
      await api.delete(`/api/v1/playlists/${cloudDetail.id}/tracks/${track.id}`);
      setCloudDetail({ ...cloudDetail, tracks: cloudDetail.tracks.filter((t) => t.id !== track.id) });
    }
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
        <h1 className="text-base font-semibold text-[var(--text-primary)]">我的歌单（支持云端 + 本机混放）</h1>
        <form onSubmit={handleCreate} className="mt-3 space-y-2">
          <div className="flex gap-1.5 text-[11px]">
            <button
              type="button"
              disabled={isOffline}
              onClick={() => setCreateKind("cloud")}
              className={`flex-1 rounded-lg px-2 py-1 transition disabled:opacity-40 ${
                createKind === "cloud" && !isOffline
                  ? "bg-[var(--accent-star-soft)] font-semibold text-[var(--accent-star)]"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              云端歌单（可混本机歌）
            </button>
            {desktopReady && (
              <button
                type="button"
                onClick={() => setCreateKind("local")}
                className={`flex-1 rounded-lg px-2 py-1 transition ${
                  createKind === "local" || isOffline
                    ? "bg-emerald-500/20 font-semibold text-emerald-300"
                    : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                }`}
              >
                纯本机歌单（离线可用）
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={createKind === "local" ? "新建纯本机歌单名称..." : "新建云端歌单名称..."}
              className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs outline-none focus:border-[var(--accent-honey)]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-honey)] px-3 py-1.5 text-xs font-semibold text-[#0b1020]"
            >
              <Plus size={13} /> 新建
            </button>
          </div>
        </form>

        <div className="mt-4 flex-1 space-y-3 overflow-y-auto">
          {cloudPlaylists.length > 0 && (
            <div className="space-y-1">
              <p className="px-1 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">云端歌单</p>
              {cloudPlaylists.map((pl) => {
                const overlayCnt = (hybridState.cloud_overlays[pl.id] ?? []).length;
                return (
                  <div
                    key={pl.id}
                    onClick={() => setSelectedId(pl.id)}
                    className={`flex cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs transition ${
                      selectedId === pl.id
                        ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 truncate font-medium">
                      <Cloud size={12} className="shrink-0 text-[var(--accent-star)]" />
                      <span className="truncate">{pl.name}</span>
                      {overlayCnt > 0 && (
                        <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] text-emerald-300">
                          +{overlayCnt}本机
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDelete(pl.id, false);
                      }}
                      className="rounded p-1 text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {hybridState.local_playlists.length > 0 && (
            <div className="space-y-1">
              <p className="px-1 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">纯本机歌单</p>
              {hybridState.local_playlists.map((pl) => (
                <div
                  key={pl.id}
                  onClick={() => setSelectedId(pl.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs transition ${
                    selectedId === pl.id
                      ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate font-medium">
                    <HardDrive size={12} className="shrink-0 text-emerald-300" />
                    <span className="truncate">{pl.name}</span>
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDelete(pl.id, true);
                    }}
                    className="rounded p-1 text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="md:col-span-8">
        {!displayName ? (
          <EmptyState title="选择一个歌单查看曲目" description="可创建云端歌单或纯本机歌单，均支持云端与本机曲目混放。" />
        ) : (
          <div className="space-y-4">
            <div className="hs-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold text-[var(--text-primary)]">{displayName}</h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] ${
                      isLocalSelected
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-[var(--accent-star-soft)] text-[var(--accent-star)]"
                    }`}
                  >
                    {isLocalSelected ? "纯本机歌单" : "云端歌单 · 本机叠层"}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">共 {displayTracks.length} 首曲目</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={displayTracks.length === 0}
                  onClick={() => void playTrack(displayTracks[0], displayTracks)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3.5 py-2 text-xs font-semibold text-[#0b1020] disabled:opacity-40"
                >
                  <Play size={13} /> 播放歌单
                </button>
                <button
                  type="button"
                  disabled={displayTracks.length === 0}
                  onClick={handleExportM3U}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent-star)]"
                >
                  <FileDown size={13} /> 导出 M3U
                </button>
              </div>
            </div>

            {displayTracks.length === 0 ? (
              <EmptyState title="歌单还是空的" description="在云端曲库或「本地曲库与工作室」点击「+歌单」即可混合添加。" />
            ) : (
              <div className="space-y-1">
                {displayTracks.map((track, idx) => (
                  <div key={track.id} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <TrackRow track={track} index={idx} queueContext={displayTracks} showSourceBadge />
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemoveTrack(track)}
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
