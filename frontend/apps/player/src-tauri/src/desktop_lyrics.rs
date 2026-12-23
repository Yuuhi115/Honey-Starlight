use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopLyricLine {
    pub time_ms: i64,
    pub text: String,
    pub translation: Option<String>,
    pub romaji: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopLyricsDisplayPrefs {
    pub display_mode: String,
    pub font_size: u16,
    pub bg_opacity: f32,
}

impl Default for DesktopLyricsDisplayPrefs {
    fn default() -> Self {
        Self {
            display_mode: "text_translation".into(),
            font_size: 24,
            bg_opacity: 0.42,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopLyricsSnapshot {
    pub visible: bool,
    pub locked: bool,
    pub track_id: Option<String>,
    pub track_title: String,
    pub artist: String,
    pub is_playing: bool,
    pub current_time_ms: i64,
    pub offset_ms: i64,
    pub has_lyrics: bool,
    pub lines: Vec<DesktopLyricLine>,
    pub prefs: DesktopLyricsDisplayPrefs,
}

impl Default for DesktopLyricsSnapshot {
    fn default() -> Self {
        Self {
            visible: false,
            locked: false,
            track_id: None,
            track_title: "Honey & Starlight".into(),
            artist: "HACHI".into(),
            is_playing: false,
            current_time_ms: 0,
            offset_ms: 0,
            has_lyrics: false,
            lines: Vec::new(),
            prefs: DesktopLyricsDisplayPrefs::default(),
        }
    }
}

#[derive(Clone, Default)]
pub struct DesktopLyricsState {
    pub snapshot: Arc<Mutex<DesktopLyricsSnapshot>>,
    pub controls: Arc<Mutex<VecDeque<String>>>,
}

impl DesktopLyricsState {
    pub fn get_snapshot(&self) -> DesktopLyricsSnapshot {
        self.snapshot.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn update_playback(
        &self,
        track_id: Option<String>,
        track_title: String,
        artist: String,
        is_playing: bool,
        current_time_ms: i64,
        offset_ms: i64,
        has_lyrics: bool,
        lines: Option<Vec<DesktopLyricLine>>,
    ) {
        if let Ok(mut g) = self.snapshot.lock() {
            g.track_id = track_id;
            g.track_title = track_title;
            g.artist = artist;
            g.is_playing = is_playing;
            g.current_time_ms = current_time_ms;
            g.offset_ms = offset_ms;
            g.has_lyrics = has_lyrics;
            if let Some(new_lines) = lines {
                g.lines = new_lines;
            }
        }
    }

    pub fn update_prefs(&self, prefs: DesktopLyricsDisplayPrefs) -> DesktopLyricsSnapshot {
        if let Ok(mut g) = self.snapshot.lock() {
            g.prefs = prefs;
            return g.clone();
        }
        DesktopLyricsSnapshot::default()
    }

    pub fn push_control(&self, action: String) {
        if let Ok(mut q) = self.controls.lock() {
            if q.len() < 16 {
                q.push_back(action);
            }
        }
    }

    pub fn drain_controls(&self) -> Vec<String> {
        if let Ok(mut q) = self.controls.lock() {
            return q.drain(..).collect();
        }
        Vec::new()
    }
}

pub fn ensure_desktop_lyrics_window(
    app: &AppHandle,
    state: &DesktopLyricsState,
) -> Result<DesktopLyricsSnapshot, String> {
    let locked = state.get_snapshot().locked;
    if let Some(w) = app.get_webview_window("desktop-lyrics") {
        let _ = w.show();
        let _ = w.set_always_on_top(true);
        let _ = w.set_ignore_cursor_events(locked);
    } else {
        let url = WebviewUrl::App("index.html?window=desktop-lyrics".into());
        let win = WebviewWindowBuilder::new(app, "desktop-lyrics", url)
            .title("Honey & Starlight 桌面歌词")
            .inner_size(780.0, 156.0)
            .min_inner_size(380.0, 96.0)
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .shadow(false)
            .resizable(true)
            .center()
            .build()
            .map_err(|e| format!("创建桌面悬浮歌词窗口失败: {e}"))?;
        let _ = win.set_ignore_cursor_events(locked);
    }
    if let Ok(mut g) = state.snapshot.lock() {
        g.visible = true;
        return Ok(g.clone());
    }
    Ok(state.get_snapshot())
}

pub fn hide_desktop_lyrics_window(
    app: &AppHandle,
    state: &DesktopLyricsState,
) -> DesktopLyricsSnapshot {
    if let Some(w) = app.get_webview_window("desktop-lyrics") {
        let _ = w.hide();
    }
    if let Ok(mut g) = state.snapshot.lock() {
        g.visible = false;
        return g.clone();
    }
    state.get_snapshot()
}

pub fn set_desktop_lyrics_locked(
    app: &AppHandle,
    state: &DesktopLyricsState,
    locked: bool,
) -> DesktopLyricsSnapshot {
    if let Some(w) = app.get_webview_window("desktop-lyrics") {
        let _ = w.set_ignore_cursor_events(locked);
    }
    if let Ok(mut g) = state.snapshot.lock() {
        g.locked = locked;
        return g.clone();
    }
    state.get_snapshot()
}

pub fn toggle_desktop_lyrics_locked(
    app: &AppHandle,
    state: &DesktopLyricsState,
) -> DesktopLyricsSnapshot {
    let next = !state.get_snapshot().locked;
    set_desktop_lyrics_locked(app, state, next)
}

pub fn toggle_desktop_lyrics_visible(
    app: &AppHandle,
    state: &DesktopLyricsState,
) -> Result<DesktopLyricsSnapshot, String> {
    if state.get_snapshot().visible {
        Ok(hide_desktop_lyrics_window(app, state))
    } else {
        ensure_desktop_lyrics_window(app, state)
    }
}

/// 注册 Windows 全局快捷键 Ctrl + Alt + L（无需额外 crate 依赖，防锁死解锁）
#[cfg(target_os = "windows")]
pub fn spawn_windows_hotkey_listener(app: AppHandle) {
    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }
    #[repr(C)]
    struct Msg {
        hwnd: isize,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        pt: Point,
    }
    extern "system" {
        fn RegisterHotKey(hwnd: isize, id: i32, fs_modifiers: u32, vk: u32) -> i32;
        fn UnregisterHotKey(hwnd: isize, id: i32) -> i32;
        fn GetMessageW(msg: *mut Msg, hwnd: isize, min: u32, max: u32) -> i32;
    }

    const MOD_ALT: u32 = 0x0001;
    const MOD_CONTROL: u32 = 0x0002;
    const MOD_NOREPEAT: u32 = 0x4000;
    const VK_L: u32 = 0x4C;
    const WM_HOTKEY: u32 = 0x0312;
    const HOTKEY_ID: i32 = 0x4853;

    std::thread::spawn(move || unsafe {
        if RegisterHotKey(0, HOTKEY_ID, MOD_ALT | MOD_CONTROL | MOD_NOREPEAT, VK_L) == 0 {
            return;
        }
        let mut msg = Msg {
            hwnd: 0,
            message: 0,
            wparam: 0,
            lparam: 0,
            time: 0,
            pt: Point { x: 0, y: 0 },
        };
        while GetMessageW(&mut msg as *mut Msg, 0, 0, 0) > 0 {
            if msg.message == WM_HOTKEY && msg.wparam == HOTKEY_ID as usize {
                let state = app.state::<DesktopLyricsState>();
                let _ = toggle_desktop_lyrics_locked(&app, state.inner());
            }
        }
        let _ = UnregisterHotKey(0, HOTKEY_ID);
    });
}

#[cfg(not(target_os = "windows"))]
pub fn spawn_windows_hotkey_listener(_app: AppHandle) {}
