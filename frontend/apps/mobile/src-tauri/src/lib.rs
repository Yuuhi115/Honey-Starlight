mod local_store;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};
use tauri_plugin_mobile_bridge::MobileBridgeExt;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileQueueTrackPayload {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub cover_url: Option<String>,
    pub local_path: Option<String>,
    pub stream_url: Option<String>,
    pub duration_sec: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileAudioSnapshot {
    pub track_id: Option<String>,
    pub queue_index: i32,
    pub position_ms: i64,
    pub duration_ms: i64,
    pub buffered_ms: i64,
    pub is_playing: bool,
    pub is_buffering: bool,
    pub speed: f64,
    pub play_mode: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub count: usize,
    pub total_bytes: u64,
    pub track_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub manufacturer: String,
    pub model: String,
    pub sdk_int: i32,
    pub is_xiaomi: bool,
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(data_dir) = app.path().app_data_dir() {
        let hint = data_dir.join("hs_active_cache_dir.txt");
        if let Ok(raw) = fs::read_to_string(&hint) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                let custom = PathBuf::from(trimmed);
                if fs::create_dir_all(&custom).is_ok() {
                    return Ok(custom);
                }
            }
        }
    }
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法获取缓存目录: {e}"))?;
    let dir = base.join("audio_cache");
    fs::create_dir_all(&dir).map_err(|e| format!("创建缓存目录失败: {e}"))?;
    Ok(dir)
}

fn sanitize_id(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
}

fn enforce_cache_limit(dir: &PathBuf, max_bytes: u64) {
    if max_bytes == 0 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, u64, u128)> = Vec::new();
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("audio") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            let size = meta.len();
            let modified = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis())
                .unwrap_or(0);
            total = total.saturating_add(size);
            files.push((path, size, modified));
        }
    }
    if total <= max_bytes {
        return;
    }
    files.sort_by_key(|f| f.2);
    for (path, size, _) in files {
        if total <= max_bytes {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(size);
        }
    }
}

#[tauri::command]
fn cache_get_audio_path(app: AppHandle, track_id: String) -> Result<Option<String>, String> {
    let dir = cache_dir(&app)?;
    let path = dir.join(format!("{}.audio", sanitize_id(&track_id)));
    if path.exists() {
        Ok(Some(path.to_string_lossy().to_string()))
    } else {
        Ok(None)
    }
}

#[tauri::command]
fn cache_save_audio(
    app: AppHandle,
    track_id: String,
    bytes: Vec<u8>,
    max_bytes: u64,
) -> Result<String, String> {
    let dir = cache_dir(&app)?;
    let path = dir.join(format!("{}.audio", sanitize_id(&track_id)));
    fs::write(&path, bytes).map_err(|e| format!("写入缓存失败: {e}"))?;
    enforce_cache_limit(&dir, max_bytes);
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
async fn cache_download_audio(
    app: AppHandle,
    track_id: String,
    stream_url: String,
    max_bytes: u64,
) -> Result<String, String> {
    let dir = cache_dir(&app)?;
    let path = dir.join(format!("{}.audio", sanitize_id(&track_id)));
    let target_path = path.to_string_lossy().to_string();
    let app_clone = app.clone();
    let target_clone = target_path.clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<Value, String> {
        app_clone.mobile_bridge().invoke(
            "downloadToFile",
            json!({
                "url": stream_url,
                "targetPath": target_clone
            }),
        )
    })
    .await
    .map_err(|e| format!("后台缓存任务异常: {e}"))??;

    enforce_cache_limit(&dir, max_bytes);
    Ok(target_path)
}

#[tauri::command]
fn cache_delete_audio(app: AppHandle, track_id: String) -> Result<(), String> {
    let dir = cache_dir(&app)?;
    let path = dir.join(format!("{}.audio", sanitize_id(&track_id)));
    if path.exists() {
        fs::remove_file(path).map_err(|e| format!("删除缓存失败: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn cache_clear_all(app: AppHandle) -> Result<(), String> {
    let dir = cache_dir(&app)?;
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| format!("清空缓存失败: {e}"))?;
        fs::create_dir_all(&dir).map_err(|e| format!("重建缓存目录失败: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn cache_get_stats(app: AppHandle) -> Result<CacheStats, String> {
    let dir = cache_dir(&app)?;
    let mut track_ids = Vec::new();
    let mut total_bytes: u64 = 0;
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) == Some("audio") {
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    track_ids.push(stem.to_string());
                }
                if let Ok(meta) = entry.metadata() {
                    total_bytes = total_bytes.saturating_add(meta.len());
                }
            }
        }
    }
    Ok(CacheStats {
        count: track_ids.len(),
        total_bytes,
        track_ids,
    })
}

