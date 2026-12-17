import React, { useEffect, useState } from "react";
import { formatBytes, HoneyStarLoader, type SystemStatsResponse } from "@honey-starlight/shared";
import { Award, Disc3, Flag, HardDrive, MessageSquare, Music2, RefreshCw, Users } from "lucide-react";
import { useAdminAuth } from "../state/AdminAuthContext";

const ECS_BUDGET_BYTES = 30 * 1024 * 1024 * 1024; // 30 GB safe media budget on 40 GB ECS disk

export const DashboardPage: React.FC = () => {
  const { api, serverUrl } = useAdminAuth();
  const [stats, setStats] = useState<SystemStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadStats = async () => {
    setLoading(true);
    try {
      const res = await api.get<SystemStatsResponse>("/api/v1/admin/system/stats");
      setStats(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStats();
  }, []);

  if (loading || !stats) {
    return (
      <div className="py-16">
        <HoneyStarLoader label="正在获取云端曲库与磁盘指标..." />
      </div>
    );
  }

  const totalStorageBytes = stats.audio_bytes + stats.image_bytes;
  const storagePct = Math.min(100, Math.round((totalStorageBytes / ECS_BUDGET_BYTES) * 100));

  return (
    <div className="space-y-6 pb-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">系统总览</h1>
          <p className="text-xs text-[var(--text-secondary)]">当前连接：{serverUrl}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadStats()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-xs hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
        >
          <RefreshCw size={13} /> 刷新指标
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="hs-glass rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>曲目总数</span>
            <Music2 size={16} className="text-[var(--accent-honey)]" />
          </div>
          <p className="tabular-nums mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {stats.track_count}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
            已上架 {stats.published_track_count} · 草稿 {stats.draft_track_count}
          </p>
        </div>

        <div className="hs-glass rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>专辑总数</span>
            <Disc3 size={16} className="text-[var(--accent-star)]" />
          </div>
          <p className="tabular-nums mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {stats.album_count}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">支持单专封面与曲序管理</p>
        </div>

        <div className="hs-glass rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>注册用户</span>
            <Users size={16} className="text-[var(--status-success)]" />
          </div>
          <p className="tabular-nums mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {stats.user_count}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">全站邀请码准入制</p>
        </div>

        <div className="hs-glass rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>云端媒体占用</span>
            <HardDrive size={16} className="text-[var(--accent-honey)]" />
          </div>
          <p className="tabular-nums mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {formatBytes(totalStorageBytes)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
            音频 {formatBytes(stats.audio_bytes)} · 图片 {formatBytes(stats.image_bytes)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="hs-glass rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>全站评论总数</span>
            <MessageSquare size={16} className="text-[var(--accent-star)]" />
          </div>
          <p className="tabular-nums mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {stats.comment_count ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">覆盖单曲与专辑纯文字评论</p>
        </div>

        <div className="hs-glass rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>待处理举报</span>
            <Flag size={16} className="text-[var(--status-danger)]" />
          </div>
          <p className="tabular-nums mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {stats.pending_report_count ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">可在「评论与举报」一键处置</p>
        </div>

        <div className="hs-glass rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>已评分曲目 / 活跃评委</span>
            <Award size={16} className="text-[var(--accent-honey)]" />
          </div>
          <p className="tabular-nums mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {stats.rated_track_count ?? 0} 首 · {stats.active_rater_count ?? 0} 人
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
            累计 {stats.total_rating_entries ?? 0} 条有效梯度评分
          </p>
        </div>
      </div>

      <div className="hs-glass rounded-2xl p-5">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-medium text-[var(--text-primary)]">
            阿里云 40GB 云盘媒体安全水位（建议媒体总量 ≤ 30GB）
          </span>
          <span className="tabular-nums text-[var(--text-secondary)]">{storagePct}%</span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[var(--accent-star)] to-[var(--accent-honey)]"
            style={{ width: `${storagePct}%` }}
          />
        </div>
        <p className="mt-3 text-xs text-[var(--text-secondary)]">
          提示：M1A 转码采用 192kbps AAC + loudnorm，单首约 5~6MB，30GB 空间可容纳约 5,000 首歌曲。
        </p>
      </div>
    </div>
  );
};
