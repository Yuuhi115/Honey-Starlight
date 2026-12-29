package com.honeystarlight.mobilebridge

import android.content.Context
import android.net.ConnectivityManager
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.DataOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Locale
import java.util.UUID

object ByokHttpHelper {

    @Volatile
    var activeFfmpeg: Process? = null

    fun openConnection(context: Context, urlStr: String, proxyUrl: String?): HttpURLConnection {
        val u = URL(urlStr)
        val cleanProxy = proxyUrl?.trim().orEmpty()
        return if (cleanProxy.isNotBlank()) {
            u.openConnection(LocalMediaHelpers.parseProxy(cleanProxy)) as HttpURLConnection
        } else {
            val cm = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ((cm?.activeNetwork?.openConnection(u) ?: u.openConnection()) as HttpURLConnection)
        }
    }

    fun downloadAudioIfNeeded(
        context: Context,
        audioFilePath: String?,
        audioUrl: String?,
        workDir: File,
        isCancelled: () -> Boolean
    ): File {
        if (!audioFilePath.isNullOrBlank()) {
            val existing = File(audioFilePath)
            if (existing.exists() && existing.length() > 0L) {
                return existing
            }
        }
        if (audioUrl.isNullOrBlank()) {
            throw IllegalStateException("找不到可用于 AI 解析的音频文件")
        }
        val dest = File(workDir, "source.audio")
        var conn: HttpURLConnection? = null
        try {
            conn = openConnection(context, audioUrl, null).apply {
                requestMethod = "GET"
                connectTimeout = 15000
                readTimeout = 30000
                instanceFollowRedirects = true
                setRequestProperty("Connection", "close")
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("下载曲目音频失败 (HTTP $code)")
            }
            conn.inputStream.use { input ->
                FileOutputStream(dest).use { out ->
                    val buf = ByteArray(32 * 1024)
                    while (true) {
                        if (isCancelled()) throw InterruptedException("任务已取消")
                        val n = input.read(buf)
                        if (n <= 0) break
                        out.write(buf, 0, n)
                    }
                    out.flush()
                }
            }
            return dest
        } finally {
            conn?.disconnect()
        }
    }

    fun transcodeToAsrChunks(context: Context, inputFile: File, workDir: File): List<File> {
        CrawlerEngine.ensureInitialized(context)
        val ffmpeg = CrawlerEngine.ffmpegBinaryFile(context)
        if (!ffmpeg.exists()) throw IllegalStateException("未找到内置 ffmpeg 二进制文件")
        val chunkDir = File(workDir, "chunks").apply { mkdirs() }
        val pattern = File(chunkDir, "chunk_%03d.mp3").absolutePath
        val cmd = listOf(
            ffmpeg.absolutePath,
            "-y", "-hide_banner", "-loglevel", "error",
            "-i", inputFile.absolutePath,
            "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k",
            "-f", "segment", "-segment_time", "25", "-reset_timestamps", "1",
            pattern
        )
        runFfmpeg(context, cmd)
        val chunks = chunkDir.listFiles { f -> f.isFile && f.name.endsWith(".mp3") }
            ?.sortedBy { it.name }
            ?: emptyList()
        if (chunks.isEmpty()) throw IllegalStateException("音频转码分段未产出任何片段")
        return chunks
    }

    fun transcodeToCompactMp3(context: Context, inputFile: File, workDir: File): File {
        CrawlerEngine.ensureInitialized(context)
        val ffmpeg = CrawlerEngine.ffmpegBinaryFile(context)
        if (!ffmpeg.exists()) throw IllegalStateException("未找到内置 ffmpeg 二进制文件")
        val out = File(workDir, "compact.mp3")
        val cmd = listOf(
            ffmpeg.absolutePath,
            "-y", "-hide_banner", "-loglevel", "error",
            "-i", inputFile.absolutePath,
            "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k",
            out.absolutePath
        )
        runFfmpeg(context, cmd)
        if (!out.exists() || out.length() == 0L) {
            throw IllegalStateException("音频压缩转码失败")
        }
        return out
    }