#[tauri::command]
fn mobile_set_auth_context(
    app: AppHandle,
    server_url: String,
    access_token: String,
    media_ticket: String,
) -> Result<Value, String> {
    app.mobile_bridge().invoke(
        "setAuthContext",
        json!({
            "serverUrl": server_url,
            "accessToken": access_token,
            "mediaTicket": media_ticket
        }),
    )
}

#[tauri::command]
fn mobile_set_queue_and_play(
    app: AppHandle,
    queue: Vec<MobileQueueTrackPayload>,
    start_index: i32,
    play_mode: String,
    speed: f32,
) -> Result<Value, String> {
    app.mobile_bridge().invoke(
        "setQueueAndPlay",
        json!({
            "queue": queue,
            "startIndex": start_index,
            "playMode": play_mode,
            "speed": speed
        }),
    )
}

#[tauri::command]
fn mobile_update_queue(
    app: AppHandle,
    queue: Vec<MobileQueueTrackPayload>,
    active_track_id: Option<String>,
) -> Result<Value, String> {
    app.mobile_bridge().invoke(
        "updateQueue",
        json!({
            "queue": queue,
            "activeTrackId": active_track_id
        }),
    )
}

#[tauri::command]
fn mobile_set_play_mode(app: AppHandle, play_mode: String) -> Result<Value, String> {
    app.mobile_bridge()
        .invoke("setPlayMode", json!({ "playMode": play_mode }))
}

#[tauri::command]
fn mobile_audio_play(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("audioPlay", json!({}))
}

#[tauri::command]
fn mobile_audio_pause(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("audioPause", json!({}))
}

#[tauri::command]
fn mobile_audio_seek(app: AppHandle, position_ms: i64) -> Result<Value, String> {
    app.mobile_bridge()
        .invoke("audioSeek", json!({ "positionMs": position_ms }))
}

#[tauri::command]
fn mobile_audio_next(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("audioNext", json!({}))
}

#[tauri::command]
fn mobile_audio_previous(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("audioPrevious", json!({}))
}

#[tauri::command]
fn mobile_audio_set_speed(app: AppHandle, speed: f32) -> Result<Value, String> {
    app.mobile_bridge()
        .invoke("audioSetSpeed", json!({ "speed": speed }))
}

#[tauri::command]
fn mobile_audio_stop(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("audioStop", json!({}))
}

#[tauri::command]
fn mobile_audio_get_state(app: AppHandle) -> Result<MobileAudioSnapshot, String> {
    app.mobile_bridge().invoke("getAudioState", json!({}))
}

#[tauri::command]
fn mobile_set_status_bar_style(app: AppHandle, is_light: bool) -> Result<Value, String> {
    app.mobile_bridge()
        .invoke("setStatusBarStyle", json!({ "isLight": is_light }))
}

#[tauri::command]
fn mobile_save_image_to_gallery(
    app: AppHandle,
    file_name: String,
    base64_data: String,
) -> Result<Value, String> {
    app.mobile_bridge().invoke(
        "saveImageToGallery",
        json!({ "fileName": file_name, "base64Data": base64_data }),
    )
}

#[tauri::command]
fn mobile_share_image_file(
    app: AppHandle,
    file_name: String,
    base64_data: String,
) -> Result<Value, String> {
    app.mobile_bridge().invoke(
        "shareImageFile",
        json!({ "fileName": file_name, "base64Data": base64_data }),
    )
}

#[tauri::command]
fn mobile_open_battery_settings(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("openBatterySettings", json!({}))
}

#[tauri::command]
fn mobile_open_autostart_settings(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge()
        .invoke("openAutostartSettings", json!({}))
}

