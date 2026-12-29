import type {
  HybridPlaylistsState,
  LocalTrackRecord,
  SliceQualityMode,
} from "@honey-starlight/shared";
import { invokeNative, isTauriMobile } from "./mobileBridge";

export type SliceStrategy = "auto" | "full_audio" | "sections";

export interface CrawlerSettings {
  proxyUrl: string;
  mirrorPrefix: string;
  useCookies: boolean;
  extractorArgs: string;
  defaultQuality: SliceQualityMode;
  defaultStrategy: SliceStrategy;
}

export const DEFAULT_CRAWLER_SETTINGS: CrawlerSettings = {
  proxyUrl: "",
  mirrorPrefix: "https://gh-proxy.com/",
  useCookies: true,
  extractorArgs: "",
  defaultQuality: "m4a_192k",
  defaultStrategy: "auto",
};

const CRAWLER_CFG_KEY = "hs_mobile_crawler_cfg_v1";

export function loadCrawlerSettings(): CrawlerSettings {
  try {
    const raw = localStorage.getItem(CRAWLER_CFG_KEY);
    if (!raw) return DEFAULT_CRAWLER_SETTINGS;
    return { ...DEFAULT_CRAWLER_SETTINGS, ...(JSON.parse(raw) as Partial<CrawlerSettings>) };
  } catch {
    return DEFAULT_CRAWLER_SETTINGS;
  }
}

export function saveCrawlerSettings(cfg: CrawlerSettings): void {
  localStorage.setItem(CRAWLER_CFG_KEY, JSON.stringify(cfg));
}

export function resolveLocalFileSrc(filePath: string): string {
  if (!filePath) return "";
  if (filePath.startsWith("http://") || filePath.startsWith("https://") || filePath.startsWith("data:")) {
    return filePath;
  }
  const internals = (
    window as unknown as {
      __TAURI_INTERNALS__?: { convertFileSrc?: (path: string, protocol?: string) => string };
    }
  ).__TAURI_INTERNALS__;
  if (typeof internals?.convertFileSrc === "function") {
    return internals.convertFileSrc(filePath);
  }
  return `http://asset.localhost/${encodeURIComponent(filePath)}`;
}

export interface LocalStorageStats {
  trackCount: number;
  totalBytes: number;
  dirPath: string;
}

export interface CrawlerEngineInfo {
  initialized: boolean;
  ytDlpVersion: string;
  ffmpegReady: boolean;
}

export interface ProbeUrlResult {
  title: string;
  uploader: string;
  durationSec: number;
  thumbnailUrl: string | null;
  webpageUrl: string;
}

export interface ProxyTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}

export interface UpdateYtDlpResult {
  ok: boolean;
  version: string;
  bytes: number;
}

export interface CookiesStatus {
  exists: boolean;
  lineCount: number;
  hasLoginSession: boolean;
  updatedAt: number;
  cancelled?: boolean;
}

export interface SliceItemInput {
  title: string;
  artist: string;
  originalArtist: string | null;
  albumTitle: string | null;
  startSec: number;
  endSec: number;
}

export interface BatchFailedItem {
  title: string;
  url: string;
  reason: string;
}

export interface CrawlerStatus {
  active: boolean;
  taskId: string | null;
  mode: "idle" | "single" | "slice" | "batch";
  stage: "idle" | "init" | "downloading" | "slicing" | "saving" | "done" | "cancelled" | "error";
  percent: number;
  detail: string;
  currentIndex: number;
  totalItems: number;
  cleanedTempBytes?: number;
  batchPlaylistName?: string | null;
  error: string | null;
  logs: string[];
  completedTracks: LocalTrackRecord[];
  failedItems?: BatchFailedItem[];
}

export async function localListTracks(): Promise<LocalTrackRecord[]> {
  if (!isTauriMobile()) return [];
  return invokeNative<LocalTrackRecord[]>("local_list_tracks");
}

export async function localUpsertTracks(tracks: LocalTrackRecord[]): Promise<LocalTrackRecord[]> {
  if (!isTauriMobile()) return tracks;
  return invokeNative<LocalTrackRecord[]>("local_upsert_tracks", { tracks });
}

export async function localUpdateTrackMeta(payload: {
  id: string;
  title: string;
  artist: string;
  albumTitle: string | null;
  originalArtist: string | null;
  coverPath: string | null;
}): Promise<LocalTrackRecord> {
  return invokeNative<LocalTrackRecord>("local_update_track_meta", {
    id: payload.id,
    title: payload.title,
    artist: payload.artist,
    albumTitle: payload.albumTitle,
    originalArtist: payload.originalArtist,
    coverPath: payload.coverPath,
  });
}

export async function localDeleteTrack(id: string): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("local_delete_track", { id });
}

export async function localGetStorageStats(): Promise<LocalStorageStats> {
  if (!isTauriMobile()) {
    return { trackCount: 0, totalBytes: 0, dirPath: "" };
  }
  return invokeNative<LocalStorageStats>("local_get_storage_stats");
}

