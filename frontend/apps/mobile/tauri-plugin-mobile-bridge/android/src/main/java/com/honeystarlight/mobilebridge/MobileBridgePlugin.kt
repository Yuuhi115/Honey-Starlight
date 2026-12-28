package com.honeystarlight.mobilebridge

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONArray
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors

@InvokeArg
class AuthContextArgs {
    var serverUrl: String = ""
    var accessToken: String = ""
    var mediaTicket: String = ""
}

@InvokeArg
class QueueTrackArg {
    var trackId: String = ""
    var title: String = ""
    var artist: String = "HACHI"
    var album: String = ""
    var coverUrl: String? = null
    var localPath: String? = null
    var streamUrl: String? = null
    var durationSec: Int = 0
}

@InvokeArg
class SetQueueAndPlayArgs {
    var queue: List<QueueTrackArg> = emptyList()
    var startIndex: Int = 0
    var playMode: String = "list_loop"
    var speed: Float = 1.0f
}

@InvokeArg
class UpdateQueueArgs {
    var queue: List<QueueTrackArg> = emptyList()
    var activeTrackId: String? = null
}

@InvokeArg
class PlayModeArgs {
    var playMode: String = "list_loop"
}

@InvokeArg
class SeekArgs {
    var positionMs: Long = 0L
}

@InvokeArg
class SpeedArgs {
    var speed: Float = 1.0f
}

@InvokeArg
class StatusBarArgs {
    var isLight: Boolean = true
}

@InvokeArg
class ImagePayloadArgs {
    var fileName: String = "HACHI_Tier_Poster.png"
    var base64Data: String = ""
}

@InvokeArg
class DownloadFileArgs {
    var url: String = ""
    var targetPath: String = ""
}

@InvokeArg
class ProbeUrlArgs {
    var url: String = ""
    var proxyUrl: String? = null
    var useCookies: Boolean = true
    var extractorArgs: String? = null
}

@InvokeArg
class ProxyTestArgs {
    var proxyUrl: String? = null
}

@InvokeArg
class UpdateYtDlpArgs {
    var proxyUrl: String? = null
    var mirrorPrefix: String? = null
}

@InvokeArg
class StartSingleCrawlArgs {
    var url: String = ""
    var qualityMode: String = "m4a_192k"
    var title: String = ""
    var artist: String = "HACHI"
    var originalArtist: String? = null
    var albumTitle: String? = null
    var proxyUrl: String? = null
    var useCookies: Boolean = true
    var extractorArgs: String? = null
}

@InvokeArg
class SliceItemArg {
    var title: String = ""
    var artist: String = "HACHI"
    var originalArtist: String? = null
    var albumTitle: String? = null
    var startSec: Double = 0.0
    var endSec: Double = 0.0
}

@InvokeArg
class StartSliceCrawlArgs {
    var url: String = ""
    var qualityMode: String = "m4a_192k"
    var strategy: String = "auto"
    var slices: List<SliceItemArg> = emptyList()
    var proxyUrl: String? = null
    var useCookies: Boolean = true
    var extractorArgs: String? = null
}

@InvokeArg
class SaveCookiesTextArgs {
    var rawText: String = ""
}

@InvokeArg
class ExportMusicArgs {
    var audioPath: String = ""
    var title: String = ""
}

@TauriPlugin
class MobileBridgePlugin(private val activity: Activity) : Plugin(activity) {

    private val downloadExecutor = Executors.newSingleThreadExecutor()
    private val ioExecutor = Executors.newCachedThreadPool()

