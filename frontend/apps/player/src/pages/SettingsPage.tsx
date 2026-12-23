import React, { useEffect, useState } from "react";
import type { CachePolicy, MotionLevel, ThemeMode, UserProfile } from "@honey-starlight/shared";
import { Captions, CheckCircle2, ChevronDown, ChevronUp, FolderOpen, Globe, HardDrive, Lock, LogOut, RefreshCw, RotateCcw, Save, Unlock } from "lucide-react";
import {
  desktopLyricsGetState,
  desktopLyricsSetLocked,
  desktopLyricsToggle,
  desktopLyricsUpdatePrefs,
  loadDesktopLyricsPrefs,
  type DesktopLyricsDisplayMode,
  type DesktopLyricsPrefs,
} from "../lib/desktopLyricsBridge";
import { openDirectoryInExplorer, pickDirectoryDialog } from "../lib/localDesktop";
import { useAuth } from "../state/AuthContext";
import { useLocalLibrary } from "../state/LocalLibraryContext";
import { useRemoteTheme } from "../state/RemoteThemeContext";
import { useSettings } from "../state/SettingsContext";
import { useToast } from "../state/ToastContext";

export const SettingsPage: React.FC = () => {
  const { api, user, setUser, serverUrl, setServerUrl, resetServerUrl, syncBootstrapServerUrl, logout } = useAuth();
  const { settings, updateSettings } = useSettings();
  const { desktopReady, storagePaths, updateStoragePaths, resetStoragePath } = useLocalLibrary();
  const { refreshRemoteTheme } = useRemoteTheme();
  const { notify } = useToast();

  const [urlInput, setUrlInput] = useState(serverUrl);
  const [showAdvancedServer, setShowAdvancedServer] = useState(false);
  const [connStatus, setConnStatus] = useState<"checking" | "ok" | "error">("checking");
  const [connDetail, setConnDetail] = useState<string>("正在检测云端连接...");
  const [syncingBootstrap, setSyncingBootstrap] = useState(false);
  const [libDirInput, setLibDirInput] = useState("");
  const [toolsDirInput, setToolsDirInput] = useState("");
  const [cacheDirInput, setCacheDirInput] = useState("");
  const [savingPaths, setSavingPaths] = useState(false);
  const [lyricsVisible, setLyricsVisible] = useState(false);
  const [lyricsLocked, setLyricsLocked] = useState(false);
  const [lyricsPrefs, setLyricsPrefs] = useState<DesktopLyricsPrefs>(loadDesktopLyricsPrefs);

  useEffect(() => {
    if (!desktopReady) return;
    void desktopLyricsGetState().then((snap) => {
      if (!snap) return;
      setLyricsVisible(snap.visible);
      setLyricsLocked(snap.locked);
      setLyricsPrefs(snap.prefs);
    });
  }, [desktopReady]);

  const updateLyricsPrefs = (patch: Partial<DesktopLyricsPrefs>) => {
    const next = { ...lyricsPrefs, ...patch };
    setLyricsPrefs(next);
    void desktopLyricsUpdatePrefs(next).catch(() => undefined);
  };

  useEffect(() => {
    setUrlInput(serverUrl);
  }, [serverUrl]);

  useEffect(() => {
    let cancelled = false;
    setConnStatus("checking");
    void api
      .checkHealth(serverUrl)
      .then(({ health, latencyMs }) => {
        if (cancelled) return;
        setConnStatus("ok");
        setConnDetail(`连接正常 · v${health.version}（延迟 ${latencyMs} ms）`);
      })
      .catch(() => {
        if (cancelled) return;
        setConnStatus("error");
        setConnDetail("无法连接到云端服务，请检查网络或展开高级设置");
      });
    return () => {
      cancelled = true;
    };
  }, [api, serverUrl]);

  useEffect(() => {
    if (!storagePaths) return;
    setLibDirInput(storagePaths.local_library_dir);
    setToolsDirInput(storagePaths.tools_dir);
    setCacheDirInput(storagePaths.audio_cache_dir);
  }, [storagePaths]);
  const [nickname, setNickname] = useState(user?.nickname ?? "");
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [healthResult, setHealthResult] = useState<string | null>(null);

  const handleSaveServer = async () => {
    setServerUrl(urlInput);
    setConnStatus("checking");
    try {
      const { health, latencyMs } = await api.checkHealth(urlInput);
      const summary = `连接正常 · ${health.app} v${health.version} (${latencyMs}ms)`;
      setConnStatus("ok");
      setConnDetail(summary);
      setHealthResult(summary);
      notify("服务器地址已保存并校验连通", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "无法连接到目标服务器";
      setConnStatus("error");
      setConnDetail(msg);
      setHealthResult(msg);
      notify(msg, "error");
    }
  };

  const handleSyncBootstrap = async () => {
    setSyncingBootstrap(true);
    try {
      const res = await syncBootstrapServerUrl();
      setUrlInput(res.serverUrl);
      setHealthResult(res.message);
      notify(res.message, res.migrated ? "success" : "info");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "拉取管理端下发地址失败";
      setHealthResult(msg);
      notify(msg, "error");
    } finally {
      setSyncingBootstrap(false);
    }
  };

  const handleSaveStoragePaths = async () => {
    if (!desktopReady || savingPaths) return;
    setSavingPaths(true);
    try {
      await updateStoragePaths({
        localLibraryDir: libDirInput,
        toolsDir: toolsDirInput,
        audioCacheDir: cacheDirInput,
      });
      notify("本机存储目录已更新并立即生效", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存目录配置失败", "error");
    } finally {
      setSavingPaths(false);
    }
  };

  const handleBrowseDir = async (
    key: "local_library_dir" | "tools_dir" | "audio_cache_dir",
    title: string,
    current: string
  ) => {
    try {
      const picked = await pickDirectoryDialog(title, current);
      if (!picked) return;
      if (key === "local_library_dir") {
        setLibDirInput(picked);
        await updateStoragePaths({ localLibraryDir: picked });
      } else if (key === "tools_dir") {
        setToolsDirInput(picked);
        await updateStoragePaths({ toolsDir: picked });
      } else {
        setCacheDirInput(picked);
        await updateStoragePaths({ audioCacheDir: picked });
      }
      notify("目录已切换并生效", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "选择目录失败", "error");
    }
  };

  const handleResetDir = async (key: "local_library_dir" | "tools_dir" | "audio_cache_dir") => {
    try {
      await resetStoragePath(key);
      notify("已恢复默认目录", "info");
    } catch (err) {
      notify(err instanceof Error ? err.message : "恢复默认失败", "error");
    }
  };

  const handleUpdateNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await api.patch<UserProfile>("/api/v1/users/me", { nickname: nickname.trim() });
      setUser(updated);
      notify("昵称已更新", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "修改昵称失败", "error");
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.put("/api/v1/users/me/password", {
        old_password: oldPassword,
        new_password: newPassword,
      });
      setOldPassword("");
      setNewPassword("");
      notify("密码修改成功", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "修改密码失败", "error");
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-8">
      <h1 className="text-xl font-semibold text-[var(--text-primary)]">设置与偏好</h1>

      <section className="hs-glass space-y-4 rounded-2xl p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">外观与动效</h2>
          <button
            type="button"
            onClick={async () => {
              await refreshRemoteTheme();
              notify("已同步最新云端背景与主题配置", "success");
            }}
            className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--accent-honey)] hover:bg-[var(--accent-honey-soft)]"
          >
            <RefreshCw size={11} /> 同步云端外观
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <p className="font-medium text-[var(--text-primary)]">主题模式</p>
            <p className="text-[var(--text-secondary)]">默认深邃夜蓝 + 暖琥珀蜂蜜金</p>
          </div>
          <div className="flex gap-1.5 rounded-xl bg-[var(--bg-elevated)] p-1">
            {(
              [
                { id: "dark", label: "深色" },
                { id: "light", label: "浅色" },
                { id: "system", label: "跟随系统" },
              ] as { id: ThemeMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateSettings({ theme: opt.id })}
                className={`rounded-lg px-3 py-1.5 transition ${
                  settings.theme === opt.id
                    ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <p className="font-medium text-[var(--text-primary)]">动效强度</p>
            <p className="text-[var(--text-secondary)]">低配核显或省电场景可切换「克制」模式</p>
          </div>
          <div className="flex gap-1.5 rounded-xl bg-[var(--bg-elevated)] p-1">
            {(
              [
                { id: "minimal", label: "克制" },
                { id: "standard", label: "标准" },
                { id: "rich", label: "丰富" },
              ] as { id: MotionLevel; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateSettings({ motionLevel: opt.id })}
                className={`rounded-lg px-3 py-1.5 transition ${
                  settings.motionLevel === opt.id
                    ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="hs-glass space-y-4 rounded-2xl p-5 text-xs">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">音频缓存与桌面行为</h2>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium text-[var(--text-primary)]">本地音频缓存策略</p>
            <p className="text-[var(--text-secondary)]">可随时关闭或改为仅手动点击确认缓存</p>
          </div>
          <select
            value={settings.cachePolicy}
            onChange={(e) => updateSettings({ cachePolicy: e.target.value as CachePolicy })}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[var(--text-primary)] outline-none"
          >
            <option value="auto">自动缓存（默认）</option>
            <option value="manual">手动确认缓存</option>
            <option value="off">关闭本地缓存</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="font-medium text-[var(--text-primary)]">最大缓存上限：{settings.maxCacheGb} GB</p>
            <p className="text-[var(--text-secondary)]">超过上限时自动按最久未播淘汰</p>
          </div>
          <input
            type="range"
            min={1}
            max={20}
            value={settings.maxCacheGb}
            onChange={(e) => updateSettings({ maxCacheGb: Number(e.target.value) })}
            className="w-36 accent-[var(--accent-honey)]"
          />
        </div>

        <label className="flex cursor-pointer items-center justify-between">
          <div>
            <p className="font-medium text-[var(--text-primary)]">点击关闭按钮时最小化到系统托盘</p>
            <p className="text-[var(--text-secondary)]">参考明透播放器行为，关闭不中断后台听歌</p>
          </div>
          <input
            type="checkbox"
            checked={settings.closeToTray}
            onChange={(e) => updateSettings({ closeToTray: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent-honey)]"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between">
          <div>
            <p className="font-medium text-[var(--text-primary)]">切歌轻柔淡入</p>
            <p className="text-[var(--text-secondary)]">避免深夜切歌时突兀爆音</p>
          </div>
          <input
            type="checkbox"
            checked={settings.fadeInOnSwitch}
            onChange={(e) => updateSettings({ fadeInOnSwitch: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent-honey)]"
          />
        </label>
      </section>

      {desktopReady && (
        <section className="hs-glass space-y-4 rounded-2xl p-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                <Captions size={15} className="text-[var(--accent-honey)]" /> Windows 透明置顶桌面悬浮歌词
              </h2>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                支持锁定鼠标点击穿透，随时可通过全局快捷键 <code className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--accent-honey)]">Ctrl + Alt + L</code>、系统托盘菜单或下方按钮解锁
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const snap = await desktopLyricsToggle();
                  setLyricsVisible(snap.visible);
                  setLyricsLocked(snap.locked);
                }}
                className={`rounded-xl px-3.5 py-1.5 font-semibold transition ${
                  lyricsVisible
                    ? "bg-[var(--accent-honey)] text-[#0b1020]"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--accent-honey)]"
                }`}
              >
                {lyricsVisible ? "隐藏桌面歌词" : "开启桌面歌词"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const snap = await desktopLyricsSetLocked(!lyricsLocked);
                  setLyricsLocked(snap.locked);
                  notify(
                    snap.locked ? "已开启桌面歌词鼠标穿透锁定" : "已解除桌面歌词鼠标穿透锁定",
                    "info"
                  );
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[var(--text-primary)] hover:border-[var(--accent-honey)]"
              >
                {lyricsLocked ? <Unlock size={12} className="text-[var(--accent-honey)]" /> : <Lock size={12} />}
                {lyricsLocked ? "解除穿透锁定" : "锁定穿透"}
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">默认显示轨道</span>
              <select
                value={lyricsPrefs.display_mode}
                onChange={(e) =>
                  updateLyricsPrefs({ display_mode: e.target.value as DesktopLyricsDisplayMode })
                }
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[var(--text-primary)] outline-none"
              >
                <option value="text_translation">双行：日语原文 + 中文译文（默认）</option>
                <option value="text_only">单行：仅日语原文</option>
                <option value="text_romaji">双行：日语原文 + 罗马音</option>
                <option value="all_three">三轨：原文 + 译文 + 罗马音</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">
                主歌词字号：{lyricsPrefs.font_size}px
              </span>
              <input
                type="range"
                min={16}
                max={40}
                step={2}
                value={lyricsPrefs.font_size}
                onChange={(e) => updateLyricsPrefs({ font_size: Number(e.target.value) })}
                className="mt-1.5 w-full accent-[var(--accent-honey)]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">
                悬浮底板透明度：{Math.round(lyricsPrefs.bg_opacity * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={0.85}
                step={0.05}
                value={lyricsPrefs.bg_opacity}
                onChange={(e) => updateLyricsPrefs({ bg_opacity: Number(e.target.value) })}
                className="mt-1.5 w-full accent-[var(--accent-honey)]"
              />
            </label>
          </div>
        </section>
      )}

      {desktopReady && (
        <section className="hs-glass space-y-4 rounded-2xl p-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                <HardDrive size={15} className="text-[var(--accent-honey)]" /> 本机存储目录管理
              </h2>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                单文件绿色版自动使用 %LOCALAPPDATA%，若 C 盘空间紧张可随时自定义至 D 盘等任意目录
              </p>
            </div>
            <button
              type="button"
              disabled={savingPaths}
              onClick={() => void handleSaveStoragePaths()}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-honey)] px-3.5 py-1.5 font-semibold text-[#0b1020] disabled:opacity-45"
            >
              <Save size={12} /> {savingPaths ? "保存中..." : "保存路径修改"}
            </button>
          </div>

          {(
            [
              {
                key: "local_library_dir" as const,
                title: "本地曲库目录",
                desc: "存放本地音频拷贝、封面、本机歌词与混合歌单数据",
                value: libDirInput,
                setter: setLibDirInput,
                defaultPath: storagePaths?.default_local_library_dir ?? "",
              },
              {
                key: "tools_dir" as const,
                title: "一键采集工具目录（双端共享）",
                desc: "存放一键下载的 yt-dlp.exe、ffmpeg.exe、ffprobe.exe、deno.exe",
                value: toolsDirInput,
                setter: setToolsDirInput,
                defaultPath: storagePaths?.default_tools_dir ?? "",
              },
              {
                key: "audio_cache_dir" as const,
                title: "云端播放缓存目录",
                desc: "存放自动或手动缓存到本地的云端曲目音频",
                value: cacheDirInput,
                setter: setCacheDirInput,
                defaultPath: storagePaths?.default_audio_cache_dir ?? "",
              },
            ]
          ).map((item) => (
            <div key={item.key} className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-[var(--text-primary)]">{item.title}</p>
                  <p className="text-[10px] text-[var(--text-secondary)]">{item.desc}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleBrowseDir(item.key, `选择${item.title}`, item.value)}
                    className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-[11px] hover:border-[var(--accent-honey)]"
                  >
                    浏览选择
                  </button>
                  <button
                    type="button"
                    onClick={() => void openDirectoryInExplorer(item.value || item.defaultPath)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    title="在资源管理器中打开"
                  >
                    <FolderOpen size={11} /> 打开
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResetDir(item.key)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-honey)]"
                    title={`恢复默认: ${item.defaultPath}`}
                  >
                    <RotateCcw size={11} /> 默认
                  </button>
                </div>
              </div>
              <input
                value={item.value}
                onChange={(e) => item.setter(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
              />
            </div>
          ))}
        </section>
      )}

      <section className="hs-glass space-y-3 rounded-2xl p-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Globe size={15} className="text-[var(--accent-star)]" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">云端服务连接</h2>
              <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    connStatus === "ok"
                      ? "bg-[var(--status-success)]"
                      : connStatus === "error"
                        ? "bg-[var(--status-danger)]"
                        : "bg-[var(--accent-honey)]"
                  }`}
                />
                {connDetail}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAdvancedServer((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] transition hover:border-[var(--accent-honey)] hover:text-[var(--text-primary)]"
          >
            {showAdvancedServer ? (
              <>
                <ChevronUp size={13} /> 收起高级设置
              </>
            ) : (
              <>
                <ChevronDown size={13} /> 展开高级设置
              </>
            )}
          </button>
        </div>

        {showAdvancedServer && (
          <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
            <p className="text-[11px] text-[var(--text-secondary)]">
              服务器地址由管理端统一维护并支持启动自动同步，一般无需手动修改；仅在服务器迁移断连或本地联调时使用。
            </p>
            <div className="flex gap-2">
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="http://<公网IP>:8000"
                className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
              />
              <button
                type="button"
                onClick={() => void handleSaveServer()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-4 py-2 font-semibold text-[#0b1020]"
              >
                <Save size={13} /> 保存并测试
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncingBootstrap}
                onClick={() => void handleSyncBootstrap()}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-[11px] text-[var(--accent-star)] hover:border-[var(--accent-star)] disabled:opacity-50"
              >
                <RefreshCw size={11} /> {syncingBootstrap ? "同步中..." : "同步管理端下发地址"}
              </button>
              <button
                type="button"
                onClick={() => {
                  resetServerUrl();
                  setHealthResult(null);
                  notify("已恢复默认引导服务器地址", "info");
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-honey)]"
              >
                <RotateCcw size={11} /> 恢复默认引导地址
              </button>
            </div>
            {healthResult && (
              <p className="flex items-center gap-1.5 text-[11px] text-[var(--status-success)]">
                <CheckCircle2 size={13} /> {healthResult}
              </p>
            )}
          </div>
        )}
      </section>

      <section className="hs-glass space-y-4 rounded-2xl p-5 text-xs">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">账号与安全</h2>
        <form onSubmit={handleUpdateNickname} className="flex gap-2">
          <input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="昵称"
            className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <button
            type="submit"
            className="rounded-xl border border-[var(--border-strong)] px-4 py-2 hover:border-[var(--accent-honey)]"
          >
            更新昵称
          </button>
        </form>

        <form onSubmit={handleChangePassword} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            type="password"
            required
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
            placeholder="当前密码"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <input
            type="password"
            required
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="新密码（至少 6 位）"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <button
            type="submit"
            className="rounded-xl border border-[var(--border-strong)] px-4 py-2 hover:border-[var(--accent-honey)]"
          >
            修改密码
          </button>
        </form>

        <div className="border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/50 px-4 py-2 text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10"
          >
            <LogOut size={14} /> 退出登录
          </button>
        </div>
      </section>
    </div>
  );
};
