import React, { useEffect, useState } from "react";
import type { MotionLevel, ThemeMode } from "@honey-starlight/shared";
import {
  BatteryCharging,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  HardDrive,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Subtitles,
  Trash2,
  Unlock,
  Wifi,
} from "lucide-react";
import {
  DEFAULT_FLOATING_LYRICS_STATE,
  floatingLyricsGetState,
  floatingLyricsOpenOverlaySettings,
  floatingLyricsUpdateConfig,
  type FloatingLyricsState,
} from "../lib/floatingLyricsBridge";
import {
  isTauriMobile,
  nativeGetDeviceInfo,
  nativeOpenAutostartSettings,
  nativeOpenBatterySettings,
  nativeStorageClearTemp,
  nativeStorageGetInfo,
  nativeStorageSetMode,
  type DeviceInfo,
  type MobileStorageInfo,
} from "../lib/mobileBridge";
import { useAuth } from "../state/AuthContext";
import { useRemoteTheme } from "../state/RemoteThemeContext";
import { useSettings } from "../state/SettingsContext";
import { useToast } from "../state/ToastContext";

interface SettingsPageProps {
  onBack: () => void;
  onOpenFloatingLyrics: () => void;
}

const APP_VERSION = "v0.4.1 (build 4010)";

function formatMb(bytes: number): string {
  if (!bytes || bytes <= 0) return "0.0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onBack, onOpenFloatingLyrics }) => {
  const { api, user, serverUrl, setServerUrl, resetServerUrl, syncBootstrapServerUrl, logout } = useAuth();
  const { settings, updateSettings } = useSettings();
  const { refreshRemoteTheme } = useRemoteTheme();
  const { notify } = useToast();

  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo | null>(null);
  const [storageInfo, setStorageInfo] = useState<MobileStorageInfo | null>(null);
  const [floatingState, setFloatingState] = useState<FloatingLyricsState>(
    DEFAULT_FLOATING_LYRICS_STATE
  );
  const [switchingStorage, setSwitchingStorage] = useState(false);
  const [clearingTemp, setClearingTemp] = useState(false);
  const [versionTap, setVersionTap] = useState(0);
  const [devServerOpen, setDevServerOpen] = useState(false);
  const [draftUrl, setDraftUrl] = useState(serverUrl);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void nativeGetDeviceInfo().then(setDeviceInfo);
    void nativeStorageGetInfo().then(setStorageInfo);
    const syncFloating = () => void floatingLyricsGetState().then(setFloatingState);
    syncFloating();
    window.addEventListener("hs-floating-lyrics-changed", syncFloating);
    window.addEventListener("focus", syncFloating);
    return () => {
      window.removeEventListener("hs-floating-lyrics-changed", syncFloating);
      window.removeEventListener("focus", syncFloating);
    };
  }, []);

  const handleToggleFloatingQuick = async () => {
    if (!isTauriMobile()) {
      notify("全局悬浮歌词仅在 Android 客户端中可用", "info");
      return;
    }
    try {
      const next = await floatingLyricsUpdateConfig({ enabled: !floatingState.enabled });
      setFloatingState(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("NEED_OVERLAY_PERMISSION")) {
        notify("请先开启「显示在其他应用上层」悬浮窗权限", "info");
        await floatingLyricsOpenOverlaySettings().catch(() => undefined);
      } else {
        notify(msg || "操作失败", "error");
      }
    }
  };

  const handleUnlockFloatingQuick = async () => {
    try {
      const next = await floatingLyricsUpdateConfig({ locked: false, hidden: false });
      setFloatingState(next);
      notify("已解除悬浮歌词点击穿透锁定", "success");
    } catch {
      notify("解除锁定失败", "error");
    }
  };

  const handleSwitchStorageMode = async (mode: "internal" | "external") => {
    if (storageInfo?.mode === mode || switchingStorage) return;
    setSwitchingStorage(true);
    try {
      const next = await nativeStorageSetMode(mode);
      setStorageInfo(next);
      notify(
        mode === "external"
          ? "已切换至应用外部专属目录（Android/data），后续新下载与导入将写入此目录"
          : "已切换至应用内部私有目录，后续新下载与导入将写入此目录",
        "success"
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "切换存储目录失败", "error");
    } finally {
      setSwitchingStorage(false);
    }
  };

  const handleClearTemp = async () => {
    setClearingTemp(true);
    try {
      const { freedBytes } = await nativeStorageClearTemp();
      const next = await nativeStorageGetInfo();
      if (next) setStorageInfo(next);
      notify(`已清理临时缓存 ${formatMb(freedBytes)}`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "清理临时文件失败", "error");
    } finally {
      setClearingTemp(false);
    }
  };

  const handleVersionTap = () => {
    const next = versionTap + 1;
    setVersionTap(next);
    if (next >= 7) {
      setDraftUrl(serverUrl);
      setDevServerOpen(true);
      setVersionTap(0);
      notify("已展开开发者应急服务器配置", "info");
    }
  };

  const handleOpenBattery = async () => {
    try {
      await nativeOpenBatterySettings();
    } catch (err) {
      notify(err instanceof Error ? err.message : "请前往系统设置调整省电策略为无限制", "info");
    }
  };

  const handleOpenAutostart = async () => {
    try {
      await nativeOpenAutostartSettings();
    } catch (err) {
      notify(err instanceof Error ? err.message : "请前往应用权限设置开启自启动", "info");
    }
  };

  const handleApplyServer = async () => {
    setTesting(true);
    try {
      const { latencyMs } = await api.checkHealth(draftUrl);
      setServerUrl(draftUrl);
      notify(`连接正常 (${latencyMs}ms)，已切换服务地址`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "目标服务器不可达", "error");
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-5 pb-10">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[42px] items-center gap-1 text-sm font-medium text-[var(--accent-honey)]"
        >
          <ChevronLeft size={18} /> 返回
        </button>
        <h1 className="text-base font-bold text-[var(--text-primary)]">偏好与系统设置</h1>
        <div className="w-12" />
      </div>

      {/* Theme Section */}
      <section className="hs-glass space-y-3 rounded-[24px] p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-[var(--text-primary)]">主题外观</span>
          <button
            type="button"
            onClick={async () => {
              await refreshRemoteTheme();
              notify("已刷新管理端远程主题配置", "success");
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-honey)]"
          >
            <Sparkles size={13} /> 同步云端主题
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["light", "蜂蜜亮色"],
              ["dark", "深夜歌回"],
              ["system", "跟随系统"],
            ] as [ThemeMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => updateSettings({ theme: mode })}
              className={`min-h-[44px] rounded-2xl text-xs font-semibold transition ${
                settings.theme === mode
                  ? "bg-[var(--accent-honey)] text-white shadow-sm"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Motion Section */}
      <section className="hs-glass space-y-3 rounded-[24px] p-4">
        <span className="block text-sm font-bold text-[var(--text-primary)]">视觉动效强度</span>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["minimal", "省电克制"],
              ["standard", "标准推荐"],
              ["rich", "柔和光感"],
            ] as [MotionLevel, string][]
          ).map(([lvl, label]) => (
            <button
              key={lvl}
              type="button"
              onClick={() => updateSettings({ motion: lvl })}
              className={`min-h-[44px] rounded-2xl text-xs font-semibold transition ${
                settings.motion === lvl
                  ? "bg-[var(--accent-honey)] text-white shadow-sm"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Floating & Lock-Screen Lyrics Section */}
      <section className="hs-glass space-y-3 rounded-[24px] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Subtitles size={16} className="text-[var(--accent-honey)]" />
            <span className="text-sm font-bold text-[var(--text-primary)]">悬浮歌词与锁屏歌词</span>
          </div>
          <button
            type="button"
            onClick={() => void handleToggleFloatingQuick()}
            className={`min-h-[34px] rounded-full px-3.5 text-xs font-semibold transition ${
              floatingState.enabled
                ? "bg-[var(--accent-honey)] text-white shadow-sm"
                : "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
            }`}
          >
            {floatingState.enabled ? "悬浮词已开" : "开启悬浮词"}
          </button>
        </div>
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          {floatingState.enabled
            ? floatingState.locked
              ? "悬浮歌词当前处于点击穿透锁定状态，可点下方按钮或下拉通知栏一键解锁。"
              : "悬浮歌词运行中，支持深色毛玻璃与纯透明描边两种风格。"
            : "支持桌面透明穿透悬浮歌词与可选锁屏全屏歌词。"}
        </p>
        <div className="flex flex-wrap gap-2">
          {floatingState.enabled && floatingState.locked && (
            <button
              type="button"
              onClick={() => void handleUnlockFloatingQuick()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl bg-[var(--accent-honey)] px-3.5 text-xs font-semibold text-white"
            >
              <Unlock size={13} /> 一键解除穿透锁定
            </button>
          )}
          <button
            type="button"
            onClick={onOpenFloatingLyrics}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-2xl bg-[var(--bg-elevated)] px-3.5 text-xs font-semibold text-[var(--text-primary)]"
          >
            样式、锁屏歌词与权限设置 <ChevronRight size={14} />
          </button>
        </div>
      </section>

      {/* Storage & Directory Management (Scheme A - Permissionless) */}
      <section className="hs-glass space-y-3 rounded-[24px] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive size={16} className="text-[var(--accent-honey)]" />
            <span className="text-sm font-bold text-[var(--text-primary)]">存储与目录管理</span>
          </div>
          <button
            type="button"
            disabled={clearingTemp}
            onClick={() => void handleClearTemp()}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-3 text-[11px] font-medium text-[var(--text-primary)] disabled:opacity-50"
          >
            <Trash2 size={12} className="text-[var(--accent-honey)]" />
            {clearingTemp
              ? "清理中..."
              : `清理临时缓存 (${formatMb(storageInfo?.tempBytes ?? 0)})`}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={switchingStorage}
            onClick={() => void handleSwitchStorageMode("internal")}
            className={`min-h-[54px] rounded-2xl px-3 py-2 text-left transition ${
              (storageInfo?.mode ?? "internal") === "internal"
                ? "bg-[var(--accent-honey)] text-white shadow-sm"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            <div className="text-xs font-semibold">应用内部私有目录</div>
            <div className="mt-0.5 text-[10px] opacity-85">默认 · 高速稳定</div>
          </button>
          <button
            type="button"
            disabled={switchingStorage || storageInfo?.externalAvailable === false}
            onClick={() => void handleSwitchStorageMode("external")}
            className={`min-h-[54px] rounded-2xl px-3 py-2 text-left transition disabled:opacity-40 ${
              storageInfo?.mode === "external"
                ? "bg-[var(--accent-honey)] text-white shadow-sm"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            <div className="text-xs font-semibold">外部专属目录</div>
            <div className="mt-0.5 text-[10px] opacity-85">Android/data · 免权限</div>
          </button>
        </div>

        {storageInfo && (
          <div className="space-y-2 rounded-2xl bg-[var(--bg-elevated)]/75 p-3 text-[11px]">
            <div className="flex items-start justify-between gap-2">
              <span className="flex shrink-0 items-center gap-1 font-medium text-[var(--text-primary)]">
                <FolderOpen size={12} className="text-[var(--accent-honey)]" /> 本地曲库
              </span>
              <span className="tabular-nums font-semibold text-[var(--accent-honey)]">
                {formatMb(storageInfo.localBytes)}
              </span>
            </div>
            <p className="break-all font-mono text-[10px] text-[var(--text-secondary)]">
              {storageInfo.localLibraryDir}
            </p>
            <div className="flex items-start justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
              <span className="shrink-0 font-medium text-[var(--text-primary)]">云端离线缓存</span>
              <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                {formatMb(storageInfo.cacheBytes)}
              </span>
            </div>
            <p className="break-all font-mono text-[10px] text-[var(--text-secondary)]">
              {storageInfo.audioCacheDir}
            </p>
          </div>
        )}

        <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
          切换目录后，新采集/导入/缓存的音频将写入目标位置，已有曲目保持正常播放；如需在系统文件管理器直接导出分享，可在本地曲目菜单点击「导出到 Music/HoneyStarlight」。
        </p>
      </section>

      {/* Xiaomi HyperOS / MIUI Background Playback Guide */}
      <section className="hs-glass space-y-3 rounded-[24px] border border-[var(--accent-honey)]/30 p-4">
        <div className="flex items-start gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
            <BatteryCharging size={20} />
          </div>
          <div>
            <p className="text-sm font-bold text-[var(--text-primary)]">
              {deviceInfo?.isXiaomi ? "小米澎湃 OS / MIUI 后台听歌防杀引导" : "后台息屏播放防杀设置"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              为防止锁屏约 10 分钟后系统省电策略冻结后台播放，建议将本应用的省电策略设为「无限制」并允许「后台自启动」。
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleOpenBattery()}
            className="min-h-[44px] rounded-2xl bg-[var(--accent-honey)] px-3 text-xs font-semibold text-white active:scale-[0.99]"
          >
            省电策略 → 无限制
          </button>
          <button
            type="button"
            onClick={() => void handleOpenAutostart()}
            className="min-h-[44px] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs font-semibold text-[var(--text-primary)] active:scale-[0.99]"
          >
            开启应用自启动
          </button>
        </div>
      </section>

      {/* Account & Hidden Developer Escape Hatch */}
      <section className="hs-glass space-y-3 rounded-[24px] p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-[var(--text-primary)]">{user?.nickname || "听众"}</p>
            <p className="text-xs text-[var(--text-secondary)]">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#d64545]/10 px-3.5 text-xs font-semibold text-[var(--status-danger)]"
          >
            <LogOut size={14} /> 退出登录
          </button>
        </div>

        <button
          type="button"
          onClick={handleVersionTap}
          className="flex min-h-[40px] w-full items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-secondary)]"
        >
          <span>当前版本</span>
          <span className="tabular-nums font-medium">{APP_VERSION}</span>
        </button>

        {devServerOpen && (
          <div className="space-y-2.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
              <span className="flex items-center gap-1">
                <ShieldAlert size={14} className="text-[var(--accent-honey)]" /> 开发者应急服务配置
              </span>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await syncBootstrapServerUrl();
                    setDraftUrl(res.serverUrl);
                    notify(res.message, "success");
                  } catch (err) {
                    notify(err instanceof Error ? err.message : "同步失败", "error");
                  }
                }}
                className="inline-flex items-center gap-1 text-[var(--accent-honey)]"
              >
                <RefreshCw size={12} /> 同步管理端
              </button>
            </div>
            <input
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              className="h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)] outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleApplyServer()}
                className="flex h-10 flex-1 items-center justify-center gap-1 rounded-xl bg-[var(--accent-honey)] text-xs font-semibold text-white"
              >
                <Wifi size={13} /> {testing ? "测试中..." : "测试并应用"}
              </button>
              <button
                type="button"
                onClick={() => {
                  resetServerUrl();
                  setDevServerOpen(false);
                  notify("已恢复默认服务地址", "info");
                }}
                className="h-10 rounded-xl border border-[var(--border-strong)] px-3 text-xs text-[var(--text-primary)]"
              >
                恢复默认
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
