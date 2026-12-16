import React, { useState } from "react";
import type {
  AlbumSummary,
  AliasLang,
  ReleaseType,
  TrackCategory,
  TrackStatus,
  TrackSummary,
  VocalType,
} from "@honey-starlight/shared";
import { Plus, Trash2, Upload, X } from "lucide-react";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

interface TrackEditorModalProps {
  track: TrackSummary | null;
  albums: AlbumSummary[];
  onClose: () => void;
  onSaved: () => void;
}

interface AliasDraft {
  alias: string;
  lang: AliasLang;
}

export const TrackEditorModal: React.FC<TrackEditorModalProps> = ({
  track,
  albums,
  onClose,
  onSaved,
}) => {
  const { api } = useAdminAuth();
  const { notify } = useToast();

  const [title, setTitle] = useState(track?.title ?? "");
  const [artist, setArtist] = useState(track?.artist ?? "HACHI");
  const [albumId, setAlbumId] = useState(track?.album_id ?? "");
  const [releaseDate, setReleaseDate] = useState(track?.release_date ?? "");
  const [releaseType, setReleaseType] = useState<ReleaseType>(track?.release_type ?? "single");
  const [category, setCategory] = useState<TrackCategory>(track?.category ?? "original");
  const [vocal, setVocal] = useState<VocalType>(track?.vocal ?? "solo");
  const [originalArtist, setOriginalArtist] = useState(track?.original_artist ?? "");
  const [durationSec, setDurationSec] = useState(track?.duration_sec ?? 0);
  const [status, setStatus] = useState<TrackStatus>(track?.status ?? "draft");
  const [sourceUrl, setSourceUrl] = useState(track?.source_url ?? "");
  const [notes, setNotes] = useState(track?.notes ?? "");
  const [aliases, setAliases] = useState<AliasDraft[]>(
    track?.aliases.map((a) => ({ alias: a.alias, lang: a.lang })) ?? []
  );
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanAliases = aliases
        .map((a) => ({ alias: a.alias.trim(), lang: a.lang }))
        .filter((a) => a.alias.length > 0);
      const basePayload = {
        title: title.trim(),
        artist: artist.trim() || "HACHI",
        album_id: albumId || null,
        release_date: releaseDate || null,
        release_type: releaseType,
        category,
        vocal,
        original_artist: originalArtist.trim() || null,
        duration_sec: Number(durationSec) || 0,
        status,
        source_url: sourceUrl.trim() || null,
        notes: notes.trim() || null,
      };

      let saved: TrackSummary;
      if (track) {
        saved = await api.patch<TrackSummary>(`/api/v1/admin/tracks/${track.id}`, basePayload);
        await api.put(`/api/v1/admin/tracks/${track.id}/aliases`, { aliases: cleanAliases });
      } else {
        saved = await api.post<TrackSummary>("/api/v1/admin/tracks", {
          ...basePayload,
          aliases: cleanAliases,
        });
      }

      if (audioFile) {
        const fd = new FormData();
        fd.append("file", audioFile);
        if (durationSec > 0) fd.append("duration_sec", String(durationSec));
        await api.post(`/api/v1/admin/tracks/${saved.id}/audio`, fd);
      }

      if (coverFile) {
        const fd = new FormData();
        fd.append("file", coverFile);
        await api.post(`/api/v1/admin/tracks/${saved.id}/cover`, fd);
      }

      notify(track ? "曲目信息已更新" : "曲目创建成功", "success");
      onSaved();
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存曲目失败", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/55">
      <div className="hs-glass flex h-full w-full max-w-xl flex-col border-y-0 border-r-0 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {track ? "编辑曲目" : "新建曲目"}
          </h2>
          <button type="button" onClick={onClose} className="text-[var(--text-secondary)] hover:text-white">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 space-y-3.5 overflow-y-auto pr-1 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">曲名 *</span>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none focus:border-[var(--accent-honey)]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">演唱歌手</span>
              <input
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">分类</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TrackCategory)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 outline-none"
              >
                <option value="original">原创 Original</option>
                <option value="cover">翻唱 Cover</option>
                <option value="live">现场 / 歌回 Live</option>
                <option value="collab">合作 Collab</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">发行类型</span>
              <select
                value={releaseType}
                onChange={(e) => setReleaseType(e.target.value as ReleaseType)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 outline-none"
              >
                <option value="single">单曲</option>
                <option value="album">专辑</option>
                <option value="ep">EP</option>
                <option value="cover">翻唱</option>
                <option value="live">现场</option>
                <option value="stream_cut">歌回切片</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">演唱形式</span>
              <select
                value={vocal}
                onChange={(e) => setVocal(e.target.value as VocalType)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 outline-none"
              >
                <option value="solo">独唱</option>
                <option value="duet">合唱</option>
                <option value="chorus">群唱</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">原唱艺人（翻唱必填，用于原唱索引与歌词检索）</span>
              <input
                value={originalArtist}
                onChange={(e) => setOriginalArtist(e.target.value)}
                placeholder="如 米津玄師"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">归属专辑</span>
              <select
                value={albumId}
                onChange={(e) => setAlbumId(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 outline-none"
              >
                <option value="">无所属专辑</option>
                {albums.map((al) => (
                  <option key={al.id} value={al.id}>
                    {al.title}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">发行日期</span>
              <input
                type="date"
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">时长（秒）</span>
              <input
                type="number"
                min={0}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">上架状态</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TrackStatus)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 outline-none"
              >
                <option value="draft">草稿 Draft</option>
                <option value="published">已上架 Published</option>
              </select>
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-[var(--text-secondary)]">来源链接（YouTube / B站）</span>
            <input
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[var(--text-secondary)]">备注</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
            />
          </label>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-medium text-[var(--text-primary)]">多语言别名（日文 / 罗马音 / 中文）</span>
              <button
                type="button"
                onClick={() => setAliases((prev) => [...prev, { alias: "", lang: "ja" }])}
                className="inline-flex items-center gap-1 text-[var(--accent-honey)] hover:underline"
              >
                <Plus size={12} /> 添加别名
              </button>
            </div>
            <div className="space-y-2">
              {aliases.map((a, idx) => (
                <div key={idx} className="flex gap-2">
                  <select
                    value={a.lang}
                    onChange={(e) =>
                      setAliases((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, lang: e.target.value as AliasLang } : item))
                      )
                    }
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1"
                  >
                    <option value="ja">日文 ja</option>
                    <option value="romaji">罗马音 romaji</option>
                    <option value="zh">中文 zh</option>
                  </select>
                  <input
                    value={a.alias}
                    onChange={(e) =>
                      setAliases((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, alias: e.target.value } : item))
                      )
                    }
                    placeholder="别名文本"
                    className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setAliases((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed border-[var(--border-strong)] p-3 text-center hover:border-[var(--accent-honey)]">
              <Upload size={16} className="text-[var(--accent-honey)]" />
              <span>{audioFile ? audioFile.name : "上传/替换音频 (.m4a/.mp3/.flac)"}</span>
              <input
                type="file"
                accept=".m4a,.mp3,.opus,.ogg,.flac,.wav"
                className="hidden"
                onChange={(e) => setAudioFile(e.target.files?.[0] ?? null)}
              />
            </label>

            <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed border-[var(--border-strong)] p-3 text-center hover:border-[var(--accent-star)]">
              <Upload size={16} className="text-[var(--accent-star)]" />
              <span>{coverFile ? coverFile.name : "上传/替换封面 (JPG/PNG/WebP)"}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--border-strong)] px-4 py-2 text-[var(--text-secondary)]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[var(--accent-honey)] px-5 py-2 font-semibold text-[#0b1020] disabled:opacity-50"
            >
              {saving ? "保存中..." : "保存曲目"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