#[tauri::command]
fn mobile_get_device_info(app: AppHandle) -> Result<DeviceInfo, String> {
    app.mobile_bridge().invoke("getDeviceInfo", json!({}))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SliceItemPayload {
    pub title: String,
    pub artist: String,
    pub original_artist: Option<String>,
    pub album_title: Option<String>,
    pub start_sec: f64,
    pub end_sec: f64,
}

#[tauri::command]
fn crawler_get_engine_info(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("crawlerGetEngineInfo", json!({}))
}

#[tauri::command]
async fn crawler_probe_url(
    app: AppHandle,
    url: String,
    proxy_url: Option<String>,
    use_cookies: bool,
    extractor_args: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke(
            "crawlerProbeUrl",
            json!({
                "url": url,
                "proxyUrl": proxy_url,
                "useCookies": use_cookies,
                "extractorArgs": extractor_args
            }),
        )
    })
    .await
    .map_err(|e| format!("解析任务异常: {e}"))?
}

#[tauri::command]
async fn crawler_test_proxy(app: AppHandle, proxy_url: Option<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge()
            .invoke("crawlerTestProxy", json!({ "proxyUrl": proxy_url }))
    })
    .await
    .map_err(|e| format!("代理测速任务异常: {e}"))?
}

#[tauri::command]
async fn crawler_update_yt_dlp(
    app: AppHandle,
    proxy_url: Option<String>,
    mirror_prefix: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke(
            "crawlerUpdateYtDlp",
            json!({
                "proxyUrl": proxy_url,
                "mirrorPrefix": mirror_prefix
            }),
        )
    })
    .await
    .map_err(|e| format!("更新内核任务异常: {e}"))?
}

#[tauri::command]
fn crawler_start_single(
    app: AppHandle,
    url: String,
    quality_mode: String,
    title: String,
    artist: String,
    original_artist: Option<String>,
    album_title: Option<String>,
    proxy_url: Option<String>,
    use_cookies: bool,
    extractor_args: Option<String>,
) -> Result<Value, String> {
    app.mobile_bridge().invoke(
        "crawlerStartSingle",
        json!({
            "url": url,
            "qualityMode": quality_mode,
            "title": title,
            "artist": artist,
            "originalArtist": original_artist,
            "albumTitle": album_title,
            "proxyUrl": proxy_url,
            "useCookies": use_cookies,
            "extractorArgs": extractor_args
        }),
    )
}

#[tauri::command]
fn crawler_start_slice(
    app: AppHandle,
    url: String,
    quality_mode: String,
    strategy: String,
    slices: Vec<SliceItemPayload>,
    proxy_url: Option<String>,
    use_cookies: bool,
    extractor_args: Option<String>,
) -> Result<Value, String> {
    app.mobile_bridge().invoke(
        "crawlerStartSlice",
        json!({
            "url": url,
            "qualityMode": quality_mode,
            "strategy": strategy,
            "slices": slices,
            "proxyUrl": proxy_url,
            "useCookies": use_cookies,
            "extractorArgs": extractor_args
        }),
    )
}

#[tauri::command]
fn crawler_get_status(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("crawlerGetStatus", json!({}))
}

#[tauri::command]
fn crawler_cancel(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("crawlerCancel", json!({}))
}

#[tauri::command]
fn crawler_reset(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("crawlerReset", json!({}))
}

#[tauri::command]
fn cookies_get_status(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("cookiesGetStatus", json!({}))
}

#[tauri::command]
fn cookies_save_text(app: AppHandle, raw_text: String) -> Result<Value, String> {
    app.mobile_bridge()
        .invoke("cookiesSaveText", json!({ "rawText": raw_text }))
}

#[tauri::command]
fn cookies_clear(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("cookiesClear", json!({}))
}

#[tauri::command]
async fn cookies_open_webview_login(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge()
            .invoke("cookiesOpenWebViewLogin", json!({}))
    })
    .await
    .map_err(|e| format!("打开 YouTube 登录页异常: {e}"))?
}

#[tauri::command]
async fn cookies_pick_file(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke("cookiesPickFile", json!({}))
    })
    .await
    .map_err(|e| format!("选择 Cookies 文件异常: {e}"))?
}

