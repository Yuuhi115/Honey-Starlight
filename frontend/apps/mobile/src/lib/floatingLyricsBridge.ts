import type { LyricLine } from "@honey-starlight/shared";
import { invokeNative, isTauriMobile } from "./mobileBridge";

export type FloatingLyricsDisplayMode = "orig" | "dual_zh" | "dual_romaji" | "triple";
export type FloatingLyricsVisualStyle = "glass" | "outline";
export type MiuiPermStatus = "granted" | "denied" | "unknown";

export interface FloatingLyricsState {
  enabled: boolean;
  rawEnabled: boolean;
  locked: boolean;
  hidden: boolean;
  displayMode: FloatingLyricsDisplayMode;
  visualStyle: FloatingLyricsVisualStyle;
  fontSizeSp: number;
  bgOpacity: number;
  textOpacity: number;
  posY: number;
  lockScreenLyricsEnabled: boolean;
  canDrawOverlays: boolean;
  isXiaomi: boolean;
  miuiBgStart: MiuiPermStatus;
  miuiLockScreen: MiuiPermStatus;
}

export interface FloatingLyricsConfigPatch {
  enabled?: boolean;
  locked?: boolean;
  hidden?: boolean;
  displayMode?: FloatingLyricsDisplayMode;
  visualStyle?: FloatingLyricsVisualStyle;
  fontSizeSp?: number;
  bgOpacity?: number;
  textOpacity?: number;
  posY?: number;
  lockScreenLyricsEnabled?: boolean;
}

export const DEFAULT_FLOATING_LYRICS_STATE: FloatingLyricsState = {
  enabled: false,
  rawEnabled: false,
  locked: false,
  hidden: false,
  displayMode: "dual_zh",
  visualStyle: "glass",
  fontSizeSp: 16,
  bgOpacity: 0.62,
  textOpacity: 0.98,
  posY: 220,
  lockScreenLyricsEnabled: false,
  canDrawOverlays: false,
  isXiaomi: false,
  miuiBgStart: "unknown",
  miuiLockScreen: "unknown",
};

export async function floatingLyricsGetState(): Promise<FloatingLyricsState> {
  if (!isTauriMobile()) return DEFAULT_FLOATING_LYRICS_STATE;
  try {
    return await invokeNative<FloatingLyricsState>("floating_lyrics_get_state");
  } catch {
    return DEFAULT_FLOATING_LYRICS_STATE;
  }
}

export async function floatingLyricsUpdateConfig(
  patch: FloatingLyricsConfigPatch
): Promise<FloatingLyricsState> {
  if (!isTauriMobile()) {
    throw new Error("全局悬浮歌词仅在 Android 客户端中可用");
  }
  return invokeNative<FloatingLyricsState>("floating_lyrics_update_config", { patch });
}

export async function floatingLyricsPushLyrics(params: {
  trackId: string;
  offsetMs: number;
  localOffsetMs?: number;
  lines: LyricLine[];
}): Promise<void> {
  if (!isTauriMobile()) return;
  try {
    await invokeNative("floating_lyrics_set_lyrics", {
      payload: {
        trackId: params.trackId,
        offsetMs: Math.round(params.offsetMs || 0),
        localOffsetMs: Math.round(params.localOffsetMs || 0),
        lines: params.lines.map((l) => ({
          timeMs: Math.round(l.time_ms),
          text: l.text,
          translation: l.translation ?? null,
          romaji: l.romaji ?? null,
        })),
      },
    });
  } catch {
    // Ignore transient bridge errors
  }
}

export async function floatingLyricsOpenOverlaySettings(): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("floating_lyrics_open_overlay_settings");
}

export async function floatingLyricsOpenXiaomiPermSettings(): Promise<void> {
  if (!isTauriMobile()) return;
  await invokeNative("floating_lyrics_open_xiaomi_perm_settings");
}
