import React, { useState } from "react";
import {
  formatDuration,
  mergeBilingualLrc,
  parseLrcText,
  parseSubtitleText,
  type ApiClient,
  type LyricLine,
  type LyricsProvider,
  type LyricsSearchCandidate,
  type LyricsSource,
  type TrackSummary,
} from "@honey-starlight/shared";
import { FileText, Globe, Laptop, Search, X, Youtube } from "lucide-react";
import {
  fetchYouTubeSubtitlesLocal,
  isTauriDesktop,
  loadToolConfig,
  type SubtitleFileResult,
} from "../lib/adminDesktop";
import { searchLyricsLocalDirect } from "../lib/localLyricsSearch";

interface LyricsSearchModalProps {
  api: ApiClient;
  track: TrackSummary;
  onClose: () => void;
  onImport: (lines: LyricLine[], source: LyricsSource) => void;
}

export const LyricsSearchModal: React.FC<LyricsSearchModalProps> = ({
  api,
  track,
  onClose,
  onImport,
}) => {
  const desktop = isTauriDesktop();
  const [tab, setTab] = useState<"online" | "youtube" | "paste">("online");
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.original_artist || "");
  const [provider, setProvider] = useState<LyricsProvider>("all");
  const [channel, setChannel] = useState<"backend" | "local">("backend");
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<LyricsSearchCandidate[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const [ytUrl, setYtUrl] = useState(track.source_url ?? "");
  const [ytSubs, setYtSubs] = useState<SubtitleFileResult[]>([]);
  const [ytLoading, setYtLoading] = useState(false);

  const [pasteMain, setPasteMain] = useState("");
  const [pasteTrans, setPasteTrans] = useState("");
  const [pasteRoma, setPasteRoma] = useState("");

  const handleOnlineSearch = async () => {
    if (!title.trim()) {
      setMsg("请输入曲名关键词");
      return;
    }
    setSearching(true);
    setMsg(null);
    setCandidates([]);
    try {
      if (channel === "local") {
        if (!desktop) {
          throw new Error("本机直连需在管理员桌面端 .exe 中使用");
        }
        const cfg = loadToolConfig();
        const res = await searchLyricsLocalDirect(title, artist, provider, cfg.proxyUrl);
        setCandidates(res.items);
        if (res.items.length === 0) {
          setMsg(res.warnings.join("；") || "本机直连未检索到匹配歌词，可尝试简化歌名或切换源");
        } else if (res.warnings.length > 0) {
          setMsg(res.warnings.join("；"));
        }
      } else {
        const qs = new URLSearchParams({
          title: title.trim(),
          provider,
        });
        if (artist.trim()) qs.set("artist", artist.trim());
        const res = await api.get<{ items: LyricsSearchCandidate[] }>(
          `/api/v1/admin/lyrics/search?${qs.toString()}`
        );
        setCandidates(res.items ?? []);
        if (!res.items || res.items.length === 0) {
          setMsg("未检索到候选歌词，可尝试清空原唱名或切换到「本机直连」兜底");
        }
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  const handleFetchYtSubs = async () => {
    if (!ytUrl.trim()) {
      setMsg("请填入 YouTube 视频链接");
      return;
    }
    setYtLoading(true);
    setMsg(null);
    setYtSubs([]);
    try {
      const cfg = loadToolConfig();
      const subs = await fetchYouTubeSubtitlesLocal(cfg, ytUrl.trim());
      setYtSubs(subs);
      if (subs.length === 0) {
        setMsg("该视频未检测到可用字幕轨（ja/zh/en）");
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setYtLoading(false);
    }
  };

  const handleImportPaste = () => {
    const main = pasteMain.trim();
    if (!main) {
      setMsg("请粘贴主歌词（LRC 或纯文本）");
      return;
    }
    const lines =
      pasteTrans.trim() || pasteRoma.trim()
        ? mergeBilingualLrc(main, pasteTrans.trim() || null, pasteRoma.trim() || null)
        : parseLrcText(main);
    if (lines.length === 0) {
      setMsg("未解析到有效歌词行");
      return;
    }
    onImport(lines, "manual");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="hs-glass flex max-h-[86vh] w-full max-w-3xl flex-col rounded-2xl p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)]">多源歌词检索与导入</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              当前曲目：{track.title} {track.original_artist ? `· 原唱 ${track.original_artist}` : ""}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]">
            <X size={16} />
          </button>
        </div>

        <div className="mb-4 flex gap-2 border-b border-[var(--border-subtle)] pb-3 text-xs">
          <button
            type="button"
            onClick={() => { setTab("online"); setMsg(null); }}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${tab === "online" ? "bg-[var(--accent-honey)] text-[#120d05]" : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"}`}
          >
            <Search size={13} /> 在线检索（网易云 / LRCLIB）
          </button>
          <button
            type="button"
            onClick={() => { setTab("youtube"); setMsg(null); }}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${tab === "youtube" ? "bg-[var(--accent-honey)] text-[#120d05]" : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"}`}
          >
            <Youtube size={13} /> YouTube 字幕提取
          </button>
          <button
            type="button"
            onClick={() => { setTab("paste"); setMsg(null); }}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${tab === "paste" ? "bg-[var(--accent-honey)] text-[#120d05]" : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"}`}
          >
            <FileText size={13} /> 手动粘贴 LRC / 文本
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {tab === "online" && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="曲名（建议填原曲日文名）" className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]" />
                <input value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="原唱歌手（可选，查不到可留空）" className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]" />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <select value={provider} onChange={(e) => setProvider(e.target.value as LyricsProvider)} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)]">
                    <option value="all">全部源（网易云优先 → LRCLIB）</option>
                    <option value="netease">仅网易云（常含日中+罗马音）</option>
                    <option value="lrclib">仅 LRCLIB</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setChannel(channel === "backend" ? "local" : "backend")}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 ${channel === "local" ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]" : "border-[var(--border-subtle)] text-[var(--text-secondary)]"}`}
                    title="切换走阿里云后端代理，或走本机香港网络/代理直连"
                  >
                    {channel === "local" ? <Laptop size={13} /> : <Globe size={13} />}
                    {channel === "local" ? "通道：本机直连（兜底）" : "通道：阿里云后端"}
                  </button>
                </div>
                <button type="button" disabled={searching} onClick={() => void handleOnlineSearch()} className="rounded-xl bg-[var(--accent-honey)] px-4 py-1.5 font-semibold text-[#120d05] disabled:opacity-50">
                  {searching ? "检索中..." : "开始检索"}
                </button>
              </div>

              {msg && <p className="rounded-lg bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--accent-honey)]">{msg}</p>}

              <div className="space-y-2">
                {candidates.map((item, idx) => (
                  <div key={`${item.provider}-${idx}`} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${item.provider === "netease" ? "bg-rose-500/20 text-rose-300" : "bg-sky-500/20 text-sky-300"}`}>
                          {item.provider === "netease" ? "网易云" : "LRCLIB"}
                        </span>
                        <span className="truncate text-xs font-semibold text-[var(--text-primary)]">{item.title}</span>
                        <span className="text-[11px] text-[var(--text-secondary)]">· {item.artist}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-2 text-[10px] text-[var(--text-secondary)]">
                        <span>{item.lines.length} 行</span>
                        {item.duration_sec ? <span>时长 {formatDuration(item.duration_sec)}</span> : null}
                        {item.synced && <span className="text-emerald-400">带时间轴</span>}
                        {item.has_translation && <span className="text-[var(--accent-honey)]">含中文译文</span>}
                        {item.has_romaji && <span className="text-violet-300">含罗马音</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onImport(item.lines, item.provider);
                        onClose();
                      }}
                      className="shrink-0 rounded-lg bg-[var(--accent-honey)] px-3 py-1.5 text-xs font-semibold text-[#120d05]"
                    >
                      填入编辑器
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "youtube" && (
            <div className="space-y-3 text-xs">
              <div className="flex gap-2">
                <input value={ytUrl} onChange={(e) => setYtUrl(e.target.value)} placeholder="粘贴 YouTube 原曲/翻唱视频链接" className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]" />
                <button type="button" disabled={ytLoading || !desktop} onClick={() => void handleFetchYtSubs()} className="rounded-xl bg-[var(--accent-honey)] px-4 py-2 font-semibold text-[#120d05] disabled:opacity-50">
                  {ytLoading ? "拉取中..." : "本地拉取字幕"}
                </button>
              </div>
              {!desktop && <p className="text-[var(--status-danger)]">YouTube 字幕提取依赖本地 yt-dlp，请在管理员桌面端 .exe 中使用。</p>}
              {msg && <p className="rounded-lg bg-[var(--bg-elevated)] px-3 py-2 text-[var(--accent-honey)]">{msg}</p>}
              <div className="space-y-2">
                {ytSubs.map((sub) => (
                  <div key={sub.filename} className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-3">
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">{sub.filename}</p>
                      <p className="text-[11px] text-[var(--text-secondary)]">语言轨：{sub.lang} · 约 {parseSubtitleText(sub.content).length} 行</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onImport(parseSubtitleText(sub.content), "youtube_sub");
                        onClose();
                      }}
                      className="rounded-lg bg-[var(--accent-honey)] px-3 py-1.5 font-semibold text-[#120d05]"
                    >
                      导入字幕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "paste" && (
            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-[var(--text-secondary)]">日文原文 LRC（或直接粘贴双语同时间戳 LRC / 纯文本）</label>
                <textarea rows={6} value={pasteMain} onChange={(e) => setPasteMain(e.target.value)} placeholder="[00:12.45]夜空に溶ける声" className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]" />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[var(--text-secondary)]">中文译文 LRC（可选，按时间戳自动合并）</label>
                  <textarea rows={4} value={pasteTrans} onChange={(e) => setPasteTrans(e.target.value)} placeholder="[00:12.45]融化在夜空中的声音" className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]" />
                </div>
                <div>
                  <label className="mb-1 block text-[var(--text-secondary)]">罗马音 LRC（可选）</label>
                  <textarea rows={4} value={pasteRoma} onChange={(e) => setPasteRoma(e.target.value)} placeholder="[00:12.45]Yozora ni tokeru koe" className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]" />
                </div>
              </div>
              {msg && <p className="text-[var(--accent-honey)]">{msg}</p>}
              <div className="flex justify-end">
                <button type="button" onClick={handleImportPaste} className="rounded-xl bg-[var(--accent-honey)] px-4 py-2 font-semibold text-[#120d05]">
                  解析并填入编辑器
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