    private fun runFfmpeg(context: Context, cmd: List<String>) {
        val pb = ProcessBuilder(cmd)
        pb.redirectErrorStream(true)
        pb.environment()["LD_LIBRARY_PATH"] = CrawlerEngine.buildLdLibraryPath(context)
        val proc = pb.start()
        activeFfmpeg = proc
        val sb = StringBuilder()
        try {
            BufferedReader(InputStreamReader(proc.inputStream)).use { reader ->
                var line = reader.readLine()
                while (line != null) {
                    if (sb.length < 3000) sb.append(line).append('\n')
                    line = reader.readLine()
                }
            }
            val code = proc.waitFor()
            if (code != 0) {
                throw IllegalStateException("ffmpeg 转码失败：${sb.toString().trim().ifBlank { "退出码 $code" }}")
            }
        } finally {
            if (activeFfmpeg === proc) activeFfmpeg = null
            runCatching { proc.destroy() }
        }
    }

    fun callAsrChunk(
        context: Context,
        req: ByokJobRequest,
        chunkFile: File,
        idx: Int,
        total: Int
    ): String {
        val boundary = "----HoneyStarlightBoundary${UUID.randomUUID().toString().replace("-", "")}"
        var conn: HttpURLConnection? = null
        try {
            conn = openConnection(context, req.asrBaseUrl, req.proxyUrl).apply {
                requestMethod = "POST"
                connectTimeout = 20000
                readTimeout = 120000
                doOutput = true
                setRequestProperty("Authorization", "Bearer ${req.asrApiKey}")
                setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
                setRequestProperty("Connection", "close")
            }
            DataOutputStream(conn.outputStream).use { out ->
                fun writeField(name: String, value: String) {
                    out.writeBytes("--$boundary\r\n")
                    out.writeBytes("Content-Disposition: form-data; name=\"$name\"\r\n\r\n")
                    out.write(value.toByteArray(Charsets.UTF_8))
                    out.writeBytes("\r\n")
                }
                writeField("model", req.asrModel)
                writeField("stream", "false")
                out.writeBytes("--$boundary\r\n")
                out.writeBytes("Content-Disposition: form-data; name=\"file\"; filename=\"${chunkFile.name}\"\r\n")
                out.writeBytes("Content-Type: audio/mpeg\r\n\r\n")
                FileInputStream(chunkFile).use { fis ->
                    val buf = ByteArray(16 * 1024)
                    while (true) {
                        val n = fis.read(buf)
                        if (n <= 0) break
                        out.write(buf, 0, n)
                    }
                }
                out.writeBytes("\r\n--$boundary--\r\n")
                out.flush()
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val raw = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code !in 200..299) {
                throw IllegalStateException("ASR 第 $idx/$total 段失败 (HTTP $code)：${raw.take(200)}")
            }
            val json = runCatching { JSONObject(raw) }.getOrNull()
            return (json?.optString("text")?.takeIf { it.isNotBlank() }
                ?: json?.optJSONObject("data")?.optString("text")?.takeIf { it.isNotBlank() }
                ?: json?.optString("result")?.takeIf { it.isNotBlank() }
                ?: raw).trim()
        } finally {
            conn?.disconnect()
        }
    }

    fun shouldDisableZhipuThinking(req: ByokJobRequest): Boolean {
        val url = req.llmBaseUrl.lowercase(Locale.US)
        val model = req.llmModel.lowercase(Locale.US)
        return url.contains("bigmodel.cn") || model.startsWith("glm-")
    }

    fun buildUserContext(req: ByokJobRequest, transcript: String?): String {
        val sb = StringBuilder()
        sb.append("曲目标题：").append(req.trackTitle.ifBlank { "未知曲目" }).append('\n')
        if (!req.originalArtist.isNullOrBlank()) {
            sb.append("原唱歌手：").append(req.originalArtist).append('\n')
        }
        if (req.referenceLyrics.isNotBlank()) {
            sb.append("\n【用户提供的原唱参考歌词（仅作参考，请以实际听到的唱词与笑场/MC 顺序为准）】\n")
            sb.append(req.referenceLyrics.trim()).append('\n')
        }
        if (!transcript.isNullOrBlank()) {
            sb.append("\n【ASR 音频听写草稿】\n")
            sb.append(transcript.trim()).append('\n')
        }
        sb.append("\n请严格按要求仅输出纯 JSON 数组，不要包含时间戳或多余解释文字。")
        return sb.toString()
    }

