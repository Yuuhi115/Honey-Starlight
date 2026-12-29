import React, { useEffect, useState } from "react";
import {
  formatDuration,
  parseLrcText,
  parseSubtitleText,
  type LyricLine,
  type LyricsSearchCandidate,
  type LyricsSource,
} from "@honey-starlight/shared";
import { FileUp, Search, Sparkles } from "lucide-react";
import { lyricsPickLrcFile } from "../lib/lyricsBridge";
import { isTauriMobile } from "../lib/mobileBridge";
import { useAuth } from "../state/AuthContext";
import { useToast } from "../state/ToastContext";
import { BottomSheet } from "./BottomSheet";

interface MobileLyricsSearchSheetProps {
  open: boolean;
  onClose: () => void;
  defaultTitle: string;
  defaultArtist: string;
  onImport: (lines: LyricLine[], source: LyricsSource) => void;
}

export const MobileLyricsSearchSheet: React.FC<MobileLyricsSearchSheetProps> = ({
  open,
  onClose,
  defaultTitle,
  defaultArtist,
  onImport,
}) => {
  const { api } = useAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState<"search" | "paste">("search");
  const [title, setTitle] = useState(defaultTitle);
  const [artist, setArtist] = useState(defaultArtist);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<LyricsSearchCandidate[]>([]);
  const [pasteText, setPasteText] = useState("");

  useEffect(() => {
    if (open) {
      setTitle(defaultTitle);
      setArtist(defaultArtist);
      setResults([]);
    }
  }, [defaultArtist, defaultTitle, open]);

  const handleSearch = async () => {
    if (!title.trim()) {
      notify("请输入歌名关键词", "info");
      return;
    }
    setSearching(true);
    try {
      const qs = new URLSearchParams({
        title: title.trim(),
        artist: artist.trim(),
        provider: "all",
      });
      const res = await api.get<{ items: LyricsSearchCandidate[] }>(
        `/api/v1/lyrics/search?${qs.toString()}`
      );
      setResults(res.items || []);
      if (!res.items?.length) {
        notify("未检索到匹配歌词，可尝试修改原唱名或用 BYOK AI 生成", "info");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "检索在线歌词失败", "error");
    } finally {
      setSearching(false);
    }
  };

  const applyCandidate = (item: LyricsSearchCandidate) => {
    if (!item.lines || item.lines.length === 0) {
      notify("该候选歌词内容为空", "info");
      return;
    }
    onImport(item.lines, item.provider === "netease" ? "netease" : "lrclib");
    notify(`已导入「${item.title}」(${item.lines.length} 行)`, "success");
    onClose();
  };

  const handlePickFile = async () => {
    if (!isTauriMobile()) {
      notify("从本机选择 .lrc 文件仅在 Android 客户端可用", "info");
      return;
    }
    try {
      const res = await lyricsPickLrcFile();
      if (res.cancelled || !res.content) return;
      const lower = (res.filename || "").toLowerCase();
      const lines =
        lower.endsWith(".srt") || lower.endsWith(".vtt")
          ? parseSubtitleText(res.content)
          : parseLrcText(res.content);
      if (lines.length === 0) {
        notify("文件内容为空或格式不支持", "error");
        return;
      }
      onImport(lines, "manual");
      notify(`已导入 ${res.filename || "歌词文件"}（${lines.length} 行）`, "success");
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : "读取歌词文件失败", "error");
    }
  };

  const handleImportPaste = () => {
    if (!pasteText.trim()) return;
    const isSub = pasteText.includes("-->");
    const lines = isSub ? parseSubtitleText(pasteText) : parseLrcText(pasteText);
    if (lines.length === 0) {
      notify("未识别到有效歌词内容", "error");
      return;
    }
    onImport(lines, "manual");
    notify(`已导入 ${lines.length} 行歌词`, "success");
    setPasteText("");
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="搜在线歌词 / 导入 LRC"
      subtitle="支持网易云三轨（原+译+音）、LRCLIB 与本地 .lrc/.srt 文件"
      maxHeightClass="max-h-[86vh]"
    >
      <div className="space-y-3.5 pb-4">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setTab("search")}
            className={`min-h-[40px] rounded-xl text-xs font-semibold ${
              tab === "search"
                ? "bg-[var(--accent-honey)] text-white"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            网易云 / LRCLIB 检索
          </button>
          <button
            type="button"
            onClick={() => setTab("paste")}
            className={`min-h-[40px] rounded-xl text-xs font-semibold ${
              tab === "paste"
                ? "bg-[var(--accent-honey)] text-white"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            导入 .lrc 文件 / 粘贴
          </button>
        </div>

        {tab === "search" ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="歌名（如 砂の惑星）"
                className="h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
              />
              <input
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="原唱（可选）"
                className="h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
              />
            </div>
            <button
              type="button"
              disabled={searching}
              onClick={() => void handleSearch()}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-honey)] text-xs font-semibold text-white disabled:opacity-60"
            >
              <Search size={14} /> {searching ? "正在检索网易云 & LRCLIB..." : "开始检索在线歌词"}
            </button>

            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {results.map((item, idx) => (
                <button
                  key={`${item.provider}-${item.title}-${idx}`}
                  type="button"
                  onClick={() => applyCandidate(item)}
                  className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-3 text-left active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {item.title}
                    </span>
                    <span className="shrink-0 rounded-full bg-[var(--accent-honey-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-honey)]">
                      {item.provider === "netease" ? "网易云" : "LRCLIB"}
                      {item.has_translation ? " · 译" : ""}
                      {item.has_romaji ? " · 音" : ""}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                    {item.artist}
                    {item.duration_sec ? ` · ${formatDuration(item.duration_sec)}` : ""} ·{" "}
                    {item.lines.length} 行{item.synced ? "（含时间轴）" : "（纯文本）"}
                  </p>
                  {item.lines[0]?.text && (
                    <p className="mt-1 line-clamp-2 text-[10px] text-[var(--text-secondary)] opacity-80">
                      {item.lines.slice(0, 2).map((l) => l.text).join(" / ")}
                    </p>
                  )}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => void handlePickFile()}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent-honey-soft)] text-xs font-semibold text-[var(--accent-honey)]"
            >
              <FileUp size={15} /> 从手机选择 .lrc / .srt / .txt 文件
            </button>
            <textarea
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="或者直接在此粘贴 LRC 歌词、SRT 字幕或纯文本歌词（每行一句）..."
              className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-3 text-xs outline-none"
            />
            <button
              type="button"
              onClick={handleImportPaste}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl bg-[var(--accent-honey)] text-xs font-semibold text-white"
            >
              <Sparkles size={14} /> 解析并导入编辑器
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
