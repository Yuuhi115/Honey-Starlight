mod byok_ai;
mod crawler;
mod tools_manager;

use byok_ai::{
    run_byok_lyrics_generation, ByokAiRequest, ByokAiResponse, ByokProgressSnapshot,
    ByokProgressState,
};

use crawler::{
    find_first_with_prefix, new_cmd, parse_info_json_metadata, run_ffmpeg_stream,
    run_yt_dlp_stream, work_dir, CrawlerProgressSnapshot, CrawlerProgressState, LocalCrawlResult,
    LocalSliceItemResult, SliceBatchResult, SliceSegmentInput,
};
use serde::Serialize;
use std::fs;
use tauri::{AppHandle, Manager, State};
use tools_manager::{
    detect_tools, install_missing_tools, resolve_js_runtime_arg, ManagedToolsStatus,
    ToolInstallProgress, ToolInstallState,
};

#[derive(Serialize)]
struct ToolCheckResult {
    yt_dlp_ok: bool,
    yt_dlp_version: String,
    ffmpeg_ok: bool,
    ffmpeg_version: String,
}

#[tauri::command]
fn get_crawler_progress(state: State<CrawlerProgressState>) -> CrawlerProgressSnapshot {
    state.snapshot()
}

#[tauri::command]
async fn check_local_tools(yt_dlp_path: String, ffmpeg_path: String) -> Result<ToolCheckResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let yt = new_cmd(&yt_dlp_path).arg("--version").output();
        let (yt_dlp_ok, yt_dlp_version) = match yt {
            Ok(o) if o.status.success() => (
                true,
                String::from_utf8_lossy(&o.stdout).trim().to_string(),
            ),
            Ok(o) => (false, String::from_utf8_lossy(&o.stderr).trim().to_string()),
            Err(e) => (false, e.to_string()),
        };

        let ff = new_cmd(&ffmpeg_path).arg("-version").output();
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
    })
    .await
    .map_err(|e| format!("工具检测线程异常: {e}"))
}

#[tauri::command]
async fn crawl_single_track(
    app: AppHandle,
    state: State<'_, CrawlerProgressState>,
    yt_dlp_path: String,
    ffmpeg_path: String,
    proxy_url: Option<String>,
    cookies_path: Option<String>,
    url: String,
) -> Result<LocalCrawlResult, String> {
    let progress = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        progress.reset("download", "正在启动 yt-dlp 下载音轨与封面...");
        let job = work_dir(&app, "single")?;
        let mut logs = Vec::new();
        let out_tpl = job.join("source.%(ext)s");

        let js_runtime = resolve_js_runtime_arg();
        let mut cmd = new_cmd(&yt_dlp_path);
        cmd.args([
            "-f",
            "bestaudio/best",
            "--newline",
            "--progress",
            "--js-runtimes",
            &js_runtime,
            "--write-info-json",
            "--write-thumbnail",
            "--convert-thumbnails",
            "jpg",
            "-o",
            &out_tpl.to_string_lossy(),
        ]);
        if let Some(ff_loc) = tools_manager::ffmpeg_location_arg(&ffmpeg_path) {
            cmd.args(["--ffmpeg-location", &ff_loc]);
        }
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

        if let Err(err) = run_yt_dlp_stream(cmd, &progress) {
            progress.finish(false, &err);
            return Err(err);
        }
        logs.push("yt-dlp 音轨与封面下载完成".into());
        progress.push_log("yt-dlp 音轨与封面下载完成");

        let (parsed_title, parsed_duration, release_date) =
            parse_info_json_metadata(&job, "source");
        let title = parsed_title.unwrap_or_else(|| "Untitled".to_string());
        let duration_sec = parsed_duration.unwrap_or(0.0);

        let raw_audio = find_first_with_prefix(
            &job,
            "source",
            &["webm", "m4a", "opus", "mp3", "mp4", "mkv", "ogg", "wav"],
        )
        .ok_or_else(|| "未找到 yt-dlp 下载的原始音频文件".to_string())?;

        progress.update("transcode", 0, "正在使用 ffmpeg 转码 M4A 192kbps + loudnorm...");
        let final_audio = job.join("normalized.m4a");
        let mut ff = new_cmd(&ffmpeg_path);
        ff.args([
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
            "-progress",
            "pipe:1",
            "-nostats",
            &final_audio.to_string_lossy(),
        ]);

        if let Err(err) = run_ffmpeg_stream(ff, duration_sec, &progress, 0.0, 100.0, "转码进度") {
            progress.finish(false, &err);
            return Err(err);
        }
        progress.update("transcode", 100, "ffmpeg 转码完成");
        logs.push("ffmpeg 转码 M4A 192kbps + loudnorm + faststart 完成".into());
        progress.push_log("ffmpeg 转码 M4A 192kbps + loudnorm + faststart 完成");
        progress.finish(true, "本地采集与转码完成");

        let cover_path =
            find_first_with_prefix(&job, "source", &["jpg", "jpeg", "png", "webp"])
                .map(|p| p.to_string_lossy().to_string());

        Ok(LocalCrawlResult {
            title,
            duration_sec,
            release_date,
            audio_path: final_audio.to_string_lossy().to_string(),
            cover_path,
            source_url: url,
            logs,
        })
    })
    .await
    .map_err(|e| format!("后台采集线程异常: {e}"))?
}

