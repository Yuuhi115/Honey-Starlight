import React, { useEffect, useMemo, useState } from "react";
import type { SliceQualityMode } from "@honey-starlight/shared";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Cookie,
  FolderHeart,
  Globe,
  Link2,
  Music,
  Plus,
  Scissors,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { BilibiliFavoritesPanel } from "../components/BilibiliFavoritesPanel";
import { BilibiliMultiPSheet } from "../components/BilibiliMultiPSheet";
import { BilibiliSearchPanel } from "../components/BilibiliSearchPanel";
import { CrawlerSettingsSheet } from "../components/CrawlerSettingsSheet";
import { registerBackHandler } from "../lib/backHandler";
import {
  biliGetAccount,
  biliLogout,
  biliOpenLogin,
  crawlerStartBatch,
  extractBvidFromUrl,
  extractMediaUrlFromShareText,
  type BatchCrawlItemInput,
  type BiliAccountStatus,
  type BiliVideoItem,
} from "../lib/bilibiliBridge";
import {
  cookiesGetStatus,
  crawlerCancel,
  crawlerGetStatus,
  crawlerProbeUrl,
  crawlerReset,
  crawlerStartSingle,
  crawlerStartSlice,
  crawlerUpdateYtDlp,
  loadCrawlerSettings,
  saveCrawlerSettings,
  type CookiesStatus,
  type CrawlerSettings,
  type CrawlerStatus,
} from "../lib/crawlerBridge";
import { isTauriMobile } from "../lib/mobileBridge";
import {
  formatSecToTime,
  parseSliceTimelineText,
  parseTimeToSec,
  type EditableSliceRow,
} from "../lib/sliceParser";
import { useLocalLibrary } from "../state/LocalLibraryContext";
import { useToast } from "../state/ToastContext";

interface CrawlStudioPageProps {
  onBack: () => void;
  onOpenLocalLibrary: () => void;
  incomingShareText?: string | null;
  onConsumeIncomingShare?: () => void;
}

type StudioTab = "link" | "bili_search" | "bili_fav";
type CrawlMode = "single" | "slice";
type WizardStep = 1 | 2 | 3;

const INGESTED_TASK_KEY = "hs_mobile_ingested_crawl_task_id";
let memoryIngestedTaskId: string | null = null;

function isTaskAlreadyIngested(taskId: string): boolean {
  if (memoryIngestedTaskId === taskId) return true;
  try {
    return sessionStorage.getItem(INGESTED_TASK_KEY) === taskId;
  } catch {
    return false;
  }
}

function markTaskIngested(taskId: string): void {
  memoryIngestedTaskId = taskId;
  try {
    sessionStorage.setItem(INGESTED_TASK_KEY, taskId);
  } catch {
    // ignore storage quota
  }
}

function clearIngestedTaskMark(): void {
  memoryIngestedTaskId = null;
  try {
    sessionStorage.removeItem(INGESTED_TASK_KEY);
  } catch {
    // ignore
  }
}

