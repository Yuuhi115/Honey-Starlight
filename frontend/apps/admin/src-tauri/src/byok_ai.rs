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

fn hidden_curl() -> Command {
    let mut cmd = Command::new("curl.exe");
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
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
    let res = run_byok_inner(&req, &tmp_dir);
    let _ = fs::remove_dir_all(&tmp_dir);
    res
}

fn run_byok_inner(req: &ByokAiRequest, tmp_dir: &Path) -> Result<ByokAiResponse, String> {
    let audio_path = resolve_audio_file(req, tmp_dir)?;
    let proxy = req.proxy_url.as_deref();

    if req.mode == "asr_plus_llm" {
        let mut asr_cmd = hidden_curl();
        asr_cmd.args(["-sS", "-L", "--max-time", "240", "-X", "POST"]);
        asr_cmd.args(["-H", &format!("Authorization: Bearer {}", req.asr_api_key.trim())]);
        if let Some(p) = proxy.map(str::trim).filter(|s| !s.is_empty()) {
            asr_cmd.args(["-x", p]);
        }
        asr_cmd.args(["-F", &format!("model={}", req.asr_model.trim())]);
        asr_cmd.args(["-F", &format!("file=@{}", audio_path.to_string_lossy())]);
        asr_cmd.arg(req.asr_base_url.trim());

        let asr_out = asr_cmd.output().map_err(|e| format!("调用 ASR 接口失败: {e}"))?;
        let asr_stdout = String::from_utf8_lossy(&asr_out.stdout).to_string();
        if !asr_out.status.success() {
            return Err(format!(
                "ASR 请求失败: {}",
                String::from_utf8_lossy(&asr_out.stderr).trim()
            ));
        }
        let asr_json: Value = serde_json::from_str(&asr_stdout)
            .map_err(|_| format!("ASR 返回非 JSON: {}", asr_stdout.chars().take(240).collect::<String>()))?;
        if let Some(err) = asr_json.get("error") {
            return Err(format!("ASR 服务报错: {err}"));
        }
        let transcript = asr_json
            .get("text")
            .and_then(|t| t.as_str())
            .or_else(|| asr_json.pointer("/data/text").and_then(|t| t.as_str()))
            .ok_or_else(|| format!("ASR 响应缺少 text 字段: {}", asr_stdout.chars().take(240).collect::<String>()))?
            .to_string();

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
