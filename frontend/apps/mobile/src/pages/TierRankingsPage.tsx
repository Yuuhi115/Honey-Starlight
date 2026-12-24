import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CATEGORY_LABELS,
  HoneyStarLoader,
  type PaginatedResponse,
  type TierDefinition,
  type TrackCategory,
  type TrackSummary,
  type UserTierBoard,
} from "@honey-starlight/shared";
import {
  Award,
  ChevronLeft,
  ImageDown,
  Layers,
  Minus,
  Music2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
} from "lucide-react";
import { MobileCommunityRankings } from "../components/MobileCommunityRankings";
import {
  MobileTierAssignSheet,
  MobileTierEditSheet,
} from "../components/MobileTierAssignSheet";
import { TierPosterModal } from "../components/TierPosterModal";
import {
  renderTierPosterPng,
  type TierPosterOutput,
  type TierPosterTier,
} from "../lib/tierPosterExporter";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

const DEFAULT_TIER_PRESETS: { label: string; color: string }[] = [
  { label: "S+", color: "#F59E0B" },
  { label: "S", color: "#F5B041" },
  { label: "A", color: "#7AA2F7" },
  { label: "B", color: "#4ADE80" },
  { label: "C", color: "#A78BFA" },
  { label: "D", color: "#9CA8C7" },
  { label: "E", color: "#F472B6" },
  { label: "F", color: "#FB7185" },
  { label: "G", color: "#38BDF8" },
  { label: "H", color: "#94A3B8" },
];

interface TierRankingsPageProps {
  onBack: () => void;
  focusTrack?: TrackSummary | null;
  onConsumeFocusTrack?: () => void;
  onTrackMore: (track: TrackSummary) => void;
}

function buildBuckets(board: UserTierBoard): Record<number, string[]> {
  const map: Record<number, string[]> = {};
  for (let i = 0; i < board.tier_count; i++) map[i] = [];
  const sorted = [...board.entries].sort((a, b) => a.position - b.position);
  for (const e of sorted) {
    if (map[e.tier_index]) map[e.tier_index].push(e.track_id);
  }
  return map;
}

