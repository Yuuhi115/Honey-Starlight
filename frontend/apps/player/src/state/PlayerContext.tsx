import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  extractLocalTrackId,
  isLocalTrack,
  type PlayTicketResponse,
  type TrackSummary,
} from "@honey-starlight/shared";
import { cacheAudioFromUrl, getCachedAudioUrl } from "../lib/desktop";
import { convertLocalFileSrc } from "../lib/localDesktop";
import { useAuth } from "./AuthContext";
import { useLocalLibrary } from "./LocalLibraryContext";
import { useSettings } from "./SettingsContext";
import { useToast } from "./ToastContext";

export type PlayMode = "list" | "single" | "shuffle";

interface PlayerContextValue {
  currentTrack: TrackSummary | null;
  queue: TrackSummary[];
  isPlaying: boolean;
  isLoadingAudio: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playbackRate: number;
  playMode: PlayMode;
  fullscreenOpen: boolean;
  fullscreenTab: "lyrics" | "comments";
  queueOpen: boolean;
  cachingTrackIds: Set<string>;
  playTrack: (track: TrackSummary, newQueue?: TrackSummary[]) => Promise<void>;
  togglePlay: () => void;
  playNext: () => void;
  playPrev: () => void;
  seek: (sec: number) => void;
  setVolume: (vol: number) => void;
  setPlaybackRate: (rate: number) => void;
  cyclePlayMode: () => void;
  enqueueTrack: (track: TrackSummary) => void;
  removeFromQueue: (trackId: string) => void;
  setFullscreenOpen: (open: boolean) => void;
  setFullscreenTab: (tab: "lyrics" | "comments") => void;
  setQueueOpen: (open: boolean) => void;
  toggleFavorite: (track: TrackSummary) => Promise<boolean>;
  manualCacheTrack: (track: TrackSummary) => Promise<void>;
  manualCacheTracks: (tracks: TrackSummary[]) => Promise<void>;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { api, isOffline } = useAuth();
  const { toggleLocalFavorite } = useLocalLibrary();
  const { settings, cachedIds, refreshCacheList } = useSettings();
  const { notify } = useToast();

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const historyTimerRef = useRef<number | null>(null);

  const [queue, setQueue] = useState<TrackSummary[]>([]);
  const [currentTrack, setCurrentTrack] = useState<TrackSummary | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [playbackRate, setPlaybackRateState] = useState(1.0);
  const [playMode, setPlayMode] = useState<PlayMode>("list");
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [fullscreenTab, setFullscreenTab] = useState<"lyrics" | "comments">("lyrics");
  const [queueOpen, setQueueOpen] = useState(false);
  const [cachingTrackIds, setCachingTrackIds] = useState<Set<string>>(new Set());

  const playNextRef = useRef<() => void>(() => {});

