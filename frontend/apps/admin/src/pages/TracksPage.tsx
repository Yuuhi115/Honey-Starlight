import React, { useEffect, useState } from "react";
import {
  CATEGORY_LABELS,
  EmptyState,
  formatBytes,
  formatDuration,
  HoneyStarLoader,
  type AlbumSummary,
  type PaginatedResponse,
  type TrackSummary,
} from "@honey-starlight/shared";
import { CheckCircle2, Edit3, EyeOff, Plus, Search, Trash2 } from "lucide-react";
import { TrackEditorModal } from "../components/TrackEditorModal";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

export const TracksPage: React.FC = () => {
  const { api } = useAdminAuth();
  const { notify } = useToast();

  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "published">("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<TrackSummary | "new" | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: "1", page_size: "100", status: statusFilter });
      if (query.trim()) params.set("q", query.trim());
      const [tracksRes, albumsRes] = await Promise.all([
        api.get<PaginatedResponse<TrackSummary>>(`/api/v1/admin/tracks?${params.toString()}`),
        api.get<{ items: AlbumSummary[] } | AlbumSummary[]>("/api/v1/admin/albums"),
      ]);
      setTracks(tracksRes.items);
      setAlbums(Array.isArray(albumsRes) ? albumsRes : albumsRes.items ?? []);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载曲目失败", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [statusFilter]);

  const handleToggleStatus = async (track: TrackSummary) => {
    const nextStatus = track.status === "published" ? "draft" : "published";
    try {
      await api.patch(`/api/v1/admin/tracks/${track.id}`, { status: nextStatus });
      setTracks((prev) => prev.map((t) => (t.id === track.id ? { ...t, status: nextStatus } : t)));
      notify(nextStatus === "published" ? `已上架「${track.title}」` : `已下架「${track.title}」`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "状态更新失败", "error");
    }
  };

  const handleDelete = async (track: TrackSummary) => {
    if (!window.confirm(`确定永久删除「${track.title}」及其云端音频和封面文件吗？`)) return;
    try {
      await api.delete(`/api/v1/admin/tracks/${track.id}`);
      setTracks((prev) => prev.filter((t) => t.id !== track.id));
      notify("已删除曲目并清理服务器文件", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  return (
    <div className="space-y-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">曲库管理</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            管理全部草稿与已上架曲目、元数据、多语言别名与音频文件
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-4 py-2 text-xs font-semibold text-[#0b1020]"
        >
          <Plus size={14} /> 新建曲目
        </button>
      </div>

      <div className="hs-glass flex flex-wrap items-center gap-3 rounded-2xl p-3 text-xs">
        <div className="flex gap-1">
          {(["all", "published", "draft"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 transition ${
                statusFilter === st
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
              }`}
            >
              {st === "all" ? "全部" : st === "published" ? "已上架" : "草稿"}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadData();
          }}
          className="ml-auto flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5"
        >
          <Search size={13} className="text-[var(--text-secondary)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜曲名 / 原唱 / 别名"
            className="w-48 bg-transparent outline-none"
          />
        </form>
      </div>

      {loading ? (
        <div className="py-16">
          <HoneyStarLoader label="正在加载曲库列表..." />
        </div>
      ) : tracks.length === 0 ? (
        <EmptyState title="暂无曲目" description="点击右上角「新建曲目」或前往「本地采集与切片」导入歌曲。" />
      ) : (
        <div className="hs-glass overflow-x-auto rounded-2xl">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3">曲名 / 原唱</th>
                <th className="px-3 py-3">分类</th>
                <th className="px-3 py-3">歌词范围</th>
                <th className="px-3 py-3">音频</th>
                <th className="px-3 py-3">状态</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {tracks.map((track) => (
                <tr key={track.id} className="hover:bg-[var(--bg-elevated)]/40">
                  <td className="px-4 py-3">
                    <p className="font-medium text-[var(--text-primary)]">{track.title}</p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {track.artist}
                      {track.original_artist ? ` · 原唱 ${track.original_artist}` : ""}
                      {track.album_title ? ` · ${track.album_title}` : ""}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-[var(--text-secondary)]">
                    {CATEGORY_LABELS[track.category]}
                  </td>
                  <td className="px-3 py-3">
                    {track.lyrics_supported ? (
                      <span className="rounded-full bg-[var(--accent-star-soft)] px-2 py-0.5 text-[10px] text-[var(--accent-star)]">
                        支持歌词
                      </span>
                    ) : (
                      <span className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                        歌回/现场免歌词
                      </span>
                    )}
                  </td>
                  <td className="tabular-nums px-3 py-3 text-[var(--text-secondary)]">
                    {track.audio_size_bytes > 0
                      ? `${formatDuration(track.duration_sec)} · ${formatBytes(track.audio_size_bytes)}`
                      : "未上传音频"}
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                        track.status === "published"
                          ? "bg-[var(--status-success)]/15 text-[var(--status-success)]"
                          : "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                      }`}
                    >
                      {track.status === "published" ? "已上架" : "草稿"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(track)}
                        className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
                        title={track.status === "published" ? "下架为草稿" : "立即上架"}
                      >
                        {track.status === "published" ? <EyeOff size={13} /> : <CheckCircle2 size={13} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(track)}
                        className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--accent-star)] hover:text-[var(--accent-star)]"
                        title="编辑"
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(track)}
                        className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--status-danger)] hover:text-[var(--status-danger)]"
                        title="删除"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing !== null && (
        <TrackEditorModal
          track={editing === "new" ? null : editing}
          albums={albums}
          onClose={() => setEditing(null)}
          onSaved={() => void loadData()}
        />
      )}
    </div>
  );
};
