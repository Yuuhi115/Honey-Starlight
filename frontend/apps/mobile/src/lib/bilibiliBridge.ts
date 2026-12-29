import type { SliceQualityMode } from "@honey-starlight/shared";
import { invokeNative, isTauriMobile } from "./mobileBridge";

export interface BiliAccountStatus {
  loggedIn: boolean;
  expired?: boolean;
  cancelled?: boolean;
  mid: number;
  uname: string;
  face: string;
  vipStatus: number;
}

export interface BiliVideoItem {
  bvid: string;
  title: string;
  uploader: string;
  cover: string;
  durationSec: number;
  playCount?: number;
  pageCount: number;
  invalid: boolean;
  url: string;
}

export interface BiliSearchResponse {
  page: number;
  numPages: number;
  hasMore: boolean;
  items: BiliVideoItem[];
}

export interface BiliFavFolder {
  id: number;
  title: string;
  mediaCount: number;
  isSeason: boolean;
  group: "created" | "collected";
  upperName: string;
}

export interface BiliFavFoldersResponse {
  account: BiliAccountStatus;
  created: BiliFavFolder[];
  collected: BiliFavFolder[];
}

export interface BiliFavItemsResponse {
  page: number;
  total: number;
  hasMore: boolean;
  items: BiliVideoItem[];
}

export interface BiliVideoPage {
  page: number;
  part: string;
  durationSec: number;
  url: string;
}

export interface BiliWebBrowseResult {
  cancelled: boolean;
  action?: "single" | "slice";
  bvid?: string;
  url?: string;
  title?: string;
}

export interface BatchCrawlItemInput {
  url: string;
  title: string;
  artist: string;
  originalArtist: string | null;
  albumTitle: string | null;
}

/**
 * Extracts a clean media URL from Bilibili / YouTube share text, e.g.:
 * "【HACHI】Rainy proof https://b23.tv/abc1234" -> "https://b23.tv/abc1234"
 * or bare BV id "BV1xogQ6HEXC" -> "https://www.bilibili.com/video/BV1xogQ6HEXC"
 */
export function extractMediaUrlFromShareText(raw: string): {
  url: string;
  extractedFromShareText: boolean;
  hintTitle?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { url: "", extractedFromShareText: false };

  const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>）)】】]+/i);
  if (urlMatch) {
    const cleanUrl = urlMatch[0].replace(/[.,;!?，。；！？、）)】\]]+$/, "");
    const isShareText = cleanUrl.length < trimmed.length - 2;
    let hintTitle: string | undefined;
    if (isShareText) {
      const bracket = trimmed.match(/【([^】]+)】/);
      if (bracket?.[1]?.trim()) {
        hintTitle = bracket[1].trim();
      } else {
        const before = trimmed.replace(urlMatch[0], "").trim();
        if (before.length >= 2 && before.length <= 100) {
          hintTitle = before;
        }
      }
    }
    return { url: cleanUrl, extractedFromShareText: isShareText, hintTitle };
  }

  const bvMatch = trimmed.match(/\b(BV[0-9A-Za-z]{10})\b/);
  if (bvMatch) {
    return {
      url: `https://www.bilibili.com/video/${bvMatch[1]}`,
      extractedFromShareText: true,
    };
  }

  return { url: trimmed, extractedFromShareText: false };
}

export function extractBvidFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/BV[0-9A-Za-z]{10}/);
  return m ? m[0] : null;
}

export async function shareConsumePending(): Promise<string> {
  if (!isTauriMobile()) return "";
  try {
    const res = await invokeNative<{ text?: string }>("share_consume_pending");
    return (res?.text || "").trim();
  } catch {
    return "";
  }
}

export async function biliGetAccount(): Promise<BiliAccountStatus> {
  if (!isTauriMobile()) {
    return { loggedIn: false, mid: 0, uname: "", face: "", vipStatus: 0 };
  }
  return invokeNative<BiliAccountStatus>("bili_get_account");
}

export async function biliOpenLogin(): Promise<BiliAccountStatus> {
  return invokeNative<BiliAccountStatus>("bili_open_login");
}

export async function biliLogout(): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("bili_logout");
}

export async function biliSearch(
  keyword: string,
  page = 1,
  order = "totalrank"
): Promise<BiliSearchResponse> {
  return invokeNative<BiliSearchResponse>("bili_search", { keyword, page, order });
}

export async function biliGetFavFolders(): Promise<BiliFavFoldersResponse> {
  return invokeNative<BiliFavFoldersResponse>("bili_get_fav_folders");
}

export async function biliGetFavItems(params: {
  mediaId: number;
  page?: number;
  keyword?: string;
  isSeason?: boolean;
}): Promise<BiliFavItemsResponse> {
  return invokeNative<BiliFavItemsResponse>("bili_get_fav_items", {
    mediaId: params.mediaId,
    page: params.page ?? 1,
    keyword: params.keyword ?? "",
    isSeason: params.isSeason ?? false,
  });
}

export async function biliGetVideoPages(bvid: string): Promise<BiliVideoPage[]> {
  const res = await invokeNative<{ pages: BiliVideoPage[] }>("bili_get_video_pages", { bvid });
  return res.pages || [];
}

export async function biliOpenWebBrowse(keyword?: string): Promise<BiliWebBrowseResult> {
  return invokeNative<BiliWebBrowseResult>("bili_open_web_browse", {
    keyword: keyword?.trim() || null,
  });
}

export async function crawlerStartBatch(payload: {
  qualityMode: SliceQualityMode;
  items: BatchCrawlItemInput[];
  playlistName: string | null;
  proxyUrl: string;
  useCookies: boolean;
  extractorArgs: string;
}): Promise<{ taskId: string }> {
  return invokeNative("crawler_start_batch", {
    payload: {
      qualityMode: payload.qualityMode,
      items: payload.items,
      playlistName: payload.playlistName || null,
      proxyUrl: payload.proxyUrl || null,
      useCookies: payload.useCookies,
      extractorArgs: payload.extractorArgs || null,
    },
  });
}