#[tauri::command]
async fn slice_stream_tracks(
    app: AppHandle,
    state: State<'_, CrawlerProgressState>,
    yt_dlp_path: String,
    ffmpeg_path: String,
    proxy_url: Option<String>,
    cookies_path: Option<String>,
    url: String,
    segments: Vec<SliceSegmentInput>,
) -> Result<SliceBatchResult, String> {
    let progress = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        progress.reset("download", "正在下载歌回完整音轨...");
        let job = work_dir(&app, "slice")?;
        let mut logs = Vec::new();
        let out_tpl = job.join("stream.%(ext)s");

        let js_runtime = resolve_js_runtime_arg();
        let mut cmd = new_cmd(&yt_dlp_path);
        cmd.args([
            "-f",
            "bestaudio/best",
            "--newline",
            "--progress",
            "--js-runtimes",
            &js_runtime,
            "--write-info-json",
            "--write-thumbnail",
            "--convert-thumbnails",
            "jpg",
            "-o",
            &out_tpl.to_string_lossy(),
        ]);
        if let Some(ff_loc) = tools_manager::ffmpeg_location_arg(&ffmpeg_path) {
            cmd.args(["--ffmpeg-location", &ff_loc]);
        }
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

        if let Err(err) = run_yt_dlp_stream(cmd, &progress) {
            progress.finish(false, &err);
            return Err(err);
        }
        logs.push("歌回完整音轨下载完成，开始逐段切片转码...".into());
        progress.push_log("歌回完整音轨下载完成，开始逐段切片转码...");

        let raw_audio = find_first_with_prefix(
            &job,
            "stream",
            &["webm", "m4a", "opus", "mp3", "mp4", "mkv", "ogg", "wav"],
        )
        .ok_or_else(|| "未找到下载的歌回音轨文件".to_string())?;

        let (parsed_stream_title, _, release_date) = parse_info_json_metadata(&job, "stream");
        let stream_title = parsed_stream_title.unwrap_or_else(|| "HACHI 深夜歌回录播".to_string());

        let cover_path =
            find_first_with_prefix(&job, "stream", &["jpg", "jpeg", "png", "webp"])
                .map(|p| p.to_string_lossy().to_string());

        let total = segments.len().max(1) as f64;
        let mut items = Vec::new();
        for (idx, seg) in segments.iter().enumerate() {
            let out_file = job.join(format!("slice_{idx:03}.m4a"));
            let mut ff = new_cmd(&ffmpeg_path);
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
                "-progress",
                "pipe:1",
                "-nostats",
                &out_file.to_string_lossy(),
            ]);
            let duration_sec = seg
                .end_sec
                .map(|end| (end - seg.start_sec).max(0.0))
                .unwrap_or(0.0);
            let base_pct = (idx as f64 / total) * 100.0;
            let span_pct = 100.0 / total;
            let label = format!("切片 {}/{}「{}」", idx + 1, segments.len(), seg.title);

            if run_ffmpeg_stream(ff, duration_sec, &progress, base_pct, span_pct, &label).is_err() {
                logs.push(format!("切片「{}」失败，已跳过", seg.title));
                continue;
            }
            logs.push(format!("切片「{}」完成", seg.title));
            progress.push_log(format!("切片「{}」完成", seg.title));
            items.push(LocalSliceItemResult {
                title: seg.title.clone(),
                original_artist: seg.original_artist.clone(),
                duration_sec,
                audio_path: out_file.to_string_lossy().to_string(),
            });
        }

        progress.update("transcode", 100, "全部切片转码完成");
        progress.finish(true, "歌回批量切片转码完成");
        Ok(SliceBatchResult {
            stream_title,
            release_date,
            items,
            cover_path,
            logs,
        })
    })
    .await
    .map_err(|e| format!("后台切片线程异常: {e}"))?
}

