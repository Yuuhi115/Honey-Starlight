use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalTrackRecord {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album_title: Option<String>,
    pub original_artist: Option<String>,
    pub duration_sec: i32,
    pub audio_path: String,
    pub cover_path: Option<String>,
    pub file_size_bytes: u64,
    pub has_lyrics: bool,
    pub source_url: Option<String>,
    pub created_at: String,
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
    pub cloud_overlays: HashMap<String, Vec<String>>,
    pub local_playlists: Vec<LocalPlaylist>,
    pub favorite_local_ids: Vec<String>,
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
#[serde(rename_all = "camelCase")]
pub struct LocalStorageStats {
    pub track_count: usize,
    pub total_bytes: u64,
    pub dir_path: String,
}

fn local_lib_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用私有目录: {e}"))?;
    let dir = base.join("local_library");
    fs::create_dir_all(&dir).map_err(|e| format!("创建本地曲库目录失败: {e}"))?;
    Ok(dir)
}

fn local_lyrics_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = local_lib_dir(app)?.join("lyrics");
    fs::create_dir_all(&dir).map_err(|e| format!("创建本地歌词目录失败: {e}"))?;
    Ok(dir)
}

fn sanitize_local_id(raw: &str) -> String {
    let stripped = raw.strip_prefix("local:").unwrap_or(raw);
    stripped
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
}

fn lyrics_file_path(app: &AppHandle, local_id: &str) -> Result<PathBuf, String> {
    let clean = sanitize_local_id(local_id);
    if clean.is_empty() {
        return Err("无效的本地曲目 ID".to_string());
    }
    Ok(local_lyrics_dir(app)?.join(format!("{clean}.json")))
}

fn tracks_index_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(local_lib_dir(app)?.join("local_tracks.json"))
}

fn hybrid_state_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(local_lib_dir(app)?.join("hybrid_playlists.json"))
}

fn write_json_atomic<T: Serialize>(path: &PathBuf, value: &T) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    let raw = serde_json::to_string_pretty(value).map_err(|e| format!("序列化 JSON 失败: {e}"))?;
    fs::write(&tmp, raw).map_err(|e| format!("写入临时文件失败: {e}"))?;
    fs::rename(&tmp, path).map_err(|e| format!("替换索引文件失败: {e}"))?;
    Ok(())
}

pub fn read_tracks(app: &AppHandle) -> Result<Vec<LocalTrackRecord>, String> {
    let path = tracks_index_path(app)?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("读取本地曲库索引失败: {e}"))?;
    serde_json::from_str::<Vec<LocalTrackRecord>>(&raw)
        .map_err(|e| format!("解析本地曲库索引失败: {e}"))
}

pub fn write_tracks(app: &AppHandle, tracks: &[LocalTrackRecord]) -> Result<(), String> {
    let path = tracks_index_path(app)?;
    write_json_atomic(&path, &tracks)
}

pub fn read_hybrid_state(app: &AppHandle) -> Result<HybridPlaylistsState, String> {
    let path = hybrid_state_path(app)?;
    if !path.exists() {
        return Ok(HybridPlaylistsState::default());
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("读取混合歌单状态失败: {e}"))?;
    serde_json::from_str::<HybridPlaylistsState>(&raw)
        .map_err(|e| format!("解析混合歌单状态失败: {e}"))
}

pub fn write_hybrid_state(app: &AppHandle, state: &HybridPlaylistsState) -> Result<(), String> {
    let path = hybrid_state_path(app)?;
    write_json_atomic(&path, state)
}

#[tauri::command]
pub fn local_list_tracks(app: AppHandle) -> Result<Vec<LocalTrackRecord>, String> {
    read_tracks(&app)
}

#[tauri::command]
pub fn local_upsert_tracks(
    app: AppHandle,
    tracks: Vec<LocalTrackRecord>,
) -> Result<Vec<LocalTrackRecord>, String> {
    let mut existing = read_tracks(&app)?;
    for incoming in tracks.into_iter().rev() {
        existing.retain(|t| t.id != incoming.id);
        existing.insert(0, incoming);
    }
    write_tracks(&app, &existing)?;
    Ok(existing)
}

