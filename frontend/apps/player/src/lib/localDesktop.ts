import {
  mergeBilingualLrc,
  parseLrcText,
  type HybridPlaylistsState,
  type LyricLine,
  type LyricsProvider,
  type LyricsSearchCandidate,
  type LyricsSource,
  type LocalLyricsRecord,
  type LocalTrackRecord,
  type ManagedToolsStatus,
  type SliceQualityMode,
  type StoragePathsInfo,
  type ToolInstallProgress,
} from "@honey-starlight/shared";
import { isTauriRuntime } from "./desktop";

function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!window.__TAURI_INTERNALS__?.invoke) {
    return Promise.reject(new Error("该功能仅在桌面客户端（.exe）中可用"));
  }
  return window.__TAURI_INTERNALS__.invoke<T>(cmd, args);
}

export function convertLocalFileSrc(filePath: string): string {
  if (!filePath) return "";
  if (/^(https?:|blob:|data:|asset:)/i.test(filePath)) return filePath;
  if (window.__TAURI_INTERNALS__?.convertFileSrc) {
    return window.__TAURI_INTERNALS__.convertFileSrc(filePath);
  }
  return filePath;
}

export interface LocalSliceSegmentArg {
  start_sec: number;
  end_sec: number | null;
  title: string;
  original_artist: string | null;
}

export interface LocalSliceBatchResult {
  stream_title: string;
  tracks: LocalTrackRecord[];
  created_playlist_id: string | null;
  logs: string[];
}

export interface LocalSingleCrawlResult {
  track: LocalTrackRecord;
  logs: string[];
}

export interface LocalSliceProgressSnapshot {
  active: boolean;
  stage: string;
  percent: number;
  detail: string;
  logs: string[];
  error: string | null;
}

export const getStoragePaths = (): Promise<StoragePathsInfo> =>
  invokeTauri<StoragePathsInfo>("get_storage_paths");

export const setStoragePaths = (patch: {
  localLibraryDir?: string;
  toolsDir?: string;
  audioCacheDir?: string;
}): Promise<StoragePathsInfo> =>
  invokeTauri<StoragePathsInfo>("set_storage_paths", {
    localLibraryDir: patch.localLibraryDir,
    toolsDir: patch.toolsDir,
    audioCacheDir: patch.audioCacheDir,
  });

export const resetStoragePaths = (
  key: "local_library_dir" | "tools_dir" | "audio_cache_dir" | "all"
): Promise<StoragePathsInfo> => invokeTauri<StoragePathsInfo>("reset_storage_paths", { key });

export const openDirectoryInExplorer = (path: string): Promise<void> =>
  invokeTauri<void>("open_directory_in_explorer", { path });

export const pickDirectoryDialog = (
  title: string,
  initialDir?: string
): Promise<string | null> =>
  invokeTauri<string | null>("pick_directory_dialog", {
    title,
    initialDir: initialDir || null,
  });

export const pickAudioFilesDialog = (): Promise<string[]> =>
  invokeTauri<string[]>("pick_audio_files_dialog");

export const pickImageFileDialog = (): Promise<string | null> =>
  invokeTauri<string | null>("pick_image_file_dialog");

export const saveBinaryFileDialog = (
  defaultName: string,
  filter: string,
  bytes: Uint8Array
): Promise<string | null> =>
  invokeTauri<string | null>("save_binary_file_dialog", {
    defaultName,
    filter,
    bytes: Array.from(bytes),
  });

export const localListTracks = (): Promise<LocalTrackRecord[]> =>
  isTauriRuntime() ? invokeTauri<LocalTrackRecord[]>("local_list_tracks") : Promise.resolve([]);

export const localImportPaths = (paths: string[]): Promise<LocalTrackRecord[]> =>
  invokeTauri<LocalTrackRecord[]>("local_import_paths", { paths });

export const localImportBytes = async (file: File): Promise<LocalTrackRecord> => {
  const buf = await file.arrayBuffer();
  return invokeTauri<LocalTrackRecord>("local_import_bytes", {
    filename: file.name,
    bytes: Array.from(new Uint8Array(buf)),
  });
};

