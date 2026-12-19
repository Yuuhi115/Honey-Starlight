use crate::crawler::new_cmd;
use serde::Serialize;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};

const URL_YT_DLP: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
const URL_FFMPEG: &str =
    "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip";
const URL_DENO: &str =
    "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip";

#[derive(Debug, Clone, Serialize)]
pub struct ManagedToolsStatus {
    pub tools_dir: String,
    pub yt_dlp_ok: bool,
    pub yt_dlp_path: String,
    pub yt_dlp_version: String,
    pub ffmpeg_ok: bool,
    pub ffmpeg_path: String,
    pub ffmpeg_version: String,
    pub ffprobe_ok: bool,
    pub ffprobe_path: String,
    pub js_runtime_ok: bool,
    pub js_runtime_kind: String,
    pub js_runtime_path: String,
    pub js_runtime_version: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ToolInstallProgress {
    pub active: bool,
    pub stage: String,
    pub percent: u8,
    pub detail: String,
    pub logs: Vec<String>,
    pub error: Option<String>,
}

impl Default for ToolInstallProgress {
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
pub struct ToolInstallState(Arc<Mutex<ToolInstallProgress>>);

impl ToolInstallState {
    pub fn snapshot(&self) -> ToolInstallProgress {
        self.0.lock().map(|g| g.clone()).unwrap_or_default()
    }
    pub fn reset(&self, stage: &str, detail: &str) {
        if let Ok(mut g) = self.0.lock() {
            *g = ToolInstallProgress {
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

pub fn shared_tools_dir() -> PathBuf {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let base = PathBuf::from(&local_app_data);
        let player_cfg = base
            .join("com.honeystarlight.player")
            .join("storage_paths.json");
        if let Ok(raw) = fs::read_to_string(player_cfg) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(custom) = val
                    .get("tools_dir")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    return PathBuf::from(custom);
                }
            }
        }
        return base.join("Honey & Starlight").join("tools");
    }
    std::env::temp_dir().join("honey-starlight-tools")
}

fn check_version(program: &str, arg: &str) -> (bool, String) {
    match new_cmd(program).arg(arg).output() {
        Ok(o) if o.status.success() => (
            true,
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .next()
                .unwrap_or("ok")
                .trim()
                .to_string(),
        ),
        Ok(o) => (false, String::from_utf8_lossy(&o.stderr).trim().to_string()),
        Err(e) => (false, e.to_string()),
    }
}

fn resolve_executable_path(cmd: &str) -> String {
    let trimmed = cmd.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let p = Path::new(trimmed);
    if p.is_absolute() || p.components().count() > 1 {
        return trimmed.to_string();
    }
    if let Some(path_var) = std::env::var_os("PATH") {
        let exts: &[&str] = if p.extension().is_some() {
            &[""]
        } else {
            &[".exe", ".cmd", ".bat", ""]
        };
        for dir in std::env::split_paths(&path_var) {
            for ext in exts {
                let candidate = dir.join(format!("{trimmed}{ext}"));
                if candidate.is_file() {
                    return candidate.to_string_lossy().to_string();
                }
            }
        }
    }
    trimmed.to_string()
}

pub fn ffmpeg_location_arg(ffmpeg_path: &str) -> Option<String> {
    let trimmed = ffmpeg_path.trim();
    if trimmed.is_empty() {
        return None;
    }
    let resolved = resolve_executable_path(trimmed);
    let p = Path::new(&resolved);
    if (p.is_absolute() || p.components().count() > 1) && p.exists() {
        return Some(resolved);
    }
    None
}

fn first_working(candidates: &[String], arg: &str) -> (bool, String, String) {
    for c in candidates {
        let trimmed = c.trim();
        if trimmed.is_empty() {
            continue;
        }
        let (ok, ver) = check_version(trimmed, arg);
        if ok {
            return (true, resolve_executable_path(trimmed), ver);
        }
    }
    (false, candidates.first().cloned().unwrap_or_default(), String::new())
}

pub fn detect_tools(
    override_yt_dlp: Option<&str>,
    override_ffmpeg: Option<&str>,
) -> ManagedToolsStatus {
    let tools_dir = shared_tools_dir();
    let mut yt_cands = Vec::new();
    if let Some(p) = override_yt_dlp.filter(|s| !s.trim().is_empty()) {
        yt_cands.push(p.trim().to_string());
    }
    let managed_yt = tools_dir.join("yt-dlp.exe");
    if managed_yt.exists() {
        yt_cands.push(managed_yt.to_string_lossy().to_string());
    }
    yt_cands.push("yt-dlp".into());
    let (yt_dlp_ok, yt_dlp_path, yt_dlp_version) = first_working(&yt_cands, "--version");

    let mut ff_cands = Vec::new();
    if let Some(p) = override_ffmpeg.filter(|s| !s.trim().is_empty()) {
        ff_cands.push(p.trim().to_string());
    }
    let managed_ff = tools_dir.join("ffmpeg.exe");
    if managed_ff.exists() {
        ff_cands.push(managed_ff.to_string_lossy().to_string());
    }
    ff_cands.push("ffmpeg".into());
    let (ffmpeg_ok, ffmpeg_path, ffmpeg_version) = first_working(&ff_cands, "-version");

    let mut fp_cands = Vec::new();
    let managed_fp = tools_dir.join("ffprobe.exe");
    if managed_fp.exists() {
        fp_cands.push(managed_fp.to_string_lossy().to_string());
    }
    fp_cands.push("ffprobe".into());
    let (ffprobe_ok, ffprobe_path, _) = first_working(&fp_cands, "-version");

    let (node_ok, node_ver) = check_version("node", "--version");
    let managed_deno = tools_dir.join("deno.exe");
    let (js_runtime_ok, js_runtime_kind, js_runtime_path, js_runtime_version) = if node_ok {
        (true, "node".into(), "node".into(), node_ver)
    } else {
        let mut deno_cands = Vec::new();
        if managed_deno.exists() {
            deno_cands.push(managed_deno.to_string_lossy().to_string());
        }
        deno_cands.push("deno".into());
        let (deno_ok, deno_path, deno_ver) = first_working(&deno_cands, "--version");
        if deno_ok {
            (true, "deno".into(), deno_path, deno_ver)
        } else {
            (false, "none".into(), String::new(), String::new())
        }
    };

    ManagedToolsStatus {
        tools_dir: tools_dir.to_string_lossy().to_string(),
        yt_dlp_ok,
        yt_dlp_path: if yt_dlp_ok {
            yt_dlp_path
        } else {
            managed_yt.to_string_lossy().to_string()
        },
        yt_dlp_version,
        ffmpeg_ok,
        ffmpeg_path: if ffmpeg_ok {
            ffmpeg_path
        } else {
            managed_ff.to_string_lossy().to_string()
        },
        ffmpeg_version,
        ffprobe_ok,
        ffprobe_path: if ffprobe_ok {
            ffprobe_path
        } else {
            managed_fp.to_string_lossy().to_string()
        },
        js_runtime_ok,
        js_runtime_kind,
        js_runtime_path,
        js_runtime_version,
    }
}

pub fn resolve_js_runtime_arg() -> String {
    let status = detect_tools(None, None);
    match status.js_runtime_kind.as_str() {
        "deno" if !status.js_runtime_path.is_empty() && status.js_runtime_path != "deno" => {
            format!("deno:{}", status.js_runtime_path)
        }
        "deno" => "deno".into(),
        _ => "node".into(),
    }
}

fn apply_github_mirror(url: &str, mirror_prefix: Option<&str>) -> String {
    let Some(raw) = mirror_prefix.map(str::trim).filter(|s| !s.is_empty()) else {
        return url.to_string();
    };
    let normalized = if raw.ends_with('/') {
        raw.to_string()
    } else {
        format!("{raw}/")
    };
    format!("{normalized}{url}")
}

fn parse_curl_percent(chunk: &str) -> Option<u8> {
    for token in chunk.split_whitespace() {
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

fn download_with_curl(
    url: &str,
    dest: &Path,
    proxy_url: Option<&str>,
    state: &ToolInstallState,
    stage: &str,
    label: &str,
) -> Result<(), String> {
    let mut cmd = new_cmd("curl.exe");
    cmd.args(["-fL", "--retry", "2", "--connect-timeout", "20", "-#", "-o"]);
    cmd.arg(dest);
    if let Some(proxy) = proxy_url.map(str::trim).filter(|s| !s.is_empty()) {
        cmd.args(["-x", proxy]);
    }
    cmd.arg(url);
    cmd.stdout(Stdio::null());
    cmd.stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("无法启动 Windows curl.exe 下载 {label}: {e}"))?;
    let mut err_lines = Vec::new();
    if let Some(stderr) = child.stderr.take() {
        let mut reader = BufReader::new(stderr);
        let mut raw = Vec::new();
        loop {
            raw.clear();
            let n = reader.read_until(b'\r', &mut raw).unwrap_or(0);
            if n == 0 {
                break;
            }
            let text = String::from_utf8_lossy(&raw).trim().to_string();
            if let Some(pct) = parse_curl_percent(&text) {
                state.update(stage, pct, &format!("{label} 下载中 {pct}%..."));
            } else if !text.is_empty() && !text.starts_with('#') {
                err_lines.push(text);
            }
        }
    }
    let status = child.wait().map_err(|e| format!("等待下载进程失败: {e}"))?;
    if !status.success() {
        let detail = err_lines.last().cloned().unwrap_or_else(|| "下载连接失败".into());
        return Err(format!("{label} 下载失败（可检查代理或填写 GitHub 加速镜像）: {detail}"));
    }
    Ok(())
}

fn find_file_recursive(root: &Path, target_lower: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(root).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if let Some(found) = find_file_recursive(&path, target_lower) {
                return Some(found);
            }
        } else if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            if name.eq_ignore_ascii_case(target_lower) {
                return Some(path);
            }
        }
    }
    None
}

