import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  extractLocalTrackId,
  LOCAL_PLAYLIST_PREFIX,
  localTrackToTrackSummary,
  toLocalTrackKey,
  type HybridPlaylistsState,
  type LocalPlaylist,
  type LocalTrackRecord,
  type StoragePathsInfo,
  type TrackSummary,
} from "@honey-starlight/shared";
import { isTauriRuntime } from "../lib/desktop";
import {
  convertLocalFileSrc,
  getStoragePaths,
  localDeleteTrack,
  localGetHybridState,
  localImportBytes,
  localImportPaths,
  localListTracks,
  localSaveHybridState,
  localUpdateTrack,
  localUpdateTrackCover,
  pickImageFileDialog,
  resetStoragePaths,
  setStoragePaths,
} from "../lib/localDesktop";

const EMPTY_HYBRID: HybridPlaylistsState = {
  cloud_overlays: {},
  local_playlists: [],
  favorite_local_ids: [],
};

interface LocalLibraryContextValue {
  desktopReady: boolean;
  loading: boolean;
  localTracks: LocalTrackRecord[];
  localTrackSummaries: TrackSummary[];
  localSummaryMap: Map<string, TrackSummary>;
  hybridState: HybridPlaylistsState;
  storagePaths: StoragePathsInfo | null;
  refreshLocalLibrary: () => Promise<void>;
  refreshStoragePaths: () => Promise<void>;
  updateStoragePaths: (patch: {
    localLibraryDir?: string;
    toolsDir?: string;
    audioCacheDir?: string;
  }) => Promise<StoragePathsInfo>;
  resetStoragePath: (
    key: "local_library_dir" | "tools_dir" | "audio_cache_dir" | "all"
  ) => Promise<StoragePathsInfo>;
  importPaths: (paths: string[]) => Promise<LocalTrackRecord[]>;
  importFiles: (files: File[]) => Promise<LocalTrackRecord[]>;
  updateTrackMeta: (
    localId: string,
    patch: { title?: string; artist?: string; album_title?: string; original_artist?: string }
  ) => Promise<LocalTrackRecord>;
  pickAndUpdateTrackCover: (localId: string) => Promise<LocalTrackRecord | null>;
  deleteTrack: (localId: string) => Promise<void>;
  toggleLocalFavorite: (localId: string) => Promise<boolean>;
  addLocalToCloudPlaylist: (cloudPlaylistId: string, localIdOrKey: string) => Promise<void>;
  removeLocalFromCloudPlaylist: (cloudPlaylistId: string, localIdOrKey: string) => Promise<void>;
  createLocalPlaylist: (name: string, description?: string) => Promise<LocalPlaylist>;
  deleteLocalPlaylist: (playlistId: string) => Promise<void>;
  addTrackToLocalPlaylist: (playlistId: string, trackIdOrKey: string) => Promise<void>;
  removeTrackFromLocalPlaylist: (playlistId: string, trackIdOrKey: string) => Promise<void>;
}

const LocalLibraryContext = createContext<LocalLibraryContextValue | null>(null);

