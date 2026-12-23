import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ByokLyricsModal,
  formatLyricTime,
  parseLyricTime,
  RangeReanchorModal,
  type LyricLine,
  type LyricsSource,
  type PaginatedResponse,
  type PlayTicketResponse,
  type TrackLyricsResponse,
  type TrackSummary,
} from "@honey-starlight/shared";
import { ArrowUpDown, Plus, Save, Search, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";
import { LyricsAudioBar } from "../components/LyricsAudioBar";
import { LyricsPreviewPane } from "../components/LyricsPreviewPane";
import { LyricsSearchModal } from "../components/LyricsSearchModal";
import { getByokLyricsProgressAdmin, invokeByokGenerateLyricsAdmin } from "../lib/adminDesktop";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

type LyricsTrackFilter = "all" | "original_cover" | "live_stream" | "missing";

export const LyricsPage: React.FC = () => {
  const { api } = useAdminAuth();
  const { notify } = useToast();

  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [query, setQuery] = useState("");
  const [trackFilter, setTrackFilter] = useState<LyricsTrackFilter>("all");
  const [selected, setSelected] = useState<TrackSummary | null>(null);

  const [lines, setLines] = useState<LyricLine[]>([]);
  const [offsetMs, setOffsetMs] = useState(0);
  const [source, setSource] = useState<LyricsSource>("manual");
  const [shiftInput, setShiftInput] = useState("0");
  const [selectedRow, setSelectedRow] = useState(0);
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showByok, setShowByok] = useState(false);
  const [showReanchor, setShowReanchor] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [rate, setRate] = useState(1);
  const [tapMode, setTapMode] = useState(false);

  const loadTracks = useCallback(async () => {
    try {
      const res = await api.get<PaginatedResponse<TrackSummary>>(
        "/api/v1/admin/tracks?page=1&page_size=200&status=all"
      );
      setTracks(res.items);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载曲库失败", "error");
    }
  }, [api, notify]);

  useEffect(() => {
    void loadTracks();
  }, [loadTracks]);

  const filteredTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter((t) => {
      const isLive = t.release_type === "stream_cut" || t.release_type === "live" || t.category === "live";
      if (trackFilter === "original_cover" && isLive) return false;
      if (trackFilter === "live_stream" && !isLive) return false;
      if (trackFilter === "missing" && t.has_lyrics) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.original_artist ?? "").toLowerCase().includes(q)
      );
    });
  }, [tracks, query, trackFilter]);

  const selectTrack = async (track: TrackSummary) => {
    setSelected(track);
    setTapMode(false);
    setPlaying(false);
    setCurrentTimeSec(0);
    setDurationSec(track.duration_sec || 0);
    setStreamUrl(null);
    setSelectedRow(0);

    setLoadingLyrics(true);
    try {
      const lyr = await api.get<TrackLyricsResponse>(`/api/v1/tracks/${track.id}/lyrics`);
      setLines(lyr.lines ?? []);
      setOffsetMs(lyr.offset_ms ?? 0);
      setSource(lyr.source ?? "manual");

      if (track.audio_size_bytes > 0) {
        const ticket = await api.post<PlayTicketResponse>(`/api/v1/tracks/${track.id}/play-ticket`);
        setStreamUrl(api.resolveStreamUrl(ticket.stream_url));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "读取歌词失败", "error");
    } finally {
      setLoadingLyrics(false);
    }
  };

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
  }, [selected, streamUrl]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !streamUrl) return;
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

  const changeRate = (next: number) => {
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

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

  const updateLine = (idx: number, patch: Partial<LyricLine>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const applyShift = () => {
    const delta = Number(shiftInput);
    if (!Number.isFinite(delta) || delta === 0) return;
    setLines((prev) => prev.map((l) => ({ ...l, time_ms: Math.max(0, Math.round(l.time_ms + delta)) })));
    notify(`已将全部时间戳平移 ${delta > 0 ? "+" : ""}${delta}ms`, "info");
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

      const saved = await api.put<TrackLyricsResponse>(`/api/v1/admin/tracks/${selected.id}/lyrics`, {
        offset_ms: Math.round(offsetMs),
        source,
        lines: cleaned,
      });
      setLines(saved.lines);
      setTracks((prev) => prev.map((t) => (t.id === selected.id ? { ...t, has_lyrics: saved.has_lyrics } : t)));
      setSelected((prev) => (prev ? { ...prev, has_lyrics: saved.has_lyrics } : null));
      notify(`歌词已保存至云端（共 ${saved.lines.length} 行）`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存歌词失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selected || !confirm(`确定清空「${selected.title}」的云端歌词吗？`)) return;
    try {
      await api.delete(`/api/v1/admin/tracks/${selected.id}/lyrics`);
      setLines([]);
      setOffsetMs(0);
      setTracks((prev) => prev.map((t) => (t.id === selected.id ? { ...t, has_lyrics: false } : t)));
      notify("已清空云端歌词", "info");
    } catch (err) {
      notify(err instanceof Error ? err.message : "清空失败", "error");
    }
  };

  return (
    <div className="flex h-[calc(100vh-3.5rem)] gap-4">
      <div className="hs-glass flex w-72 shrink-0 flex-col rounded-2xl p-3">
        <h2 className="mb-2 text-sm font-bold text-[var(--text-primary)]">歌词工作室（全类型 · 含歌回）</h2>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索曲名或原唱..."
          className="mb-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
        />
        <div className="mb-2 grid grid-cols-4 gap-1 text-[10px]">
          {(
            [
              { id: "all", label: "全部" },
              { id: "original_cover", label: "原创/翻唱" },
              { id: "live_stream", label: "歌回/现场" },
              { id: "missing", label: "待配词" },
            ] as { id: LyricsTrackFilter; label: string }[]
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setTrackFilter(f.id)}
              className={`rounded-lg py-1 font-medium transition ${
                trackFilter === f.id
                  ? "bg-[var(--accent-honey)] text-[#120d05]"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {filteredTracks.map((t) => {
            const isLive =
              t.release_type === "stream_cut" || t.release_type === "live" || t.category === "live";
            return (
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
                  <span className="truncate">
                    {isLive ? "歌回/现场" : t.original_artist || t.category}
                  </span>
                  {t.has_lyrics ? (
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-300">已有歌词</span>
                  ) : (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">待配歌词</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {!selected ? (
          <div className="hs-glass flex flex-1 items-center justify-center rounded-2xl text-sm text-[var(--text-secondary)]">
            请在左侧选择任意曲目（含原创、翻唱与歌回切片）开始配置歌词
          </div>
        ) : (
          <>
            <div className="hs-glass flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[var(--text-primary)]">{selected.title}</p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  来源：{source} · 共 {lines.length} 行 {loadingLyrics ? "· 读取中..." : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setShowSearch(true)} className="flex items-center gap-1 rounded-xl bg-[var(--accent-honey)] px-3 py-1.5 font-semibold text-[#120d05]">
                  <Search size={13} /> 检索 / 导入歌词
                </button>
                <button
                  type="button"
                  onClick={() => setShowByok(true)}
                  className="flex items-center gap-1 rounded-xl bg-[var(--accent-honey-soft)] px-3 py-1.5 font-medium text-[var(--accent-honey)] hover:brightness-110"
                  title="用本机 BYOK AI 识别歌回歌词、笑场与口播，输出网易云三轨规范纯文本"
                >
                  <Sparkles size={13} /> AI 歌回三轨
                </button>
                <button
                  type="button"
                  disabled={lines.length === 0}
                  onClick={() => setShowReanchor(true)}
                  className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-[var(--text-secondary)] hover:border-[var(--accent-honey)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <SlidersHorizontal size={12} /> 区间重锚定
                </button>
                <div className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1">
                  <span className="text-[11px] text-[var(--text-secondary)]">平移ms</span>
                  <input value={shiftInput} onChange={(e) => setShiftInput(e.target.value)} className="w-14 bg-transparent text-center font-mono text-[var(--text-primary)] outline-none" />
                  <button type="button" onClick={applyShift} className="rounded bg-[var(--accent-honey-soft)] px-1.5 py-0.5 text-[11px] text-[var(--accent-honey)]">应用</button>
                </div>
                <button type="button" onClick={() => setLines((p) => [...p].sort((a, b) => a.time_ms - b.time_ms))} className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  <ArrowUpDown size={12} /> 排序
                </button>
                <button type="button" onClick={() => void handleDelete()} className="flex items-center gap-1 rounded-xl border border-[var(--status-danger)]/40 px-2.5 py-1.5 text-[var(--status-danger)]">
                  <Trash2 size={12} /> 清空
                </button>
                <button type="button" disabled={saving} onClick={() => void handleSave()} className="flex items-center gap-1 rounded-xl bg-emerald-500 px-3.5 py-1.5 font-semibold text-[#061a10] disabled:opacity-50">
                  <Save size={13} /> {saving ? "保存中..." : "保存至云端"}
                </button>
              </div>
            </div>

            <LyricsAudioBar
              audioRef={audioRef}
              streamUrl={streamUrl}
              playing={playing}
              currentTimeSec={currentTimeSec}
              durationSec={durationSec}
              rate={rate}
              tapMode={tapMode}
              onTogglePlay={togglePlay}
              onRewind3s={() => seekSec(currentTimeSec - 3)}
              onRateChange={changeRate}
              onSeekSec={seekSec}
              onToggleTapMode={() => setTapMode((v) => !v)}
              onStampCurrentRow={stampCurrentRow}
              onStepBackAndRewind={() => {
                setSelectedRow((idx) => Math.max(0, idx - 1));
                seekSec(currentTimeSec - 1.5);
              }}
            />

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 xl:grid-cols-3">
              <div className="hs-glass flex min-h-0 flex-col rounded-2xl p-3 xl:col-span-2">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                    <span>全局偏移 (ms)：</span>
                    <input
                      type="number"
                      step={100}
                      value={offsetMs}
                      onChange={(e) => setOffsetMs(Number(e.target.value) || 0)}
                      className="w-20 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[var(--text-primary)]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setLines((p) => [...p, { time_ms: Math.round(currentTimeSec * 1000), text: "", translation: null, romaji: null }])}
                    className="flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-[var(--accent-honey)] hover:bg-[var(--accent-honey-soft)]"
                  >
                    <Plus size={12} /> 新增一行
                  </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)]">
                      <tr>
                        <th className="w-24 px-2 py-1.5 text-left">时间</th>
                        <th className="px-2 py-1.5 text-left">日文原文</th>
                        <th className="px-2 py-1.5 text-left">中文译文</th>
                        <th className="px-2 py-1.5 text-left">罗马音（可选）</th>
                        <th className="w-10 px-1 py-1.5" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {lines.map((line, idx) => (
                        <tr
                          key={idx}
                          onClick={() => setSelectedRow(idx)}
                          className={selectedRow === idx ? "bg-[var(--accent-honey-soft)]/50" : "hover:bg-[var(--bg-elevated)]/40"}
                        >
                          <td className="px-1.5 py-1">
                            <input
                              defaultValue={formatLyricTime(line.time_ms)}
                              key={`${idx}-${line.time_ms}`}
                              onBlur={(e) => {
                                const parsed = parseLyricTime(e.target.value);
                                if (parsed !== null) updateLine(idx, { time_ms: parsed });
                              }}
                              className="w-20 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-1 font-mono text-[11px] text-[var(--accent-honey)]"
                            />
                          </td>
                          <td className="px-1.5 py-1">
                            <input value={line.text} onChange={(e) => updateLine(idx, { text: e.target.value })} className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-[var(--text-primary)] focus:border-[var(--accent-honey)] focus:bg-[var(--bg-elevated)]" />
                          </td>
                          <td className="px-1.5 py-1">
                            <input value={line.translation ?? ""} onChange={(e) => updateLine(idx, { translation: e.target.value || null })} placeholder="中文译文" className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-[var(--text-secondary)] focus:border-[var(--accent-honey)] focus:bg-[var(--bg-elevated)]" />
                          </td>
                          <td className="px-1.5 py-1">
                            <input value={line.romaji ?? ""} onChange={(e) => updateLine(idx, { romaji: e.target.value || null })} placeholder="Romaji" className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-[var(--text-secondary)] focus:border-[var(--accent-honey)] focus:bg-[var(--bg-elevated)]" />
                          </td>
                          <td className="px-1 py-1 text-center">
                            <button type="button" onClick={() => setLines((p) => p.filter((_, i) => i !== idx))} className="text-[var(--text-secondary)] hover:text-[var(--status-danger)]">
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <LyricsPreviewPane
                lines={lines}
                currentTimeMs={currentTimeSec * 1000}
                offsetMs={offsetMs}
                onSeekMs={(ms) => seekSec(ms / 1000)}
              />
            </div>
          </>
        )}
      </div>

      {showSearch && selected && (
        <LyricsSearchModal
          api={api}
          track={selected}
          onClose={() => setShowSearch(false)}
          onImport={(imported, src) => {
            setLines(imported);
            setSource(src);
            setSelectedRow(0);
            notify(`已导入 ${imported.length} 行歌词（来源：${src}），请试听核对后点击保存`, "success");
          }}
        />
      )}

      {selected && (
        <ByokLyricsModal
          open={showByok}
          storageKey="hs_admin_byok_ai_config_v1"
          trackTitle={selected.title}
          originalArtist={selected.original_artist}
          onGenerate={({ config, referenceLyrics }) => {
            if (!streamUrl) {
              return Promise.reject(new Error("当前曲目尚无可用音频流，请先上传音频后再生成"));
            }
            return invokeByokGenerateLyricsAdmin({
              config,
              trackTitle: selected.title,
              originalArtist: selected.original_artist,
              referenceLyrics,
              audioUrl: streamUrl,
            });
          }}
          onPollProgress={getByokLyricsProgressAdmin}
          onImport={(imported, mode) => {
            setLines((prev) => (mode === "append" ? [...prev, ...imported] : imported));
            setSource("ai_byok");
            if (mode === "replace") setSelectedRow(0);
            setTapMode(true);
            notify(
              `已导入 ${imported.length} 行 AI 三轨歌回脚本并开启打点：按 Space 打点，Backspace 回退并倒带 1.5s`,
              "success"
            );
          }}
          onClose={() => setShowByok(false)}
        />
      )}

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
    </div>
  );
};
