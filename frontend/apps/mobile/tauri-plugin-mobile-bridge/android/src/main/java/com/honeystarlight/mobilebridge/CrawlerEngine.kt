package com.honeystarlight.mobilebridge

import android.content.Context
import android.os.StatFs
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

object CrawlerEngine {
    @Volatile
    private var engineReady = false

    @Volatile
    var activeFfmpegProcess: Process? = null

    @Synchronized
    fun ensureInitialized(context: Context, onLog: ((String) -> Unit)? = null) {
        if (engineReady) return
        val appCtx = context.applicationContext
        onLog?.invoke("首次初始化内置 Python / yt-dlp / ffmpeg 运行时...")
        YoutubeDL.getInstance().init(appCtx)
        FFmpeg.getInstance().init(appCtx)
        engineReady = true
        onLog?.invoke("内置采集与转码内核已就绪 (yt-dlp ${getYtDlpVersion(appCtx)})")
    }

    fun isInitialized(): Boolean = engineReady

    fun getYtDlpVersion(context: Context): String {
        val prefs = context.applicationContext.getSharedPreferences("hs_crawler_prefs", Context.MODE_PRIVATE)
        val saved = prefs.getString("ytdlp_version", null)?.trim()
        if (!saved.isNullOrBlank()) return saved
        return runCatching {
            YoutubeDL.getInstance().version(context.applicationContext) ?: "bundled"
        }.getOrDefault("bundled")
    }

    fun ytdlpBinaryFile(context: Context): File {
        val base = File(context.applicationContext.noBackupFilesDir, "youtubedl-android/yt-dlp")
        return File(base, "yt-dlp")
    }

    fun ffmpegBinaryFile(context: Context): File {
        return File(context.applicationContext.applicationInfo.nativeLibraryDir, "libffmpeg.so")
    }

    fun buildLdLibraryPath(context: Context): String {
        val appCtx = context.applicationContext
        val base = File(appCtx.noBackupFilesDir, "youtubedl-android/packages")
        val pyLib = File(base, "python/usr/lib").absolutePath
        val ffLib = File(base, "ffmpeg/usr/lib").absolutePath
        val nativeDir = appCtx.applicationInfo.nativeLibraryDir
        return "$pyLib:$ffLib:$nativeDir"
    }

    fun availableSpaceBytes(dir: File): Long {
        return runCatching {
            val stat = StatFs(dir.absolutePath)
            stat.availableBytes
        }.getOrDefault(Long.MAX_VALUE)
    }

    fun isDirectCnDomain(url: String?): Boolean {
        val lower = url?.trim()?.lowercase(Locale.US).orEmpty()
        if (lower.isBlank()) return false
        return lower.contains("bilibili.com") ||
            lower.contains("b23.tv") ||
            lower.contains("bilivideo.com") ||
            lower.contains("acgvideo.com") ||
            lower.contains("biliapi.net") ||
            lower.contains("music.163.com")
    }

    fun applyCommonRequestOptions(
        context: Context,
        url: String,
        req: YoutubeDLRequest,
        proxyUrl: String?,
        useCookies: Boolean,
        extractorArgs: String?
    ) {
        val directCn = isDirectCnDomain(url)
        req.addOption("--no-playlist")
        req.addOption("--no-mtime")
        req.addOption("--no-update")
        req.addOption("--no-check-certificates")
        if (!directCn) {
            req.addOption("--remote-components", "ejs:github")
            val cleanProxy = proxyUrl?.trim().orEmpty()
            if (cleanProxy.isNotBlank()) {
                req.addOption("--proxy", cleanProxy)
            }
            val cookieFile = LocalMediaHelpers.cookiesFile(context)
            val hasCookies = useCookies && cookieFile.exists() && cookieFile.length() > 20L
            if (hasCookies) {
                req.addOption("--cookies", cookieFile.absolutePath)
            }
        } else {
            // Domestic Bilibili: strictly direct (no proxy, no YouTube cookies).
            // If user logged into Bilibili locally, pass isolated bili_cookies.txt for higher bitrate audio.
            val lower = url.trim().lowercase(Locale.US)
            if (lower.contains("bilibili.com") || lower.contains("b23.tv")) {
                val biliCookieFile = BilibiliClient.biliCookiesFile(context)
                if (biliCookieFile.exists() && biliCookieFile.length() > 20L) {
                    req.addOption("--cookies", biliCookieFile.absolutePath)
                }
            }
        }
        // Note: For domestic sites (Bilibili etc.), simply omit --proxy, --cookies, and ejs:github.
        // Never pass req.addOption("--proxy", "") because youtubedl-android skips empty values,
        // causing --proxy to swallow the video URL as its argument!
        val customArgs = extractorArgs?.trim().orEmpty()
        if (customArgs.isNotBlank()) {
            req.addOption("--extractor-args", customArgs)
        }
    }

