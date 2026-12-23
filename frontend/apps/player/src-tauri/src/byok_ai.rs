use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
pub struct ByokStageProgress {
    pub status: String,
    pub percent: u8,
    pub detail: String,
}

impl ByokStageProgress {
    fn pending(detail: impl Into<String>) -> Self {
        Self {
            status: "pending".into(),
            percent: 0,
            detail: detail.into(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ByokProgressSnapshot {
    pub active: bool,
    pub mode: String,
    pub transcode: ByokStageProgress,
    pub asr: ByokStageProgress,
    pub llm: ByokStageProgress,
    pub asr_preview: String,
    pub error: Option<String>,
}

impl Default for ByokProgressSnapshot {
    fn default() -> Self {
        Self {
            active: false,
            mode: "asr_plus_llm".into(),
            transcode: ByokStageProgress::pending("等待开始"),
            asr: ByokStageProgress::pending("等待开始"),
            llm: ByokStageProgress::pending("等待开始"),
            asr_preview: String::new(),
            error: None,
        }
    }
}

#[derive(Clone, Default)]
pub struct ByokProgressState(Arc<Mutex<ByokProgressSnapshot>>);

impl ByokProgressState {
    pub fn snapshot(&self) -> ByokProgressSnapshot {
        self.0.lock().map(|g| g.clone()).unwrap_or_default()
    }
    pub fn reset(&self, mode: &str) {
        if let Ok(mut g) = self.0.lock() {
            let two_step = mode == "asr_plus_llm";
            *g = ByokProgressSnapshot {
                active: true,
                mode: mode.into(),
                transcode: ByokStageProgress::pending(if two_step {
                    "等待音频转码与分段"
                } else {
                    "准备读取并编码音频"
                }),
                asr: if two_step {
                    ByokStageProgress::pending("等待 25s 分段语音转写")
                } else {
                    ByokStageProgress {
                        status: "skipped".into(),
                        percent: 100,
                        detail: "原生多模态直出，无需独立 ASR".into(),
                    }
                },
                llm: ByokStageProgress::pending("等待 AI 生成三轨歌词"),
                asr_preview: String::new(),
                error: None,
            };
        }
    }
    fn set_stage(&self, which: &str, status: &str, percent: u8, detail: impl Into<String>) {
        if let Ok(mut g) = self.0.lock() {
            let target = match which {
                "transcode" => &mut g.transcode,
                "asr" => &mut g.asr,
                _ => &mut g.llm,
            };
            target.status = status.into();
            target.percent = percent.min(100);
            target.detail = detail.into();
        }
    }
    fn set_asr_preview(&self, text: String) {
        if let Ok(mut g) = self.0.lock() {
            g.asr_preview = text;
        }
    }
    fn finish_ok(&self) {
        if let Ok(mut g) = self.0.lock() {
            g.active = false;
            g.error = None;
        }
    }
    fn finish_err(&self, failed_stage: &str, msg: &str) {
        if let Ok(mut g) = self.0.lock() {
            g.active = false;
            g.error = Some(msg.into());
            let target = match failed_stage {
                "transcode" => &mut g.transcode,
                "asr" => &mut g.asr,
                _ => &mut g.llm,
            };
            target.status = "error".into();
            target.detail = msg.chars().take(120).collect();
        }
    }
}

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn hidden_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

fn hidden_curl() -> Command {
    hidden_cmd("curl.exe")
}

fn resolve_ffmpeg_and_ffprobe(app: &AppHandle) -> (Option<String>, Option<String>) {
    let tools_dir = crate::storage::ensure_and_allow_storage_dirs(app)
        .map(|info| PathBuf::from(info.tools_dir))
        .unwrap_or_else(|_| crate::storage::default_tools_dir(app));
    let status = crate::tools_manager::detect_tools(&tools_dir, None, None);
    let ff = if status.ffmpeg_ok && !status.ffmpeg_path.trim().is_empty() {
        Some(status.ffmpeg_path)
    } else {
        None
    };
    let fp = if status.ffprobe_ok && !status.ffprobe_path.trim().is_empty() {
        Some(status.ffprobe_path)
    } else {
        None
    };
    (ff, fp)
}

fn probe_duration_secs(ffprobe_bin: Option<&str>, audio_path: &Path) -> Option<f64> {
    let bin = ffprobe_bin?;
    let out = hidden_cmd(bin)
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
        ])
        .arg(audio_path)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|d| *d > 0.5)
}

fn is_zhipu_asr(req: &ByokAiRequest) -> bool {
    let url = req.asr_base_url.to_ascii_lowercase();
    let model = req.asr_model.to_ascii_lowercase();
    url.contains("bigmodel.cn") || url.contains("z.ai") || model.contains("glm-asr")
}

fn should_disable_zhipu_thinking(req: &ByokAiRequest) -> bool {
    let url = req.llm_base_url.to_ascii_lowercase();
    let model = req.llm_model.to_ascii_lowercase();
    let is_zhipu = url.contains("bigmodel.cn") || url.contains("z.ai") || model.starts_with("glm-");
    is_zhipu
        && (model.contains("glm-4.5")
            || model.contains("glm-4.6")
            || model.contains("glm-4.7")
            || model.contains("glm-4-"))
}

fn prepare_asr_audio_chunks(
    app: &AppHandle,
    req: &ByokAiRequest,
    audio_path: &Path,
    tmp_dir: &Path,
    progress: &ByokProgressState,
) -> Result<Vec<PathBuf>, String> {
    let zhipu = is_zhipu_asr(req);
    let ext = audio_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let is_native_supported = matches!(ext.as_str(), "mp3" | "wav");

    progress.set_stage("transcode", "active", 5, "检测本机 ffmpeg 并读取音频时长...");
    let (ffmpeg_opt, ffprobe_opt) = resolve_ffmpeg_and_ffprobe(app);
    let Some(ffmpeg_bin) = ffmpeg_opt else {
        if zhipu || !is_native_supported {
            return Err(
                "当前音频需先经本机 ffmpeg 转为 16kHz 单声道 MP3（并按 25 秒分段适配智谱 GLM-ASR-2512 上限），但未检测到 ffmpeg。请先在「在线采集与切片」中点击「一键检测并自动安装采集依赖」后再试。".into(),
            );
        }
        progress.set_stage("transcode", "done", 100, "原文件已为 MP3/WAV，跳过转码");
        return Ok(vec![audio_path.to_path_buf()]);
    };

    let total_secs = probe_duration_secs(ffprobe_opt.as_deref(), audio_path);
    let segment_secs = if zhipu { "25" } else { "600" };
    let out_pattern = tmp_dir.join("asr_chunk_%03d.mp3");
    progress.set_stage(
        "transcode",
        "active",
        12,
        format!("正在转码为 16kHz 单声道 MP3 并按 {segment_secs}s 分段..."),
    );

    let mut cmd = hidden_cmd(&ffmpeg_bin);
    cmd.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
    ]);
    cmd.arg(audio_path);
    cmd.args([
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "64k",
        "-f",
        "segment",
        "-segment_time",
        segment_secs,
        "-reset_timestamps",
        "1",
        "-progress",
        "pipe:1",
        "-nostats",
    ]);
    cmd.arg(&out_pattern);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动本机 ffmpeg 预处理 ASR 音频失败: {e}"))?;

    if let Some(stdout) = child.stdout.take() {
        let mut reader = BufReader::new(stdout);
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) => break,
                Ok(_) => {
                    let line = String::from_utf8_lossy(&buf).trim().to_string();
                    if let Some(val) = line
                        .strip_prefix("out_time_us=")
                        .or_else(|| line.strip_prefix("out_time_ms="))
                    {
                        if let Ok(us) = val.parse::<f64>() {
                            let cur_s = us / 1_000_000.0;
                            let pct = if let Some(tot) = total_secs {
                                (12.0 + (cur_s / tot).clamp(0.0, 1.0) * 84.0) as u8
                            } else {
                                60
                            };
                            progress.set_stage(
                                "transcode",
                                "active",
                                pct,
                                format!("ffmpeg 转码分段中（已处理 {:.0}s）...", cur_s.max(0.0)),
                            );
                        }
                    }
                }
                Err(_) => break,
            }
        }
    }

    let out = child
        .wait_with_output()
        .map_err(|e| format!("等待 ffmpeg 完成失败: {e}"))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(format!("ffmpeg 转码/分段 ASR 音频失败: {stderr}"));
    }

    let mut chunks: Vec<PathBuf> = fs::read_dir(tmp_dir)
        .map_err(|e| format!("读取 ASR 分段目录失败: {e}"))?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.starts_with("asr_chunk_") && n.ends_with(".mp3"))
                .unwrap_or(false)
        })
        .filter(|p| fs::metadata(p).map(|m| m.len() >= 1024).unwrap_or(false))
        .collect();
    chunks.sort();

    if chunks.is_empty() {
        return Err("ffmpeg 预处理未生成有效音频片段，请检查源音频文件是否完整".into());
    }
    progress.set_stage(
        "transcode",
        "done",
        100,
        format!("转码分段完成，共 {} 段（{}s/段）", chunks.len(), segment_secs),
    );
    Ok(chunks)
}

