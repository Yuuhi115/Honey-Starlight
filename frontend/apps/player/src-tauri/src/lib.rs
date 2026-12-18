mod local_library;
mod local_slicer;
mod storage;
mod tools_manager;

use local_library::{
    delete_local_lyrics, delete_local_track, get_local_lyrics, import_bytes_into_library,
    import_paths_into_library, library_root, load_hybrid_from, load_tracks_from, save_hybrid_to,
    save_local_lyrics, update_local_track, update_local_track_cover, HybridPlaylistsState,
    LocalLyricLine, LocalLyricsRecord, LocalTrackPatch, LocalTrackRecord,
};
use local_slicer::{
    crawl_single_to_local_library, local_http_get_blocking, slice_stream_to_local_library,
    LocalSingleCrawlResult, LocalSliceBatchResult, LocalSliceProgressSnapshot,
    LocalSliceProgressState, LocalSliceSegmentInput,
};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use storage::{
    ensure_and_allow_storage_dirs, open_directory, pick_directory_native, pick_files_native,
    reset_storage_path, update_storage_paths, StoragePathsInfo,
};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, WindowEvent};
use tools_manager::{
    detect_tools, install_missing_tools, ManagedToolsStatus, ToolInstallProgress, ToolInstallState,
};

struct AppRuntimeState {
    close_to_tray: AtomicBool,
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let info = ensure_and_allow_storage_dirs(app)?;
    Ok(PathBuf::from(info.audio_cache_dir))
}

fn sanitize_id(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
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
    _max_bytes: u64,
) -> Result<String, String> {
    let dir = cache_dir(&app)?;
    let path = dir.join(format!("{}.audio", sanitize_id(&track_id)));
    fs::write(&path, bytes).map_err(|e| format!("写入缓存文件失败: {e}"))?;
    Ok(path.to_string_lossy().to_string())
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
fn get_storage_paths(app: AppHandle) -> Result<StoragePathsInfo, String> {
    ensure_and_allow_storage_dirs(&app)
}

#[tauri::command]
fn set_storage_paths(
    app: AppHandle,
    local_library_dir: Option<String>,
    tools_dir: Option<String>,
    audio_cache_dir: Option<String>,
) -> Result<StoragePathsInfo, String> {
    update_storage_paths(&app, local_library_dir, tools_dir, audio_cache_dir)
}

#[tauri::command]
fn reset_storage_paths(app: AppHandle, key: String) -> Result<StoragePathsInfo, String> {
    reset_storage_path(&app, &key)
}

#[tauri::command]
fn open_directory_in_explorer(path: String) -> Result<(), String> {
    open_directory(&path)
}

#[tauri::command]
async fn pick_directory_dialog(
    title: String,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        pick_directory_native(&title, initial_dir.as_deref())
    })
    .await
    .map_err(|e| format!("目录选择线程异常: {e}"))?
}

#[tauri::command]
async fn pick_audio_files_dialog() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        pick_files_native(
            "音频文件 (*.mp3;*.flac;*.wav;*.m4a;*.opus;*.ogg)|*.mp3;*.flac;*.wav;*.m4a;*.opus;*.ogg|所有文件 (*.*)|*.*",
            true,
        )
    })
    .await
    .map_err(|e| format!("文件选择线程异常: {e}"))?
}

#[tauri::command]
async fn pick_image_file_dialog() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        pick_files_native(
            "图片文件 (*.jpg;*.jpeg;*.png;*.webp)|*.jpg;*.jpeg;*.png;*.webp|所有文件 (*.*)|*.*",
            false,
        )
        .map(|mut list| list.pop())
    })
    .await
    .map_err(|e| format!("图片选择线程异常: {e}"))?
}

#[tauri::command]
fn local_list_tracks(app: AppHandle) -> Result<Vec<LocalTrackRecord>, String> {
    let root = library_root(&app)?;
    Ok(load_tracks_from(&root))
}

