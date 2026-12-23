import React, { useEffect, useState } from "react";
import type { LyricLine } from "../types/api";
import { formatLyricTime, parseLyricTime, reanchorLyricRange } from "../utils/lyrics";

export interface RangeReanchorModalProps {
  open: boolean;
  lines: LyricLine[];
  defaultStartIdx: number;
  currentTimeMs: number;
  onApply: (nextLines: LyricLine[], summary: string) => void;
  onClose: () => void;
}

export const RangeReanchorModal: React.FC<RangeReanchorModalProps> = ({
  open,
  lines,
  defaultStartIdx,
  currentTimeMs,
  onApply,
  onClose,
}) => {
  const maxIdx = Math.max(0, lines.length - 1);
  const [startIdx, setStartIdx] = useState(0);
  const [endIdx, setEndIdx] = useState(0);
  const [mode, setMode] = useState<"shift" | "linear">("shift");
  const [startTimeText, setStartTimeText] = useState("00:00.00");
  const [endTimeText, setEndTimeText] = useState("00:00.00");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || lines.length === 0) return;
    const s = Math.max(0, Math.min(defaultStartIdx, lines.length - 1));
    const e = lines.length - 1;
    setStartIdx(s);
    setEndIdx(e);
    setMode("shift");
    setStartTimeText(formatLyricTime(currentTimeMs > 0 ? currentTimeMs : lines[s].time_ms));
    setEndTimeText(formatLyricTime(lines[e].time_ms));
    setError(null);
  }, [open, defaultStartIdx, lines, currentTimeMs]);

  if (!open) return null;

  const handleApply = () => {
    setError(null);
    const parsedStart = parseLyricTime(startTimeText);
    if (parsedStart === null) {
      setError("起始锚点时间格式无效（示例：01:23.45）");
      return;
    }
    let parsedEnd: number | undefined;
    if (mode === "linear") {
      const p = parseLyricTime(endTimeText);
      if (p === null) {
        setError("结束锚点时间格式无效（示例：02:40.00）");
        return;
      }
      if (p < parsedStart) {
        setError("结束锚点时间不能早于起始锚点时间");
        return;
      }
      parsedEnd = p;
    }
    const lo = Math.max(0, Math.min(startIdx, endIdx));
    const hi = Math.min(maxIdx, Math.max(startIdx, endIdx));
    const next = reanchorLyricRange(lines, lo, hi, {
      mode,
      newStartMs: parsedStart,
      newEndMs: parsedEnd,
    });
    const modeLabel = mode === "shift" ? "整体平移" : "双锚点线性重排";
    onApply(next, `已对第 ${lo + 1} ~ ${hi + 1} 行执行区间重锚定（${modeLabel}）`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="hs-glass w-full max-w-lg rounded-3xl p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">区间重锚定（歌回停顿/偏移校准）</h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              适用于歌回中途笑场、插话或停顿导致后续整段歌词时间偏移的场景
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
          >
            关闭
          </button>
        </div>

        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">起始行（第几行）</span>
              <select
                value={startIdx}
                onChange={(e) => setStartIdx(Number(e.target.value))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[var(--text-primary)] outline-none"
              >
                {lines.map((l, i) => (
                  <option key={i} value={i}>
                    #{i + 1} [{formatLyricTime(l.time_ms)}] {l.text.slice(0, 18)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">结束行（含该行）</span>
              <select
                value={endIdx}
                onChange={(e) => setEndIdx(Number(e.target.value))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[var(--text-primary)] outline-none"
              >
                {lines.map((l, i) => (
                  <option key={i} value={i}>
                    #{i + 1} [{formatLyricTime(l.time_ms)}] {l.text.slice(0, 18)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode("shift")}
              className={`rounded-xl border px-3 py-2 text-left transition ${
                mode === "shift"
                  ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              <div className="font-semibold">整体平移（单锚点）</div>
              <div className="mt-0.5 text-[11px] opacity-80">按起始行新时间整体前移/后移区间</div>
            </button>
            <button
              type="button"
              onClick={() => setMode("linear")}
              className={`rounded-xl border px-3 py-2 text-left transition ${
                mode === "linear"
                  ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              <div className="font-semibold">线性拉伸（双锚点）</div>
              <div className="mt-0.5 text-[11px] opacity-80">按首尾两行新时间按比例重排区间</div>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="mb-1 block text-[var(--text-secondary)]">起始行新时间 (mm:ss.xx)</span>
              <div className="flex gap-1.5">
                <input
                  value={startTimeText}
                  onChange={(e) => setStartTimeText(e.target.value)}
                  className="hs-tabular w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
                />
                <button
                  type="button"
                  onClick={() => setStartTimeText(formatLyricTime(currentTimeMs))}
                  className="shrink-0 rounded-xl border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--accent-honey)] hover:bg-[var(--accent-honey-soft)]"
                >
                  取当前
                </button>
              </div>
            </div>
            {mode === "linear" && (
              <div>
                <span className="mb-1 block text-[var(--text-secondary)]">结束行新时间 (mm:ss.xx)</span>
                <div className="flex gap-1.5">
                  <input
                    value={endTimeText}
                    onChange={(e) => setEndTimeText(e.target.value)}
                    className="hs-tabular w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
                  />
                  <button
                    type="button"
                    onClick={() => setEndTimeText(formatLyricTime(currentTimeMs))}
                    className="shrink-0 rounded-xl border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--accent-honey)] hover:bg-[var(--accent-honey-soft)]"
                  >
                    取当前
                  </button>
                </div>
              </div>
            )}
          </div>

          {error && <p className="rounded-xl bg-red-500/15 px-3 py-2 text-xs text-[var(--status-danger)]">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="rounded-xl bg-[var(--accent-honey)] px-4 py-2 text-xs font-semibold text-[#111522] hover:brightness-110"
            >
              应用重锚定
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
