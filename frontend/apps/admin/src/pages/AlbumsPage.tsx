import React, { useEffect, useState } from "react";
import {
  EmptyState,
  HoneyStarLoader,
  RELEASE_TYPE_LABELS,
  type AlbumSummary,
  type ReleaseType,
} from "@honey-starlight/shared";
import { Disc3, Plus, Trash2, Upload } from "lucide-react";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

export const AlbumsPage: React.FC = () => {
  const { api } = useAdminAuth();
  const { notify } = useToast();

  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [releaseDate, setReleaseDate] = useState("");
  const [releaseType, setReleaseType] = useState<ReleaseType>("album");
  const [description, setDescription] = useState("");

  const loadAlbums = async () => {
    setLoading(true);
    try {
      const res = await api.get<{ items: AlbumSummary[] } | AlbumSummary[]>("/api/v1/admin/albums");
      setAlbums(Array.isArray(res) ? res : res.items ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAlbums();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await api.post("/api/v1/admin/albums", {
        title: title.trim(),
        release_date: releaseDate || null,
        release_type: releaseType,
        description: description.trim() || null,
      });
      setTitle("");
      setReleaseDate("");
      setDescription("");
      notify("专辑创建成功", "success");
      void loadAlbums();
    } catch (err) {
      notify(err instanceof Error ? err.message : "创建专辑失败", "error");
    }
  };

  const handleUploadCover = async (albumId: string, file: File) => {
    try {
      const fd = new FormData();
      fd.append("file", file);
      await api.post(`/api/v1/admin/albums/${albumId}/cover`, fd);
      notify("专辑封面已更新", "success");
      void loadAlbums();
    } catch (err) {
      notify(err instanceof Error ? err.message : "上传封面失败", "error");
    }
  };

  const handleDelete = async (album: AlbumSummary) => {
    if (!window.confirm(`确定删除专辑「${album.title}」吗？关联曲目将变为无专辑状态。`)) return;
    try {
      await api.delete(`/api/v1/admin/albums/${album.id}`);
      setAlbums((prev) => prev.filter((a) => a.id !== album.id));
      notify("专辑已删除", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  return (
    <div className="space-y-6 pb-6 text-xs">
      <h1 className="text-xl font-semibold text-[var(--text-primary)]">专辑管理</h1>

      <form onSubmit={handleCreate} className="hs-glass grid grid-cols-1 gap-3 rounded-2xl p-4 md:grid-cols-4">
        <input
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="新专辑标题 *"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
        />
        <input
          type="date"
          value={releaseDate}
          onChange={(e) => setReleaseDate(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
        />
        <select
          value={releaseType}
          onChange={(e) => setReleaseType(e.target.value as ReleaseType)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
        >
          <option value="album">专辑 Album</option>
          <option value="ep">EP</option>
          <option value="single">单曲 Single</option>
          <option value="cover">翻唱合集</option>
          <option value="live">现场专辑</option>
        </select>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-4 py-2 font-semibold text-[#0b1020]"
        >
          <Plus size={14} /> 创建专辑
        </button>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="专辑简介（可选）"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none md:col-span-4"
        />
      </form>

      {loading ? (
        <div className="py-16">
          <HoneyStarLoader label="正在加载专辑..." />
        </div>
      ) : albums.length === 0 ? (
        <EmptyState title="暂无专辑" description="使用上方表单创建第一张 HACHI 专辑。" />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {albums.map((album) => {
            const cover = api.resolveAssetUrl(album.cover_thumb_url);
            return (
              <div key={album.id} className="hs-glass flex gap-3.5 rounded-2xl p-4">
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-elevated)]">
                  {cover ? (
                    <img src={cover} alt={album.title} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
                      <Disc3 size={24} />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{album.title}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                    {RELEASE_TYPE_LABELS[album.release_type]} · {album.release_date ?? "未知"} ·{" "}
                    {album.track_count} 首
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 hover:border-[var(--accent-star)] hover:text-[var(--accent-star)]">
                      <Upload size={12} /> 封面
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadCover(album.id, f);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleDelete(album)}
                      className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
