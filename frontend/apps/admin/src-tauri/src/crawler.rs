use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub fn new_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

#[derive(Clone, Serialize, Default)]
pub struct CrawlerProgressSnapshot {
    pub active: bool,
    pub stage: String,
    pub percent: u8,
    pub detail: String,
    pub logs: Vec<String>,
}

#[derive(Clone, Default)]
pub struct CrawlerProgressState(pub Arc<Mutex<CrawlerProgressSnapshot>>);

impl CrawlerProgressState {
    pub fn reset(&self, stage: &str, detail: &str) {
        if let Ok(mut s) = self.0.lock() {
            s.active = true;
            s.stage = stage.to_string();
            s.percent = 0;
            s.detail = detail.to_string();
            s.logs.clear();
        }
    }

    pub fn update(&self, stage: &str, percent: u8, detail: impl Into<String>) {
        if let Ok(mut s) = self.0.lock() {
            s.stage = stage.to_string();
            s.percent = percent.min(100);
            s.detail = detail.into();
        }
    }

    pub fn push_log(&self, line: impl Into<String>) {
        if let Ok(mut s) = self.0.lock() {
            s.logs.push(line.into());
        }
    }

    pub fn finish(&self, ok: bool, detail: impl Into<String>) {
        if let Ok(mut s) = self.0.lock() {
            s.active = false;
            s.stage = if ok { "done".into() } else { "error".into() };
            if ok {
                s.percent = 100;
            }
            s.detail = detail.into();
        }
    }

    pub fn snapshot(&self) -> CrawlerProgressSnapshot {
        self.0
            .lock()
            .map(|s| s.clone())
            .unwrap_or_default()
    }
}

#[derive(Serialize)]
pub struct LocalCrawlResult {
    pub title: String,
    pub duration_sec: f64,
    pub release_date: Option<String>,
    pub audio_path: String,
    pub cover_path: Option<String>,
    pub source_url: String,
    pub logs: Vec<String>,
}

#[derive(Deserialize)]
pub struct SliceSegmentInput {
    pub start_sec: f64,
    pub end_sec: Option<f64>,
    pub title: String,
    pub original_artist: String,
}

#[derive(Serialize)]
pub struct LocalSliceItemResult {
    pub title: String,
    pub original_artist: String,
    pub duration_sec: f64,
    pub audio_path: String,
}

#[derive(Serialize)]
pub struct SliceBatchResult {
    pub stream_title: String,
    pub release_date: Option<String>,
    pub items: Vec<LocalSliceItemResult>,
    pub cover_path: Option<String>,
    pub logs: Vec<String>,
}

pub fn normalize_yt_date(raw: Option<&str>) -> Option<String> {
    let s = raw?.trim();
    if s.len() == 8 && s.chars().all(|c| c.is_ascii_digit()) {
        return Some(format!("{}-{}-{}", &s[0..4], &s[4..6], &s[6..8]));
    }
    if s.len() == 10 && &s[4..5] == "-" && &s[7..8] == "-" {
        return Some(s.to_string());
    }
    None
}

pub fn parse_info_json_metadata(dir: &PathBuf, prefix: &str) -> (Option<String>, Option<f64>, Option<String>) {
    let Some(info_path) = find_first_with_prefix(dir, prefix, &["json"]) else {
        return (None, None, None);
    };
    let Ok(raw) = fs::read_to_string(info_path) else {
        return (None, None, None);
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return (None, None, None);
    };
    let title = val
        .get("title")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let duration = val.get("duration").and_then(|v| v.as_f64());
    let release_date = normalize_yt_date(val.get("release_date").and_then(|v| v.as_str()))
        .or_else(|| normalize_yt_date(val.get("upload_date").and_then(|v| v.as_str())));
    (title, duration, release_date)
}

pub fn work_dir(app: &AppHandle, prefix: &str) -> Result<PathBuf, String> {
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

pub fn find_first_with_prefix(dir: &PathBuf, prefix: &str, exts: &[&str]) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
            if name.starts_with(prefix) {
                if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                    if exts.iter().any(|c| c.eq_ignore_ascii_case(ext)) {
                        return Some(p);
                    }
                }
            }
        }
    }
    None
}

fn parse_yt_dlp_percent(line: &str) -> Option<(u8, String)> {
    if !line.contains("[download]") {
        return None;
    }
    let pct_idx = line.find('%')?;
    let prefix = &line[..pct_idx];
    let num_str = prefix.split_whitespace().last()?;
    let pct = num_str.parse::<f64>().ok()?;
    let detail = line.trim_start_matches("[download]").trim().to_string();
    Some((pct.clamp(0.0, 100.0).round() as u8, detail))
}

