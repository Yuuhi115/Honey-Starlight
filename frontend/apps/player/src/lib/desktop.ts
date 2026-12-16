import type { TrackSummary } from "@honey-starlight/shared";

interface TauriInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  convertFileSrc?: (path: string, protocol?: string) => string;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
  }
}

export interface CachedAudioMeta {
  trackId: string;
  sizeBytes: number;
  cachedAt: string;
  sha256: string | null;
  track?: TrackSummary;
}

const CACHE_META_KEY = "hs_player_cache_meta_v1";
const WEB_CACHE_NAME = "honey-starlight-audio-v1";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__?.invoke);
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!window.__TAURI_INTERNALS__?.invoke) {
    throw new Error("Tauri runtime unavailable");
  }
  return window.__TAURI_INTERNALS__.invoke<T>(cmd, args);
}

export function loadCachedMetaList(): CachedAudioMeta[] {
  try {
    const raw = localStorage.getItem(CACHE_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CachedAudioMeta[]) : [];
  } catch {
    return [];
  }
}

function saveCachedMetaList(list: CachedAudioMeta[]): void {
  localStorage.setItem(CACHE_META_KEY, JSON.stringify(list));
}

export async function getCachedAudioUrl(trackId: string): Promise<string | null> {
  if (isTauriRuntime()) {
    try {
      const localPath = await tauriInvoke<string | null>("cache_get_audio_path", { trackId });
      if (localPath && window.__TAURI_INTERNALS__?.convertFileSrc) {
        return window.__TAURI_INTERNALS__.convertFileSrc(localPath);
      }
    } catch {
      return null;
    }
    return null;
  }
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(WEB_CACHE_NAME);
    const matched = await cache.match(`/local-audio/${trackId}`);
    if (!matched) return null;
    const blob = await matched.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function cacheAudioFromUrl(
  track: TrackSummary,
  streamUrl: string,
  maxBytes: number
): Promise<CachedAudioMeta> {
  const res = await fetch(streamUrl);
  if (!res.ok) {
    throw new Error(`下载音频缓存失败 (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  const sizeBytes = buffer.byteLength;

  if (isTauriRuntime()) {
    await tauriInvoke("cache_save_audio", {
      trackId: track.id,
      bytes: Array.from(new Uint8Array(buffer)),
      maxBytes,
    });
  } else if (typeof caches !== "undefined") {
    const cache = await caches.open(WEB_CACHE_NAME);
    await cache.put(
      `/local-audio/${track.id}`,
      new Response(buffer, { headers: { "Content-Type": track.audio_mime ?? "audio/mp4" } })
    );
  }

  const nextMeta: CachedAudioMeta = {
    trackId: track.id,
    sizeBytes,
    cachedAt: new Date().toISOString(),
    sha256: track.audio_sha256,
    track,
  };
  let list = loadCachedMetaList().filter((item) => item.trackId !== track.id);
  list.unshift(nextMeta);

  // Enforce client-side LRU cap
  let total = list.reduce((sum, item) => sum + item.sizeBytes, 0);
  while (total > maxBytes && list.length > 1) {
    const evicted = list.pop();
    if (!evicted) break;
    total -= evicted.sizeBytes;
    await removeCachedAudio(evicted.trackId, false);
  }
  saveCachedMetaList(list);
  return nextMeta;
}

export async function removeCachedAudio(trackId: string, updateMeta = true): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke("cache_delete_audio", { trackId }).catch(() => undefined);
  } else if (typeof caches !== "undefined") {
    const cache = await caches.open(WEB_CACHE_NAME);
    await cache.delete(`/local-audio/${trackId}`).catch(() => undefined);
  }
  if (updateMeta) {
    saveCachedMetaList(loadCachedMetaList().filter((item) => item.trackId !== trackId));
  }
}

export async function clearAllCachedAudio(): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke("cache_clear_all").catch(() => undefined);
  } else if (typeof caches !== "undefined") {
    await caches.delete(WEB_CACHE_NAME).catch(() => undefined);
  }
  saveCachedMetaList([]);
}

export async function syncTrayBehavior(closeToTray: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await tauriInvoke("set_close_to_tray", { enabled: closeToTray }).catch(() => undefined);
}

export async function desktopWindowAction(action: "minimize" | "toggle_maximize" | "close"): Promise<void> {
  if (!isTauriRuntime()) return;
  await tauriInvoke(`window_${action}`).catch(() => undefined);
}
