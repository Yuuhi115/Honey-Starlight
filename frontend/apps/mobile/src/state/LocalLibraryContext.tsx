import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  extractLocalTrackId,
  LOCAL_PLAYLIST_PREFIX,
  localTrackToTrackSummary,
  toLocalTrackKey,
  type HybridPlaylistsState,
  type LocalPlaylist,
  type LocalTrackRecord,
  type TrackSummary,
} from "@honey-starlight/shared";
import {
  hybridGetState,
  hybridSaveState,
  localDeleteTrack,
  localExportToMusic,
  localGetStorageStats,
  localListTracks,
  localPickAudioFiles,
  localPickCoverImage,
  localUpdateTrackMeta,
  localUpsertTracks,
  resolveLocalFileSrc,
  type LocalStorageStats,
} from "../lib/crawlerBridge";
import { isTauriMobile } from "../lib/mobileBridge";
import { useToast } from "./ToastContext";

interface LocalLibraryContextValue {
  localRecords: LocalTrackRecord[];
  localTracks: TrackSummary[];
  localTrackByKey: Map<string, TrackSummary>;
  hybridState: HybridPlaylistsState;
  storageStats: LocalStorageStats;
  loading: boolean;
  refreshLocalLibrary: () => Promise<void>;
  importAudioFromDevice: () => Promise<number>;
  ingestCrawledTracks: (records: LocalTrackRecord[], autoPlaylistName?: string) => Promise<void>;
  updateLocalTrack: (
    rawId: string,
    patch: {
      title: string;
      artist: string;
      albumTitle: string | null;
      originalArtist: string | null;
      coverPath: string | null;
    }
  ) => Promise<void>;
  pickCoverForEdit: () => Promise<string | null>;
  deleteLocalTrackById: (idOrKey: string) => Promise<void>;
  exportLocalTrack: (track: TrackSummary) => Promise<void>;
  toggleLocalFavorite: (idOrKey: string) => Promise<boolean>;
  createLocalPlaylist: (name: string, description?: string, trackKeys?: string[]) => Promise<LocalPlaylist>;
  deleteLocalPlaylist: (playlistId: string) => Promise<void>;
  addTrackToLocalPlaylist: (playlistId: string, trackKey: string) => Promise<void>;
  removeTrackFromLocalPlaylist: (playlistId: string, trackKey: string) => Promise<void>;
  addLocalTrackToCloudPlaylist: (cloudPlaylistId: string, localTrackKey: string) => Promise<void>;
  removeLocalTrackFromCloudPlaylist: (cloudPlaylistId: string, localTrackKey: string) => Promise<void>;
  getCloudPlaylistLocalTracks: (cloudPlaylistId: string) => TrackSummary[];
}

const EMPTY_HYBRID: HybridPlaylistsState = {
  cloud_overlays: {},
  local_playlists: [],
  favorite_local_ids: [],
};

const LocalLibraryContext = createContext<LocalLibraryContextValue | null>(null);

