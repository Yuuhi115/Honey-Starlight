import React, { useCallback, useEffect, useRef, useState } from "react";
import type { TrackCategory, TrackSummary } from "@honey-starlight/shared";
import { Home, Library, Search, User } from "lucide-react";
import { AuthScreen } from "./components/AuthScreen";
import { FloatingLyricsSheet } from "./components/FloatingLyricsSheet";
import { FullscreenPlayer } from "./components/FullscreenPlayer";
import { LocalTrackEditSheet } from "./components/LocalTrackEditSheet";
import { MiniPlayer } from "./components/MiniPlayer";
import { MobileCommentsSheet } from "./components/MobileCommentsSheet";
import { QueueSheet } from "./components/QueueSheet";
import { TrackActionSheet } from "./components/TrackActionSheet";
import { registerBackHandler } from "./lib/backHandler";
import { shareConsumePending } from "./lib/bilibiliBridge";
import { AlbumDetailPage } from "./pages/AlbumDetailPage";
import { CachePage } from "./pages/CachePage";
import { CrawlStudioPage } from "./pages/CrawlStudioPage";
import { HomePage } from "./pages/HomePage";
import { LibraryPage, type LibrarySubTab } from "./pages/LibraryPage";
import { LyricsStudioPage } from "./pages/LyricsStudioPage";
import { MinePage } from "./pages/MinePage";
import { SearchPage } from "./pages/SearchPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TierRankingsPage } from "./pages/TierRankingsPage";
import { AuthProvider, useAuth } from "./state/AuthContext";
import { LocalLibraryProvider } from "./state/LocalLibraryContext";
import { PlayerProvider, usePlayer } from "./state/PlayerContext";
import { RemoteThemeProvider, useRemoteTheme } from "./state/RemoteThemeContext";
import { SettingsProvider } from "./state/SettingsContext";
import { ToastProvider } from "./state/ToastContext";

type MainTab = "home" | "search" | "library" | "mine";
type SubView =
  | { kind: "none" }
  | { kind: "album"; albumId: string }
  | { kind: "tier" }
  | { kind: "cache" }
  | { kind: "crawl" }
  | { kind: "lyrics"; track?: TrackSummary | null }
  | { kind: "settings" };

type NavEntry = { tab: MainTab; subView: SubView };

