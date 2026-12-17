use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, WindowEvent};

struct AppRuntimeState {
    close_to_tray: AtomicBool,
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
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
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .setup(|app| {
            let show_i = MenuItem::with_id(app, "show", "显示 Honey & Starlight", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "彻底退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;
            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Honey & Starlight")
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
                        if let Some(w) = tray.app_handle().get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;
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
            set_close_to_tray,
            window_minimize,
            window_toggle_maximize,
            window_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running Honey & Starlight player");
}