fn call_asr_chunk(
    req: &ByokAiRequest,
    chunk_path: &Path,
    chunk_index: usize,
    total_chunks: usize,
) -> Result<String, String> {
    let proxy = req.proxy_url.as_deref();
    let filename = chunk_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("chunk.mp3");
    let ext = chunk_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("mp3")
        .to_ascii_lowercase();
    let mime = if ext == "wav" { "audio/wav" } else { "audio/mpeg" };
    let safe_path = chunk_path.to_string_lossy().replace('"', "");

    let mut asr_cmd = hidden_curl();
    asr_cmd.args(["-sS", "-L", "--max-time", "120", "-X", "POST"]);
    asr_cmd.args([
        "-H",
        &format!("Authorization: Bearer {}", req.asr_api_key.trim()),
    ]);
    if let Some(p) = proxy.map(str::trim).filter(|s| !s.is_empty()) {
        asr_cmd.args(["-x", p]);
    }
    asr_cmd.args(["-F", &format!("model={}", req.asr_model.trim())]);
    asr_cmd.args([
        "-F",
        &format!("file=@\"{safe_path}\";filename={filename};type={mime}"),
    ]);
    asr_cmd.arg(req.asr_base_url.trim());

    let asr_out = asr_cmd
        .output()
        .map_err(|e| format!("调用 ASR 接口失败（第 {chunk_index}/{total_chunks} 段）: {e}"))?;
    let asr_stdout = String::from_utf8_lossy(&asr_out.stdout).to_string();
    if !asr_out.status.success() {
        return Err(format!(
            "ASR 请求失败（第 {chunk_index}/{total_chunks} 段）: {}",
            String::from_utf8_lossy(&asr_out.stderr).trim()
        ));
    }
    let asr_json: Value = serde_json::from_str(&asr_stdout).map_err(|_| {
        format!(
            "ASR 返回非 JSON（第 {chunk_index}/{total_chunks} 段）: {}",
            asr_stdout.chars().take(240).collect::<String>()
        )
    })?;
    if let Some(err) = asr_json.get("error") {
        return Err(format!(
            "ASR 服务报错（第 {chunk_index}/{total_chunks} 段）: {err}"
        ));
    }
    let text = asr_json
        .get("text")
        .and_then(|t| t.as_str())
        .or_else(|| asr_json.pointer("/data/text").and_then(|t| t.as_str()))
        .unwrap_or("")
        .trim()
        .to_string();
    Ok(text)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ByokAiRequest {
    pub mode: String,
    pub multimodal_provider: String,
    pub mm_base_url: String,
    pub mm_api_key: String,
    pub mm_model: String,
    pub asr_base_url: String,
    pub asr_api_key: String,
    pub asr_model: String,
    pub llm_base_url: String,
    pub llm_api_key: String,
    pub llm_model: String,
    pub proxy_url: Option<String>,
    pub skill_prompt: String,
    pub track_title: String,
    pub original_artist: Option<String>,
    pub reference_lyrics: Option<String>,
    pub audio_file_path: Option<String>,
    pub audio_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ByokAiResponse {
    pub raw_text: String,
    pub asr_transcript: Option<String>,
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn guess_audio_mime_and_format(path: &Path) -> (&'static str, &'static str) {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("m4a")
        .to_ascii_lowercase();
    match ext.as_str() {
        "mp3" => ("audio/mpeg", "mp3"),
        "wav" => ("audio/wav", "wav"),
        "ogg" | "opus" => ("audio/ogg", "ogg"),
        "flac" => ("audio/flac", "flac"),
        _ => ("audio/mp4", "mp4"),
    }
}

fn make_temp_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法获取缓存目录: {e}"))?
        .join("byok_tmp");
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let dir = base.join(format!("job_{ts}"));
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建临时目录: {e}"))?;
    Ok(dir)
}

fn resolve_audio_file(req: &ByokAiRequest, tmp_dir: &Path) -> Result<PathBuf, String> {
    if let Some(ref p) = req.audio_file_path {
        let trimmed = p.trim();
        if !trimmed.is_empty() {
            let pb = PathBuf::from(trimmed);
            if pb.is_file() {
                return Ok(pb);
            }
            return Err(format!("本地音频文件不存在: {trimmed}"));
        }
    }
    if let Some(ref url) = req.audio_url {
        let trimmed = url.trim();
        if !trimmed.is_empty() {
            let dest = tmp_dir.join("cloud_track.m4a");
            let mut cmd = hidden_curl();
            cmd.args(["-sS", "-L", "--fail", "--max-time", "120", "-o"]);
            cmd.arg(&dest);
            cmd.arg(trimmed);
            let out = cmd.output().map_err(|e| format!("下载云端音频失败: {e}"))?;
            if !out.status.success() {
                return Err(format!(
                    "拉取云端音频流失败: {}",
                    String::from_utf8_lossy(&out.stderr).trim()
                ));
            }
            return Ok(dest);
        }
    }
    Err("缺少音频文件路径或音频流地址，无法送交 AI 识别".into())
}

fn curl_post_json(
    url: &str,
    body_path: &Path,
    bearer_key: Option<&str>,
    proxy_url: Option<&str>,
) -> Result<String, String> {
    let mut cmd = hidden_curl();
    cmd.args([
        "-sS",
        "-L",
        "--max-time",
        "240",
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
    ]);
    if let Some(k) = bearer_key.map(str::trim).filter(|s| !s.is_empty()) {
        cmd.args(["-H", &format!("Authorization: Bearer {k}")]);
    }
    if let Some(p) = proxy_url.map(str::trim).filter(|s| !s.is_empty()) {
        cmd.args(["-x", p]);
    }
    cmd.arg("--data-binary");
    cmd.arg(format!("@{}", body_path.to_string_lossy()));
    cmd.arg(url);

    let out = cmd.output().map_err(|e| format!("启动 curl 请求 AI 接口失败: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(format!("AI 接口网络请求失败: {stderr} {}", stdout.chars().take(240).collect::<String>()));
    }
    Ok(stdout)
}

fn build_user_context(req: &ByokAiRequest, asr_text: Option<&str>) -> String {
    let mut parts = vec![format!("曲名：{}", req.track_title)];
    if let Some(ref orig) = req.original_artist {
        if !orig.trim().is_empty() {
            parts.push(format!("原唱艺人：{}", orig.trim()));
        }
    }
    if let Some(ref ref_lyr) = req.reference_lyrics {
        if !ref_lyr.trim().is_empty() {
            parts.push(format!("【原唱参考歌词（仅作校对参考，务必以音频实际演唱和笑场/插话为准）】\n{}", ref_lyr.trim()));
        }
    }
    if let Some(asr) = asr_text {
        parts.push(format!("【ASR 语音识别草稿】\n{}", asr.trim()));
    }
    parts.push("请严格按系统 Skill 要求输出纯 JSON 数组（每项含 text、translation、romaji，不要时间轴）。".into());
    parts.join("\n\n")
}

fn extract_openai_content(raw: &str) -> Result<String, String> {
    let v: Value = serde_json::from_str(raw)
        .map_err(|e| format!("解析 AI 响应 JSON 失败: {e} | 原始片段: {}", raw.chars().take(240).collect::<String>()))?;
    if let Some(err) = v.get("error") {
        return Err(format!("AI 平台返回错误: {err}"));
    }
    let content = v
        .pointer("/choices/0/message/content")
        .and_then(|c| c.as_str())
        .ok_or_else(|| format!("AI 响应中缺少 choices[0].message.content: {}", raw.chars().take(260).collect::<String>()))?;
    Ok(content.to_string())
}

fn curl_post_openai_stream(
    url: &str,
    body_path: &Path,
    bearer_key: Option<&str>,
    proxy_url: Option<&str>,
    progress: &ByokProgressState,
) -> Result<String, String> {
    let mut cmd = hidden_curl();
    cmd.args([
        "-sS",
        "-N",
        "-L",
        "--connect-timeout",
        "30",
        "--max-time",
        "480",
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "-H",
        "Accept: text/event-stream",
    ]);
    if let Some(k) = bearer_key.map(str::trim).filter(|s| !s.is_empty()) {
        cmd.args(["-H", &format!("Authorization: Bearer {k}")]);
    }
    if let Some(p) = proxy_url.map(str::trim).filter(|s| !s.is_empty()) {
        cmd.args(["-x", p]);
    }
    cmd.arg("--data-binary");
    cmd.arg(format!("@{}", body_path.to_string_lossy()));
    cmd.arg(url);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 curl 流式请求 AI 接口失败: {e}"))?;

    let mut content_acc = String::new();
    let mut raw_fallback = String::new();
    let mut reasoning_chars: usize = 0;
    let mut stream_err: Option<String> = None;

    if let Some(stdout) = child.stdout.take() {
        let mut reader = BufReader::new(stdout);
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) => break,
                Ok(_) => {
                    let line_raw = String::from_utf8_lossy(&buf);
                    let line = line_raw.trim();
                    if line.is_empty() {
                        continue;
                    }
                    if let Some(data_part) = line.strip_prefix("data:") {
                        let payload_str = data_part.trim();
                        if payload_str == "[DONE]" {
                            continue;
                        }
                        if let Ok(v) = serde_json::from_str::<Value>(payload_str) {
                            if let Some(err) = v.get("error") {
                                stream_err = Some(format!("AI 平台返回错误: {err}"));
                                break;
                            }
                            if let Some(rc) = v
                                .pointer("/choices/0/delta/reasoning_content")
                                .and_then(|c| c.as_str())
                            {
                                reasoning_chars += rc.chars().count();
                                if content_acc.is_empty() {
                                    let pct = (12 + (reasoning_chars / 200).min(18)) as u8;
                                    progress.set_stage(
                                        "llm",
                                        "active",
                                        pct,
                                        format!("模型思考中（已推理 {reasoning_chars} 字），等待输出正文..."),
                                    );
                                }
                            }
                            if let Some(delta) = v
                                .pointer("/choices/0/delta/content")
                                .and_then(|c| c.as_str())
                            {
                                if !delta.is_empty() {
                                    content_acc.push_str(delta);
                                    let chars_n = content_acc.chars().count();
                                    let lines_est = content_acc.matches("\"text\"").count();
                                    let pct = (18 + (chars_n / 60).min(77)) as u8;
                                    progress.set_stage(
                                        "llm",
                                        "active",
                                        pct,
                                        format!("AI 流式生成中 · 已输出约 {lines_est} 行（{chars_n} 字符）"),
                                    );
                                }
                            } else if let Some(full) = v
                                .pointer("/choices/0/message/content")
                                .and_then(|c| c.as_str())
                            {
                                content_acc.push_str(full);
                            }
                        }
                    } else if raw_fallback.len() < 64_000 {
                        raw_fallback.push_str(line);
                        raw_fallback.push('\n');
                    }
                }
                Err(_) => break,
            }
        }
    }

    let out = child
        .wait_with_output()
        .map_err(|e| format!("等待 AI 流式响应结束失败: {e}"))?;
    if let Some(err) = stream_err {
        return Err(err);
    }
    if !content_acc.trim().is_empty() {
        return Ok(content_acc);
    }
    if !raw_fallback.trim().is_empty() {
        return extract_openai_content(raw_fallback.trim());
    }
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(format!("AI 接口网络请求失败: {stderr}"));
    }
    Err("AI 接口返回内容为空，请检查模型名与 API Key 权限".into())
}

