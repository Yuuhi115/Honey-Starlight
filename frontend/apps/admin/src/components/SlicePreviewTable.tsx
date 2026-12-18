import React from "react";
import {
  formatDuration,
  parseTimestampToSec,
  type ParsedSliceEntry,
} from "@honey-starlight/shared";
import { AlertCircle, Plus, Trash2 } from "lucide-react";

export interface EditableSliceRow extends ParsedSliceEntry {
  startText: string;
  endText: string;
}

export function validateSliceRow(row: EditableSliceRow): {
  startSec: number | null;
  endSec: number | null;
  error: string | null;
} {
  const startSec = parseTimestampToSec(row.startText);
  if (startSec === null) {
    return { startSec: null, endSec: null, error: "开始时间格式无效（需 mm:ss 或 hh:mm:ss）" };
  }
  const endTrimmed = row.endText.trim();
  if (!endTrimmed) {
    return {
      startSec,
      endSec: null,
      error: row.title.trim() ? null : "请填写曲名",
    };
  }
  const endSec = parseTimestampToSec(endTrimmed);
  if (endSec === null) {
    return { startSec, endSec: null, error: "结束时间格式无效（需 mm:ss 或 hh:mm:ss）" };
  }
  if (endSec <= startSec) {
    return { startSec, endSec, error: "结束时间必须晚于开始时间" };
  }
  if (!row.title.trim()) {
    return { startSec, endSec, error: "请填写曲名" };
  }
  return { startSec, endSec, error: null };
}

interface SlicePreviewTableProps {
  rows: EditableSliceRow[];
  disabled?: boolean;
  onChangeRow: (id: string, patch: Partial<EditableSliceRow>) => void;
  onDeleteRow: (id: string) => void;
  onAddRow: () => void;
}

export const SlicePreviewTable: React.FC<SlicePreviewTableProps> = ({
  rows,
  disabled,
  onChangeRow,
  onDeleteRow,
  onAddRow,
}) => {
  const invalidCount = rows.filter((r) => validateSliceRow(r).error !== null).length;

  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[var(--text-primary)]">
            切片解析预览（可直接逐行微调开始 / 结束时间、曲名与原唱）
          </span>
          {invalidCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-danger)]/15 px-2 py-0.5 text-[10px] font-medium text-[var(--status-danger)]">
              <AlertCircle size={11} /> {invalidCount} 行待修正
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onAddRow}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:border-[var(--accent-honey)] disabled:opacity-40"
        >
          <Plus size={12} /> 手动新增一行
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="py-4 text-center text-[11px] text-[var(--text-secondary)]">
          暂无可切片分段，请在上方粘贴 <code className="text-[var(--accent-honey)]">mm:ss-mm:ss 曲名 / 原唱</code> 或点击「手动新增一行」。
        </p>
      ) : (
        <div className="max-h-64 overflow-y-auto pr-1">
          <table className="w-full border-separate border-spacing-y-1.5 text-left text-[11px]">
            <thead>
              <tr className="text-[10px] text-[var(--text-secondary)]">
                <th className="w-8 px-1.5 font-medium">#</th>
                <th className="w-28 px-1.5 font-medium">开始时间</th>
                <th className="w-32 px-1.5 font-medium">结束时间（留空至尾）</th>
                <th className="w-16 px-1.5 font-medium">时长</th>
                <th className="px-1.5 font-medium">曲名</th>
                <th className="w-36 px-1.5 font-medium">原唱（可选）</th>
                <th className="w-8 px-1 text-right font-medium" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const check = validateSliceRow(row);
                const durationLabel =
                  check.startSec !== null && check.endSec !== null && check.endSec > check.startSec
                    ? formatDuration(check.endSec - check.startSec)
                    : check.startSec !== null && !row.endText.trim()
                      ? "至结尾"
                      : "--:--";
                return (
                  <tr key={row.id} className="align-top">
                    <td className="px-1.5 pt-2 tabular-nums text-[var(--text-secondary)]">
                      {idx + 1}
                    </td>
                    <td className="px-1">
                      <input
                        value={row.startText}
                        disabled={disabled}
                        onChange={(e) =>
                          onChangeRow(row.id, {
                            startText: e.target.value,
                            startLabel: e.target.value,
                          })
                        }
                        placeholder="05:12"
                        className={`w-full rounded-lg border px-2 py-1 font-mono tabular-nums outline-none ${
                          check.startSec === null
                            ? "border-[var(--status-danger)] bg-[var(--status-danger)]/10"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] focus:border-[var(--accent-honey)]"
                        }`}
                      />
                    </td>
                    <td className="px-1">
                      <input
                        value={row.endText}
                        disabled={disabled}
                        onChange={(e) =>
                          onChangeRow(row.id, {
                            endText: e.target.value,
                            endLabel: e.target.value,
                            endAutoInferred: false,
                          })
                        }
                        placeholder="09:40"
                        className={`w-full rounded-lg border px-2 py-1 font-mono tabular-nums outline-none ${
                          row.endText.trim() && (check.endSec === null || (check.startSec !== null && check.endSec <= check.startSec))
                            ? "border-[var(--status-danger)] bg-[var(--status-danger)]/10"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] focus:border-[var(--accent-honey)]"
                        }`}
                      />
                      {row.endAutoInferred && (
                        <span className="mt-0.5 block text-[9px] text-[var(--accent-honey)]">
                          由下首起止顺延，建议核对杂谈
                        </span>
                      )}
                    </td>
                    <td className="px-1.5 pt-2 font-mono tabular-nums text-[var(--text-secondary)]">
                      {durationLabel}
                    </td>
                    <td className="px-1">
                      <input
                        value={row.title}
                        disabled={disabled}
                        onChange={(e) => onChangeRow(row.id, { title: e.target.value })}
                        placeholder="曲名"
                        className={`w-full rounded-lg border px-2 py-1 outline-none ${
                          !row.title.trim()
                            ? "border-[var(--status-danger)] bg-[var(--status-danger)]/10"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] focus:border-[var(--accent-honey)]"
                        }`}
                      />
                      {check.error && (
                        <span className="mt-0.5 block text-[10px] text-[var(--status-danger)]">
                          {check.error}
                        </span>
                      )}
                    </td>
                    <td className="px-1">
                      <input
                        value={row.originalArtist}
                        disabled={disabled}
                        onChange={(e) => onChangeRow(row.id, { originalArtist: e.target.value })}
                        placeholder="原唱"
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2 py-1 outline-none focus:border-[var(--accent-honey)]"
                      />
                    </td>
                    <td className="px-1 pt-1 text-right">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onDeleteRow(row.id)}
                        title="删除此分段"
                        className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--status-danger)]/15 hover:text-[var(--status-danger)] disabled:opacity-40"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