    fun formatFriendlyError(raw: String?): String {
        val text = raw?.trim().orEmpty()
        if (text.isBlank()) return "采集失败，请检查链接、网络或 Cookies"
        val lower = text.lowercase(Locale.US)
        if (
            lower.contains("errno 111") ||
            lower.contains("connection refused") ||
            lower.contains("proxyerror") ||
            lower.contains("unable to connect to proxy")
        ) {
            return "无法连接自定义代理端口（Connection refused）。若已关闭本地代理或改用手机 VPN，请前往「代理 / Cookies」清空自定义代理地址（留空即可跟随系统 VPN）。"
        }
        if (
            lower.contains("found 0 n function possibilities") ||
            lower.contains("signature solving failed") ||
            lower.contains("n challenge solving failed") ||
            lower.contains("the page needs to be reloaded") ||
            lower.contains("older than 90 days")
        ) {
            return "YouTube 签名解析失败（内置 yt-dlp 版本过旧）。请先点击「一键热更新 yt-dlp 内核」后重试。"
        }
        if (lower.contains("http error 412") || lower.contains("code -412") || lower.contains("code -352")) {
            return "触发 B 站临时限流（412/352）：请稍等几分钟或先登录 B 站账号后再试。"
        }
        if (lower.contains("confirm you're not a bot") || lower.contains("confirm you\u2019re not a bot")) {
            return "触发 YouTube 人机验证：请在「代理 / Cookies」中登录提取 Cookies 或切换 VPN 节点后重试。"
        }
        if (lower.contains("private video") || lower.contains("members-only") || lower.contains("sign in")) {
            return "该视频需要登录或会员权限：请在「代理 / Cookies」中内置登录 YouTube 提取 Cookies。"
        }
        val errLines = text.lines()
            .map { it.trim() }
            .filter { it.startsWith("ERROR:", ignoreCase = true) }
        val concise = if (errLines.isNotEmpty()) {
            errLines.joinToString("；") { it.removePrefix("ERROR:").trim() }
        } else {
            text.lines().lastOrNull { it.isNotBlank() } ?: text
        }
        return if (concise.length > 180) "${concise.take(180)}…" else concise
    }

    fun probeUrl(
        context: Context,
        url: String,
        proxyUrl: String?,
        useCookies: Boolean,
        extractorArgs: String?
    ): JSONObject {
        ensureInitialized(context)
        val req = YoutubeDLRequest(url.trim())
        applyCommonRequestOptions(context, url.trim(), req, proxyUrl, useCookies, extractorArgs)
        val info = YoutubeDL.getInstance().getInfo(req)
        return JSONObject()
            .put("title", info.title ?: "")
            .put("uploader", info.uploader ?: "")
            .put("durationSec", info.duration)
            .put("thumbnailUrl", info.thumbnail ?: JSONObject.NULL)
            .put("webpageUrl", info.webpageUrl ?: url.trim())
    }

