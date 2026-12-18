import React, { useEffect, useRef } from "react";
import {
  Award,
  Disc3,
  FolderHeart,
  HardDrive,
  Heart,
  Home,
  Library,
  ListMusic,
  Mic2,
  Minus,
  Search,
  Settings,
  Sparkles,
  Square,
  WifiOff,
  X,
} from "lucide-react";
import { desktopWindowAction, isTauriRuntime } from "../lib/desktop";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useRemoteTheme } from "../state/RemoteThemeContext";
import { FullscreenPlayer } from "./FullscreenPlayer";
import { MiniPlayer } from "./MiniPlayer";

export type NavRoute =
  | "home"
  | "library"
  | "albums"
  | "artists"
  | "rankings"
  | "favorites"
  | "playlists"
  | "local_studio"
  | "cache"
  | "settings"
  | "search";

interface AppShellProps {
  route: NavRoute;
  setRoute: (route: NavRoute) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  children: React.ReactNode;
}

const MAIN_NAV: { id: NavRoute; label: string; icon: React.ReactNode }[] = [
  { id: "home", label: "首页", icon: <Home size={16} /> },
  { id: "library", label: "全量曲库", icon: <Library size={16} /> },
  { id: "albums", label: "专辑", icon: <Disc3 size={16} /> },
  { id: "artists", label: "原唱索引", icon: <Mic2 size={16} /> },
  { id: "rankings", label: "梯度排行", icon: <Award size={16} /> },
];

const MY_NAV: { id: NavRoute; label: string; icon: React.ReactNode }[] = [
  { id: "favorites", label: "我喜欢的", icon: <Heart size={16} /> },
  { id: "playlists", label: "我的歌单", icon: <ListMusic size={16} /> },
  { id: "local_studio", label: "本地曲库与工作室", icon: <FolderHeart size={16} /> },
  { id: "cache", label: "本地缓存", icon: <HardDrive size={16} /> },
];

export const AppShell: React.FC<AppShellProps> = ({
  route,
  setRoute,
  searchQuery,
  setSearchQuery,
  onSearchSubmit,
  children,
}) => {
  const { api, user, isOffline } = useAuth();
  const { queue, currentTrack, queueOpen, setQueueOpen, playTrack, removeFromQueue } = usePlayer();
  const { themeConfig, resolvedMode } = useRemoteTheme();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tauri = isTauriRuntime();
  const backdropUrl = api.resolveAssetUrl(
    resolvedMode === "dark"
      ? themeConfig.backdrop_image_dark_url
      : themeConfig.backdrop_image_light_url
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="hs-ambient-canvas relative flex h-full w-full flex-col overflow-hidden">
      {backdropUrl && (
        <div
          className="pointer-events-none absolute inset-0 z-0 bg-cover bg-center transition-all duration-700"
          style={{
            backgroundImage: `url(${backdropUrl})`,
            opacity: themeConfig.backdrop_opacity,
            filter: `blur(${themeConfig.backdrop_blur_px}px)`,
            transform: "scale(1.06)",
          }}
        />
      )}
      <div
        className="hs-rich-aura pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            "radial-gradient(circle at 24% 22%, rgba(245,176,65,0.16), transparent 34%), radial-gradient(circle at 78% 72%, rgba(122,162,247,0.18), transparent 38%)",
        }}
      />
      <div className="hs-grain-overlay" />

      <header
        data-tauri-drag-region
        className="hs-glass z-20 flex h-10 shrink-0 items-center justify-between border-x-0 border-t-0 px-3"
      >
        <div className="flex items-center gap-2 select-none">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
            <Sparkles size={14} />
          </span>
          <span className="text-xs font-semibold tracking-wide text-[var(--text-primary)]">
            {themeConfig.app_name || "Honey & Starlight"}
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(searchQuery);
          }}
          className="mx-4 flex w-full max-w-md items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/85 px-3 py-1"
        >
          <Search size={13} className="text-[var(--text-secondary)]" />
          <input
            ref={searchInputRef}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索曲名 / 日文或罗马音别名 / 专辑 / 原唱 (Ctrl+K)"
            className="w-full bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]/70"
          />
        </form>

        <div className="flex items-center gap-1.5">
          <span
            className={`h-2 w-2 rounded-full ${
              isOffline ? "bg-[var(--status-danger)]" : "bg-[var(--status-success)]"
            }`}
            title={isOffline ? "离线" : "服务器在线"}
          />
          {tauri && (
            <>
              <button
                type="button"
                onClick={() => void desktopWindowAction("minimize")}
                className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                <Minus size={13} />
              </button>
              <button
                type="button"
                onClick={() => void desktopWindowAction("toggle_maximize")}
                className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                <Square size={11} />
              </button>
              <button
                type="button"
                onClick={() => void desktopWindowAction("close")}
                className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--status-danger)] hover:text-white"
              >
                <X size={13} />
              </button>
            </>
          )}
        </div>
      </header>

      {isOffline && (
        <div className="z-20 flex items-center justify-center gap-2 bg-[var(--status-danger)]/20 px-4 py-1 text-xs text-[var(--status-danger)]">
          <WifiOff size={13} /> 当前处于离线状态：已缓存歌曲可正常播放，未缓存曲目暂不可用
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <aside className="hs-glass z-10 flex w-52 shrink-0 flex-col justify-between border-y-0 border-l-0 p-3">
          <nav className="space-y-5">
            <div>
              <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                唱片馆
              </p>
              <div className="space-y-1">
                {MAIN_NAV.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRoute(item.id)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                      route === item.id
                        ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]/70 hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                我的音乐
              </p>
              <div className="space-y-1">
                {MY_NAV.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRoute(item.id)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                      route === item.id
                        ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]/70 hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </nav>

          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
            <div className="rounded-xl bg-[var(--bg-elevated)]/70 px-3 py-2">
              <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                {user?.nickname ?? "访客"}
              </p>
              <p className="truncate text-[10px] text-[var(--text-secondary)]">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={() => setRoute("settings")}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                route === "settings"
                  ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]/70 hover:text-[var(--text-primary)]"
              }`}
            >
              <Settings size={16} /> 设置与缓存
            </button>
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto px-6 py-5">{children}</main>

        {queueOpen && (
          <aside className="hs-glass absolute bottom-3 right-3 top-3 z-30 flex w-72 flex-col rounded-2xl p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                播放队列（{queue.length}）
              </h3>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                className="rounded p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X size={14} />
              </button>
            </div>
            <div className="flex-1 space-y-1.5 overflow-y-auto">
              {queue.map((t) => (
                <div
                  key={t.id}
                  className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs ${
                    currentTrack?.id === t.id
                      ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                      : "hover:bg-[var(--bg-elevated)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void playTrack(t, queue)}
                    className="min-w-0 flex-1 truncate text-left"
                  >
                    {t.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromQueue(t.id)}
                    className="text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>

      <MiniPlayer />
      <FullscreenPlayer />
    </div>
  );
};
