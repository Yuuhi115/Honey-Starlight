import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  extractLocalTrackId,
  formatLyricTime,
  parseLyricTime,
  RangeReanchorModal,
  type LyricLine,
  type LyricsSource,
  type TrackSummary,
} from "@honey-starlight/shared";
import {
  ArrowDownUp,
  ChevronDown,
  ChevronLeft,
  Clock,
  Crosshair,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { LyricsStudioTrackPickerSheet } from "../components/LyricsStudioTrackPickerSheet";
import { MobileByokSheet } from "../components/MobileByokSheet";
import { MobileLyricsSearchSheet } from "../components/MobileLyricsSearchSheet";
import { MobileTapSyncOverlay } from "../components/MobileTapSyncOverlay";
import { registerBackHandler } from "../lib/backHandler";
import { floatingLyricsPushLyrics } from "../lib/floatingLyricsBridge";
import { localDeleteLyrics, localGetLyrics, localSaveLyrics } from "../lib/lyricsBridge";
import { isTauriMobile } from "../lib/mobileBridge";
import { useAuth } from "../state/AuthContext";
import { useLocalLibrary } from "../state/LocalLibraryContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

interface LyricsStudioPageProps {
  initialTrack?: TrackSummary | null;
  onBack: () => void;
  onOpenCrawlStudio: () => void;
}

export const LyricsStudioPage: React.FC<LyricsStudioPageProps> = ({
  initialTrack,
  onBack,
  onOpenCrawlStudio,
}) => {
  const { api } = useAuth();
  const { localTracks, refreshLocalLibrary } = useLocalLibrary();
  const { currentTrack, isPlaying, currentTime, speed, playTrack, togglePlay, seek, setSpeed } = usePlayer();
  const { notify } = useToast();

  const [selectedId, setSelectedId] = useState<string>(initialTrack?.id ?? "");
  const [lines, setLines] = useState<LyricLine[]>([]);
  const [offsetMs, setOffsetMs] = useState(0);
  const [source, setSource] = useState<LyricsSource>("manual");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [timeDraft, setTimeDraft] = useState("");

  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [byokOpen, setByokOpen] = useState(false);
  const [tapSyncOpen, setTapSyncOpen] = useState(false);
  const [reanchorOpen, setReanchorOpen] = useState(false);

  useEffect(() => {
    if (!reanchorOpen) return;
    return registerBackHandler(() => {
      setReanchorOpen(false);
      return true;
    });
  }, [reanchorOpen]);

  useEffect(() => {
    if (initialTrack?.id) {
      setSelectedId(initialTrack.id);
    } else if (!selectedId && localTracks.length > 0) {
      setSelectedId(localTracks[0].id);
    }
  }, [initialTrack, localTracks, selectedId]);

  const selectedTrack =
    localTracks.find((t) => t.id === selectedId) ??
    (initialTrack && initialTrack.id === selectedId ? initialTrack : null);

  useEffect(() => {
    if (!selectedTrack) {
      setLines([]);
      setOffsetMs(0);
      setDirty(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setEditingIdx(null);
    const rawId = extractLocalTrackId(selectedTrack.id);
    void localGetLyrics(rawId)
      .then((rec) => {
        if (!alive) return;
        if (rec) {
          setLines(rec.lines);
          setOffsetMs(rec.offset_ms || 0);
          setSource(rec.source || "manual");
        } else {
          setLines([]);
          setOffsetMs(0);
          setSource("manual");
        }
        setDirty(false);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedTrack?.id]);

  const isSelectedPlaying = currentTrack?.id === selectedTrack?.id && isPlaying;
  const activeSec = currentTrack?.id === selectedTrack?.id ? currentTime : 0;

  const ensurePlayingSelected = async () => {
    if (!selectedTrack) return;
    if (currentTrack?.id !== selectedTrack.id) {
      await playTrack(selectedTrack, localTracks.length > 0 ? localTracks : [selectedTrack]);
    } else if (!isPlaying) {
      togglePlay();
    }
  };

  const handleOpenTapSync = async () => {
    if (lines.length === 0) {
      notify("请先搜词、导入 LRC 或用 BYOK AI 生成歌词文本后再进入打点台", "info");
      return;
    }
    await ensurePlayingSelected();
    setTapSyncOpen(true);
  };

  const handleSave = async () => {
    if (!selectedTrack) return;
    if (!isTauriMobile()) {
      notify("本机歌词保存仅在 Android 客户端中可用", "info");
      return;
    }
    setSaving(true);
    try {
      const sorted = [...lines].sort((a, b) => a.time_ms - b.time_ms);
      const rawId = extractLocalTrackId(selectedTrack.id);
      await localSaveLyrics({
        localId: rawId,
        offsetMs,
        source,
        lines: sorted,
      });
      setLines(sorted);
      setDirty(false);
      await refreshLocalLibrary();
      if (currentTrack?.id === selectedTrack.id) {
        void floatingLyricsPushLyrics({
          trackId: selectedTrack.id,
          offsetMs,
          lines: sorted,
        });
      }
      window.dispatchEvent(new CustomEvent("hs-local-lyrics-updated", { detail: { trackId: selectedTrack.id } }));
      notify(`已保存本机三轨歌词（${sorted.length} 行）`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存歌词失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleClearLyrics = async () => {
    if (!selectedTrack) return;
    if (isTauriMobile()) {
      await localDeleteLyrics(extractLocalTrackId(selectedTrack.id));
      await refreshLocalLibrary();
      if (currentTrack?.id === selectedTrack.id) {
        void floatingLyricsPushLyrics({
          trackId: selectedTrack.id,
          offsetMs: 0,
          lines: [],
        });
      }
      window.dispatchEvent(new CustomEvent("hs-local-lyrics-updated", { detail: { trackId: selectedTrack.id } }));
    }
    setLines([]);
    setOffsetMs(0);
    setDirty(false);
    setEditingIdx(null);
    notify("已清空该本机曲目歌词", "info");
  };

  const updateLine = (idx: number, patch: Partial<LyricLine>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
    setDirty(true);
  };

  const addLineAfter = (idx: number) => {
    const baseMs = idx >= 0 && lines[idx] ? lines[idx].time_ms + 2000 : Math.round(activeSec * 1000);
    const nextLine: LyricLine = { time_ms: baseMs, text: "新歌词行", translation: null, romaji: null };
    setLines((prev) => [...prev.slice(0, idx + 1), nextLine, ...prev.slice(idx + 1)]);
    setEditingIdx(idx + 1);
    setTimeDraft(formatLyricTime(baseMs));
    setDirty(true);
  };

  const deleteLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx));
    setEditingIdx(null);
    setDirty(true);
  };

  return (
    <div className="space-y-4 pb-10">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[42px] items-center gap-1 text-sm font-medium text-[var(--accent-honey)]"
        >
          <ChevronLeft size={18} /> 返回
        </button>
        <h1 className="text-base font-bold text-[var(--text-primary)]">手机歌词工作室</h1>
        <button
          type="button"
          disabled={!selectedTrack || saving}
          onClick={() => void handleSave()}
          className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-[var(--accent-honey)] px-3.5 text-xs font-semibold text-white disabled:opacity-45"
        >
          <Save size={13} /> {saving ? "保存中" : dirty ? "保存*" : "保存"}
        </button>
      </div>

      {/* Track Selector */}
      {localTracks.length === 0 ? (
        <div className="hs-glass space-y-3 rounded-[24px] p-5 text-center">
          <Music2 size={32} className="mx-auto text-[var(--accent-honey)]" />
          <p className="text-sm font-semibold text-[var(--text-primary)]">还没有本机曲目</p>
          <p className="text-xs text-[var(--text-secondary)]">
            请先前往「采集 & 歌回切片」下载单曲/切片，或在「曲库 → 本机曲库」导入手机音频后再来配词。
          </p>
          <button
            type="button"
            onClick={onOpenCrawlStudio}
            className="min-h-[44px] rounded-2xl bg-[var(--accent-honey)] px-5 text-xs font-semibold text-white"
          >
            前往采集与切片
          </button>
        </div>
      ) : (
        <>
          <div className="hs-glass space-y-2.5 rounded-[22px] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                当前配词本机曲目（共 {localTracks.length} 首）
              </span>
              {selectedTrack && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    selectedTrack.has_lyrics || lines.length > 0
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                  }`}
                >
                  {selectedTrack.has_lyrics || lines.length > 0 ? "已配词 · 可重编辑" : "未配词"}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="flex min-h-[54px] w-full items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 py-2 text-left transition active:scale-[0.99]"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--bg-elevated)] text-[var(--accent-honey)]">
                {selectedTrack &&
                api.resolveAssetUrl(selectedTrack.cover_thumb_url || selectedTrack.cover_full_url) ? (
                  <img
                    src={
                      api.resolveAssetUrl(
                        selectedTrack.cover_thumb_url || selectedTrack.cover_full_url
                      ) ?? ""
                    }
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Music2 size={18} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {selectedTrack?.title || "点击选择本机曲目"}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                  {selectedTrack
                    ? selectedTrack.original_artist
                      ? `${selectedTrack.artist} · 原唱 ${selectedTrack.original_artist}`
                      : selectedTrack.album_title || selectedTrack.artist
                    : "支持搜索歌名或歌手"}
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-honey)]">
                切换 <ChevronDown size={13} />
              </span>
            </button>

            {/* Inline Mini Transport */}
            <LyricsStudioTrackPickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        tracks={localTracks}
        selectedId={selectedId}
        onSelect={(track) => setSelectedId(track.id)}
      />

      {selectedTrack && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void ensurePlayingSelected()}
                    className="flex h-9 items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3 text-xs font-semibold text-white"
                  >
                    {isSelectedPlaying ? <Pause size={14} /> : <Play size={14} />}
                    {isSelectedPlaying ? "暂停" : "试听"}
                  </button>
                  <button
                    type="button"
                    onClick={() => seek(Math.max(0, activeSec - 3))}
                    className="flex h-9 items-center gap-1 rounded-xl bg-[var(--bg-elevated)] px-2.5 text-xs"
                  >
                    <RotateCcw size={13} /> -3s
                  </button>
                </div>
                <span className="tabular-nums font-mono text-xs font-semibold text-[var(--accent-honey)]">
                  {formatLyricTime(activeSec * 1000)}
                </span>
              </div>
            )}
          </div>

          {/* Four Studio Action Tools */}
          <LyricsStudioTrackPickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        tracks={localTracks}
        selectedId={selectedId}
        onSelect={(track) => setSelectedId(track.id)}
      />

      {selectedTrack && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="hs-glass flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl px-3 text-xs font-semibold text-[var(--text-primary)]"
              >
                <Search size={15} className="text-[var(--accent-honey)]" /> 搜词 / 导 LRC
              </button>
              <button
                type="button"
                onClick={() => setByokOpen(true)}
                className="hs-glass flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl px-3 text-xs font-semibold text-[var(--text-primary)]"
              >
                <Sparkles size={15} className="text-[var(--accent-honey)]" /> BYOK AI 三轨
              </button>
              <button
                type="button"
                onClick={() => void handleOpenTapSync()}
                className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl bg-[var(--accent-honey)] px-3 text-xs font-semibold text-white shadow-sm"
              >
                <Crosshair size={15} /> 全屏触屏打点台
              </button>
              <button
                type="button"
                disabled={lines.length === 0}
                onClick={() => setReanchorOpen(true)}
                className="hs-glass flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl px-3 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-40"
              >
                <Clock size={15} className="text-[var(--accent-honey)]" /> 区间重锚定
              </button>
            </div>
          )}

          {/* Offset & Utility Bar */}
          <LyricsStudioTrackPickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        tracks={localTracks}
        selectedId={selectedId}
        onSelect={(track) => setSelectedId(track.id)}
      />

      {selectedTrack && (
            <div className="hs-glass flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[var(--text-secondary)]">全局偏移</span>
                <button
                  type="button"
                  onClick={() => {
                    setOffsetMs((v) => v - 100);
                    setDirty(true);
                  }}
                  className="rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[11px]"
                >
                  -0.1s
                </button>
                <span className="tabular-nums min-w-[46px] text-center font-mono text-[11px] font-semibold">
                  {(offsetMs / 1000).toFixed(1)}s
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOffsetMs((v) => v + 100);
                    setDirty(true);
                  }}
                  className="rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[11px]"
                >
                  +0.1s
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setLines((prev) => [...prev].sort((a, b) => a.time_ms - b.time_ms));
                    setDirty(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px]"
                >
                  <ArrowDownUp size={12} /> 排序
                </button>
                <button
                  type="button"
                  onClick={() => addLineAfter(lines.length - 1)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-honey-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-honey)]"
                >
                  <Plus size={12} /> 加一行
                </button>
                {lines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearLyrics()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--status-danger)]/10 px-2 py-1 text-[11px] text-[var(--status-danger)]"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Lines List */}
          {loading ? (
            <p className="py-8 text-center text-xs text-[var(--text-secondary)]">正在读取本机歌词...</p>
          ) : lines.length === 0 ? (
            <div className="hs-glass rounded-2xl p-5 text-center text-xs text-[var(--text-secondary)]">
              该本机曲目尚无歌词。点击上方「搜词 / 导 LRC」或「BYOK AI 三轨」一键导入后，再进入「全屏触屏打点台」同步时间轴 ♪
            </div>
          ) : (
            <div className="space-y-2">
              {lines.map((line, idx) => {
                const isEditing = editingIdx === idx;
                return (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-3 transition ${
                      isEditing
                        ? "border-[var(--accent-honey)] bg-[var(--bg-surface-solid)] shadow-sm"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/80"
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center gap-2">
                          <input
                            value={timeDraft}
                            onChange={(e) => setTimeDraft(e.target.value)}
                            onBlur={() => {
                              const parsed = parseLyricTime(timeDraft);
                              if (parsed !== null) updateLine(idx, { time_ms: parsed });
                            }}
                            className="tabular-nums h-9 w-28 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 font-mono text-xs outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const ms = Math.round(activeSec * 1000);
                              updateLine(idx, { time_ms: ms });
                              setTimeDraft(formatLyricTime(ms));
                            }}
                            className="h-9 rounded-xl bg-[var(--accent-honey-soft)] px-2.5 text-[11px] font-semibold text-[var(--accent-honey)]"
                          >
                            取当前播放时间
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteLine(idx)}
                            className="ml-auto flex h-9 w-9 items-center justify-center rounded-xl text-[var(--status-danger)]"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <input
                          value={line.text}
                          onChange={(e) => updateLine(idx, { text: e.target.value })}
                          placeholder="原文歌词"
                          className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs outline-none"
                        />
                        <input
                          value={line.translation ?? ""}
                          onChange={(e) => updateLine(idx, { translation: e.target.value || null })}
                          placeholder="中文译文（可选）"
                          className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs outline-none"
                        />
                        <input
                          value={line.romaji ?? ""}
                          onChange={(e) => updateLine(idx, { romaji: e.target.value || null })}
                          placeholder="罗马音（可选）"
                          className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs outline-none"
                        />
                        <div className="flex justify-between pt-1">
                          <button
                            type="button"
                            onClick={() => addLineAfter(idx)}
                            className="text-[11px] font-medium text-[var(--accent-honey)]"
                          >
                            + 在下方插入一行
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingIdx(null)}
                            className="rounded-lg bg-[var(--bg-elevated)] px-3 py-1 text-[11px] font-medium"
                          >
                            收起
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => seek(Math.max(0, (line.time_ms - offsetMs) / 1000))}
                          className="tabular-nums shrink-0 rounded-lg bg-[var(--accent-honey-soft)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--accent-honey)]"
                        >
                          {formatLyricTime(line.time_ms)}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingIdx(idx);
                            setTimeDraft(formatLyricTime(line.time_ms));
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="text-xs font-semibold text-[var(--text-primary)]">{line.text}</p>
                          {line.translation && (
                            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                              {line.translation}
                            </p>
                          )}
                          {line.romaji && (
                            <p className="mt-0.5 text-[10px] italic text-[var(--text-secondary)] opacity-75">
                              {line.romaji}
                            </p>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Sheets & Overlays */}
      <LyricsStudioTrackPickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        tracks={localTracks}
        selectedId={selectedId}
        onSelect={(track) => setSelectedId(track.id)}
      />

      {selectedTrack && (
        <>
          <MobileLyricsSearchSheet
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            defaultTitle={selectedTrack.title}
            defaultArtist={selectedTrack.original_artist || ""}
            onImport={(imported, src) => {
              setLines(imported);
              setSource(src);
              setDirty(true);
            }}
          />

          <MobileByokSheet
            open={byokOpen}
            onClose={() => setByokOpen(false)}
            trackTitle={selectedTrack.title}
            originalArtist={selectedTrack.original_artist}
            audioFilePath={selectedTrack.local_audio_path}
            onImport={(imported, mode) => {
              setLines((prev) => (mode === "append" ? [...prev, ...imported] : imported));
              setSource("ai_byok");
              setDirty(true);
            }}
          />

          <MobileTapSyncOverlay
            open={tapSyncOpen}
            trackTitle={selectedTrack.title}
            lines={lines}
            isPlaying={isSelectedPlaying}
            currentTimeSec={activeSec}
            speed={speed}
            onTogglePlay={() => void ensurePlayingSelected()}
            onSeek={seek}
            onSetSpeed={setSpeed}
            onChangeLines={(next) => {
              setLines(next);
              setDirty(true);
            }}
            onClose={() => setTapSyncOpen(false)}
          />

          {typeof document !== "undefined" &&
            createPortal(
              <div className="relative z-[110]">
                <RangeReanchorModal
                  open={reanchorOpen}
                  lines={lines}
                  defaultStartIdx={editingIdx ?? 0}
                  currentTimeMs={Math.round(activeSec * 1000)}
                  onApply={(nextLines, summary) => {
                    setLines(nextLines);
                    setDirty(true);
                    setReanchorOpen(false);
                    notify(summary, "success");
                  }}
                  onClose={() => setReanchorOpen(false)}
                />
              </div>,
              document.body
            )}
        </>
      )}
    </div>
  );
};
