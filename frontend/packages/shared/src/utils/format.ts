import type { TrackCategory, TrackSummary, ReleaseType, VocalType } from "../types/api";

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export const CATEGORY_LABELS: Record<TrackCategory, string> = {
  original: "原创 Original",
  cover: "翻唱 Cover",
  live: "歌回 / 现场 Live",
  collab: "合作 Collab",
};

export const RELEASE_TYPE_LABELS: Record<ReleaseType, string> = {
  album: "专辑",
  ep: "EP",
  single: "单曲",
  cover: "翻唱",
  live: "现场",
  stream_cut: "歌回切片",
};

export const VOCAL_LABELS: Record<VocalType, string> = {
  solo: "独唱",
  duet: "合唱",
  chorus: "群唱",
};

export function buildM3UContent(playlistName: string, tracks: TrackSummary[]): string {
  const lines = ["#EXTM3U", `#PLAYLIST:${playlistName}`];
  for (const t of tracks) {
    const artist = t.original_artist ? `${t.artist} (原唱: ${t.original_artist})` : t.artist;
    lines.push(`#EXTINF:${Math.round(t.duration_sec)},${artist} - ${t.title}`);
    lines.push(`${t.title}.m4a`);
  }
  return lines.join("\n");
}

export interface ParsedSliceEntry {
  id: string;
  startSec: number;
  endSec: number | null;
  startLabel: string;
  endLabel: string;
  endAutoInferred: boolean;
  title: string;
  originalArtist: string;
}

export function parseTimestampToSec(ts: string): number | null {
  const cleaned = ts.trim();
  if (!cleaned) return null;
  const parts = cleaned.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    if (parts[1] >= 60) return null;
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    if (parts[1] >= 60 || parts[2] >= 60) return null;
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

export function formatTimestampSec(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return "";
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function parseStreamTimestamps(raw: string): ParsedSliceEntry[] {
  const rows: ParsedSliceEntry[] = [];
  const lines = raw.split(/\r?\n/);
  const rangePattern =
    /^\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*[-~–—]\s*(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+?)\s*$/;
  const singlePattern = /^\s*(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+?)\s*$/;

  lines.forEach((line, idx) => {
    const rangeMatch = line.match(rangePattern);
    if (rangeMatch) {
      const startSec = parseTimestampToSec(rangeMatch[1]);
      const endSec = parseTimestampToSec(rangeMatch[2]);
      if (startSec === null || endSec === null) return;
      const rest = rangeMatch[3];
      const [titlePart, artistPart] = rest.split(/\s*[/／]\s*/);
      rows.push({
        id: `slice-${idx}-${startSec}`,
        startSec,
        endSec,
        startLabel: rangeMatch[1].trim(),
        endLabel: rangeMatch[2].trim(),
        endAutoInferred: false,
        title: (titlePart ?? rest).trim(),
        originalArtist: (artistPart ?? "").trim(),
      });
      return;
    }

    const singleMatch = line.match(singlePattern);
    if (!singleMatch) return;
    const startSec = parseTimestampToSec(singleMatch[1]);
    if (startSec === null) return;
    const rest = singleMatch[2];
    const [titlePart, artistPart] = rest.split(/\s*[/／]\s*/);
    rows.push({
      id: `slice-${idx}-${startSec}`,
      startSec,
      endSec: null,
      startLabel: singleMatch[1].trim(),
      endLabel: "",
      endAutoInferred: false,
      title: (titlePart ?? rest).trim(),
      originalArtist: (artistPart ?? "").trim(),
    });
  });

  for (let i = 0; i < rows.length - 1; i += 1) {
    if (rows[i].endSec === null && rows[i + 1].startSec > rows[i].startSec) {
      rows[i].endSec = rows[i + 1].startSec;
      rows[i].endLabel = formatTimestampSec(rows[i + 1].startSec);
      rows[i].endAutoInferred = true;
    }
  }
  return rows;
}