export const TierRankingsPage: React.FC<TierRankingsPageProps> = ({
  onBack,
  focusTrack = null,
  onConsumeFocusTrack,
  onTrackMore,
}) => {
  const { api, user } = useAuth();
  const { playTrack } = usePlayer();
  const { notify } = useToast();

  const [tab, setTab] = useState<"mine" | "community">("mine");
  const [board, setBoard] = useState<UserTierBoard | null>(null);
  const [allTracks, setAllTracks] = useState<TrackSummary[]>([]);
  const [tiers, setTiers] = useState<TierPosterTier[]>([]);
  const [buckets, setBuckets] = useState<Record<number, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [poster, setPoster] = useState<TierPosterOutput | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const [poolQuery, setPoolQuery] = useState("");
  const [poolCategory, setPoolCategory] = useState<TrackCategory | "all">("all");
  const [assigningTrack, setAssigningTrack] = useState<TrackSummary | null>(null);
  const [editingTier, setEditingTier] = useState<TierPosterTier | null>(null);

  const applyBoard = useCallback((b: UserTierBoard) => {
    setBoard(b);
    setTiers(
      b.tiers.map((t: TierDefinition) => ({
        tier_index: t.tier_index,
        label: t.label,
        color: t.color,
      }))
    );
    setBuckets(buildBuckets(b));
    setDirty(false);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [boardRes, firstPage] = await Promise.all([
        api.get<UserTierBoard>("/api/v1/tier-list/me"),
        api.get<PaginatedResponse<TrackSummary>>("/api/v1/tracks?page=1&page_size=100"),
      ]);
      const tracks = [...firstPage.items];
      const totalPages = Math.ceil(firstPage.total / 100);
      for (let p = 2; p <= Math.min(totalPages, 10); p++) {
        const next = await api.get<PaginatedResponse<TrackSummary>>(
          `/api/v1/tracks?page=${p}&page_size=100`
        );
        tracks.push(...next.items);
      }
      applyBoard(boardRes);
      setAllTracks(tracks);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载梯度表失败", "error");
    } finally {
      setLoading(false);
    }
  }, [api, applyBoard, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!loading && focusTrack) {
      setTab("mine");
      setAssigningTrack(focusTrack);
      onConsumeFocusTrack?.();
    }
  }, [focusTrack, loading, onConsumeFocusTrack]);

  const trackMap = useMemo(() => new Map(allTracks.map((t) => [t.id, t])), [allTracks]);

  const trackTierLookup = useMemo(() => {
    const map = new Map<string, number>();
    for (const [tierKey, ids] of Object.entries(buckets)) {
      const idx = Number(tierKey);
      for (const id of ids) map.set(id, idx);
    }
    return map;
  }, [buckets]);

  const unrankedTracks = useMemo(() => {
    const q = poolQuery.trim().toLowerCase();
    return allTracks.filter((t) => {
      if (trackTierLookup.has(t.id)) return false;
      if (poolCategory !== "all" && t.category !== poolCategory) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.original_artist ?? "").toLowerCase().includes(q) ||
        t.aliases.some((a) => a.alias.toLowerCase().includes(q))
      );
    });
  }, [allTracks, poolCategory, poolQuery, trackTierLookup]);

  const handleChangeTierCount = (delta: number) => {
    const nextCount = Math.max(3, Math.min(10, tiers.length + delta));
    if (nextCount === tiers.length) return;
    if (nextCount > tiers.length) {
      const preset = DEFAULT_TIER_PRESETS[nextCount - 1] ?? {
        label: `T${nextCount}`,
        color: "#94A3B8",
      };
      setTiers((prev) => [
        ...prev,
        { tier_index: prev.length, label: preset.label, color: preset.color },
      ]);
      setBuckets((prev) => ({ ...prev, [nextCount - 1]: [] }));
    } else {
      let returned = 0;
      setBuckets((prev) => {
        const next: Record<number, string[]> = {};
        for (let i = 0; i < nextCount; i++) next[i] = prev[i] ?? [];
        for (let i = nextCount; i < tiers.length; i++) {
          returned += (prev[i] ?? []).length;
        }
        return next;
      });
      setTiers((prev) => prev.slice(0, nextCount));
      if (returned > 0) {
        notify(`已缩减至 ${nextCount} 层，${returned} 首已退回待分级池`, "info");
      }
    }
    setDirty(true);
  };

  const assignTrackToTier = (trackId: string, targetTier: number | null) => {
    setBuckets((prev) => {
      const next: Record<number, string[]> = {};
      for (let i = 0; i < tiers.length; i++) {
        next[i] = (prev[i] ?? []).filter((id) => id !== trackId);
      }
      if (targetTier !== null && next[targetTier]) {
        next[targetTier] = [...next[targetTier], trackId];
      }
      return next;
    });
    setDirty(true);
  };

  const handleUpdateTierMeta = (tierIndex: number, label: string, color: string) => {
    setTiers((prev) =>
      prev.map((t, idx) => (idx === tierIndex ? { ...t, label, color } : t))
    );
    setDirty(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const entries: { track_id: string; tier_index: number; position: number }[] = [];
      for (let i = 0; i < tiers.length; i++) {
        (buckets[i] ?? []).forEach((trackId, pos) => {
          if (trackMap.has(trackId)) {
            entries.push({ track_id: trackId, tier_index: i, position: pos });
          }
        });
      }
      const saved = await api.put<UserTierBoard>("/api/v1/tier-list/me", {
        tier_count: tiers.length,
        tiers: tiers.map((t, idx) => ({
          tier_index: idx,
          label: t.label.trim() || `T${idx + 1}`,
          color: /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : "#F5B041",
        })),
        entries,
      });
      applyBoard(saved);
      setRefreshVersion((v) => v + 1);
      notify(`梯度表已同步云端（已排 ${saved.entries.length} 首）`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存梯度表失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleExportPoster = async () => {
    setExporting(true);
    try {
      const out = await renderTierPosterPng({
        tiers,
        buckets,
        trackMap,
        resolveCoverUrl: (rel) => api.resolveAssetUrl(rel),
        nickname: user?.nickname || "HACHI 听众",
      });
      setPoster(out);
    } catch (err) {
      notify(err instanceof Error ? err.message : "生成梯度海报失败", "error");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Header + Tabs */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text-primary)]"
        >
          <ChevronLeft size={16} /> 返回
        </button>

        <div className="flex rounded-full bg-[var(--bg-elevated)] p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab("mine")}
            className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 font-semibold transition ${
              tab === "mine"
                ? "bg-[var(--accent-honey)] text-white"
                : "text-[var(--text-secondary)]"
            }`}
          >
            <Layers size={13} /> 我的梯度
          </button>
          <button
            type="button"
            onClick={() => setTab("community")}
            className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 font-semibold transition ${
              tab === "community"
                ? "bg-[var(--accent-honey)] text-white"
                : "text-[var(--text-secondary)]"
            }`}
          >
            <Award size={13} /> 全站均分
          </button>
        </div>
      </div>

      {tab === "community" ? (
        <MobileCommunityRankings
          refreshVersion={refreshVersion}
          onJumpToRank={(track) => {
            setTab("mine");
            setAssigningTrack(track);
          }}
          onTrackMore={onTrackMore}
        />
      ) : loading || !board ? (
        <div className="py-16">
          <HoneyStarLoader label="正在加载个人梯度表..." />
        </div>
      ) : (
        <div className="space-y-4">
          {/* Action Toolbar */}
          <div className="hs-glass space-y-3 rounded-2xl p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs">
                <span className="text-[var(--text-secondary)]">层数</span>
                <button
                  type="button"
                  disabled={tiers.length <= 3}
                  onClick={() => handleChangeTierCount(-1)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-surface)] disabled:opacity-35"
                >
                  <Minus size={13} />
                </button>
                <span className="tabular-nums w-6 text-center font-bold text-[var(--accent-honey)]">
                  {tiers.length}
                </span>
                <button
                  type="button"
                  disabled={tiers.length >= 10}
                  onClick={() => handleChangeTierCount(1)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-surface)] disabled:opacity-35"
                >
                  <Plus size={13} />
                </button>
              </div>

              <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                已排 {trackTierLookup.size} / {allTracks.length} 首
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving || !dirty}
                onClick={() => void handleSave()}
                className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3 text-xs font-semibold text-white shadow-sm disabled:opacity-45"
              >
                <Save size={14} /> {saving ? "同步中..." : dirty ? "保存至云端 *" : "已同步"}
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportPoster()}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] disabled:opacity-45"
              >
                <ImageDown size={14} /> {exporting ? "渲染中..." : "导出海报"}
              </button>
              {dirty && (
                <button
                  type="button"
                  onClick={() => applyBoard(board)}
                  className="flex min-h-[42px] items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text-secondary)]"
                  aria-label="撤销未保存改动"
                >
                  <RotateCcw size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Tier Rows */}
          <div className="space-y-2.5">
            {tiers.map((tier, idx) => {
              const ids = buckets[idx] ?? [];
              const raw = tiers.length - idx;
              const norm = ((raw / tiers.length) * 10).toFixed(1);
              return (
                <div
                  key={idx}
                  className="hs-glass overflow-hidden rounded-2xl border border-[var(--border-subtle)]"
                >
                  <div
                    className="flex items-center justify-between px-3 py-2"
                    style={{
                      backgroundColor: `${tier.color}22`,
                      borderLeft: `4px solid ${tier.color}`,
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[var(--text-primary)]">
                        {tier.label || `T${idx + 1}`}
                      </span>
                      <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                        {raw}/{tiers.length} · {norm}分 · {ids.length} 首
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingTier(tier)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-surface)]/80 px-2 py-1 text-[11px] text-[var(--text-secondary)]"
                    >
                      <Pencil size={11} /> 改名/改色
                    </button>
                  </div>

                  <div className="p-2.5">
                    {ids.length === 0 ? (
                      <p className="py-2 text-center text-[11px] text-[var(--text-secondary)]">
                        点击下方待分级歌曲即可排入本层
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {ids.map((tid) => {
                          const track = trackMap.get(tid);
                          if (!track) return null;
                          const cover = api.resolveAssetUrl(
                            track.cover_thumb_url || track.cover_full_url
                          );
                          return (
                            <button
                              key={tid}
                              type="button"
                              onClick={() => setAssigningTrack(track)}
                              className="flex max-w-full items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pl-1.5 pr-2.5 text-left active:scale-[0.98]"
                            >
                              <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-elevated)]">
                                {cover ? (
                                  <img src={cover} alt="" className="h-full w-full object-cover" />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
                                    <Music2 size={14} />
                                  </div>
                                )}
                              </div>
                              <span className="max-w-[140px] truncate text-xs font-medium text-[var(--text-primary)]">
                                {track.title}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Unranked Pool */}
          <section className="hs-glass space-y-2.5 rounded-2xl p-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                待分级曲库池 ({unrankedTracks.length})
              </h2>
              <span className="text-[11px] text-[var(--text-secondary)]">点击歌曲选择梯度</span>
            </div>

            <div className="flex min-h-[40px] items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3">
              <Search size={14} className="shrink-0 text-[var(--text-secondary)]" />
              <input
                value={poolQuery}
                onChange={(e) => setPoolQuery(e.target.value)}
                placeholder="筛选未分级歌曲（曲名 / 别名 / 原唱）"
                className="w-full bg-transparent text-xs text-[var(--text-primary)] outline-none"
              />
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {(["all", "original", "cover", "live", "collab"] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setPoolCategory(cat)}
                  className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium ${
                    poolCategory === cat
                      ? "bg-[var(--accent-honey)] text-white"
                      : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                  }`}
                >
                  {cat === "all" ? "全部" : CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>

            <div className="max-h-[340px] space-y-1.5 overflow-y-auto pr-0.5">
              {unrankedTracks.slice(0, 80).map((track) => {
                const cover = api.resolveAssetUrl(
                  track.cover_thumb_url || track.cover_full_url
                );
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => setAssigningTrack(track)}
                    className="flex min-h-[52px] w-full items-center gap-2.5 rounded-xl bg-[var(--bg-surface)] px-2.5 py-2 text-left active:scale-[0.99]"
                  >
                    <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-elevated)]">
                      {cover ? (
                        <img src={cover} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
                          <Music2 size={15} />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {track.title}
                      </p>
                      <p className="truncate text-[11px] text-[var(--text-secondary)]">
                        {track.original_artist || track.album_title || CATEGORY_LABELS[track.category]}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-[var(--accent-honey-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-honey)]">
                      分级
                    </span>
                  </button>
                );
              })}
              {unrankedTracks.length === 0 && (
                <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
                  没有待分级的歌曲了
                </p>
              )}
              {unrankedTracks.length > 80 && (
                <p className="py-2 text-center text-[11px] text-[var(--text-secondary)]">
                  已显示前 80 首，请输入关键词精准筛选
                </p>
              )}
            </div>
          </section>
        </div>
      )}

      <MobileTierAssignSheet
        track={assigningTrack}
        currentTierIdx={
          assigningTrack ? (trackTierLookup.get(assigningTrack.id) ?? null) : null
        }
        tiers={tiers}
        onClose={() => setAssigningTrack(null)}
        onAssign={assignTrackToTier}
        onPlay={(track) => void playTrack(track, allTracks)}
        onMore={onTrackMore}
      />

      <MobileTierEditSheet
        tier={editingTier}
        tierCount={tiers.length}
        onClose={() => setEditingTier(null)}
        onUpdate={handleUpdateTierMeta}
      />

      <TierPosterModal poster={poster} onClose={() => setPoster(null)} />
    </div>
  );
};
