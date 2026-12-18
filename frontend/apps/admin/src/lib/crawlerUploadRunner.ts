import type { AlbumSummary, ApiClient, TrackSummary } from "@honey-starlight/shared";
import { readLocalFileAsBlob } from "./adminDesktop";
import {
  clearCrawlerCheckpoint,
  saveCrawlerCheckpoint,
  type BatchSliceCheckpoint,
  type CrawlerCheckpoint,
  type SingleCrawlCheckpoint,
} from "./crawlerCheckpoint";
import type { CrawlerStepKey, CrawlerStepState } from "../components/CrawlerProgressPanel";

const MAX_AUDIO_BYTES = 500 * 1024 * 1024;

export interface UploadRunnerHooks {
  api: ApiClient;
  appendLog: (line: string) => void;
  setStep: (key: CrawlerStepKey, patch: Partial<CrawlerStepState>) => void;
  onCheckpointUpdated: (cp: CrawlerCheckpoint | null) => void;
}

export async function runSingleUploadWithCheckpoint(
  initialCp: SingleCrawlCheckpoint,
  hooks: UploadRunnerHooks,
  directFiles?: { audioFile?: File | null; coverFile?: File | null }
): Promise<{ trackId: string; title: string }> {
  const { api, appendLog, setStep, onCheckpointUpdated } = hooks;
  const cp: SingleCrawlCheckpoint = { ...initialCp };
  const persist = () => {
    if (cp.audioPath) {
      saveCrawlerCheckpoint(cp);
      onCheckpointUpdated({ ...cp });
    }
  };
  persist();

  await api.ensureFreshToken(300);

  let audioBlob: File | null = directFiles?.audioFile ?? null;
  if (!cp.audioUploaded) {
    if (!audioBlob) {
      audioBlob = await readLocalFileAsBlob(cp.audioPath, "audio/mp4");
    }
    const audioSizeMb = (audioBlob.size / (1024 * 1024)).toFixed(1);
    if (audioBlob.size > MAX_AUDIO_BYTES) {
      throw new Error(
        `音频体积 ${audioSizeMb} MB 超过单文件 500 MB 上限，建议改用「歌回批量切片」按单曲拆分上传`
      );
    }
  }

  let coverBlob: File | null = directFiles?.coverFile ?? null;
  if (!cp.coverUploaded && !coverBlob && cp.coverPath) {
    coverBlob = await readLocalFileAsBlob(cp.coverPath, "image/jpeg");
  }

  if (!cp.trackId) {
    setStep("create", { status: "running", percent: 45, detail: `创建「${cp.title}」...` });
    appendLog(
      `正在云端创建曲目记录「${cp.title}」${cp.releaseDate ? `（发布日期 ${cp.releaseDate}）` : ""}...`
    );
    const created = await api.post<TrackSummary>("/api/v1/admin/tracks", {
      title: cp.title,
      artist: "HACHI",
      category: cp.category,
      release_type:
        cp.category === "cover" ? "cover" : cp.category === "live" ? "live" : "single",
      vocal: "solo",
      original_artist: cp.originalArtist || null,
      release_date: cp.releaseDate || null,
      duration_sec: Math.round(cp.durationSec),
      status: cp.publishNow ? "published" : "draft",
      source_url: cp.sourceUrl || null,
    });
    cp.trackId = created.id;
    persist();
  } else {
    appendLog(`复用断点曲目记录「${cp.title}」(${cp.trackId})，避免重复建歌`);
  }
  setStep("create", { status: "done", percent: 100, detail: `已创建「${cp.title}」` });

  if (!cp.audioUploaded && audioBlob) {
    await api.ensureFreshToken(300);
    const audioSizeMb = (audioBlob.size / (1024 * 1024)).toFixed(1);
    setStep("upload", { status: "running", percent: 0, detail: `准备上传 ${audioSizeMb} MB...` });
    appendLog(`正在上传音频（${audioSizeMb} MB）到阿里云后端...`);
    const audioFd = new FormData();
    audioFd.append("file", audioBlob);
    if (cp.durationSec > 0) {
      audioFd.append("duration_sec", String(Math.round(cp.durationSec)));
    }
    await api.uploadWithProgress<TrackSummary>(
      `/api/v1/admin/tracks/${cp.trackId}/audio`,
      audioFd,
      (loaded, total, pct) => {
        const loadedMb = (loaded / (1024 * 1024)).toFixed(1);
        const totalMb = (total / (1024 * 1024)).toFixed(1);
        setStep("upload", {
          status: "running",
          percent: Math.min(95, pct),
          detail: `${loadedMb} / ${totalMb} MB (${pct}%)`,
        });
      }
    );
    cp.audioUploaded = true;
    persist();
  }

  if (!cp.coverUploaded && coverBlob) {
    await api.ensureFreshToken(300);
    setStep("upload", { status: "running", percent: 96, detail: "正在上传封面图..." });
    appendLog("正在上传封面并生成缩略图/高清图...");
    const coverFd = new FormData();
    coverFd.append("file", coverBlob);
    await api.post(`/api/v1/admin/tracks/${cp.trackId}/cover`, coverFd);
    cp.coverUploaded = true;
    persist();
  }

  setStep("upload", { status: "done", percent: 100, detail: "云端音频与封面上传完成" });
  clearCrawlerCheckpoint();
  onCheckpointUpdated(null);
  return { trackId: cp.trackId, title: cp.title };
}

