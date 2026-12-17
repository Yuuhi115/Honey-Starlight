use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
struct ToolCheckResult {
    yt_dlp_ok: bool,
    yt_dlp_version: String,
    ffmpeg_ok: bool,
    ffmpeg_version: String,
}

#[derive(Serialize)]
struct LocalCrawlResult {
    title: String,
    duration_sec: f64,
    audio_path: String,
    cover_path: Option<String>,
    source_url: String,
    logs: Vec<String>,
}

#[derive(Deserialize)]
struct SliceSegmentInput {
    start_sec: f64,
    end_sec: Option<f64>,
    title: String,
    original_artist: String,
}

#[derive(Serialize)]
struct LocalSliceItemResult {
    title: String,
    original_artist: String,
    duration_sec: f64,
    audio_path: String,
}

#[derive(Serialize)]
struct SliceBatchResult {
    items: Vec<LocalSliceItemResult>,
    cover_path: Option<String>,
    logs: Vec<String>,
}

fn work_dir(app: &AppHandle, prefix: &str) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法获取缓存目录: {e}"))?;
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let dir = base.join("crawler_jobs").join(format!("{prefix}_{ts}"));
    fs::create_dir_all(&dir).map_err(|e| format!("创建任务目录失败: {e}"))?;
    Ok(dir)
}

#[tauri::command]
fn check_local_tools(yt_dlp_path: String, ffmpeg_path: String) -> ToolCheckResult {
    let yt = Command::new(&yt_dlp_path).arg("--version").output();
    let (yt_dlp_ok, yt_dlp_version) = match yt {
        Ok(o) if o.status.success() => (
            true,
            String::from_utf8_lossy(&o.stdout).trim().to_string(),
        ),
        Ok(o) => (false, String::from_utf8_lossy(&o.stderr).trim().to_string()),
        Err(e) => (false, e.to_string()),
    };

    let ff = Command::new(&ffmpeg_path).arg("-version").output();
    let (ffmpeg_ok, ffmpeg_version) = match ff {
        Ok(o) if o.status.success() => (
            true,
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .next()
                .unwrap_or("ok")
                .to_string(),
        ),
        Ok(o) => (false, String::from_utf8_lossy(&o.stderr).trim().to_string()),
        Err(e) => (false, e.to_string()),
    };

    ToolCheckResult {
        yt_dlp_ok,
        yt_dlp_version,
        ffmpeg_ok,
        ffmpeg_version,
    }
}

fn find_first_with_prefix(dir: &PathBuf, prefix: &str, exts: &[&str]) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
            if name.starts_with(prefix) {
                if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                    if exts.iter().any(|candidate| candidate.eq_ignore_ascii_case(ext)) {
                        return Some(p);
                    }
                }
            }
        }
    }
    None
}

