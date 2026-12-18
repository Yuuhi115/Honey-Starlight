use crate::storage::{ensure_and_allow_storage_dirs, new_hidden_cmd};
use crate::tools_manager::detect_tools;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

static ID_COUNTER: AtomicU64 = AtomicU64::new(1);

const AUDIO_EXTS: &[&str] = &["mp3", "flac", "wav", "m4a", "opus", "ogg"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalTrackRecord {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album_title: Option<String>,
    pub original_artist: Option<String>,
    pub duration_sec: f64,
    pub audio_path: String,
    pub cover_path: Option<String>,
    pub file_size_bytes: u64,
    pub has_lyrics: bool,
    pub source_url: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalLyricLine {
    pub time_ms: i64,
    pub text: String,
    pub translation: Option<String>,
    pub romaji: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalLyricsRecord {
    pub local_id: String,
    pub offset_ms: i64,
    pub source: String,
    pub lines: Vec<LocalLyricLine>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalPlaylist {
    pub id: String,
    pub name: String,
    pub description: String,
    pub track_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct HybridPlaylistsState {
    pub cloud_overlays: std::collections::HashMap<String, Vec<String>>,
    pub local_playlists: Vec<LocalPlaylist>,
    pub favorite_local_ids: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct LocalTrackPatch {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album_title: Option<String>,
    pub original_artist: Option<String>,
}

pub fn now_iso_approx() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("unix:{secs}")
}

pub fn generate_local_id(prefix: &str) -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let seq = ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{prefix}_{millis}_{seq}")
}

pub fn library_root(app: &AppHandle) -> Result<PathBuf, String> {
    let paths = ensure_and_allow_storage_dirs(app)?;
    let root = PathBuf::from(paths.local_library_dir);
    for sub in ["audio", "covers", "local_lyrics"] {
        fs::create_dir_all(root.join(sub)).map_err(|e| format!("初始化本机曲库子目录失败: {e}"))?;
    }
    Ok(root)
}

fn library_index_path(root: &Path) -> PathBuf {
    root.join("local_library.json")
}

fn hybrid_state_path(root: &Path) -> PathBuf {
    root.join("hybrid_playlists.json")
}

fn lyrics_file_path(root: &Path, local_id: &str) -> PathBuf {
    let safe: String = local_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    root.join("local_lyrics").join(format!("{safe}.json"))
}

pub fn load_tracks_from(root: &Path) -> Vec<LocalTrackRecord> {
    fs::read_to_string(library_index_path(root))
        .ok()
        .and_then(|raw| serde_json::from_str::<Vec<LocalTrackRecord>>(&raw).ok())
        .unwrap_or_default()
}

pub fn save_tracks_to(root: &Path, tracks: &[LocalTrackRecord]) -> Result<(), String> {
    let text = serde_json::to_string_pretty(tracks).map_err(|e| format!("序列化本机曲库失败: {e}"))?;
    fs::write(library_index_path(root), text).map_err(|e| format!("写入本机曲库索引失败: {e}"))
}

pub fn load_hybrid_from(root: &Path) -> HybridPlaylistsState {
    fs::read_to_string(hybrid_state_path(root))
        .ok()
        .and_then(|raw| serde_json::from_str::<HybridPlaylistsState>(&raw).ok())
        .unwrap_or_default()
}

pub fn save_hybrid_to(root: &Path, state: &HybridPlaylistsState) -> Result<(), String> {
    let text = serde_json::to_string_pretty(state).map_err(|e| format!("序列化混合歌单失败: {e}"))?;
    fs::write(hybrid_state_path(root), text).map_err(|e| format!("保存混合歌单失败: {e}"))
}

fn is_supported_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| AUDIO_EXTS.iter().any(|x| ext.eq_ignore_ascii_case(x)))
        .unwrap_or(false)
}

fn collect_audio_files(path: &Path, out: &mut Vec<PathBuf>) {
    if path.is_file() {
        if is_supported_audio(path) {
            out.push(path.to_path_buf());
        }
        return;
    }
    if path.is_dir() {
        if let Ok(entries) = fs::read_dir(path) {
            let mut children: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
            children.sort();
            for child in children {
                collect_audio_files(&child, out);
            }
        }
    }
}

fn parse_filename_title_artist(filename: &str) -> (String, String) {
    let stem = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("未命名曲目")
        .trim();
    if let Some((left, right)) = stem.split_once(" - ") {
        let a = left.trim();
        let b = right.trim();
        if !a.is_empty() && !b.is_empty() {
            return (b.to_string(), a.to_string());
        }
    }
    (stem.to_string(), "本地曲目".to_string())
}

struct ProbedMeta {
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    duration_sec: f64,
}

fn probe_audio_metadata(ffprobe_path: Option<&str>, audio_path: &Path) -> ProbedMeta {
    let mut meta = ProbedMeta {
        title: None,
        artist: None,
        album: None,
        duration_sec: 0.0,
    };
    let Some(fp) = ffprobe_path else {
        return meta;
    };
    let Ok(out) = new_hidden_cmd(fp)
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
        ])
        .arg(audio_path)
        .output()
    else {
        return meta;
    };
    if !out.status.success() {
        return meta;
    }
    let Ok(val) = serde_json::from_slice::<serde_json::Value>(&out.stdout) else {
        return meta;
    };
    if let Some(fmt) = val.get("format") {
        meta.duration_sec = fmt
            .get("duration")
            .and_then(|d| d.as_str())
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(0.0);
        if let Some(tags) = fmt.get("tags").and_then(|t| t.as_object()) {
            for (k, v) in tags {
                let Some(val_str) = v.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
                    continue;
                };
                match k.to_ascii_lowercase().as_str() {
                    "title" => meta.title = Some(val_str.to_string()),
                    "artist" | "album_artist" if meta.artist.is_none() => {
                        meta.artist = Some(val_str.to_string())
                    }
                    "album" => meta.album = Some(val_str.to_string()),
                    _ => {}
                }
            }
        }
    }
    meta
}

