import React, { useEffect, useState } from "react";
import {
  EmptyState,
  HoneyStarLoader,
  type OriginalArtistItem,
  type PaginatedResponse,
  type TrackSummary,
} from "@honey-starlight/shared";
import { ArrowLeft, Mic2 } from "lucide-react";
import { TrackRow } from "../components/TrackRow";
import { useAuth } from "../state/AuthContext";

interface OriginalArtistsPageProps {
  onAddToPlaylist: (track: TrackSummary) => void;
}

export const OriginalArtistsPage: React.FC<OriginalArtistsPageProps> = ({ onAddToPlaylist }) => {
  const { api } = useAuth();
  const [artists, setArtists] = useState<OriginalArtistItem[]>([]);
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        if (selectedArtist) {
          const res = await api.get<PaginatedResponse<TrackSummary>>(
            `/api/v1/tracks?original_artist=${encodeURIComponent(selectedArtist)}&page_size=100`
          );
          setTracks(res.items);
        } else {
          const res = await api.get<{ items: OriginalArtistItem[] }>("/api/v1/original-artists");
          setArtists(res.items);
        }
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [api, selectedArtist]);

  if (loading) {
    return (
      <div className="py-16">
        <HoneyStarLoader label="正在加载原唱艺人索引..." />
      </div>
    );
  }

  if (selectedArtist) {
    return (
      <div className="space-y-5 pb-6">
        <button
          type="button"
          onClick={() => setSelectedArtist(null)}
          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-honey)]"
        >
          <ArrowLeft size={14} /> 返回原唱索引
        </button>
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">{selectedArtist}</h1>
          <p className="text-xs text-[var(--text-secondary)]">HACHI 翻唱作品共 {tracks.length} 首</p>
        </div>
        <div className="space-y-1">
          {tracks.map((track, idx) => (
            <TrackRow
              key={track.id}
              track={track}
              index={idx}
              queueContext={tracks}
              onAddToPlaylist={onAddToPlaylist}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-6">
      <div>
        <h1 className="text-xl font-semibold text-[var(--text-primary)]">原唱艺人索引</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          按被翻唱原唱聚合浏览 HACHI 的全部翻唱曲目
        </p>
      </div>
      {artists.length === 0 ? (
        <EmptyState title="暂无原唱索引数据" description="当管理员为翻唱曲目填写原唱艺人后，此处会自动聚合展示。" />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {artists.map((artist) => (
            <button
              key={artist.name}
              type="button"
              onClick={() => setSelectedArtist(artist.name)}
              className="hs-glass flex items-center gap-3 rounded-2xl p-4 text-left transition hover:border-[var(--accent-star)]"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-star-soft)] text-[var(--accent-star)]">
                <Mic2 size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-[var(--text-primary)]">{artist.name}</p>
                <p className="text-xs text-[var(--text-secondary)]">{artist.track_count} 首翻唱</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