    override fun load(webView: WebView) {
        super.load(webView)
        // Default light honey-cream status bar on cold start
        SystemHelpers.setStatusBarStyle(activity, true)
        ioExecutor.execute {
            LocalMediaHelpers.cleanupOrphanCrawlTmp(activity.applicationContext)
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                ActivityCompat.requestPermissions(
                    activity,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    1001
                )
            }
        }
    }

    @Command
    fun setAuthContext(invoke: Invoke) {
        val args = invoke.parseArgs(AuthContextArgs::class.java)
        MobileAudioService.authContext = MobileAuthContext(
            serverUrl = args.serverUrl,
            accessToken = args.accessToken,
            mediaTicket = args.mediaTicket
        )
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun setQueueAndPlay(invoke: Invoke) {
        val args = invoke.parseArgs(SetQueueAndPlayArgs::class.java)
        requestNotificationPermissionIfNeeded()
        val tracks = args.queue.map {
            MobileQueueTrack(
                trackId = it.trackId,
                title = it.title,
                artist = it.artist,
                album = it.album,
                coverUrl = it.coverUrl,
                localPath = it.localPath,
                streamUrl = it.streamUrl,
                durationSec = it.durationSec
            )
        }
        MobileAudioService.ensureAndRun(activity) { svc ->
            svc.setQueueAndPlay(tracks, args.startIndex, args.playMode, args.speed)
        }
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun updateQueue(invoke: Invoke) {
        val args = invoke.parseArgs(UpdateQueueArgs::class.java)
        val tracks = args.queue.map {
            MobileQueueTrack(
                trackId = it.trackId,
                title = it.title,
                artist = it.artist,
                album = it.album,
                coverUrl = it.coverUrl,
                localPath = it.localPath,
                streamUrl = it.streamUrl,
                durationSec = it.durationSec
            )
        }
        MobileAudioService.activeService?.updateQueue(tracks, args.activeTrackId)
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun setPlayMode(invoke: Invoke) {
        val args = invoke.parseArgs(PlayModeArgs::class.java)
        MobileAudioService.activeService?.setPlayMode(args.playMode)
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun audioPlay(invoke: Invoke) {
        MobileAudioService.activeService?.play()
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun audioPause(invoke: Invoke) {
        MobileAudioService.activeService?.pause()
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun audioSeek(invoke: Invoke) {
        val args = invoke.parseArgs(SeekArgs::class.java)
        MobileAudioService.activeService?.seekTo(args.positionMs)
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun audioNext(invoke: Invoke) {
        MobileAudioService.activeService?.playNext(userTriggered = true)
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun audioPrevious(invoke: Invoke) {
        MobileAudioService.activeService?.playPrevious()
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun audioSetSpeed(invoke: Invoke) {
        val args = invoke.parseArgs(SpeedArgs::class.java)
        MobileAudioService.activeService?.setSpeed(args.speed)
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun audioStop(invoke: Invoke) {
        MobileAudioService.activeService?.stopPlayback()
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun getAudioState(invoke: Invoke) {
        val snap = MobileAudioService.activeService?.getSnapshot()
        val obj = JSObject()
        if (snap == null) {
            obj.put("trackId", null)
            obj.put("queueIndex", -1)
            obj.put("positionMs", 0L)
            obj.put("durationMs", 0L)
            obj.put("bufferedMs", 0L)
            obj.put("isPlaying", false)
            obj.put("isBuffering", false)
            obj.put("speed", 1.0)
            obj.put("playMode", "list_loop")
            obj.put("error", null)
        } else {
            obj.put("trackId", snap.trackId)
            obj.put("queueIndex", snap.queueIndex)
            obj.put("positionMs", snap.positionMs)
            obj.put("durationMs", snap.durationMs)
            obj.put("bufferedMs", snap.bufferedMs)
            obj.put("isPlaying", snap.isPlaying)
            obj.put("isBuffering", snap.isBuffering)
            obj.put("speed", snap.speed.toDouble())
            obj.put("playMode", snap.playMode)
            obj.put("error", snap.error)
        }
        invoke.resolve(obj)
    }

    @Command
    fun setStatusBarStyle(invoke: Invoke) {
        val args = invoke.parseArgs(StatusBarArgs::class.java)
        SystemHelpers.setStatusBarStyle(activity, args.isLight)
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun saveImageToGallery(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(ImagePayloadArgs::class.java)
            val savedPath = SystemHelpers.savePngToGallery(activity, args.fileName, args.base64Data)
            invoke.resolve(JSObject().put("savedPath", savedPath))
        } catch (e: Exception) {
            invoke.reject("保存至相册失败: ${e.message}")
        }
    }

    @Command
    fun shareImageFile(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(ImagePayloadArgs::class.java)
            SystemHelpers.sharePngImage(activity, args.fileName, args.base64Data)
            invoke.resolve(JSObject().put("ok", true))
        } catch (e: Exception) {
            invoke.reject("调起系统分享失败: ${e.message}")
        }
    }

    @Command
    fun openBatterySettings(invoke: Invoke) {
        try {
            val target = SystemHelpers.openBatterySettings(activity)
            invoke.resolve(JSObject().put("target", target))
        } catch (e: Exception) {
            invoke.reject(e.message ?: "无法打开电池设置")
        }
    }

    @Command
    fun openAutostartSettings(invoke: Invoke) {
        try {
            val target = SystemHelpers.openAutostartSettings(activity)
            invoke.resolve(JSObject().put("target", target))
        } catch (e: Exception) {
            invoke.reject(e.message ?: "无法打开自启动设置")
        }
    }

    @Command
    fun getDeviceInfo(invoke: Invoke) {
        val obj = JSObject()
            .put("manufacturer", Build.MANUFACTURER ?: "")
            .put("model", Build.MODEL ?: "")
            .put("sdkInt", Build.VERSION.SDK_INT)
            .put("isXiaomi", SystemHelpers.isXiaomiDevice())
        invoke.resolve(obj)
    }

    @Command
    fun downloadToFile(invoke: Invoke) {
        val args = invoke.parseArgs(DownloadFileArgs::class.java)
        if (args.url.isBlank() || args.targetPath.isBlank()) {
            invoke.reject("下载参数缺失")
            return
        }
        downloadExecutor.execute {
            val targetFile = File(args.targetPath)
            val tmpFile = File("${args.targetPath}.tmp")
            var conn: HttpURLConnection? = null
            try {
                targetFile.parentFile?.let { if (!it.exists()) it.mkdirs() }
                conn = (URL(args.url).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 15000
                    readTimeout = 30000
                    instanceFollowRedirects = true
                }
                val code = conn.responseCode
                if (code !in 200..299) {
                    invoke.reject("下载失败 (HTTP $code)")
                    return@execute
                }
                var totalBytes = 0L
                conn.inputStream.use { input ->
                    FileOutputStream(tmpFile).use { output ->
                        val buffer = ByteArray(32 * 1024)
                        while (true) {
                            val n = input.read(buffer)
                            if (n <= 0) break
                            output.write(buffer, 0, n)
                            totalBytes += n
                        }
                        output.flush()
                    }
                }
                if (targetFile.exists()) {
                    targetFile.delete()
                }
                if (!tmpFile.renameTo(targetFile)) {
                    tmpFile.copyTo(targetFile, overwrite = true)
                    tmpFile.delete()
                }
                invoke.resolve(JSObject().put("bytes", totalBytes).put("path", targetFile.absolutePath))
            } catch (e: Exception) {
                runCatching { if (tmpFile.exists()) tmpFile.delete() }
                invoke.reject("离线缓存下载失败: ${e.message ?: "网络异常"}")
            } finally {
                conn?.disconnect()
            }
        }
    }

    // ==================== A2.1 Crawler, Cookies & Local Media ====================

    @Command
    fun crawlerGetEngineInfo(invoke: Invoke) {
        val obj = JSObject()
            .put("initialized", CrawlerEngine.isInitialized())
            .put("ytDlpVersion", CrawlerEngine.getYtDlpVersion(activity))
            .put("ffmpegReady", CrawlerEngine.ffmpegBinaryFile(activity).exists())
        invoke.resolve(obj)
    }

    @Command
    fun crawlerProbeUrl(invoke: Invoke) {
        val args = invoke.parseArgs(ProbeUrlArgs::class.java)
        if (args.url.isBlank()) {
            invoke.reject("请输入视频链接")
            return
        }
        ioExecutor.execute {
            try {
                val res = CrawlerEngine.probeUrl(
                    activity.applicationContext,
                    args.url,
                    args.proxyUrl,
                    args.useCookies,
                    args.extractorArgs
                )
                invoke.resolve(JSObject(res.toString()))
            } catch (e: Exception) {
                invoke.reject("解析链接失败：${e.message ?: "请检查链接、代理或 Cookies"}")
            }
        }
    }

    @Command
    fun crawlerTestProxy(invoke: Invoke) {
        val args = invoke.parseArgs(ProxyTestArgs::class.java)
        ioExecutor.execute {
            val res = CrawlerEngine.testProxyConnection(args.proxyUrl)
            invoke.resolve(JSObject(res.toString()))
        }
    }

    @Command
    fun crawlerUpdateYtDlp(invoke: Invoke) {
        val args = invoke.parseArgs(UpdateYtDlpArgs::class.java)
        ioExecutor.execute {
            try {
                val res = CrawlerEngine.updateYtDlpKernel(
                    activity.applicationContext,
                    args.proxyUrl,
                    args.mirrorPrefix
                )
                invoke.resolve(JSObject(res.toString()))
            } catch (e: Exception) {
                invoke.reject("更新 yt-dlp 失败：${e.message ?: "网络异常"}")
            }
        }
    }

    @Command
    fun crawlerStartSingle(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(StartSingleCrawlArgs::class.java)
            if (args.url.isBlank()) {
                invoke.reject("视频链接不能为空")
                return
            }
            requestNotificationPermissionIfNeeded()
            val taskId = "single_${UUID.randomUUID().toString().take(8)}"
            MobileCrawlerService.startJob(
                activity,
                CrawlJobRequest(
                    taskId = taskId,
                    mode = "single",
                    url = args.url.trim(),
                    qualityMode = args.qualityMode,
                    strategy = "auto",
                    proxyUrl = args.proxyUrl,
                    useCookies = args.useCookies,
                    extractorArgs = args.extractorArgs,
                    singleTitle = args.title.trim(),
                    singleArtist = args.artist.trim().ifBlank { "HACHI" },
                    singleOriginalArtist = args.originalArtist?.trim()?.takeIf { it.isNotBlank() },
                    singleAlbumTitle = args.albumTitle?.trim()?.takeIf { it.isNotBlank() },
                    slices = emptyList()
                )
            )
            invoke.resolve(JSObject().put("taskId", taskId))
        } catch (e: Exception) {
            invoke.reject(e.message ?: "启动单曲采集失败")
        }
    }

    @Command
    fun crawlerStartSlice(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(StartSliceCrawlArgs::class.java)
            if (args.url.isBlank() || args.slices.isEmpty()) {
                invoke.reject("链接与切片列表不能为空")
                return
            }
            requestNotificationPermissionIfNeeded()
            val taskId = "slice_${UUID.randomUUID().toString().take(8)}"
            val specs = args.slices.map {
                SliceItemSpec(
                    title = it.title.trim().ifBlank { "未命名切片" },
                    artist = it.artist.trim().ifBlank { "HACHI" },
                    originalArtist = it.originalArtist?.trim()?.takeIf { s -> s.isNotBlank() },
                    albumTitle = it.albumTitle?.trim()?.takeIf { s -> s.isNotBlank() },
                    startSec = it.startSec,
                    endSec = it.endSec
                )
            }
            MobileCrawlerService.startJob(
                activity,
                CrawlJobRequest(
                    taskId = taskId,
                    mode = "slice",
                    url = args.url.trim(),
                    qualityMode = args.qualityMode,
                    strategy = args.strategy,
                    proxyUrl = args.proxyUrl,
                    useCookies = args.useCookies,
                    extractorArgs = args.extractorArgs,
                    singleTitle = "",
                    singleArtist = "HACHI",
                    singleOriginalArtist = null,
                    singleAlbumTitle = null,
                    slices = specs
                )
            )
            invoke.resolve(JSObject().put("taskId", taskId))
        } catch (e: Exception) {
            invoke.reject(e.message ?: "启动歌回切片失败")
        }
    }

    @Command
    fun crawlerGetStatus(invoke: Invoke) {
        val json = MobileCrawlerService.getStatusJson()
        invoke.resolve(JSObject(json.toString()))
    }

    @Command
    fun crawlerCancel(invoke: Invoke) {
        MobileCrawlerService.cancelInternal()
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun crawlerReset(invoke: Invoke) {
        MobileCrawlerService.resetCompleted()
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun cookiesGetStatus(invoke: Invoke) {
        val st = LocalMediaHelpers.getCookiesStatus(activity.applicationContext)
        invoke.resolve(JSObject(st.toString()))
    }

    @Command
    fun cookiesSaveText(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(SaveCookiesTextArgs::class.java)
            val st = LocalMediaHelpers.saveCookiesText(activity.applicationContext, args.rawText)
            invoke.resolve(JSObject(st.toString()))
        } catch (e: Exception) {
            invoke.reject(e.message ?: "保存 Cookies 失败")
        }
    }

    @Command
    fun cookiesClear(invoke: Invoke) {
        LocalMediaHelpers.clearCookies(activity.applicationContext)
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun cookiesOpenWebViewLogin(invoke: Invoke) {
        val intent = Intent(activity, YoutubeCookiesActivity::class.java)
        startActivityForResult(invoke, intent, "onCookiesWebViewResult")
    }

    @ActivityCallback
    fun onCookiesWebViewResult(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode == Activity.RESULT_OK) {
            val st = LocalMediaHelpers.getCookiesStatus(activity.applicationContext)
            invoke.resolve(JSObject(st.toString()).put("cancelled", false))
        } else {
            invoke.resolve(JSObject().put("cancelled", true))
        }
    }

    @Command
    fun cookiesPickFile(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("text/plain", "application/octet-stream", "*/*"))
        }
        startActivityForResult(invoke, intent, "onCookiesFilePicked")
    }

    @ActivityCallback
    fun onCookiesFilePicked(invoke: Invoke, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            invoke.resolve(JSObject().put("cancelled", true))
            return
        }
        ioExecutor.execute {
            try {
                val st = LocalMediaHelpers.importCookiesFromUri(activity.applicationContext, uri)
                invoke.resolve(JSObject(st.toString()).put("cancelled", false))
            } catch (e: Exception) {
                invoke.reject("导入 Cookies 文件失败：${e.message}")
            }
        }
    }

    @Command
    fun localPickAudioFiles(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "audio/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        startActivityForResult(invoke, intent, "onAudioFilesPicked")
    }

    @ActivityCallback
    fun onAudioFilesPicked(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            invoke.resolve(JSObject().put("cancelled", true).put("items", JSArray()))
            return
        }
        val uris = mutableListOf<Uri>()
        result.data?.clipData?.let { clip ->
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        }
        if (uris.isEmpty()) {
            result.data?.data?.let { uris.add(it) }
        }
        ioExecutor.execute {
            try {
                val arr = JSONArray()
                for (uri in uris) {
                    arr.put(LocalMediaHelpers.importAudioUriToLocalLibrary(activity.applicationContext, uri))
                }
                val resp = org.json.JSONObject()
                    .put("cancelled", false)
                    .put("items", arr)
                invoke.resolve(JSObject(resp.toString()))
            } catch (e: Exception) {
                invoke.reject("导入本地音频失败：${e.message}")
            }
        }
    }

    @Command
    fun localPickCoverImage(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "image/*"
        }
        startActivityForResult(invoke, intent, "onCoverImagePicked")
    }

    @ActivityCallback
    fun onCoverImagePicked(invoke: Invoke, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            invoke.resolve(JSObject().put("cancelled", true))
            return
        }
        ioExecutor.execute {
            try {
                val coverPath = LocalMediaHelpers.importCoverUriToLocalLibrary(activity.applicationContext, uri)
                invoke.resolve(JSObject().put("cancelled", false).put("coverPath", coverPath))
            } catch (e: Exception) {
                invoke.reject("导入封面失败：${e.message}")
            }
        }
    }

    @Command
    fun localExportToMusic(invoke: Invoke) {
        val args = invoke.parseArgs(ExportMusicArgs::class.java)
        ioExecutor.execute {
            try {
                val exportedPath = LocalMediaHelpers.exportAudioToPublicMusic(
                    activity.applicationContext,
                    args.audioPath,
                    args.title
                )
                invoke.resolve(JSObject().put("exportedPath", exportedPath))
            } catch (e: Exception) {
                invoke.reject("导出音频失败：${e.message}")
            }
        }
    }
}
