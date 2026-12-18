import React, { useMemo, useState } from "react";
import {
  extractLocalTrackId,
  formatBytes,
  formatDuration,
  type LocalTrackRecord,
  type TrackSummary,
} from "@honey-starlight/shared";
import {
  Edit3,
  FileAudio,
  FolderOpen,
  Heart,
  Image,
  ListPlus,
  Music2,
  Play,
  Plus,
  Search,
  Subtitles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { pickAudioFilesDialog, pickDirectoryDialog } from "../lib/localDesktop";
import { useLocalLibrary } from "../state/LocalLibraryContext";
import { usePlayer } from "../state/PlayerContext";
import { useToast } from "../state/ToastContext";

interface LocalLibraryTabProps {
  onAddToPlaylist: (track: TrackSummary) => void;
  onEditLyrics: (localId: string) => void;
}

interface WebkitFileEntry {
  isFile: boolean;
  isDirectory: boolean;
  file?: (cb: (f: File) => void, err?: () => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: WebkitFileEntry[]) => void, err?: () => void) => void;
  };
}

async function collectFilesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const collected: File[] = [];
  const items = Array.from(dt.items ?? []);
  const entries: WebkitFileEntry[] = [];
  for (const item of items) {
    const raw = (item as unknown as { webkitGetAsEntry?: () => WebkitFileEntry | null }).webkitGetAsEntry?.();
    if (raw) entries.push(raw);
  }

  if (entries.length === 0) {
    return Array.from(dt.files ?? []);
  }

  const walk = async (entry: WebkitFileEntry): Promise<void> => {
    if (entry.isFile && entry.file) {
      await new Promise<void>((resolve) => {
        entry.file!(
          (f) => {
            collected.push(f);
            resolve();
          },
          () => resolve()
        );
      });
      return;
    }
    if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      const readBatch = (): Promise<WebkitFileEntry[]> =>
        new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
      let batch = await readBatch();
      while (batch.length > 0) {
        for (const child of batch) {
          await walk(child);
        }
        batch = await readBatch();
      }
    }
  };

  for (const entry of entries) {
    await walk(entry);
  }
  return collected;
}