#[tauri::command]
fn crawl_single_track(
    app: AppHandle,
    yt_dlp_path: String,
    ffmpeg_path: String,
    proxy_url: Option<String>,
    cookies_path: Option<String>,
    url: String,
) -> Result<LocalCrawlResult, String> {
    let job = work_dir(&app, "single")?;
    let mut logs = Vec::new();
    let out_tpl = job.join("source.%(ext)s");

    let mut cmd = Command::new(&yt_dlp_path);
    cmd.args([
        "-f",
        "bestaudio/best",
        "--js-runtimes",
        "node",
        "--ffmpeg-location",
        &ffmpeg_path,
        "--write-info-json",
        "--write-thumbnail",
        "--convert-thumbnails",
        "jpg",
        "-o",
        &out_tpl.to_string_lossy(),
    ]);
    if let Some(ref proxy) = proxy_url {
        if !proxy.trim().is_empty() {
            cmd.args(["--proxy", proxy.trim()]);
        }
    }
    if let Some(ref cookies) = cookies_path {
        if !cookies.trim().is_empty() {
            cmd.args(["--cookies", cookies.trim()]);
        }
    }
    cmd.arg(&url);

    let output = cmd.output().map_err(|e| format!("启动 yt-dlp 失败: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "yt-dlp 下载失败: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    logs.push("yt-dlp 音轨与封面下载完成".into());

    let mut title = "Untitled".to_string();
    let mut duration_sec = 0.0_f64;
    if let Some(info_path) = find_first_with_prefix(&job, "source", &["json"]) {
        if let Ok(raw) = fs::read_to_string(info_path) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(t) = val.get("title").and_then(|v| v.as_str()) {
                    title = t.to_string();
                }
                if let Some(d) = val.get("duration").and_then(|v| v.as_f64()) {
                    duration_sec = d;
                }
            }
        }
    }

    let raw_audio = find_first_with_prefix(
        &job,
        "source",
        &["webm", "m4a", "opus", "mp3", "mp4", "mkv", "ogg", "wav"],
    )
    .ok_or_else(|| "未找到 yt-dlp 下载的原始音频文件".to_string())?;

    let final_audio = job.join("normalized.m4a");
    let ff = Command::new(&ffmpeg_path)
        .args([
            "-y",
            "-i",
            &raw_audio.to_string_lossy(),
            "-vn",
            "-af",
            "loudnorm=I=-14:TP=-1.5:LRA=11",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            &final_audio.to_string_lossy(),
        ])
        .output()
        .map_err(|e| format!("启动 ffmpeg 转码失败: {e}"))?;
    if !ff.status.success() {
        return Err(format!(
            "ffmpeg 转码失败: {}",
            String::from_utf8_lossy(&ff.stderr)
        ));
    }
    logs.push("ffmpeg 转码 M4A 192kbps + loudnorm + faststart 完成".into());

    let cover_path =
        find_first_with_prefix(&job, "source", &["jpg", "jpeg", "png", "webp"])
            .map(|p| p.to_string_lossy().to_string());

    Ok(LocalCrawlResult {
        title,
        duration_sec,
        audio_path: final_audio.to_string_lossy().to_string(),
        cover_path,
        source_url: url,
        logs,
    })
}

