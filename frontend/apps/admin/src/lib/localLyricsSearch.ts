import {
  mergeBilingualLrc,
  parseLrcText,
  type LyricsProvider,
  type LyricsSearchCandidate,
} from "@honey-starlight/shared";
import { localHttpGet } from "./adminDesktop";

interface NetEaseSong {
  id: number;
  name: string;
  duration?: number;
  artists?: { name: string }[];
}

interface NetEaseSearchPayload {
  result?: { songs?: NetEaseSong[] };
}

interface NetEaseLyricPayload {
  lrc?: { lyric?: string };
  tlyric?: { lyric?: string };
  romalrc?: { lyric?: string };
}

interface LrclibItem {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

async function searchNetEaseLocal(
  title: string,
  artist: string,
  proxyUrl?: string
): Promise<LyricsSearchCandidate[]> {
  const keyword = [title.trim(), artist.trim()].filter(Boolean).join(" ");
  if (!keyword) return [];
  const searchUrl = `https://music.163.com/api/search/get?s=${encodeURIComponent(keyword)}&type=1&limit=5&offset=0`;
  const rawSearch = await localHttpGet(searchUrl, proxyUrl, "https://music.163.com/");
  const parsed = JSON.parse(rawSearch) as NetEaseSearchPayload;
  const songs = parsed.result?.songs ?? [];
  const results: LyricsSearchCandidate[] = [];

  for (const song of songs.slice(0, 5)) {
    try {
      const lyrUrl = `https://music.163.com/api/song/lyric?id=${song.id}&lv=1&tv=1&rv=1`;
      const rawLyr = await localHttpGet(lyrUrl, proxyUrl, "https://music.163.com/");
      const lyrData = JSON.parse(rawLyr) as NetEaseLyricPayload;
      const mainRaw = lyrData.lrc?.lyric?.trim() ?? "";
      if (!mainRaw) continue;
      const transRaw = lyrData.tlyric?.lyric?.trim() || null;
      const romaRaw = lyrData.romalrc?.lyric?.trim() || null;
      const lines = mergeBilingualLrc(mainRaw, transRaw, romaRaw);
      if (lines.length === 0) continue;
      results.push({
        provider: "netease",
        title: song.name,
        artist: (song.artists ?? []).map((a) => a.name).join(" / ") || artist || "Unknown",
        duration_sec: song.duration ? Math.round(song.duration / 1000) : null,
        synced: /\[\d{1,3}:\d{2}/.test(mainRaw),
        has_translation: lines.some((l) => Boolean(l.translation)),
        has_romaji: lines.some((l) => Boolean(l.romaji)),
        lines,
      });
    } catch {
      // ignore single failed song
    }
  }
  return results;
}

async function searchLrclibLocal(
  title: string,
  artist: string,
  proxyUrl?: string
): Promise<LyricsSearchCandidate[]> {
  const params = new URLSearchParams();
  if (title.trim()) params.set("track_name", title.trim());
  if (artist.trim()) params.set("artist_name", artist.trim());
  const url = `https://lrclib.net/api/search?${params.toString()}`;
  const raw = await localHttpGet(url, proxyUrl);
  const items = JSON.parse(raw) as LrclibItem[];
  if (!Array.isArray(items)) return [];

  const results: LyricsSearchCandidate[] = [];
  for (const item of items.slice(0, 8)) {
    const syncedRaw = item.syncedLyrics?.trim() ?? "";
    const plainRaw = item.plainLyrics?.trim() ?? "";
    const rawText = syncedRaw || plainRaw;
    if (!rawText) continue;
    const lines = parseLrcText(rawText);
    if (lines.length === 0) continue;
    results.push({
      provider: "lrclib",
      title: item.trackName ?? title,
      artist: item.artistName ?? artist ?? "Unknown",
      duration_sec: item.duration ? Math.round(item.duration) : null,
      synced: Boolean(syncedRaw),
      has_translation: lines.some((l) => Boolean(l.translation)),
      has_romaji: lines.some((l) => Boolean(l.romaji)),
      lines,
    });
  }
  return results;
}

export async function searchLyricsLocalDirect(
  title: string,
  artist: string,
  provider: LyricsProvider,
  proxyUrl?: string
): Promise<{ items: LyricsSearchCandidate[]; warnings: string[] }> {
  const warnings: string[] = [];
  const items: LyricsSearchCandidate[] = [];

  if (provider === "all" || provider === "netease") {
    try {
      const ne = await searchNetEaseLocal(title, artist, proxyUrl);
      items.push(...ne);
    } catch (err) {
      warnings.push(`本机网易云检索失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (provider === "all" || provider === "lrclib") {
    try {
      const lr = await searchLrclibLocal(title, artist, proxyUrl);
      items.push(...lr);
    } catch (err) {
      warnings.push(`本机 LRCLIB 检索失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { items, warnings };
}
