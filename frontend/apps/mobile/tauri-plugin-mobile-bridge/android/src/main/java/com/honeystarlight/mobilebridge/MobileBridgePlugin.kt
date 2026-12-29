package com.honeystarlight.mobilebridge

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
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
import java.io.IOException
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

@InvokeArg
class NativeHttpRequestArgs {
    var url: String = ""
    var method: String = "GET"
    var headers: Map<String, String> = emptyMap()
    var body: String? = null
    var timeoutMs: Int = 15000
}

@InvokeArg
class StorageModeArgs {
    var mode: String = "internal"
}

@InvokeArg
class KeepScreenOnArgs {
    var enabled: Boolean = false
}

@InvokeArg
class StartByokArgs {
    var mode: String = "multimodal_single"
    var multimodalProvider: String = "gemini"
    var mmBaseUrl: String = ""
    var mmApiKey: String = ""
    var mmModel: String = ""
    var asrBaseUrl: String = ""
    var asrApiKey: String = ""
    var asrModel: String = ""
    var llmBaseUrl: String = ""
    var llmApiKey: String = ""
    var llmModel: String = ""
    var proxyUrl: String? = null
    var skillPrompt: String = ""
    var trackTitle: String = ""
    var originalArtist: String? = null
    var referenceLyrics: String = ""
    var audioFilePath: String? = null
    var audioUrl: String? = null
}

@InvokeArg
class FloatingLyricsUpdateArgs {
    var enabled: Boolean? = null
    var locked: Boolean? = null
    var hidden: Boolean? = null
    var displayMode: String? = null
    var visualStyle: String? = null
    var fontSizeSp: Int? = null
    var bgOpacity: Float? = null
    var textOpacity: Float? = null
    var posY: Int? = null
    var lockScreenLyricsEnabled: Boolean? = null
}

@InvokeArg
class NativeLyricLineArg {
    var timeMs: Long = 0L
    var text: String = ""
    var translation: String? = null
    var romaji: String? = null
}

@InvokeArg
class FloatingLyricsSetArgs {
    var trackId: String = ""
    var offsetMs: Long = 0L
    var localOffsetMs: Long = 0L
    var lines: List<NativeLyricLineArg> = emptyList()
}

@InvokeArg
class BiliSearchArgs {
    var keyword: String = ""
    var page: Int = 1
    var order: String = "totalrank"
}

@InvokeArg
class BiliFavItemsArgs {
    var mediaId: Long = 0L
    var page: Int = 1
    var keyword: String = ""
    var isSeason: Boolean = false
}

@InvokeArg
class BiliVideoPagesArgs {
    var bvid: String = ""
}

@InvokeArg
class BiliOpenWebArgs {
    var keyword: String? = null
}

@InvokeArg
class BatchItemArg {
    var url: String = ""
    var title: String = ""
    var artist: String = "HACHI"
    var originalArtist: String? = null
    var albumTitle: String? = null
}

@InvokeArg
class StartBatchCrawlArgs {
    var qualityMode: String = "m4a_192k"
    var items: List<BatchItemArg> = emptyList()
    var playlistName: String? = null
    var proxyUrl: String? = null
    var useCookies: Boolean = true
    var extractorArgs: String? = null
}

@TauriPlugin
class MobileBridgePlugin(private val activity: Activity) : Plugin(activity) {

