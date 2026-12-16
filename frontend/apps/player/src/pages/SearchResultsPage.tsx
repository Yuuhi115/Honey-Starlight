import React, { useEffect, useState } from "react";
import { EmptyState, HoneyStarLoader, type SearchResponse, type TrackSummary } from "@honey-starlight/shared";
import { Disc3, Mic2 } from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { useAuth } from "../state/AuthContext";

interface SearchResultsPageProps {
  query: string;
  onOpenAlbum: (albumId: string) => void;
  onAddToPlaylist: (track: TrackSummary) => void;
}

export const SearchResultsPage: React.FC<SearchResultsPageProps> = ({
  query,
  onOpenAlbum,
  onAddToPlaylist,
}) => {
  const { api } = useAuth();
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResult(null);
      return;
    }
    setLoading(true);
    api
      .get<SearchResponse>(`/api/v1/search?q=${encodeURIComponent(trimmed)}&limit=30`)
      .then((res) => setResult(res))
      .catch(() => setResult({ tracks: [], albums: [], original_artists: [] }))
      .finally(() => setLoading(false));
  }, [api, query]);

  if (!query.trim()) {
    return <EmptyState title="输入关键词开始搜索" description="支持曲名、日文/罗马音/中文多语言别名、专辑名与原唱艺人模糊搜索。" />;
  }

  if (loading) {
    return (
      <div className="py-16">
        <HoneyStarLoader label={`正在搜索“${query}”...`} />
      </div>
    );
  }

  const totalMatches =
    (result?.tracks.length ?? 0) +
    (result?.albums.length ?? 0) +
    (result?.original_artists.length ?? 0);

  if (!result || totalMatches === 0) {
    return <EmptyState title={`未找到与“${query}”相关的内容`} description="尝试更换关键词或使用日文/罗马音别名搜索。" />;
  }

  return (
    <div className="space-y-6 pb-6">
      <h1 className="text-lg font-semibold text-[var(--text-primary)]">
        搜索结果：“{query}”
      </h1>

      {result.tracks.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium text-[var(--text-secondary)]">
            曲目（{result.tracks.length}）
          </h2>
          <div className="space-y-1">
            {result.tracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                queueContext={result.tracks}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        </section>
      )}

      {result.albums.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium text-[var(--text-secondary)]">
            专辑（{result.albums.length}）
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {result.albums.map((album) => (
              <button
                key={album.id}
                type="button"
                onClick={() => onOpenAlbum(album.id)}
                className="hs-glass flex items-center gap-3 rounded-xl p-3 text-left hover:border-[var(--accent-honey)]"
              >
                <Disc3 size={18} className="text-[var(--accent-honey)]" />
                <span className="truncate text-xs font-medium">{album.title}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {result.original_artists.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium text-[var(--text-secondary)]">
            原唱艺人（{result.original_artists.length}）
          </h2>
          <div className="flex flex-wrap gap-2">
            {result.original_artists.map((artist) => (
              <span
                key={artist.name}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-star-soft)] px-3 py-1 text-xs text-[var(--accent-star)]"
              >
                <Mic2 size={12} /> {artist.name} ({artist.track_count})
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