const MobileShell: React.FC = () => {
  const { api, isAuthenticated } = useAuth();
  const { themeConfig, resolvedMode } = useRemoteTheme();
  const { currentTrack } = usePlayer();

  const [tab, setTab] = useState<MainTab>("home");
  const [subView, setSubView] = useState<SubView>({ kind: "none" });
  const navStackRef = useRef<NavEntry[]>([]);
  const currentNavRef = useRef<NavEntry>({ tab, subView });
  currentNavRef.current = { tab, subView };

  const [libraryTab, setLibraryTab] = useState<LibrarySubTab>("tracks");
  const [libraryCategory, setLibraryCategory] = useState<TrackCategory | "all">("all");
  const [libraryArtist, setLibraryArtist] = useState<string | null>(null);

  const [actionTrack, setActionTrack] = useState<TrackSummary | null>(null);
  const [editingLocalTrack, setEditingLocalTrack] = useState<TrackSummary | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [floatingLyricsOpen, setFloatingLyricsOpen] = useState(false);
  const [commentTrack, setCommentTrack] = useState<TrackSummary | null>(null);
  const [tierFocusTrack, setTierFocusTrack] = useState<TrackSummary | null>(null);
  const [incomingShareText, setIncomingShareText] = useState<string | null>(null);

  const navigateTo = useCallback((nextTab: MainTab, nextSubView: SubView) => {
    const cur = currentNavRef.current;
    const same = cur.tab === nextTab && cur.subView.kind === nextSubView.kind &&
      (cur.subView.kind !== "album" || nextSubView.kind !== "album" || cur.subView.albumId === nextSubView.albumId);
    if (!same) {
      navStackRef.current = [...navStackRef.current.slice(-24), cur];
    }
    setTab(nextTab);
    setSubView(nextSubView);
  }, []);

  const goBack = useCallback((): boolean => {
    const stack = navStackRef.current;
    if (stack.length > 0) {
      const prev = stack[stack.length - 1];
      navStackRef.current = stack.slice(0, -1);
      setTab(prev.tab);
      setSubView(prev.subView);
      return true;
    }
    const cur = currentNavRef.current;
    if (cur.subView.kind !== "none") {
      setSubView({ kind: "none" });
      return true;
    }
    if (cur.tab !== "home") {
      setTab("home");
      return true;
    }
    // Already at root Home page with no overlays: let Android exit the app
    return false;
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    return registerBackHandler(() => goBack());
  }, [goBack, isAuthenticated]);

  // Receive Android system shares (e.g. from Bilibili / YouTube "Share -> Honey & Starlight")
  useEffect(() => {
    if (!isAuthenticated) return;
    const handleShared = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      setIncomingShareText(trimmed);
      navigateTo("mine", { kind: "crawl" });
    };
    void shareConsumePending().then((pending) => {
      if (pending) handleShared(pending);
    });
    const onSharedEvent = (ev: Event) => {
      const text = (ev as CustomEvent<{ text?: string }>).detail?.text;
      if (text) handleShared(text);
    };
    window.addEventListener("hs-shared-text", onSharedEvent);
    return () => window.removeEventListener("hs-shared-text", onSharedEvent);
  }, [isAuthenticated, navigateTo]);

  if (!isAuthenticated) {
    return <AuthScreen />;
  }

  const backdropUrl = api.resolveAssetUrl(
    resolvedMode === "light"
      ? themeConfig.backdrop_image_light_url
      : themeConfig.backdrop_image_dark_url
  );
  const backdropBlur = Math.max(0, Math.min(48, themeConfig.backdrop_blur_px ?? 18));
  const backdropOpacity = Math.max(0, Math.min(0.65, themeConfig.backdrop_opacity ?? 0.25));

  const openAlbum = (albumId: string) => navigateTo(tab, { kind: "album", albumId });
  const openTierRankings = (focus?: TrackSummary) => {
    if (focus) setTierFocusTrack(focus);
    navigateTo(tab, { kind: "tier" });
  };
  const openCache = () => navigateTo(tab, { kind: "cache" });
  const openCrawlStudio = () => navigateTo(tab, { kind: "crawl" });
  const openLyricsStudio = (track?: TrackSummary | null) =>
    navigateTo(tab, { kind: "lyrics", track: track ?? null });
  const openSettings = () => navigateTo(tab, { kind: "settings" });
  const openLocalLibrary = () => {
    setLibraryTab("local");
    navigateTo("library", { kind: "none" });
  };

  const openCategoryInLibrary = (cat: TrackCategory) => {
    setLibraryTab("tracks");
    setLibraryCategory(cat);
    setLibraryArtist(null);
    navigateTo("library", { kind: "none" });
  };

  const openArtistInLibrary = (artistName?: string) => {
    setLibraryTab("artists");
    setLibraryCategory("all");
    setLibraryArtist(artistName ?? null);
    navigateTo("library", { kind: "none" });
  };

  const handleSelectTab = (next: MainTab) => {
    if (next === "home") {
      // Returning to root Home tab resets history so swiping back from Home exits cleanly
      navStackRef.current = [];
      setSubView({ kind: "none" });
      setTab("home");
      return;
    }
    navigateTo(next, { kind: "none" });
  };

  return (
    <div
      className={`relative flex h-screen w-full flex-col overflow-hidden ${
        resolvedMode === "light" ? "hs-mobile-canvas-light" : "hs-mobile-canvas-dark"
      }`}
    >
      {backdropUrl && (
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <img
            src={backdropUrl}
            alt=""
            className="h-full w-full scale-110 object-cover"
            style={{ filter: `blur(${backdropBlur}px)`, opacity: backdropOpacity }}
          />
        </div>
      )}

      {/* Main Scrollable Content */}
      <main
        className="relative z-10 flex-1 overflow-y-auto px-4 pt-[calc(env(safe-area-inset-top,14px)+14px)]"
        style={{ paddingBottom: currentTrack ? 156 : 92 }}
      >
        {subView.kind === "album" ? (
          <AlbumDetailPage
            albumId={subView.albumId}
            onBack={() => void goBack()}
            onTrackMore={setActionTrack}
          />
        ) : subView.kind === "tier" ? (
          <TierRankingsPage
            onBack={() => void goBack()}
            focusTrack={tierFocusTrack}
            onConsumeFocusTrack={() => setTierFocusTrack(null)}
            onTrackMore={setActionTrack}
          />
        ) : subView.kind === "cache" ? (
          <CachePage onBack={() => void goBack()} />
        ) : subView.kind === "crawl" ? (
          <CrawlStudioPage
            onBack={() => void goBack()}
            onOpenLocalLibrary={openLocalLibrary}
            incomingShareText={incomingShareText}
            onConsumeIncomingShare={() => setIncomingShareText(null)}
          />
        ) : subView.kind === "lyrics" ? (
          <LyricsStudioPage
            initialTrack={subView.track}
            onBack={() => void goBack()}
            onOpenCrawlStudio={openCrawlStudio}
          />
        ) : subView.kind === "settings" ? (
          <SettingsPage
            onBack={() => void goBack()}
            onOpenFloatingLyrics={() => setFloatingLyricsOpen(true)}
          />
        ) : tab === "home" ? (
          <HomePage
            onOpenAlbum={openAlbum}
            onOpenTierRankings={() => openTierRankings()}
            onOpenOriginalArtists={() => openArtistInLibrary()}
            onOpenCache={openCache}
            onTrackMore={setActionTrack}
          />
        ) : tab === "search" ? (
          <SearchPage
            onOpenAlbum={openAlbum}
            onOpenCategory={openCategoryInLibrary}
            onOpenOriginalArtist={(name) => openArtistInLibrary(name)}
            onOpenTierRankings={() => openTierRankings()}
            onTrackMore={setActionTrack}
          />
        ) : tab === "library" ? (
          <LibraryPage
            initialTab={libraryTab}
            initialCategory={libraryCategory}
            initialArtist={libraryArtist}
            onOpenAlbum={openAlbum}
            onOpenCrawlStudio={openCrawlStudio}
            onTrackMore={setActionTrack}
          />
        ) : (
          <MinePage
            onOpenTierRankings={() => openTierRankings()}
            onOpenCache={openCache}
            onOpenSettings={openSettings}
            onOpenCrawlStudio={openCrawlStudio}
            onOpenLyricsStudio={() => openLyricsStudio(null)}
            onOpenLocalLibrary={openLocalLibrary}
            onOpenFloatingLyrics={() => setFloatingLyricsOpen(true)}
          />
        )}
      </main>

      {/* Bottom Sticky Dock: MiniPlayer + Spotify 4-Tab Nav */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30">
        <MiniPlayer onOpenQueue={() => setQueueOpen(true)} />
        <nav className="pointer-events-auto border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-xl">
          <div className="grid h-[60px] grid-cols-4">
            {(
              [
                ["home", "首页", Home],
                ["search", "搜索", Search],
                ["library", "曲库", Library],
                ["mine", "我的", User],
              ] as const
            ).map(([key, label, Icon]) => {
              const active = subView.kind === "none" && tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSelectTab(key)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
                    active ? "text-[var(--accent-honey)]" : "text-[var(--text-secondary)]"
                  }`}
                >
                  <Icon size={21} strokeWidth={active ? 2.4 : 1.9} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Overlays & Bottom Sheets */}
      <FullscreenPlayer
        onOpenQueue={() => setQueueOpen(true)}
        onOpenComments={(track) => setCommentTrack(track)}
        onOpenActions={(track) => setActionTrack(track)}
        onOpenLyricsStudio={(track) => openLyricsStudio(track)}
        onOpenFloatingLyrics={() => setFloatingLyricsOpen(true)}
      />

      <FloatingLyricsSheet
        open={floatingLyricsOpen}
        onClose={() => setFloatingLyricsOpen(false)}
      />

      <TrackActionSheet
        track={actionTrack}
        onClose={() => setActionTrack(null)}
        onOpenAlbum={openAlbum}
        onOpenComments={(track) => setCommentTrack(track)}
        onOpenTierRank={(track) => openTierRankings(track)}
        onEditLocalTrack={(track) => setEditingLocalTrack(track)}
        onOpenLyricsStudio={(track) => openLyricsStudio(track)}
      />

      <LocalTrackEditSheet
        track={editingLocalTrack}
        onClose={() => setEditingLocalTrack(null)}
      />

      <QueueSheet open={queueOpen} onClose={() => setQueueOpen(false)} />

      <MobileCommentsSheet
        open={Boolean(commentTrack)}
        onClose={() => setCommentTrack(null)}
        targetType="track"
        targetId={commentTrack?.id ?? ""}
        title={commentTrack?.title ?? "歌曲"}
      />
    </div>
  );
};

export const App: React.FC = () => (
  <ToastProvider>
    <SettingsProvider>
      <AuthProvider>
        <RemoteThemeProvider>
          <LocalLibraryProvider>
            <PlayerProvider>
              <MobileShell />
            </PlayerProvider>
          </LocalLibraryProvider>
        </RemoteThemeProvider>
      </AuthProvider>
    </SettingsProvider>
  </ToastProvider>
);