pub fn run_byok_lyrics_generation(
    app: &AppHandle,
    req: ByokAiRequest,
    progress: &ByokProgressState,
) -> Result<ByokAiResponse, String> {
    progress.reset(&req.mode);
    let tmp_dir = match make_temp_dir(app) {
        Ok(d) => d,
        Err(e) => {
            progress.finish_err("transcode", &e);
            return Err(e);
        }
    };
    let res = run_byok_inner(app, &req, &tmp_dir, progress);
    let _ = fs::remove_dir_all(&tmp_dir);
    if res.is_ok() {
        progress.finish_ok();
    }
    res
}

fn run_byok_inner(
    app: &AppHandle,
    req: &ByokAiRequest,
    tmp_dir: &Path,
    progress: &ByokProgressState,
) -> Result<ByokAiResponse, String> {
    let audio_path = match resolve_audio_file(req, tmp_dir) {
        Ok(p) => p,
        Err(e) => {
            progress.finish_err("transcode", &e);
            return Err(e);
        }
    };
    let proxy = req.proxy_url.as_deref();

    if req.mode == "asr_plus_llm" {
        let chunks = match prepare_asr_audio_chunks(app, req, &audio_path, tmp_dir, progress) {
            Ok(c) => c,
            Err(e) => {
                progress.finish_err("transcode", &e);
                return Err(e);
            }
        };
        let total_chunks = chunks.len();
        let mut segments = Vec::with_capacity(total_chunks);
        for (idx, chunk_path) in chunks.iter().enumerate() {
            let start_pct = ((idx * 100) / total_chunks).min(99) as u8;
            progress.set_stage(
                "asr",
                "active",
                start_pct.max(3),
                format!("正在语音转写第 {}/{} 段（25s 分段）...", idx + 1, total_chunks),
            );
            let piece = match call_asr_chunk(req, chunk_path, idx + 1, total_chunks) {
                Ok(p) => p,
                Err(e) => {
                    progress.finish_err("asr", &e);
                    return Err(e);
                }
            };
            if !piece.is_empty() {
                segments.push(piece);
                progress.set_asr_preview(segments.join("\n"));
            }
            let done_pct = (((idx + 1) * 100) / total_chunks).min(100) as u8;
            progress.set_stage(
                "asr",
                if idx + 1 == total_chunks { "done" } else { "active" },
                done_pct,
                format!(
                    "已完成 {}/{} 段转写（累计 {} 字）",
                    idx + 1,
                    total_chunks,
                    segments.iter().map(|s| s.chars().count()).sum::<usize>()
                ),
            );
        }
        let transcript = segments.join("\n").trim().to_string();
        if transcript.is_empty() {
            let err = "ASR 未能从音频中识别到有效人声，请确认音轨包含人声或改用通道 1 原生音频模型".to_string();
            progress.finish_err("asr", &err);
            return Err(err);
        }
        let transcript_chars = transcript.chars().count();
        progress.set_asr_preview(transcript.clone());
        progress.set_stage(
            "llm",
            "active",
            8,
            format!("正在连接 {}（流式生成三轨歌词）...", req.llm_model.trim()),
        );

        let disable_thinking = should_disable_zhipu_thinking(req);
        let mut payload = json!({
            "model": req.llm_model.trim(),
            "temperature": 0.2,
            "stream": true,
            "messages": [
                { "role": "system", "content": req.skill_prompt },
                { "role": "user", "content": build_user_context(req, Some(&transcript)) }
            ]
        });
        if disable_thinking {
            payload["thinking"] = json!({ "type": "disabled" });
        }
        let body_path = tmp_dir.join("llm_req.json");
        if let Err(e) = fs::write(&body_path, payload.to_string()) {
            let msg = format!("写入 LLM 请求体失败: {e}");
            progress.finish_err("llm", &msg);
            return Err(msg);
        }

        let mut llm_res = curl_post_openai_stream(
            req.llm_base_url.trim(),
            &body_path,
            Some(&req.llm_api_key),
            proxy,
            progress,
        );
        if let Err(ref err_msg) = llm_res {
            if disable_thinking && err_msg.to_ascii_lowercase().contains("thinking") {
                if let Some(obj) = payload.as_object_mut() {
                    obj.remove("thinking");
                }
                progress.set_stage("llm", "active", 10, "该模型不支持关闭思考，已自动兼容重试...");
                let _ = fs::write(&body_path, payload.to_string());
                llm_res = curl_post_openai_stream(
                    req.llm_base_url.trim(),
                    &body_path,
                    Some(&req.llm_api_key),
                    proxy,
                    progress,
                );
            }
        }
        let raw_text = match llm_res {
            Ok(t) => t,
            Err(e) => {
                let wrapped = format!(
                    "第 1~2 步 ASR 已完成（共 {transcript_chars} 字），第 3 步文本 LLM 失败：{e}"
                );
                progress.finish_err("llm", &wrapped);
                return Err(wrapped);
            }
        };
        let lines_est = raw_text.matches("\"text\"").count();
        progress.set_stage(
            "llm",
            "done",
            100,
            format!("三轨歌词生成完成（约 {lines_est} 行）"),
        );
        return Ok(ByokAiResponse {
            raw_text,
            asr_transcript: Some(transcript),
        });
    }

    // Channel 1: Native multimodal audio model
    progress.set_stage("transcode", "active", 40, "读取并 Base64 编码音频文件...");
    let bytes = match fs::read(&audio_path) {
        Ok(b) => b,
        Err(e) => {
            let msg = format!("读取音频文件失败: {e}");
            progress.finish_err("transcode", &msg);
            return Err(msg);
        }
    };
    if bytes.len() > 28 * 1024 * 1024 {
        let msg = "当前单曲音频大于 28MB，建议先切分为单首曲目或改用两步 ASR+LLM 通道".to_string();
        progress.finish_err("transcode", &msg);
        return Err(msg);
    }
    let (mime, fmt) = guess_audio_mime_and_format(&audio_path);
    let b64 = base64_encode(&bytes);
    progress.set_stage("transcode", "done", 100, "音频编码完成");
    progress.set_stage(
        "llm",
        "active",
        25,
        format!("正在调用原生多模态模型 {} 解析音频...", req.mm_model.trim()),
    );
    let user_ctx = build_user_context(req, None);

    if req.multimodal_provider == "gemini" {
        let base = req.mm_base_url.trim().trim_end_matches('/');
        let url = format!(
            "{base}/models/{}:generateContent?key={}",
            req.mm_model.trim(),
            req.mm_api_key.trim()
        );
        let payload = json!({
            "systemInstruction": {
                "parts": [{ "text": req.skill_prompt }]
            },
            "contents": [{
                "role": "user",
                "parts": [
                    { "inline_data": { "mime_type": mime, "data": b64 } },
                    { "text": user_ctx }
                ]
            }],
            "generationConfig": { "temperature": 0.2 }
        });
        let body_path = tmp_dir.join("gemini_req.json");
        if let Err(e) = fs::write(&body_path, payload.to_string()) {
            let msg = format!("写入 Gemini 请求体失败: {e}");
            progress.finish_err("llm", &msg);
            return Err(msg);
        }
        let raw = match curl_post_json(&url, &body_path, None, proxy) {
            Ok(r) => r,
            Err(e) => {
                progress.finish_err("llm", &e);
                return Err(e);
            }
        };
        let v: Value = match serde_json::from_str(&raw) {
            Ok(val) => val,
            Err(e) => {
                let msg = format!(
                    "解析 Gemini 响应失败: {e} | 片段: {}",
                    raw.chars().take(240).collect::<String>()
                );
                progress.finish_err("llm", &msg);
                return Err(msg);
            }
        };
        if let Some(err) = v.get("error") {
            let msg = format!("Gemini 返回错误: {err}");
            progress.finish_err("llm", &msg);
            return Err(msg);
        }
        let parts = match v.pointer("/candidates/0/content/parts").and_then(|p| p.as_array()) {
            Some(arr) => arr,
            None => {
                let msg = format!(
                    "Gemini 响应缺少 candidates 内容: {}",
                    raw.chars().take(260).collect::<String>()
                );
                progress.finish_err("llm", &msg);
                return Err(msg);
            }
        };
        let text = parts
            .iter()
            .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
            .collect::<Vec<_>>()
            .join("\n");
        progress.set_stage("llm", "done", 100, "三轨歌词生成完成");
        return Ok(ByokAiResponse {
            raw_text: text,
            asr_transcript: None,
        });
    }

    // OpenAI compatible multimodal audio (e.g. Qwen-Omni / GPT-4o-audio)
    let payload = json!({
        "model": req.mm_model.trim(),
        "temperature": 0.2,
        "stream": true,
        "messages": [
            { "role": "system", "content": req.skill_prompt },
            {
                "role": "user",
                "content": [
                    { "type": "input_audio", "input_audio": { "data": b64, "format": fmt } },
                    { "type": "text", "text": user_ctx }
                ]
            }
        ]
    });
    let body_path = tmp_dir.join("oai_mm_req.json");
    if let Err(e) = fs::write(&body_path, payload.to_string()) {
        let msg = format!("写入多模态请求体失败: {e}");
        progress.finish_err("llm", &msg);
        return Err(msg);
    }
    let raw_text = match curl_post_openai_stream(
        req.mm_base_url.trim(),
        &body_path,
        Some(&req.mm_api_key),
        proxy,
        progress,
    ) {
        Ok(t) => t,
        Err(e) => {
            progress.finish_err("llm", &e);
            return Err(e);
        }
    };
    progress.set_stage("llm", "done", 100, "三轨歌词生成完成");
    Ok(ByokAiResponse {
        raw_text,
        asr_transcript: None,
    })
}