fn format_clock(sec: f64) -> String {
    let total = sec.max(0.0).round() as u64;
    let m = total / 60;
    let s = total % 60;
    format!("{m:02}:{s:02}")
}

fn read_lossy_lines<R: std::io::Read>(reader: R, mut on_line: impl FnMut(String)) {
    let mut br = BufReader::new(reader);
    let mut raw = Vec::new();
    loop {
        raw.clear();
        match br.read_until(b'\n', &mut raw) {
            Ok(0) => break,
            Ok(_) => {
                while matches!(raw.last(), Some(b'\n' | b'\r')) {
                    raw.pop();
                }
                let line = String::from_utf8_lossy(&raw).into_owned();
                on_line(line);
            }
            Err(_) => break,
        }
    }
}

fn summarize_yt_dlp_error(stderr_text: &str) -> String {
    let error_lines: Vec<&str> = stderr_text
        .lines()
        .map(str::trim)
        .filter(|l| l.starts_with("ERROR:"))
        .collect();
    let core = if !error_lines.is_empty() {
        error_lines.join(" | ")
    } else {
        stderr_text.trim().to_string()
    };
    let lower = core.to_lowercase();
    if lower.contains("sign in to confirm") || lower.contains("not a bot") {
        format!(
            "yt-dlp 下载失败: {core}（提示：YouTube 对当前代理节点触发了登录校验，请切换代理节点或在上方配置浏览器导出的 cookies.txt 后重试）"
        )
    } else {
        format!("yt-dlp 下载失败: {core}")
    }
}

pub fn run_yt_dlp_stream(mut cmd: Command, progress: &CrawlerProgressState) -> Result<(), String> {
    cmd.env("PYTHONIOENCODING", "utf-8")
        .env("PYTHONUTF8", "1")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("启动 yt-dlp 失败: {e}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let err_handle = std::thread::spawn(move || {
        let mut buf = String::new();
        if let Some(err) = stderr {
            read_lossy_lines(err, |line| {
                if buf.len() < 8000 {
                    if !buf.is_empty() {
                        buf.push('\n');
                    }
                    buf.push_str(&line);
                }
            });
        }
        buf
    });

    if let Some(out) = stdout {
        read_lossy_lines(out, |line| {
            if let Some((pct, detail)) = parse_yt_dlp_percent(&line) {
                progress.update("download", pct, detail);
            }
        });
    }

    let status = child.wait().map_err(|e| format!("等待 yt-dlp 失败: {e}"))?;
    let stderr_text = err_handle.join().unwrap_or_default();
    if !status.success() {
        return Err(summarize_yt_dlp_error(&stderr_text));
    }
    progress.update("download", 100, "音轨与封面下载完成");
    Ok(())
}

pub fn run_ffmpeg_stream(
    mut cmd: Command,
    duration_sec: f64,
    progress: &CrawlerProgressState,
    base_pct: f64,
    span_pct: f64,
    label_prefix: &str,
) -> Result<(), String> {
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("启动 ffmpeg 转码失败: {e}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let err_handle = std::thread::spawn(move || {
        let mut buf = String::new();
        if let Some(err) = stderr {
            read_lossy_lines(err, |line| {
                if buf.len() < 4000 {
                    if !buf.is_empty() {
                        buf.push('\n');
                    }
                    buf.push_str(&line);
                }
            });
        }
        buf
    });

    if let Some(out) = stdout {
        read_lossy_lines(out, |line| {
            if let Some(us_str) = line.strip_prefix("out_time_us=") {
                if let Ok(us) = us_str.trim().parse::<f64>() {
                    let cur_sec = (us / 1_000_000.0).max(0.0);
                    let ratio = if duration_sec > 0.5 {
                        (cur_sec / duration_sec).clamp(0.0, 0.99)
                    } else {
                        0.5
                    };
                    let pct = (base_pct + ratio * span_pct).clamp(0.0, 99.0).round() as u8;
                    let detail = if duration_sec > 0.5 {
                        format!(
                            "{label_prefix} {} / {}",
                            format_clock(cur_sec),
                            format_clock(duration_sec)
                        )
                    } else {
                        format!("{label_prefix} {}", format_clock(cur_sec))
                    };
                    progress.update("transcode", pct, detail);
                }
            }
        });
    }

    let status = child.wait().map_err(|e| format!("等待 ffmpeg 失败: {e}"))?;
    let stderr_text = err_handle.join().unwrap_or_default();
    if !status.success() {
        return Err(format!("ffmpeg 转码失败: {}", stderr_text.trim()));
    }
    Ok(())
}