    fun postOpenAiStream(
        context: Context,
        endpoint: String,
        apiKey: String,
        proxyUrl: String?,
        payload: JSONObject,
        isCancelled: () -> Boolean,
        onCharsProgress: (Int) -> Unit
    ): String {
        var conn: HttpURLConnection? = null
        try {
            conn = openConnection(context, endpoint, proxyUrl).apply {
                requestMethod = "POST"
                connectTimeout = 20000
                readTimeout = 180000
                doOutput = true
                setRequestProperty("Authorization", "Bearer $apiKey")
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Accept", "text/event-stream, application/json")
                setRequestProperty("Connection", "close")
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            if (code !in 200..299) {
                val errBody = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                throw IllegalStateException("LLM 接口返回 HTTP $code：${errBody.take(240)}")
            }
            val ct = conn.contentType?.lowercase(Locale.US).orEmpty()
            val accumulated = StringBuilder()
            val nonSse = StringBuilder()
            BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { reader ->
                var line = reader.readLine()
                while (line != null) {
                    if (isCancelled()) throw InterruptedException("任务已取消")
                    val trimmed = line.trim()
                    if (trimmed.startsWith("data:")) {
                        val data = trimmed.removePrefix("data:").trim()
                        if (data == "[DONE]") break
                        runCatching {
                            val obj = JSONObject(data)
                            val delta = obj.optJSONArray("choices")
                                ?.optJSONObject(0)
                                ?.optJSONObject("delta")
                            val content = delta?.optString("content").orEmpty()
                            if (content.isNotEmpty()) {
                                accumulated.append(content)
                                onCharsProgress(accumulated.length)
                            }
                        }
                    } else if (!ct.contains("event-stream") && trimmed.isNotEmpty()) {
                        nonSse.append(line).append('\n')
                    }
                    line = reader.readLine()
                }
            }
            if (accumulated.isNotEmpty()) return accumulated.toString()
            // Fallback for non-streaming JSON response
            val fallbackRaw = nonSse.toString().trim()
            val obj = runCatching { JSONObject(fallbackRaw) }.getOrNull()
            val msgContent = obj?.optJSONArray("choices")
                ?.optJSONObject(0)
                ?.optJSONObject("message")
                ?.optString("content")
            if (!msgContent.isNullOrBlank()) return msgContent
            throw IllegalStateException("LLM 未返回有效文本内容")
        } finally {
            conn?.disconnect()
        }
    }

    fun postGeminiAudio(
        context: Context,
        req: ByokJobRequest,
        mp3File: File
    ): String {
        val base = req.mmBaseUrl.trimEnd('/')
        val encodedKey = URLEncoder.encode(req.mmApiKey, "UTF-8")
        val endpoint = "$base/models/${req.mmModel}:generateContent?key=$encodedKey"
        val b64 = Base64.encodeToString(mp3File.readBytes(), Base64.NO_WRAP)
        val payload = JSONObject()
            .put(
                "systemInstruction",
                JSONObject().put("parts", JSONArray().put(JSONObject().put("text", req.skillPrompt)))
            )
            .put(
                "contents",
                JSONArray().put(
                    JSONObject()
                        .put("role", "user")
                        .put(
                            "parts",
                            JSONArray()
                                .put(
                                    JSONObject().put(
                                        "inlineData",
                                        JSONObject()
                                            .put("mimeType", "audio/mpeg")
                                            .put("data", b64)
                                    )
                                )
                                .put(JSONObject().put("text", buildUserContext(req, null)))
                        )
                )
            )
            .put("generationConfig", JSONObject().put("temperature", 0.2))

        var conn: HttpURLConnection? = null
        try {
            conn = openConnection(context, endpoint, req.proxyUrl).apply {
                requestMethod = "POST"
                connectTimeout = 25000
                readTimeout = 240000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Connection", "close")
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val raw = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code !in 200..299) {
                throw IllegalStateException("Gemini 接口返回 HTTP $code：${raw.take(260)}")
            }
            val parts = JSONObject(raw)
                .optJSONArray("candidates")
                ?.optJSONObject(0)
                ?.optJSONObject("content")
                ?.optJSONArray("parts")
                ?: throw IllegalStateException("Gemini 响应缺少 candidates 内容：${raw.take(220)}")
            val sb = StringBuilder()
            for (i in 0 until parts.length()) {
                val t = parts.optJSONObject(i)?.optString("text").orEmpty()
                if (t.isNotEmpty()) {
                    if (sb.isNotEmpty()) sb.append('\n')
                    sb.append(t)
                }
            }
            if (sb.isEmpty()) throw IllegalStateException("Gemini 返回文本为空")
            return sb.toString()
        } finally {
            conn?.disconnect()
        }
    }
}
