import type {
  ByokAiConfig,
  ByokGenerateResult,
  ByokProgressSnapshot,
  ManagedToolsStatus,
  ToolInstallProgress,
} from "@honey-starlight/shared";

interface TauriInternals {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
  }
}

export interface LocalToolConfig {
  ytDlpPath: string;
  ffmpegPath: string;
  proxyUrl: string;
  githubMirror: string;
  cookiesPath: string;
}

export interface ToolCheckResult {
  yt_dlp_ok: boolean;
  yt_dlp_version: string;
  ffmpeg_ok: boolean;
  ffmpeg_version: string;
}

export interface LocalCrawlResult {
  title: string;
  duration_sec: number;
  release_date: string | null;
  audio_path: string;
  cover_path: string | null;
  source_url: string;
  logs: string[];
}

export interface SliceSegmentInput {
  start_sec: number;
  end_sec: number | null;
  title: string;
  original_artist: string;
}

export interface LocalSliceItemResult {
  title: string;
  original_artist: string;
  duration_sec: number;
  audio_path: string;
}

const TOOL_CONFIG_KEY = "hs_admin_tool_config_v1";

export const DEFAULT_TOOL_CONFIG: LocalToolConfig = {
  ytDlpPath: "D:\\ytdlp\\yt-dlp.exe",
  ffmpegPath:
    "D:\\ytdlp\\ffmpeg-master-latest-win64-gpl-shared\\ffmpeg-master-latest-win64-gpl-shared\\bin\\ffmpeg.exe",
  proxyUrl: "",
  githubMirror: "",
  cookiesPath: "",
};

export function loadToolConfig(): LocalToolConfig {
  try {
    const raw = localStorage.getItem(TOOL_CONFIG_KEY);
    if (!raw) return DEFAULT_TOOL_CONFIG;
    return { ...DEFAULT_TOOL_CONFIG, ...(JSON.parse(raw) as Partial<LocalToolConfig>) };
  } catch {
    return DEFAULT_TOOL_CONFIG;
  }
}

export function saveToolConfig(config: LocalToolConfig): void {
  localStorage.setItem(TOOL_CONFIG_KEY, JSON.stringify(config));
}

export function isTauriDesktop(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__?.invoke);
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!window.__TAURI_INTERNALS__?.invoke) {
    throw new Error("当前为浏览器预览模式，本地 yt-dlp / ffmpeg 采集请在 Tauri 桌面版 .exe 中运行");
  }
  return window.__TAURI_INTERNALS__.invoke<T>(cmd, args);
}

export async function checkLocalTools(config: LocalToolConfig): Promise<ToolCheckResult> {
  return invokeTauri<ToolCheckResult>("check_local_tools", {
    ytDlpPath: config.ytDlpPath,
    ffmpegPath: config.ffmpegPath,
  });
}

export async function detectManagedToolsAdmin(
  config: LocalToolConfig
): Promise<ManagedToolsStatus> {
  return invokeTauri<ManagedToolsStatus>("detect_managed_tools", {
    ytDlpPath: config.ytDlpPath || null,
    ffmpegPath: config.ffmpegPath || null,
  });
}

export async function getToolInstallProgressAdmin(): Promise<ToolInstallProgress | null> {
  if (!isTauriDesktop()) return null;
  return invokeTauri<ToolInstallProgress>("get_tool_install_progress");
}

export async function installManagedToolsAdmin(
  config: LocalToolConfig,
  forceReinstall = false
): Promise<ManagedToolsStatus> {
  return invokeTauri<ManagedToolsStatus>("install_managed_tools", {
    proxyUrl: config.proxyUrl || null,
    githubMirror: config.githubMirror || null,
    forceReinstall,
  });
}

export async function crawlSingleTrackLocal(
  config: LocalToolConfig,
  url: string
): Promise<LocalCrawlResult> {
  return invokeTauri<LocalCrawlResult>("crawl_single_track", {
    ytDlpPath: config.ytDlpPath,
    ffmpegPath: config.ffmpegPath,
    proxyUrl: config.proxyUrl || null,
    cookiesPath: config.cookiesPath || null,
    url,
  });
}

export async function sliceStreamTracksLocal(
  config: LocalToolConfig,
  url: string,
  segments: SliceSegmentInput[]
): Promise<{
  stream_title: string;
  release_date: string | null;
  items: LocalSliceItemResult[];
  cover_path: string | null;
  logs: string[];
}> {
  return invokeTauri("slice_stream_tracks", {
    ytDlpPath: config.ytDlpPath,
    ffmpegPath: config.ffmpegPath,
    proxyUrl: config.proxyUrl || null,
    cookiesPath: config.cookiesPath || null,
    url,
    segments,
  });
}

export async function readLocalFileAsBlob(path: string, mime: string): Promise<File> {
  const data = await invokeTauri<ArrayBuffer | number[]>("read_local_file_bytes", { path });
  const filename = path.split(/[\\/]/).pop() ?? "media.bin";
  const view = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data);
  return new File([view], filename, { type: mime });
}

export interface SubtitleFileResult {
  lang: string;
  filename: string;
  content: string;
}

export async function fetchYouTubeSubtitlesLocal(
  config: LocalToolConfig,
  url: string
): Promise<SubtitleFileResult[]> {
  return invokeTauri<SubtitleFileResult[]>("fetch_youtube_subtitles", {
    ytDlpPath: config.ytDlpPath,
    proxyUrl: config.proxyUrl || null,
    cookiesPath: config.cookiesPath || null,
    url,
  });
}

export interface CrawlerProgressSnapshot {
  active: boolean;
  stage: "idle" | "download" | "transcode" | "done" | "error" | string;
  percent: number;
  detail: string;
  logs: string[];
}

export async function getCrawlerProgress(): Promise<CrawlerProgressSnapshot | null> {
  if (!isTauriDesktop()) return null;
  return invokeTauri<CrawlerProgressSnapshot>("get_crawler_progress");
}

export async function localHttpGet(
  url: string,
  proxyUrl?: string,
  referer?: string
): Promise<string> {
  return invokeTauri<string>("local_http_get", {
    url,
    proxyUrl: proxyUrl?.trim() || null,
    referer: referer?.trim() || null,
  });
}

export async function getByokLyricsProgressAdmin(): Promise<ByokProgressSnapshot | null> {
  if (!isTauriDesktop()) return null;
  return invokeTauri<ByokProgressSnapshot>("get_byok_lyrics_progress");
}

export async function invokeByokGenerateLyricsAdmin(args: {
  config: ByokAiConfig;
  trackTitle: string;
  originalArtist?: string | null;
  referenceLyrics?: string;
  audioUrl?: string;
  audioFilePath?: string;
}): Promise<ByokGenerateResult> {
  return invokeTauri<ByokGenerateResult>("byok_generate_lyrics", {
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
}