#[tauri::command]
fn slice_stream_tracks(
    app: AppHandle,
    yt_dlp_path: String,
    ffmpeg_path: String,
    proxy_url: Option<String>,
    cookies_path: Option<String>,
    url: String,
    segments: Vec<SliceSegmentInput>,
) -> Result<SliceBatchResult, String> {
    let job = work_dir(&app, "slice")?;
    let mut logs = Vec::new();
    let out_tpl = job.join("stream.%(ext)s");

    let mut cmd = Command::new(&yt_dlp_path);
    cmd.args([
        "-f",
        "bestaudio/best",
        "--js-runtimes",
        "node",
        "--ffmpeg-location",
        &ffmpeg_path,
        "--write-thumbnail",
        "--convert-thumbnails",
        "jpg",
        "-o",
        &out_tpl.to_string_lossy(),
    ]);
    if let Some(ref proxy) = proxy_url {
        if !proxy.trim().is_empty() {
            cmd.args(["--proxy", proxy.trim()]);
        }
    }
    if let Some(ref cookies) = cookies_path {
        if !cookies.trim().is_empty() {
            cmd.args(["--cookies", cookies.trim()]);
        }
    }
    cmd.arg(&url);

    let output = cmd.output().map_err(|e| format!("启动 yt-dlp 失败: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "歌回音轨下载失败: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    logs.push("歌回完整音轨下载完成，开始逐段切片转码...".into());

    let raw_audio = find_first_with_prefix(
        &job,
        "stream",
        &["webm", "m4a", "opus", "mp3", "mp4", "mkv", "ogg", "wav"],
    )
    .ok_or_else(|| "未找到下载的歌回音轨文件".to_string())?;

    let cover_path =
        find_first_with_prefix(&job, "stream", &["jpg", "jpeg", "png", "webp"])
            .map(|p| p.to_string_lossy().to_string());

    let mut items = Vec::new();
    for (idx, seg) in segments.iter().enumerate() {
        let out_file = job.join(format!("slice_{idx:03}.m4a"));
        let mut ff = Command::new(&ffmpeg_path);
        ff.args(["-y", "-ss", &seg.start_sec.to_string()]);
        if let Some(end) = seg.end_sec {
            ff.args(["-to", &end.to_string()]);
        }
        ff.args([
            "-i",
            &raw_audio.to_string_lossy(),
            "-vn",
            "-af",
            "loudnorm=I=-14:TP=-1.5:LRA=11",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            &out_file.to_string_lossy(),
        ]);
        let res = ff.output().map_err(|e| format!("ffmpeg 切片失败: {e}"))?;
        if !res.status.success() {
            logs.push(format!("切片「{}」失败，已跳过", seg.title));
            continue;
        }
        let duration_sec = seg
            .end_sec
            .map(|end| (end - seg.start_sec).max(0.0))
            .unwrap_or(0.0);
        logs.push(format!("切片「{}」完成", seg.title));
        items.push(LocalSliceItemResult {
            title: seg.title.clone(),
            original_artist: seg.original_artist.clone(),
            duration_sec,
            audio_path: out_file.to_string_lossy().to_string(),
        });
    }

    Ok(SliceBatchResult {
        items,
        cover_path,
        logs,
    })
}

#[tauri::command]
fn read_local_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = fs::read(&path).map_err(|e| format!("读取本地文件失败: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[derive(Serialize)]
struct SubtitleFileResult {
    lang: String,
    filename: String,
    content: String,
}

#[tauri::command]
fn fetch_youtube_subtitles(
    app: AppHandle,
    yt_dlp_path: String,
    proxy_url: Option<String>,
    cookies_path: Option<String>,
    url: String,
) -> Result<Vec<SubtitleFileResult>, String> {
    let job = work_dir(&app, "subs")?;
    let out_tpl = job.join("sub.%(ext)s");

    let mut cmd = Command::new(&yt_dlp_path);
    cmd.args([
        "--skip-download",
        "--js-runtimes",
        "node",
        "--write-subs",
        "--write-auto-subs",
        "--sub-langs",
        "ja,zh-Hans,zh-Hant,zh,en",
        "--sub-format",
        "vtt/srt/best",
        "-o",
        &out_tpl.to_string_lossy(),
    ]);
    if let Some(ref proxy) = proxy_url {
        if !proxy.trim().is_empty() {
            cmd.args(["--proxy", proxy.trim()]);
        }
    }
    if let Some(ref cookies) = cookies_path {
        if !cookies.trim().is_empty() {
            cmd.args(["--cookies", cookies.trim()]);
        }
    }
    cmd.arg(&url);

    let output = cmd.output().map_err(|e| format!("启动 yt-dlp 拉取字幕失败: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "yt-dlp 拉取字幕失败: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }

    let mut results = Vec::new();
    let entries = fs::read_dir(&job).map_err(|e| format!("读取字幕目录失败: {e}"))?;
    for entry in entries.flatten() {
        let p = entry.path();
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
        if !ext.eq_ignore_ascii_case("vtt") && !ext.eq_ignore_ascii_case("srt") {
            continue;
        }
        let filename = p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("sub.vtt")
            .to_string();
        let parts: Vec<&str> = filename.split('.').collect();
        let lang = if parts.len() >= 3 {
            parts[parts.len() - 2].to_string()
        } else {
            "unknown".to_string()
        };
        if let Ok(content) = fs::read_to_string(&p) {
            if !content.trim().is_empty() {
                results.push(SubtitleFileResult {
                    lang,
                    filename,
                    content,
                });
            }
        }
    }

    Ok(results)
}

#[tauri::command]
fn local_http_get(
    url: String,
    proxy_url: Option<String>,
    referer: Option<String>,
) -> Result<String, String> {
    let allowed = url.starts_with("https://lrclib.net/") || url.starts_with("https://music.163.com/");
    if !allowed {
        return Err("本机直连仅允许访问 lrclib.net 与 music.163.com".into());
    }
    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-sS",
        "-L",
        "--max-time",
        "10",
        "-A",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    ]);
    if let Some(ref r) = referer {
        if !r.trim().is_empty() {
            cmd.args(["-H", &format!("Referer: {}", r.trim())]);
        }
    }
    if let Some(ref proxy) = proxy_url {
        if !proxy.trim().is_empty() {
            cmd.args(["-x", proxy.trim()]);
        }
    }
    cmd.arg(&url);

    let output = cmd.output().map_err(|e| format!("本机 curl 请求启动失败: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "本机直连请求失败: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            check_local_tools,
            crawl_single_track,
            slice_stream_tracks,
            read_local_file_bytes,
            fetch_youtube_subtitles,
            local_http_get
        ])
        .run(tauri::generate_context!())
        .expect("error while running Honey & Starlight Studio");
}