    fun testProxyConnection(proxyUrl: String?): JSONObject {
        val start = System.currentTimeMillis()
        var conn: HttpURLConnection? = null
        return try {
            val proxy = LocalMediaHelpers.parseProxy(proxyUrl)
            conn = (URL("https://www.youtube.com/generate_204").openConnection(proxy) as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 10000
                readTimeout = 10000
                instanceFollowRedirects = false
            }
            val code = conn.responseCode
            val latency = System.currentTimeMillis() - start
            val ok = code in 200..399
            JSONObject()
                .put("ok", ok)
                .put("latencyMs", latency)
                .put(
                    "message",
                    if (ok) "连通 YouTube 成功（HTTP $code，延迟 ${latency}ms）"
                    else "YouTube 返回 HTTP $code"
                )
        } catch (e: Exception) {
            val latency = System.currentTimeMillis() - start
            JSONObject()
                .put("ok", false)
                .put("latencyMs", latency)
                .put("message", "连接失败：${e.message ?: "请检查手机 VPN 或代理端口"}")
        } finally {
            conn?.disconnect()
        }
    }

    fun updateYtDlpKernel(
        context: Context,
        proxyUrl: String?,
        mirrorPrefix: String?,
        onLog: ((String) -> Unit)? = null
    ): JSONObject {
        ensureInitialized(context, onLog)
        val targetFile = ytdlpBinaryFile(context)
        targetFile.parentFile?.let { if (!it.exists()) it.mkdirs() }

        val officialUrl = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp"
        val cleanMirror = mirrorPrefix?.trim().orEmpty()
        val candidates = if (cleanMirror.isNotBlank()) {
            listOf("${cleanMirror.trimEnd('/')}/$officialUrl", officialUrl)
        } else {
            listOf(officialUrl)
        }

        val proxy = LocalMediaHelpers.parseProxy(proxyUrl)
        val tmpFile = File(targetFile.parentFile, "yt-dlp.update.tmp")
        var lastErr: Exception? = null
        var totalBytes = 0L

        for (downloadUrl in candidates) {
            var conn: HttpURLConnection? = null
            try {
                onLog?.invoke("正在拉取最新 yt-dlp 内核：$downloadUrl")
                conn = (URL(downloadUrl).openConnection(proxy) as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 20000
                    readTimeout = 60000
                    instanceFollowRedirects = true
                    setRequestProperty("User-Agent", "HoneyStarlight-Android/0.2.0")
                }
                val code = conn.responseCode
                if (code !in 200..299) {
                    throw IllegalStateException("HTTP $code")
                }
                totalBytes = 0L
                conn.inputStream.use { input ->
                    FileOutputStream(tmpFile).use { output ->
                        val buf = ByteArray(32 * 1024)
                        while (true) {
                            val n = input.read(buf)
                            if (n <= 0) break
                            output.write(buf, 0, n)
                            totalBytes += n
                        }
                        output.flush()
                    }
                }
                if (totalBytes < 1_000_000L) {
                    throw IllegalStateException("文件体积异常（${totalBytes} bytes）")
                }
                val head = ByteArray(4)
                tmpFile.inputStream().use { it.read(head) }
                val isScriptOrZip = (head[0] == '#'.code.toByte() && head[1] == '!'.code.toByte()) ||
                    (head[0] == 'P'.code.toByte() && head[1] == 'K'.code.toByte())
                if (!isScriptOrZip) {
                    throw IllegalStateException("返回内容不是有效的 yt-dlp 包")
                }
                lastErr = null
                break
            } catch (e: Exception) {
                lastErr = e
                runCatching { if (tmpFile.exists()) tmpFile.delete() }
            } finally {
                conn?.disconnect()
            }
        }

        if (lastErr != null) {
            throw IllegalStateException("拉取最新 yt-dlp 失败：${lastErr.message}")
        }

        try {
            if (targetFile.exists()) targetFile.delete()
            if (!tmpFile.renameTo(targetFile)) {
                tmpFile.copyTo(targetFile, overwrite = true)
                tmpFile.delete()
            }
            targetFile.setReadable(true, false)
            targetFile.setExecutable(true, false)

            val verReq = YoutubeDLRequest(emptyList()).addOption("--version")
            val verRes = runCatching { YoutubeDL.getInstance().execute(verReq).out.trim() }.getOrNull()
            val version = verRes?.takeIf { it.isNotBlank() } ?: getYtDlpVersion(context)
            context.applicationContext
                .getSharedPreferences("hs_crawler_prefs", Context.MODE_PRIVATE)
                .edit()
                .putString("ytdlp_version", version)
                .apply()
            onLog?.invoke("yt-dlp 内核已更新至 $version")
            return JSONObject()
                .put("ok", true)
                .put("version", version)
                .put("bytes", totalBytes)
        } catch (e: Exception) {
            runCatching { if (tmpFile.exists()) tmpFile.delete() }
            throw e
        }
    }

