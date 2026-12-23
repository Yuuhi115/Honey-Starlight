use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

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

fn resolve_ffmpeg_bin(app: &AppHandle) -> Option<String> {
    let tools_dir = crate::storage::ensure_and_allow_storage_dirs(app)
        .map(|info| PathBuf::from(info.tools_dir))
        .unwrap_or_else(|_| crate::storage::default_tools_dir(app));
    let status = crate::tools_manager::detect_tools(&tools_dir, None, None);
    if status.ffmpeg_ok && !status.ffmpeg_path.trim().is_empty() {
        Some(status.ffmpeg_path)
    } else {
        None
    }
}

fn is_zhipu_asr(req: &ByokAiRequest) -> bool {
    let url = req.asr_base_url.to_ascii_lowercase();
    let model = req.asr_model.to_ascii_lowercase();
    url.contains("bigmodel.cn") || url.contains("z.ai") || model.contains("glm-asr")
}

fn prepare_asr_audio_chunks(
    app: &AppHandle,
    req: &ByokAiRequest,
    audio_path: &Path,
    tmp_dir: &Path,
) -> Result<Vec<PathBuf>, String> {
    let zhipu = is_zhipu_asr(req);
    let ext = audio_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let is_native_supported = matches!(ext.as_str(), "mp3" | "wav");

    let Some(ffmpeg_bin) = resolve_ffmpeg_bin(app) else {
        if zhipu || !is_native_supported {
            return Err(
                "当前音频需先经本机 ffmpeg 转为 16kHz 单声道 MP3（并按 25 秒分段适配智谱 GLM-ASR-2512 上限），但未检测到 ffmpeg。请先在「在线采集与切片」中点击「一键检测并自动安装采集依赖」后再试。".into(),
            );
        }
        return Ok(vec![audio_path.to_path_buf()]);
    };

    let segment_secs = if zhipu { "25" } else { "600" };
    let out_pattern = tmp_dir.join("asr_chunk_%03d.mp3");
    let mut cmd = hidden_cmd(&ffmpeg_bin);
    cmd.args(["-hide_banner", "-loglevel", "error", "-y", "-i"]);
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
    ]);
    cmd.arg(&out_pattern);

    let out = cmd
        .output()
        .map_err(|e| format!("启动本机 ffmpeg 预处理 ASR 音频失败: {e}"))?;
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

pub fn run_byok_lyrics_generation(
    app: &AppHandle,
    req: ByokAiRequest,
) -> Result<ByokAiResponse, String> {
    let tmp_dir = make_temp_dir(app)?;
    let res = run_byok_inner(app, &req, &tmp_dir);
    let _ = fs::remove_dir_all(&tmp_dir);
    res
}

fn run_byok_inner(
    app: &AppHandle,
    req: &ByokAiRequest,
    tmp_dir: &Path,
) -> Result<ByokAiResponse, String> {
    let audio_path = resolve_audio_file(req, tmp_dir)?;
    let proxy = req.proxy_url.as_deref();

    if req.mode == "asr_plus_llm" {
        let chunks = prepare_asr_audio_chunks(app, req, &audio_path, tmp_dir)?;
        let total_chunks = chunks.len();
        let mut segments = Vec::with_capacity(total_chunks);
        for (idx, chunk_path) in chunks.iter().enumerate() {
            let piece = call_asr_chunk(req, chunk_path, idx + 1, total_chunks)?;
            if !piece.is_empty() {
                segments.push(piece);
            }
        }
        let transcript = segments.join("\n").trim().to_string();
        if transcript.is_empty() {
            return Err(
                "ASR 未能从音频中识别到有效人声，请确认音轨包含人声或改用通道 1 原生音频模型".into(),
            );
        }

        let payload = json!({
            "model": req.llm_model.trim(),
            "temperature": 0.2,
            "messages": [
                { "role": "system", "content": req.skill_prompt },
                { "role": "user", "content": build_user_context(req, Some(&transcript)) }
            ]
        });
        let body_path = tmp_dir.join("llm_req.json");
        fs::write(&body_path, payload.to_string()).map_err(|e| format!("写入 LLM 请求体失败: {e}"))?;
        let llm_raw = curl_post_json(req.llm_base_url.trim(), &body_path, Some(&req.llm_api_key), proxy)?;
        let raw_text = extract_openai_content(&llm_raw)?;
        return Ok(ByokAiResponse {
            raw_text,
            asr_transcript: Some(transcript),
        });
    }

    // Channel 1: Native multimodal audio model
    let bytes = fs::read(&audio_path).map_err(|e| format!("读取音频文件失败: {e}"))?;
    if bytes.len() > 28 * 1024 * 1024 {
        return Err("当前单曲音频大于 28MB，建议先切分为单首曲目或改用两步 ASR+LLM 通道".into());
    }
    let (mime, fmt) = guess_audio_mime_and_format(&audio_path);
    let b64 = base64_encode(&bytes);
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
        fs::write(&body_path, payload.to_string()).map_err(|e| format!("写入 Gemini 请求体失败: {e}"))?;
        let raw = curl_post_json(&url, &body_path, None, proxy)?;
        let v: Value = serde_json::from_str(&raw)
            .map_err(|e| format!("解析 Gemini 响应失败: {e} | 片段: {}", raw.chars().take(240).collect::<String>()))?;
        if let Some(err) = v.get("error") {
            return Err(format!("Gemini 返回错误: {err}"));
        }
        let parts = v
            .pointer("/candidates/0/content/parts")
            .and_then(|p| p.as_array())
            .ok_or_else(|| format!("Gemini 响应缺少 candidates 内容: {}", raw.chars().take(260).collect::<String>()))?;
        let text = parts
            .iter()
            .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
            .collect::<Vec<_>>()
            .join("\n");
        return Ok(ByokAiResponse {
            raw_text: text,
            asr_transcript: None,
        });
    }

    // OpenAI compatible multimodal audio (e.g. Qwen-Omni / GPT-4o-audio)
    let payload = json!({
        "model": req.mm_model.trim(),
        "temperature": 0.2,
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
    fs::write(&body_path, payload.to_string()).map_err(|e| format!("写入多模态请求体失败: {e}"))?;
    let raw = curl_post_json(req.mm_base_url.trim(), &body_path, Some(&req.mm_api_key), proxy)?;
    let raw_text = extract_openai_content(&raw)?;
    Ok(ByokAiResponse {
        raw_text,
        asr_transcript: None,
    })
}
