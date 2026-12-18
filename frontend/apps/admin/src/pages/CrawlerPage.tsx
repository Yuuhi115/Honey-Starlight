import React, { useState } from "react";
import { parseStreamTimestamps, type TrackCategory } from "@honey-starlight/shared";
import {
  CheckCircle2,
  CloudUpload,
  Disc3,
  Download,
  RotateCcw,
  Scissors,
  Terminal,
  Trash2,
  Wrench,
  Youtube,
} from "lucide-react";
import {
  crawlSingleTrackLocal,
  detectManagedToolsAdmin,
  getCrawlerProgress,
  getToolInstallProgressAdmin,
  installManagedToolsAdmin,
  isTauriDesktop,
  loadToolConfig,
  saveToolConfig,
  sliceStreamTracksLocal,
  type LocalToolConfig,
} from "../lib/adminDesktop";
import {
  clearCrawlerCheckpoint,
  loadCrawlerCheckpoint,
  summarizeCheckpoint,
  type BatchSliceCheckpoint,
  type CrawlerCheckpoint,
  type SingleCrawlCheckpoint,
} from "../lib/crawlerCheckpoint";
import {
  runBatchSliceUploadWithCheckpoint,
  runSingleUploadWithCheckpoint,
} from "../lib/crawlerUploadRunner";
import {
  CrawlerProgressPanel,
  createIdlePipeline,
  type CrawlerPipelineState,
  type CrawlerStepKey,
  type CrawlerStepState,
} from "../components/CrawlerProgressPanel";
import {
  SlicePreviewTable,
  validateSliceRow,
  type EditableSliceRow,
} from "../components/SlicePreviewTable";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

const DEFAULT_SLICE_EXAMPLE =
  "05:12-09:40 曲名示例 / 原唱示例\n12:15-16:30 第二首示例 / 原唱";

function buildEditableSliceRows(raw: string): EditableSliceRow[] {
  return parseStreamTimestamps(raw).map((item) => ({
    ...item,
    startText: item.startLabel,
    endText: item.endLabel,
  }));
}