#[tauri::command]
async fn local_pick_audio_files(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge()
            .invoke("localPickAudioFiles", json!({}))
    })
    .await
    .map_err(|e| format!("选择本地音频异常: {e}"))?
}

#[tauri::command]
async fn local_pick_cover_image(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge()
            .invoke("localPickCoverImage", json!({}))
    })
    .await
    .map_err(|e| format!("选择封面图片异常: {e}"))?
}

#[tauri::command]
async fn local_export_to_music(
    app: AppHandle,
    audio_path: String,
    title: String,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke(
            "localExportToMusic",
            json!({
                "audioPath": audio_path,
                "title": title
            }),
        )
    })
    .await
    .map_err(|e| format!("导出音频异常: {e}"))?
}

#[tauri::command]
async fn mobile_http_request(
    app: AppHandle,
    url: String,
    method: String,
    headers: Option<std::collections::HashMap<String, String>>,
    body: Option<String>,
    timeout_ms: Option<i32>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke(
            "nativeHttpRequest",
            json!({
                "url": url,
                "method": method,
                "headers": headers.unwrap_or_default(),
                "body": body,
                "timeoutMs": timeout_ms.unwrap_or(15000)
            }),
        )
    })
    .await
    .map_err(|e| format!("原生网络请求异常: {e}"))?
}

#[tauri::command]
fn storage_get_info(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("storageGetInfo", json!({}))
}

#[tauri::command]
fn storage_set_mode(app: AppHandle, mode: String) -> Result<Value, String> {
    app.mobile_bridge()
        .invoke("storageSetMode", json!({ "mode": mode }))
}

#[tauri::command]
fn storage_clear_temp(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("storageClearTemp", json!({}))
}

#[tauri::command]
fn mobile_set_keep_screen_on(app: AppHandle, enabled: bool) -> Result<Value, String> {
    app.mobile_bridge()
        .invoke("setKeepScreenOn", json!({ "enabled": enabled }))
}

#[tauri::command]
fn byok_start_generate(app: AppHandle, payload: Value) -> Result<Value, String> {
    app.mobile_bridge().invoke("byokStartGenerate", payload)
}

#[tauri::command]
fn byok_get_status(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("byokGetStatus", json!({}))
}

#[tauri::command]
fn byok_cancel(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("byokCancel", json!({}))
}

#[tauri::command]
fn byok_reset(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("byokReset", json!({}))
}

#[tauri::command]
async fn lyrics_pick_lrc_file(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke("lyricsPickLrcFile", json!({}))
    })
    .await
    .map_err(|e| format!("选择歌词文件异常: {e}"))?
}

#[tauri::command]
fn floating_lyrics_get_state(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("floatingLyricsGetState", json!({}))
}

#[tauri::command]
fn floating_lyrics_update_config(app: AppHandle, patch: Value) -> Result<Value, String> {
    app.mobile_bridge().invoke("floatingLyricsUpdateConfig", patch)
}

#[tauri::command]
fn floating_lyrics_set_lyrics(app: AppHandle, payload: Value) -> Result<Value, String> {
    app.mobile_bridge().invoke("floatingLyricsSetLyrics", payload)
}

#[tauri::command]
fn floating_lyrics_open_overlay_settings(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("floatingLyricsOpenOverlaySettings", json!({}))
}

#[tauri::command]
fn floating_lyrics_open_xiaomi_perm_settings(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("floatingLyricsOpenXiaomiPermSettings", json!({}))
}

#[tauri::command]
fn share_consume_pending(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("shareConsumePending", json!({}))
}

#[tauri::command]
async fn bili_get_account(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke("biliGetAccount", json!({}))
    })
    .await
    .map_err(|e| format!("检查 B 站登录态异常: {e}"))?
}

#[tauri::command]
async fn bili_open_login(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke("biliOpenLogin", json!({}))
    })
    .await
    .map_err(|e| format!("打开 B 站登录页异常: {e}"))?
}

#[tauri::command]
fn bili_logout(app: AppHandle) -> Result<Value, String> {
    app.mobile_bridge().invoke("biliLogout", json!({}))
}

