import type { TrackCategory } from "@honey-starlight/shared";

const CHECKPOINT_KEY = "hs_admin_crawler_checkpoint_v1";

export interface SingleCrawlCheckpoint {
  kind: "single";
  createdAt: string;
  title: string;
  originalArtist: string;
  category: TrackCategory;
  releaseDate: string | null;
  publishNow: boolean;
  durationSec: number;
  sourceUrl: string | null;
  audioPath: string;
  coverPath: string | null;
  trackId: string | null;
  audioUploaded: boolean;
  coverUploaded: boolean;
}

export interface BatchSliceItemCheckpoint {
  index: number;
  title: string;
  originalArtist: string;
  durationSec: number;
  audioPath: string;
  trackId: string | null;
  audioUploaded: boolean;
  coverUploaded: boolean;
}

export interface BatchSliceCheckpoint {
  kind: "slice";
  createdAt: string;
  streamUrl: string;
  streamTitle: string;
  releaseDate: string | null;
  publishNow: boolean;
  autoCreateAlbum: boolean;
  albumTitle: string;
  albumId: string | null;
  albumCoverUploaded: boolean;
  coverPath: string | null;
  items: BatchSliceItemCheckpoint[];
}

export type CrawlerCheckpoint = SingleCrawlCheckpoint | BatchSliceCheckpoint;

export function loadCrawlerCheckpoint(): CrawlerCheckpoint | null {
  try {
    const raw = localStorage.getItem(CHECKPOINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CrawlerCheckpoint;
    if (parsed.kind === "single" && parsed.audioPath) return parsed;
    if (parsed.kind === "slice" && Array.isArray(parsed.items) && parsed.items.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCrawlerCheckpoint(cp: CrawlerCheckpoint): void {
  try {
    localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(cp));
  } catch {
    // ignore storage quota errors
  }
}

export function clearCrawlerCheckpoint(): void {
  try {
    localStorage.removeItem(CHECKPOINT_KEY);
  } catch {
    // ignore
  }
}

export function summarizeCheckpoint(cp: CrawlerCheckpoint): string {
  if (cp.kind === "single") {
    const stage = cp.audioUploaded
      ? "音频已上传，待补传封面"
      : cp.trackId
        ? "已建曲目记录，待上传音频"
        : "已转码就绪，待上传云端";
    return `单曲「${cp.title}」(${stage})`;
  }
  const doneCount = cp.items.filter(
    (item) => item.audioUploaded && (!cp.coverPath || item.coverUploaded)
  ).length;
  const albumTag = cp.autoCreateAlbum
    ? cp.albumId
      ? ` · 歌回专辑已建`
      : ` · 待建歌回专辑`
    : "";
  return `歌回批量切片「${cp.albumTitle || cp.streamTitle}」已完成 ${doneCount}/${cp.items.length} 首${albumTag}`;
}
