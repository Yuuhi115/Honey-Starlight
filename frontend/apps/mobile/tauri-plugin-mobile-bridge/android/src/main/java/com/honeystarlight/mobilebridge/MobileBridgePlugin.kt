package com.honeystarlight.mobilebridge

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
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

@TauriPlugin
class MobileBridgePlugin(private val activity: Activity) : Plugin(activity) {

    private val downloadExecutor = Executors.newSingleThreadExecutor()

    override fun load(webView: WebView) {
        super.load(webView)
        // Default light honey-cream status bar on cold start
        SystemHelpers.setStatusBarStyle(activity, true)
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
}
