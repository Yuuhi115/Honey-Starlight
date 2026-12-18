import React, { useState } from "react";
import {
  parseStreamTimestamps,
  type TrackCategory,
  type TrackSummary,
} from "@honey-starlight/shared";
import { CheckCircle2, CloudUpload, Scissors, Terminal, Wrench, Youtube } from "lucide-react";
import {
  checkLocalTools,
  crawlSingleTrackLocal,
  getCrawlerProgress,
  isTauriDesktop,
  loadToolConfig,
  readLocalFileAsBlob,
  saveToolConfig,
  sliceStreamTracksLocal,
  type LocalToolConfig,
} from "../lib/adminDesktop";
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
  const [tab, setTab] = useState<"single" | "slice">("single");

  const [singleUrl, setSingleUrl] = useState("");
  const [singleTitle, setSingleTitle] = useState("");
  const [singleOriginalArtist, setSingleOriginalArtist] = useState("");
  const [singleCategory, setSingleCategory] = useState<TrackCategory>("cover");
  const [publishNow, setPublishNow] = useState(true);
  const [localAudioFile, setLocalAudioFile] = useState<File | null>(null);
  const [localCoverFile, setLocalCoverFile] = useState<File | null>(null);

  const [streamUrl, setStreamUrl] = useState("");
  const [timestampsRaw, setTimestampsRaw] = useState(DEFAULT_SLICE_EXAMPLE);
  const [sliceRows, setSliceRows] = useState<EditableSliceRow[]>(() =>
    buildEditableSliceRows(DEFAULT_SLICE_EXAMPLE)
  );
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
    appendLog("已保存本地工具路径配置，开始检测 yt-dlp 与 ffmpeg...");
    try {
      const res = await checkLocalTools(toolCfg);
      const summary = `yt-dlp: ${res.yt_dlp_ok ? res.yt_dlp_version : "未就绪"} | ffmpeg: ${
        res.ffmpeg_ok ? res.ffmpeg_version : "未就绪"
      }`;
      setToolStatus(summary);
      appendLog(summary);
      notify(res.yt_dlp_ok && res.ffmpeg_ok ? "本地采集工具检测全部通过" : "请检查工具路径", "info");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "检测失败";
      setToolStatus(msg);
      appendLog(msg);
      notify(msg, "error");
    }
  };

  const handleSingleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setPipeline(createIdlePipeline());
    let currentStep: CrawlerStepKey = "download";
    try {
      let audioToUpload = localAudioFile;
      let coverToUpload = localCoverFile;
      let title = singleTitle.trim();
      let durationSec = 0;

      if (!audioToUpload && singleUrl.trim()) {
        saveToolConfig(toolCfg);
        setStep("download", { status: "running", percent: 0, detail: "准备启动 yt-dlp..." });
        appendLog(`正在本机后台线程调用 yt-dlp + ffmpeg 采集并转码 M4A 192kbps: ${singleUrl.trim()}`);
        const stopPoll = startRustProgressPolling();
        try {
          const crawled = await crawlSingleTrackLocal(toolCfg, singleUrl.trim());
          setStep("download", { status: "done", percent: 100, detail: "音轨与封面下载完成" });
          setStep("transcode", { status: "done", percent: 100, detail: "M4A 192kbps 转码完成" });
          title = title || crawled.title;
          durationSec = crawled.duration_sec;
          audioToUpload = await readLocalFileAsBlob(crawled.audio_path, "audio/mp4");
          if (crawled.cover_path) {
            coverToUpload = await readLocalFileAsBlob(crawled.cover_path, "image/jpeg");
          }
        } finally {
          stopPoll();
        }
      } else {
        setStep("download", { status: "skipped", percent: 100, detail: "使用本地音频文件" });
        setStep("transcode", { status: "skipped", percent: 100, detail: "本地直传免转码" });
      }

      if (!audioToUpload) {
        throw new Error("请填写 YouTube/B站链接（桌面端采集）或直接选择本地音频文件");
      }

      const maxAudioBytes = 500 * 1024 * 1024;
      const audioSizeMb = (audioToUpload.size / (1024 * 1024)).toFixed(1);
      if (audioToUpload.size > maxAudioBytes) {
        throw new Error(
          `音频体积 ${audioSizeMb} MB 超过单文件 500 MB 上限，建议改用「歌回批量切片」按单曲拆分上传`
        );
      }

      currentStep = "create";
      title = title || audioToUpload.name.replace(/\.[^.]+$/, "");
      setStep("create", { status: "running", percent: 45, detail: `创建「${title}」...` });
      appendLog(`正在云端创建曲目记录「${title}」...`);
      const created = await api.post<TrackSummary>("/api/v1/admin/tracks", {
        title,
        artist: "HACHI",
        category: singleCategory,
        release_type:
          singleCategory === "cover"
            ? "cover"
            : singleCategory === "live"
              ? "live"
              : "single",
        vocal: "solo",
        original_artist: singleOriginalArtist.trim() || null,
        duration_sec: Math.round(durationSec),
        status: publishNow ? "published" : "draft",
        source_url: singleUrl.trim() || null,
      });
      setStep("create", { status: "done", percent: 100, detail: "曲目记录已创建" });

      currentStep = "upload";
      setStep("upload", { status: "running", percent: 0, detail: `准备上传（${audioSizeMb} MB）...` });
      appendLog(`正在上传转码后的音频到阿里云后端（${audioSizeMb} MB）...`);
      const audioFd = new FormData();
      audioFd.append("file", audioToUpload);
      if (durationSec > 0) audioFd.append("duration_sec", String(Math.round(durationSec)));
      try {
        await api.uploadWithProgress(
          `/api/v1/admin/tracks/${created.id}/audio`,
          audioFd,
          (loaded, total, pct) => {
            const loadedMb = (loaded / (1024 * 1024)).toFixed(1);
            const totalMb = (total / (1024 * 1024)).toFixed(1);
            setStep("upload", {
              status: "running",
              percent: Math.min(pct, coverToUpload ? 95 : 100),
              detail: `${loadedMb} / ${totalMb} MB`,
            });
          }
        );
      } catch (uploadErr) {
        await api.delete(`/api/v1/admin/tracks/${created.id}`).catch(() => undefined);
        appendLog("音频上传失败，已自动清理未绑定音频的空曲目记录");
        throw uploadErr;
      }

      if (coverToUpload) {
        setStep("upload", { status: "running", percent: 96, detail: "正在上传封面图..." });
        appendLog("正在上传封面并生成缩略图/高清图...");
        const coverFd = new FormData();
        coverFd.append("file", coverToUpload);
        await api.post(`/api/v1/admin/tracks/${created.id}/cover`, coverFd);
      }
      setStep("upload", { status: "done", percent: 100, detail: `已上传 ${audioSizeMb} MB` });

      appendLog(`导入完成！「${title}」已入库（${publishNow ? "已上架" : "草稿"}）`);
      notify(`「${title}」导入并上传成功`, "success");
      setSingleUrl("");
      setSingleTitle("");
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
      const coverBlob = res.cover_path
        ? await readLocalFileAsBlob(res.cover_path, "image/jpeg")
        : null;

      const totalItems = Math.max(1, res.items.length);
      for (let i = 0; i < res.items.length; i++) {
        const item = res.items[i];
        currentStep = "create";
        setStep("create", {
          status: "running",
          percent: Math.round(((i + 0.5) / totalItems) * 100),
          detail: `创建 ${i + 1}/${res.items.length}「${item.title}」`,
        });
        appendLog(`上传切片「${item.title}」(${i + 1}/${res.items.length})...`);
        const created = await api.post<TrackSummary>("/api/v1/admin/tracks", {
          title: item.title,
          artist: "HACHI",
          category: "live",
          release_type: "stream_cut",
          vocal: "solo",
          original_artist: item.original_artist || null,
          duration_sec: Math.round(item.duration_sec),
          status: "draft",
          source_url: streamUrl.trim(),
          notes: "歌回切片音频（v1 免歌词处理）",
        });

        currentStep = "upload";
        const audioBlob = await readLocalFileAsBlob(item.audio_path, "audio/mp4");
        const fd = new FormData();
        fd.append("file", audioBlob);
        fd.append("duration_sec", String(Math.round(item.duration_sec)));
        try {
          await api.uploadWithProgress(`/api/v1/admin/tracks/${created.id}/audio`, fd, (_l, _t, pct) => {
            const batchPct = Math.round(((i + pct / 100) / totalItems) * 100);
            setStep("upload", {
              status: "running",
              percent: batchPct,
              detail: `切片 ${i + 1}/${res.items.length} · ${pct}%`,
            });
          });
        } catch (uploadErr) {
          await api.delete(`/api/v1/admin/tracks/${created.id}`).catch(() => undefined);
          appendLog(`切片「${item.title}」音频上传失败，已自动清理空曲目记录`);
          throw uploadErr;
        }
        if (coverBlob) {
          const cfd = new FormData();
          cfd.append("file", coverBlob);
          await api.post(`/api/v1/admin/tracks/${created.id}/cover`, cfd);
        }
      }
      setStep("create", { status: "done", percent: 100, detail: `已创建 ${res.items.length} 首草稿` });
      setStep("upload", { status: "done", percent: 100, detail: `全部 ${res.items.length} 段已上传` });
      appendLog(`批量切片完成，共上传 ${res.items.length} 首草稿曲目`);
      notify(`歌回切片批量上传完成（${res.items.length} 首）`, "success");
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "歌回切片失败";
      setStep(currentStep, { status: "error", detail: msg.slice(0, 48) });
      appendLog(`错误: ${msg}`);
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

      <section className="hs-glass space-y-3 rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
            <Wrench size={14} className="text-[var(--accent-honey)]" /> 本机工具环境配置
          </span>
          <button
            type="button"
            onClick={() => void handleSaveAndCheckTools()}
            className="rounded-xl border border-[var(--border-strong)] px-3 py-1 hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
          >
            保存并检测环境
          </button>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          <input
            value={toolCfg.ytDlpPath}
            onChange={(e) => setToolCfg({ ...toolCfg, ytDlpPath: e.target.value })}
            placeholder="yt-dlp.exe 绝对路径"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <input
            value={toolCfg.ffmpegPath}
            onChange={(e) => setToolCfg({ ...toolCfg, ffmpegPath: e.target.value })}
            placeholder="ffmpeg.exe 绝对路径"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <input
            value={toolCfg.proxyUrl}
            onChange={(e) => setToolCfg({ ...toolCfg, proxyUrl: e.target.value })}
            placeholder="可选代理地址，如 http://127.0.0.1:7890"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
          <input
            value={toolCfg.cookiesPath}
            onChange={(e) => setToolCfg({ ...toolCfg, cookiesPath: e.target.value })}
            placeholder="可选 cookies.txt 绝对路径（应对 YouTube 风控）"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
        </div>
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
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <input
              value={singleTitle}
              onChange={(e) => setSingleTitle(e.target.value)}
              placeholder="曲名（留空则自动取视频标题或文件名）"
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
          </div>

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
            placeholder="粘贴歌回长视频 URL"
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
          />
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
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">
              当前共 {sliceRows.length} 段待切片（上传后默认存为草稿，便于逐首复核上架）
            </span>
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
