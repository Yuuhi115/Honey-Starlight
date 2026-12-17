import React, { useState } from "react";
import type { PlaylistSummary, TrackSummary } from "@honey-starlight/shared";
import { X } from "lucide-react";
import { AppShell, type NavRoute } from "./components/AppShell";
import { AuthScreen } from "./components/AuthScreen";
import { AlbumsPage } from "./pages/AlbumsPage";
import { CachePage } from "./pages/CachePage";
import { HomePage } from "./pages/HomePage";
import { LibraryPage } from "./pages/LibraryPage";
import { OriginalArtistsPage } from "./pages/OriginalArtistsPage";
import { FavoritesPage, PlaylistsPage } from "./pages/PlaylistsPage";
import { SearchResultsPage } from "./pages/SearchResultsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TierRankingsPage } from "./pages/TierRankingsPage";
import { AuthProvider, useAuth } from "./state/AuthContext";
import { PlayerProvider } from "./state/PlayerContext";
import { RemoteThemeProvider } from "./state/RemoteThemeContext";
import { SettingsProvider } from "./state/SettingsContext";
import { ToastProvider, useToast } from "./state/ToastContext";

const AuthenticatedApp: React.FC = () => {
  const { api } = useAuth();
  const { notify } = useToast();

  const [route, setRoute] = useState<NavRoute>("home");
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");

  const [pickerTrack, setPickerTrack] = useState<TrackSummary | null>(null);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);

  const handleOpenAlbum = (albumId: string) => {
    setSelectedAlbumId(albumId);
    setRoute("albums");
  };

  const handleOpenPlaylistPicker = async (track: TrackSummary) => {
    setPickerTrack(track);
    try {
      const res = await api.get<{ items: PlaylistSummary[] } | PlaylistSummary[]>("/api/v1/playlists");
      setPlaylists(Array.isArray(res) ? res : res.items ?? []);
    } catch {
      setPlaylists([]);
    }
  };

  const handleAddTrackToPlaylist = async (playlistId: string) => {
    if (!pickerTrack) return;
    try {
      await api.post(`/api/v1/playlists/${playlistId}/tracks`, { track_ids: [pickerTrack.id] });
      notify(`已将「${pickerTrack.title}」加入歌单`, "success");
      setPickerTrack(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加入歌单失败", "error");
    }
  };

  return (
    <>
      <AppShell
        route={route}
        setRoute={(next) => {
          if (next !== "albums") setSelectedAlbumId(null);
          setRoute(next);
        }}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        onSearchSubmit={(q) => {
          setSubmittedSearch(q);
          setRoute("search");
        }}
      >
        {route === "home" && (
          <HomePage onOpenAlbum={handleOpenAlbum} onAddToPlaylist={handleOpenPlaylistPicker} />
        )}
        {route === "library" && <LibraryPage onAddToPlaylist={handleOpenPlaylistPicker} />}
        {route === "albums" && (
          <AlbumsPage
            selectedAlbumId={selectedAlbumId}
            onSelectAlbum={setSelectedAlbumId}
            onAddToPlaylist={handleOpenPlaylistPicker}
          />
        )}
        {route === "artists" && <OriginalArtistsPage onAddToPlaylist={handleOpenPlaylistPicker} />}
        {route === "rankings" && <TierRankingsPage />}
        {route === "favorites" && <FavoritesPage onAddToPlaylist={handleOpenPlaylistPicker} />}
        {route === "playlists" && <PlaylistsPage />}
        {route === "cache" && <CachePage />}
        {route === "settings" && <SettingsPage />}
        {route === "search" && (
          <SearchResultsPage
            query={submittedSearch}
            onOpenAlbum={handleOpenAlbum}
            onAddToPlaylist={handleOpenPlaylistPicker}
          />
        )}
      </AppShell>

      {pickerTrack && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="hs-glass w-full max-w-sm rounded-2xl p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                添加到歌单：{pickerTrack.title}
              </h3>
              <button type="button" onClick={() => setPickerTrack(null)}>
                <X size={15} className="text-[var(--text-secondary)]" />
              </button>
            </div>
            {playlists.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--text-secondary)]">
                还没有自建歌单，请先前往「我的歌单」创建一个。
              </p>
            ) : (
              <div className="max-h-60 space-y-1.5 overflow-y-auto">
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => void handleAddTrackToPlaylist(pl.id)}
                    className="flex w-full items-center justify-between rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] hover:border hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
                  >
                    <span className="truncate">{pl.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

const RootGate: React.FC = () => {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? (
    <RemoteThemeProvider>
      <PlayerProvider>
        <AuthenticatedApp />
      </PlayerProvider>
    </RemoteThemeProvider>
  ) : (
    <AuthScreen />
  );
};

export const App: React.FC = () => (
  <ToastProvider>
    <SettingsProvider>
      <AuthProvider>
        <RootGate />
      </AuthProvider>
    </SettingsProvider>
  </ToastProvider>
);