    private val downloadExecutor = Executors.newSingleThreadExecutor()
    private val ioExecutor = Executors.newCachedThreadPool()
    @Volatile private var boundWebView: WebView? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun load(webView: WebView) {
        super.load(webView)
        boundWebView = webView
        // Default light honey-cream status bar on cold start
        SystemHelpers.setStatusBarStyle(activity, true)
        ioExecutor.execute {
            val ctx = activity.applicationContext
            LocalMediaHelpers.cleanupOrphanCrawlTmp(ctx)
            // Keep Rust audio cache hint synced with Scheme A storage preference
            LocalMediaHelpers.setStorageMode(ctx, LocalMediaHelpers.getStorageMode(ctx))
        }
        registerNetworkCallback()
        registerBackGestureHandler()
        NativeLyricsSyncStore.addConfigListener {
            activity.runOnUiThread {
                boundWebView?.let { wv ->
                    runCatching {
                        wv.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('hs-floating-lyrics-changed'));",
                            null
                        )
                    }
                }
            }
        }
        val savedOverlayCfg = NativeLyricsSyncStore.getConfig(activity.applicationContext)
        if (savedOverlayCfg.enabled && SystemHelpers.canDrawOverlays(activity.applicationContext)) {
            FloatingLyricsService.syncState(activity.applicationContext, savedOverlayCfg)
        }
        ShareIntentStore.setListener { sharedText ->
            activity.runOnUiThread {
                val safeJson = org.json.JSONObject.quote(sharedText)
                boundWebView?.let { wv ->
                    runCatching {
                        wv.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('hs-shared-text',{detail:{text:$safeJson}}));",
                            null
                        )
                    }
                }
            }
        }
    }

    private fun registerBackGestureHandler() {
        val compActivity = activity as? ComponentActivity ?: return
        val callback = object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val wv = boundWebView
                if (wv == null) {
                    isEnabled = false
                    compActivity.onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                    return
                }
                wv.evaluateJavascript(
                    "(function(){ try { return window.__hsHandleBack ? window.__hsHandleBack() : false; } catch(e) { return false; } })()"
                ) { raw ->
                    val handled = raw?.trim()?.equals("true", ignoreCase = true) == true
                    if (!handled) {
                        isEnabled = false
                        compActivity.onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        }
        compActivity.onBackPressedDispatcher.addCallback(compActivity, callback)
    }

    private fun registerNetworkCallback() {
        val cm = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        if (networkCallback != null) return
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                notifyNetworkState(true)
            }

            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                val online = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                if (online) notifyNetworkState(true)
            }

            override fun onLost(network: Network) {
                val active = cm.activeNetwork
                notifyNetworkState(active != null)
            }
        }
        networkCallback = cb
        runCatching { cm.registerDefaultNetworkCallback(cb) }
    }

    private fun notifyNetworkState(online: Boolean) {
        activity.runOnUiThread {
            boundWebView?.let { wv ->
                runCatching { wv.setNetworkAvailable(online) }
                runCatching {
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('hs-network-changed',{detail:{online:$online}}));",
                        null
                    )
                }
            }
        }
        if (online) {
            MobileAudioService.activeService?.onNetworkRecovered()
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
                val cm = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                val u = URL(args.url)
                conn = ((cm?.activeNetwork?.openConnection(u) ?: u.openConnection()) as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 15000
                    readTimeout = 30000
                    instanceFollowRedirects = true
                    setRequestProperty("Connection", "close")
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
                invoke.reject(CrawlerEngine.formatFriendlyError(e.message))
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

    // ==================== A2.1 Review Fixes: Native HTTP, Scheme A Storage, KeepScreenOn ====================

    @Command
    fun nativeHttpRequest(invoke: Invoke) {
        val args = invoke.parseArgs(NativeHttpRequestArgs::class.java)
        if (args.url.isBlank()) {
            invoke.reject("请求地址为空")
            return
        }
        ioExecutor.execute {
            val method = args.method.uppercase().ifBlank { "GET" }
            val timeout = args.timeoutMs.coerceIn(3000, 60000)
            val cm = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            val canRetry = method == "GET" || method == "HEAD" || method == "DELETE"
            var lastErr: Exception? = null
            val maxAttempts = if (canRetry) 2 else 1

            for (attempt in 1..maxAttempts) {
                var conn: HttpURLConnection? = null
                try {
                    val u = URL(args.url)
                    conn = ((cm?.activeNetwork?.openConnection(u) ?: u.openConnection()) as HttpURLConnection).apply {
                        requestMethod = method
                        connectTimeout = timeout
                        readTimeout = timeout
                        instanceFollowRedirects = true
                        setRequestProperty("Connection", "close")
                        args.headers.forEach { (k, v) ->
                            if (!k.equals("Connection", ignoreCase = true) && !k.equals("Content-Length", ignoreCase = true)) {
                                setRequestProperty(k, v)
                            }
                        }
                    }
                    if (args.body != null && method != "GET" && method != "HEAD") {
                        conn.doOutput = true
                        val payloadBytes = args.body!!.toByteArray(Charsets.UTF_8)
                        conn.outputStream.use { it.write(payloadBytes) }
                    }
                    val status = conn.responseCode
                    val contentType = conn.contentType ?: ""
                    val stream = if (status in 200..399) conn.inputStream else conn.errorStream
                    val bodyText = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                    invoke.resolve(
                        JSObject()
                            .put("status", status)
                            .put("contentType", contentType)
                            .put("body", bodyText)
                    )
                    return@execute
                } catch (e: IOException) {
                    lastErr = e
                    if (attempt < maxAttempts) {
                        runCatching { Thread.sleep(250) }
                    }
                } catch (e: Exception) {
                    invoke.reject("网络请求异常：${e.message ?: "请检查网络连接"}")
                    return@execute
                } finally {
                    conn?.disconnect()
                }
            }
            invoke.reject("无法连接服务器：${lastErr?.message ?: "网络切换中，请稍后重试"}")
        }
    }

    @Command
    fun storageGetInfo(invoke: Invoke) {
        ioExecutor.execute {
            try {
                val info = LocalMediaHelpers.getStorageInfo(activity.applicationContext)
                invoke.resolve(JSObject(info.toString()))
            } catch (e: Exception) {
                invoke.reject("读取存储信息失败：${e.message}")
            }
        }
    }

    @Command
    fun storageSetMode(invoke: Invoke) {
        val args = invoke.parseArgs(StorageModeArgs::class.java)
        ioExecutor.execute {
            try {
                val info = LocalMediaHelpers.setStorageMode(activity.applicationContext, args.mode)
                invoke.resolve(JSObject(info.toString()))
            } catch (e: Exception) {
                invoke.reject("切换存储目录失败：${e.message}")
            }
        }
    }

    @Command
    fun storageClearTemp(invoke: Invoke) {
        ioExecutor.execute {
            try {
                val freed = LocalMediaHelpers.clearAllTempDirs(activity.applicationContext)
                invoke.resolve(JSObject().put("freedBytes", freed))
            } catch (e: Exception) {
                invoke.reject("清理临时文件失败：${e.message}")
            }
        }
    }

    @Command
    fun setKeepScreenOn(invoke: Invoke) {
        val args = invoke.parseArgs(KeepScreenOnArgs::class.java)
        activity.runOnUiThread {
            if (args.enabled) {
                activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
        invoke.resolve(JSObject().put("ok", true))
    }

    // ==================== A2.2 BYOK AI Foreground Service & LRC File Picker ====================

    @Command
    fun byokStartGenerate(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(StartByokArgs::class.java)
            requestNotificationPermissionIfNeeded()
            val taskId = "byok_${UUID.randomUUID().toString().take(8)}"
            MobileByokService.startJob(
                activity,
                ByokJobRequest(
                    taskId = taskId,
                    mode = args.mode.ifBlank { "multimodal_single" },
                    multimodalProvider = args.multimodalProvider.ifBlank { "gemini" },
                    mmBaseUrl = args.mmBaseUrl.trim(),
                    mmApiKey = args.mmApiKey.trim(),
                    mmModel = args.mmModel.trim(),
                    asrBaseUrl = args.asrBaseUrl.trim(),
                    asrApiKey = args.asrApiKey.trim(),
                    asrModel = args.asrModel.trim(),
                    llmBaseUrl = args.llmBaseUrl.trim(),
                    llmApiKey = args.llmApiKey.trim(),
                    llmModel = args.llmModel.trim(),
                    proxyUrl = args.proxyUrl?.trim()?.takeIf { it.isNotBlank() },
                    skillPrompt = args.skillPrompt,
                    trackTitle = args.trackTitle.trim(),
                    originalArtist = args.originalArtist?.trim()?.takeIf { it.isNotBlank() },
                    referenceLyrics = args.referenceLyrics,
                    audioFilePath = args.audioFilePath?.trim()?.takeIf { it.isNotBlank() },
                    audioUrl = args.audioUrl?.trim()?.takeIf { it.isNotBlank() }
                )
            )
            invoke.resolve(JSObject().put("taskId", taskId))
        } catch (e: Exception) {
            invoke.reject(e.message ?: "启动 BYOK AI 任务失败")
        }
    }

    @Command
    fun byokGetStatus(invoke: Invoke) {
        val st = MobileByokService.getStatusJson()
        invoke.resolve(JSObject(st.toString()))
    }

    @Command
    fun byokCancel(invoke: Invoke) {
        MobileByokService.cancelInternal()
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun byokReset(invoke: Invoke) {
        MobileByokService.resetCompleted()
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun lyricsPickLrcFile(invoke: Invoke) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(
                Intent.EXTRA_MIME_TYPES,
                arrayOf("text/plain", "application/octet-stream", "text/*", "*/*")
            )
        }
        startActivityForResult(invoke, intent, "onLrcFilePicked")
    }

    @ActivityCallback
    fun onLrcFilePicked(invoke: Invoke, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            invoke.resolve(JSObject().put("cancelled", true))
            return
        }
        ioExecutor.execute {
            try {
                val filename = runCatching {
                    activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                        if (c.moveToFirst()) c.getString(0) else null
                    }
                }.getOrNull() ?: "lyrics.lrc"
                val content = activity.contentResolver.openInputStream(uri)
                    ?.bufferedReader(Charsets.UTF_8)
                    ?.use { it.readText() }
                    ?: throw IllegalStateException("无法读取歌词文件内容")
                invoke.resolve(
                    JSObject()
                        .put("cancelled", false)
                        .put("filename", filename)
                        .put("content", content)
                )
            } catch (e: Exception) {
                invoke.reject("导入歌词文件失败：${e.message}")
            }
        }
    }

    // ==================== A3 Global Floating Lyrics & Optional Lock-Screen Lyrics ====================

    private fun buildFloatingLyricsStateJson(): JSObject {
        val ctx = activity.applicationContext
        val cfg = NativeLyricsSyncStore.getConfig(ctx)
        val canDraw = SystemHelpers.canDrawOverlays(ctx)
        return JSObject()
            .put("enabled", cfg.enabled && canDraw)
            .put("rawEnabled", cfg.enabled)
            .put("locked", cfg.locked)
            .put("hidden", cfg.hidden)
            .put("displayMode", cfg.displayMode)
            .put("visualStyle", cfg.visualStyle)
            .put("fontSizeSp", cfg.fontSizeSp)
            .put("bgOpacity", cfg.bgOpacity.toDouble())
            .put("textOpacity", cfg.textOpacity.toDouble())
            .put("posY", cfg.posY)
            .put("lockScreenLyricsEnabled", cfg.lockScreenLyricsEnabled)
            .put("canDrawOverlays", canDraw)
            .put("isXiaomi", SystemHelpers.isXiaomiDevice())
            .put("miuiBgStart", SystemHelpers.checkMiuiBgStartStatus(ctx))
            .put("miuiLockScreen", SystemHelpers.checkMiuiLockScreenStatus(ctx))
    }

    @Command
    fun floatingLyricsGetState(invoke: Invoke) {
        invoke.resolve(buildFloatingLyricsStateJson())
    }

    @Command
    fun floatingLyricsUpdateConfig(invoke: Invoke) {
        val args = invoke.parseArgs(FloatingLyricsUpdateArgs::class.java)
        val ctx = activity.applicationContext
        val wantsEnable = args.enabled == true
        if (wantsEnable && !SystemHelpers.canDrawOverlays(ctx)) {
            invoke.reject("NEED_OVERLAY_PERMISSION")
            return
        }
        if (wantsEnable) {
            requestNotificationPermissionIfNeeded()
        }
        val next = NativeLyricsSyncStore.updateConfig(ctx) { cur ->
            val nextStyle = args.visualStyle ?: cur.visualStyle
            val nextBg = args.bgOpacity ?: cur.bgOpacity
            cur.copy(
                enabled = args.enabled ?: cur.enabled,
                locked = args.locked ?: cur.locked,
                hidden = args.hidden ?: if (args.enabled == true) false else cur.hidden,
                displayMode = args.displayMode ?: cur.displayMode,
                visualStyle = nextStyle,
                fontSizeSp = args.fontSizeSp ?: cur.fontSizeSp,
                bgOpacity = nextBg,
                textOpacity = args.textOpacity ?: cur.textOpacity,
                posY = args.posY ?: cur.posY,
                lockScreenLyricsEnabled = args.lockScreenLyricsEnabled ?: cur.lockScreenLyricsEnabled
            )
        }
        FloatingLyricsService.syncState(ctx, next)
        invoke.resolve(buildFloatingLyricsStateJson())
    }

    @Command
    fun floatingLyricsSetLyrics(invoke: Invoke) {
        val args = invoke.parseArgs(FloatingLyricsSetArgs::class.java)
        val mapped = args.lines.map { line ->
            NativeLyricLine(
                timeMs = line.timeMs,
                text = line.text,
                translation = line.translation,
                romaji = line.romaji
            )
        }
        NativeLyricsSyncStore.setLyricsFromFrontend(
            trackId = args.trackId,
            offsetMs = args.offsetMs,
            lines = mapped,
            localOffsetMs = args.localOffsetMs
        )
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun floatingLyricsOpenOverlaySettings(invoke: Invoke) {
        try {
            val target = SystemHelpers.openOverlayPermissionSettings(activity)
            invoke.resolve(JSObject().put("opened", target))
        } catch (e: Exception) {
            invoke.reject(e.message ?: "无法打开悬浮窗权限页")
        }
    }

    @Command
    fun floatingLyricsOpenXiaomiPermSettings(invoke: Invoke) {
        try {
            val target = SystemHelpers.openXiaomiPermissionSettings(activity)
            invoke.resolve(JSObject().put("opened", target))
        } catch (e: Exception) {
            invoke.reject(e.message ?: "无法打开系统权限页")
        }
    }

    // ==================== A4 Bilibili In-App Search, Login, Favorites Batch & Share Receive ====================

    @Command
    fun shareConsumePending(invoke: Invoke) {
        val text = ShareIntentStore.consumePendingText()
        invoke.resolve(JSObject().put("text", text ?: ""))
    }

    @Command
    fun biliGetAccount(invoke: Invoke) {
        ioExecutor.execute {
            try {
                val res = BilibiliClient.getAccountStatus(activity.applicationContext)
                invoke.resolve(JSObject(res.toString()))
            } catch (e: Exception) {
                invoke.reject(e.message ?: "检查 B 站登录态失败")
            }
        }
    }

    @Command
    fun biliOpenLogin(invoke: Invoke) {
        val intent = Intent(activity, BilibiliWebActivity::class.java).apply {
            putExtra("mode", "login")
        }
        startActivityForResult(invoke, intent, "onBiliLoginResult")
    }

    @ActivityCallback
    fun onBiliLoginResult(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            invoke.resolve(JSObject().put("cancelled", true).put("loggedIn", false))
            return
        }
        ioExecutor.execute {
            try {
                val acc = BilibiliClient.getAccountStatus(activity.applicationContext)
                acc.put("cancelled", false)
                invoke.resolve(JSObject(acc.toString()))
            } catch (e: Exception) {
                invoke.reject(e.message ?: "验证 B 站登录态失败")
            }
        }
    }

    @Command
    fun biliLogout(invoke: Invoke) {
        BilibiliClient.clearSession(activity.applicationContext)
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun biliSearch(invoke: Invoke) {
        val args = invoke.parseArgs(BiliSearchArgs::class.java)
        ioExecutor.execute {
            try {
                val res = BilibiliClient.searchVideos(
                    activity.applicationContext,
                    args.keyword,
                    args.page,
                    args.order
                )
                invoke.resolve(JSObject(res.toString()))
            } catch (e: Exception) {
                invoke.reject(e.message ?: "B 站搜索失败")
            }
        }
    }

    @Command
    fun biliGetFavFolders(invoke: Invoke) {
        ioExecutor.execute {
            try {
                val res = BilibiliClient.getFavoriteFolders(activity.applicationContext)
                invoke.resolve(JSObject(res.toString()))
            } catch (e: Exception) {
                invoke.reject(e.message ?: "获取 B 站收藏夹失败")
            }
        }
    }

    @Command
    fun biliGetFavItems(invoke: Invoke) {
        val args = invoke.parseArgs(BiliFavItemsArgs::class.java)
        ioExecutor.execute {
            try {
                val res = BilibiliClient.getFavoriteItems(
                    activity.applicationContext,
                    args.mediaId,
                    args.page,
                    args.keyword,
                    args.isSeason
                )
                invoke.resolve(JSObject(res.toString()))
            } catch (e: Exception) {
                invoke.reject(e.message ?: "获取收藏夹视频失败")
            }
        }
    }

    @Command
    fun biliGetVideoPages(invoke: Invoke) {
        val args = invoke.parseArgs(BiliVideoPagesArgs::class.java)
        ioExecutor.execute {
            try {
                val arr = BilibiliClient.getVideoPages(activity.applicationContext, args.bvid)
                invoke.resolve(JSObject().put("pages", JSArray(arr.toString())))
            } catch (e: Exception) {
                invoke.reject(e.message ?: "获取分 P 列表失败")
            }
        }
    }

    @Command
    fun biliOpenWebBrowse(invoke: Invoke) {
        val args = invoke.parseArgs(BiliOpenWebArgs::class.java)
        val intent = Intent(activity, BilibiliWebActivity::class.java).apply {
            putExtra("mode", "browse")
            putExtra("keyword", args.keyword ?: "")
        }
        startActivityForResult(invoke, intent, "onBiliWebBrowseResult")
    }

    @ActivityCallback
    fun onBiliWebBrowseResult(invoke: Invoke, result: ActivityResult) {
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
            invoke.resolve(JSObject().put("cancelled", true))
            return
        }
        invoke.resolve(
            JSObject()
                .put("cancelled", false)
                .put("action", data.getStringExtra("action") ?: "single")
                .put("bvid", data.getStringExtra("bvid") ?: "")
                .put("url", data.getStringExtra("url") ?: "")
                .put("title", data.getStringExtra("title") ?: "")
        )
    }

    @Command
    fun crawlerStartBatch(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(StartBatchCrawlArgs::class.java)
            if (args.items.isEmpty()) {
                invoke.reject("批量采集列表不能为空")
                return
            }
            requestNotificationPermissionIfNeeded()
            val taskId = "batch_${UUID.randomUUID().toString().take(8)}"
            MobileCrawlerService.startJob(
                activity,
                CrawlJobRequest(
                    taskId = taskId,
                    mode = "batch",
                    url = args.items.first().url.trim(),
                    qualityMode = args.qualityMode.ifBlank { "m4a_192k" },
                    strategy = "auto",
                    proxyUrl = args.proxyUrl?.trim()?.takeIf { it.isNotBlank() },
                    useCookies = args.useCookies,
                    extractorArgs = args.extractorArgs?.trim()?.takeIf { it.isNotBlank() },
                    singleTitle = "",
                    singleArtist = "HACHI",
                    singleOriginalArtist = null,
                    singleAlbumTitle = null,
                    slices = emptyList(),
                    batchItems = args.items.map {
                        BatchItemSpec(
                            url = it.url.trim(),
                            title = it.title.trim(),
                            artist = it.artist.trim().ifBlank { "HACHI" },
                            originalArtist = it.originalArtist?.trim()?.takeIf { s -> s.isNotBlank() },
                            albumTitle = it.albumTitle?.trim()?.takeIf { s -> s.isNotBlank() }
                        )
                    },
                    batchPlaylistName = args.playlistName?.trim()?.takeIf { it.isNotBlank() }
                )
            )
            invoke.resolve(JSObject().put("taskId", taskId))
        } catch (e: Exception) {
            invoke.reject(e.message ?: "启动批量采集失败")
        }
    }
}