fn extract_embedded_cover(ffmpeg_path: Option<&str>, audio_path: &Path, cover_dest: &Path) -> Option<String> {
    let ff = ffmpeg_path?;
    let out = new_hidden_cmd(ff)
        .args(["-y", "-i"])
        .arg(audio_path)
        .args(["-an", "-vcodec", "mjpeg", "-frames:v", "1"])
        .arg(cover_dest)
        .output()
        .ok()?;
    if out.status.success() && cover_dest.exists() && fs::metadata(cover_dest).map(|m| m.len() > 0).unwrap_or(false) {
        Some(cover_dest.to_string_lossy().to_string())
    } else {
        let _ = fs::remove_file(cover_dest);
        None
    }
}

pub fn register_copied_audio(
    root: &Path,
    tools_dir: &Path,
    local_id: String,
    dest_audio: PathBuf,
    original_filename: &str,
    explicit_title: Option<String>,
    explicit_artist: Option<String>,
    explicit_original_artist: Option<String>,
    explicit_album: Option<String>,
    explicit_cover: Option<String>,
    source_url: Option<String>,
) -> Result<LocalTrackRecord, String> {
    let tools = detect_tools(tools_dir, None, None);
    let ffprobe_opt = tools.ffprobe_ok.then_some(tools.ffprobe_path.as_str());
    let ffmpeg_opt = tools.ffmpeg_ok.then_some(tools.ffmpeg_path.as_str());

    let probed = probe_audio_metadata(ffprobe_opt, &dest_audio);
    let (fb_title, fb_artist) = parse_filename_title_artist(original_filename);
    let title = explicit_title
        .filter(|s| !s.trim().is_empty())
        .or(probed.title)
        .unwrap_or(fb_title);
    let artist = explicit_artist
        .filter(|s| !s.trim().is_empty())
        .or(probed.artist)
        .unwrap_or(fb_artist);
    let album_title = explicit_album
        .filter(|s| !s.trim().is_empty())
        .or(probed.album);

    let cover_path = if let Some(c) = explicit_cover {
        Some(c)
    } else {
        let cover_dest = root.join("covers").join(format!("{local_id}.jpg"));
        extract_embedded_cover(ffmpeg_opt, &dest_audio, &cover_dest)
    };
    let file_size_bytes = fs::metadata(&dest_audio).map(|m| m.len()).unwrap_or(0);

    Ok(LocalTrackRecord {
        id: local_id,
        title,
        artist,
        album_title,
        original_artist: explicit_original_artist.filter(|s| !s.trim().is_empty()),
        duration_sec: probed.duration_sec,
        audio_path: dest_audio.to_string_lossy().to_string(),
        cover_path,
        file_size_bytes,
        has_lyrics: false,
        source_url,
        created_at: now_iso_approx(),
    })
}

