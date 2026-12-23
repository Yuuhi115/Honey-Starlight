import React, { useEffect, useState } from "react";
import {
  formatTimestampSec,
  parseStreamTimestamps,
  parseTimestampToSec,
  type ManagedToolsStatus,
  type SliceQualityMode,
  type ToolInstallProgress,
} from "@honey-starlight/shared";
import {
  CheckCircle2,
  Download,
  FolderOpen,
  Music2,
  Plus,
  RefreshCw,
  Scissors,
  Terminal,
  Trash2,
  Wrench,
  XCircle,
} from "lucide-react";
import {
  detectManagedTools,
  getLocalSliceProgress,
  getToolInstallProgress,
  installManagedTools,
  openDirectoryInExplorer,
  runLocalCrawlSingle,
  runLocalSliceStream,
} from "../lib/localDesktop";
import { useLocalLibrary } from "../state/LocalLibraryContext";
import { useToast } from "../state/ToastContext";

const TOOL_PREFS_KEY = "hs_player_local_slicer_prefs_v1";
const DEFAULT_GITHUB_MIRROR = "https://gh-proxy.com/";

interface SlicerPrefs {
  proxyUrl: string;
  githubMirror: string;
  githubMirrorTouched?: boolean;
  cookiesPath: string;
  qualityMode: SliceQualityMode;
}

interface EditableSliceRow {
  id: string;
  startText: string;
  endText: string;
  title: string;
  originalArtist: string;
}

function loadPrefs(): SlicerPrefs {
  try {
    const raw = localStorage.getItem(TOOL_PREFS_KEY);
    if (!raw) {
      return {
        proxyUrl: "",
        githubMirror: DEFAULT_GITHUB_MIRROR,
        githubMirrorTouched: false,
        cookiesPath: "",
        qualityMode: "m4a_192k",
      };
    }
    const parsed = JSON.parse(raw) as Partial<SlicerPrefs>;
    const legacyEmptyUntouched =
      parsed.githubMirrorTouched === undefined && !(parsed.githubMirror ?? "").trim();
    return {
      proxyUrl: parsed.proxyUrl ?? "",
      githubMirror: legacyEmptyUntouched
        ? DEFAULT_GITHUB_MIRROR
        : (parsed.githubMirror ?? DEFAULT_GITHUB_MIRROR),
      githubMirrorTouched: parsed.githubMirrorTouched ?? !legacyEmptyUntouched,
      cookiesPath: parsed.cookiesPath ?? "",
      qualityMode: parsed.qualityMode ?? "m4a_192k",
    };
  } catch {
    return {
      proxyUrl: "",
      githubMirror: DEFAULT_GITHUB_MIRROR,
      githubMirrorTouched: false,
      cookiesPath: "",
      qualityMode: "m4a_192k",
    };
  }
}

function buildRows(raw: string): EditableSliceRow[] {
  return parseStreamTimestamps(raw).map((item) => ({
    id: item.id,
    startText: item.startLabel,
    endText: item.endLabel,
    title: item.title,
    originalArtist: item.originalArtist,
  }));
}

function extractErrMsg(err: unknown, fallback: string): string {
  if (typeof err === "string" && err.trim()) return err.trim();
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  return fallback;
}

const DEFAULT_SAMPLE = "05:12-09:40 曲名示例 / 原唱\n12:15-16:30 第二首示例 / 原唱";

