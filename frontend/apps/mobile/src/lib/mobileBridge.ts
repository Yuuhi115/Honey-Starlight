import type { TrackSummary } from "@honey-starlight/shared";

interface TauriInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
  }
}

export function isTauriMobile(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__?.invoke);
}

export async function invokeNative<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!window.__TAURI_INTERNALS__?.invoke) {
    throw new Error("当前不在 Android 客户端容器内");
  }
  try {
    return await window.__TAURI_INTERNALS__.invoke<T>(cmd, args);
  } catch (err) {
    if (typeof err === "string") throw new Error(err);
    if (err instanceof Error) throw err;
    throw new Error(String(err));
  }
}

export interface MobileQueueTrackPayload {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  localPath: string | null;
  streamUrl: string | null;
  durationSec: number;
}

export interface MobileAudioSnapshot {
  trackId: string | null;
  queueIndex: number;
  positionMs: number;
  durationMs: number;
  bufferedMs: number;
  isPlaying: boolean;
  isBuffering: boolean;
  speed: number;
  playMode: string;
  error: string | null;
}

export interface CacheStats {
  count: number;
  totalBytes: number;
  trackIds: string[];
}

export interface DeviceInfo {
  manufacturer: string;
  model: string;
  sdkInt: number;
  isXiaomi: boolean;
}

export interface MobileStorageInfo {
  mode: "internal" | "external";
  externalAvailable: boolean;
  localLibraryDir: string;
  audioCacheDir: string;
  internalLocalDir: string;
  externalLocalDir: string | null;
  internalCacheDir: string;
  externalCacheDir: string | null;
  localBytes: number;
  cacheBytes: number;
  tempBytes: number;
}

export interface NativeHttpResponse {
  status: number;
  contentType: string;
  body: string;
}

const CACHED_META_KEY = "hs_mobile_cached_meta_v1";

export function loadCachedMetaMap(): Record<string, TrackSummary> {
  try {
    const raw = localStorage.getItem(CACHED_META_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, TrackSummary>;
  } catch {
    return {};
  }
}

export function saveCachedMeta(track: TrackSummary): void {
  const map = loadCachedMetaMap();
  map[track.id] = track;
  localStorage.setItem(CACHED_META_KEY, JSON.stringify(map));
}

export function removeCachedMeta(trackId: string): void {
  const map = loadCachedMetaMap();
  delete map[trackId];
  localStorage.setItem(CACHED_META_KEY, JSON.stringify(map));
}

export function clearCachedMeta(): void {
  localStorage.removeItem(CACHED_META_KEY);
}

export async function getCachedAudioPath(trackId: string): Promise<string | null> {
  if (!isTauriMobile()) return null;
  try {
    return await invokeNative<string | null>("cache_get_audio_path", { trackId });
  } catch {
    return null;
  }
}

export async function saveCachedAudioBytes(
  trackId: string,
  bytes: Uint8Array,
  maxBytes: number
): Promise<string | null> {
  if (!isTauriMobile()) return null;
  return invokeNative<string>("cache_save_audio", {
    trackId,
    bytes: Array.from(bytes),
    maxBytes,
  });
}

export async function downloadCachedAudio(
  trackId: string,
  streamUrl: string,
  maxBytes: number
): Promise<string | null> {
  if (!isTauriMobile()) return null;
  return invokeNative<string>("cache_download_audio", {
    trackId,
    streamUrl,
    maxBytes,
  });
}

export async function deleteCachedAudio(trackId: string): Promise<void> {
  if (isTauriMobile()) {
    await invokeNative("cache_delete_audio", { trackId });
  }
  removeCachedMeta(trackId);
}

export async function clearAllCachedAudio(): Promise<void> {
  if (isTauriMobile()) {
    await invokeNative("cache_clear_all");
  }
  clearCachedMeta();
}

export async function getCacheStats(): Promise<CacheStats> {
  if (!isTauriMobile()) {
    return { count: 0, totalBytes: 0, trackIds: [] };
  }
  return invokeNative<CacheStats>("cache_get_stats");
}

export async function setNativeAuthContext(
  serverUrl: string,
  accessToken: string,
  mediaTicket: string
): Promise<void> {
  if (!isTauriMobile()) return;
  try {
    await invokeNative("mobile_set_auth_context", { serverUrl, accessToken, mediaTicket });
  } catch {
    // Non-Android preview ignore
  }
}

export async function nativeSetQueueAndPlay(
  queue: MobileQueueTrackPayload[],
  startIndex: number,
  playMode: string,
  speed: number
): Promise<void> {
  await invokeNative("mobile_set_queue_and_play", { queue, startIndex, playMode, speed });
}

export async function nativeUpdateQueue(
  queue: MobileQueueTrackPayload[],
  activeTrackId: string | null
): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("mobile_update_queue", { queue, activeTrackId }).catch(() => undefined);
}