pub fn import_paths_into_library(
    app: &AppHandle,
    paths: Vec<String>,
) -> Result<Vec<LocalTrackRecord>, String> {
    let storage = ensure_and_allow_storage_dirs(app)?;
    let root = library_root(app)?;
    let tools_dir = PathBuf::from(&storage.tools_dir);

    let mut files = Vec::new();
    for raw in paths {
        collect_audio_files(Path::new(&raw), &mut files);
    }
    if files.is_empty() {
        return Err("未发现支持的音频文件（.mp3/.flac/.wav/.m4a/.opus/.ogg）".into());
    }

    let mut existing = load_tracks_from(&root);
    let mut added = Vec::new();
    for src in files {
        let ext = src
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("mp3")
            .to_ascii_lowercase();
        let filename = src
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("track.mp3")
            .to_string();
        let local_id = generate_local_id("loc");
        let dest = root.join("audio").join(format!("{local_id}.{ext}"));
        fs::copy(&src, &dest).map_err(|e| format!("复制音频 {filename} 到本机曲库失败: {e}"))?;
        let rec = register_copied_audio(
            &root,
            &tools_dir,
            local_id,
            dest,
            &filename,
            None,
            None,
            None,
            None,
            None,
            None,
        )?;
        added.push(rec.clone());
        existing.insert(0, rec);
    }
    save_tracks_to(&root, &existing)?;
    Ok(added)
}

pub fn import_bytes_into_library(
    app: &AppHandle,
    filename: String,
    bytes: Vec<u8>,
) -> Result<LocalTrackRecord, String> {
    let storage = ensure_and_allow_storage_dirs(app)?;
    let root = library_root(app)?;
    let tools_dir = PathBuf::from(&storage.tools_dir);
    let p = Path::new(&filename);
    if !is_supported_audio(p) {
        return Err(format!("不支持的音频格式: {filename}"));
    }
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("mp3")
        .to_ascii_lowercase();
    let local_id = generate_local_id("loc");
    let dest = root.join("audio").join(format!("{local_id}.{ext}"));
    fs::write(&dest, bytes).map_err(|e| format!("保存拖入音频失败: {e}"))?;
    let rec = register_copied_audio(
        &root,
        &tools_dir,
        local_id,
        dest,
        &filename,
        None,
        None,
        None,
        None,
        None,
        None,
    )?;
    let mut existing = load_tracks_from(&root);
    existing.insert(0, rec.clone());
    save_tracks_to(&root, &existing)?;
    Ok(rec)
}

pub fn update_local_track(
    app: &AppHandle,
    local_id: &str,
    patch: LocalTrackPatch,
) -> Result<LocalTrackRecord, String> {
    let root = library_root(app)?;
    let mut tracks = load_tracks_from(&root);
    let rec = tracks
        .iter_mut()
        .find(|t| t.id == local_id)
        .ok_or_else(|| "未找到对应本机曲目".to_string())?;
    if let Some(t) = patch.title.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        rec.title = t;
    }
    if let Some(a) = patch.artist.map(|s| s.trim().to_string()) {
        rec.artist = if a.is_empty() { "本地曲目".into() } else { a };
    }
    if let Some(al) = patch.album_title {
        let trimmed = al.trim().to_string();
        rec.album_title = if trimmed.is_empty() { None } else { Some(trimmed) };
    }
    if let Some(oa) = patch.original_artist {
        let trimmed = oa.trim().to_string();
        rec.original_artist = if trimmed.is_empty() { None } else { Some(trimmed) };
    }
    let cloned = rec.clone();
    save_tracks_to(&root, &tracks)?;
    Ok(cloned)
}