export const CrawlStudioPage: React.FC<CrawlStudioPageProps> = ({
  onBack,
  onOpenLocalLibrary,
  incomingShareText,
  onConsumeIncomingShare,
}) => {
  const { localRecords, ingestCrawledTracks } = useLocalLibrary();
  const { notify } = useToast();

  const [studioTab, setStudioTab] = useState<StudioTab>("link");
  const [biliAccount, setBiliAccount] = useState<BiliAccountStatus>({
    loggedIn: false,
    mid: 0,
    uname: "",
    face: "",
    vipStatus: 0,
  });
  const [multiPVideo, setMultiPVideo] = useState<BiliVideoItem | null>(null);

  const [settings, setSettings] = useState<CrawlerSettings>(loadCrawlerSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cookies, setCookies] = useState<CookiesStatus>({
    exists: false,
    lineCount: 0,
    hasLoginSession: false,
    updatedAt: 0,
  });

  const [step, setStep] = useState<WizardStep>(1);
  const [mode, setMode] = useState<CrawlMode>("single");
  const [url, setUrl] = useState("");
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [updatingKernel, setUpdatingKernel] = useState(false);
  const [probedDuration, setProbedDuration] = useState(0);
  const [qualityMode, setQualityMode] = useState<SliceQualityMode>(settings.defaultQuality);

  // Single track fields
  const [singleTitle, setSingleTitle] = useState("");
  const [singleArtist, setSingleArtist] = useState("HACHI");
  const [singleOriginalArtist, setSingleOriginalArtist] = useState("");
  const [singleAlbum, setSingleAlbum] = useState("");

  // Stream slicing fields
  const [timelineText, setTimelineText] = useState("");
  const [sliceRows, setSliceRows] = useState<EditableSliceRow[]>([]);
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [autoPlaylist, setAutoPlaylist] = useState(true);
  const [playlistName, setPlaylistName] = useState("");

  // Execution status
  const [status, setStatus] = useState<CrawlerStatus | null>(null);
  const [logsOpen, setLogsOpen] = useState(false);

  const collectedBvids = useMemo(() => {
    const set = new Set<string>();
    localRecords.forEach((rec) => {
      const bv = extractBvidFromUrl(rec.source_url);
      if (bv) set.add(bv);
    });
    return set;
  }, [localRecords]);

  // Handle incoming Android system share text (e.g. from Bilibili / YouTube "Share -> Honey & Starlight")
  useEffect(() => {
    if (!incomingShareText) return;
    const parsed = extractMediaUrlFromShareText(incomingShareText);
    if (parsed.url) {
      setStudioTab("link");
      setStep(1);
      setUrl(parsed.url);
      if (parsed.hintTitle && !singleTitle) {
        setSingleTitle(parsed.hintTitle);
      }
      notify("已接收分享链接，点击「解析链接并进入下一步」即可采集", "success");
    }
    onConsumeIncomingShare?.();
  }, [incomingShareText, notify, onConsumeIncomingShare, singleTitle]);

  // Load Bilibili account status once
  useEffect(() => {
    void biliGetAccount().then(setBiliAccount).catch(() => undefined);
  }, []);

  const handleBiliLogin = async () => {
    if (!isTauriMobile()) {
      notify("B 站登录仅在 Android 客户端中可用", "info");
      return;
    }
    try {
      const res = await biliOpenLogin();
      if (res.cancelled) return;
      setBiliAccount(res);
      if (res.loggedIn) {
        notify(`已登录 B 站账号：${res.uname}`, "success");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "B 站登录失败", "error");
    }
  };

  const handleBiliLogout = async () => {
    await biliLogout();
    setBiliAccount({ loggedIn: false, mid: 0, uname: "", face: "", vipStatus: 0 });
    notify("已退出 B 站账号并清除本机登录凭证", "info");
  };

  const handlePickBiliSingle = (pickedUrl: string, title: string, uploader: string) => {
    setStudioTab("link");
    setMode("single");
    setUrl(pickedUrl);
    setSingleTitle(title || "未命名单曲");
    setSingleArtist(uploader || "HACHI");
    setSingleOriginalArtist("");
    setSingleAlbum("");
    setStep(2);
  };

  const handlePickBiliSlice = (pickedUrl: string, title: string) => {
    setStudioTab("link");
    setMode("slice");
    setUrl(pickedUrl);
    setPlaylistName(title || "HACHI 歌回切片");
    setStep(2);
  };

  const handleStartBatchCrawl = async (payload: {
    items: BatchCrawlItemInput[];
    qualityMode: SliceQualityMode;
    playlistName: string | null;
  }) => {
    if (!isTauriMobile()) {
      notify("批量采集仅在 Android 客户端中可用", "info");
      return;
    }
    try {
      clearIngestedTaskMark();
      await crawlerReset();
      await crawlerStartBatch({
        qualityMode: payload.qualityMode,
        items: payload.items,
        playlistName: payload.playlistName,
        proxyUrl: settings.proxyUrl,
        useCookies: settings.useCookies,
        extractorArgs: settings.extractorArgs,
      });
      setStudioTab("link");
      setStep(3);
      setStatus(await crawlerGetStatus());
    } catch (err) {
      notify(err instanceof Error ? err.message : "启动批量采集失败", "error");
    }
  };

  // Back gesture inside step 2 returns cleanly to step 1
  useEffect(() => {
    if (step !== 2) return;
    return registerBackHandler(() => {
      setStep(1);
      return true;
    });
  }, [step]);

  const updateSettings = (next: CrawlerSettings) => {
    setSettings(next);
    saveCrawlerSettings(next);
  };

  useEffect(() => {
    void cookiesGetStatus().then(setCookies).catch(() => undefined);
    void crawlerGetStatus()
      .then((st) => {
        if (st.active || st.stage === "done" || st.stage === "error") {
          setStatus(st);
          setStep(3);
        }
      })
      .catch(() => undefined);
  }, []);

  // Poll foreground crawler status while on Step 3 or active
  useEffect(() => {
    if (!isTauriMobile()) return;
    if (step !== 3 && !status?.active) return;

    const timer = window.setInterval(async () => {
      try {
        const st = await crawlerGetStatus();
        setStatus(st);
        if (
          !st.active &&
          st.stage === "done" &&
          st.taskId &&
          st.completedTracks.length > 0 &&
          !isTaskAlreadyIngested(st.taskId)
        ) {
          markTaskIngested(st.taskId);
          const autoName =
            st.mode === "batch"
              ? st.batchPlaylistName?.trim() || undefined
              : st.mode === "slice" && autoPlaylist
                ? playlistName.trim() || "手机歌回切片歌单"
                : undefined;
          await ingestCrawledTracks(st.completedTracks, autoName);
          const freedMb = ((st.cleanedTempBytes ?? 0) / (1024 * 1024)).toFixed(1);
          notify(
            `已入库 ${st.completedTracks.length} 首本地曲目${autoName ? `并归入歌单「${autoName}」` : ""}（已清理 ${freedMb} MB 临时文件）`,
            "success"
          );
          // Do NOT call crawlerReset() here — keep the 100% completion view visible
          // until the user taps 「继续采集」 or starts a new task.
        }
      } catch {
        // ignore transient poll error
      }
    }, 650);
    return () => window.clearInterval(timer);
  }, [autoPlaylist, ingestCrawledTracks, notify, playlistName, status?.active, step]);

  const handleUrlInputChange = (raw: string) => {
    const parsed = extractMediaUrlFromShareText(raw);
    if (parsed.extractedFromShareText && parsed.url) {
      setUrl(parsed.url);
      if (parsed.hintTitle && !singleTitle) {
        setSingleTitle(parsed.hintTitle);
      }
      notify("已自动从分享口令提取链接", "info");
    } else {
      setUrl(raw);
    }
  };

  const handleProbeAndNext = async () => {
    const parsed = extractMediaUrlFromShareText(url);
    const targetUrl = parsed.url.trim();
    if (!targetUrl) {
      notify("请先粘贴 YouTube 或 B 站视频链接", "error");
      return;
    }
    if (targetUrl !== url.trim()) {
      setUrl(targetUrl);
    }
    if (!isTauriMobile()) {
      setStep(2);
      return;
    }
    setProbing(true);
    setProbeError(null);
    try {
      const info = await crawlerProbeUrl({
        url: targetUrl,
        proxyUrl: settings.proxyUrl,
        useCookies: settings.useCookies,
        extractorArgs: settings.extractorArgs,
      });
      setProbedDuration(info.durationSec || 0);
      if (mode === "single") {
        setSingleTitle(info.title || "未命名单曲");
        setSingleArtist(info.uploader || "HACHI");
      } else {
        setPlaylistName(info.title || "HACHI 歌回切片");
      }
      setStep(2);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "解析链接失败，请检查网络、内核或 Cookies";
      setProbeError(msg);
      notify(msg, "error");
    } finally {
      setProbing(false);
    }
  };

  const handleQuickUpdateKernel = async () => {
    setUpdatingKernel(true);
    try {
      const res = await crawlerUpdateYtDlp(settings.proxyUrl, settings.mirrorPrefix);
      setProbeError(null);
      notify(`yt-dlp 内核已更新至 ${res.version}，请重新点击解析`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "热更新失败，请检查网络或代理设置", "error");
    } finally {
      setUpdatingKernel(false);
    }
  };

  const handleParseTimeline = () => {
    const rows = parseSliceTimelineText(timelineText, "HACHI", probedDuration);
    if (rows.length === 0) {
      notify("未识别到有效时间轴（支持 00:12:30-00:16:45 曲名 或 12:30 曲名）", "error");
      return;
    }
    setSliceRows(rows);
    setExpandedUid(rows[0]?.uid ?? null);
    notify(`已解析 ${rows.length} 首切片段落`, "success");
  };

  const updateRow = (uid: string, patch: Partial<EditableSliceRow>) => {
    setSliceRows((prev) =>
      prev.map((r) => {
        if (r.uid !== uid) return r;
        const next = { ...r, ...patch };
        if (patch.startText !== undefined) {
          const parsed = parseTimeToSec(patch.startText);
          if (parsed !== null) next.startSec = parsed;
        }
        if (patch.endText !== undefined) {
          const parsed = parseTimeToSec(patch.endText);
          if (parsed !== null) next.endSec = parsed;
        }
        return next;
      })
    );
  };

  const addEmptySlice = () => {
    const lastEnd = sliceRows[sliceRows.length - 1]?.endSec ?? 0;
    const startSec = lastEnd;
    const endSec = lastEnd + 210;
    const row: EditableSliceRow = {
      uid: `sl_manual_${Date.now()}`,
      title: `歌回切片 ${sliceRows.length + 1}`,
      artist: "HACHI",
      originalArtist: "",
      startText: formatSecToTime(startSec),
      endText: formatSecToTime(endSec),
      startSec,
      endSec,
    };
    setSliceRows((prev) => [...prev, row]);
    setExpandedUid(row.uid);
  };

  const handleStartJob = async () => {
    if (!isTauriMobile()) {
      notify("内置采集与切片仅在 Android 客户端中运行", "info");
      return;
    }
    try {
      clearIngestedTaskMark();
      await crawlerReset();
      if (mode === "single") {
        if (!singleTitle.trim()) {
          notify("请填写曲名", "error");
          return;
        }
        await crawlerStartSingle({
          url: url.trim(),
          qualityMode,
          title: singleTitle.trim(),
          artist: singleArtist.trim() || "HACHI",
          originalArtist: singleOriginalArtist.trim() || null,
          albumTitle: singleAlbum.trim() || null,
          proxyUrl: settings.proxyUrl,
          useCookies: settings.useCookies,
          extractorArgs: settings.extractorArgs,
        });
      } else {
        const valid = sliceRows.filter((r) => r.endSec > r.startSec && r.title.trim());
        if (valid.length === 0) {
          notify("请先解析或添加至少 1 条有效切片（结束时间需大于开始时间）", "error");
          return;
        }
        await crawlerStartSlice({
          url: url.trim(),
          qualityMode,
          strategy: settings.defaultStrategy,
          slices: valid.map((r) => ({
            title: r.title.trim(),
            artist: r.artist.trim() || "HACHI",
            originalArtist: r.originalArtist.trim() || null,
            albumTitle: playlistName.trim() || null,
            startSec: r.startSec,
            endSec: r.endSec,
          })),
          proxyUrl: settings.proxyUrl,
          useCookies: settings.useCookies,
          extractorArgs: settings.extractorArgs,
        });
      }
      setStep(3);
      setStatus(await crawlerGetStatus());
    } catch (err) {
      notify(err instanceof Error ? err.message : "启动后台采集失败", "error");
    }
  };

  const stageLabel = (stage: CrawlerStatus["stage"]) => {
    const map: Record<CrawlerStatus["stage"], string> = {
      idle: "等待启动",
      init: "① 初始化内置内核",
      downloading: "② 后台下载音频流",
      slicing: "③ 本地 ffmpeg 批量切片",
      saving: "④ 写入本机曲库",
      done: "全部完成",
      cancelled: "已取消",
      error: "任务中断",
    };
    return map[stage] ?? stage;
  };

  const resolvedStrategyHint =
    settings.defaultStrategy === "sections"
      ? "当前策略：区间直下"
      : settings.defaultStrategy === "full_audio"
        ? "当前策略：整段纯音频 + 本地切片"
        : sliceRows.length > 0 && sliceRows.length <= 2
          ? "智能策略：≤2 首自动区间直下（省空间）"
          : "智能策略：≥3 首整段下载纯音频 + 本地切片（防限速）";

  return (
    <div className="space-y-4 pb-10">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-1 text-sm font-semibold text-[var(--text-primary)]"
        >
          <ChevronLeft size={20} /> 采集与切片
        </button>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)]"
        >
          <Settings2 size={14} className="text-[var(--accent-honey)]" /> 代理 / Cookies
        </button>
      </div>

      {/* Top Mode Switcher: Link/Slice | Bilibili Search | Bilibili Favorites */}
      {step !== 3 && (
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[var(--bg-elevated)] p-1">
          {(
            [
              ["link", "链接 / 切片", Link2],
              ["bili_search", "B 站站内搜", Search],
              ["bili_fav", "B 站收藏夹", FolderHeart],
            ] as const
          ).map(([key, label, Icon]) => {
            const active = studioTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setStudioTab(key)}
                className={`flex min-h-[38px] items-center justify-center gap-1 rounded-xl text-xs font-semibold transition ${
                  active
                    ? "bg-[var(--accent-honey)] text-white shadow-sm"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                <Icon size={13} /> {label}
              </button>
            );
          })}
        </div>
      )}

      {studioTab === "bili_search" && step !== 3 ? (
        <BilibiliSearchPanel
          account={biliAccount}
          collectedBvids={collectedBvids}
          onLogin={handleBiliLogin}
          onLogout={handleBiliLogout}
          onPickSingle={handlePickBiliSingle}
          onPickSlice={handlePickBiliSlice}
          onOpenMultiP={setMultiPVideo}
        />
      ) : studioTab === "bili_fav" && step !== 3 ? (
        <BilibiliFavoritesPanel
          account={biliAccount}
          collectedBvids={collectedBvids}
          defaultQuality={settings.defaultQuality}
          onLogin={handleBiliLogin}
          onLogout={handleBiliLogout}
          onPickSlice={handlePickBiliSlice}
          onOpenMultiP={setMultiPVideo}
          onStartBatch={handleStartBatchCrawl}
        />
      ) : (
        <>
      {/* 3-Step Stepper */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            [1, "1 粘贴链接"],
            [2, "2 确认微调"],
            [3, "3 后台执行"],
          ] as Array<[WizardStep, string]>
        ).map(([s, label]) => (
          <button
            key={s}
            type="button"
            disabled={s === 3 && !status}
            onClick={() => {
              if (s === 1 || (s === 2 && url.trim())) setStep(s);
            }}
            className={`min-h-[36px] rounded-xl text-xs font-semibold transition ${
              step === s
                ? "bg-[var(--accent-honey)] text-white shadow-sm"
                : step > s
                  ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Quick Network / Cookies Status Bar */}
      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        className="hs-glass flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left text-[11px] text-[var(--text-secondary)]"
      >
        <span className="flex items-center gap-1.5 truncate">
          <Globe size={13} className="text-[var(--accent-honey)]" />
          {settings.proxyUrl ? `自定义代理：${settings.proxyUrl}` : "网络：跟随手机 VPN"}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <Cookie size={13} className={cookies.exists ? "text-[var(--status-success)]" : ""} />
          {cookies.exists ? `Cookies (${cookies.lineCount})` : "未设 Cookies"}
        </span>
      </button>

      {/* STEP 1 */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setMode("single")}
              className={`hs-glass flex flex-col items-start gap-1.5 rounded-2xl p-3.5 text-left transition ${
                mode === "single" ? "ring-2 ring-[var(--accent-honey)]" : ""
              }`}
            >
              <Music size={20} className="text-[var(--accent-honey)]" />
              <span className="text-sm font-bold text-[var(--text-primary)]">单曲链接采集</span>
              <span className="text-[11px] text-[var(--text-secondary)]">
                YouTube / B 站单曲纯音频直入本机曲库
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMode("slice")}
              className={`hs-glass flex flex-col items-start gap-1.5 rounded-2xl p-3.5 text-left transition ${
                mode === "slice" ? "ring-2 ring-[var(--accent-honey)]" : ""
              }`}
            >
              <Scissors size={20} className="text-[var(--accent-honey)]" />
              <span className="text-sm font-bold text-[var(--text-primary)]">歌回批量切片</span>
              <span className="text-[11px] text-[var(--text-secondary)]">
                粘贴时间轴，智能批量切歌并自动建本地歌单
              </span>
            </button>
          </div>

          <div className="hs-glass space-y-3 rounded-2xl p-4">
            <label className="block text-xs font-semibold text-[var(--text-primary)]">
              粘贴视频链接或 B 站分享口令（支持 YouTube / Bilibili）
            </label>
            <input
              value={url}
              onChange={(e) => handleUrlInputChange(e.target.value)}
              placeholder="粘贴链接、BV 号或【标题】https://b23.tv/..."
              className="h-12 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3.5 text-sm text-[var(--text-primary)] outline-none"
            />
            <button
              type="button"
              disabled={probing}
              onClick={() => void handleProbeAndNext()}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent-honey)] text-sm font-semibold text-white shadow-sm disabled:opacity-60"
            >
              <Sparkles size={16} />
              {probing ? "正在解析视频信息（首次将解压内核）..." : "解析链接并进入下一步"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!url.trim()) {
                  notify("请先粘贴视频链接", "error");
                  return;
                }
                setStep(2);
              }}
              className="min-h-[38px] w-full text-xs font-medium text-[var(--text-secondary)]"
            >
              跳过解析，直接手动填写信息 →
            </button>

            {probeError && (
              <div className="space-y-2.5 rounded-2xl border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 p-3 text-xs text-[var(--status-danger)]">
                <p className="leading-relaxed">{probeError}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={updatingKernel}
                    onClick={() => void handleQuickUpdateKernel()}
                    className="min-h-[38px] flex-1 rounded-xl bg-[var(--accent-honey)] px-3 text-xs font-semibold text-white disabled:opacity-60"
                  >
                    {updatingKernel ? "正在更新 yt-dlp..." : "一键热更新 yt-dlp 内核"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="min-h-[38px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)]"
                  >
                    代理 / Cookies
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 2 */}
      {step === 2 && (
        <div className="space-y-4">
          {/* Quality Switch */}
          <div className="hs-glass space-y-2 rounded-2xl p-3.5">
            <span className="text-xs font-semibold text-[var(--text-primary)]">输出音质模式</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["m4a_192k", "标准 192k M4A（推荐）"],
                  ["original", "保留原音质（零重编码）"],
                ] as Array<[SliceQualityMode, string]>
              ).map(([q, label]) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setQualityMode(q)}
                  className={`min-h-[42px] rounded-xl px-2 text-xs font-semibold ${
                    qualityMode === q
                      ? "bg-[var(--accent-honey)] text-white"
                      : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {mode === "single" ? (
            <div className="hs-glass space-y-3 rounded-2xl p-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">曲名 *</label>
                <input
                  value={singleTitle}
                  onChange={(e) => setSingleTitle(e.target.value)}
                  placeholder="输入曲目名称"
                  className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)] outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--text-secondary)]">演唱者</label>
                  <input
                    value={singleArtist}
                    onChange={(e) => setSingleArtist(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)] outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--text-secondary)]">原唱（可选）</label>
                  <input
                    value={singleOriginalArtist}
                    onChange={(e) => setSingleOriginalArtist(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)] outline-none"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">专辑 / 分组（可选）</label>
                <input
                  value={singleAlbum}
                  onChange={(e) => setSingleAlbum(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)] outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleStartJob()}
                className="min-h-[48px] w-full rounded-2xl bg-[var(--accent-honey)] text-sm font-semibold text-white"
              >
                开始后台单曲采集
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="hs-glass space-y-2.5 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[var(--text-primary)]">
                    粘贴歌回时间轴（支持起止区间或评论区歌单）
                  </label>
                </div>
                <textarea
                  rows={5}
                  value={timelineText}
                  onChange={(e) => setTimelineText(e.target.value)}
                  placeholder={"00:05:12-00:09:40 夜に駆ける / YOASOBI\n00:14:20-00:18:55 群青 / YOASOBI"}
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] p-3 text-xs text-[var(--text-primary)] outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleParseTimeline}
                    className="min-h-[42px] flex-1 rounded-xl bg-[var(--accent-honey-soft)] text-xs font-semibold text-[var(--accent-honey)]"
                  >
                    智能识别时间轴
                  </button>
                  <button
                    type="button"
                    onClick={addEmptySlice}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)]"
                  >
                    <Plus size={14} /> 添加一段
                  </button>
                </div>
              </div>

              <div className="hs-glass space-y-2 rounded-2xl p-3.5">
                <label className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
                  <span>完成后自动打包为本机混合歌单</span>
                  <input
                    type="checkbox"
                    checked={autoPlaylist}
                    onChange={(e) => setAutoPlaylist(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent-honey)]"
                  />
                </label>
                {autoPlaylist && (
                  <input
                    value={playlistName}
                    onChange={(e) => setPlaylistName(e.target.value)}
                    placeholder="输入新歌单名称（例如 HACHI 深夜歌回）"
                    className="h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)] outline-none"
                  />
                )}
                <p className="text-[11px] text-[var(--text-secondary)]">{resolvedStrategyHint}</p>
              </div>

              {sliceRows.length > 0 && (
                <div className="space-y-2">
                  {sliceRows.map((row, idx) => {
                    const expanded = expandedUid === row.uid;
                    return (
                      <div key={row.uid} className="hs-glass rounded-2xl p-3">
                        <button
                          type="button"
                          onClick={() => setExpandedUid(expanded ? null : row.uid)}
                          className="flex w-full items-center justify-between gap-2 text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                              {idx + 1}. {row.title}
                            </p>
                            <p className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                              {row.startText} → {row.endText}
                              {row.originalArtist ? ` · 原唱 ${row.originalArtist}` : ""}
                            </p>
                          </div>
                          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                        {expanded && (
                          <div className="mt-3 space-y-2 border-t border-[var(--border-subtle)] pt-3">
                            <input
                              value={row.title}
                              onChange={(e) => updateRow(row.uid, { title: e.target.value })}
                              placeholder="曲名"
                              className="h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)]"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                value={row.startText}
                                onChange={(e) => updateRow(row.uid, { startText: e.target.value })}
                                placeholder="开始 (00:05:10)"
                                className="h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)]"
                              />
                              <input
                                value={row.endText}
                                onChange={(e) => updateRow(row.uid, { endText: e.target.value })}
                                placeholder="结束 (00:09:30)"
                                className="h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)]"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                value={row.originalArtist}
                                onChange={(e) => updateRow(row.uid, { originalArtist: e.target.value })}
                                placeholder="原唱（可选）"
                                className="h-10 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)]"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setSliceRows((prev) => prev.filter((x) => x.uid !== row.uid))
                                }
                                className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-elevated)] text-[var(--status-danger)]"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                disabled={sliceRows.length === 0}
                onClick={() => void handleStartJob()}
                className="min-h-[48px] w-full rounded-2xl bg-[var(--accent-honey)] text-sm font-semibold text-white disabled:opacity-40"
              >
                开始后台切片（共 {sliceRows.length} 首）
              </button>
            </div>
          )}
        </div>
      )}

      {/* STEP 3 */}
      {step === 3 && status && (
        <div className="space-y-4">
          <div className="hs-glass space-y-3 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[var(--text-primary)]">
                {stageLabel(status.stage)}
              </span>
              <span className="tabular-nums text-sm font-bold text-[var(--accent-honey)]">
                {status.percent}%
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="h-full rounded-full bg-[var(--accent-honey)] transition-all duration-300"
                style={{ width: `${Math.max(3, status.percent)}%` }}
              />
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{status.detail}</p>

            {status.active && (
              <p className="rounded-xl bg-[var(--accent-honey-soft)] px-3 py-2 text-[11px] text-[var(--accent-honey)]">
                已由前台通知栏保活，可切回首页听歌或息屏，通知栏随时可一键取消。
              </p>
            )}

            {status.error && (
              <div className="flex items-start gap-2 rounded-xl bg-[var(--status-danger)]/10 p-3 text-xs text-[var(--status-danger)]">
                <XCircle size={16} className="mt-0.5 shrink-0" />
                <span className="break-all">{status.error}</span>
              </div>
            )}

            {status.stage === "done" && (
              <div className="space-y-2">
                <div className="flex items-start gap-2 rounded-xl bg-[var(--status-success)]/10 p-3 text-xs font-medium text-[var(--status-success)]">
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                  <span>
                    全部音频已落盘至本机曲库（共 {status.completedTracks.length} 首）
                    {typeof status.cleanedTempBytes === "number" && status.cleanedTempBytes > 0
                      ? `，已自动清理 ${(status.cleanedTempBytes / (1024 * 1024)).toFixed(1)} MB 临时缓存文件。`
                      : "，临时文件已自动清理。"}
                  </span>
                </div>
                {status.failedItems && status.failedItems.length > 0 && (
                  <div className="space-y-1 rounded-xl bg-amber-500/10 p-3 text-[11px] text-amber-800 dark:text-amber-200">
                    <p className="font-semibold">以下 {status.failedItems.length} 首已跳过：</p>
                    {status.failedItems.map((fi, i) => (
                      <p key={i} className="truncate">
                        • {fi.title}：{fi.reason}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              {status.active ? (
                <button
                  type="button"
                  onClick={() => void crawlerCancel()}
                  className="min-h-[44px] flex-1 rounded-xl border border-[var(--status-danger)] text-xs font-semibold text-[var(--status-danger)]"
                >
                  取消当前任务
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onOpenLocalLibrary}
                    className="min-h-[44px] flex-1 rounded-xl bg-[var(--accent-honey)] text-xs font-semibold text-white"
                  >
                    前往本地曲库收听
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void crawlerReset();
                      setStatus(null);
                      setStep(1);
                    }}
                    className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)]"
                  >
                    继续采集
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Collapsible Logs */}
          <div className="hs-glass rounded-2xl p-3">
            <button
              type="button"
              onClick={() => setLogsOpen((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-semibold text-[var(--text-secondary)]"
            >
              <span>采集内核实时日志（{status.logs.length} 行）</span>
              {logsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
            {logsOpen && (
              <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap break-all rounded-xl bg-black/80 p-2.5 font-mono text-[10px] leading-relaxed text-amber-100">
                {status.logs.length > 0 ? status.logs.join("\n") : "暂无日志输出"}
              </pre>
            )}
          </div>
        </div>
      )}
        </>
      )}

      <BilibiliMultiPSheet
        video={multiPVideo}
        onClose={() => setMultiPVideo(null)}
        onPickSingle={handlePickBiliSingle}
        onPickSlice={handlePickBiliSlice}
      />

      <CrawlerSettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={updateSettings}
        onCookiesUpdated={setCookies}
      />
    </div>
  );
};
