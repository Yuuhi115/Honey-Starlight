import React from "react";
import { EmptyState, formatBytes, type CachePolicy } from "@honey-starlight/shared";
import { HardDrive, Play, Trash2 } from "lucide-react";
import { usePlayer } from "../state/PlayerContext";
import { useSettings } from "../state/SettingsContext";
import { useToast } from "../state/ToastContext";

const POLICY_OPTIONS: { value: CachePolicy; title: string; desc: string }[] = [
  { value: "auto", title: "自动缓存（默认）", desc: "首次流式播放时自动把音频保存到本地磁盘，下次秒开且支持离线播放。" },
  { value: "manual", title: "手动确认缓存", desc: "默认仅在线流式播放，仅当你点击曲目/专辑的下载按钮时才缓存本地。" },
  { value: "off", title: "关闭本地缓存", desc: "不占用本地硬盘空间，所有歌曲仅通过云端流式播放。" },
];

export const CachePage: React.FC = () => {
  const { settings, updateSettings, cachedItems, totalCacheBytes, removeCachedItem, clearCache } =
    useSettings();
  const { playTrack } = usePlayer();
  const { notify } = useToast();

  const maxBytes = settings.maxCacheGb * 1024 * 1024 * 1024;
  const pct = Math.min(100, Math.round((totalCacheBytes / Math.max(maxBytes, 1)) * 100));

  const handleClear = async () => {
    await clearCache();
    notify("已清空全部本地音频缓存", "success");
  };

  return (
    <div className="space-y-6 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">本地音频缓存</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            已缓存 {cachedItems.length} 首 · 占用 {formatBytes(totalCacheBytes)} / {settings.maxCacheGb} GB
          </p>
        </div>

        <button
          type="button"
          disabled={cachedItems.length === 0}
          onClick={() => void handleClear()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/50 px-3.5 py-2 text-xs text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 disabled:opacity-40"
        >
          <Trash2 size={13} /> 一键清空缓存
        </button>
      </div>

      <div className="hs-glass rounded-2xl p-4">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5 text-[var(--text-primary)]">
            <HardDrive size={14} className="text-[var(--accent-star)]" /> 缓存空间占用（超出上限按 LRU 自动淘汰）
          </span>
          <span className="tabular-nums text-[var(--text-secondary)]">{pct}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[var(--accent-star)] to-[var(--accent-honey)] transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {POLICY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                updateSettings({ cachePolicy: opt.value });
                notify(`已切换缓存策略为「${opt.title}」`, "success");
              }}
              className={`rounded-xl border p-3 text-left transition ${
                settings.cachePolicy === opt.value
                  ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 hover:border-[var(--border-strong)]"
              }`}
            >
              <p className="text-xs font-semibold text-[var(--text-primary)]">{opt.title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">{opt.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {cachedItems.length === 0 ? (
        <EmptyState
          title="本地还没有缓存歌曲"
          description="开启「自动缓存」后播放任意歌曲，或在曲库点击下载按钮即可缓存到本地。"
        />
      ) : (
        <div className="space-y-1.5">
          {cachedItems.map((item) => (
            <div
              key={item.trackId}
              className="hs-glass flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-[var(--text-primary)]">
                  {item.track?.title ?? item.trackId}
                </p>
                <p className="truncate text-[11px] text-[var(--text-secondary)]">
                  {item.track?.artist ?? "HACHI"} · {formatBytes(item.sizeBytes)} · 缓存于{" "}
                  {new Date(item.cachedAt).toLocaleString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {item.track && (
                  <button
                    type="button"
                    onClick={() => void playTrack(item.track!)}
                    className="rounded-lg bg-[var(--accent-honey-soft)] p-1.5 text-[var(--accent-honey)] hover:bg-[var(--accent-honey)] hover:text-[#0b1020]"
                  >
                    <Play size={13} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void removeCachedItem(item.trackId)}
                  className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
