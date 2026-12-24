import React from "react";
import { Music2, Trash2 } from "lucide-react";
import { usePlayer } from "../state/PlayerContext";
import { BottomSheet } from "./BottomSheet";

interface QueueSheetProps {
  open: boolean;
  onClose: () => void;
}

export const QueueSheet: React.FC<QueueSheetProps> = ({ open, onClose }) => {
  const { queue, currentTrack, playTrack, removeFromQueue } = usePlayer();

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`当前播放队列 (${queue.length})`}
      subtitle="点选曲目立即切换，锁屏后原生 Media3 会自动顺延播放"
    >
      {queue.length === 0 ? (
        <p className="py-10 text-center text-xs text-[var(--text-secondary)]">播放队列为空</p>
      ) : (
        <div className="space-y-1.5 pb-3">
          {queue.map((track, idx) => {
            const active = currentTrack?.id === track.id;
            return (
              <div
                key={`${track.id}-${idx}`}
                className={`flex min-h-[50px] items-center gap-2 rounded-2xl px-3 py-2 ${
                  active ? "bg-[var(--accent-honey-soft)]" : "bg-[var(--bg-elevated)]/60"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    void playTrack(track, queue);
                    onClose();
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <Music2
                    size={15}
                    className={active ? "shrink-0 text-[var(--accent-honey)]" : "shrink-0 text-[var(--text-secondary)]"}
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-sm font-medium ${
                        active ? "text-[var(--accent-honey)]" : "text-[var(--text-primary)]"
                      }`}
                    >
                      {track.title}
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-secondary)]">
                      {track.original_artist || track.artist}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => removeFromQueue(track.id)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] active:text-[var(--status-danger)]"
                  aria-label="移出队列"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </BottomSheet>
  );
};
