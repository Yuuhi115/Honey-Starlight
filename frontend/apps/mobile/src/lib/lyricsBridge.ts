import type {
  ByokAiConfig,
  ByokGenerateResult,
  ByokProgressSnapshot,
  LocalLyricsRecord,
  LyricLine,
  LyricsSource,
} from "@honey-starlight/shared";
import { invokeNative, isTauriMobile } from "./mobileBridge";

export interface MobileByokStatus extends ByokProgressSnapshot {
  taskId: string;
  state: "idle" | "running" | "done" | "error" | "cancelled";
  raw_text: string;
}

export interface PickLrcFileResult {
  cancelled: boolean;
  filename?: string;
  content?: string;
}

export async function localGetLyrics(localId: string): Promise<LocalLyricsRecord | null> {
  if (!isTauriMobile()) return null;
  try {
    return await invokeNative<LocalLyricsRecord | null>("local_get_lyrics", { localId });
  } catch {
    return null;
  }
}

export async function localSaveLyrics(params: {
  localId: string;
  offsetMs: number;
  source: LyricsSource;
  lines: LyricLine[];
}): Promise<LocalLyricsRecord> {
  return invokeNative<LocalLyricsRecord>("local_save_lyrics", {
    localId: params.localId,
    offsetMs: Math.round(params.offsetMs),
    source: params.source,
    lines: params.lines,
  });
}

export async function localDeleteLyrics(localId: string): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("local_delete_lyrics", { localId });
}

export async function lyricsPickLrcFile(): Promise<PickLrcFileResult> {
  return invokeNative<PickLrcFileResult>("lyrics_pick_lrc_file");
}

export async function byokStartGenerate(params: {
  config: ByokAiConfig;
  trackTitle: string;
  originalArtist?: string | null;
  referenceLyrics?: string;
  audioFilePath?: string | null;
  audioUrl?: string | null;
}): Promise<{ taskId: string }> {
  const { config } = params;
  return invokeNative<{ taskId: string }>("byok_start_generate", {
    payload: {
      mode: config.mode,
      multimodalProvider: config.multimodalProvider,
      mmBaseUrl: config.mmBaseUrl,
      mmApiKey: config.mmApiKey,
      mmModel: config.mmModel,
      asrBaseUrl: config.asrBaseUrl,
      asrApiKey: config.asrApiKey,
      asrModel: config.asrModel,
      llmBaseUrl: config.llmBaseUrl,
      llmApiKey: config.llmApiKey,
      llmModel: config.llmModel,
      proxyUrl: config.proxyUrl || null,
      skillPrompt: config.skillPrompt,
      trackTitle: params.trackTitle,
      originalArtist: params.originalArtist ?? null,
      referenceLyrics: params.referenceLyrics ?? "",
      audioFilePath: params.audioFilePath ?? null,
      audioUrl: params.audioUrl ?? null,
    },
  });
}

export async function byokGetStatus(): Promise<MobileByokStatus> {
  return invokeNative<MobileByokStatus>("byok_get_status");
}

export async function byokCancel(): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("byok_cancel").catch(() => undefined);
}

export async function byokReset(): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("byok_reset").catch(() => undefined);
}

export async function runMobileByokJob(params: {
  config: ByokAiConfig;
  trackTitle: string;
  originalArtist?: string | null;
  referenceLyrics?: string;
  audioFilePath?: string | null;
  audioUrl?: string | null;
  onStatus?: (st: MobileByokStatus) => void;
}): Promise<ByokGenerateResult> {
  await byokReset();
  await byokStartGenerate(params);
  while (true) {
    await new Promise((r) => window.setTimeout(r, 450));
    const st = await byokGetStatus();
    params.onStatus?.(st);
    if (st.state === "done") {
      return {
        raw_text: st.raw_text,
        asr_transcript: st.asr_preview || null,
      };
    }
    if (st.state === "cancelled") {
      throw new Error("已取消 BYOK AI 生成任务");
    }
    if (st.state === "error") {
      throw new Error(st.error || "BYOK AI 生成失败");
    }
  }
}
