import React, { useEffect, useState } from "react";
import type { MotionLevel, ThemeMode } from "@honey-starlight/shared";
import {
  BatteryCharging,
  ChevronLeft,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wifi,
} from "lucide-react";
import {
  nativeGetDeviceInfo,
  nativeOpenAutostartSettings,
  nativeOpenBatterySettings,
  type DeviceInfo,
} from "../lib/mobileBridge";
import { useAuth } from "../state/AuthContext";
import { useRemoteTheme } from "../state/RemoteThemeContext";
import { useSettings } from "../state/SettingsContext";
import { useToast } from "../state/ToastContext";

interface SettingsPageProps {
  onBack: () => void;
}

const APP_VERSION = "v0.2.0-a2.1 (Android A2.1)";

export const SettingsPage: React.FC<SettingsPageProps> = ({ onBack }) => {
  const { api, user, serverUrl, setServerUrl, resetServerUrl, syncBootstrapServerUrl, logout } = useAuth();
  const { settings, updateSettings } = useSettings();
  const { refreshRemoteTheme } = useRemoteTheme();
  const { notify } = useToast();

  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo | null>(null);
  const [versionTap, setVersionTap] = useState(0);
  const [devServerOpen, setDevServerOpen] = useState(false);
  const [draftUrl, setDraftUrl] = useState(serverUrl);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void nativeGetDeviceInfo().then(setDeviceInfo);
  }, []);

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
