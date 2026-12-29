import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Unlock,
} from "lucide-react";
import {
  DEFAULT_FLOATING_LYRICS_STATE,
  floatingLyricsGetState,
  floatingLyricsOpenOverlaySettings,
  floatingLyricsOpenXiaomiPermSettings,
  floatingLyricsUpdateConfig,
  type FloatingLyricsConfigPatch,
  type FloatingLyricsDisplayMode,
  type FloatingLyricsState,
} from "../lib/floatingLyricsBridge";
import { isTauriMobile } from "../lib/mobileBridge";
import { useToast } from "../state/ToastContext";
import { BottomSheet } from "./BottomSheet";

interface FloatingLyricsSheetProps {
  open: boolean;
  onClose: () => void;
}

const DISPLAY_MODES: [FloatingLyricsDisplayMode, string][] = [
  ["dual_zh", "原文 + 译文"],
  ["orig", "仅原文"],
  ["dual_romaji", "原文 + 罗马音"],
  ["triple", "三轨全显"],
];

export const FloatingLyricsSheet: React.FC<FloatingLyricsSheetProps> = ({ open, onClose }) => {
  const { notify } = useToast();
  const [state, setState] = useState<FloatingLyricsState>(DEFAULT_FLOATING_LYRICS_STATE);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const next = await floatingLyricsGetState();
    setState(next);
  }, []);

  useEffect(() => {
    if (!open) return;
    void refresh();
    const onChanged = () => void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("hs-floating-lyrics-changed", onChanged);
    window.addEventListener("focus", onChanged);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("hs-floating-lyrics-changed", onChanged);
      window.removeEventListener("focus", onChanged);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [open, refresh]);

  const applyPatch = async (patch: FloatingLyricsConfigPatch, successMsg?: string) => {
    if (!isTauriMobile()) {
      notify("全局悬浮歌词仅在 Android 客户端中可用", "info");
      return;
    }
    setBusy(true);
    try {
      const next = await floatingLyricsUpdateConfig(patch);
      setState(next);
      if (successMsg) notify(successMsg, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("NEED_OVERLAY_PERMISSION")) {
        notify("请先开启「显示在其他应用上层」悬浮窗权限", "info");
        await floatingLyricsOpenOverlaySettings().catch(() => undefined);
      } else {
        notify(msg || "更新悬浮歌词设置失败", "error");
      }
    } finally {
      setBusy(false);
    }
  };

  const isOutlineStyle = state.visualStyle === "outline" || state.bgOpacity <= 0.02;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="全局悬浮歌词与锁屏歌词"
      subtitle="切后台自动同步歌词，锁定时点击完全穿透不挡操作"
      maxHeightClass="max-h-[82dvh]"
    >
      <div className="space-y-4 pb-3">
        {/* Master Toggle + Quick Controls */}
        <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--text-primary)]">桌面全局悬浮歌词</p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                {state.enabled
                  ? state.locked
                    ? "已开启 · 当前为点击穿透锁定状态"
                    : "已开启 · 轻触桌面歌词可拖动或调节"
                  : "切出应用后在屏幕上方实时显示滚动歌词"}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void applyPatch({ enabled: !state.enabled })}
              className={`min-h-[38px] shrink-0 rounded-full px-4 text-xs font-semibold transition ${
                state.enabled
                  ? "bg-[var(--accent-honey)] text-white shadow-sm"
                  : "bg-[var(--bg-surface-solid)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              }`}
            >
              {state.enabled ? "已开启" : "开启"}
            </button>
          </div>

          {state.enabled && (
            <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)] pt-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void applyPatch(
                    { locked: !state.locked, hidden: false },
                    state.locked ? "已解除穿透锁定，可拖动桌面歌词" : "已锁定穿透，可从通知栏随时解锁"
                  )
                }
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold ${
                  state.locked
                    ? "bg-[var(--accent-honey)] text-white"
                    : "bg-[var(--bg-surface-solid)] text-[var(--text-primary)]"
                }`}
              >
                {state.locked ? <Unlock size={14} /> : <Lock size={14} />}
                {state.locked ? "解除穿透锁定" : "锁定点击穿透"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void applyPatch({ hidden: !state.hidden })}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-surface-solid)] px-3 text-xs font-medium text-[var(--text-primary)]"
              >
                {state.hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                {state.hidden ? "恢复显示" : "临时隐藏"}
              </button>
            </div>
          )}
        </div>

        {/* Visual Style Presets */}
        <div className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
            <Sparkles size={14} className="text-[var(--accent-honey)]" /> 视觉风格与样式
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void applyPatch({
                  visualStyle: "glass",
                  bgOpacity: state.bgOpacity <= 0.05 ? 0.62 : state.bgOpacity,
                })
              }
              className={`min-h-[52px] rounded-xl px-3 py-2 text-left transition ${
                !isOutlineStyle
                  ? "bg-[var(--accent-honey)] text-white shadow-sm"
                  : "bg-[var(--bg-surface-solid)] text-[var(--text-secondary)]"
              }`}
            >
              <div className="text-xs font-semibold">深色毛玻璃底板</div>
              <div className="mt-0.5 text-[10px] opacity-85">柔和半透明胶囊，清晰护眼</div>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void applyPatch({ visualStyle: "outline", bgOpacity: 0 })}
              className={`min-h-[52px] rounded-xl px-3 py-2 text-left transition ${
                isOutlineStyle
                  ? "bg-[var(--accent-honey)] text-white shadow-sm"
                  : "bg-[var(--bg-surface-solid)] text-[var(--text-secondary)]"
              }`}
            >
              <div className="text-xs font-semibold">纯透明强描边文字</div>
              <div className="mt-0.5 text-[10px] opacity-85">无底板遮挡，黑白背景皆清晰</div>
            </button>
          </div>

          {/* Track Mode */}
          <div className="pt-1">
            <p className="mb-1.5 text-[11px] font-medium text-[var(--text-secondary)]">显示轨道</p>
            <div className="grid grid-cols-2 gap-2">
              {DISPLAY_MODES.map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  disabled={busy}
                  onClick={() => void applyPatch({ displayMode: mode })}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold transition ${
                    state.displayMode === mode
                      ? "bg-[var(--accent-honey)] text-white"
                      : "bg-[var(--bg-surface-solid)] text-[var(--text-secondary)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Sliders */}
          <div className="space-y-3 pt-1">
            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-[var(--text-secondary)]">字体大小</span>
                <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                  {state.fontSizeSp} sp
                </span>
              </div>
              <input
                type="range"
                min={12}
                max={26}
                step={1}
                value={state.fontSizeSp}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setState((prev) => ({ ...prev, fontSizeSp: val }));
                }}
                onMouseUp={(e) =>
                  void applyPatch({ fontSizeSp: Number((e.target as HTMLInputElement).value) })
                }
                onTouchEnd={(e) =>
                  void applyPatch({ fontSizeSp: Number((e.target as HTMLInputElement).value) })
                }
                className="w-full accent-[var(--accent-honey)]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-[var(--text-secondary)]">
                  底板不透明度（拉至 0% 自动切纯透明描边）
                </span>
                <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                  {Math.round(state.bgOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={85}
                step={5}
                value={Math.round(state.bgOpacity * 100)}
                onChange={(e) => {
                  const ratio = Number(e.target.value) / 100;
                  setState((prev) => ({
                    ...prev,
                    bgOpacity: ratio,
                    visualStyle: ratio <= 0.02 ? "outline" : "glass",
                  }));
                }}
                onMouseUp={(e) => {
                  const ratio = Number((e.target as HTMLInputElement).value) / 100;
                  void applyPatch({
                    bgOpacity: ratio,
                    visualStyle: ratio <= 0.02 ? "outline" : "glass",
                  });
                }}
                onTouchEnd={(e) => {
                  const ratio = Number((e.target as HTMLInputElement).value) / 100;
                  void applyPatch({
                    bgOpacity: ratio,
                    visualStyle: ratio <= 0.02 ? "outline" : "glass",
                  });
                }}
                className="w-full accent-[var(--accent-honey)]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-[var(--text-secondary)]">文字不透明度</span>
                <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                  {Math.round(state.textOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={45}
                max={100}
                step={5}
                value={Math.round(state.textOpacity * 100)}
                onChange={(e) => {
                  const ratio = Number(e.target.value) / 100;
                  setState((prev) => ({ ...prev, textOpacity: ratio }));
                }}
                onMouseUp={(e) =>
                  void applyPatch({
                    textOpacity: Number((e.target as HTMLInputElement).value) / 100,
                  })
                }
                onTouchEnd={(e) =>
                  void applyPatch({
                    textOpacity: Number((e.target as HTMLInputElement).value) / 100,
                  })
                }
                className="w-full accent-[var(--accent-honey)]"
              />
            </div>
          </div>
        </div>

        {/* Optional Lock-Screen Full-Screen Lyrics (Default OFF) */}
        <div className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Smartphone size={14} className="text-[var(--accent-honey)]" />
                <p className="text-sm font-bold text-[var(--text-primary)]">锁屏全屏歌词（可选）</p>
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                默认关闭。开启后，播放音乐时息屏再点亮屏幕将展示全屏三轨滚动歌词与切歌控制，指纹解锁或右滑即可退出。
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void applyPatch(
                  { lockScreenLyricsEnabled: !state.lockScreenLyricsEnabled },
                  !state.lockScreenLyricsEnabled
                    ? "已开启锁屏全屏歌词（小米机型请确认已授权「锁屏显示」与「后台弹出界面」）"
                    : "已关闭锁屏全屏歌词"
                )
              }
              className={`min-h-[38px] shrink-0 rounded-full px-4 text-xs font-semibold transition ${
                state.lockScreenLyricsEnabled
                  ? "bg-[var(--accent-honey)] text-white shadow-sm"
                  : "bg-[var(--bg-surface-solid)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              }`}
            >
              {state.lockScreenLyricsEnabled ? "已开启" : "已关闭"}
            </button>
          </div>
        </div>

        {/* System & Xiaomi Permission Guide */}
        <div className="space-y-2.5 rounded-2xl border border-[var(--accent-honey)]/30 bg-[var(--accent-honey-soft)]/35 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
            {state.canDrawOverlays ? (
              <CheckCircle2 size={14} className="text-[var(--status-success)]" />
            ) : (
              <ShieldAlert size={14} className="text-[var(--accent-honey)]" />
            )}
            系统权限状态{state.isXiaomi ? "（小米澎湃 OS / MIUI 适配）" : ""}
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
            悬浮窗权限：{state.canDrawOverlays ? "已授权 ✓" : "未授权（需开启「显示在其他应用上层」）"}
            {state.isXiaomi
              ? ` · 后台弹出界面：${
                  state.miuiBgStart === "granted"
                    ? "已授权 ✓"
                    : state.miuiBgStart === "denied"
                      ? "未授权"
                      : "请在权限页确认"
                }${
                  state.lockScreenLyricsEnabled
                    ? ` · 锁屏显示：${
                        state.miuiLockScreen === "granted"
                          ? "已授权 ✓"
                          : state.miuiLockScreen === "denied"
                            ? "未授权"
                            : "请在权限页确认"
                      }`
                    : ""
                }`
              : ""}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void floatingLyricsOpenOverlaySettings().catch(() => undefined)}
              className="min-h-[40px] rounded-xl bg-[var(--accent-honey)] px-3 text-xs font-semibold text-white"
            >
              {state.canDrawOverlays ? "管理悬浮窗权限" : "去开启悬浮窗"}
            </button>
            <button
              type="button"
              onClick={() => void floatingLyricsOpenXiaomiPermSettings().catch(() => undefined)}
              className="min-h-[40px] rounded-xl bg-[var(--bg-surface-solid)] px-3 text-xs font-semibold text-[var(--text-primary)]"
            >
              {state.isXiaomi ? "后台弹出 / 锁屏权限" : "应用权限详情"}
            </button>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
};
