import type { LyricLine, LyricsSource, TrackSummary } from "./api";

export type TrackSource = "cloud" | "local";
export type SliceQualityMode = "m4a_192k" | "original";

export interface LocalTrackRecord {
  id: string;
  title: string;
  artist: string;
  album_title: string | null;
  original_artist: string | null;
  duration_sec: number;
  audio_path: string;
  cover_path: string | null;
  file_size_bytes: number;
  has_lyrics: boolean;
  source_url: string | null;
  created_at: string;
}

export interface LocalLyricsRecord {
  local_id: string;
  offset_ms: number;
  source: LyricsSource;
  lines: LyricLine[];
  updated_at: string;
}

export interface LocalPlaylist {
  id: string;
  name: string;
  description: string;
  track_ids: string[];
  created_at: string;
  updated_at: string;
}

export interface HybridPlaylistsState {
  cloud_overlays: Record<string, string[]>;
  local_playlists: LocalPlaylist[];
  favorite_local_ids: string[];
}

export interface StoragePathsInfo {
  local_library_dir: string;
  default_local_library_dir: string;
  tools_dir: string;
  default_tools_dir: string;
  audio_cache_dir: string;
  default_audio_cache_dir: string;
}

export interface ManagedToolsStatus {
  tools_dir: string;
  yt_dlp_ok: boolean;
  yt_dlp_path: string;
  yt_dlp_version: string;
  ffmpeg_ok: boolean;
  ffmpeg_path: string;
  ffmpeg_version: string;
  ffprobe_ok: boolean;
  ffprobe_path: string;
  js_runtime_ok: boolean;
  js_runtime_kind: "node" | "deno" | "none";
  js_runtime_path: string;
  js_runtime_version: string;
}

export interface ToolInstallProgress {
  active: boolean;
  stage: "idle" | "yt_dlp" | "ffmpeg" | "deno" | "done" | "error";
  percent: number;
  detail: string;
  logs: string[];
  error: string | null;
}

export const LOCAL_TRACK_PREFIX = "local:";
export const LOCAL_PLAYLIST_PREFIX = "localpl:";

export function isLocalTrack(track: Pick<TrackSummary, "id" | "source"> | null | undefined): boolean {
  if (!track) return false;
  return track.source === "local" || track.id.startsWith(LOCAL_TRACK_PREFIX);
}

export function toLocalTrackKey(rawLocalId: string): string {
  return rawLocalId.startsWith(LOCAL_TRACK_PREFIX)
    ? rawLocalId
    : `${LOCAL_TRACK_PREFIX}${rawLocalId}`;
}

export function extractLocalTrackId(idOrKey: string): string {
  return idOrKey.startsWith(LOCAL_TRACK_PREFIX)
    ? idOrKey.slice(LOCAL_TRACK_PREFIX.length)
    : idOrKey;
}

export function localTrackToTrackSummary(
  record: LocalTrackRecord,
  resolveFileSrc: (path: string) => string,
  isFavorited: boolean
): TrackSummary {
  const coverUrl = record.cover_path ? resolveFileSrc(record.cover_path) : null;
  return {
    id: toLocalTrackKey(record.id),
    source: "local",
    local_audio_path: record.audio_path,
    local_cover_path: record.cover_path,
    title: record.title,
    artist: record.artist || "本地曲目",
    album_id: null,
    album_title: record.album_title,
    release_date: null,
    release_type: "single",
    category: "cover",
    vocal: "solo",
    original_artist: record.original_artist,
    duration_sec: record.duration_sec,
    disc_no: 1,
    track_no: 1,
    audio_mime: null,
    audio_size_bytes: record.file_size_bytes,
    audio_sha256: null,
    cover_thumb_url: coverUrl,
    cover_full_url: coverUrl,
    lyrics_supported: true,
    has_lyrics: record.has_lyrics,
    is_favorited: isFavorited,
    community_avg_score: null,
    community_rating_count: 0,
    status: "published",
    source_url: record.source_url,
    notes: "仅存于当前设备本机曲库",
    aliases: [],
    created_at: record.created_at,
  };
}