#[tauri::command]
async fn bili_search(
    app: AppHandle,
    keyword: String,
    page: i32,
    order: String,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke(
            "biliSearch",
            json!({ "keyword": keyword, "page": page, "order": order }),
        )
    })
    .await
    .map_err(|e| format!("B 站搜索异常: {e}"))?
}

#[tauri::command]
async fn bili_get_fav_folders(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke("biliGetFavFolders", json!({}))
    })
    .await
    .map_err(|e| format!("获取 B 站收藏夹异常: {e}"))?
}

#[tauri::command]
async fn bili_get_fav_items(
    app: AppHandle,
    media_id: i64,
    page: i32,
    keyword: String,
    is_season: bool,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge().invoke(
            "biliGetFavItems",
            json!({
                "mediaId": media_id,
                "page": page,
                "keyword": keyword,
                "isSeason": is_season
            }),
        )
    })
    .await
    .map_err(|e| format!("获取收藏夹视频异常: {e}"))?
}

#[tauri::command]
async fn bili_get_video_pages(app: AppHandle, bvid: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge()
            .invoke("biliGetVideoPages", json!({ "bvid": bvid }))
    })
    .await
    .map_err(|e| format!("获取分 P 列表异常: {e}"))?
}

#[tauri::command]
async fn bili_open_web_browse(app: AppHandle, keyword: Option<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.mobile_bridge()
            .invoke("biliOpenWebBrowse", json!({ "keyword": keyword }))
    })
    .await
    .map_err(|e| format!("打开 B 站网页直搜异常: {e}"))?
}

#[tauri::command]
fn crawler_start_batch(app: AppHandle, payload: Value) -> Result<Value, String> {
    app.mobile_bridge().invoke("crawlerStartBatch", payload)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_mobile_bridge::init())
        .invoke_handler(tauri::generate_handler![
            cache_get_audio_path,
            cache_save_audio,
            cache_download_audio,
            cache_delete_audio,
            cache_clear_all,
            cache_get_stats,
            mobile_set_auth_context,
            mobile_set_queue_and_play,
            mobile_update_queue,
            mobile_set_play_mode,
            mobile_audio_play,
            mobile_audio_pause,
            mobile_audio_seek,
            mobile_audio_next,
            mobile_audio_previous,
            mobile_audio_set_speed,
            mobile_audio_stop,
            mobile_audio_get_state,
            mobile_set_status_bar_style,
            mobile_save_image_to_gallery,
            mobile_share_image_file,
            mobile_open_battery_settings,
            mobile_open_autostart_settings,
            mobile_get_device_info,
            mobile_http_request,
            storage_get_info,
            storage_set_mode,
            storage_clear_temp,
            mobile_set_keep_screen_on,
            local_store::local_list_tracks,
            local_store::local_upsert_tracks,
            local_store::local_update_track_meta,
            local_store::local_delete_track,
            local_store::local_get_storage_stats,
            local_store::hybrid_get_state,
            local_store::hybrid_save_state,
            local_store::local_get_lyrics,
            local_store::local_save_lyrics,
            local_store::local_delete_lyrics,
            crawler_get_engine_info,
            crawler_probe_url,
            crawler_test_proxy,
            crawler_update_yt_dlp,
            crawler_start_single,
            crawler_start_slice,
            crawler_get_status,
            crawler_cancel,
            crawler_reset,
            cookies_get_status,
            cookies_save_text,
            cookies_clear,
            cookies_open_webview_login,
            cookies_pick_file,
            local_pick_audio_files,
            local_pick_cover_image,
            local_export_to_music,
            byok_start_generate,
            byok_get_status,
            byok_cancel,
            byok_reset,
            lyrics_pick_lrc_file,
            floating_lyrics_get_state,
            floating_lyrics_update_config,
            floating_lyrics_set_lyrics,
            floating_lyrics_open_overlay_settings,
            floating_lyrics_open_xiaomi_perm_settings,
            share_consume_pending,
            bili_get_account,
            bili_open_login,
            bili_logout,
            bili_search,
            bili_get_fav_folders,
            bili_get_fav_items,
            bili_get_video_pages,
            bili_open_web_browse,
            crawler_start_batch,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Honey & Starlight Mobile");
}
