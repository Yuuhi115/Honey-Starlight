import React, { useEffect, useMemo, useState } from "react";
import { findActiveLyricIndex } from "@honey-starlight/shared";
import {
  Lock,
  Move,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import {
  desktopLyricsGetState,
  desktopLyricsHide,
  desktopLyricsPushControl,
  desktopLyricsSetLocked,
  desktopLyricsStartDrag,
  desktopLyricsUpdatePrefs,
  type DesktopLyricsDisplayMode,
  type DesktopLyricsSnapshot,
} from "../lib/desktopLyricsBridge";

const MODE_ORDER: DesktopLyricsDisplayMode[] = [
  "text_translation",
  "text_only",
  "text_romaji",
  "all_three",
];

const MODE_LABELS: Record<DesktopLyricsDisplayMode, string> = {
  text_only: "仅原文",
  text_translation: "原+译",
  text_romaji: "原+罗",
  all_three: "三轨",
};

export const DesktopLyricsOverlay: React.FC = () => {
  const [snap, setSnap] = useState<DesktopLyricsSnapshot | null>(null);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";
    const root = document.getElementById("root");
    if (root) root.style.background = "transparent";

    let alive = true;
    const poll = async () => {
      try {
        const next = await desktopLyricsGetState();
        if (alive && next) setSnap(next);
      } catch {
        // ignore transient ipc errors
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 120);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  const activeIdx = useMemo(() => {
    if (!snap || !snap.has_lyrics || snap.lines.length === 0) return -1;
    return findActiveLyricIndex(snap.lines, snap.current_time_ms, snap.offset_ms);
  }, [snap]);

  const activeLine = activeIdx >= 0 && snap ? snap.lines[activeIdx] : null;
  const prefs = snap?.prefs ?? {
    display_mode: "text_translation" as DesktopLyricsDisplayMode,
    font_size: 24,
    bg_opacity: 0.42,
  };
  const locked = Boolean(snap?.locked);

  const cycleMode = () => {
    const idx = MODE_ORDER.indexOf(prefs.display_mode);
    const nextMode = MODE_ORDER[(idx + 1) % MODE_ORDER.length];
    void desktopLyricsUpdatePrefs({ ...prefs, display_mode: nextMode }).then(setSnap);
  };

  const adjustFont = (delta: number) => {
    const nextSize = Math.max(16, Math.min(40, prefs.font_size + delta));
    void desktopLyricsUpdatePrefs({ ...prefs, font_size: nextSize }).then(setSnap);
  };

  const adjustOpacity = (delta: number) => {
    const nextOp = Math.max(0, Math.min(0.85, Math.round((prefs.bg_opacity + delta) * 100) / 100));
    void desktopLyricsUpdatePrefs({ ...prefs, bg_opacity: nextOp }).then(setSnap);
  };

  const showControls = !locked && hovered;
  const bgAlpha = locked ? Math.min(prefs.bg_opacity, 0.28) : hovered ? Math.max(prefs.bg_opacity, 0.56) : prefs.bg_opacity;

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="flex h-screen w-screen select-none flex-col justify-between overflow-hidden rounded-2xl px-4 py-2 transition-colors duration-150"
      style={{
        backgroundColor: `rgba(11, 16, 32, ${bgAlpha})`,
        border: showControls ? "1px solid rgba(245, 176, 65, 0.35)" : "1px solid transparent",
      }}
    >
      <div
        className={`flex h-7 items-center justify-between gap-2 text-[11px] transition-opacity duration-150 ${
          showControls ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div
          onMouseDown={() => void desktopLyricsStartDrag()}
          className="flex cursor-move items-center gap-1.5 rounded-lg px-2 py-0.5 text-[#F5B041] hover:bg-white/10"
          title="按住拖动悬浮歌词位置"
        >
          <Move size={12} />
          <span className="max-w-[200px] truncate font-medium text-[#F4F6FB]">
            {snap?.track_title || "Honey & Starlight"}
          </span>
        </div>

        <div className="flex items-center gap-1 text-[#F4F6FB]">
          <button
            type="button"
            onClick={() => void desktopLyricsPushControl("prev")}
            className="rounded-md p-1 hover:bg-white/15"
            title="上一首"
          >
            <SkipBack size={13} />
          </button>
          <button
            type="button"
            onClick={() => void desktopLyricsPushControl("toggle_play")}
            className="rounded-md bg-[#F5B041] p-1 text-[#0b1020] hover:brightness-110"
            title={snap?.is_playing ? "暂停" : "播放"}
          >
            {snap?.is_playing ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button
            type="button"
            onClick={() => void desktopLyricsPushControl("next")}
            className="rounded-md p-1 hover:bg-white/15"
            title="下一首"
          >
            <SkipForward size={13} />
          </button>

          <span className="mx-1 h-3.5 w-px bg-white/20" />

          <button
            type="button"
            onClick={cycleMode}
            className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] hover:bg-white/20"
            title="切换显示轨道"
          >
            {MODE_LABELS[prefs.display_mode]}
          </button>
          <button
            type="button"
            onClick={() => adjustFont(-2)}
            className="rounded-md px-1.5 py-0.5 text-[10px] hover:bg-white/15"
            title="缩小字号"
          >
            A-
          </button>
          <button
            type="button"
            onClick={() => adjustFont(2)}
            className="rounded-md px-1.5 py-0.5 text-[10px] hover:bg-white/15"
            title="放大字号"
          >
            A+
          </button>
          <button
            type="button"
            onClick={() => adjustOpacity(prefs.bg_opacity >= 0.65 ? -0.5 : 0.16)}
            className="rounded-md px-1.5 py-0.5 text-[10px] hover:bg-white/15"
            title="调节背景不透明度"
          >
            透{Math.round(prefs.bg_opacity * 100)}%
          </button>

          <button
            type="button"
            onClick={() => void desktopLyricsSetLocked(true).then(setSnap)}
            className="inline-flex items-center gap-1 rounded-md bg-[#F5B041]/25 px-2 py-0.5 text-[10px] font-semibold text-[#F5B041] hover:bg-[#F5B041]/35"
            title="开启鼠标点击穿透（随时可按 Ctrl+Alt+L 或从系统托盘解锁）"
          >
            <Lock size={11} /> 锁定穿透
          </button>
          <button
            type="button"
            onClick={() => void desktopLyricsHide()}
            className="rounded-md p-1 text-white/75 hover:bg-red-500/30 hover:text-white"
            title="隐藏桌面歌词"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div
        onMouseDown={() => {
          if (!locked) void desktopLyricsStartDrag();
        }}
        className={`flex flex-1 flex-col items-center justify-center px-2 text-center ${
          locked ? "cursor-default" : "cursor-move"
        }`}
      >
        {activeLine ? (
          <>
            <p
              className="w-full truncate font-bold tracking-wide text-[#FFF7E6]"
              style={{
                fontSize: `${prefs.font_size}px`,
                lineHeight: 1.25,
                textShadow:
                  "0 2px 10px rgba(0,0,0,0.92), 0 0 3px rgba(0,0,0,0.95), 0 0 18px rgba(245,176,65,0.4)",
              }}
            >
              {activeLine.text}
            </p>
            {(prefs.display_mode === "text_translation" || prefs.display_mode === "all_three") &&
              activeLine.translation && (
                <p
                  className="mt-1 w-full truncate font-medium text-[#F5B041]"
                  style={{
                    fontSize: `${Math.max(13, Math.round(prefs.font_size * 0.68))}px`,
                    lineHeight: 1.25,
                    textShadow: "0 1px 8px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.95)",
                  }}
                >
                  {activeLine.translation}
                </p>
              )}
            {(prefs.display_mode === "text_romaji" || prefs.display_mode === "all_three") &&
              activeLine.romaji && (
                <p
                  className="mt-0.5 w-full truncate text-[#D7E2FF]"
                  style={{
                    fontSize: `${Math.max(12, Math.round(prefs.font_size * 0.56))}px`,
                    lineHeight: 1.2,
                    textShadow: "0 1px 6px rgba(0,0,0,0.95)",
                  }}
                >
                  {activeLine.romaji}
                </p>
              )}
          </>
        ) : (
          <div className="space-y-1">
            <p
              className="font-semibold text-[#FFF7E6]"
              style={{
                fontSize: `${Math.max(18, prefs.font_size - 2)}px`,
                textShadow: "0 2px 8px rgba(0,0,0,0.9)",
              }}
            >
              {snap?.track_id ? snap.track_title : "Honey & Starlight · 桌面歌词已就绪"}
            </p>
            <p
              className="text-xs text-[#F5B041]"
              style={{ textShadow: "0 1px 6px rgba(0,0,0,0.95)" }}
            >
              {snap?.track_id
                ? snap.has_lyrics
                  ? "等待前奏 / 歌词同步中..."
                  : `${snap.artist} · 当前曲目暂无同步歌词`
                : "播放歌曲后自动同步双语歌词 · 快捷键 Ctrl+Alt+L 切换穿透锁定"}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
