import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ByokLyricsModal,
  findActiveLyricIndex,
  formatDuration,
  formatLyricTime,
  parseLyricTime,
  RangeReanchorModal,
  type LyricLine,
  type LyricsSource,
  type LocalTrackRecord,
} from "@honey-starlight/shared";
import { ArrowUpDown, Keyboard, Pause, Play, Plus, RotateCcw, Save, Search, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";
import { getByokLyricsProgress, invokeByokGenerateLyrics } from "../lib/desktopLyricsBridge";
import {
  convertLocalFileSrc,
  localDeleteLyrics,
  localGetLyrics,
  localSaveLyrics,
} from "../lib/localDesktop";
import { useLocalLibrary } from "../state/LocalLibraryContext";
import { useToast } from "../state/ToastContext";
import { LocalLyricsSearchModal } from "./LocalLyricsSearchModal";

interface LocalLyricsStudioTabProps {
  initialTrackId?: string | null;
}

export const LocalLyricsStudioTab: React.FC<LocalLyricsStudioTabProps> = ({ initialTrackId }) => {
  const { localTracks, refreshLocalLibrary } = useLocalLibrary();
  const { notify } = useToast();

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<LocalTrackRecord | null>(null);
  const [lines, setLines] = useState<LyricLine[]>([]);
  const [offsetMs, setOffsetMs] = useState(0);
  const [source, setSource] = useState<LyricsSource>("manual");
  const [shiftInput, setShiftInput] = useState("0");
  const [selectedRow, setSelectedRow] = useState(0);
  const [saving, setSaving] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showByok, setShowByok] = useState(false);
  const [showReanchor, setShowReanchor] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [rate, setRate] = useState(1);
  const [tapMode, setTapMode] = useState(false);

  const filteredTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return localTracks;
    return localTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.original_artist ?? "").toLowerCase().includes(q)
    );
  }, [localTracks, query]);

  const selectTrack = useCallback(
    async (track: LocalTrackRecord) => {
      setSelected(track);
      setTapMode(false);
      setPlaying(false);
      setCurrentTimeSec(0);
      setDurationSec(track.duration_sec || 0);
      setSelectedRow(0);
      setAudioUrl(convertLocalFileSrc(track.audio_path));
      try {
        const rec = await localGetLyrics(track.id);
        setLines(rec?.lines ?? []);
        setOffsetMs(rec?.offset_ms ?? 0);
        setSource(rec?.source ?? "manual");
      } catch (err) {
        notify(err instanceof Error ? err.message : "读取本机歌词失败", "error");
      }
    },
    [notify]
  );

  useEffect(() => {
    if (!initialTrackId) return;
    const matched = localTracks.find((t) => t.id === initialTrackId);
    if (matched && selected?.id !== matched.id) {
      void selectTrack(matched);
    }
  }, [initialTrackId, localTracks, selectTrack, selected?.id]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => setCurrentTimeSec(el.currentTime);
    const onMeta = () => setDurationSec(el.duration || selected?.duration_sec || 0);
    const onEnd = () => setPlaying(false);
    el.addEventListener("timeupdate", onTime);
    el.addEventListener("loadedmetadata", onMeta);
    el.addEventListener("ended", onEnd);
    return () => {
      el.removeEventListener("timeupdate", onTime);
      el.removeEventListener("loadedmetadata", onMeta);
      el.removeEventListener("ended", onEnd);
    };
  }, [selected, audioUrl]);

  const stampCurrentRow = useCallback(() => {
    const ms = Math.round((audioRef.current?.currentTime ?? currentTimeSec) * 1000);
    setLines((prev) => {
      if (selectedRow < 0 || selectedRow >= prev.length) return prev;
      const next = [...prev];
      next[selectedRow] = { ...next[selectedRow], time_ms: ms };
      return next;
    });
    setSelectedRow((idx) => Math.min(idx + 1, Math.max(0, lines.length - 1)));
  }, [currentTimeSec, selectedRow, lines.length]);

  useEffect(() => {
    if (!tapMode) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Space") {
        e.preventDefault();
        stampCurrentRow();
      } else if (e.code === "Backspace" || e.code === "ArrowLeft") {
        e.preventDefault();
        setSelectedRow((idx) => Math.max(0, idx - 1));
        const el = audioRef.current;
        if (el) {
          const target = Math.max(0, el.currentTime - 1.5);
          el.currentTime = target;
          setCurrentTimeSec(target);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tapMode, stampCurrentRow]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (el.paused) {
      el.playbackRate = rate;
      void el.play();
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const seekSec = (sec: number) => {
    const el = audioRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(sec, durationSec || 9999));
    el.currentTime = clamped;
    setCurrentTimeSec(clamped);
  };

  const updateLine = (idx: number, patch: Partial<LyricLine>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const applyShift = () => {
    const delta = Number(shiftInput);
    if (!Number.isFinite(delta) || delta === 0) return;
    setLines((prev) => prev.map((l) => ({ ...l, time_ms: Math.max(0, Math.round(l.time_ms + delta)) })));
    notify(`已整体平移 ${delta > 0 ? "+" : ""}${delta}ms`, "info");
  };

  const handleSave = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const cleaned = lines
        .filter((l) => l.text.trim().length > 0)
        .map((l) => ({
          time_ms: Math.max(0, Math.round(l.time_ms)),
          text: l.text.trim(),
          translation: l.translation?.trim() || null,
          romaji: l.romaji?.trim() || null,
        }))
        .sort((a, b) => a.time_ms - b.time_ms);
      const saved = await localSaveLyrics(selected.id, Math.round(offsetMs), source, cleaned);
      setLines(saved.lines);
      await refreshLocalLibrary();
      notify(`本机歌词已保存（共 ${saved.lines.length} 行，仅存当前设备）`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存本机歌词失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (!selected || !confirm(`确定清空「${selected.title}」的本机歌词吗？`)) return;
    await localDeleteLyrics(selected.id);
    setLines([]);
    setOffsetMs(0);
    await refreshLocalLibrary();
    notify("已清空本机歌词", "info");
  };

  const activePreviewIdx = useMemo(
    () => findActiveLyricIndex(lines, currentTimeSec * 1000, offsetMs),
    [lines, currentTimeSec, offsetMs]
  );

  return (
    <div className="flex h-[calc(100vh-14.5rem)] min-h-[460px] gap-4">
      <div className="hs-glass flex w-64 shrink-0 flex-col rounded-2xl p-3">
        <p className="mb-1 text-xs font-semibold text-[var(--text-primary)]">本机曲目列表（仅限本机歌）</p>
        <p className="mb-2 text-[10px] text-[var(--text-secondary)]">
          云端曲目歌词由管理员统一维护，此处专用于本机曲库配词。
        </p>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索本机曲名..."
          className="mb-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs outline-none"
        />
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {filteredTracks.length === 0 ? (
            <p className="py-8 text-center text-[11px] text-[var(--text-secondary)]">
              暂无本机曲目，请先在「本地曲库」导入。
            </p>
          ) : (
            filteredTracks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void selectTrack(t)}
                className={`w-full rounded-xl px-2.5 py-2 text-left transition ${
                  selected?.id === t.id
                    ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                    : "hover:bg-[var(--bg-elevated)]"
                }`}
              >
                <p className="truncate text-xs font-medium text-[var(--text-primary)]">{t.title}</p>
                <div className="mt-0.5 flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                  <span className="truncate">{t.original_artist || t.artist}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 ${
                      t.has_lyrics
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {t.has_lyrics ? "已有歌词" : "待配歌词"}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {!selected ? (
          <div className="hs-glass flex flex-1 items-center justify-center rounded-2xl text-xs text-[var(--text-secondary)]">
            请从左侧选择一首本机曲目开始检索或编辑时间轴歌词。
          </div>
        ) : (
          <>
            <audio ref={audioRef} src={audioUrl ?? undefined} preload="metadata" className="hidden" />

            <div className="hs-glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3 text-xs">
              <div className="min-w-0">
                <p className="truncate font-semibold text-[var(--text-primary)]">{selected.title}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {selected.artist}
                  {selected.original_artist ? ` · 原唱: ${selected.original_artist}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSearch(true)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-star-soft)] px-3 py-1.5 font-medium text-[var(--accent-star)]"
                >
                  <Search size={12} /> 搜歌词 / 导入 .lrc
                </button>
                <button
                  type="button"
                  onClick={() => setShowByok(true)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-honey-soft)] px-3 py-1.5 font-medium text-[var(--accent-honey)] hover:brightness-110"
                  title="使用本机自备 AI API Key 识别歌回歌词、笑场与口播，输出三轨纯文本"
                >
                  <Sparkles size={12} /> AI 歌回三轨
                </button>
                <button
                  type="button"
                  disabled={lines.length === 0}
                  onClick={() => setShowReanchor(true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 hover:border-[var(--accent-honey)] disabled:opacity-40"
                  title="选中起止行做整体平移或双锚点线性重排"
                >
                  <SlidersHorizontal size={12} /> 区间重锚定
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) => [...prev, { time_ms: Math.round(currentTimeSec * 1000), text: "", translation: "", romaji: "" }])
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 hover:border-[var(--accent-honey)]"
                >
                  <Plus size={12} /> 加一行
                </button>
                <button
                  type="button"
                  onClick={() => setLines((prev) => [...prev].sort((a, b) => a.time_ms - b.time_ms))}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5"
                >
                  <ArrowUpDown size={12} /> 按时间排序
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-honey)] px-3.5 py-1.5 font-semibold text-[#0b1020] disabled:opacity-45"
                >
                  <Save size={12} /> {saving ? "保存中..." : "保存到本机"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleClear()}
                  className="rounded-xl p-1.5 text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                  title="清空本机歌词"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            <div className="hs-glass flex flex-wrap items-center gap-3 rounded-2xl px-4 py-2.5 text-xs">
              <button
                type="button"
                onClick={togglePlay}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-honey)] text-[#0b1020]"
              >
                {playing ? <Pause size={14} /> : <Play size={14} className="translate-x-0.5" />}
              </button>
              <button
                type="button"
                onClick={() => seekSec(currentTimeSec - 3)}
                className="rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[11px]"
              >
                <RotateCcw size={11} className="inline" /> -3s
              </button>
              <span className="tabular-nums w-10 text-right text-[11px]">{formatDuration(currentTimeSec)}</span>
              <input
                type="range"
                min={0}
                max={Math.max(durationSec, 1)}
                step={0.1}
                value={Math.min(currentTimeSec, Math.max(durationSec, 1))}
                onChange={(e) => seekSec(Number(e.target.value))}
                className="h-1.5 min-w-[120px] flex-1 accent-[var(--accent-honey)]"
              />
              <span className="tabular-nums w-10 text-[11px]">{formatDuration(durationSec)}</span>
              <select
                value={rate}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setRate(next);
                  if (audioRef.current) audioRef.current.playbackRate = next;
                }}
                className="rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[11px] outline-none"
              >
                {[0.5, 0.75, 1, 1.25, 1.5].map((r) => (
                  <option key={r} value={r}>
                    {r}x
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setTapMode((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  tapMode
                    ? "bg-[var(--accent-honey)] text-[#0b1020]"
                    : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                }`}
              >
                <Keyboard size={12} /> {tapMode ? "空格打点中" : "开启空格打点"}
              </button>
              <div className="flex items-center gap-1">
                <input
                  value={shiftInput}
                  onChange={(e) => setShiftInput(e.target.value)}
                  className="w-16 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] outline-none"
                  placeholder="±ms"
                />
                <button
                  type="button"
                  onClick={applyShift}
                  className="rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[11px] hover:text-[var(--accent-honey)]"
                >
                  整体平移
                </button>
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="hs-glass flex min-h-0 flex-col rounded-2xl p-3 lg:col-span-8">
                <div className="mb-1.5 grid grid-cols-12 gap-2 px-2 text-[10px] text-[var(--text-secondary)]">
                  <span className="col-span-2">时间</span>
                  <span className="col-span-4">日文 / 原文</span>
                  <span className="col-span-3">中文译文</span>
                  <span className="col-span-2">罗马音</span>
                  <span className="col-span-1 text-right">删</span>
                </div>
                <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 text-xs">
                  {lines.map((line, idx) => (
                    <div
                      key={idx}
                      onClick={() => setSelectedRow(idx)}
                      className={`grid grid-cols-12 items-center gap-1.5 rounded-xl px-2 py-1 ${
                        selectedRow === idx ? "bg-[var(--accent-honey-soft)]" : "bg-[var(--bg-elevated)]/55"
                      }`}
                    >
                      <input
                        defaultValue={formatLyricTime(line.time_ms)}
                        key={`${idx}-${line.time_ms}`}
                        onBlur={(e) => {
                          const ms = parseLyricTime(e.target.value);
                          if (ms !== null) updateLine(idx, { time_ms: ms });
                        }}
                        className="col-span-2 rounded bg-black/20 px-1.5 py-1 font-mono text-[11px] outline-none"
                      />
                      <input
                        value={line.text}
                        onChange={(e) => updateLine(idx, { text: e.target.value })}
                        placeholder="原文"
                        className="col-span-4 rounded bg-black/20 px-2 py-1 text-[11px] outline-none"
                      />
                      <input
                        value={line.translation ?? ""}
                        onChange={(e) => updateLine(idx, { translation: e.target.value })}
                        placeholder="译文"
                        className="col-span-3 rounded bg-black/20 px-2 py-1 text-[11px] outline-none"
                      />
                      <input
                        value={line.romaji ?? ""}
                        onChange={(e) => updateLine(idx, { romaji: e.target.value })}
                        placeholder="罗马音"
                        className="col-span-2 rounded bg-black/20 px-2 py-1 text-[11px] outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 flex justify-end text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="hs-glass flex min-h-0 flex-col rounded-2xl p-3 lg:col-span-4">
                <p className="mb-2 text-xs font-semibold text-[var(--text-primary)]">实时滚动预览</p>
                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 py-4 text-center text-xs">
                  {lines.map((line, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => seekSec(Math.max(0, (line.time_ms - offsetMs) / 1000))}
                      className={`block w-full rounded-xl px-2 py-1.5 transition ${
                        idx === activePreviewIdx
                          ? "bg-[var(--accent-honey-soft)] font-semibold text-[var(--accent-honey)]"
                          : "text-[var(--text-secondary)] opacity-75 hover:opacity-100"
                      }`}
                    >
                      <p>{line.text || "…"}</p>
                      {line.romaji && <p className="text-[10px] opacity-75">{line.romaji}</p>}
                      {line.translation && <p className="text-[11px] opacity-85">{line.translation}</p>}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <LocalLyricsSearchModal
              open={showSearch}
              defaultTitle={selected.title}
              defaultArtist={selected.original_artist ?? ""}
              onClose={() => setShowSearch(false)}
              onImport={(imported, src) => {
                setLines(imported);
                setSource(src);
                setSelectedRow(0);
                notify(`已导入 ${imported.length} 行歌词，记得点击「保存到本机」`, "success");
              }}
            />

            <ByokLyricsModal
              open={showByok}
              storageKey="hs_player_byok_ai_config_v1"
              trackTitle={selected.title}
              originalArtist={selected.original_artist}
              onGenerate={({ config, referenceLyrics }) =>
                invokeByokGenerateLyrics({
                  config,
                  trackTitle: selected.title,
                  originalArtist: selected.original_artist,
                  referenceLyrics,
                  audioFilePath: selected.audio_path,
                })
              }
              onPollProgress={getByokLyricsProgress}
              onImport={(imported, mode) => {
                setLines((prev) => (mode === "append" ? [...prev, ...imported] : imported));
                setSource("ai_byok");
                if (mode === "replace") setSelectedRow(0);
                setTapMode(true);
                notify(
                  `已导入 ${imported.length} 行 AI 三轨文本并开启打点模式：按 Space 打点，Backspace 回退并倒带 1.5s`,
                  "success"
                );
              }}
              onClose={() => setShowByok(false)}
            />

            <RangeReanchorModal
              open={showReanchor}
              lines={lines}
              defaultStartIdx={selectedRow}
              currentTimeMs={Math.round(currentTimeSec * 1000)}
              onApply={(next, summary) => {
                setLines(next);
                notify(summary, "success");
              }}
              onClose={() => setShowReanchor(false)}
            />
          </>
        )}
      </div>
    </div>
  );
};