export async function nativeSetPlayMode(playMode: string): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("mobile_set_play_mode", { playMode }).catch(() => undefined);
}

export async function nativeAudioPlay(): Promise<void> {
  await invokeNative("mobile_audio_play");
}

export async function nativeAudioPause(): Promise<void> {
  await invokeNative("mobile_audio_pause");
}

export async function nativeAudioSeek(positionMs: number): Promise<void> {
  await invokeNative("mobile_audio_seek", { positionMs: Math.max(0, Math.round(positionMs)) });
}

export async function nativeAudioNext(): Promise<void> {
  await invokeNative("mobile_audio_next");
}

export async function nativeAudioPrevious(): Promise<void> {
  await invokeNative("mobile_audio_previous");
}

export async function nativeAudioSetSpeed(speed: number): Promise<void> {
  await invokeNative("mobile_audio_set_speed", { speed });
}

export async function nativeAudioStop(): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("mobile_audio_stop").catch(() => undefined);
}

export async function nativeGetAudioState(): Promise<MobileAudioSnapshot> {
  return invokeNative<MobileAudioSnapshot>("mobile_audio_get_state");
}

export async function nativeSetStatusBarStyle(isLight: boolean): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("mobile_set_status_bar_style", { isLight }).catch(() => undefined);
}

export async function nativeSaveImageToGallery(
  fileName: string,
  base64Data: string
): Promise<{ savedPath: string }> {
  return invokeNative<{ savedPath: string }>("mobile_save_image_to_gallery", {
    fileName,
    base64Data,
  });
}

export async function nativeShareImageFile(fileName: string, base64Data: string): Promise<void> {
  await invokeNative("mobile_share_image_file", { fileName, base64Data });
}

export async function nativeOpenBatterySettings(): Promise<void> {
  await invokeNative("mobile_open_battery_settings");
}

export async function nativeOpenAutostartSettings(): Promise<void> {
  await invokeNative("mobile_open_autostart_settings");
}

export async function nativeGetDeviceInfo(): Promise<DeviceInfo | null> {
  if (!isTauriMobile()) return null;
  try {
    return await invokeNative<DeviceInfo>("mobile_get_device_info");
  } catch {
    return null;
  }
}

export async function nativeHttpFetch(input: string, init?: RequestInit): Promise<Response> {
  const method = (init?.method || "GET").toUpperCase();
  const headersObj: Record<string, string> = {};
  if (init?.headers) {
    const h = new Headers(init.headers);
    h.forEach((value, key) => {
      headersObj[key] = value;
    });
  }
  const body =
    typeof init?.body === "string"
      ? init.body
      : init?.body instanceof URLSearchParams
        ? init.body.toString()
        : null;

  const res = await invokeNative<NativeHttpResponse>("mobile_http_request", {
    url: input,
    method,
    headers: headersObj,
    body,
    timeoutMs: 15000,
  });

  const respHeaders = new Headers();
  if (res.contentType) {
    respHeaders.set("content-type", res.contentType);
  }
  const nullBodyStatus = res.status === 204 || res.status === 205 || res.status === 304;
  return new Response(nullBodyStatus ? null : res.body, {
    status: res.status,
    headers: respHeaders,
  });
}

export async function nativeStorageGetInfo(): Promise<MobileStorageInfo | null> {
  if (!isTauriMobile()) return null;
  try {
    return await invokeNative<MobileStorageInfo>("storage_get_info");
  } catch {
    return null;
  }
}

export async function nativeStorageSetMode(
  mode: "internal" | "external"
): Promise<MobileStorageInfo> {
  return invokeNative<MobileStorageInfo>("storage_set_mode", { mode });
}

export async function nativeStorageClearTemp(): Promise<{ freedBytes: number }> {
  return invokeNative<{ freedBytes: number }>("storage_clear_temp");
}

export async function nativeSetKeepScreenOn(enabled: boolean): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("mobile_set_keep_screen_on", { enabled }).catch(() => undefined);
}