export const localUpdateTrack = (
  localId: string,
  patch: {
    title?: string;
    artist?: string;
    album_title?: string;
    original_artist?: string;
  }
): Promise<LocalTrackRecord> =>
  invokeTauri<LocalTrackRecord>("local_update_track", { localId, patch });

export const localUpdateTrackCover = (
  localId: string,
  coverPath: string
): Promise<LocalTrackRecord> =>
  invokeTauri<LocalTrackRecord>("local_update_track_cover", { localId, coverPath });

export const localDeleteTrack = (localId: string): Promise<void> =>
  invokeTauri<void>("local_delete_track", { localId });

export const localGetLyrics = (localId: string): Promise<LocalLyricsRecord | null> =>
  isTauriRuntime()
    ? invokeTauri<LocalLyricsRecord | null>("local_get_lyrics", { localId })
    : Promise.resolve(null);

export const localSaveLyrics = (
  localId: string,
  offsetMs: number,
  source: LyricsSource,
  lines: LyricLine[]
): Promise<LocalLyricsRecord> =>
  invokeTauri<LocalLyricsRecord>("local_save_lyrics", {
    localId,
    offsetMs,
    source,
    lines: lines.map((l) => ({
      time_ms: Math.max(0, Math.round(l.time_ms)),
      text: l.text.trim(),
      translation: l.translation?.trim() || null,
      romaji: l.romaji?.trim() || null,
    })),
  });

export const localDeleteLyrics = (localId: string): Promise<void> =>
  invokeTauri<void>("local_delete_lyrics", { localId });

export const localGetHybridState = (): Promise<HybridPlaylistsState> =>
  isTauriRuntime()
    ? invokeTauri<HybridPlaylistsState>("local_get_hybrid_state")
    : Promise.resolve({ cloud_overlays: {}, local_playlists: [], favorite_local_ids: [] });

export const localSaveHybridState = (
  state: HybridPlaylistsState
): Promise<HybridPlaylistsState> =>
  invokeTauri<HybridPlaylistsState>("local_save_hybrid_state", { state });

export const detectManagedTools = (): Promise<ManagedToolsStatus> =>
  invokeTauri<ManagedToolsStatus>("detect_managed_tools");

export const getToolInstallProgress = (): Promise<ToolInstallProgress | null> =>
  isTauriRuntime()
    ? invokeTauri<ToolInstallProgress>("get_tool_install_progress")
    : Promise.resolve(null);

export const installManagedTools = (args: {
  proxyUrl?: string;
  githubMirror?: string;
  forceReinstall?: boolean;
}): Promise<ManagedToolsStatus> =>
  invokeTauri<ManagedToolsStatus>("install_managed_tools", {
    proxyUrl: args.proxyUrl || null,
    githubMirror: args.githubMirror || null,
    forceReinstall: Boolean(args.forceReinstall),
  });

export const getLocalSliceProgress = (): Promise<LocalSliceProgressSnapshot | null> =>
  isTauriRuntime()
    ? invokeTauri<LocalSliceProgressSnapshot>("get_local_slice_progress")
    : Promise.resolve(null);

export const runLocalCrawlSingle = (args: {
  url: string;
  proxyUrl?: string;
  cookiesPath?: string;
  qualityMode: SliceQualityMode;
  titleOverride?: string;
  artistOverride?: string;
  originalArtistOverride?: string;
  albumOverride?: string;
}): Promise<LocalSingleCrawlResult> =>
  invokeTauri<LocalSingleCrawlResult>("local_crawl_single_track", {
    url: args.url,
    proxyUrl: args.proxyUrl || null,
    cookiesPath: args.cookiesPath || null,
    qualityMode: args.qualityMode,
    titleOverride: args.titleOverride || null,
    artistOverride: args.artistOverride || null,
    originalArtistOverride: args.originalArtistOverride || null,
    albumOverride: args.albumOverride || null,
  });