#[tauri::command]
async fn read_local_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = fs::read(&path).map_err(|e| format!("读取本地文件失败: {e}"))?;
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| format!("读取本地文件线程异常: {e}"))?
}

#[derive(Serialize)]
struct SubtitleFileResult {
    lang: String,
    filename: String,
    content: String,
}

#[tauri::command]
async fn fetch_youtube_subtitles(
    app: AppHandle,
    yt_dlp_path: String,
    proxy_url: Option<String>,
    cookies_path: Option<String>,
    url: String,
) -> Result<Vec<SubtitleFileResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let job = work_dir(&app, "subs")?;
        let out_tpl = job.join("sub.%(ext)s");

        let js_runtime = resolve_js_runtime_arg();
        let mut cmd = new_cmd(&yt_dlp_path);
        cmd.args([
            "--skip-download",
            "--js-runtimes",
            &js_runtime,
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
    })
    .await
    .map_err(|e| format!("字幕拉取线程异常: {e}"))?
}

#[tauri::command]
async fn local_http_get(
    url: String,
    proxy_url: Option<String>,
    referer: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let allowed =
            url.starts_with("https://lrclib.net/") || url.starts_with("https://music.163.com/");
        if !allowed {
            return Err("本机直连仅允许访问 lrclib.net 与 music.163.com".into());
        }
        let mut cmd = new_cmd("curl.exe");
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
    })
    .await
    .map_err(|e| format!("本机请求线程异常: {e}"))?
}

#[tauri::command]
async fn detect_managed_tools(
    yt_dlp_path: Option<String>,
    ffmpeg_path: Option<String>,
) -> Result<ManagedToolsStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        detect_tools(yt_dlp_path.as_deref(), ffmpeg_path.as_deref())
    })
    .await
    .map_err(|e| format!("工具检测线程异常: {e}"))
}

#[tauri::command]
fn get_tool_install_progress(state: State<'_, ToolInstallState>) -> ToolInstallProgress {
    state.snapshot()
}

#[tauri::command]
async fn install_managed_tools(
    state: State<'_, ToolInstallState>,
    proxy_url: Option<String>,
    github_mirror: Option<String>,
    force_reinstall: Option<bool>,
) -> Result<ManagedToolsStatus, String> {
    let progress = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        install_missing_tools(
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
fn get_byok_lyrics_progress(state: State<'_, ByokProgressState>) -> ByokProgressSnapshot {
    state.snapshot()
}

#[tauri::command]
async fn byok_generate_lyrics(
    app: AppHandle,
    state: State<'_, ByokProgressState>,
    request: ByokAiRequest,
) -> Result<ByokAiResponse, String> {
    let progress = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        run_byok_lyrics_generation(&app, request, &progress)
    })
    .await
    .map_err(|e| format!("BYOK AI 生成线程异常: {e}"))?
}

pub fn run() {
    tauri::Builder::default()
        .manage(CrawlerProgressState::default())
        .manage(ToolInstallState::default())
        .manage(ByokProgressState::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            get_crawler_progress,
            check_local_tools,
            detect_managed_tools,
            get_tool_install_progress,
            install_managed_tools,
            crawl_single_track,
            slice_stream_tracks,
            read_local_file_bytes,
            fetch_youtube_subtitles,
            local_http_get,
            get_byok_lyrics_progress,
            byok_generate_lyrics
        ])
        .run(tauri::generate_context!())
        .expect("error while running Honey & Starlight Studio");
}