#[tauri::command]
async fn local_import_paths(
    app: AppHandle,
    paths: Vec<String>,
) -> Result<Vec<LocalTrackRecord>, String> {
    tauri::async_runtime::spawn_blocking(move || import_paths_into_library(&app, paths))
        .await
        .map_err(|e| format!("导入本机音频线程异常: {e}"))?
}

#[tauri::command]
async fn local_import_bytes(
    app: AppHandle,
    filename: String,
    bytes: Vec<u8>,
) -> Result<LocalTrackRecord, String> {
    tauri::async_runtime::spawn_blocking(move || import_bytes_into_library(&app, filename, bytes))
        .await
        .map_err(|e| format!("导入拖入音频线程异常: {e}"))?
}

#[tauri::command]
fn local_update_track(
    app: AppHandle,
    local_id: String,
    patch: LocalTrackPatch,
) -> Result<LocalTrackRecord, String> {
    update_local_track(&app, &local_id, patch)
}

#[tauri::command]
fn local_update_track_cover(
    app: AppHandle,
    local_id: String,
    cover_path: String,
) -> Result<LocalTrackRecord, String> {
    update_local_track_cover(&app, &local_id, &cover_path)
}

#[tauri::command]
fn local_delete_track(app: AppHandle, local_id: String) -> Result<(), String> {
    delete_local_track(&app, &local_id)
}

#[tauri::command]
fn local_get_lyrics(app: AppHandle, local_id: String) -> Result<Option<LocalLyricsRecord>, String> {
    get_local_lyrics(&app, &local_id)
}

#[tauri::command]
fn local_save_lyrics(
    app: AppHandle,
    local_id: String,
    offset_ms: i64,
    source: String,
    lines: Vec<LocalLyricLine>,
) -> Result<LocalLyricsRecord, String> {
    save_local_lyrics(&app, &local_id, offset_ms, source, lines)
}

#[tauri::command]
fn local_delete_lyrics(app: AppHandle, local_id: String) -> Result<(), String> {
    delete_local_lyrics(&app, &local_id)
}

#[tauri::command]
fn local_get_hybrid_state(app: AppHandle) -> Result<HybridPlaylistsState, String> {
    let root = library_root(&app)?;
    Ok(load_hybrid_from(&root))
}

#[tauri::command]
fn local_save_hybrid_state(
    app: AppHandle,
    state: HybridPlaylistsState,
) -> Result<HybridPlaylistsState, String> {
    let root = library_root(&app)?;
    save_hybrid_to(&root, &state)?;
    Ok(state)
}

#[tauri::command]
async fn detect_managed_tools(app: AppHandle) -> Result<ManagedToolsStatus, String> {
    let paths = ensure_and_allow_storage_dirs(&app)?;
    let tools_dir = PathBuf::from(paths.tools_dir);
    tauri::async_runtime::spawn_blocking(move || detect_tools(&tools_dir, None, None))
        .await
        .map_err(|e| format!("工具检测线程异常: {e}"))
}

#[tauri::command]
fn get_tool_install_progress(state: State<'_, ToolInstallState>) -> ToolInstallProgress {
    state.snapshot()
}

#[tauri::command]
async fn install_managed_tools(
    app: AppHandle,
    state: State<'_, ToolInstallState>,
    proxy_url: Option<String>,
    github_mirror: Option<String>,
    force_reinstall: Option<bool>,
) -> Result<ManagedToolsStatus, String> {
    let paths = ensure_and_allow_storage_dirs(&app)?;
    let tools_dir = PathBuf::from(paths.tools_dir);
    let progress = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        install_missing_tools(
            &tools_dir,
            proxy_url.as_deref(),
            github_mirror.as_deref(),
            force_reinstall.unwrap_or(false),
            &progress,
        )
    })
    .await
    .map_err(|e| format!("工具安装线程异常: {e}"))?
}

#[tauri::command]
fn get_local_slice_progress(
    state: State<'_, LocalSliceProgressState>,
) -> LocalSliceProgressSnapshot {
    state.snapshot()
}