export const runLocalSliceStream = (args: {
  url: string;
  proxyUrl?: string;
  cookiesPath?: string;
  qualityMode: SliceQualityMode;
  autoCreatePlaylist: boolean;
  playlistNameOverride?: string;
  segments: LocalSliceSegmentArg[];
}): Promise<LocalSliceBatchResult> =>
  invokeTauri<LocalSliceBatchResult>("local_slice_stream", {
    url: args.url,
    proxyUrl: args.proxyUrl || null,
    cookiesPath: args.cookiesPath || null,
    qualityMode: args.qualityMode,
    autoCreatePlaylist: args.autoCreatePlaylist,
    playlistNameOverride: args.playlistNameOverride || null,
    segments: args.segments,
  });

export const localHttpGet = (
  url: string,
  proxyUrl?: string,
  referer?: string
): Promise<string> =>
  invokeTauri<string>("local_http_get", {
    url,
    proxyUrl: proxyUrl || null,
    referer: referer || null,
  });

export async function searchLocalLyricsDirect(
  title: string,
  artist: string,
  provider: LyricsProvider,
  proxyUrl?: string
): Promise<{ items: LyricsSearchCandidate[]; warnings: string[] }> {
  const warnings: string[] = [];
  const items: LyricsSearchCandidate[] = [];

  if (provider === "all" || provider === "netease") {
    try {
      const kw = [title.trim(), artist.trim()].filter(Boolean).join(" ");
      if (kw) {
        const raw = await localHttpGet(
          `https://music.163.com/api/search/get?s=${encodeURIComponent(kw)}&type=1&limit=5&offset=0`,
          proxyUrl,
          "https://music.163.com/"
        );
        const songs = (JSON.parse(raw) as { result?: { songs?: { id: number; name: string; duration?: number; artists?: { name: string }[] }[] } })?.result?.songs ?? [];
        for (const s of songs.slice(0, 5)) {
          try {
            const rawLyr = await localHttpGet(
              `https://music.163.com/api/song/lyric?id=${s.id}&lv=1&tv=1&rv=1`,
              proxyUrl,
              "https://music.163.com/"
            );
            const data = JSON.parse(rawLyr) as { lrc?: { lyric?: string }; tlyric?: { lyric?: string }; romalrc?: { lyric?: string } };
            const mainRaw = data.lrc?.lyric?.trim() ?? "";
            if (!mainRaw) continue;
            const lines = mergeBilingualLrc(mainRaw, data.tlyric?.lyric?.trim() || null, data.romalrc?.lyric?.trim() || null);
            if (lines.length === 0) continue;
            items.push({
              provider: "netease",
              title: s.name,
              artist: (s.artists ?? []).map((a) => a.name).join(" / ") || artist || "Unknown",
              duration_sec: s.duration ? Math.round(s.duration / 1000) : null,
              synced: /\[\d{1,3}:\d{2}/.test(mainRaw),
              has_translation: lines.some((l) => Boolean(l.translation)),
              has_romaji: lines.some((l) => Boolean(l.romaji)),
              lines,
            });
          } catch {
            // ignore
          }
        }
      }
    } catch (err) {
      warnings.push(`本机网易云检索失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (provider === "all" || provider === "lrclib") {
    try {
      const params = new URLSearchParams();
      if (title.trim()) params.set("track_name", title.trim());
      if (artist.trim()) params.set("artist_name", artist.trim());
      const raw = await localHttpGet(`https://lrclib.net/api/search?${params.toString()}`, proxyUrl);
      const list = JSON.parse(raw) as { trackName?: string; artistName?: string; duration?: number; syncedLyrics?: string | null; plainLyrics?: string | null }[];
      if (Array.isArray(list)) {
        for (const item of list.slice(0, 8)) {
          const rawText = item.syncedLyrics?.trim() || item.plainLyrics?.trim() || "";
          if (!rawText) continue;
          const lines = parseLrcText(rawText);
          if (lines.length === 0) continue;
          items.push({
            provider: "lrclib",
            title: item.trackName ?? title,
            artist: item.artistName ?? artist ?? "Unknown",
            duration_sec: item.duration ? Math.round(item.duration) : null,
            synced: Boolean(item.syncedLyrics?.trim()),
            has_translation: lines.some((l) => Boolean(l.translation)),
            has_romaji: lines.some((l) => Boolean(l.romaji)),
            lines,
          });
        }
      }
    } catch (err) {
      warnings.push(`本机 LRCLIB 检索失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { items, warnings };
}