pub fn update_local_track_cover(
    app: &AppHandle,
    local_id: &str,
    source_image_path: &str,
) -> Result<LocalTrackRecord, String> {
    let root = library_root(app)?;
    let mut tracks = load_tracks_from(&root);
    let rec = tracks
        .iter_mut()
        .find(|t| t.id == local_id)
        .ok_or_else(|| "未找到对应本机曲目".to_string())?;
    let src = Path::new(source_image_path);
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg")
        .to_ascii_lowercase();
    let dest = root.join("covers").join(format!("{local_id}_custom.{ext}"));
    fs::copy(src, &dest).map_err(|e| format!("复制封面图片失败: {e}"))?;
    rec.cover_path = Some(dest.to_string_lossy().to_string());
    let cloned = rec.clone();
    save_tracks_to(&root, &tracks)?;
    Ok(cloned)
}

pub fn delete_local_track(app: &AppHandle, local_id: &str) -> Result<(), String> {
    let root = library_root(app)?;
    let mut tracks = load_tracks_from(&root);
    if let Some(pos) = tracks.iter().position(|t| t.id == local_id) {
        let removed = tracks.remove(pos);
        let _ = fs::remove_file(&removed.audio_path);
        if let Some(ref c) = removed.cover_path {
            let _ = fs::remove_file(c);
        }
        let _ = fs::remove_file(lyrics_file_path(&root, local_id));
        save_tracks_to(&root, &tracks)?;
    }

    let key = format!("local:{local_id}");
    let mut hybrid = load_hybrid_from(&root);
    hybrid.favorite_local_ids.retain(|id| id != local_id && id != &key);
    for ids in hybrid.cloud_overlays.values_mut() {
        ids.retain(|id| id != local_id && id != &key);
    }
    for pl in &mut hybrid.local_playlists {
        pl.track_ids.retain(|id| id != local_id && id != &key);
    }
    save_hybrid_to(&root, &hybrid)?;
    Ok(())
}

pub fn get_local_lyrics(app: &AppHandle, local_id: &str) -> Result<Option<LocalLyricsRecord>, String> {
    let root = library_root(app)?;
    let path = lyrics_file_path(&root, local_id);
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(path).map_err(|e| format!("读取本机歌词失败: {e}"))?;
    let rec = serde_json::from_str::<LocalLyricsRecord>(&raw)
        .map_err(|e| format!("解析本机歌词失败: {e}"))?;
    Ok(Some(rec))
}

pub fn save_local_lyrics(
    app: &AppHandle,
    local_id: &str,
    offset_ms: i64,
    source: String,
    lines: Vec<LocalLyricLine>,
) -> Result<LocalLyricsRecord, String> {
    let root = library_root(app)?;
    let rec = LocalLyricsRecord {
        local_id: local_id.to_string(),
        offset_ms,
        source,
        lines,
        updated_at: now_iso_approx(),
    };
    let text = serde_json::to_string_pretty(&rec).map_err(|e| format!("序列化本机歌词失败: {e}"))?;
    fs::write(lyrics_file_path(&root, local_id), text).map_err(|e| format!("保存本机歌词失败: {e}"))?;

    let mut tracks = load_tracks_from(&root);
    if let Some(t) = tracks.iter_mut().find(|t| t.id == local_id) {
        t.has_lyrics = !rec.lines.is_empty();
        save_tracks_to(&root, &tracks)?;
    }
    Ok(rec)
}

pub fn delete_local_lyrics(app: &AppHandle, local_id: &str) -> Result<(), String> {
    let root = library_root(app)?;
    let _ = fs::remove_file(lyrics_file_path(&root, local_id));
    let mut tracks = load_tracks_from(&root);
    if let Some(t) = tracks.iter_mut().find(|t| t.id == local_id) {
        t.has_lyrics = false;
        save_tracks_to(&root, &tracks)?;
    }
    Ok(())
}
