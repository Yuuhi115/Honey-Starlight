import React, { useCallback, useEffect, useState } from "react";
import { formatBytes, type CachePolicy, type TrackSummary } from "@honey-starlight/shared";
import { ChevronLeft, HardDrive, Play, Trash2 } from "lucide-react";
import {
  clearAllCachedAudio,
  deleteCachedAudio,
  getCacheStats,
  loadCachedMetaMap,
  type CacheStats,
} from "../lib/mobileBridge";
import { usePlayer } from "../state/PlayerContext";
import { useSettings } from "../state/SettingsContext";
import { useToast } from "../state/ToastContext";

interface CachePageProps {
  onBack: () => void;
}

const POLICIES: { key: CachePolicy; title: string; desc: string }[] = [
  { key: "auto", title: "边听边缓存（推荐）", desc: "播放云端曲目时自动保存至手机，下次无网秒播" },
  { key: "manual", title: "仅手动缓存", desc: "默认在线流式播放，点击缓存按钮才下载到本地" },
  { key: "off", title: "关闭本地缓存", desc: "节省手机空间，仅在线流式播放" },
];

export const CachePage: React.FC<CachePageProps> = ({ onBack }) => {
  const { settings, updateSettings } = useSettings();
  const { playTrack, refreshCacheState } = usePlayer();
  const { notify } = useToast();

  const [stats, setStats] = useState<CacheStats>({ count: 0, totalBytes: 0, trackIds: [] });
  const [cachedTracks, setCachedTracks] = useState<TrackSummary[]>([]);

  const reload = useCallback(async () => {
    try {
      const s = await getCacheStats();
      setStats(s);
      const metaMap = loadCachedMetaMap();
      const list = s.trackIds
        .map((id) => metaMap[id])
        .filter((item): item is TrackSummary => Boolean(item));
      setCachedTracks(list);
      await refreshCacheState();
    } catch {
      // ignore in web preview
    }
  }, [refreshCacheState]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const handleDeleteOne = async (trackId: string) => {
    await deleteCachedAudio(trackId);
    notify("已移除该曲目缓存", "info");
    await reload();
  };

  const handleClearAll = async () => {
    await clearAllCachedAudio();
    notify("已清空全部音频缓存", "success");
    await reload();
  };

  return (
    <div className="space-y-5 pb-8">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[42px] items-center gap-1 text-sm font-medium text-[var(--accent-honey)]"
        >
          <ChevronLeft size={18} /> 返回
        </button>
        {stats.count > 0 && (
          <button
            type="button"
            onClick={() => void handleClearAll()}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-[#d64545]/10 px-3.5 text-xs font-medium text-[var(--status-danger)]"
          >
            <Trash2 size={14} /> 清空全部
          </button>
        )}
      </div>

      <div className="hs-glass flex items-center justify-between rounded-[24px] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
            <HardDrive size={22} />
          </div>
          <div>
            <p className="text-sm font-bold text-[var(--text-primary)]">手机离线音频缓存</p>
            <p className="tabular-nums mt-0.5 text-xs text-[var(--text-secondary)]">
              已缓存 {stats.count} 首 · 占用 {formatBytes(stats.totalBytes)}
            </p>
          </div>
        </div>
      </div>

      {/* 3-tier cache policy */}
      <section className="space-y-2">
        <h3 className="px-1 text-xs font-semibold text-[var(--text-secondary)]">缓存策略</h3>
        <div className="space-y-2">
          {POLICIES.map((p) => {
            const active = settings.cachePolicy === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => updateSettings({ cachePolicy: p.key })}
                className={`w-full rounded-2xl border p-3.5 text-left transition ${
                  active
                    ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                }`}
              >
                <p className="text-sm font-semibold text-[var(--text-primary)]">{p.title}</p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{p.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Cache Limit */}
      <section className="hs-glass rounded-2xl p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[var(--text-primary)]">缓存空间上限（超限自动 LRU 清理）</span>
          <span className="tabular-nums font-bold text-[var(--accent-honey)]">{settings.cacheLimitGb} GB</span>
        </div>
        <input
          type="range"
          min={1}
          max={10}
          step={1}
          value={settings.cacheLimitGb}
          onChange={(e) => updateSettings({ cacheLimitGb: Number(e.target.value) })}
          className="mt-3 w-full accent-[var(--accent-honey)]"
        />
      </section>

      {/* Cached Tracks */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
            已离线缓存曲目 ({cachedTracks.length})
          </h3>
          {cachedTracks.length > 0 && (
            <button
              type="button"
              onClick={() => void playTrack(cachedTracks[0], cachedTracks)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-honey)]"
            >
              <Play size={13} /> 离线连播
            </button>
          )}
        </div>
        {cachedTracks.length === 0 ? (
          <p className="py-8 text-center text-xs text-[var(--text-secondary)]">
            还没有离线缓存曲目，在曲目菜单中点击「下载到本地离线缓存」即可保存
          </p>
        ) : (
          <div className="space-y-1.5">
            {cachedTracks.map((t) => (
              <div
                key={t.id}
                className="hs-glass flex min-h-[54px] items-center justify-between gap-2 rounded-2xl px-3.5 py-2"
              >
                <button
                  type="button"
                  onClick={() => void playTrack(t, cachedTracks)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-medium text-[var(--text-primary)]">{t.title}</p>
                  <p className="truncate text-xs text-[var(--text-secondary)]">
                    {t.original_artist || t.album_title || t.artist}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteOne(t.id)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] active:text-[var(--status-danger)]"
                  aria-label="删除缓存"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
