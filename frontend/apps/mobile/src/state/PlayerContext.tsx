import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { isLocalTrack, type PlayTicketResponse, type TrackSummary } from "@honey-starlight/shared";
import {
  downloadCachedAudio,
  getCachedAudioPath,
  getCacheStats,
  isTauriMobile,
  nativeAudioNext,
  nativeAudioPause,
  nativeAudioPlay,
  nativeAudioPrevious,
  nativeAudioSeek,
  nativeAudioSetSpeed,
  nativeGetAudioState,
  nativeSetPlayMode,
  nativeSetQueueAndPlay,
  nativeUpdateQueue,
  saveCachedMeta,
  type MobileQueueTrackPayload,
} from "../lib/mobileBridge";
import { useAuth } from "./AuthContext";
import { useLocalLibrary } from "./LocalLibraryContext";
import { useSettings } from "./SettingsContext";
import { useToast } from "./ToastContext";

export type PlayMode = "order" | "list_loop" | "single_loop" | "shuffle";

const RECENT_KEY = "hs_mobile_recent_tracks_v1";

interface PlayerContextValue {
  queue: TrackSummary[];
  currentTrack: TrackSummary | null;
  recentTracks: TrackSummary[];
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  buffered: number;
  playMode: PlayMode;
  speed: number;
  fullscreenOpen: boolean;
  setFullscreenOpen: (open: boolean) => void;
  cachedTrackIds: Set<string>;
  cachingTrackIds: Set<string>;
  playTrack: (track: TrackSummary, newQueue?: TrackSummary[]) => Promise<void>;
  enqueueTrack: (track: TrackSummary, playNext?: boolean) => void;
  removeFromQueue: (trackId: string) => void;
  togglePlay: () => void;
  seek: (sec: number) => void;
  next: () => void;
  previous: () => void;
  cyclePlayMode: () => void;
  setSpeed: (speed: number) => void;
  manualCacheTrack: (track: TrackSummary) => Promise<void>;
  manualCacheTracks: (tracks: TrackSummary[]) => Promise<void>;
  refreshCacheState: () => Promise<void>;
  toggleFavorite: (track: TrackSummary) => Promise<boolean>;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

function loadRecent(): TrackSummary[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as TrackSummary[];
  } catch {
    return [];
  }
}

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { api, isOffline } = useAuth();
  const { toggleLocalFavorite } = useLocalLibrary();
  const { settings } = useSettings();
  const { notify } = useToast();

  const [queue, setQueue] = useState<TrackSummary[]>([]);
  const [currentTrack, setCurrentTrack] = useState<TrackSummary | null>(null);
  const [recentTracks, setRecentTracks] = useState<TrackSummary[]>(loadRecent);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [playMode, setPlayMode] = useState<PlayMode>("list_loop");
  const [speed, setSpeedState] = useState(1);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [cachedTrackIds, setCachedTrackIds] = useState<Set<string>>(new Set());
  const [cachingTrackIds, setCachingTrackIds] = useState<Set<string>>(new Set());

  const webAudioRef = useRef<HTMLAudioElement | null>(null);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;
  const playModeRef = useRef(playMode);
  playModeRef.current = playMode;
  const lastNativeErrorRef = useRef<string | null>(null);

  const pushRecent = useCallback((track: TrackSummary) => {
    setRecentTracks((prev) => {
      const next = [track, ...prev.filter((t) => t.id !== track.id)].slice(0, 20);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const refreshCacheState = useCallback(async () => {
    try {
      const stats = await getCacheStats();
      setCachedTrackIds(new Set(stats.trackIds));
    } catch {
      // ignore in browser preview
    }
  }, []);

  useEffect(() => {
    void refreshCacheState();
  }, [refreshCacheState]);

  const toNativePayload = useCallback(
    async (
      track: TrackSummary,
      streamUrlOverride: string | null = null
    ): Promise<MobileQueueTrackPayload> => {
      if (isLocalTrack(track)) {
        return {
          trackId: track.id,
          title: track.title,
          artist: track.original_artist ? `${track.artist} · 原唱 ${track.original_artist}` : track.artist,
          album: track.album_title || "本机曲库",
          coverUrl: track.local_cover_path ? `file://${track.local_cover_path}` : null,
          localPath: track.local_audio_path ?? null,
          streamUrl: null,
          durationSec: track.duration_sec || 0,
        };
      }
      const localPath = await getCachedAudioPath(track.id);
      return {
        trackId: track.id,
        title: track.title,
        artist: track.original_artist ? `${track.artist} · 原唱 ${track.original_artist}` : track.artist,
        album: track.album_title || "Honey & Starlight",
        coverUrl: api.resolveAssetUrl(track.cover_full_url || track.cover_thumb_url),
        localPath,
        streamUrl: streamUrlOverride,
        durationSec: track.duration_sec || 0,
      };
    },
    [api]
  );

  const cacheTrackInBackground = useCallback(
    async (track: TrackSummary, streamUrl: string, silent: boolean) => {
      if (!isTauriMobile()) return;
      const existing = await getCachedAudioPath(track.id);
      if (existing) {
        saveCachedMeta(track);
        setCachedTrackIds((prev) => new Set(prev).add(track.id));
        return;
      }
      setCachingTrackIds((prev) => new Set(prev).add(track.id));
      try {
        const maxBytes = Math.round(settings.cacheLimitGb * 1024 * 1024 * 1024);
        await downloadCachedAudio(track.id, streamUrl, maxBytes);
        saveCachedMeta(track);
        setCachedTrackIds((prev) => new Set(prev).add(track.id));
        if (!silent) notify(`已离线缓存「${track.title}」`, "success");
      } catch (err) {
        if (!silent) {
          notify(err instanceof Error ? err.message : "缓存失败", "error");
        }
      } finally {
        setCachingTrackIds((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      }
    },
    [notify, settings.cacheLimitGb]
  );

  const manualCacheTrack = useCallback(
    async (track: TrackSummary) => {
      if (!isTauriMobile()) {
        notify("离线缓存仅在 Android 客户端中可用", "info");
        return;
      }
      if (cachedTrackIds.has(track.id)) {
        notify("该曲目已离线缓存", "info");
        return;
      }
      try {
        const ticket = await api.post<PlayTicketResponse>(`/api/v1/tracks/${track.id}/play-ticket`);
        const url = api.resolveStreamUrl(ticket.stream_url);
        await cacheTrackInBackground(track, url, false);
      } catch (err) {
        notify(err instanceof Error ? err.message : "获取缓存流失败", "error");
      }
    },
    [api, cacheTrackInBackground, cachedTrackIds, notify]
  );

  const manualCacheTracks = useCallback(
    async (tracks: TrackSummary[]) => {
      const pending = tracks.filter((t) => !cachedTrackIds.has(t.id));
      if (pending.length === 0) {
        notify("全部曲目均已离线缓存", "info");
        return;
      }
      notify(`开始后台离线缓存 ${pending.length} 首曲目...`, "info");
      for (const t of pending) {
        try {
          const ticket = await api.post<PlayTicketResponse>(`/api/v1/tracks/${t.id}/play-ticket`);
          const url = api.resolveStreamUrl(ticket.stream_url);
          await cacheTrackInBackground(t, url, true);
        } catch {
          // continue next track
        }
      }
      notify("批量离线缓存已完成", "success");
    },
    [api, cacheTrackInBackground, cachedTrackIds, notify]
  );

  const playTrack = useCallback(
    async (track: TrackSummary, newQueue?: TrackSummary[]) => {
      const targetQueue = newQueue && newQueue.length > 0 ? newQueue : queueRef.current.length > 0 ? queueRef.current : [track];
      let startIndex = targetQueue.findIndex((t) => t.id === track.id);
      const finalQueue = startIndex >= 0 ? targetQueue : [track, ...targetQueue];
      if (startIndex < 0) startIndex = 0;

      setQueue(finalQueue);
      setCurrentTrack(track);
      setDuration(track.duration_sec || 0);
      setCurrentTime(0);
      setIsBuffering(true);
      pushRecent(track);

      try {
        const local = isLocalTrack(track);
        const cachedPath = local ? track.local_audio_path ?? null : await getCachedAudioPath(track.id);
        let streamUrl: string | null = null;
        if (!local && !cachedPath) {
          if (isOffline) {
            throw new Error("当前离线且该曲目未缓存，无法播放");
          }
          const ticket = await api.post<PlayTicketResponse>(`/api/v1/tracks/${track.id}/play-ticket`);
          streamUrl = api.resolveStreamUrl(ticket.stream_url);
        }

        if (isTauriMobile()) {
          const nativeQueue = await Promise.all(
            finalQueue.map((item, idx) =>
              toNativePayload(item, idx === startIndex ? streamUrl : null)
            )
          );
          await nativeSetQueueAndPlay(nativeQueue, startIndex, playModeRef.current, speed);
          setIsPlaying(true);
        } else {
          // Browser dev fallback
          if (!webAudioRef.current) {
            webAudioRef.current = new Audio();
          }
          const el = webAudioRef.current;
          el.src = streamUrl ?? "";
          el.playbackRate = speed;
          await el.play();
          setIsPlaying(true);
        }

        if (!local && !cachedPath && streamUrl && settings.cachePolicy === "auto") {
          void cacheTrackInBackground(track, streamUrl, true);
        }
      } catch (err) {
        setIsBuffering(false);
        setIsPlaying(false);
        notify(err instanceof Error ? err.message : "播放失败", "error");
      }
    },
    [api, cacheTrackInBackground, isOffline, notify, pushRecent, settings.cachePolicy, speed, toNativePayload]
  );

  // Sync Kotlin Media3 playback state cleanly at 150ms interval
  useEffect(() => {
    if (!isTauriMobile()) {
      const el = webAudioRef.current;
      if (!el) return;
      const onTime = () => {
        setCurrentTime(el.currentTime || 0);
        if (el.duration && isFinite(el.duration)) setDuration(el.duration);
        setIsPlaying(!el.paused);
        setIsBuffering(false);
      };
      el.addEventListener("timeupdate", onTime);
      el.addEventListener("play", onTime);
      el.addEventListener("pause", onTime);
      return () => {
        el.removeEventListener("timeupdate", onTime);
        el.removeEventListener("play", onTime);
        el.removeEventListener("pause", onTime);
      };
    }

    const timer = window.setInterval(async () => {
      try {
        const snap = await nativeGetAudioState();
        setIsPlaying(snap.isPlaying);
        setIsBuffering(snap.isBuffering);
        setCurrentTime(snap.positionMs / 1000);
        if (snap.durationMs > 0) setDuration(snap.durationMs / 1000);
        setBuffered(snap.bufferedMs / 1000);
        if (snap.trackId && snap.trackId !== currentTrackRef.current?.id) {
          const found = queueRef.current.find((t) => t.id === snap.trackId);
          if (found) {
            setCurrentTrack(found);
            pushRecent(found);
          }
        }
        if (snap.error && snap.error !== lastNativeErrorRef.current) {
          lastNativeErrorRef.current = snap.error;
          notify(snap.error, "error");
        } else if (!snap.error) {
          lastNativeErrorRef.current = null;
        }
      } catch {
        // Ignore transient bridge poll error
      }
    }, 180);
    return () => window.clearInterval(timer);
  }, [notify, pushRecent]);

  const enqueueTrack = useCallback(
    (track: TrackSummary, playNext = false) => {
      setQueue((prev) => {
        const filtered = prev.filter((t) => t.id !== track.id);
        let nextQ: TrackSummary[];
        if (playNext && currentTrackRef.current) {
          const curIdx = filtered.findIndex((t) => t.id === currentTrackRef.current?.id);
          nextQ =
            curIdx >= 0
              ? [...filtered.slice(0, curIdx + 1), track, ...filtered.slice(curIdx + 1)]
              : [track, ...filtered];
        } else {
          nextQ = [...filtered, track];
        }
        void Promise.all(nextQ.map((t) => toNativePayload(t))).then((payloads) =>
          nativeUpdateQueue(payloads, currentTrackRef.current?.id ?? null)
        );
        return nextQ;
      });
      notify(playNext ? `已设为下一首播放：${track.title}` : `已加入播放队列：${track.title}`, "success");
    },
    [notify, toNativePayload]
  );

  const removeFromQueue = useCallback(
    (trackId: string) => {
      setQueue((prev) => {
        const nextQ = prev.filter((t) => t.id !== trackId);
        void Promise.all(nextQ.map((t) => toNativePayload(t))).then((payloads) =>
          nativeUpdateQueue(payloads, currentTrackRef.current?.id ?? null)
        );
        return nextQ;
      });
    },
    [toNativePayload]
  );

  const togglePlay = useCallback(() => {
    if (!currentTrackRef.current) return;
    if (isTauriMobile()) {
      if (isPlaying) void nativeAudioPause();
      else void nativeAudioPlay();
    } else if (webAudioRef.current) {
      if (webAudioRef.current.paused) void webAudioRef.current.play();
      else webAudioRef.current.pause();
    }
  }, [isPlaying]);

  const seek = useCallback((sec: number) => {
    const safeSec = Math.max(0, sec);
    setCurrentTime(safeSec);
    if (isTauriMobile()) {
      void nativeAudioSeek(safeSec * 1000);
    } else if (webAudioRef.current) {
      webAudioRef.current.currentTime = safeSec;
    }
  }, []);

  const next = useCallback(() => {
    if (isTauriMobile()) {
      void nativeAudioNext();
    } else if (queueRef.current.length > 0 && currentTrackRef.current) {
      const idx = queueRef.current.findIndex((t) => t.id === currentTrackRef.current?.id);
      const nextTrack = queueRef.current[(idx + 1) % queueRef.current.length];
      if (nextTrack) void playTrack(nextTrack, queueRef.current);
    }
  }, [playTrack]);

  const previous = useCallback(() => {
    if (isTauriMobile()) {
      void nativeAudioPrevious();
    } else if (queueRef.current.length > 0 && currentTrackRef.current) {
      const idx = queueRef.current.findIndex((t) => t.id === currentTrackRef.current?.id);
      const prevTrack = queueRef.current[(idx - 1 + queueRef.current.length) % queueRef.current.length];
      if (prevTrack) void playTrack(prevTrack, queueRef.current);
    }
  }, [playTrack]);

  const cyclePlayMode = useCallback(() => {
    const order: PlayMode[] = ["list_loop", "single_loop", "shuffle", "order"];
    const nextMode = order[(order.indexOf(playModeRef.current) + 1) % order.length];
    setPlayMode(nextMode);
    void nativeSetPlayMode(nextMode);
    const labelMap: Record<PlayMode, string> = {
      list_loop: "列表循环",
      single_loop: "单曲循环",
      shuffle: "随机播放",
      order: "顺序播放",
    };
    notify(`播放模式：${labelMap[nextMode]}`, "info");
  }, [notify]);

  const setSpeed = useCallback((nextSpeed: number) => {
    setSpeedState(nextSpeed);
    if (isTauriMobile()) {
      void nativeAudioSetSpeed(nextSpeed);
    } else if (webAudioRef.current) {
      webAudioRef.current.playbackRate = nextSpeed;
    }
  }, []);

  const toggleFavorite = useCallback(
    async (track: TrackSummary): Promise<boolean> => {
      if (isLocalTrack(track)) {
        const nextFav = await toggleLocalFavorite(track.id);
        const patch = (t: TrackSummary) => (t.id === track.id ? { ...t, is_favorited: nextFav } : t);
        setQueue((prev) => prev.map(patch));
        setCurrentTrack((prev) => (prev ? patch(prev) : prev));
        return nextFav;
      }
      try {
        if (track.is_favorited) {
          await api.delete(`/api/v1/favorites/${track.id}`);
          const patch = (t: TrackSummary) => (t.id === track.id ? { ...t, is_favorited: false } : t);
          setQueue((prev) => prev.map(patch));
          setCurrentTrack((prev) => (prev ? patch(prev) : prev));
          notify("已取消收藏", "info");
          return false;
        } else {
          await api.post(`/api/v1/favorites/${track.id}`);
          const patch = (t: TrackSummary) => (t.id === track.id ? { ...t, is_favorited: true } : t);
          setQueue((prev) => prev.map(patch));
          setCurrentTrack((prev) => (prev ? patch(prev) : prev));
          notify("已加入我喜欢的", "success");
          return true;
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "操作收藏失败", "error");
        return track.is_favorited;
      }
    },
    [api, notify, toggleLocalFavorite]
  );

  return (
    <PlayerContext.Provider
      value={{
        queue,
        currentTrack,
        recentTracks,
        isPlaying,
        isBuffering,
        currentTime,
        duration,
        buffered,
        playMode,
        speed,
        fullscreenOpen,
        setFullscreenOpen,
        cachedTrackIds,
        cachingTrackIds,
        playTrack,
        enqueueTrack,
        removeFromQueue,
        togglePlay,
        seek,
        next,
        previous,
        cyclePlayMode,
        setSpeed,
        manualCacheTrack,
        manualCacheTracks,
        refreshCacheState,
        toggleFavorite,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
};

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error("usePlayer must be used within PlayerProvider");
  return ctx;
}
