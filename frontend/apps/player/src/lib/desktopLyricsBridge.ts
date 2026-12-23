import type {
  ByokAiConfig,
  ByokGenerateResult,
  ByokProgressSnapshot,
  LyricLine,
} from "@honey-starlight/shared";
import { isTauriRuntime } from "./desktop";

export type DesktopLyricsDisplayMode =
  | "text_only"
  | "text_translation"
  | "text_romaji"
  | "all_three";

export interface DesktopLyricsPrefs {
  display_mode: DesktopLyricsDisplayMode;
  font_size: number;
  bg_opacity: number;
}

export interface DesktopLyricsSnapshot {
  visible: boolean;
  locked: boolean;
  track_id: string | null;
  track_title: string;
  artist: string;
  is_playing: boolean;
  current_time_ms: number;
  offset_ms: number;
  has_lyrics: boolean;
  lines: LyricLine[];
  prefs: DesktopLyricsPrefs;
}

const PREFS_STORAGE_KEY = "hs_desktop_lyrics_prefs_v1";

export const DEFAULT_DESKTOP_LYRICS_PREFS: DesktopLyricsPrefs = {
  display_mode: "text_translation",
  font_size: 24,
  bg_opacity: 0.42,
};

export function loadDesktopLyricsPrefs(): DesktopLyricsPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DESKTOP_LYRICS_PREFS };
    return { ...DEFAULT_DESKTOP_LYRICS_PREFS, ...(JSON.parse(raw) as Partial<DesktopLyricsPrefs>) };
  } catch {
    return { ...DEFAULT_DESKTOP_LYRICS_PREFS };
  }
}

export function saveDesktopLyricsPrefs(prefs: DesktopLyricsPrefs): void {
  localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
}

function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!window.__TAURI_INTERNALS__?.invoke) {
    return Promise.reject(new Error("桌面悬浮歌词仅在 Windows 桌面客户端（.exe）中可用"));
  }
  return window.__TAURI_INTERNALS__.invoke<T>(cmd, args);
}

export const desktopLyricsShow = (): Promise<DesktopLyricsSnapshot> =>
  invoke<DesktopLyricsSnapshot>("desktop_lyrics_show");

export const desktopLyricsHide = (): Promise<DesktopLyricsSnapshot> =>
  invoke<DesktopLyricsSnapshot>("desktop_lyrics_hide");

export const desktopLyricsToggle = (): Promise<DesktopLyricsSnapshot> =>
  invoke<DesktopLyricsSnapshot>("desktop_lyrics_toggle");

export const desktopLyricsGetState = (): Promise<DesktopLyricsSnapshot | null> =>
  isTauriRuntime() ? invoke<DesktopLyricsSnapshot>("desktop_lyrics_get_state") : Promise.resolve(null);

export const desktopLyricsSetLocked = (locked: boolean): Promise<DesktopLyricsSnapshot> =>
  invoke<DesktopLyricsSnapshot>("desktop_lyrics_set_locked", { locked });

export const desktopLyricsToggleLocked = (): Promise<DesktopLyricsSnapshot> =>
  invoke<DesktopLyricsSnapshot>("desktop_lyrics_toggle_locked");

export const desktopLyricsUpdatePrefs = (prefs: DesktopLyricsPrefs): Promise<DesktopLyricsSnapshot> => {
  saveDesktopLyricsPrefs(prefs);
  return isTauriRuntime()
    ? invoke<DesktopLyricsSnapshot>("desktop_lyrics_update_prefs", { prefs })
    : Promise.reject(new Error("non-tauri"));
};

export const desktopLyricsSyncPlayback = (args: {
  trackId: string | null;
  trackTitle: string;
  artist: string;
  isPlaying: boolean;
  currentTimeMs: number;
  offsetMs: number;
  hasLyrics: boolean;
  lines?: LyricLine[];
}): Promise<void> => {
  if (!isTauriRuntime()) return Promise.resolve();
  return invoke<void>("desktop_lyrics_sync_playback", {
    trackId: args.trackId,
    trackTitle: args.trackTitle,
    artist: args.artist,
    isPlaying: args.isPlaying,
    currentTimeMs: Math.max(0, Math.round(args.currentTimeMs)),
    offsetMs: Math.round(args.offsetMs),
    hasLyrics: args.hasLyrics,
    lines: args.lines
      ? args.lines.map((l) => ({
          time_ms: Math.max(0, Math.round(l.time_ms)),
          text: l.text,
          translation: l.translation ?? null,
          romaji: l.romaji ?? null,
        }))
      : null,
  }).catch(() => undefined);
};

export const desktopLyricsPushControl = (action: "toggle_play" | "next" | "prev"): Promise<void> =>
  invoke<void>("desktop_lyrics_push_control", { action });

export const desktopLyricsDrainControls = (): Promise<string[]> =>
  isTauriRuntime() ? invoke<string[]>("desktop_lyrics_drain_controls") : Promise.resolve([]);

export const desktopLyricsStartDrag = (): Promise<void> =>
  invoke<void>("desktop_lyrics_start_drag");

export const getByokLyricsProgress = (): Promise<ByokProgressSnapshot | null> =>
  isTauriRuntime()
    ? invoke<ByokProgressSnapshot>("get_byok_lyrics_progress")
    : Promise.resolve(null);

export const invokeByokGenerateLyrics = (args: {
  config: ByokAiConfig;
  trackTitle: string;
  originalArtist?: string | null;
  referenceLyrics?: string;
  audioFilePath?: string;
  audioUrl?: string;
}): Promise<ByokGenerateResult> =>
  invoke<ByokGenerateResult>("byok_generate_lyrics", {
    request: {
      mode: args.config.mode,
      multimodalProvider: args.config.multimodalProvider,
      mmBaseUrl: args.config.mmBaseUrl,
      mmApiKey: args.config.mmApiKey,
      mmModel: args.config.mmModel,
      asrBaseUrl: args.config.asrBaseUrl,
      asrApiKey: args.config.asrApiKey,
      asrModel: args.config.asrModel,
      llmBaseUrl: args.config.llmBaseUrl,
      llmApiKey: args.config.llmApiKey,
      llmModel: args.config.llmModel,
      proxyUrl: args.config.proxyUrl.trim() || null,
      skillPrompt: args.config.skillPrompt,
      trackTitle: args.trackTitle,
      originalArtist: args.originalArtist || null,
      referenceLyrics: args.referenceLyrics || null,
      audioFilePath: args.audioFilePath || null,
      audioUrl: args.audioUrl || null,
    },
  });