export const LocalSlicerTab: React.FC = () => {
  const { desktopReady, refreshLocalLibrary } = useLocalLibrary();
  const { notify } = useToast();

  const [prefs, setPrefs] = useState<SlicerPrefs>(loadPrefs);
  const [toolsStatus, setToolsStatus] = useState<ManagedToolsStatus | null>(null);
  const [checkingTools, setCheckingTools] = useState(false);
  const [installingTools, setInstallingTools] = useState(false);
  const [installProgress, setInstallProgress] = useState<ToolInstallProgress | null>(null);

  const [mode, setMode] = useState<"single" | "slice">("single");
  const [singleUrl, setSingleUrl] = useState("");
  const [singleTitle, setSingleTitle] = useState("");
  const [singleArtist, setSingleArtist] = useState("");
  const [singleOriginalArtist, setSingleOriginalArtist] = useState("");
  const [singleAlbum, setSingleAlbum] = useState("");

  const [streamUrl, setStreamUrl] = useState("");
  const [autoPlaylist, setAutoPlaylist] = useState(true);
  const [playlistName, setPlaylistName] = useState("");
  const [timestampsRaw, setTimestampsRaw] = useState(DEFAULT_SAMPLE);
  const [rows, setRows] = useState<EditableSliceRow[]>(() => buildRows(DEFAULT_SAMPLE));
  const [slicing, setSlicing] = useState(false);
  const [slicePct, setSlicePct] = useState(0);
  const [sliceDetail, setSliceDetail] = useState("");
  const [logs, setLogs] = useState<string[]>([]);

  const updatePrefs = (patch: Partial<SlicerPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(TOOL_PREFS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const refreshTools = async () => {
    if (!desktopReady) return;
    setCheckingTools(true);
    try {
      const st = await detectManagedTools();
      setToolsStatus(st);
    } catch (err) {
      notify(err instanceof Error ? err.message : "检测采集依赖失败", "error");
    } finally {
      setCheckingTools(false);
    }
  };

  useEffect(() => {
    if (desktopReady) void refreshTools();
  }, [desktopReady]);

  const handleInstallTools = async (forceReinstall = false) => {
    if (!desktopReady || installingTools) return;
    setInstallingTools(true);
    const timer = window.setInterval(() => {
      void getToolInstallProgress()
        .then((snap) => {
          if (snap) setInstallProgress(snap);
        })
        .catch(() => undefined);
    }, 250);
    try {
      const st = await installManagedTools({
        proxyUrl: prefs.proxyUrl.trim() || undefined,
        githubMirror: prefs.githubMirror.trim() || undefined,
        forceReinstall,
      });
      setToolsStatus(st);
      notify("采集依赖已自动安装并配置完成（零 Python 依赖）", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "自动安装失败", "error");
    } finally {
      window.clearInterval(timer);
      const finalSnap = await getToolInstallProgress().catch(() => null);
      if (finalSnap) setInstallProgress(finalSnap);
      setInstallingTools(false);
    }
  };

  const handleRunSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!desktopReady || slicing) return;
    if (!singleUrl.trim()) {
      notify("请先输入单曲视频链接", "error");
      return;
    }
    setSlicing(true);
    setSlicePct(0);
    setSliceDetail("正在启动本机单曲下载与封面提取...");
    setLogs([]);

    const timer = window.setInterval(() => {
      void getLocalSliceProgress()
        .then((snap) => {
          if (!snap) return;
          setSlicePct(snap.percent);
          setSliceDetail(snap.detail);
          setLogs(snap.logs);
        })
        .catch(() => undefined);
    }, 250);

    try {
      const res = await runLocalCrawlSingle({
        url: singleUrl.trim(),
        proxyUrl: prefs.proxyUrl.trim() || undefined,
        cookiesPath: prefs.cookiesPath.trim() || undefined,
        qualityMode: prefs.qualityMode,
        titleOverride: singleTitle.trim() || undefined,
        artistOverride: singleArtist.trim() || undefined,
        originalArtistOverride: singleOriginalArtist.trim() || undefined,
        albumOverride: singleAlbum.trim() || undefined,
      });
      setLogs(res.logs);
      setSlicePct(100);
      setSliceDetail(`单曲「${res.track.title}」已入本机曲库`);
      setSingleUrl("");
      setSingleTitle("");
      setSingleOriginalArtist("");
      setSingleAlbum("");
      await refreshLocalLibrary();
      notify(`已将「${res.track.title}」保存到本机曲库（可去本地歌词工作室配词）`, "success");
    } catch (err) {
      const msg = extractErrMsg(err, "单曲获取失败");
      setSliceDetail(`失败：${msg}`);
      setLogs((prev) => [...prev, `错误: ${msg}`]);
      notify(msg, "error");
    } finally {
      window.clearInterval(timer);
      const finalSnap = await getLocalSliceProgress().catch(() => null);
      if (finalSnap && finalSnap.logs.length > 0) {
        setLogs(finalSnap.logs);
        if (finalSnap.detail) setSliceDetail(finalSnap.detail);
      }
      setSlicing(false);
    }
  };

  const handleRunSlice = async () => {
    if (!desktopReady || slicing) return;
    if (!streamUrl.trim()) {
      notify("请先输入歌回视频链接", "error");
      return;
    }
    const parsedSegments: {
      start_sec: number;
      end_sec: number | null;
      title: string;
      original_artist: string | null;
    }[] = [];

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const startSec = parseTimestampToSec(row.startText);
      const endSec = row.endText.trim() ? parseTimestampToSec(row.endText) : null;
      if (startSec === null || !row.title.trim()) {
        notify(`第 ${i + 1} 行起止时间或曲名无效，请修正后再切片`, "error");
        return;
      }
      if (endSec !== null && endSec <= startSec) {
        notify(`第 ${i + 1} 行结束时间必须晚于开始时间`, "error");
        return;
      }
      parsedSegments.push({
        start_sec: startSec,
        end_sec: endSec,
        title: row.title.trim(),
        original_artist: row.originalArtist.trim() || null,
      });
    }
    if (parsedSegments.length === 0) {
      notify("请至少保留 1 条切片段落", "error");
      return;
    }

    setSlicing(true);
    setSlicePct(0);
    setSliceDetail("正在启动本地歌回切片...");
    setLogs([]);

    const timer = window.setInterval(() => {
      void getLocalSliceProgress()
        .then((snap) => {
          if (!snap) return;
          setSlicePct(snap.percent);
          setSliceDetail(snap.detail);
          setLogs(snap.logs);
        })
        .catch(() => undefined);
    }, 300);

    try {
      const res = await runLocalSliceStream({
        url: streamUrl.trim(),
        proxyUrl: prefs.proxyUrl.trim() || undefined,
        cookiesPath: prefs.cookiesPath.trim() || undefined,
        qualityMode: prefs.qualityMode,
        autoCreatePlaylist: autoPlaylist,
        playlistNameOverride: playlistName.trim() || undefined,
        segments: parsedSegments,
      });
      setLogs(res.logs);
      await refreshLocalLibrary();
      notify(
        `本地切片完成：新增 ${res.tracks.length} 首曲目入本机曲库${
          res.created_playlist_id ? "并已自动打包本机歌单" : ""
        }`,
        "success"
      );
    } catch (err) {
      const msg = extractErrMsg(err, "本地切片失败");
      setSliceDetail(`失败：${msg}`);
      setLogs((prev) => [...prev, `错误: ${msg}`]);
      notify(msg, "error");
    } finally {
      window.clearInterval(timer);
      const finalSnap = await getLocalSliceProgress().catch(() => null);
      if (finalSnap && finalSnap.logs.length > 0) {
        setLogs(finalSnap.logs);
        if (finalSnap.detail) setSliceDetail(finalSnap.detail);
      }
      setSlicing(false);
    }
  };

  const allReady = Boolean(toolsStatus?.yt_dlp_ok && toolsStatus?.ffmpeg_ok && toolsStatus?.js_runtime_ok);

  return (
    <div className="space-y-4 text-xs">
      <section className="hs-glass space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
              <Wrench size={15} className="text-[var(--accent-honey)]" />
              零 Python 依赖一键采集工具管理（用户端与管理员端共享）
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              工具目录：{toolsStatus?.tools_dir ?? "加载中..."}（可在「设置 → 本机存储目录管理」中自定义）
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={!desktopReady || checkingTools}
              onClick={() => void refreshTools()}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 hover:border-[var(--accent-honey)]"
            >
              <RefreshCw size={12} className={checkingTools ? "animate-spin" : ""} /> 重新检测
            </button>
            <button
              type="button"
              disabled={!desktopReady || installingTools}
              onClick={() => void handleInstallTools(false)}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-honey)] px-3.5 py-1.5 font-semibold text-[#0b1020] disabled:opacity-45"
            >
              <Download size={12} /> {installingTools ? "下载安装中..." : allReady ? "检查补全缺失项" : "一键自动安装缺失依赖"}
            </button>
            {toolsStatus?.tools_dir && (
              <button
                type="button"
                onClick={() => void openDirectoryInExplorer(toolsStatus.tools_dir)}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <FolderOpen size={12} /> 打开目录
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {[
            {
              label: "yt-dlp.exe",
              ok: toolsStatus?.yt_dlp_ok,
              info: toolsStatus?.yt_dlp_ok ? toolsStatus.yt_dlp_version : "未安装（无需 Python）",
              path: toolsStatus?.yt_dlp_ok ? toolsStatus.yt_dlp_path : "",
            },
            {
              label: "ffmpeg / ffprobe",
              ok: toolsStatus?.ffmpeg_ok && toolsStatus?.ffprobe_ok,
              info: toolsStatus?.ffmpeg_ok ? "已就绪" : "未安装（静态单文件）",
              path: toolsStatus?.ffmpeg_ok ? toolsStatus.ffmpeg_path : "",
            },
            {
              label: "JS 运行时（防 YouTube EJS 失败）",
              ok: toolsStatus?.js_runtime_ok,
              info: toolsStatus?.js_runtime_ok
                ? `${toolsStatus.js_runtime_kind} (${toolsStatus.js_runtime_version})`
                : "未检测到 Node/Deno，一键安装将自动下载 deno.exe",
              path: toolsStatus?.js_runtime_ok ? toolsStatus.js_runtime_path : "",
            },
          ].map((item) => (
            <div
              key={item.label}
              title={item.path || undefined}
              className="flex items-start gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-2.5"
            >
              {item.ok ? (
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-400" />
              ) : (
                <XCircle size={15} className="mt-0.5 shrink-0 text-amber-400" />
              )}
              <div className="min-w-0">
                <p className="font-medium text-[var(--text-primary)]">{item.label}</p>
                <p className="truncate text-[10px] text-[var(--text-secondary)]">{item.info}</p>
                {item.path && (
                  <p className="truncate font-mono text-[9px] text-[var(--text-secondary)]/75">
                    {item.path}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            value={prefs.proxyUrl}
            onChange={(e) => updatePrefs({ proxyUrl: e.target.value })}
            placeholder="代理地址（可选，留空跟随系统，如 http://127.0.0.1:7890）"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 outline-none"
          />
          <div className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1">
            <input
              value={prefs.githubMirror}
              onChange={(e) =>
                updatePrefs({ githubMirror: e.target.value, githubMirrorTouched: true })
              }
              placeholder="GitHub 镜像前缀（留空直连，默认 https://gh-proxy.com/）"
              className="min-w-0 flex-1 bg-transparent py-0.5 outline-none"
            />
            {prefs.githubMirror.trim() !== DEFAULT_GITHUB_MIRROR && (
              <button
                type="button"
                onClick={() =>
                  updatePrefs({ githubMirror: DEFAULT_GITHUB_MIRROR, githubMirrorTouched: false })
                }
                title="恢复默认加速镜像 https://gh-proxy.com/"
                className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] text-[var(--accent-honey)] hover:bg-[var(--accent-honey-soft)]"
              >
                默认
              </button>
            )}
            {prefs.githubMirror.trim() && (
              <button
                type="button"
                onClick={() => updatePrefs({ githubMirror: "", githubMirrorTouched: true })}
                title="清空镜像前缀，改走直连 GitHub"
                className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]"
              >
                直连
              </button>
            )}
          </div>
          <input
            value={prefs.cookiesPath}
            onChange={(e) => updatePrefs({ cookiesPath: e.target.value })}
            placeholder="cookies.txt 路径（可选，解决 YouTube 校验）"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 outline-none"
          />
        </div>

        {installProgress && (installProgress.active || installProgress.stage === "error" || installProgress.stage === "done") && (
          <div className="space-y-1.5 rounded-xl bg-black/25 p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span>{installProgress.detail}</span>
              <span className="tabular-nums font-semibold text-[var(--accent-honey)]">{installProgress.percent}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-[var(--accent-honey)] transition-all"
                style={{ width: `${installProgress.percent}%` }}
              />
            </div>
          </div>
        )}
      </section>

      <section className="hs-glass space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] p-1 text-xs">
            <button
              type="button"
              onClick={() => setMode("single")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                mode === "single"
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Music2 size={13} /> 单曲链接获取
            </button>
            <button
              type="button"
              onClick={() => setMode("slice")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                mode === "slice"
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Scissors size={13} /> 歌回批量切片
            </button>
          </div>
          <div className="flex items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] p-1 text-[11px]">
            <button
              type="button"
              onClick={() => updatePrefs({ qualityMode: "m4a_192k" })}
              className={`rounded-lg px-2.5 py-1 transition ${
                prefs.qualityMode === "m4a_192k"
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              标准 192k M4A（响度均衡）
            </button>
            <button
              type="button"
              onClick={() => updatePrefs({ qualityMode: "original" })}
              className={`rounded-lg px-2.5 py-1 transition ${
                prefs.qualityMode === "original"
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              保留原音质（无损封装）
            </button>
          </div>
        </div>

        {mode === "single" ? (
          <form onSubmit={handleRunSingle} className="space-y-3">
            <p className="text-[11px] text-[var(--text-secondary)]">
              输入 YouTube / B站单曲视频链接，直接在本机下载音轨与封面并写入本机曲库（绝不上传云端）。下方元信息均可留空，自动提取视频标题与频道名。
            </p>
            <input
              required
              value={singleUrl}
              onChange={(e) => setSingleUrl(e.target.value)}
              placeholder="粘贴 YouTube / B站 单曲视频链接..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                value={singleTitle}
                onChange={(e) => setSingleTitle(e.target.value)}
                placeholder="自定义曲名（可选，留空自动提取视频标题）"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 outline-none"
              />
              <input
                value={singleArtist}
                onChange={(e) => setSingleArtist(e.target.value)}
                placeholder="歌手（可选，留空自动提取或填 HACHI）"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 outline-none"
              />
              <input
                value={singleOriginalArtist}
                onChange={(e) => setSingleOriginalArtist(e.target.value)}
                placeholder="原唱艺人（可选，便于稍后搜歌词）"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 outline-none"
              />
              <input
                value={singleAlbum}
                onChange={(e) => setSingleAlbum(e.target.value)}
                placeholder="专辑 / 分组名称（可选）"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 outline-none"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!desktopReady || slicing}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-5 py-2 font-semibold text-[#0b1020] disabled:opacity-45"
              >
                <Download size={14} /> {slicing ? "本机采集中..." : "下载单曲并入本机曲库"}
              </button>
            </div>
          </form>
        ) : (
          <>
            <input
              value={streamUrl}
              onChange={(e) => setStreamUrl(e.target.value)}
              placeholder="粘贴 YouTube / B站 歌回视频链接..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
            />

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={autoPlaylist}
                  onChange={(e) => setAutoPlaylist(e.target.checked)}
                  className="accent-[var(--accent-honey)]"
                />
                <span>切片后自动打包为纯本机歌单</span>
              </label>
              {autoPlaylist && (
                <input
                  value={playlistName}
                  onChange={(e) => setPlaylistName(e.target.value)}
                  placeholder="留空则默认使用歌回视频标题"
                  className="w-64 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 outline-none"
                />
              )}
            </div>

            <div>
              <p className="mb-1 text-[11px] text-[var(--text-secondary)]">
                起止时间戳清单（推荐 `mm:ss-mm:ss 曲名 / 原唱` 或 `hh:mm:ss-hh:mm:ss 曲名 / 原唱`，下方预览区可逐行微调）
              </p>
              <textarea
                rows={4}
                value={timestampsRaw}
                onChange={(e) => {
                  setTimestampsRaw(e.target.value);
                  setRows(buildRows(e.target.value));
                }}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 font-mono text-[11px] outline-none"
              />
            </div>

            <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-black/20 p-3">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--text-primary)]">
                  解析预览与逐行编辑（共 {rows.length} 段）
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setRows((prev) => [
                      ...prev,
                      {
                        id: `m-${Date.now()}`,
                        startText: formatTimestampSec(0),
                        endText: "",
                        title: "",
                        originalArtist: "",
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] hover:border-[var(--accent-honey)]"
                >
                  <Plus size={11} /> 新增一行
                </button>
              </div>
              {rows.map((row) => (
                <div key={row.id} className="grid grid-cols-12 items-center gap-1.5">
                  <input
                    value={row.startText}
                    onChange={(e) =>
                      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, startText: e.target.value } : r)))
                    }
                    placeholder="开始"
                    className="col-span-2 rounded bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] outline-none"
                  />
                  <input
                    value={row.endText}
                    onChange={(e) =>
                      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, endText: e.target.value } : r)))
                    }
                    placeholder="结束(可选)"
                    className="col-span-2 rounded bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] outline-none"
                  />
                  <input
                    value={row.title}
                    onChange={(e) =>
                      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, title: e.target.value } : r)))
                    }
                    placeholder="曲名"
                    className="col-span-4 rounded bg-[var(--bg-elevated)] px-2 py-1 text-[11px] outline-none"
                  />
                  <input
                    value={row.originalArtist}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, originalArtist: e.target.value } : r))
                      )
                    }
                    placeholder="原唱(可选)"
                    className="col-span-3 rounded bg-[var(--bg-elevated)] px-2 py-1 text-[11px] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
                    className="col-span-1 flex justify-end text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={!desktopReady || slicing}
                onClick={() => void handleRunSlice()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-5 py-2 font-semibold text-[#0b1020] disabled:opacity-45"
              >
                <Scissors size={14} /> {slicing ? "本机切片中..." : "开始本地切片并入库"}
              </button>
            </div>
          </>
        )}

        {(slicing || logs.length > 0) && (
          <div className="space-y-2 rounded-xl bg-black/30 p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5">
                <Terminal size={12} className="text-[var(--accent-honey)]" /> {sliceDetail || "任务日志"}
              </span>
              <span className="tabular-nums font-semibold text-[var(--accent-honey)]">{slicePct}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-[var(--accent-honey)] transition-all" style={{ width: `${slicePct}%` }} />
            </div>
            <div className="max-h-32 overflow-y-auto font-mono text-[10px] text-[var(--text-secondary)]">
              {logs.map((l, i) => (
                <p key={i}>{l}</p>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