export const CrawlerPage: React.FC = () => {
  const { api } = useAdminAuth();
  const { notify } = useToast();
  const desktop = isTauriDesktop();

  const [toolCfg, setToolCfg] = useState<LocalToolConfig>(loadToolConfig);
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const [installingTools, setInstallingTools] = useState(false);
  const [installDetail, setInstallDetail] = useState<string | null>(null);
  const [installPct, setInstallPct] = useState(0);
  const [tab, setTab] = useState<"single" | "slice">("single");

  const [singleUrl, setSingleUrl] = useState("");
  const [singleTitle, setSingleTitle] = useState("");
  const [singleOriginalArtist, setSingleOriginalArtist] = useState("");
  const [singleReleaseDate, setSingleReleaseDate] = useState("");
  const [singleCategory, setSingleCategory] = useState<TrackCategory>("cover");
  const [publishNow, setPublishNow] = useState(true);
  const [localAudioFile, setLocalAudioFile] = useState<File | null>(null);
  const [localCoverFile, setLocalCoverFile] = useState<File | null>(null);

  const [streamUrl, setStreamUrl] = useState("");
  const [autoCreateLiveAlbum, setAutoCreateLiveAlbum] = useState(true);
  const [liveAlbumTitleOverride, setLiveAlbumTitleOverride] = useState("");
  const [liveReleaseDateOverride, setLiveReleaseDateOverride] = useState("");
  const [slicePublishNow, setSlicePublishNow] = useState(false);
  const [timestampsRaw, setTimestampsRaw] = useState(DEFAULT_SLICE_EXAMPLE);
  const [sliceRows, setSliceRows] = useState<EditableSliceRow[]>(() =>
    buildEditableSliceRows(DEFAULT_SLICE_EXAMPLE)
  );
  const [checkpoint, setCheckpoint] = useState<CrawlerCheckpoint | null>(() => loadCrawlerCheckpoint());
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [pipeline, setPipeline] = useState<CrawlerPipelineState>(createIdlePipeline);

  const handleTimestampsTextChange = (nextRaw: string) => {
    setTimestampsRaw(nextRaw);
    setSliceRows(buildEditableSliceRows(nextRaw));
  };

  const handleChangeSliceRow = (id: string, patch: Partial<EditableSliceRow>) => {
    setSliceRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const handleDeleteSliceRow = (id: string) => {
    setSliceRows((prev) => prev.filter((row) => row.id !== id));
  };

  const handleAddSliceRow = () => {
    setSliceRows((prev) => [
      ...prev,
      {
        id: `slice-manual-${Date.now()}-${prev.length}`,
        startSec: 0,
        endSec: null,
        startLabel: "00:00",
        endLabel: "",
        startText: "00:00",
        endText: "",
        endAutoInferred: false,
        title: "",
        originalArtist: "",
      },
    ]);
  };
  const appendLog = (line: string) =>
    setLogs((prev) => [...prev.slice(-80), `[${new Date().toLocaleTimeString()}] ${line}`]);
  const setStep = (key: CrawlerStepKey, patch: Partial<CrawlerStepState>) =>
    setPipeline((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const startRustProgressPolling = () => {
    let seenLogs = 0;
    const timer = window.setInterval(() => {
      void getCrawlerProgress()
        .then((snap) => {
          if (!snap) return;
          if (snap.logs.length > seenLogs) {
            snap.logs.slice(seenLogs).forEach(appendLog);
            seenLogs = snap.logs.length;
          }
          if (snap.stage === "download") {
            setStep("download", {
              status: snap.percent >= 100 ? "done" : "running",
              percent: snap.percent,
              detail: snap.detail || "正在下载...",
            });
          } else if (snap.stage === "transcode") {
            setStep("download", { status: "done", percent: 100, detail: "下载完成" });
            setStep("transcode", {
              status: snap.percent >= 100 ? "done" : "running",
              percent: snap.percent,
              detail: snap.detail || "正在转码...",
            });
          }
        })
        .catch(() => undefined);
    }, 250);
    return () => window.clearInterval(timer);
  };

  const handleSaveAndCheckTools = async () => {
    saveToolConfig(toolCfg);
    appendLog("已保存本地工具路径配置，开始检测 yt-dlp / ffmpeg / JS 运行时...");
    try {
      const res = await detectManagedToolsAdmin(toolCfg);
      const nextCfg = {
        ...toolCfg,
        ytDlpPath: res.yt_dlp_ok ? res.yt_dlp_path : toolCfg.ytDlpPath,
        ffmpegPath: res.ffmpeg_ok ? res.ffmpeg_path : toolCfg.ffmpegPath,
      };
      setToolCfg(nextCfg);
      saveToolConfig(nextCfg);
      const summary = `yt-dlp: ${res.yt_dlp_ok ? res.yt_dlp_version : "未就绪"} | ffmpeg: ${
        res.ffmpeg_ok ? "已就绪" : "未就绪"
      } | JS 运行时: ${res.js_runtime_ok ? `${res.js_runtime_kind} ${res.js_runtime_version}` : "未就绪"}`;
      setToolStatus(summary);
      appendLog(summary);
      notify(
        res.yt_dlp_ok && res.ffmpeg_ok && res.js_runtime_ok
          ? "本地采集工具与 JS 运行时全部就绪"
          : "存在未就绪依赖，可点击「一键自动安装缺失依赖」",
        "info"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "检测失败";
      setToolStatus(msg);
      appendLog(msg);
      notify(msg, "error");
    }
  };

  const handleInstallMissingTools = async () => {
    if (!desktop || installingTools) return;
    saveToolConfig(toolCfg);
    setInstallingTools(true);
    setInstallPct(0);
    setInstallDetail("正在检查共享工具目录缺失项...");
    const timer = window.setInterval(() => {
      void getToolInstallProgressAdmin()
        .then((snap) => {
          if (!snap) return;
          setInstallPct(snap.percent);
          setInstallDetail(snap.detail);
        })
        .catch(() => undefined);
    }, 250);
    try {
      const res = await installManagedToolsAdmin(toolCfg, false);
      const nextCfg = {
        ...toolCfg,
        ytDlpPath: res.yt_dlp_ok ? res.yt_dlp_path : toolCfg.ytDlpPath,
        ffmpegPath: res.ffmpeg_ok ? res.ffmpeg_path : toolCfg.ffmpegPath,
      };
      setToolCfg(nextCfg);
      saveToolConfig(nextCfg);
      const summary = `共享目录 (${res.tools_dir}) 已就绪 · yt-dlp ${res.yt_dlp_version} | JS: ${res.js_runtime_kind}`;
      setToolStatus(summary);
      appendLog(summary);
      notify("共享采集依赖已自动安装并填充路径（用户端与管理员端共用）", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "自动安装失败";
      appendLog(msg);
      notify(msg, "error");
    } finally {
      window.clearInterval(timer);
      setInstallingTools(false);
    }
  };

  const handleResumeCheckpoint = async () => {
    if (!checkpoint || busy) return;
    setBusy(true);
    setPipeline({
      download: { status: "skipped", percent: 100, detail: "断点复用本地文件" },
      transcode: { status: "skipped", percent: 100, detail: "断点跳过转码" },
      create: { status: "running", percent: 10, detail: "恢复断点上传..." },
      upload: { status: "idle", percent: 0, detail: "等待续传" },
    });
    appendLog(`从本地断点恢复任务：${summarizeCheckpoint(checkpoint)}`);
    try {
      const hooks = { api, appendLog, setStep, onCheckpointUpdated: setCheckpoint };
      if (checkpoint.kind === "single") {
        const res = await runSingleUploadWithCheckpoint(checkpoint, hooks);
        appendLog(`断点续传完成！「${res.title}」已入库`);
        notify(`「${res.title}」断点续传成功`, "success");
      } else {
        const res = await runBatchSliceUploadWithCheckpoint(checkpoint, hooks);
        appendLog(
          `断点续传完成！共 ${res.count} 首切片已入库${res.albumTitle ? `（已归入歌回专辑「${res.albumTitle}」）` : ""}`
        );
        notify(`歌回切片断点续传完成（${res.count} 首）`, "success");
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : typeof err === "string" ? err : "断点续传失败";
      setStep("upload", { status: "error", detail: msg.slice(0, 48) });
      appendLog(`断点续传中断: ${msg}（进度已保留，可稍后再次点击继续）`);
      notify(msg.slice(0, 140), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDiscardCheckpoint = () => {
    clearCrawlerCheckpoint();
    setCheckpoint(null);
    appendLog("已手动清除未完成的本地上传断点记录");
    notify("已清除本地断点", "info");
  };

  const handleSingleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setPipeline(createIdlePipeline());
    let currentStep: CrawlerStepKey = "download";
    try {
      let title = singleTitle.trim();
      let releaseDate = singleReleaseDate.trim() || null;
      let durationSec = 0;
      let audioPath = "";
      let coverPath: string | null = null;

      if (!localAudioFile && singleUrl.trim()) {
        saveToolConfig(toolCfg);
        setStep("download", { status: "running", percent: 0, detail: "准备启动 yt-dlp..." });
        appendLog(`正在本机后台线程调用 yt-dlp + ffmpeg 采集并转码 M4A 192kbps: ${singleUrl.trim()}`);
        const stopPoll = startRustProgressPolling();
        try {
          const crawled = await crawlSingleTrackLocal(toolCfg, singleUrl.trim());
          setStep("download", { status: "done", percent: 100, detail: "音轨与封面下载完成" });
          setStep("transcode", { status: "done", percent: 100, detail: "M4A 192kbps 转码完成" });
          title = title || crawled.title;
          releaseDate = releaseDate || crawled.release_date;
          durationSec = crawled.duration_sec;
          audioPath = crawled.audio_path;
          coverPath = crawled.cover_path;
          if (crawled.release_date) {
            appendLog(`自动提取视频发布日期：${crawled.release_date}`);
          }
        } finally {
          stopPoll();
        }
      } else {
        setStep("download", { status: "skipped", percent: 100, detail: "使用本地音频文件" });
        setStep("transcode", { status: "skipped", percent: 100, detail: "本地直传免转码" });
      }

      if (!audioPath && !localAudioFile) {
        throw new Error("请填写 YouTube/B站链接（桌面端采集）或直接选择本地音频文件");
      }

      currentStep = "upload";
      title = title || (localAudioFile ? localAudioFile.name.replace(/\.[^.]+$/, "") : "Untitled");
      const singleCp: SingleCrawlCheckpoint = {
        kind: "single",
        createdAt: new Date().toISOString(),
        title,
        originalArtist: singleOriginalArtist.trim(),
        category: singleCategory,
        releaseDate,
        publishNow,
        durationSec,
        sourceUrl: singleUrl.trim() || null,
        audioPath,
        coverPath,
        trackId: null,
        audioUploaded: false,
        coverUploaded: !coverPath && !localCoverFile,
      };
      await runSingleUploadWithCheckpoint(
        singleCp,
        { api, appendLog, setStep, onCheckpointUpdated: setCheckpoint },
        { audioFile: localAudioFile, coverFile: localCoverFile }
      );

      appendLog(
        `导入完成！「${title}」已入库（${publishNow ? "已上架" : "草稿"}${releaseDate ? ` · 发布日 ${releaseDate}` : ""}）`
      );
      notify(`「${title}」导入并上传成功`, "success");
      setSingleUrl("");
      setSingleTitle("");
      setSingleReleaseDate("");
      setLocalAudioFile(null);
      setLocalCoverFile(null);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "采集上传失败";
      setStep(currentStep, { status: "error", detail: msg.slice(0, 48) });
      appendLog(`错误: ${msg}`);
      notify(msg.slice(0, 140), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleBatchSlice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!streamUrl.trim() || sliceRows.length === 0) {
      notify("请填写歌回 URL 并至少保留 1 条有效切片分段", "error");
      return;
    }
    const validatedSlices: {
      start_sec: number;
      end_sec: number | null;
      title: string;
      original_artist: string;
    }[] = [];
    for (let i = 0; i < sliceRows.length; i += 1) {
      const row = sliceRows[i];
      const check = validateSliceRow(row);
      if (check.error || check.startSec === null) {
        notify(`第 ${i + 1} 行切片有误：${check.error ?? "时间格式无效"}`, "error");
        return;
      }
      validatedSlices.push({
        start_sec: check.startSec,
        end_sec: check.endSec,
        title: row.title.trim(),
        original_artist: row.originalArtist.trim(),
      });
    }
    setBusy(true);
    setPipeline(createIdlePipeline());
    let currentStep: CrawlerStepKey = "download";
    try {
      saveToolConfig(toolCfg);
      setStep("download", { status: "running", percent: 0, detail: "正在下载歌回完整音轨..." });
      appendLog(`开始本地后台线程歌回批量切片（共 ${validatedSlices.length} 段，本版不做歌词处理）...`);
      const stopPoll = startRustProgressPolling();
      let res;
      try {
        res = await sliceStreamTracksLocal(toolCfg, streamUrl.trim(), validatedSlices);
      } finally {
        stopPoll();
      }
      setStep("download", { status: "done", percent: 100, detail: "歌回音轨下载完成" });
      setStep("transcode", { status: "done", percent: 100, detail: `共完成 ${res.items.length} 段切片` });
      if (res.release_date) {
        appendLog(`自动提取歌回视频标题「${res.stream_title}」与发布日期 ${res.release_date}`);
      } else {
        appendLog(`自动提取歌回视频标题「${res.stream_title}」`);
      }

      currentStep = "upload";
      const batchCp: BatchSliceCheckpoint = {
        kind: "slice",
        createdAt: new Date().toISOString(),
        streamUrl: streamUrl.trim(),
        streamTitle: res.stream_title,
        releaseDate: liveReleaseDateOverride.trim() || res.release_date,
        publishNow: slicePublishNow,
        autoCreateAlbum: autoCreateLiveAlbum,
        albumTitle: liveAlbumTitleOverride.trim() || res.stream_title,
        albumId: null,
        albumCoverUploaded: false,
        coverPath: res.cover_path,
        items: res.items.map((item, idx) => ({
          index: idx,
          title: item.title,
          originalArtist: item.original_artist,
          durationSec: item.duration_sec,
          audioPath: item.audio_path,
          trackId: null,
          audioUploaded: false,
          coverUploaded: !res.cover_path,
        })),
      };
      const done = await runBatchSliceUploadWithCheckpoint(batchCp, {
        api,
        appendLog,
        setStep,
        onCheckpointUpdated: setCheckpoint,
      });
      appendLog(
        `批量切片完成！共上传 ${done.count} 首（${slicePublishNow ? "已直接上架" : "草稿"}）${
          done.albumTitle ? `，并已归入歌回专辑「${done.albumTitle}」` : ""
        }`
      );
      notify(`歌回切片批量上传完成（${done.count} 首）`, "success");
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "歌回切片失败";
      setStep(currentStep, { status: "error", detail: msg.slice(0, 48) });
      appendLog(`错误: ${msg}（本地切片文件与上传断点已保存，可直接点击上方「从断点继续上传」）`);
      notify(msg.slice(0, 140), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 pb-6 text-xs">
      <div>
        <h1 className="text-xl font-semibold text-[var(--text-primary)]">本地采集与切片工作台</h1>
        <p className="text-[var(--text-secondary)]">
          在管理员本机执行 yt-dlp + ffmpeg（M4A 192kbps + loudnorm）后直传阿里云 2C2G 服务器
          {!desktop ? " · 当前为浏览器预览，URL 自动爬取需在 Tauri 桌面 .exe 运行（本地文件上传可直接测试）" : ""}
        </p>
      </div>

      {checkpoint && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--accent-honey)]/50 bg-[var(--accent-honey-soft)] px-4 py-3">
          <div className="space-y-0.5">
            <p className="font-semibold text-[var(--accent-honey)]">
              检测到未完成的本地采集上传断点（不会重复建歌）
            </p>
            <p className="text-[11px] text-[var(--text-primary)]">
              {summarizeCheckpoint(checkpoint)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResumeCheckpoint()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3.5 py-1.5 font-semibold text-[#0b1020] disabled:opacity-50"
            >
              <RotateCcw size={13} /> 从断点继续上传
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleDiscardCheckpoint}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-[var(--text-secondary)] hover:text-[var(--status-danger)] disabled:opacity-50"
            >
              <Trash2 size={12} /> 清除断点
            </button>
          </div>
        </section>
      )}

      <section className="hs-glass space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
            <Wrench size={14} className="text-[var(--accent-honey)]" /> 本机工具环境配置（零 Python · 与用户端共享工具目录）
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!desktop || installingTools}
              onClick={() => void handleInstallMissingTools()}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-honey)] px-3 py-1 font-semibold text-[#0b1020] disabled:opacity-45"
            >
              <Download size={12} /> {installingTools ? `安装中 ${installPct}%` : "一键自动安装缺失依赖"}
            </button>
            <button
              type="button"
              onClick={() => void handleSaveAndCheckTools()}
              className="rounded-xl border border-[var(--border-strong)] px-3 py-1 hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
            >
              保存并检测环境
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          <input
            value={toolCfg.ytDlpPath}
            onChange={(e) => setToolCfg({ ...toolCfg, ytDlpPath: e.target.value })}
            placeholder="yt-dlp.exe 绝对路径（留空将自动使用共享工具目录）"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <input
            value={toolCfg.ffmpegPath}
            onChange={(e) => setToolCfg({ ...toolCfg, ffmpegPath: e.target.value })}
            placeholder="ffmpeg.exe 绝对路径（留空将自动使用共享工具目录）"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <input
            value={toolCfg.proxyUrl}
            onChange={(e) => setToolCfg({ ...toolCfg, proxyUrl: e.target.value })}
            placeholder="可选代理地址，如 http://127.0.0.1:7890"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <input
            value={toolCfg.githubMirror}
            onChange={(e) => setToolCfg({ ...toolCfg, githubMirror: e.target.value })}
            placeholder="可选 GitHub 加速镜像前缀（一键安装工具用，如 https://gh-proxy.com/）"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <input
            value={toolCfg.cookiesPath}
            onChange={(e) => setToolCfg({ ...toolCfg, cookiesPath: e.target.value })}
            placeholder="可选 cookies.txt 绝对路径（应对 YouTube 风控）"
            className="md:col-span-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
        </div>
        {installingTools && installDetail && (
          <div className="space-y-1 rounded-xl bg-black/25 p-2.5 text-[11px]">
            <div className="flex items-center justify-between">
              <span>{installDetail}</span>
              <span className="tabular-nums font-semibold text-[var(--accent-honey)]">{installPct}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-[var(--accent-honey)] transition-all" style={{ width: `${installPct}%` }} />
            </div>
          </div>
        )}
        {toolStatus && (
          <p className="flex items-center gap-1.5 text-[11px] text-[var(--status-success)]">
            <CheckCircle2 size={13} /> {toolStatus}
          </p>
        )}
      </section>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab("single")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold ${
            tab === "single"
              ? "bg-[var(--accent-honey)] text-[#0b1020]"
              : "bg-[var(--bg-surface)] text-[var(--text-secondary)]"
          }`}
        >
          <Youtube size={14} /> 单曲采集 / 本地音频上传
        </button>
        <button
          type="button"
          onClick={() => setTab("slice")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold ${
            tab === "slice"
              ? "bg-[var(--accent-honey)] text-[#0b1020]"
              : "bg-[var(--bg-surface)] text-[var(--text-secondary)]"
          }`}
        >
          <Scissors size={14} /> 歌回批量切片（可选 · 免歌词）
        </button>
      </div>

      {tab === "single" ? (
        <form onSubmit={handleSingleImport} className="hs-glass space-y-3.5 rounded-2xl p-5">
          <input
            value={singleUrl}
            onChange={(e) => setSingleUrl(e.target.value)}
            placeholder="粘贴 YouTube / B站单曲视频 URL（桌面版将自动本地 yt-dlp 下载并转码 M4A 192k）"
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none focus:border-[var(--accent-honey)]"
          />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            <input
              value={singleTitle}
              onChange={(e) => setSingleTitle(e.target.value)}
              placeholder="曲名（留空自动取视频标题）"
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
            />
            <input
              value={singleOriginalArtist}
              onChange={(e) => setSingleOriginalArtist(e.target.value)}
              placeholder="原唱艺人（翻唱推荐填写）"
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
            />
            <select
              value={singleCategory}
              onChange={(e) => setSingleCategory(e.target.value as TrackCategory)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
            >
              <option value="original">原创 Original（启用歌词系统）</option>
              <option value="cover">翻唱 Cover（启用歌词系统）</option>
              <option value="live">现场 / 歌回 Live（免歌词）</option>
              <option value="collab">合作 Collab</option>
            </select>
            <input
              type="date"
              value={singleReleaseDate}
              onChange={(e) => setSingleReleaseDate(e.target.value)}
              title="独立发布日期（留空自动提取视频发布日期，不跟随专辑）"
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
            />
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            发布日期留空时，URL 采集将自动从视频元数据提取发布日；单曲发布时间保持独立，不跟随专辑日期。
          </p>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] p-3 hover:border-[var(--accent-honey)]">
              <CloudUpload size={15} className="text-[var(--accent-honey)]" />
              <span>{localAudioFile ? localAudioFile.name : "或直接选择本地音频直传云端"}</span>
              <input
                type="file"
                accept=".m4a,.mp3,.opus,.ogg,.flac,.wav"
                className="hidden"
                onChange={(e) => setLocalAudioFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] p-3 hover:border-[var(--accent-star)]">
              <CloudUpload size={15} className="text-[var(--accent-star)]" />
              <span>{localCoverFile ? localCoverFile.name : "可选：上传自定义封面图"}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => setLocalCoverFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={publishNow}
                onChange={(e) => setPublishNow(e.target.checked)}
                className="accent-[var(--accent-honey)]"
              />
              上传完成后直接上架（取消则存为草稿）
            </label>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[var(--accent-honey)] px-5 py-2 font-semibold text-[#0b1020] disabled:opacity-50"
            >
              {busy ? "处理上传中..." : "开始采集并上传云端"}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleBatchSlice} className="hs-glass space-y-3.5 rounded-2xl p-5">
          <div className="rounded-xl border border-[var(--accent-star)]/40 bg-[var(--accent-star-soft)] px-3 py-2 text-[11px] text-[var(--text-primary)]">
            说明：歌回切片为可选音频采集能力，入库标记为 <code className="text-[var(--accent-honey)]">live / stream_cut</code>，本版不对其进行歌词匹配与时间轴处理。
          </div>
          <input
            value={streamUrl}
            onChange={(e) => setStreamUrl(e.target.value)}
            placeholder="粘贴歌回长视频 URL（自动提取视频标题、发布日期与封面）"
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 p-3">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={autoCreateLiveAlbum}
                onChange={(e) => setAutoCreateLiveAlbum(e.target.checked)}
                className="accent-[var(--accent-honey)]"
              />
              <Disc3 size={14} className="text-[var(--accent-honey)]" />
              自动以歌回标题和封面创建歌回专辑，并将全部切片按序归集（切片发布日期统一跟随专辑）
            </label>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              <input
                value={liveAlbumTitleOverride}
                disabled={!autoCreateLiveAlbum}
                onChange={(e) => setLiveAlbumTitleOverride(e.target.value)}
                placeholder="歌回专辑名（留空则自动采用视频完整标题）"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 py-1.5 outline-none disabled:opacity-45"
              />
              <input
                type="date"
                value={liveReleaseDateOverride}
                onChange={(e) => setLiveReleaseDateOverride(e.target.value)}
                title="歌回发布日期（留空则自动取视频发布日期，歌回专辑与切片同步采用）"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 py-1.5 outline-none"
              />
            </div>
          </div>
          <textarea
            rows={4}
            value={timestampsRaw}
            onChange={(e) => handleTimestampsTextChange(e.target.value)}
            placeholder={"每行推荐起止区间：mm:ss-mm:ss 曲名 / 原唱（亦支持 hh:mm:ss-hh:mm:ss 或单时间戳）"}
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 font-mono outline-none focus:border-[var(--accent-honey)]"
          />
          <SlicePreviewTable
            rows={sliceRows}
            disabled={busy}
            onChangeRow={handleChangeSliceRow}
            onDeleteRow={handleDeleteSliceRow}
            onAddRow={handleAddSliceRow}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={slicePublishNow}
                onChange={(e) => setSlicePublishNow(e.target.checked)}
                className="accent-[var(--accent-honey)]"
              />
              上传完成后直接上架（取消则存为草稿；纯草稿专辑在用户端自动隐藏，共 {sliceRows.length} 段）
            </label>
            <button
              type="submit"
              disabled={busy || sliceRows.length === 0}
              className="rounded-xl bg-[var(--accent-honey)] px-5 py-2 font-semibold text-[#0b1020] disabled:opacity-50"
            >
              {busy ? "批量切片中..." : "开始本地批量切片上传"}
            </button>
          </div>
        </form>
      )}

      <section className="hs-glass rounded-2xl p-4">
        <p className="mb-2 flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
          <Terminal size={14} className="text-[var(--accent-star)]" /> 实时任务进度与日志
        </p>
        <CrawlerProgressPanel pipeline={pipeline} />
        <div className="max-h-44 overflow-y-auto rounded-xl bg-black/40 p-3 font-mono text-[11px] text-[#c7d2fe]">
          {logs.length === 0 ? "等待采集或上传任务..." : logs.map((line, i) => <div key={i}>{line}</div>)}
        </div>
      </section>
    </div>
  );
};
