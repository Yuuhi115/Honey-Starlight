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

    fun applyCommonRequestOptions(
        context: Context,
        req: YoutubeDLRequest,
        proxyUrl: String?,
        useCookies: Boolean,
        extractorArgs: String?
    ) {
        req.addOption("--no-playlist")
        req.addOption("--no-mtime")
        req.addOption("--no-check-certificates")
        val cleanProxy = proxyUrl?.trim().orEmpty()
        if (cleanProxy.isNotBlank()) {
            req.addOption("--proxy", cleanProxy)
        }
        val cookieFile = LocalMediaHelpers.cookiesFile(context)
        val hasCookies = useCookies && cookieFile.exists() && cookieFile.length() > 20L
        if (hasCookies) {
            req.addOption("--cookies", cookieFile.absolutePath)
        }
        val customArgs = extractorArgs?.trim().orEmpty()
        if (customArgs.isNotBlank()) {
            req.addOption("--extractor-args", customArgs)
        }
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
        applyCommonRequestOptions(context, req, proxyUrl, useCookies, extractorArgs)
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
        val downloadUrl = if (cleanMirror.isNotBlank()) {
            "${cleanMirror.trimEnd('/')}/$officialUrl"
        } else {
            officialUrl
        }
        onLog?.invoke("正在拉取最新 yt-dlp 内核：$downloadUrl")

        val proxy = LocalMediaHelpers.parseProxy(proxyUrl)
        val tmpFile = File(targetFile.parentFile, "yt-dlp.update.tmp")
        var conn: HttpURLConnection? = null
        try {
            conn = (URL(downloadUrl).openConnection(proxy) as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 20000
                readTimeout = 60000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "HoneyStarlight-Android/0.2.0")
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("下载 yt-dlp 失败 (HTTP $code)")
            }
            var totalBytes = 0L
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
                throw IllegalStateException("下载的文件体积异常（${totalBytes} bytes），可能被镜像页拦截")
            }
            val head = ByteArray(4)
            tmpFile.inputStream().use { it.read(head) }
            val isScriptOrZip = (head[0] == '#'.code.toByte() && head[1] == '!'.code.toByte()) ||
                (head[0] == 'P'.code.toByte() && head[1] == 'K'.code.toByte())
            if (!isScriptOrZip) {
                throw IllegalStateException("下载内容不是有效的 yt-dlp 可执行包（可能返回了 HTML）")
            }

            if (targetFile.exists()) targetFile.delete()
            if (!tmpFile.renameTo(targetFile)) {
                tmpFile.copyTo(targetFile, overwrite = true)
                tmpFile.delete()
            }
            targetFile.setReadable(true, false)
            targetFile.setExecutable(true, false)

            // Verify real version by running --version via YoutubeDL
            val verReq = YoutubeDLRequest(emptyList()).addOption("--version")
            val verRes = runCatching { YoutubeDL.getInstance().execute(verReq).out.trim() }.getOrNull()
            val version = verRes?.takeIf { it.isNotBlank() } ?: getYtDlpVersion(context)
            onLog?.invoke("yt-dlp 内核已更新至 $version")
            return JSONObject()
                .put("ok", true)
                .put("version", version)
                .put("bytes", totalBytes)
        } catch (e: Exception) {
            runCatching { if (tmpFile.exists()) tmpFile.delete() }
            throw e
        } finally {
            conn?.disconnect()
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
