import { useEffect, useRef } from "react";
import {
  extractLocalTrackId,
  isLocalTrack,
  type LyricLine,
  type TrackLyricsResponse,
} from "@honey-starlight/shared";
import { isTauriRuntime } from "../lib/desktop";
import {
  desktopLyricsDrainControls,
  desktopLyricsSyncPlayback,
  desktopLyricsUpdatePrefs,
  loadDesktopLyricsPrefs,
} from "../lib/desktopLyricsBridge";
import { localGetLyrics } from "../lib/localDesktop";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";

export function useDesktopLyricsSync(): void {
  const { api } = useAuth();
  const { currentTrack, isPlaying, currentTime, togglePlay, playNext, playPrev } = usePlayer();

  const lyricsRef = useRef<{
    trackId: string | null;
    hasLyrics: boolean;
    offsetMs: number;
    lines: LyricLine[];
  }>({
    trackId: null,
    hasLyrics: false,
    offsetMs: 0,
    lines: [],
  });

  const actionsRef = useRef({ togglePlay, playNext, playPrev });
  actionsRef.current = { togglePlay, playNext, playPrev };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void desktopLyricsUpdatePrefs(loadDesktopLyricsPrefs()).catch(() => undefined);
  }, []);

  // Poll control actions pushed from the floating desktop lyrics window
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const timer = window.setInterval(() => {
      void desktopLyricsDrainControls().then((actions) => {
        for (const act of actions) {
          if (act === "toggle_play") actionsRef.current.togglePlay();
          else if (act === "next") actionsRef.current.playNext();
          else if (act === "prev") actionsRef.current.playPrev();
        }
      });
    }, 180);
    return () => window.clearInterval(timer);
  }, []);

  // Load lyrics whenever track changes (M5: all track types including live/stream_cut supported)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (!currentTrack) {
      lyricsRef.current = { trackId: null, hasLyrics: false, offsetMs: 0, lines: [] };
      void desktopLyricsSyncPlayback({
        trackId: null,
        trackTitle: "Honey & Starlight",
        artist: "HACHI",
        isPlaying: false,
        currentTimeMs: 0,
        offsetMs: 0,
        hasLyrics: false,
        lines: [],
      });
      return;
    }

    let cancelled = false;
    lyricsRef.current = {
      trackId: currentTrack.id,
      hasLyrics: false,
      offsetMs: 0,
      lines: [],
    };
    void desktopLyricsSyncPlayback({
      trackId: currentTrack.id,
      trackTitle: currentTrack.title,
      artist: currentTrack.artist,
      isPlaying,
      currentTimeMs: currentTime * 1000,
      offsetMs: 0,
      hasLyrics: false,
      lines: [],
    });

    void (async () => {
      try {
        let hasLyrics = false;
        let offsetMs = 0;
        let lines: LyricLine[] = [];
        if (isLocalTrack(currentTrack)) {
          const rec = await localGetLyrics(extractLocalTrackId(currentTrack.id));
          if (rec && rec.lines.length > 0) {
            hasLyrics = true;
            offsetMs = rec.offset_ms ?? 0;
            lines = rec.lines;
          }
        } else {
          const res = await api.get<TrackLyricsResponse>(
            `/api/v1/tracks/${currentTrack.id}/lyrics`
          );
          if (res.has_lyrics && res.lines.length > 0) {
            hasLyrics = true;
            offsetMs = res.offset_ms ?? 0;
            lines = res.lines;
          }
        }
        if (cancelled) return;
        lyricsRef.current = {
          trackId: currentTrack.id,
          hasLyrics,
          offsetMs,
          lines,
        };
        void desktopLyricsSyncPlayback({
          trackId: currentTrack.id,
          trackTitle: currentTrack.title,
          artist: currentTrack.artist,
          isPlaying,
          currentTimeMs: currentTime * 1000,
          offsetMs,
          hasLyrics,
          lines,
        });
      } catch {
        // ignore transient lyrics load failure
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, currentTrack?.id]);

  // Sync real-time playback timestamp without resending full lines array
  useEffect(() => {
    if (!isTauriRuntime() || !currentTrack) return;
    const cur = lyricsRef.current;
    void desktopLyricsSyncPlayback({
      trackId: currentTrack.id,
      trackTitle: currentTrack.title,
      artist: currentTrack.artist,
      isPlaying,
      currentTimeMs: currentTime * 1000,
      offsetMs: cur.offsetMs,
      hasLyrics: cur.hasLyrics,
    });
  }, [currentTrack, isPlaying, currentTime]);
}
