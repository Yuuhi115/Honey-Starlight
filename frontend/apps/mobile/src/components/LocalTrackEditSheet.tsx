import React, { useEffect, useState } from "react";
import type { TrackSummary } from "@honey-starlight/shared";
import { Image as ImageIcon } from "lucide-react";
import { resolveLocalFileSrc } from "../lib/crawlerBridge";
import { useLocalLibrary } from "../state/LocalLibraryContext";
import { useToast } from "../state/ToastContext";
import { BottomSheet } from "./BottomSheet";

interface LocalTrackEditSheetProps {
  track: TrackSummary | null;
  onClose: () => void;
}

export const LocalTrackEditSheet: React.FC<LocalTrackEditSheetProps> = ({ track, onClose }) => {
  const { updateLocalTrack, pickCoverForEdit } = useLocalLibrary();
  const { notify } = useToast();

  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [originalArtist, setOriginalArtist] = useState("");
  const [albumTitle, setAlbumTitle] = useState("");
  const [coverPath, setCoverPath] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!track) return;
    setTitle(track.title);
    setArtist(track.artist || "");
    setOriginalArtist(track.original_artist || "");
    setAlbumTitle(track.album_title || "");
    setCoverPath(track.local_cover_path ?? null);
  }, [track]);

  if (!track) return null;

  const previewUrl = coverPath ? resolveLocalFileSrc(coverPath) : track.cover_thumb_url;

  const handlePickCover = async () => {
    try {
      const picked = await pickCoverForEdit();
      if (picked) setCoverPath(picked);
    } catch (err) {
      notify(err instanceof Error ? err.message : "选择封面失败", "error");
    }
  };

  const handleSave = async () => {
    if (!title.trim()) {
      notify("曲名不能为空", "error");
      return;
    }
    setSaving(true);
    try {
      await updateLocalTrack(track.id, {
        title: title.trim(),
        artist: artist.trim() || "本地曲目",
        albumTitle: albumTitle.trim() || null,
        originalArtist: originalArtist.trim() || null,
        coverPath,
      });
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存失败", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      open={Boolean(track)}
      onClose={onClose}
      title="编辑本地曲目信息"
      subtitle="修改仅保存在本机曲库，不影响云端"
    >
      <div className="space-y-3 pb-4">
        <div className="flex items-center gap-3">
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-[var(--bg-elevated)]">
            {previewUrl ? (
              <img src={previewUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[var(--accent-honey)]">
                <ImageIcon size={22} />
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handlePickCover()}
            className="min-h-[42px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-xs font-medium text-[var(--text-primary)]"
          >
            更换封面图片
          </button>
        </div>

        <div className="space-y-2">
          <label className="block text-[11px] font-medium text-[var(--text-secondary)]">曲名</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)] outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)]">演唱者</label>
            <input
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)] outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)]">原唱（可选）</label>
            <input
              value={originalArtist}
              onChange={(e) => setOriginalArtist(e.target.value)}
              className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)] outline-none"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-[var(--text-secondary)]">所属专辑 / 歌回场次</label>
          <input
            value={albumTitle}
            onChange={(e) => setAlbumTitle(e.target.value)}
            placeholder="可选"
            className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-sm text-[var(--text-primary)] outline-none"
          />
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="mt-2 min-h-[46px] w-full rounded-2xl bg-[var(--accent-honey)] text-sm font-semibold text-white disabled:opacity-60"
        >
          {saving ? "保存中..." : "保存修改"}
        </button>
      </div>
    </BottomSheet>
  );
};