export async function hybridGetState(): Promise<HybridPlaylistsState> {
  if (!isTauriMobile()) {
    return { cloud_overlays: {}, local_playlists: [], favorite_local_ids: [] };
  }
  return invokeNative<HybridPlaylistsState>("hybrid_get_state");
}

export async function hybridSaveState(state: HybridPlaylistsState): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("hybrid_save_state", { state });
}

export async function localPickAudioFiles(): Promise<{
  cancelled: boolean;
  items: LocalTrackRecord[];
}> {
  return invokeNative("local_pick_audio_files");
}

export async function localPickCoverImage(): Promise<{
  cancelled: boolean;
  coverPath?: string;
}> {
  return invokeNative("local_pick_cover_image");
}

export async function localExportToMusic(
  audioPath: string,
  title: string
): Promise<{ exportedPath: string }> {
  return invokeNative("local_export_to_music", { audioPath, title });
}

export async function crawlerGetEngineInfo(): Promise<CrawlerEngineInfo> {
  if (!isTauriMobile()) {
    return { initialized: false, ytDlpVersion: "preview", ffmpegReady: false };
  }
  return invokeNative<CrawlerEngineInfo>("crawler_get_engine_info");
}

export async function crawlerProbeUrl(payload: {
  url: string;
  proxyUrl: string;
  useCookies: boolean;
  extractorArgs: string;
}): Promise<ProbeUrlResult> {
  return invokeNative<ProbeUrlResult>("crawler_probe_url", {
    url: payload.url,
    proxyUrl: payload.proxyUrl || null,
    useCookies: payload.useCookies,
    extractorArgs: payload.extractorArgs || null,
  });
}

export async function crawlerTestProxy(proxyUrl: string): Promise<ProxyTestResult> {
  return invokeNative<ProxyTestResult>("crawler_test_proxy", {
    proxyUrl: proxyUrl || null,
  });
}

export async function crawlerUpdateYtDlp(
  proxyUrl: string,
  mirrorPrefix: string
): Promise<UpdateYtDlpResult> {
  return invokeNative<UpdateYtDlpResult>("crawler_update_yt_dlp", {
    proxyUrl: proxyUrl || null,
    mirrorPrefix: mirrorPrefix || null,
  });
}

export async function crawlerStartSingle(payload: {
  url: string;
  qualityMode: SliceQualityMode;
  title: string;
  artist: string;
  originalArtist: string | null;
  albumTitle: string | null;
  proxyUrl: string;
  useCookies: boolean;
  extractorArgs: string;
}): Promise<{ taskId: string }> {
  return invokeNative("crawler_start_single", {
    url: payload.url,
    qualityMode: payload.qualityMode,
    title: payload.title,
    artist: payload.artist,
    originalArtist: payload.originalArtist,
    albumTitle: payload.albumTitle,
    proxyUrl: payload.proxyUrl || null,
    useCookies: payload.useCookies,
    extractorArgs: payload.extractorArgs || null,
  });
}

export async function crawlerStartSlice(payload: {
  url: string;
  qualityMode: SliceQualityMode;
  strategy: SliceStrategy;
  slices: SliceItemInput[];
  proxyUrl: string;
  useCookies: boolean;
  extractorArgs: string;
}): Promise<{ taskId: string }> {
  return invokeNative("crawler_start_slice", {
    url: payload.url,
    qualityMode: payload.qualityMode,
    strategy: payload.strategy,
    slices: payload.slices,
    proxyUrl: payload.proxyUrl || null,
    useCookies: payload.useCookies,
    extractorArgs: payload.extractorArgs || null,
  });
}

export async function crawlerGetStatus(): Promise<CrawlerStatus> {
  if (!isTauriMobile()) {
    return {
      active: false,
      taskId: null,
      mode: "idle",
      stage: "idle",
      percent: 0,
      detail: "",
      currentIndex: 0,
      totalItems: 0,
      cleanedTempBytes: 0,
      error: null,
      logs: [],
      completedTracks: [],
    };
  }
  return invokeNative<CrawlerStatus>("crawler_get_status");
}

export async function crawlerCancel(): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("crawler_cancel");
}

export async function crawlerReset(): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("crawler_reset");
}

export async function cookiesGetStatus(): Promise<CookiesStatus> {
  if (!isTauriMobile()) {
    return { exists: false, lineCount: 0, hasLoginSession: false, updatedAt: 0 };
  }
  return invokeNative<CookiesStatus>("cookies_get_status");
}

export async function cookiesSaveText(rawText: string): Promise<CookiesStatus> {
  return invokeNative<CookiesStatus>("cookies_save_text", { rawText });
}

export async function cookiesClear(): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("cookies_clear");
}

export async function cookiesOpenWebViewLogin(): Promise<CookiesStatus> {
  return invokeNative<CookiesStatus>("cookies_open_webview_login");
}

export async function cookiesPickFile(): Promise<CookiesStatus> {
  return invokeNative<CookiesStatus>("cookies_pick_file");
}
