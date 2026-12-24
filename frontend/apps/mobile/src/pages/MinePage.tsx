import React from "react";
import {
  Award,
  ChevronRight,
  Download,
  HardDrive,
  Scissors,
  Settings,
  Sparkles,
  User,
} from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

interface MinePageProps {
  onOpenTierRankings: () => void;
  onOpenCache: () => void;
  onOpenSettings: () => void;
}

export const MinePage: React.FC<MinePageProps> = ({
  onOpenTierRankings,
  onOpenCache,
  onOpenSettings,
}) => {
  const { user } = useAuth();
  const { cachedTrackIds, recentTracks } = usePlayer();
  const { notify } = useToast();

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
            {user?.email} · 云端数据与 PC 端实时同步
          </p>
        </div>
      </div>

      {/* Quick Counters */}
      <div className="grid grid-cols-2 gap-3">
        <div className="hs-glass rounded-2xl p-3.5">
          <p className="text-xs text-[var(--text-secondary)]">本机离线缓存</p>
          <p className="tabular-nums mt-1 text-xl font-bold text-[var(--accent-honey)]">
            {cachedTrackIds.size} <span className="text-xs font-normal text-[var(--text-secondary)]">首</span>
          </p>
        </div>
        <div className="hs-glass rounded-2xl p-3.5">
          <p className="text-xs text-[var(--text-secondary)]">最近听过</p>
          <p className="tabular-nums mt-1 text-xl font-bold text-[var(--text-primary)]">
            {recentTracks.length} <span className="text-xs font-normal text-[var(--text-secondary)]">首</span>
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
            desc="3~10 层自由分级，导出 2000px 高清海报发朋友圈"
            onClick={onOpenTierRankings}
          />
          <MenuRow
            icon={<HardDrive size={20} />}
            title="离线音频缓存管理"
            desc="三档缓存策略、无网连播与空间清理"
            onClick={onOpenCache}
          />
          <MenuRow
            icon={<Settings size={20} />}
            title="外观主题、小米保活与账号设置"
            desc="蜂蜜亮色/深夜主题、小米防杀后台引导"
            onClick={onOpenSettings}
          />
        </div>
      </section>

      {/* A2 / A3 Upcoming Mobile Studio Preview */}
      <section className="space-y-2">
        <h2 className="px-1 text-xs font-semibold text-[var(--text-secondary)]">
          移动端工作室（下一阶段 A2 / A3 接入）
        </h2>
        <div className="space-y-2">
          <MenuRow
            icon={<Scissors size={20} />}
            title="YouTube 歌曲爬取 & 歌回批量切片"
            desc="阶段 A2 接入：内置免 Python 内核与 3 步向导"
            badge="A2"
            onClick={() => notify("歌曲爬取与歌回切片将在 A2（v0.2.0）正式上线", "info")}
          />
          <MenuRow
            icon={<Sparkles size={20} />}
            title="手机歌词工作室 & BYOK AI 打点台"
            desc="阶段 A2 接入：三轨流式生成与全屏拇指打点"
            badge="A2"
            onClick={() => notify("歌词工作室与 BYOK AI 将在 A2（v0.2.0）正式上线", "info")}
          />
          <MenuRow
            icon={<Download size={20} />}
            title="安卓全局透明穿透悬浮歌词"
            desc="阶段 A3 接入：双行悬浮窗与通知栏防锁死解锁"
            badge="A3"
            onClick={() => notify("安卓全局悬浮歌词将在 A3（v0.3.0）正式上线", "info")}
          />
        </div>
      </section>
    </div>
  );
};

const MenuRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  desc: string;
  badge?: string;
  onClick: () => void;
}> = ({ icon, title, desc, badge, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="hs-glass flex min-h-[64px] w-full items-center gap-3.5 rounded-2xl px-4 py-3 text-left active:scale-[0.99]"
  >
    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
      {icon}
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2">
        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{title}</p>
        {badge && (
          <span className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-bold text-[var(--text-secondary)]">
            {badge}
          </span>
        )}
      </div>
      <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">{desc}</p>
    </div>
    <ChevronRight size={18} className="shrink-0 text-[var(--text-secondary)]" />
  </button>
);