  useEffect(() => {
    const audio = new Audio();
    audio.preload = "auto";
    audio.volume = volume;
    audioRef.current = audio;

    const onTime = () => setCurrentTime(audio.currentTime || 0);
    const onMeta = () => setDuration(audio.duration || 0);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => playNextRef.current();

    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);

    return () => {
      audio.pause();
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    };
  }, []);

  const manualCacheTrack = useCallback(
    async (track: TrackSummary) => {
      if (isLocalTrack(track)) {
        notify(`「${track.title}」为本机曲库音频，已在当前设备本地存储`, "info");
        return;
      }
      if (settings.cachePolicy === "off") {
        notify("当前已关闭本地缓存，请先在设置中切换为「自动」或「手动确认缓存」", "info");
        return;
      }
      if (cachedIds.has(track.id)) {
        notify(`「${track.title}」已在本地缓存中`, "info");
        return;
      }
      setCachingTrackIds((prev) => new Set(prev).add(track.id));
      try {
        const ticket = await api.post<PlayTicketResponse>(`/api/v1/tracks/${track.id}/play-ticket`);
        const fullUrl = api.resolveStreamUrl(ticket.stream_url);
        await cacheAudioFromUrl(track, fullUrl, settings.maxCacheGb * 1024 * 1024 * 1024);
        refreshCacheList();
        notify(`已缓存「${track.title}」到本地`, "success");
      } catch (err) {
        notify(err instanceof Error ? err.message : "缓存音频失败", "error");
      } finally {
        setCachingTrackIds((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      }
    },
    [api, cachedIds, notify, refreshCacheList, settings.cachePolicy, settings.maxCacheGb]
  );

  const manualCacheTracks = useCallback(
    async (tracks: TrackSummary[]) => {
      if (settings.cachePolicy === "off") {
        notify("当前已关闭本地缓存，请先在设置中开启缓存模式", "info");
        return;
      }
      let okCount = 0;
      for (const track of tracks) {
        if (isLocalTrack(track) || cachedIds.has(track.id)) continue;
        try {
          await manualCacheTrack(track);
          okCount += 1;
        } catch {
          // continue batch
        }
      }
      if (okCount > 0) notify(`批量缓存完成，共新增 ${okCount} 首`, "success");
    },
    [cachedIds, manualCacheTrack, notify, settings.cachePolicy]
  );

  const playTrack = useCallback(
    async (track: TrackSummary, newQueue?: TrackSummary[]) => {
      const audio = audioRef.current;
      if (!audio) return;

      if (newQueue && newQueue.length > 0) {
        setQueue(newQueue);
      } else {
        setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
      }

      setCurrentTrack(track);
      setIsLoadingAudio(true);
      setCurrentTime(0);
      setDuration(track.duration_sec || 0);
      if (historyTimerRef.current) window.clearTimeout(historyTimerRef.current);

      try {
        const localMode = isLocalTrack(track);
        let sourceUrl: string | null = null;
        let remoteStreamUrl: string | null = null;

        if (localMode) {
          if (!track.local_audio_path) {
            throw new Error("未找到该本机曲目的音频文件路径");
          }
          sourceUrl = convertLocalFileSrc(track.local_audio_path);
        } else {
          sourceUrl = await getCachedAudioUrl(track.id);
          if (!sourceUrl) {
            if (isOffline) {
              throw new Error("当前处于离线状态，该曲目尚未缓存到本地");
            }
            const ticket = await api.post<PlayTicketResponse>(`/api/v1/tracks/${track.id}/play-ticket`);
            remoteStreamUrl = api.resolveStreamUrl(ticket.stream_url);
            sourceUrl = remoteStreamUrl;
          }
        }

        if (blobUrlRef.current && blobUrlRef.current !== sourceUrl) {
          URL.revokeObjectURL(blobUrlRef.current);
          blobUrlRef.current = null;
        }
        if (sourceUrl.startsWith("blob:")) {
          blobUrlRef.current = sourceUrl;
        }

        audio.src = sourceUrl;
        audio.playbackRate = playbackRate;
        if (settings.fadeInOnSwitch) {
          audio.volume = 0.05;
          await audio.play();
          let step = 0;
          const timer = window.setInterval(() => {
            step += 1;
            audio.volume = Math.min(volume, 0.05 + (volume - 0.05) * (step / 6));
            if (step >= 6) window.clearInterval(timer);
          }, 45);
        } else {
          audio.volume = volume;
          await audio.play();
        }

        if (!localMode && !isOffline) {
          historyTimerRef.current = window.setTimeout(() => {
            api.post("/api/v1/history/plays", { track_id: track.id }).catch(() => undefined);
          }, 5000);
        }

        if (!localMode && remoteStreamUrl && settings.cachePolicy === "auto" && !cachedIds.has(track.id)) {
          cacheAudioFromUrl(track, remoteStreamUrl, settings.maxCacheGb * 1024 * 1024 * 1024)
            .then(() => refreshCacheList())
            .catch(() => undefined);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "播放音频失败", "error");
        setIsPlaying(false);
      } finally {
        setIsLoadingAudio(false);
      }
    },
    [
      api,
      cachedIds,
      isOffline,
      notify,
      playbackRate,
      refreshCacheList,
      settings.cachePolicy,
      settings.fadeInOnSwitch,
      settings.maxCacheGb,
      volume,
    ]
  );

  const playNext = useCallback(() => {
    if (!currentTrack || queue.length === 0) return;
    if (playMode === "single") {
      void playTrack(currentTrack, queue);
      return;
    }
    if (playMode === "shuffle" && queue.length > 1) {
      const candidates = queue.filter((t) => t.id !== currentTrack.id);
      const next = candidates[Math.floor(Math.random() * candidates.length)];
      if (next) void playTrack(next, queue);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const next = queue[(idx + 1) % queue.length];
    if (next) void playTrack(next, queue);
  }, [currentTrack, playMode, playTrack, queue]);

  playNextRef.current = playNext;

  const playPrev = useCallback(() => {
    if (!currentTrack || queue.length === 0) return;
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const prev = queue[(idx - 1 + queue.length) % queue.length];
    if (prev) void playTrack(prev, queue);
  }, [currentTrack, playTrack, queue]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      void audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }, [currentTrack]);

  const seek = useCallback((sec: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = sec;
    setCurrentTime(sec);
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    if (audioRef.current) audioRef.current.volume = clamped;
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, []);

  const cyclePlayMode = useCallback(() => {
    setPlayMode((prev) => (prev === "list" ? "single" : prev === "single" ? "shuffle" : "list"));
  }, []);

  const enqueueTrack = useCallback(
    (track: TrackSummary) => {
      setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
      notify(`已将「${track.title}」加入播放队列`, "info");
    },
    [notify]
  );

  const removeFromQueue = useCallback((trackId: string) => {
    setQueue((prev) => prev.filter((t) => t.id !== trackId));
  }, []);

  const toggleFavorite = useCallback(
    async (track: TrackSummary) => {
      if (isLocalTrack(track)) {
        try {
          const nextFav = await toggleLocalFavorite(extractLocalTrackId(track.id));
          setCurrentTrack((prev) => (prev?.id === track.id ? { ...prev, is_favorited: nextFav } : prev));
          setQueue((prev) =>
            prev.map((item) => (item.id === track.id ? { ...item, is_favorited: nextFav } : item))
          );
          notify(nextFav ? "已加入本机收藏" : "已取消本机收藏", "success");
          return nextFav;
        } catch (err) {
          notify(err instanceof Error ? err.message : "本机收藏操作失败", "error");
          return track.is_favorited;
        }
      }
      const nextFav = !track.is_favorited;
      try {
        if (nextFav) {
          await api.post(`/api/v1/favorites/${track.id}`);
        } else {
          await api.delete(`/api/v1/favorites/${track.id}`);
        }
        setCurrentTrack((prev) => (prev?.id === track.id ? { ...prev, is_favorited: nextFav } : prev));
        setQueue((prev) =>
          prev.map((item) => (item.id === track.id ? { ...item, is_favorited: nextFav } : item))
        );
        notify(nextFav ? "已添加到我喜欢的" : "已取消收藏", "success");
        return nextFav;
      } catch (err) {
        notify(err instanceof Error ? err.message : "收藏操作失败", "error");
        return track.is_favorited;
      }
    },
    [api, notify, toggleLocalFavorite]
  );

  return (
    <PlayerContext.Provider
      value={{
        currentTrack,
        queue,
        isPlaying,
        isLoadingAudio,
        currentTime,
        duration,
        volume,
        playbackRate,
        playMode,
        fullscreenOpen,
        fullscreenTab,
        queueOpen,
        cachingTrackIds,
        playTrack,
        togglePlay,
        playNext,
        playPrev,
        seek,
        setVolume,
        setPlaybackRate,
        cyclePlayMode,
        enqueueTrack,
        removeFromQueue,
        setFullscreenOpen,
        setFullscreenTab,
        setQueueOpen,
        toggleFavorite,
        manualCacheTrack,
        manualCacheTracks,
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
