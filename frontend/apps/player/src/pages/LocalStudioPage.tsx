import React, { useState } from "react";
import type { TrackSummary } from "@honey-starlight/shared";
import { FolderHeart, Scissors, Subtitles } from "lucide-react";
import { LocalLibraryTab } from "../components/LocalLibraryTab";
import { LocalLyricsStudioTab } from "../components/LocalLyricsStudioTab";
import { LocalSlicerTab } from "../components/LocalSlicerTab";

interface LocalStudioPageProps {
  onAddToPlaylist: (track: TrackSummary) => void;
}

export const LocalStudioPage: React.FC<LocalStudioPageProps> = ({ onAddToPlaylist }) => {
  const [subTab, setSubTab] = useState<"library" | "lyrics" | "slicer">("library");
  const [lyricsTargetId, setLyricsTargetId] = useState<string | null>(null);

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">本地曲库与工作室</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            导入本地音频、给本机曲目配双语/罗马音歌词、本机零 Python 单曲下载与歌回切片 —— 全部仅存本机，零云端负担
          </p>
        </div>

        <div className="flex gap-1.5 rounded-xl bg-[var(--bg-elevated)] p-1 text-xs">
          <button
            type="button"
            onClick={() => setSubTab("library")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              subTab === "library"
                ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <FolderHeart size={13} /> 本地曲库
          </button>
          <button
            type="button"
            onClick={() => setSubTab("lyrics")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              subTab === "lyrics"
                ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Subtitles size={13} /> 本地歌词工作室
          </button>
          <button
            type="button"
            onClick={() => setSubTab("slicer")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              subTab === "slicer"
                ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Scissors size={13} /> 在线采集与切片
          </button>
        </div>
      </div>

      {subTab === "library" && (
        <LocalLibraryTab
          onAddToPlaylist={onAddToPlaylist}
          onEditLyrics={(localId) => {
            setLyricsTargetId(localId);
            setSubTab("lyrics");
          }}
        />
      )}
      {subTab === "lyrics" && <LocalLyricsStudioTab initialTrackId={lyricsTargetId} />}
      {subTab === "slicer" && <LocalSlicerTab />}
    </div>
  );
};
