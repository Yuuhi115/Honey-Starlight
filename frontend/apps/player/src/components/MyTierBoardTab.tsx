import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CATEGORY_LABELS,
  type TierDefinition,
  type TrackCategory,
  type TrackSummary,
  type UserTierBoard,
} from "@honey-starlight/shared";
import { Check, ChevronDown, ImageDown, Minus, Music2, Play, Plus, RotateCcw, Save, Search } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";
import { TierExportModal } from "./TierExportModal";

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

export interface EditableTier {
  tier_index: number;
  label: string;
  color: string;
}

interface MyTierBoardTabProps {
  board: UserTierBoard;
  allTracks: TrackSummary[];
  initialFilterQuery?: string;
  onBoardSaved: (next: UserTierBoard) => void;
}

function buildNormalizedScore(tierIndex: number, tierCount: number): string {
  const raw = tierCount - tierIndex;
  return ((raw / tierCount) * 10).toFixed(2);
}

export const MyTierBoardTab: React.FC<MyTierBoardTabProps> = ({
  board,
  allTracks,
  initialFilterQuery = "",
  onBoardSaved,
}) => {
  const { api, user } = useAuth();
  const { playTrack } = usePlayer();
  const { notify } = useToast();
  const [exportOpen, setExportOpen] = useState(false);

  const [tiers, setTiers] = useState<EditableTier[]>(() =>
    board.tiers.map((t) => ({ tier_index: t.tier_index, label: t.label, color: t.color }))
  );
  const [buckets, setBuckets] = useState<Record<number, string[]>>(() => {
    const map: Record<number, string[]> = {};
    for (let i = 0; i < board.tier_count; i++) map[i] = [];
    const sorted = [...board.entries].sort((a, b) => a.position - b.position);
    for (const entry of sorted) {
      if (map[entry.tier_index]) map[entry.tier_index].push(entry.track_id);
    }
    return map;
  });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragTrackId, setDragTrackId] = useState<string | null>(null);
  const [dragOverTier, setDragOverTier] = useState<number | "pool" | null>(null);
  const [openMenu, setOpenMenu] = useState<{
    trackId: string;
    tierIdx: number;
    left: number;
    top: number;
    openUp: boolean;
  } | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-tier-card-menu]")) return;
      setOpenMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    const handleRepositionClose = () => setOpenMenu(null);
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleRepositionClose, true);
    window.addEventListener("resize", handleRepositionClose);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleRepositionClose, true);
      window.removeEventListener("resize", handleRepositionClose);
    };
  }, [openMenu]);

  const [poolQuery, setPoolQuery] = useState(initialFilterQuery);
  const [poolCategory, setPoolCategory] = useState<TrackCategory | "all">("all");

  const trackMap = useMemo(() => new Map(allTracks.map((t) => [t.id, t])), [allTracks]);

  const placedIds = useMemo(() => {
    const s = new Set<string>();
    Object.values(buckets).forEach((ids) => ids.forEach((id) => s.add(id)));
    return s;
  }, [buckets]);

  const unrankedTracks = useMemo(() => {
    const q = poolQuery.trim().toLowerCase();
    return allTracks.filter((t) => {
      if (placedIds.has(t.id)) return false;
      if (poolCategory !== "all" && t.category !== poolCategory) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.original_artist ?? "").toLowerCase().includes(q) ||
        t.aliases.some((a) => a.alias.toLowerCase().includes(q))
      );
    });
  }, [allTracks, placedIds, poolCategory, poolQuery]);

  const handleChangeTierCount = (delta: number) => {
    const nextCount = Math.max(3, Math.min(10, tiers.length + delta));
    if (nextCount === tiers.length) return;
    if (nextCount > tiers.length) {
      const preset = DEFAULT_TIER_PRESETS[nextCount - 1] ?? { label: `T${nextCount}`, color: "#94A3B8" };
      setTiers((prev) => [
        ...prev,
        { tier_index: prev.length, label: preset.label, color: preset.color },
      ]);
      setBuckets((prev) => ({ ...prev, [nextCount - 1]: [] }));
    } else {
      let returnedCount = 0;
      setBuckets((prev) => {
        const next: Record<number, string[]> = {};
        for (let i = 0; i < nextCount; i++) next[i] = prev[i] ?? [];
        for (let i = nextCount; i < tiers.length; i++) {
          returnedCount += (prev[i] ?? []).length;
        }
        return next;
      });
      setTiers((prev) => prev.slice(0, nextCount));
      if (returnedCount > 0) {
        notify(`已缩减至 ${nextCount} 层，原低层级 ${returnedCount} 首歌曲已退回待分级曲库池`, "info");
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

  const handleResetToSaved = () => {
    setTiers(board.tiers.map((t: TierDefinition) => ({ tier_index: t.tier_index, label: t.label, color: t.color })));
    const map: Record<number, string[]> = {};
    for (let i = 0; i < board.tier_count; i++) map[i] = [];
    [...board.entries]
      .sort((a, b) => a.position - b.position)
      .forEach((e) => {
        if (map[e.tier_index]) map[e.tier_index].push(e.track_id);
      });
    setBuckets(map);
    setDirty(false);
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
      onBoardSaved(saved);
      setDirty(false);
      notify(`梯度表已保存至云端（已分级 ${saved.entries.length} 首）`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存梯度表失败", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={boardRef} className="space-y-4">
      <div className="hs-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-1.5">
            <span className="text-[var(--text-secondary)]">梯度层数</span>
            <button
              type="button"
              disabled={tiers.length <= 3}
              onClick={() => handleChangeTierCount(-1)}
              className="rounded p-1 hover:bg-[var(--bg-surface)] disabled:opacity-30"
            >
              <Minus size={12} />
            </button>
            <span className="tabular-nums w-6 text-center font-semibold text-[var(--accent-honey)]">
              {tiers.length}
            </span>
            <button
              type="button"
              disabled={tiers.length >= 10}
              onClick={() => handleChangeTierCount(1)}
              className="rounded p-1 hover:bg-[var(--bg-surface)] disabled:opacity-30"
            >
              <Plus size={12} />
            </button>
          </div>
          <span className="text-[var(--text-secondary)]">
            个人 1~{tiers.length} 分将自动换算为 10 分制参与全站均分 · 已排 {placedIds.size} /{" "}
            {allTracks.length} 首
          </span>
        </div>

        <div className="flex items-center gap-2">
          {dirty && (
            <button
              type="button"
              onClick={handleResetToSaved}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw size={12} /> 撤销未保存
            </button>
          )}
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-medium text-[var(--text-primary)] hover:border-[var(--accent-honey)]"
          >
            <ImageDown size={13} className="text-[var(--accent-honey)]" /> 导出分享长图
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="relative inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-4 py-1.5 font-semibold text-[#0b1020] hover:bg-[var(--accent-honey-hover)] disabled:opacity-50"
          >
            {dirty && (
              <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[var(--status-danger)] ring-2 ring-[var(--bg-canvas)]" />
            )}
            <Save size={13} /> {saving ? "保存中..." : "保存同步"}
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {tiers.map((tier, idx) => {
          const trackIds = buckets[idx] ?? [];
          const rawScore = tiers.length - idx;
          return (
            <div
              key={idx}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setDragOverTier(idx);
              }}
              onDragLeave={() => setDragOverTier((cur) => (cur === idx ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/plain") || dragTrackId;
                if (id) assignTrackToTier(id, idx);
                setDragTrackId(null);
                setDragOverTier(null);
              }}
              className={`hs-glass flex min-h-[82px] rounded-2xl transition ${
                dragOverTier === idx ? "ring-2 ring-[var(--accent-honey)]" : ""
              }`}
            >
              <div
                className="flex w-28 shrink-0 flex-col items-center justify-center gap-1 rounded-l-2xl p-2.5 text-center"
                style={{ backgroundColor: `${tier.color}26`, borderRight: `3px solid ${tier.color}` }}
              >
                <input
                  value={tier.label}
                  maxLength={12}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTiers((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, label: val } : item))
                    );
                    setDirty(true);
                  }}
                  className="w-full rounded bg-transparent text-center text-sm font-bold text-[var(--text-primary)] outline-none focus:bg-black/20"
                />
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
                  <span className="tabular-nums">
                    {rawScore}/{tiers.length} · {buildNormalizedScore(idx, tiers.length)}分
                  </span>
                  <input
                    type="color"
                    value={tier.color}
                    onChange={(e) => {
                      const color = e.target.value;
                      setTiers((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, color } : item))
                      );
                      setDirty(true);
                    }}
                    className="h-3.5 w-3.5 cursor-pointer rounded border-0 bg-transparent p-0"
                    title="自定义层级色标"
                  />
                </div>
              </div>

              <div className="flex flex-1 flex-wrap items-center gap-2 p-2.5">
                {trackIds.length === 0 ? (
                  <span className="px-2 text-[11px] text-[var(--text-secondary)]/70">
                    拖拽曲目至此，或在下方曲库池快捷选择「{tier.label || `T${idx + 1}`}」
                  </span>
                ) : (
                  trackIds.map((id) => {
                    const track = trackMap.get(id);
                    if (!track) return null;
                    const thumb = api.resolveAssetUrl(track.cover_thumb_url);
                    const isMenuOpen = openMenu?.trackId === id;
                    return (
                      <div
                        key={id}
                        draggable
                        onDragStart={(e) => {
                          setOpenMenu(null);
                          setDragTrackId(id);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", id);
                        }}
                        onDragEnd={() => {
                          setDragTrackId(null);
                          setDragOverTier(null);
                        }}
                        className={`group relative flex cursor-grab select-none items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 py-1.5 pl-1.5 pr-1.5 text-xs shadow-sm transition active:cursor-grabbing ${
                          dragTrackId === id ? "opacity-50" : "hover:border-[var(--accent-honey)]/50"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void playTrack(track, allTracks)}
                          className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-canvas)]"
                          title="点击试听"
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={track.title}
                              draggable={false}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
                              <Music2 size={14} />
                            </div>
                          )}
                          <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                            <Play size={12} className="text-white" />
                          </span>
                        </button>
                        <div className="max-w-[136px] min-w-0">
                          <p className="truncate font-medium text-[var(--text-primary)]">{track.title}</p>
                        </div>
                        <div data-tier-card-menu>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isMenuOpen) {
                                setOpenMenu(null);
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              const menuWidth = 152;
                              const estimatedHeight = Math.min(260, tiers.length * 30 + 48);
                              const openUp = window.innerHeight - rect.bottom < estimatedHeight + 16;
                              const left = Math.max(
                                12,
                                Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12)
                              );
                              const top = openUp ? rect.top - 6 : rect.bottom + 6;
                              setOpenMenu({ trackId: id, tierIdx: idx, left, top, openUp });
                            }}
                            className={`flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] ${
                              isMenuOpen ? "bg-[var(--bg-surface)] text-[var(--accent-honey)]" : ""
                            }`}
                            title="移动层级或移出排行榜"
                          >
                            <ChevronDown
                              size={13}
                              className={`transition-transform ${isMenuOpen ? "rotate-180" : ""}`}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      <section
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setDragOverTier("pool");
        }}
        onDragLeave={() => setDragOverTier((cur) => (cur === "pool" ? null : cur))}
        onDrop={(e) => {
          e.preventDefault();
          const id = e.dataTransfer.getData("text/plain") || dragTrackId;
          if (id) assignTrackToTier(id, null);
          setDragTrackId(null);
          setDragOverTier(null);
        }}
        className={`hs-glass space-y-3 rounded-2xl p-4 ${
          dragOverTier === "pool" ? "ring-2 ring-[var(--accent-star)]" : ""
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <h3 className="font-semibold text-[var(--text-primary)]">
            待分级曲库池（剩余 {unrankedTracks.length} 首）
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={poolCategory}
              onChange={(e) => setPoolCategory(e.target.value as TrackCategory | "all")}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[var(--text-primary)] outline-none"
            >
              <option value="all">全部分类</option>
              {(Object.keys(CATEGORY_LABELS) as TrackCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1">
              <Search size={12} className="text-[var(--text-secondary)]" />
              <input
                value={poolQuery}
                onChange={(e) => setPoolQuery(e.target.value)}
                placeholder="筛选曲名 / 别名 / 原唱"
                className="w-40 bg-transparent text-[var(--text-primary)] outline-none"
              />
            </div>
          </div>
        </div>

        {unrankedTracks.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
            当前筛选下没有待分级曲目。
          </p>
        ) : (
          <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {unrankedTracks.map((track) => {
              const thumb = api.resolveAssetUrl(track.cover_thumb_url);
              return (
                <div
                  key={track.id}
                  draggable
                  onDragStart={(e) => {
                    setOpenMenu(null);
                    setDragTrackId(track.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", track.id);
                  }}
                  onDragEnd={() => {
                    setDragTrackId(null);
                    setDragOverTier(null);
                  }}
                  className={`flex cursor-grab select-none items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-2 text-xs transition hover:border-[var(--accent-honey)]/60 active:cursor-grabbing ${
                    dragTrackId === track.id ? "opacity-50" : ""
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-canvas)]">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={track.title}
                          draggable={false}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
                          <Music2 size={14} />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--text-primary)]">{track.title}</p>
                      <p className="truncate text-[10px] text-[var(--text-secondary)]">
                        {CATEGORY_LABELS[track.category]}
                        {track.original_artist ? ` · ${track.original_artist}` : ""}
                      </p>
                    </div>
                  </div>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value !== "") {
                        assignTrackToTier(track.id, Number(e.target.value));
                        e.target.value = "";
                      }
                    }}
                    className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2 py-1 text-[11px] text-[var(--accent-honey)] outline-none"
                  >
                    <option value="">分级...</option>
                    {tiers.map((opt, idx) => (
                      <option key={idx} value={idx}>
                        {opt.label || `T${idx + 1}`} ({tiers.length - idx}/{tiers.length})
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {openMenu &&
        createPortal(
          <div
            data-tier-card-menu
            style={{
              position: "fixed",
              left: openMenu.left,
              top: openMenu.top,
              transform: openMenu.openUp ? "translateY(-100%)" : undefined,
              zIndex: 9999,
            }}
            className="w-[152px] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] py-1 shadow-2xl"
          >
            <div className="max-h-56 overflow-y-auto">
              {tiers.map((opt, optIdx) => {
                const isCurrent = optIdx === openMenu.tierIdx;
                return (
                  <button
                    key={optIdx}
                    type="button"
                    onClick={() => {
                      if (!isCurrent) assignTrackToTier(openMenu.trackId, optIdx);
                      setOpenMenu(null);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] transition hover:bg-[var(--bg-elevated)] ${
                      isCurrent
                        ? "font-semibold text-[var(--accent-honey)]"
                        : "text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: opt.color }}
                      />
                      <span className="truncate">移至 {opt.label || `T${optIdx + 1}`}</span>
                    </span>
                    {isCurrent && <Check size={11} className="shrink-0" />}
                  </button>
                );
              })}
            </div>
            <div className="my-1 border-t border-[var(--border-subtle)]" />
            <button
              type="button"
              onClick={() => {
                assignTrackToTier(openMenu.trackId, null);
                setOpenMenu(null);
              }}
              className="flex w-full items-center px-3 py-1.5 text-left text-[11px] font-medium text-[var(--status-danger)] transition hover:bg-[var(--status-danger)]/10"
            >
              移出排行榜
            </button>
          </div>,
          document.body
        )}
      <TierExportModal
        open={exportOpen}
        posterInput={{
          tiers,
          buckets,
          trackMap,
          resolveCoverUrl: (rel) => api.resolveAssetUrl(rel),
          nickname: user?.nickname || "HACHI 听众",
        }}
        onClose={() => setExportOpen(false)}
      />
    </div>
  );
};