export const LocalLibraryTab: React.FC<LocalLibraryTabProps> = ({
  onAddToPlaylist,
  onEditLyrics,
}) => {
  const {
    desktopReady,
    localTracks,
    localTrackSummaries,
    importPaths,
    importFiles,
    updateTrackMeta,
    pickAndUpdateTrackCover,
    deleteTrack,
  } = useLocalLibrary();
  const { playTrack, toggleFavorite, currentTrack } = usePlayer();
  const { notify } = useToast();

  const [query, setQuery] = useState("");
  const [importing, setImporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [editing, setEditing] = useState<LocalTrackRecord | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editArtist, setEditArtist] = useState("");
  const [editAlbum, setEditAlbum] = useState("");
  const [editOriginalArtist, setEditOriginalArtist] = useState("");

  const summaryById = useMemo(() => {
    const map = new Map<string, TrackSummary>();
    for (const s of localTrackSummaries) {
      map.set(extractLocalTrackId(s.id), s);
    }
    return map;
  }, [localTrackSummaries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return localTracks;
    return localTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.original_artist ?? "").toLowerCase().includes(q) ||
        (t.album_title ?? "").toLowerCase().includes(q)
    );
  }, [localTracks, query]);

  const filteredSummaries = useMemo(
    () => filtered.map((t) => summaryById.get(t.id)).filter((x): x is TrackSummary => Boolean(x)),
    [filtered, summaryById]
  );

  const handleImportFilesDialog = async () => {
    if (!desktopReady || importing) return;
    setImporting(true);
    try {
      const files = await pickAudioFilesDialog();
      if (files.length === 0) return;
      const added = await importPaths(files);
      notify(`已拷贝导入 ${added.length} 首本地曲目`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "导入失败", "error");
    } finally {
      setImporting(false);
    }
  };

  const handleImportFolderDialog = async () => {
    if (!desktopReady || importing) return;
    setImporting(true);
    try {
      const folder = await pickDirectoryDialog("选择要递归导入的本地音乐文件夹");
      if (!folder) return;
      const added = await importPaths([folder]);
      notify(`已从文件夹递归拷贝导入 ${added.length} 首曲目`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "扫描文件夹导入失败", "error");
    } finally {
      setImporting(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    if (!desktopReady || importing) return;
    setImporting(true);
    try {
      const files = await collectFilesFromDataTransfer(e.dataTransfer);
      if (files.length === 0) {
        notify("未识别到可导入的音频文件", "info");
        return;
      }
      const added = await importFiles(files);
      if (added.length === 0) {
        notify("未发现支持的音频格式（.mp3/.flac/.wav/.m4a/.opus/.ogg）", "info");
      } else {
        notify(`已拖入拷贝 ${added.length} 首本地曲目`, "success");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "拖入导入失败", "error");
    } finally {
      setImporting(false);
    }
  };

  const openEditor = (rec: LocalTrackRecord) => {
    setEditing(rec);
    setEditTitle(rec.title);
    setEditArtist(rec.artist);
    setEditAlbum(rec.album_title ?? "");
    setEditOriginalArtist(rec.original_artist ?? "");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await updateTrackMeta(editing.id, {
        title: editTitle,
        artist: editArtist,
        album_title: editAlbum,
        original_artist: editOriginalArtist,
      });
      notify("本机曲目信息已更新", "success");
      setEditing(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : "更新失败", "error");
    }
  };

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => void handleDrop(e)}
        className={`hs-glass rounded-2xl border-2 border-dashed p-5 transition ${
          dragOver
            ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)]"
            : "border-[var(--border-subtle)]"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
              <Upload size={18} />
            </span>
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                导入本地音频（完整拷贝入本机曲库，绝不上传云端）
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                支持直接将音频文件或整个文件夹拖入此处，自动读取内嵌标签与封面（支持 MP3 / FLAC / WAV / M4A / OPUS / OGG）
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!desktopReady || importing}
              onClick={() => void handleImportFilesDialog()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3.5 py-2 text-xs font-semibold text-[#0b1020] disabled:opacity-45"
            >
              <FileAudio size={14} /> {importing ? "导入中..." : "选择音频文件"}
            </button>
            <button
              type="button"
              disabled={!desktopReady || importing}
              onClick={() => void handleImportFolderDialog()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3.5 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent-honey)] disabled:opacity-45"
            >
              <FolderOpen size={14} /> 导入整个文件夹
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs">
          <Search size={13} className="text-[var(--text-secondary)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选本机曲名、歌手、原唱或专辑..."
            className="w-60 bg-transparent text-[var(--text-primary)] outline-none"
          />
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <span>共 {filtered.length} 首本机曲目</span>
          {filteredSummaries.length > 0 && (
            <button
              type="button"
              onClick={() => void playTrack(filteredSummaries[0], filteredSummaries)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-3 py-1.5 font-semibold text-[#0b1020]"
            >
              <Play size={12} /> 播放全部本机曲目
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="hs-glass rounded-2xl py-14 text-center text-xs text-[var(--text-secondary)]">
          本机曲库还是空的。拖入音乐文件/文件夹、点击上方按钮导入，或去「本地歌回切片」切一段歌回入库吧。
        </div>
      ) : (
        <div className="space-y-1.5">
          {filtered.map((rec) => {
            const summary = summaryById.get(rec.id);
            if (!summary) return null;
            const isCurrent = currentTrack?.id === summary.id;
            return (
              <div
                key={rec.id}
                className={`flex items-center gap-3 rounded-xl px-3 py-2 transition ${
                  isCurrent
                    ? "bg-[var(--accent-honey-soft)] ring-1 ring-[var(--accent-honey)]/40"
                    : "hs-glass hover:bg-[var(--bg-elevated)]/80"
                }`}
              >
                <button
                  type="button"
                  onClick={() => void playTrack(summary, filteredSummaries)}
                  className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-elevated)]"
                  title="播放"
                >
                  {summary.cover_thumb_url ? (
                    <img src={summary.cover_thumb_url} alt={rec.title} className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-[var(--text-secondary)]">
                      <Music2 size={16} />
                    </span>
                  )}
                </button>

                <div
                  className="min-w-0 flex-1 cursor-pointer"
                  onClick={() => void playTrack(summary, filteredSummaries)}
                >
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium text-[var(--text-primary)]">{rec.title}</p>
                    {rec.has_lyrics && (
                      <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        已有本机歌词
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-[var(--text-secondary)]">
                    {rec.artist}
                    {rec.original_artist ? ` · 原唱: ${rec.original_artist}` : ""}
                    {rec.album_title ? ` · ${rec.album_title}` : ""}
                    {` · ${formatBytes(rec.file_size_bytes)}`}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onEditLyrics(rec.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
                    title="在本地歌词工作室配词"
                  >
                    <Subtitles size={12} /> 配词
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddToPlaylist(summary)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
                    title="加入歌单（支持云端混合与纯本机歌单）"
                  >
                    <Plus size={12} /> 歌单
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(summary)}
                    className={`rounded-lg p-1.5 hover:bg-[var(--bg-elevated)] ${
                      summary.is_favorited ? "text-[var(--accent-honey)]" : "text-[var(--text-secondary)]"
                    }`}
                    title={summary.is_favorited ? "取消本机收藏" : "本机收藏"}
                  >
                    <Heart size={14} fill={summary.is_favorited ? "currentColor" : "none"} />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditor(rec)}
                    className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    title="编辑元信息与封面"
                  >
                    <Edit3 size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!confirm(`确定删除本机曲目「${rec.title}」及其拷贝的音频和歌词吗？`)) return;
                      await deleteTrack(rec.id);
                      notify("已删除本机曲目", "info");
                    }}
                    className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                    title="删除本机曲目"
                  >
                    <Trash2 size={13} />
                  </button>
                  <span className="tabular-nums w-11 text-right text-xs text-[var(--text-secondary)]">
                    {formatDuration(rec.duration_sec)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={handleSaveEdit} className="hs-glass w-full max-w-md space-y-3 rounded-2xl p-5 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">编辑本机曲目信息</h3>
              <button type="button" onClick={() => setEditing(null)}>
                <X size={15} className="text-[var(--text-secondary)]" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">曲名</span>
              <input
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[var(--text-secondary)]">歌手</span>
                <input
                  value={editArtist}
                  onChange={(e) => setEditArtist(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[var(--text-secondary)]">原唱（可选，用于搜歌词）</span>
                <input
                  value={editOriginalArtist}
                  onChange={(e) => setEditOriginalArtist(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[var(--text-secondary)]">专辑 / 分组（可选）</span>
              <input
                value={editAlbum}
                onChange={(e) => setEditAlbum(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 outline-none"
              />
            </label>
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const updated = await pickAndUpdateTrackCover(editing.id);
                    if (updated) {
                      setEditing(updated);
                      notify("已更换本机曲目封面", "success");
                    }
                  } catch (err) {
                    notify(err instanceof Error ? err.message : "更换封面失败", "error");
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3 py-2 hover:border-[var(--accent-honey)]"
              >
                <Image size={13} /> 更换封面图
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-4 py-2 font-semibold text-[#0b1020]"
              >
                <ListPlus size={13} /> 保存修改
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
