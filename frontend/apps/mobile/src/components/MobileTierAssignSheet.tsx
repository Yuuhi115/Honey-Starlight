import React, { useEffect, useState } from "react";
import type { TrackSummary } from "@honey-starlight/shared";
import { Check, MoreHorizontal, Play, Trash2 } from "lucide-react";
import { BottomSheet } from "./BottomSheet";
import type { TierPosterTier } from "../lib/tierPosterExporter";

const COLOR_SWATCHES = [
  "#F59E0B",
  "#F5B041",
  "#EF4444",
  "#FB7185",
  "#F472B6",
  "#A78BFA",
  "#7AA2F7",
  "#38BDF8",
  "#4ADE80",
  "#9CA8C7",
];

interface TrackAssignSheetProps {
  track: TrackSummary | null;
  currentTierIdx: number | null;
  tiers: TierPosterTier[];
  onClose: () => void;
  onAssign: (trackId: string, tierIdx: number | null) => void;
  onPlay: (track: TrackSummary) => void;
  onMore: (track: TrackSummary) => void;
}

export const MobileTierAssignSheet: React.FC<TrackAssignSheetProps> = ({
  track,
  currentTierIdx,
  tiers,
  onClose,
  onAssign,
  onPlay,
  onMore,
}) => {
  if (!track) return null;

  return (
    <BottomSheet
      open={Boolean(track)}
      onClose={onClose}
      title={track.title}
      subtitle={track.original_artist || track.album_title || track.artist || "HACHI"}
    >
      <div className="space-y-3 pb-2">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              onPlay(track);
              onClose();
            }}
            className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-honey)] text-xs font-semibold text-white"
          >
            <Play size={14} fill="currentColor" /> 立即播放
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onMore(track);
            }}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-xs font-medium text-[var(--text-primary)]"
          >
            <MoreHorizontal size={15} /> 更多操作
          </button>
        </div>

        <p className="px-1 text-xs font-medium text-[var(--text-secondary)]">
          选择要放入的梯度层级（点击即生效，记得点击顶部「保存」同步云端）
        </p>

        <div className="grid grid-cols-2 gap-2">
          {tiers.map((tier, idx) => {
            const raw = tiers.length - idx;
            const norm = ((raw / tiers.length) * 10).toFixed(1);
            const selected = currentTierIdx === idx;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  onAssign(track.id, idx);
                  onClose();
                }}
                className={`flex min-h-[50px] items-center justify-between rounded-2xl border px-3 py-2 text-left transition active:scale-[0.98] ${
                  selected
                    ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-3.5 w-3.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tier.color }}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[var(--text-primary)]">
                      {tier.label || `T${idx + 1}`}
                    </p>
                    <p className="tabular-nums text-[10px] text-[var(--text-secondary)]">
                      {raw}/{tiers.length} · {norm}分
                    </p>
                  </div>
                </div>
                {selected && <Check size={16} className="shrink-0 text-[var(--accent-honey)]" />}
              </button>
            );
          })}
        </div>

        {currentTierIdx !== null && (
          <button
            type="button"
            onClick={() => {
              onAssign(track.id, null);
              onClose();
            }}
            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-red-400/30 bg-red-500/10 text-xs font-medium text-red-500"
          >
            <Trash2 size={14} /> 从梯度表移出（退回待分级池）
          </button>
        )}
      </div>
    </BottomSheet>
  );
};

interface TierEditSheetProps {
  tier: TierPosterTier | null;
  tierCount: number;
  onClose: () => void;
  onUpdate: (tierIndex: number, label: string, color: string) => void;
}

export const MobileTierEditSheet: React.FC<TierEditSheetProps> = ({
  tier,
  tierCount,
  onClose,
  onUpdate,
}) => {
  const [label, setLabel] = useState("");
  const [color, setColor] = useState("#F5B041");

  useEffect(() => {
    if (tier) {
      setLabel(tier.label);
      setColor(tier.color);
    }
  }, [tier]);

  if (!tier) return null;

  const rawScore = tierCount - tier.tier_index;
  const normScore = ((rawScore / tierCount) * 10).toFixed(2);

  return (
    <BottomSheet
      open={Boolean(tier)}
      onClose={onClose}
      title={`编辑第 ${tier.tier_index + 1} 层样式`}
      subtitle={`原始分 ${rawScore}/${tierCount} · 归一化 ${normScore} 分`}
    >
      <div className="space-y-4 pb-2">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
            层级名称（最多 10 字）
          </label>
          <input
            value={label}
            maxLength={10}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={`T${tier.tier_index + 1}`}
            className="min-h-[44px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
            层级主题色
          </label>
          <div className="flex flex-wrap gap-2.5">
            {COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setColor(hex)}
                className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition ${
                  color.toUpperCase() === hex.toUpperCase()
                    ? "scale-110 border-[var(--text-primary)]"
                    : "border-transparent"
                }`}
                style={{ backgroundColor: hex }}
                aria-label={hex}
              >
                {color.toUpperCase() === hex.toUpperCase() && (
                  <Check size={16} className="text-white drop-shadow" />
                )}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            onUpdate(tier.tier_index, label.trim() || `T${tier.tier_index + 1}`, color);
            onClose();
          }}
          className="min-h-[46px] w-full rounded-2xl bg-[var(--accent-honey)] text-sm font-semibold text-white"
        >
          应用更改
        </button>
      </div>
    </BottomSheet>
  );
};