#[tauri::command]
async fn local_crawl_single_track(
    app: AppHandle,
    state: State<'_, LocalSliceProgressState>,
    url: String,
    proxy_url: Option<String>,
    cookies_path: Option<String>,
    quality_mode: String,
    title_override: Option<String>,
    artist_override: Option<String>,
    original_artist_override: Option<String>,
    album_override: Option<String>,
) -> Result<LocalSingleCrawlResult, String> {
    let progress = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        crawl_single_to_local_library(
            &app,
            &progress,
            url,
            proxy_url,
            cookies_path,
            quality_mode,
            title_override,
            artist_override,
            original_artist_override,
            album_override,
        )
    })
    .await
    .map_err(|e| format!("本机单曲采集线程异常: {e}"))?
}

#[tauri::command]
async fn local_slice_stream(
    app: AppHandle,
    state: State<'_, LocalSliceProgressState>,
    url: String,
    proxy_url: Option<String>,
    cookies_path: Option<String>,
    quality_mode: String,
    auto_create_playlist: bool,
    playlist_name_override: Option<String>,
    segments: Vec<LocalSliceSegmentInput>,
) -> Result<LocalSliceBatchResult, String> {
    let progress = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        slice_stream_to_local_library(
            &app,
            &progress,
            url,
            proxy_url,
            cookies_path,
            quality_mode,
            auto_create_playlist,
            playlist_name_override,
            segments,
        )
    })
    .await
    .map_err(|e| format!("本机切片线程异常: {e}"))?
}

#[tauri::command]
async fn local_http_get(
    url: String,
    proxy_url: Option<String>,
    referer: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || local_http_get_blocking(url, proxy_url, referer))
        .await
        .map_err(|e| format!("本机直连线程异常: {e}"))?
}

#[tauri::command]
fn set_close_to_tray(state: State<'_, AppRuntimeState>, enabled: bool) {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn window_minimize(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.minimize();
    }
}

#[tauri::command]
fn window_toggle_maximize(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_maximized().unwrap_or(false) {
            let _ = w.unmaximize();
        } else {
            let _ = w.maximize();
        }
    }
}

#[tauri::command]
fn window_close(app: AppHandle, state: State<'_, AppRuntimeState>) {
    if let Some(w) = app.get_webview_window("main") {
        if state.close_to_tray.load(Ordering::Relaxed) {
            let _ = w.hide();
        } else {
            let _ = w.close();
        }
    }
}

pub fn run() {
    tauri::Builder::default()
        .manage(AppRuntimeState {
            close_to_tray: AtomicBool::new(true),
        })
        .manage(ToolInstallState::default())
        .manage(LocalSliceProgressState::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .setup(|app| {
            let _ = ensure_and_allow_storage_dirs(app.handle());
            let show_i =
                MenuItem::with_id(app, "show", "显示 Honey & Starlight", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "彻底退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            let mut builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Honey & Starlight · HACHI Music Player")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                builder = builder.icon(icon);
            }
            let _ = builder.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppRuntimeState>();
                if state.close_to_tray.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            cache_get_audio_path,
            cache_save_audio,
            cache_delete_audio,
            cache_clear_all,
            get_storage_paths,
            set_storage_paths,
            reset_storage_paths,
            open_directory_in_explorer,
            pick_directory_dialog,
            pick_audio_files_dialog,
            pick_image_file_dialog,
            local_list_tracks,
            local_import_paths,
            local_import_bytes,
            local_update_track,
            local_update_track_cover,
            local_delete_track,
            local_get_lyrics,
            local_save_lyrics,
            local_delete_lyrics,
            local_get_hybrid_state,
            local_save_hybrid_state,
            detect_managed_tools,
            get_tool_install_progress,
            install_managed_tools,
            get_local_slice_progress,
            local_crawl_single_track,
            local_slice_stream,
            local_http_get,
            set_close_to_tray,
            window_minimize,
            window_toggle_maximize,
            window_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running Honey & Starlight");
}
