use crate::local_library::{
    generate_local_id, library_root, load_hybrid_from, load_tracks_from, now_iso_approx,
    register_copied_audio, save_hybrid_to, save_tracks_to, LocalPlaylist, LocalTrackRecord,
};
use crate::storage::{ensure_and_allow_storage_dirs, new_hidden_cmd};
use crate::tools_manager::{build_js_runtime_arg, detect_tools, ffmpeg_location_arg};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
pub struct LocalSliceProgressSnapshot {
    pub active: bool,
    pub stage: String,
    pub percent: u8,
    pub detail: String,
    pub logs: Vec<String>,
    pub error: Option<String>,
}

impl Default for LocalSliceProgressSnapshot {
    fn default() -> Self {
        Self {
            active: false,
            stage: "idle".into(),
            percent: 0,
            detail: String::new(),
            logs: Vec::new(),
            error: None,
        }
    }
}

#[derive(Clone, Default)]
pub struct LocalSliceProgressState(Arc<Mutex<LocalSliceProgressSnapshot>>);

impl LocalSliceProgressState {
    pub fn snapshot(&self) -> LocalSliceProgressSnapshot {
        self.0.lock().map(|g| g.clone()).unwrap_or_default()
    }
    pub fn reset(&self, stage: &str, detail: &str) {
        if let Ok(mut g) = self.0.lock() {
            *g = LocalSliceProgressSnapshot {
                active: true,
                stage: stage.into(),
                percent: 0,
                detail: detail.into(),
                logs: vec![detail.into()],
                error: None,
            };
        }
    }
    pub fn update(&self, stage: &str, percent: u8, detail: &str) {
        if let Ok(mut g) = self.0.lock() {
            g.stage = stage.into();
            g.percent = percent.min(100);
            g.detail = detail.into();
        }
    }
    pub fn push_log(&self, line: impl Into<String>) {
        if let Ok(mut g) = self.0.lock() {
            g.logs.push(line.into());
            if g.logs.len() > 80 {
                let drop_n = g.logs.len() - 80;
                g.logs.drain(0..drop_n);
            }
        }
    }
    pub fn finish(&self, ok: bool, detail: &str) {
        if let Ok(mut g) = self.0.lock() {
            g.active = false;
            g.stage = if ok { "done".into() } else { "error".into() };
            if ok {
                g.percent = 100;
            }
            g.detail = detail.into();
            g.error = if ok { None } else { Some(detail.into()) };
            g.logs.push(detail.into());
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct LocalSliceSegmentInput {
    pub start_sec: f64,
    pub end_sec: Option<f64>,
    pub title: String,
    pub original_artist: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct LocalSliceBatchResult {
    pub stream_title: String,
    pub tracks: Vec<LocalTrackRecord>,
    pub created_playlist_id: Option<String>,
    pub logs: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct LocalSingleCrawlResult {
    pub track: LocalTrackRecord,
    pub logs: Vec<String>,
}

fn read_lossy_lines<R: std::io::Read>(reader: R) -> Vec<String> {
    let mut buf_reader = BufReader::new(reader);
    let mut raw = Vec::new();
    let mut out = Vec::new();
    loop {
        raw.clear();
        let n = buf_reader.read_until(b'\n', &mut raw).unwrap_or(0);
        if n == 0 {
            break;
        }
        let line = String::from_utf8_lossy(&raw)
            .trim_end_matches(&['\r', '\n'][..])
            .trim()
            .to_string();
        if !line.is_empty() {
            out.push(line);
        }
    }
    out
}

fn parse_yt_percent(line: &str) -> Option<u8> {
    if !line.contains("[download]") || !line.contains('%') {
        return None;
    }
    for token in line.split_whitespace() {
        if let Some(num) = token.strip_suffix('%') {
            if let Ok(v) = num.parse::<f64>() {
                if (0.0..=100.0).contains(&v) {
                    return Some(v.round() as u8);
                }
            }
        }
    }
    None
}

fn run_yt_dlp_lossy(
    mut cmd: Command,
    state: &LocalSliceProgressState,
    download_label: &str,
) -> Result<(), String> {
    cmd.env("PYTHONIOENCODING", "utf-8");
    cmd.env("PYTHONUTF8", "1");
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("启动 yt-dlp 失败: {e}"))?;
    let stderr = child.stderr.take();
    let stderr_handle = std::thread::spawn(move || stderr.map(read_lossy_lines).unwrap_or_default());

    if let Some(stdout) = child.stdout.take() {
        let mut reader = BufReader::new(stdout);
        let mut raw = Vec::new();
        loop {
            raw.clear();
            let n = reader.read_until(b'\n', &mut raw).unwrap_or(0);
            if n == 0 {
                break;
            }
            let text = String::from_utf8_lossy(&raw).trim().to_string();
            if let Some(pct) = parse_yt_percent(&text) {
                state.update("download", pct, &format!("正在下载{download_label} ({pct}%)..."));
            }
        }
    }
    let status = child.wait().map_err(|e| format!("等待 yt-dlp 失败: {e}"))?;
    let err_lines = stderr_handle.join().unwrap_or_default();
    if !status.success() {
        let primary: Vec<String> = err_lines
            .iter()
            .filter(|l| l.starts_with("ERROR:") || l.contains("ERROR:"))
            .cloned()
            .collect();
        let detail = if !primary.is_empty() {
            primary.join(" | ")
        } else {
            err_lines.into_iter().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" | ")
        };
        let lower = detail.to_ascii_lowercase();
        let hint = if lower.contains("sign in to confirm") || lower.contains("not a bot") {
            "（YouTube 对当前出口 IP 触发临时校验：请切换代理节点或在上方配置浏览器导出的 cookies.txt）"
        } else {
            ""
        };
        return Err(format!("yt-dlp 下载失败: {detail}{hint}"));
    }
    Ok(())
}

fn find_first_with_prefix(dir: &Path, prefix: &str, exts: &[&str]) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
        if name.starts_with(prefix) && exts.iter().any(|e| e.eq_ignore_ascii_case(ext)) {
            return Some(p);
        }
    }
    None
}

pub fn slice_stream_to_local_library(
    app: &AppHandle,
    progress: &LocalSliceProgressState,
    url: String,
    proxy_url: Option<String>,
    cookies_path: Option<String>,
    quality_mode: String,
    auto_create_playlist: bool,
    playlist_name_override: Option<String>,
    segments: Vec<LocalSliceSegmentInput>,
) -> Result<LocalSliceBatchResult, String> {
    let storage = ensure_and_allow_storage_dirs(app)?;
    let root = library_root(app)?;
    let tools_dir = PathBuf::from(&storage.tools_dir);
    let tools = detect_tools(&tools_dir, None, None);
    if !tools.yt_dlp_ok || !tools.ffmpeg_ok {
        return Err("请先在上方点击「一键检测并安装采集依赖」，确保 yt-dlp 与 ffmpeg 就绪".into());
    }

    progress.reset("download", "正在下载歌回完整音轨与封面...");
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let job = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法获取临时目录: {e}"))?
        .join("local_slice_jobs")
        .join(format!("job_{ts}"));
    fs::create_dir_all(&job).map_err(|e| format!("创建切片工作目录失败: {e}"))?;

    let mut logs = Vec::new();
    let out_tpl = job.join("stream.%(ext)s");
    let mut cmd = new_hidden_cmd(&tools.yt_dlp_path);
    cmd.args([
        "-f",
        "bestaudio/best",
        "--newline",
        "--progress",
        "--write-info-json",
        "--write-thumbnail",
        "--convert-thumbnails",
        "jpg",
        "-o",
        &out_tpl.to_string_lossy(),
    ]);
    if let Some(ff_loc) = ffmpeg_location_arg(&tools.ffmpeg_path) {
        cmd.args(["--ffmpeg-location", &ff_loc]);
    }
    if let Some(js_arg) = build_js_runtime_arg(&tools) {
        cmd.args(["--js-runtimes", &js_arg]);
    }
    if let Some(ref p) = proxy_url {
        if !p.trim().is_empty() {
            cmd.args(["--proxy", p.trim()]);
        }
    }
    if let Some(ref c) = cookies_path {
        if !c.trim().is_empty() {
            cmd.args(["--cookies", c.trim()]);
        }
    }
    cmd.arg(&url);

    if let Err(err) = run_yt_dlp_lossy(cmd, progress, "歌回音轨") {
        let _ = fs::remove_dir_all(&job);
        progress.finish(false, &err);
        return Err(err);
    }

    let raw_audio = find_first_with_prefix(
        &job,
        "stream",
        &["webm", "m4a", "opus", "mp3", "mp4", "mkv", "ogg", "wav"],
    )
    .ok_or_else(|| "未找到下载的歌回音轨文件".to_string())?;
    let raw_ext = raw_audio
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("m4a")
        .to_ascii_lowercase();

    let stream_title = fs::read_to_string(job.join("stream.info.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("title").and_then(|t| t.as_str()).map(String::from))
        .unwrap_or_else(|| "HACHI 深夜歌回切片".into());

    let raw_cover = find_first_with_prefix(&job, "stream", &["jpg", "jpeg", "png", "webp"]);
    let keep_original = quality_mode.eq_ignore_ascii_case("original");
    let mode_label = if keep_original { "保留原音质无损直切" } else { "标准 192k M4A + 响度均衡" };
    logs.push(format!("音轨下载完成，开始按「{mode_label}」切片入本机曲库..."));
    progress.push_log(format!("开始按「{mode_label}」逐段切片..."));

    let mut existing = load_tracks_from(&root);
    let mut created_tracks = Vec::new();
    let total = segments.len().max(1);

    for (idx, seg) in segments.iter().enumerate() {
        let local_id = generate_local_id("cut");
        let out_ext = if keep_original {
            match raw_ext.as_str() {
                "m4a" | "mp4" => "m4a",
                "opus" | "webm" => "opus",
                "ogg" => "ogg",
                "mp3" => "mp3",
                _ => "m4a",
            }
        } else {
            "m4a"
        };
        let out_audio = root.join("audio").join(format!("{local_id}.{out_ext}"));
        let pct = ((idx as f64 / total as f64) * 100.0).round() as u8;
        progress.update(
            "slice",
            pct,
            &format!("切片 {}/{}「{}」", idx + 1, total, seg.title),
        );

        let mut ff = new_hidden_cmd(&tools.ffmpeg_path);
        ff.args(["-y", "-ss", &seg.start_sec.to_string()]);
        if let Some(end) = seg.end_sec {
            ff.args(["-to", &end.to_string()]);
        }
        ff.args(["-i", &raw_audio.to_string_lossy(), "-vn"]);
        if keep_original {
            if out_ext == "opus" {
                ff.args(["-c:a", "copy"]);
            } else if out_ext == "m4a" {
                ff.args(["-c:a", "copy", "-movflags", "+faststart"]);
            } else {
                ff.args(["-c:a", "copy"]);
            }
        } else {
            ff.args([
                "-af",
                "loudnorm=I=-14:TP=-1.5:LRA=11",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
            ]);
        }
        ff.arg(&out_audio);

        let out = ff.output();
        let ok = out.as_ref().map(|o| o.status.success()).unwrap_or(false);
        if !ok {
            let err_msg = format!("切片「{}」失败，已跳过", seg.title);
            logs.push(err_msg.clone());
            progress.push_log(err_msg);
            let _ = fs::remove_file(&out_audio);
            continue;
        }

        let cover_dest_opt = raw_cover.as_ref().and_then(|src_cover| {
            let dest = root.join("covers").join(format!("{local_id}.jpg"));
            fs::copy(src_cover, &dest)
                .ok()
                .map(|_| dest.to_string_lossy().to_string())
        });

        let rec = register_copied_audio(
            &root,
            &tools_dir,
            local_id,
            out_audio,
            &format!("{}.{out_ext}", seg.title),
            Some(seg.title.clone()),
            Some("HACHI".into()),
            seg.original_artist.clone(),
            Some(stream_title.clone()),
            cover_dest_opt,
            Some(url.clone()),
        )?;
        created_tracks.push(rec.clone());
        existing.insert(0, rec);
        let ok_msg = format!("已入库本机切片「{}」", seg.title);
        logs.push(ok_msg.clone());
        progress.push_log(ok_msg);
    }

    save_tracks_to(&root, &existing)?;

    let mut created_playlist_id = None;
    if auto_create_playlist && !created_tracks.is_empty() {
        let pl_name = playlist_name_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| stream_title.clone());
        let pl_id = format!("localpl:{}", generate_local_id("pl"));
        let now = now_iso_approx();
        let mut hybrid = load_hybrid_from(&root);
        hybrid.local_playlists.insert(
            0,
            LocalPlaylist {
                id: pl_id.clone(),
                name: pl_name.clone(),
                description: format!("本机歌回切片合集（{} 首）", created_tracks.len()),
                track_ids: created_tracks.iter().map(|t| format!("local:{}", t.id)).collect(),
                created_at: now.clone(),
                updated_at: now,
            },
        );
        save_hybrid_to(&root, &hybrid)?;
        created_playlist_id = Some(pl_id);
        logs.push(format!("已自动创建本机歌单「{pl_name}」"));
    }

    let _ = fs::remove_dir_all(&job);
    progress.finish(true, &format!("本地切片完成，共入库 {} 首曲目", created_tracks.len()));

    Ok(LocalSliceBatchResult {
        stream_title,
        tracks: created_tracks,
        created_playlist_id,
        logs,
    })
}

pub fn crawl_single_to_local_library(
    app: &AppHandle,
    progress: &LocalSliceProgressState,
    url: String,
    proxy_url: Option<String>,
    cookies_path: Option<String>,
    quality_mode: String,
    title_override: Option<String>,
    artist_override: Option<String>,
    original_artist_override: Option<String>,
    album_override: Option<String>,
) -> Result<LocalSingleCrawlResult, String> {
    let storage = ensure_and_allow_storage_dirs(app)?;
    let root = library_root(app)?;
    let tools_dir = PathBuf::from(&storage.tools_dir);
    let tools = detect_tools(&tools_dir, None, None);
    if !tools.yt_dlp_ok || !tools.ffmpeg_ok {
        return Err("请先在上方点击「一键自动安装缺失依赖」，确保 yt-dlp 与 ffmpeg 就绪".into());
    }

    progress.reset("download", "正在下载单曲音轨与封面...");
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let job = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法获取临时目录: {e}"))?
        .join("local_single_jobs")
        .join(format!("job_{ts}"));
    fs::create_dir_all(&job).map_err(|e| format!("创建单曲采集工作目录失败: {e}"))?;

    let mut logs = Vec::new();
    let out_tpl = job.join("single.%(ext)s");
    let mut cmd = new_hidden_cmd(&tools.yt_dlp_path);
    cmd.args([
        "-f",
        "bestaudio/best",
        "--newline",
        "--progress",
        "--write-info-json",
        "--write-thumbnail",
        "--convert-thumbnails",
        "jpg",
        "-o",
        &out_tpl.to_string_lossy(),
    ]);
    if let Some(ff_loc) = ffmpeg_location_arg(&tools.ffmpeg_path) {
        cmd.args(["--ffmpeg-location", &ff_loc]);
    }
    if let Some(js_arg) = build_js_runtime_arg(&tools) {
        cmd.args(["--js-runtimes", &js_arg]);
    }
    if let Some(ref p) = proxy_url {
        if !p.trim().is_empty() {
            cmd.args(["--proxy", p.trim()]);
        }
    }
    if let Some(ref c) = cookies_path {
        if !c.trim().is_empty() {
            cmd.args(["--cookies", c.trim()]);
        }
    }
    cmd.arg(&url);

    if let Err(err) = run_yt_dlp_lossy(cmd, progress, "单曲音轨") {
        let _ = fs::remove_dir_all(&job);
        progress.finish(false, &err);
        return Err(err);
    }

    let raw_audio = find_first_with_prefix(
        &job,
        "single",
        &["webm", "m4a", "opus", "mp3", "mp4", "mkv", "ogg", "wav"],
    )
    .ok_or_else(|| "未找到下载的单曲音频文件".to_string())?;
    let raw_ext = raw_audio
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("m4a")
        .to_ascii_lowercase();

    let info_json = fs::read_to_string(job.join("single.info.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());
    let video_title = info_json
        .as_ref()
        .and_then(|v| v.get("title").and_then(|t| t.as_str()).map(String::from))
        .unwrap_or_else(|| "未命名单曲".into());
    let video_artist = info_json
        .as_ref()
        .and_then(|v| {
            v.get("artist")
                .or_else(|| v.get("uploader"))
                .or_else(|| v.get("channel"))
                .and_then(|t| t.as_str())
                .map(String::from)
        })
        .unwrap_or_else(|| "HACHI".into());

    let local_id = generate_local_id("sgl");
    let keep_original = quality_mode.eq_ignore_ascii_case("original");
    let out_ext = if keep_original {
        match raw_ext.as_str() {
            "m4a" | "mp4" => "m4a",
            "opus" | "webm" => "opus",
            "ogg" => "ogg",
            "mp3" => "mp3",
            _ => "m4a",
        }
    } else {
        "m4a"
    };
    let out_audio = root.join("audio").join(format!("{local_id}.{out_ext}"));

    let mode_label = if keep_original {
        "保留原音质无损封装"
    } else {
        "标准 192k M4A + 响度均衡"
    };
    logs.push(format!("音轨与封面下载完成，正在按「{mode_label}」写入本机曲库..."));
    progress.update("transcode", 50, &format!("正在处理音频（{mode_label}）..."));

    let mut ff = new_hidden_cmd(&tools.ffmpeg_path);
    ff.args(["-y", "-i", &raw_audio.to_string_lossy(), "-vn"]);
    if keep_original {
        if out_ext == "m4a" {
            ff.args(["-c:a", "copy", "-movflags", "+faststart"]);
        } else {
            ff.args(["-c:a", "copy"]);
        }
    } else {
        ff.args([
            "-af",
            "loudnorm=I=-14:TP=-1.5:LRA=11",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
        ]);
    }
    ff.arg(&out_audio);

    let ff_out = ff
        .output()
        .map_err(|e| format!("启动 ffmpeg 处理单曲失败: {e}"))?;
    if !ff_out.status.success() {
        let _ = fs::remove_file(&out_audio);
        let _ = fs::remove_dir_all(&job);
        let err = format!(
            "ffmpeg 处理音频失败: {}",
            String::from_utf8_lossy(&ff_out.stderr).lines().last().unwrap_or("未知错误")
        );
        progress.finish(false, &err);
        return Err(err);
    }

    let raw_cover = find_first_with_prefix(&job, "single", &["jpg", "jpeg", "png", "webp"]);
    let cover_dest_opt = raw_cover.as_ref().and_then(|src_cover| {
        let dest = root.join("covers").join(format!("{local_id}.jpg"));
        fs::copy(src_cover, &dest)
            .ok()
            .map(|_| dest.to_string_lossy().to_string())
    });

    let final_title = title_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(video_title);
    let final_artist = artist_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(video_artist);

    let rec = register_copied_audio(
        &root,
        &tools_dir,
        local_id,
        out_audio,
        &format!("{final_title}.{out_ext}"),
        Some(final_title.clone()),
        Some(final_artist),
        original_artist_override,
        album_override,
        cover_dest_opt,
        Some(url),
    )?;

    let mut existing = load_tracks_from(&root);
    existing.insert(0, rec.clone());
    save_tracks_to(&root, &existing)?;

    let _ = fs::remove_dir_all(&job);
    let done_msg = format!("单曲「{}」已成功入库本机曲库", rec.title);
    logs.push(done_msg.clone());
    progress.finish(true, &done_msg);

    Ok(LocalSingleCrawlResult { track: rec, logs })
}

pub fn local_http_get_blocking(
    url: String,
    proxy_url: Option<String>,
    referer: Option<String>,
) -> Result<String, String> {
    let allowed = url.starts_with("https://lrclib.net/") || url.starts_with("https://music.163.com/");
    if !allowed {
        return Err("本机直连仅允许访问 lrclib.net 与 music.163.com".into());
    }
    let mut cmd = new_hidden_cmd("curl.exe");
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
    if let Some(ref p) = proxy_url {
        if !p.trim().is_empty() {
            cmd.args(["-x", p.trim()]);
        }
    }
    cmd.arg(&url);

    let out = cmd.output().map_err(|e| format!("本机 curl 请求启动失败: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "本机直连请求失败: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}