#[tauri::command]
pub fn local_update_track_meta(
    app: AppHandle,
    id: String,
    title: String,
    artist: String,
    album_title: Option<String>,
    original_artist: Option<String>,
    cover_path: Option<String>,
) -> Result<LocalTrackRecord, String> {
    let mut tracks = read_tracks(&app)?;
    let Some(item) = tracks.iter_mut().find(|t| t.id == id) else {
        return Err("未找到指定本地曲目".to_string());
    };
    let old_cover = item.cover_path.clone();
    item.title = title.trim().to_string();
    item.artist = if artist.trim().is_empty() {
        "本地曲目".to_string()
    } else {
        artist.trim().to_string()
    };
    item.album_title = album_title
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    item.original_artist = original_artist
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if cover_path.is_some() {
        if let Some(prev) = old_cover {
            if Some(&prev) != cover_path.as_ref() {
                let _ = fs::remove_file(prev);
            }
        }
        item.cover_path = cover_path;
    }
    let updated = item.clone();
    write_tracks(&app, &tracks)?;
    Ok(updated)
}

#[tauri::command]
pub fn local_delete_track(app: AppHandle, id: String) -> Result<(), String> {
    let mut tracks = read_tracks(&app)?;
    if let Some(pos) = tracks.iter().position(|t| t.id == id) {
        let removed = tracks.remove(pos);
        let _ = fs::remove_file(&removed.audio_path);
        if let Some(cov) = removed.cover_path {
            let _ = fs::remove_file(cov);
        }
        if let Ok(lp) = lyrics_file_path(&app, &removed.id) {
            let _ = fs::remove_file(lp);
        }
        write_tracks(&app, &tracks)?;
    }

    let local_key = format!("local:{id}");
    if let Ok(mut hybrid) = read_hybrid_state(&app) {
        hybrid.favorite_local_ids.retain(|k| k != &id && k != &local_key);
        for ids in hybrid.cloud_overlays.values_mut() {
            ids.retain(|k| k != &local_key);
        }
        for pl in &mut hybrid.local_playlists {
            pl.track_ids.retain(|k| k != &local_key);
        }
        let _ = write_hybrid_state(&app, &hybrid);
    }
    Ok(())
}

#[tauri::command]
pub fn local_get_storage_stats(app: AppHandle) -> Result<LocalStorageStats, String> {
    let dir = local_lib_dir(&app)?;
    let tracks = read_tracks(&app)?;
    let mut total_bytes: u64 = 0;
    for t in &tracks {
        total_bytes = total_bytes.saturating_add(t.file_size_bytes);
    }
    Ok(LocalStorageStats {
        track_count: tracks.len(),
        total_bytes,
        dir_path: dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn hybrid_get_state(app: AppHandle) -> Result<HybridPlaylistsState, String> {
    read_hybrid_state(&app)
}

#[tauri::command]
pub fn hybrid_save_state(app: AppHandle, state: HybridPlaylistsState) -> Result<(), String> {
    write_hybrid_state(&app, &state)
}

#[tauri::command]
pub fn local_get_lyrics(
    app: AppHandle,
    local_id: String,
) -> Result<Option<LocalLyricsRecord>, String> {
    let path = lyrics_file_path(&app, &local_id)?;
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("读取本地歌词失败: {e}"))?;
    let rec = serde_json::from_str::<LocalLyricsRecord>(&raw)
        .map_err(|e| format!("解析本地歌词失败: {e}"))?;
    Ok(Some(rec))
}

#[tauri::command]
pub fn local_save_lyrics(
    app: AppHandle,
    local_id: String,
    offset_ms: i64,
    source: String,
    lines: Vec<LocalLyricLine>,
) -> Result<LocalLyricsRecord, String> {
    let clean = sanitize_local_id(&local_id);
    let path = lyrics_file_path(&app, &clean)?;
    let now = format!(
        "{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0)
    );
    let record = LocalLyricsRecord {
        local_id: clean.clone(),
        offset_ms,
        source: if source.trim().is_empty() {
            "manual".to_string()
        } else {
            source.trim().to_string()
        },
        lines,
        updated_at: now,
    };
    write_json_atomic(&path, &record)?;

    if let Ok(mut tracks) = read_tracks(&app) {
        if let Some(item) = tracks.iter_mut().find(|t| t.id == clean) {
            item.has_lyrics = !record.lines.is_empty();
            let _ = write_tracks(&app, &tracks);
        }
    }
    Ok(record)
}

#[tauri::command]
pub fn local_delete_lyrics(app: AppHandle, local_id: String) -> Result<(), String> {
    let clean = sanitize_local_id(&local_id);
    let path = lyrics_file_path(&app, &clean)?;
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("删除本地歌词失败: {e}"))?;
    }
    if let Ok(mut tracks) = read_tracks(&app) {
        if let Some(item) = tracks.iter_mut().find(|t| t.id == clean) {
            item.has_lyrics = false;
            let _ = write_tracks(&app, &tracks);
        }
    }
    Ok(())
}