export const LocalLibraryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const desktopReady = isTauriRuntime();
  const [loading, setLoading] = useState(false);
  const [localTracks, setLocalTracks] = useState<LocalTrackRecord[]>([]);
  const [hybridState, setHybridState] = useState<HybridPlaylistsState>(EMPTY_HYBRID);
  const [storagePaths, setStoragePathsState] = useState<StoragePathsInfo | null>(null);

  const refreshStoragePaths = useCallback(async () => {
    if (!desktopReady) return;
    try {
      const info = await getStoragePaths();
      setStoragePathsState(info);
    } catch {
      // ignore
    }
  }, [desktopReady]);

  const refreshLocalLibrary = useCallback(async () => {
    if (!desktopReady) return;
    setLoading(true);
    try {
      const [tracks, hybrid] = await Promise.all([localListTracks(), localGetHybridState()]);
      setLocalTracks(tracks);
      setHybridState(hybrid);
    } finally {
      setLoading(false);
    }
  }, [desktopReady]);

  useEffect(() => {
    if (!desktopReady) return;
    void refreshStoragePaths();
    void refreshLocalLibrary();
  }, [desktopReady, refreshLocalLibrary, refreshStoragePaths]);

  const favSet = useMemo(() => {
    const s = new Set<string>();
    for (const raw of hybridState.favorite_local_ids) {
      s.add(extractLocalTrackId(raw));
    }
    return s;
  }, [hybridState.favorite_local_ids]);

  const localTrackSummaries = useMemo(
    () =>
      localTracks.map((rec) =>
        localTrackToTrackSummary(rec, convertLocalFileSrc, favSet.has(rec.id))
      ),
    [localTracks, favSet]
  );

  const localSummaryMap = useMemo(() => {
    const map = new Map<string, TrackSummary>();
    for (const item of localTrackSummaries) {
      map.set(item.id, item);
      map.set(extractLocalTrackId(item.id), item);
    }
    return map;
  }, [localTrackSummaries]);

  const persistHybrid = useCallback(async (next: HybridPlaylistsState) => {
    setHybridState(next);
    if (desktopReady) {
      await localSaveHybridState(next);
    }
  }, [desktopReady]);

  const updateStoragePathsFn = useCallback(
    async (patch: { localLibraryDir?: string; toolsDir?: string; audioCacheDir?: string }) => {
      const info = await setStoragePaths(patch);
      setStoragePathsState(info);
      await refreshLocalLibrary();
      return info;
    },
    [refreshLocalLibrary]
  );

  const resetStoragePathFn = useCallback(
    async (key: "local_library_dir" | "tools_dir" | "audio_cache_dir" | "all") => {
      const info = await resetStoragePaths(key);
      setStoragePathsState(info);
      await refreshLocalLibrary();
      return info;
    },
    [refreshLocalLibrary]
  );

  const importPaths = useCallback(async (paths: string[]) => {
    const added = await localImportPaths(paths);
    setLocalTracks((prev) => [...added, ...prev]);
    return added;
  }, []);

  const importFiles = useCallback(async (files: File[]) => {
    const added: LocalTrackRecord[] = [];
    for (const file of files) {
      try {
        const rec = await localImportBytes(file);
        added.push(rec);
      } catch {
        // skip unsupported file
      }
    }
    if (added.length > 0) {
      setLocalTracks((prev) => [...added, ...prev]);
    }
    return added;
  }, []);

  const updateTrackMeta = useCallback(
    async (
      localId: string,
      patch: { title?: string; artist?: string; album_title?: string; original_artist?: string }
    ) => {
      const updated = await localUpdateTrack(localId, patch);
      setLocalTracks((prev) => prev.map((t) => (t.id === localId ? updated : t)));
      return updated;
    },
    []
  );

  const pickAndUpdateTrackCover = useCallback(async (localId: string) => {
    const imgPath = await pickImageFileDialog();
    if (!imgPath) return null;
    const updated = await localUpdateTrackCover(localId, imgPath);
    setLocalTracks((prev) => prev.map((t) => (t.id === localId ? updated : t)));
    return updated;
  }, []);

  const deleteTrack = useCallback(async (localId: string) => {
    await localDeleteTrack(localId);
    await refreshLocalLibrary();
  }, [refreshLocalLibrary]);

  const toggleLocalFavorite = useCallback(
    async (localIdRaw: string) => {
      const cleanId = extractLocalTrackId(localIdRaw);
      const exists = hybridState.favorite_local_ids.some((x) => extractLocalTrackId(x) === cleanId);
      const nextFavs = exists
        ? hybridState.favorite_local_ids.filter((x) => extractLocalTrackId(x) !== cleanId)
        : [cleanId, ...hybridState.favorite_local_ids];
      await persistHybrid({ ...hybridState, favorite_local_ids: nextFavs });
      return !exists;
    },
    [hybridState, persistHybrid]
  );

  const addLocalToCloudPlaylist = useCallback(
    async (cloudPlaylistId: string, localIdOrKey: string) => {
      const key = toLocalTrackKey(extractLocalTrackId(localIdOrKey));
      const existing = hybridState.cloud_overlays[cloudPlaylistId] ?? [];
      if (existing.includes(key)) return;
      await persistHybrid({
        ...hybridState,
        cloud_overlays: {
          ...hybridState.cloud_overlays,
          [cloudPlaylistId]: [...existing, key],
        },
      });
    },
    [hybridState, persistHybrid]
  );

  const removeLocalFromCloudPlaylist = useCallback(
    async (cloudPlaylistId: string, localIdOrKey: string) => {
      const key = toLocalTrackKey(extractLocalTrackId(localIdOrKey));
      const existing = hybridState.cloud_overlays[cloudPlaylistId] ?? [];
      await persistHybrid({
        ...hybridState,
        cloud_overlays: {
          ...hybridState.cloud_overlays,
          [cloudPlaylistId]: existing.filter((x) => x !== key),
        },
      });
    },
    [hybridState, persistHybrid]
  );

  const createLocalPlaylist = useCallback(
    async (name: string, description = "") => {
      const now = new Date().toISOString();
      const pl: LocalPlaylist = {
        id: `${LOCAL_PLAYLIST_PREFIX}${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: name.trim(),
        description,
        track_ids: [],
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

  const deleteLocalPlaylist = useCallback(
    async (playlistId: string) => {
      await persistHybrid({
        ...hybridState,
        local_playlists: hybridState.local_playlists.filter((p) => p.id !== playlistId),
      });
    },
    [hybridState, persistHybrid]
  );

  const addTrackToLocalPlaylist = useCallback(
    async (playlistId: string, trackIdOrKey: string) => {
      const now = new Date().toISOString();
      const nextList = hybridState.local_playlists.map((p) => {
        if (p.id !== playlistId) return p;
        if (p.track_ids.includes(trackIdOrKey)) return p;
        return { ...p, track_ids: [...p.track_ids, trackIdOrKey], updated_at: now };
      });
      await persistHybrid({ ...hybridState, local_playlists: nextList });
    },
    [hybridState, persistHybrid]
  );

  const removeTrackFromLocalPlaylist = useCallback(
    async (playlistId: string, trackIdOrKey: string) => {
      const now = new Date().toISOString();
      const nextList = hybridState.local_playlists.map((p) =>
        p.id === playlistId
          ? { ...p, track_ids: p.track_ids.filter((id) => id !== trackIdOrKey), updated_at: now }
          : p
      );
      await persistHybrid({ ...hybridState, local_playlists: nextList });
    },
    [hybridState, persistHybrid]
  );

  const value = useMemo<LocalLibraryContextValue>(
    () => ({
      desktopReady,
      loading,
      localTracks,
      localTrackSummaries,
      localSummaryMap,
      hybridState,
      storagePaths,
      refreshLocalLibrary,
      refreshStoragePaths,
      updateStoragePaths: updateStoragePathsFn,
      resetStoragePath: resetStoragePathFn,
      importPaths,
      importFiles,
      updateTrackMeta,
      pickAndUpdateTrackCover,
      deleteTrack,
      toggleLocalFavorite,
      addLocalToCloudPlaylist,
      removeLocalFromCloudPlaylist,
      createLocalPlaylist,
      deleteLocalPlaylist,
      addTrackToLocalPlaylist,
      removeTrackFromLocalPlaylist,
    }),
    [
      desktopReady,
      loading,
      localTracks,
      localTrackSummaries,
      localSummaryMap,
      hybridState,
      storagePaths,
      refreshLocalLibrary,
      refreshStoragePaths,
      updateStoragePathsFn,
      resetStoragePathFn,
      importPaths,
      importFiles,
      updateTrackMeta,
      pickAndUpdateTrackCover,
      deleteTrack,
      toggleLocalFavorite,
      addLocalToCloudPlaylist,
      removeLocalFromCloudPlaylist,
      createLocalPlaylist,
      deleteLocalPlaylist,
      addTrackToLocalPlaylist,
      removeTrackFromLocalPlaylist,
    ]
  );

  return <LocalLibraryContext.Provider value={value}>{children}</LocalLibraryContext.Provider>;
};

export function useLocalLibrary(): LocalLibraryContextValue {
  const ctx = useContext(LocalLibraryContext);
  if (!ctx) throw new Error("useLocalLibrary must be used within LocalLibraryProvider");
  return ctx;
}