    fun runFfmpegSlice(
        context: Context,
        inputFile: File,
        outputFile: File,
        startSec: Double,
        endSec: Double,
        qualityMode: String,
        onLog: ((String) -> Unit)? = null
    ) {
        val ffmpegBin = ffmpegBinaryFile(context)
        if (!ffmpegBin.exists()) {
            throw IllegalStateException("未找到内置 ffmpeg 二进制文件")
        }
        val startStr = formatSec(startSec)
        val endStr = formatSec(endSec)
        val baseCmd = mutableListOf(
            ffmpegBin.absolutePath,
            "-y",
            "-hide_banner",
            "-loglevel", "error",
            "-ss", startStr,
            "-to", endStr,
            "-i", inputFile.absolutePath,
            "-vn"
        )
        if (qualityMode == "m4a_192k") {
            baseCmd.addAll(listOf("-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", outputFile.absolutePath))
            execFfmpegProcess(context, baseCmd, onLog)
        } else {
            val copyCmd = ArrayList(baseCmd).apply {
                addAll(listOf("-c:a", "copy", outputFile.absolutePath))
            }
            try {
                execFfmpegProcess(context, copyCmd, onLog)
            } catch (_: Exception) {
                onLog?.invoke("无损流复制不兼容，回退高码率 AAC 转码...")
                val fallbackOut = File(outputFile.parentFile, "${outputFile.nameWithoutExtension}.m4a")
                val fallbackCmd = ArrayList(baseCmd).apply {
                    addAll(listOf("-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", fallbackOut.absolutePath))
                }
                execFfmpegProcess(context, fallbackCmd, onLog)
                if (fallbackOut != outputFile && fallbackOut.exists()) {
                    fallbackOut.copyTo(outputFile, overwrite = true)
                    fallbackOut.delete()
                }
            }
        }
    }

    private fun execFfmpegProcess(context: Context, cmd: List<String>, onLog: ((String) -> Unit)?) {
        val pb = ProcessBuilder(cmd)
        pb.redirectErrorStream(true)
        pb.environment()["LD_LIBRARY_PATH"] = buildLdLibraryPath(context)
        val proc = pb.start()
        activeFfmpegProcess = proc
        val output = StringBuilder()
        try {
            BufferedReader(InputStreamReader(proc.inputStream)).use { reader ->
                var line = reader.readLine()
                while (line != null) {
                    if (output.length < 4000) output.append(line).append('\n')
                    line = reader.readLine()
                }
            }
            val code = proc.waitFor()
            if (code != 0) {
                val msg = output.toString().trim().ifBlank { "ffmpeg 退出码 $code" }
                onLog?.invoke("ffmpeg 错误: $msg")
                throw IllegalStateException("ffmpeg 切片失败：$msg")
            }
        } finally {
            if (activeFfmpegProcess === proc) activeFfmpegProcess = null
            runCatching { proc.destroy() }
        }
    }

    fun formatSec(sec: Double): String {
        val safe = sec.coerceAtLeast(0.0)
        val totalMs = (safe * 1000.0).toLong()
        val h = totalMs / 3_600_000L
        val m = (totalMs % 3_600_000L) / 60_000L
        val s = (totalMs % 60_000L) / 1000L
        val ms = totalMs % 1000L
        return if (ms == 0L) {
            String.format(Locale.US, "%02d:%02d:%02d", h, m, s)
        } else {
            String.format(Locale.US, "%02d:%02d:%02d.%03d", h, m, s, ms)
        }
    }
}