export async function runBatchSliceUploadWithCheckpoint(
  initialCp: BatchSliceCheckpoint,
  hooks: UploadRunnerHooks
): Promise<{ albumTitle: string | null; count: number }> {
  const { api, appendLog, setStep, onCheckpointUpdated } = hooks;
  const cp: BatchSliceCheckpoint = {
    ...initialCp,
    items: initialCp.items.map((item) => ({ ...item })),
  };
  const persist = () => {
    saveCrawlerCheckpoint(cp);
    onCheckpointUpdated({ ...cp, items: cp.items.map((item) => ({ ...item })) });
  };
  persist();

  const coverBlob = cp.coverPath ? await readLocalFileAsBlob(cp.coverPath, "image/jpeg") : null;

  if (cp.autoCreateAlbum) {
    await api.ensureFreshToken(300);
    const targetAlbumTitle = (cp.albumTitle || cp.streamTitle || "HACHI 歌回录播").trim();
    if (!cp.albumId) {
      setStep("create", { status: "running", percent: 5, detail: `创建歌回专辑「${targetAlbumTitle}」` });
      appendLog(
        `正在自动创建歌回专辑「${targetAlbumTitle}」${cp.releaseDate ? `（发布日期 ${cp.releaseDate}）` : ""}...`
      );
      const album = await api.post<AlbumSummary>("/api/v1/admin/albums", {
        title: targetAlbumTitle,
        release_date: cp.releaseDate || null,
        release_type: "live",
        description: `自动采集自歌回录播：${cp.streamUrl}`,
      });
      cp.albumId = album.id;
      cp.albumTitle = album.title;
      persist();
    } else {
      appendLog(`复用断点歌回专辑「${cp.albumTitle}」(${cp.albumId})`);
    }

    if (!cp.albumCoverUploaded && coverBlob && cp.albumId) {
      appendLog("正在上传歌回专辑封面...");
      const albumCoverFd = new FormData();
      albumCoverFd.append("file", coverBlob);
      await api.post(`/api/v1/admin/albums/${cp.albumId}/cover`, albumCoverFd);
      cp.albumCoverUploaded = true;
      persist();
    }
  }

  const totalItems = Math.max(1, cp.items.length);
  for (let i = 0; i < cp.items.length; i += 1) {
    const item = cp.items[i];
    if (item.audioUploaded && (!coverBlob || item.coverUploaded)) {
      appendLog(`跳过已上传切片 (${i + 1}/${cp.items.length})「${item.title}」`);
      continue;
    }

    await api.ensureFreshToken(300);

    if (!item.trackId) {
      setStep("create", {
        status: "running",
        percent: Math.round(((i + 0.5) / totalItems) * 100),
        detail: `创建 ${i + 1}/${cp.items.length}「${item.title}」`,
      });
      appendLog(`创建切片曲目 (${i + 1}/${cp.items.length})「${item.title}」...`);
      const created = await api.post<TrackSummary>("/api/v1/admin/tracks", {
        title: item.title,
        artist: "HACHI",
        album_id: cp.albumId || null,
        track_no: item.index + 1,
        release_date: cp.releaseDate || null,
        category: "live",
        release_type: "stream_cut",
        vocal: "solo",
        original_artist: item.originalArtist || null,
        duration_sec: Math.round(item.durationSec),
        status: cp.publishNow ? "published" : "draft",
        source_url: cp.streamUrl,
        notes: "歌回切片音频（v1 免歌词处理）",
      });
      item.trackId = created.id;
      persist();
    } else {
      appendLog(`复用断点切片记录 (${i + 1}/${cp.items.length})「${item.title}」`);
    }

    if (!item.audioUploaded) {
      const audioBlob = await readLocalFileAsBlob(item.audioPath, "audio/mp4");
      const audioFd = new FormData();
      audioFd.append("file", audioBlob);
      audioFd.append("duration_sec", String(Math.round(item.durationSec)));
      await api.uploadWithProgress<TrackSummary>(
        `/api/v1/admin/tracks/${item.trackId}/audio`,
        audioFd,
        (_loaded, _total, itemPct) => {
          const overall = Math.min(99, Math.round(((i + itemPct / 100) / totalItems) * 100));
          setStep("upload", {
            status: "running",
            percent: overall,
            detail: `上传 ${i + 1}/${cp.items.length}「${item.title}」(${itemPct}%)`,
          });
        }
      );
      item.audioUploaded = true;
      persist();
    }

    if (!item.coverUploaded && coverBlob && item.trackId) {
      const coverFd = new FormData();
      coverFd.append("file", coverBlob);
      await api.post(`/api/v1/admin/tracks/${item.trackId}/cover`, coverFd);
      item.coverUploaded = true;
      persist();
    }
  }

  setStep("create", { status: "done", percent: 100, detail: `已处理 ${cp.items.length} 首曲目` });
  setStep("upload", { status: "done", percent: 100, detail: `全部 ${cp.items.length} 段切片上传完成` });
  clearCrawlerCheckpoint();
  onCheckpointUpdated(null);
  return { albumTitle: cp.autoCreateAlbum ? cp.albumTitle : null, count: cp.items.length };
}