export const LocalLibraryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { notify } = useToast();
  const [localRecords, setLocalRecords] = useState<LocalTrackRecord[]>([]);
  const [hybridState, setHybridState] = useState<HybridPlaylistsState>(EMPTY_HYBRID);
  const [storageStats, setStorageStats] = useState<LocalStorageStats>({
    trackCount: 0,
    totalBytes: 0,
    dirPath: "",
  });
  const [loading, setLoading] = useState(false);

  const refreshLocalLibrary = useCallback(async () => {
    setLoading(true);
    try {
      const [records, hybrid, stats] = await Promise.all([
        localListTracks(),
        hybridGetState(),
        localGetStorageStats(),
      ]);
      setLocalRecords(records);
      setHybridState(hybrid);
      setStorageStats(stats);
    } catch {
      // ignore in browser preview
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshLocalLibrary();
  }, [refreshLocalLibrary]);

  const persistHybrid = useCallback(async (next: HybridPlaylistsState) => {
    setHybridState(next);
    await hybridSaveState(next);
  }, []);

  const favoriteSet = useMemo(() => {
    const s = new Set<string>();
    hybridState.favorite_local_ids.forEach((id) => {
      s.add(extractLocalTrackId(id));
      s.add(toLocalTrackKey(id));
    });
    return s;
  }, [hybridState.favorite_local_ids]);

  const localTracks = useMemo(
    () =>
      localRecords.map((rec) =>
        localTrackToTrackSummary(rec, resolveLocalFileSrc, favoriteSet.has(rec.id))
      ),
    [favoriteSet, localRecords]
  );

  const localTrackByKey = useMemo(() => {
    const map = new Map<string, TrackSummary>();
    localTracks.forEach((t) => map.set(t.id, t));
    return map;
  }, [localTracks]);

  const importAudioFromDevice = useCallback(async () => {
    if (!isTauriMobile()) {
      notify("导入本机音频仅在 Android 客户端中可用", "info");
      return 0;
    }
    try {
      const res = await localPickAudioFiles();
      if (res.cancelled || res.items.length === 0) return 0;
      const merged = await localUpsertTracks(res.items);
      setLocalRecords(merged);
      setStorageStats(await localGetStorageStats());
      notify(`已导入 ${res.items.length} 首本地曲目`, "success");
      return res.items.length;
    } catch (err) {
      notify(err instanceof Error ? err.message : "导入本机音频失败", "error");
      return 0;
    }
  }, [notify]);

  const createLocalPlaylist = useCallback(
    async (name: string, description = "", trackKeys: string[] = []): Promise<LocalPlaylist> => {
      const now = new Date().toISOString();
      const pl: LocalPlaylist = {
        id: `${LOCAL_PLAYLIST_PREFIX}${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim(),
        description: description.trim(),
        track_ids: Array.from(new Set(trackKeys)),
        created_at: now,
        updated_at: now,
      };
      await persistHybrid({
        ...hybridState,
        local_playlists: [pl, ...hybridState.local_playlists],
      });
      return pl;
    },
    [hybridState, persistHybrid]
  );

  const ingestCrawledTracks = useCallback(
    async (records: LocalTrackRecord[], autoPlaylistName?: string) => {
      if (records.length === 0) return;
      const merged = await localUpsertTracks(records);
      setLocalRecords(merged);
      setStorageStats(await localGetStorageStats());
      if (autoPlaylistName && autoPlaylistName.trim()) {
        const cleanName = autoPlaylistName.trim();
        const keys = records.map((r) => toLocalTrackKey(r.id));
        const existing = hybridState.local_playlists.find((p) => p.name.trim() === cleanName);
        if (existing) {
          const updatedTrackIds = Array.from(new Set([...existing.track_ids, ...keys]));
          const now = new Date().toISOString();
          await persistHybrid({
            ...hybridState,
            local_playlists: hybridState.local_playlists.map((p) =>
              p.id === existing.id ? { ...p, track_ids: updatedTrackIds, updated_at: now } : p
            ),
          });
        } else {
          await createLocalPlaylist(cleanName, "由手机采集自动生成", keys);
        }
      }
    },
    [createLocalPlaylist, hybridState, persistHybrid]
  );

  const updateLocalTrack = useCallback(
    async (
      rawId: string,
      patch: {
        title: string;
        artist: string;
        albumTitle: string | null;
        originalArtist: string | null;
        coverPath: string | null;
      }
    ) => {
      const id = extractLocalTrackId(rawId);
      const updated = await localUpdateTrackMeta({ id, ...patch });
      setLocalRecords((prev) => prev.map((r) => (r.id === id ? updated : r)));
      notify("本地曲目信息已更新", "success");
    },
    [notify]
  );

  const pickCoverForEdit = useCallback(async (): Promise<string | null> => {
    if (!isTauriMobile()) {
      notify("选择封面仅在 Android 客户端中可用", "info");
      return null;
    }
    const res = await localPickCoverImage();
    if (res.cancelled || !res.coverPath) return null;
    return res.coverPath;
  }, [notify]);

  const deleteLocalTrackById = useCallback(
    async (idOrKey: string) => {
      const id = extractLocalTrackId(idOrKey);
      await localDeleteTrack(id);
      await refreshLocalLibrary();
      notify("已从本机曲库删除该曲目", "info");
    },
    [notify, refreshLocalLibrary]
  );

  const exportLocalTrack = useCallback(
    async (track: TrackSummary) => {
      if (!isTauriMobile() || !track.local_audio_path) {
        notify("仅本地曲目支持导出至系统 Music 目录", "info");
        return;
      }
      try {
        const res = await localExportToMusic(track.local_audio_path, track.title);
        notify(`已导出至 ${res.exportedPath}`, "success");
      } catch (err) {
        notify(err instanceof Error ? err.message : "导出失败", "error");
      }
    },
    [notify]
  );

  const toggleLocalFavorite = useCallback(
    async (idOrKey: string): Promise<boolean> => {
      const id = extractLocalTrackId(idOrKey);
      const exists = favoriteSet.has(id);
      const nextFavs = exists
        ? hybridState.favorite_local_ids.filter((x) => extractLocalTrackId(x) !== id)
        : [id, ...hybridState.favorite_local_ids];
      await persistHybrid({ ...hybridState, favorite_local_ids: nextFavs });
      notify(exists ? "已取消本机收藏" : "已加入「我喜欢的」", exists ? "info" : "success");
      return !exists;
    },
    [favoriteSet, hybridState, notify, persistHybrid]
  );

  const deleteLocalPlaylist = useCallback(
    async (playlistId: string) => {
      await persistHybrid({
        ...hybridState,
        local_playlists: hybridState.local_playlists.filter((p) => p.id !== playlistId),
      });
      notify("本地混合歌单已删除", "info");
    },
    [hybridState, notify, persistHybrid]
  );

  const addTrackToLocalPlaylist = useCallback(
    async (playlistId: string, trackKey: string) => {
      const nextPlaylists = hybridState.local_playlists.map((p) =>
        p.id === playlistId
          ? {
              ...p,
              track_ids: p.track_ids.includes(trackKey) ? p.track_ids : [...p.track_ids, trackKey],
              updated_at: new Date().toISOString(),
            }
          : p
      );
      await persistHybrid({ ...hybridState, local_playlists: nextPlaylists });
    },
    [hybridState, persistHybrid]
  );

  const removeTrackFromLocalPlaylist = useCallback(
    async (playlistId: string, trackKey: string) => {
      const nextPlaylists = hybridState.local_playlists.map((p) =>
        p.id === playlistId
          ? {
              ...p,
              track_ids: p.track_ids.filter((id) => id !== trackKey),
              updated_at: new Date().toISOString(),
            }
          : p
      );
      await persistHybrid({ ...hybridState, local_playlists: nextPlaylists });
    },
    [hybridState, persistHybrid]
  );

  const addLocalTrackToCloudPlaylist = useCallback(
    async (cloudPlaylistId: string, localTrackKey: string) => {
      const key = toLocalTrackKey(localTrackKey);
      const current = hybridState.cloud_overlays[cloudPlaylistId] ?? [];
      if (current.includes(key)) return;
      await persistHybrid({
        ...hybridState,
        cloud_overlays: {
          ...hybridState.cloud_overlays,
          [cloudPlaylistId]: [...current, key],
        },
      });
    },
    [hybridState, persistHybrid]
  );

  const removeLocalTrackFromCloudPlaylist = useCallback(
    async (cloudPlaylistId: string, localTrackKey: string) => {
      const key = toLocalTrackKey(localTrackKey);
      const current = hybridState.cloud_overlays[cloudPlaylistId] ?? [];
      await persistHybrid({
        ...hybridState,
        cloud_overlays: {
          ...hybridState.cloud_overlays,
          [cloudPlaylistId]: current.filter((id) => id !== key),
        },
      });
    },
    [hybridState, persistHybrid]
  );

  const getCloudPlaylistLocalTracks = useCallback(
    (cloudPlaylistId: string): TrackSummary[] => {
      const keys = hybridState.cloud_overlays[cloudPlaylistId] ?? [];
      return keys
        .map((k) => localTrackByKey.get(k))
        .filter((t): t is TrackSummary => Boolean(t));
    },
    [hybridState.cloud_overlays, localTrackByKey]
  );

  return (
    <LocalLibraryContext.Provider
      value={{
        localRecords,
        localTracks,
        localTrackByKey,
        hybridState,
        storageStats,
        loading,
        refreshLocalLibrary,
        importAudioFromDevice,
        ingestCrawledTracks,
        updateLocalTrack,
        pickCoverForEdit,
        deleteLocalTrackById,
        exportLocalTrack,
        toggleLocalFavorite,
        createLocalPlaylist,
        deleteLocalPlaylist,
        addTrackToLocalPlaylist,
        removeTrackFromLocalPlaylist,
        addLocalTrackToCloudPlaylist,
        removeLocalTrackFromCloudPlaylist,
        getCloudPlaylistLocalTracks,
      }}
    >
      {children}
    </LocalLibraryContext.Provider>
  );
};

export function useLocalLibrary(): LocalLibraryContextValue {
  const ctx = useContext(LocalLibraryContext);
  if (!ctx) throw new Error("useLocalLibrary must be used within LocalLibraryProvider");
  return ctx;
}
