import React from "react";
import {
  Award,
  ChevronRight,
  HardDrive,
  Scissors,
  Settings,
  Sparkles,
  Subtitles,
  User,
} from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { useLocalLibrary } from "../state/LocalLibraryContext";
import { usePlayer } from "../state/PlayerContext";

interface MinePageProps {
  onOpenTierRankings: () => void;
  onOpenCache: () => void;
  onOpenSettings: () => void;
  onOpenCrawlStudio: () => void;
  onOpenLyricsStudio: () => void;
  onOpenLocalLibrary: () => void;
  onOpenFloatingLyrics: () => void;
}

export const MinePage: React.FC<MinePageProps> = ({
  onOpenTierRankings,
  onOpenCache,
  onOpenSettings,
  onOpenCrawlStudio,
  onOpenLyricsStudio,
  onOpenLocalLibrary,
  onOpenFloatingLyrics,
}) => {
  const { user } = useAuth();
  const { localTracks } = useLocalLibrary();
  const { cachedTrackIds, recentTracks } = usePlayer();

  return (
    <div className="space-y-5 pb-8">
      {/* User Header Card */}
      <div className="hs-glass flex items-center gap-3.5 rounded-[26px] p-4 shadow-sm">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#f5b041] to-[#d48817] text-white shadow">
          <User size={26} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold text-[var(--text-primary)]">
            {user?.nickname || "HACHI 听众"}
          </h1>
          <p className="truncate text-xs text-[var(--text-secondary)]">
            {user?.email}
          </p>
        </div>
      </div>

      {/* Quick Counters */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={onOpenLocalLibrary}
          className="hs-glass rounded-2xl p-3 text-left"
        >
          <p className="text-[11px] text-[var(--text-secondary)]">本机曲库</p>
          <p className="tabular-nums mt-1 text-lg font-bold text-[var(--accent-honey)]">
            {localTracks.length} <span className="text-[11px] font-normal text-[var(--text-secondary)]">首</span>
          </p>
        </button>
        <button
          type="button"
          onClick={onOpenCache}
          className="hs-glass rounded-2xl p-3 text-left"
        >
          <p className="text-[11px] text-[var(--text-secondary)]">离线缓存</p>
          <p className="tabular-nums mt-1 text-lg font-bold text-[var(--text-primary)]">
            {cachedTrackIds.size} <span className="text-[11px] font-normal text-[var(--text-secondary)]">首</span>
          </p>
        </button>
        <div className="hs-glass rounded-2xl p-3">
          <p className="text-[11px] text-[var(--text-secondary)]">最近听过</p>
          <p className="tabular-nums mt-1 text-lg font-bold text-[var(--text-primary)]">
            {recentTracks.length} <span className="text-[11px] font-normal text-[var(--text-secondary)]">首</span>
          </p>
        </div>
      </div>

      {/* Main Feature Menu */}
      <section className="space-y-2">
        <h2 className="px-1 text-xs font-semibold text-[var(--text-secondary)]">核心功能</h2>
        <div className="space-y-2">
          <MenuRow
            icon={<Award size={20} />}
            title="主观梯度排名 & 全站均分榜"
            onClick={onOpenTierRankings}
          />
          <MenuRow
            icon={<HardDrive size={20} />}
            title="离线音频缓存管理"
            onClick={onOpenCache}
          />
          <MenuRow
            icon={<Settings size={20} />}
            title="偏好与系统设置"
            onClick={onOpenSettings}
          />
        </div>
      </section>

      {/* Mobile Studio Section */}
      <section className="space-y-2">
        <h2 className="px-1 text-xs font-semibold text-[var(--text-secondary)]">
          移动端工作室
        </h2>
        <div className="space-y-2">
          <MenuRow
            icon={<Scissors size={20} />}
            title="歌曲采集 & 歌回批量切片"
            onClick={onOpenCrawlStudio}
          />
          <MenuRow
            icon={<Sparkles size={20} />}
            title="手机歌词工作室 & 触屏打点台"
            onClick={onOpenLyricsStudio}
          />
          <MenuRow
            icon={<Subtitles size={20} />}
            title="全局悬浮歌词 & 锁屏歌词"
            onClick={onOpenFloatingLyrics}
          />
        </div>
      </section>
    </div>
  );
};

const MenuRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  desc?: string;
  onClick: () => void;
}> = ({ icon, title, desc, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="hs-glass flex min-h-[60px] w-full items-center gap-3.5 rounded-2xl px-4 py-3 text-left active:scale-[0.99]"
  >
    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
      {icon}
    </div>
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{title}</p>
      {desc && <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">{desc}</p>}
    </div>
    <ChevronRight size={18} className="shrink-0 text-[var(--text-secondary)]" />
  </button>
);
