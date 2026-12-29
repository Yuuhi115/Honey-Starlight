import React, { useEffect, useState } from "react";
import { formatDuration } from "@honey-starlight/shared";
import { Loader2, Music, Scissors } from "lucide-react";
import {
  biliGetVideoPages,
  type BiliVideoItem,
  type BiliVideoPage,
} from "../lib/bilibiliBridge";
import { useToast } from "../state/ToastContext";
import { BottomSheet } from "./BottomSheet";

interface BilibiliMultiPSheetProps {
  video: BiliVideoItem | null;
  onClose: () => void;
  onPickSingle: (url: string, title: string, uploader: string) => void;
  onPickSlice: (url: string, title: string) => void;
}

export const BilibiliMultiPSheet: React.FC<BilibiliMultiPSheetProps> = ({
  video,
  onClose,
  onPickSingle,
  onPickSlice,
}) => {
  const { notify } = useToast();
  const [pages, setPages] = useState<BiliVideoPage[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!video) {
      setPages([]);
      return;
    }
    let alive = true;
    setLoading(true);
    void biliGetVideoPages(video.bvid)
      .then((list) => {
        if (alive) setPages(list);
      })
      .catch((err) => {
        if (alive) notify(err instanceof Error ? err.message : "加载分 P 列表失败", "error");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [notify, video]);

  return (
    <BottomSheet
      open={Boolean(video)}
      onClose={onClose}
      title={video ? `选择分 P（共 ${pages.length || video.pageCount} P）` : "选择分 P"}
      subtitle={video?.title}
      maxHeightClass="max-h-[78dvh]"
    >
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-[var(--text-secondary)]">
          <Loader2 size={16} className="animate-spin text-[var(--accent-honey)]" /> 正在获取分 P 列表...
        </div>
      ) : pages.length === 0 ? (
        <div className="py-8 text-center text-xs text-[var(--text-secondary)]">暂未获取到分 P 信息</div>
      ) : (
        <div className="space-y-2 pb-2">
          {pages.map((p) => {
            const isLong = p.durationSec >= 1200;
            return (
              <div
                key={p.page}
                className="flex items-center gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 p-3"
              >
                <span className="tabular-nums flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-honey-soft)] text-[11px] font-bold text-[var(--accent-honey)]">
                  P{p.page}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{p.part}</p>
                  <p className="tabular-nums mt-0.5 text-[10px] text-[var(--text-secondary)]">
                    {formatDuration(p.durationSec)}
                    {isLong ? " · 建议歌回切片" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onPickSingle(p.url, p.part || video?.title || "", video?.uploader || "");
                    onClose();
                  }}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl bg-[var(--accent-honey)] px-2.5 text-[11px] font-semibold text-white"
                >
                  <Music size={12} /> 采集
                </button>
                {isLong && (
                  <button
                    type="button"
                    onClick={() => {
                      onPickSlice(p.url, p.part || video?.title || "");
                      onClose();
                    }}
                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl bg-[var(--bg-surface-solid)] px-2.5 text-[11px] font-medium text-[var(--text-primary)]"
                  >
                    <Scissors size={12} /> 切片
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </BottomSheet>
  );
};
