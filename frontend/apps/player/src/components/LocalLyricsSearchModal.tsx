import React, { useState } from "react";
import {
  formatDuration,
  parseLrcText,
  type LyricLine,
  type LyricsProvider,
  type LyricsSearchCandidate,
  type LyricsSource,
} from "@honey-starlight/shared";
import { FileText, Globe, Laptop, Search, X } from "lucide-react";
import { searchLocalLyricsDirect } from "../lib/localDesktop";
import { useAuth } from "../state/AuthContext";
import { useToast } from "../state/ToastContext";

interface LocalLyricsSearchModalProps {
  open: boolean;
  defaultTitle: string;
  defaultArtist: string;
  defaultProxyUrl?: string;
  onClose: () => void;
  onImport: (lines: LyricLine[], source: LyricsSource) => void;
}

export const LocalLyricsSearchModal: React.FC<LocalLyricsSearchModalProps> = ({
  open,
  defaultTitle,
  defaultArtist,
  defaultProxyUrl = "",
  onClose,
  onImport,
}) => {
  const { api } = useAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState<"search" | "lrc">("search");
  const [title, setTitle] = useState(defaultTitle);
  const [artist, setArtist] = useState(defaultArtist);
  const [provider, setProvider] = useState<LyricsProvider>("all");
  const [channel, setChannel] = useState<"cloud_proxy" | "local_direct">("cloud_proxy");
  const [proxyUrl, setProxyUrl] = useState(defaultProxyUrl);
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<LyricsSearchCandidate[]>([]);
  const [lrcText, setLrcText] = useState("");

  if (!open) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSearching(true);
    setCandidates([]);
    try {
      if (channel === "cloud_proxy") {
        const params = new URLSearchParams({
          title: title.trim(),
          artist: artist.trim(),
          provider,
        });
        const res = await api.get<{ items: LyricsSearchCandidate[] }>(
          `/api/v1/lyrics/search?${params.toString()}`
        );
        setCandidates(res.items ?? []);
        if ((res.items ?? []).length === 0) {
          notify("未检索到候选歌词，可切换「本机直连」或手动导入 .lrc", "info");
        }
      } else {
        const { items, warnings } = await searchLocalLyricsDirect(
          title.trim(),
          artist.trim(),
          provider,
          proxyUrl.trim() || undefined
        );
        setCandidates(items);
        if (items.length === 0) {
          notify(warnings[0] || "本机直连未检索到歌词，可检查代理或尝试手动导入 .lrc", "info");
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "歌词检索失败", "error");
    } finally {
      setSearching(false);
    }
  };

  const handleImportLrc = () => {
    const parsed = parseLrcText(lrcText);
    if (parsed.length === 0) {
      notify("未能解析到有效歌词行，请检查粘贴内容", "error");
      return;
    }
    onImport(parsed, "manual");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="hs-glass flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl p-5 text-xs">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">本机曲目歌词检索与导入</h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              支持阿里云只读代理（网易云优先 + LRCLIB，不写库）、本机直连兜底与手动 .lrc 导入
            </p>
          </div>
          <button type="button" onClick={onClose}>
            <X size={16} className="text-[var(--text-secondary)]" />
          </button>
        </div>

        <div className="mb-3 flex gap-1.5">
          <button
            type="button"
            onClick={() => setTab("search")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium ${
              tab === "search"
                ? "bg-[var(--accent-honey)] text-[#0b1020]"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            <Search size={12} /> 在线检索
          </button>
          <button
            type="button"
            onClick={() => setTab("lrc")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium ${
              tab === "lrc"
                ? "bg-[var(--accent-honey)] text-[#0b1020]"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            <FileText size={12} /> 手动粘贴 / 导入 .lrc
          </button>
        </div>

        {tab === "search" ? (
          <>
            <form onSubmit={handleSearch} className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="曲名（必填）"
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
                />
                <input
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                  placeholder="原唱 / 歌手（可选）"
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
                />
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as LyricsProvider)}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
                >
                  <option value="all">网易云优先 + LRCLIB</option>
                  <option value="netease">仅网易云（含译文/罗马音）</option>
                  <option value="lrclib">仅 LRCLIB</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setChannel("cloud_proxy")}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                      channel === "cloud_proxy"
                        ? "bg-[var(--accent-star-soft)] text-[var(--accent-star)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <Globe size={12} /> 云端只读代理
                  </button>
                  <button
                    type="button"
                    onClick={() => setChannel("local_direct")}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 ${
                      channel === "local_direct"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <Laptop size={12} /> 本机直连兜底
                  </button>
                  {channel === "local_direct" && (
                    <input
                      value={proxyUrl}
                      onChange={(e) => setProxyUrl(e.target.value)}
                      placeholder="可选代理 http://127.0.0.1:7890"
                      className="w-48 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 outline-none"
                    />
                  )}
                </div>
                <button
                  type="submit"
                  disabled={searching}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-4 py-1.5 font-semibold text-[#0b1020] disabled:opacity-45"
                >
                  <Search size={12} /> {searching ? "检索中..." : "开始检索"}
                </button>
              </div>
            </form>

            <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
              {candidates.length === 0 ? (
                <p className="py-8 text-center text-[var(--text-secondary)]">
                  输入曲名与原唱后点击「开始检索」获取双语/罗马音候选歌词。
                </p>
              ) : (
                candidates.map((cand, idx) => (
                  <div
                    key={`${cand.provider}-${idx}-${cand.title}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-[var(--text-primary)]">
                        {cand.title} <span className="font-normal text-[var(--text-secondary)]">— {cand.artist}</span>
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="rounded bg-[var(--accent-honey-soft)] px-1.5 py-0.5 text-[var(--accent-honey)]">
                          {cand.provider === "netease" ? "网易云" : "LRCLIB"}
                        </span>
                        <span className="rounded bg-white/5 px-1.5 py-0.5 text-[var(--text-secondary)]">
                          {cand.lines.length} 行 · {cand.duration_sec ? formatDuration(cand.duration_sec) : "未知时长"}
                        </span>
                        {cand.has_translation && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-300">含译文</span>
                        )}
                        {cand.has_romaji && (
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-300">含罗马音</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onImport(cand.lines, cand.provider);
                        onClose();
                      }}
                      className="shrink-0 rounded-xl bg-[var(--accent-honey)] px-3 py-1.5 font-semibold text-[#0b1020]"
                    >
                      导入编辑器
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">粘贴 `.lrc` 时间轴文本或选择本地 `.lrc` 文件</span>
              <label className="cursor-pointer rounded-lg border border-[var(--border-strong)] px-2.5 py-1 hover:border-[var(--accent-honey)]">
                读取本地 .lrc 文件
                <input
                  type="file"
                  accept=".lrc,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    file.text().then(setLrcText).catch(() => undefined);
                  }}
                />
              </label>
            </div>
            <textarea
              rows={10}
              value={lrcText}
              onChange={(e) => setLrcText(e.target.value)}
              placeholder="[00:12.45] 夜空に溶ける声"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 font-mono text-[11px] outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleImportLrc}
                className="rounded-xl bg-[var(--accent-honey)] px-4 py-2 font-semibold text-[#0b1020]"
              >
                解析并导入编辑器
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