fn extract_zip_with_tar(zip_path: &Path, out_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(out_dir).map_err(|e| format!("创建解压目录失败: {e}"))?;
    let out = new_cmd("tar.exe")
        .arg("-xf")
        .arg(zip_path)
        .arg("-C")
        .arg(out_dir)
        .output()
        .map_err(|e| format!("调用 tar.exe 解压失败: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "解压压缩包失败: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(())
}

pub fn install_missing_tools(
    proxy_url: Option<&str>,
    github_mirror: Option<&str>,
    force_reinstall: bool,
    state: &ToolInstallState,
) -> Result<ManagedToolsStatus, String> {
    let tools_dir = shared_tools_dir();
    fs::create_dir_all(&tools_dir).map_err(|e| format!("创建共享工具目录失败: {e}"))?;
    let before = detect_tools(None, None);
    state.reset("yt_dlp", "正在检查共享工具目录缺失项...");

    let tmp_dir = tools_dir.join("_tmp_install");
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("创建临时安装目录失败: {e}"))?;

    let result = (|| -> Result<(), String> {
        if force_reinstall || !before.yt_dlp_ok {
            let url = apply_github_mirror(URL_YT_DLP, github_mirror);
            state.push_log(format!("开始下载独立版 yt-dlp.exe: {url}"));
            let tmp_exe = tmp_dir.join("yt-dlp.exe");
            download_with_curl(&url, &tmp_exe, proxy_url, state, "yt_dlp", "yt-dlp.exe")?;
            fs::copy(&tmp_exe, tools_dir.join("yt-dlp.exe"))
                .map_err(|e| format!("安装 yt-dlp.exe 失败: {e}"))?;
            state.push_log("yt-dlp.exe 安装完成");
        } else {
            state.push_log(format!("已检测到 yt-dlp ({})，跳过下载", before.yt_dlp_version));
        }

        if force_reinstall || !before.ffmpeg_ok || !before.ffprobe_ok {
            let url = apply_github_mirror(URL_FFMPEG, github_mirror);
            state.push_log(format!("开始下载静态版 ffmpeg / ffprobe: {url}"));
            let zip_path = tmp_dir.join("ffmpeg.zip");
            download_with_curl(&url, &zip_path, proxy_url, state, "ffmpeg", "ffmpeg 静态包")?;
            state.update("ffmpeg", 96, "正在解压提取 ffmpeg.exe 与 ffprobe.exe...");
            let extract_dir = tmp_dir.join("ffmpeg_extract");
            extract_zip_with_tar(&zip_path, &extract_dir)?;
            let ff = find_file_recursive(&extract_dir, "ffmpeg.exe")
                .ok_or_else(|| "解压后未找到 ffmpeg.exe".to_string())?;
            let fp = find_file_recursive(&extract_dir, "ffprobe.exe")
                .ok_or_else(|| "解压后未找到 ffprobe.exe".to_string())?;
            fs::copy(ff, tools_dir.join("ffmpeg.exe"))
                .map_err(|e| format!("安装 ffmpeg.exe 失败: {e}"))?;
            fs::copy(fp, tools_dir.join("ffprobe.exe"))
                .map_err(|e| format!("安装 ffprobe.exe 失败: {e}"))?;
            state.push_log("ffmpeg.exe 与 ffprobe.exe 安装完成");
        } else {
            state.push_log("已检测到 ffmpeg 与 ffprobe，跳过下载");
        }

        if force_reinstall || !before.js_runtime_ok {
            let url = apply_github_mirror(URL_DENO, github_mirror);
            state.push_log(format!("开始下载独立 JS 运行时 deno.exe: {url}"));
            let zip_path = tmp_dir.join("deno.zip");
            download_with_curl(&url, &zip_path, proxy_url, state, "deno", "deno.exe JS 运行时")?;
            state.update("deno", 96, "正在解压提取 deno.exe...");
            let extract_dir = tmp_dir.join("deno_extract");
            extract_zip_with_tar(&zip_path, &extract_dir)?;
            let deno = find_file_recursive(&extract_dir, "deno.exe")
                .ok_or_else(|| "解压后未找到 deno.exe".to_string())?;
            fs::copy(deno, tools_dir.join("deno.exe"))
                .map_err(|e| format!("安装 deno.exe 失败: {e}"))?;
            state.push_log("deno.exe 安装完成");
        } else {
            state.push_log(format!(
                "已检测到 JS 运行时 {} ({})，跳过下载",
                before.js_runtime_kind, before.js_runtime_version
            ));
        }
        Ok(())
    })();

    let _ = fs::remove_dir_all(&tmp_dir);
    match result {
        Ok(()) => {
            let after = detect_tools(None, None);
            state.finish(true, "共享采集依赖全部就绪");
            Ok(after)
        }
        Err(err) => {
            state.finish(false, &err);
            Err(err)
        }
    }
}
