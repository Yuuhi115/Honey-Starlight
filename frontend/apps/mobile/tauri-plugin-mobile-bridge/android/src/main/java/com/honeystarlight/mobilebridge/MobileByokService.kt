package com.honeystarlight.mobilebridge

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Base64
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

data class ByokJobRequest(
    val taskId: String,
    val mode: String,
    val multimodalProvider: String,
    val mmBaseUrl: String,
    val mmApiKey: String,
    val mmModel: String,
    val asrBaseUrl: String,
    val asrApiKey: String,
    val asrModel: String,
    val llmBaseUrl: String,
    val llmApiKey: String,
    val llmModel: String,
    val proxyUrl: String?,
    val skillPrompt: String,
    val trackTitle: String,
    val originalArtist: String?,
    val referenceLyrics: String,
    val audioFilePath: String?,
    val audioUrl: String?
)

data class ByokStageData(
    var status: String = "pending",
    var percent: Int = 0,
    var detail: String = "等待开始"
) {
    fun toJson(): JSONObject = JSONObject()
        .put("status", status)
        .put("percent", percent)
        .put("detail", detail)
}

class MobileByokService : Service() {

    private val executor = Executors.newSingleThreadExecutor()
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL) {
            cancelInternal()
            stopSelf()
            return START_NOT_STICKY
        }

        val req = pendingRequest ?: run {
            stopSelf()
            return START_NOT_STICKY
        }
        pendingRequest = null

        ensureChannel()
        val notif = buildNotification("AI 歌词解析准备中...", req.trackTitle.ifBlank { "BYOK AI" }, 0)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIFICATION_ID, notif)
        }

        acquireLocks()
        executor.execute {
            runJob(req)
            releaseLocks()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        releaseLocks()
        executor.shutdownNow()
        super.onDestroy()
    }

    private fun runJob(req: ByokJobRequest) {
        val workDir = File(LocalMediaHelpers.byokTmpRoot(applicationContext), req.taskId).apply { mkdirs() }
        val twoStep = req.mode == "asr_plus_llm"
        try {
            updateStage("transcode", "active", 10, "正在准备曲目音频...")
            updateNotif("第 1 步：转码与预处理音频", req.trackTitle, 8)
            val sourceAudio = ByokHttpHelper.downloadAudioIfNeeded(
                applicationContext,
                req.audioFilePath,
                req.audioUrl,
                workDir
            ) { cancelledFlag.get() }
            checkCancel()

            if (twoStep) {
                runTwoStep(req, sourceAudio, workDir)
            } else {
                runSingleMultimodal(req, sourceAudio, workDir)
            }
        } catch (e: InterruptedException) {
            markFinished("cancelled", null, "已取消 AI 解析任务")
        } catch (e: Exception) {
            if (cancelledFlag.get()) {
                markFinished("cancelled", null, "已取消 AI 解析任务")
            } else {
                val msg = e.message?.takeIf { it.isNotBlank() } ?: "BYOK AI 解析失败"
                markStageError(msg)
                markFinished("error", null, msg)
            }
        } finally {
            runCatching { workDir.deleteRecursively() }
        }
    }

    private fun runTwoStep(req: ByokJobRequest, sourceAudio: File, workDir: File) {
        updateStage("transcode", "active", 35, "正在转码并切分为 25 秒 16kHz 音频段...")
        val chunks = ByokHttpHelper.transcodeToAsrChunks(applicationContext, sourceAudio, workDir)
        checkCancel()
        updateStage("transcode", "done", 100, "已完成转码与分段（共 ${chunks.size} 段）")

        val segments = mutableListOf<String>()
        val total = chunks.size
        for (i in chunks.indices) {
            checkCancel()
            val idx = i + 1
            val startPct = ((i * 100) / total).coerceIn(3, 99)
            updateStage("asr", "active", startPct, "正在语音转写第 $idx/$total 段...")
            updateNotif("第 2 步：ASR 分段听写 ($idx/$total)", req.trackTitle, 20 + (idx * 45) / total)
            val piece = ByokHttpHelper.callAsrChunk(applicationContext, req, chunks[i], idx, total)
            if (piece.isNotBlank()) {
                segments.add(piece)
                synchronized(stateLock) { asrPreview = segments.joinToString("\n") }
            }
            val donePct = ((idx * 100) / total).coerceIn(0, 100)
            val charCount = segments.sumOf { it.length }
            updateStage(
                "asr",
                if (idx == total) "done" else "active",
                donePct,
                "已完成 $idx/$total 段转写（累计 $charCount 字）"
            )
        }

        val transcript = segments.joinToString("\n").trim()
        if (transcript.isBlank()) {
            throw IllegalStateException("ASR 未能识别到有效人声，请确认音轨或改用单步多模态模型")
        }
        checkCancel()

        updateStage("llm", "active", 8, "正在连接 ${req.llmModel}（流式生成三轨歌词）...")
        updateNotif("第 3 步：AI 流式整理三轨歌词", req.trackTitle, 70)

        val disableThinking = ByokHttpHelper.shouldDisableZhipuThinking(req)
        val payload = JSONObject()
            .put("model", req.llmModel)
            .put("temperature", 0.2)
            .put("stream", true)
            .put(
                "messages",
                JSONArray()
                    .put(JSONObject().put("role", "system").put("content", req.skillPrompt))
                    .put(JSONObject().put("role", "user").put("content", ByokHttpHelper.buildUserContext(req, transcript)))
            )
        if (disableThinking) {
            payload.put("thinking", JSONObject().put("type", "disabled"))
        }

        val rawText = try {
            ByokHttpHelper.postOpenAiStream(
                applicationContext,
                req.llmBaseUrl,
                req.llmApiKey,
                req.proxyUrl,
                payload,
                { cancelledFlag.get() }
            ) { chars ->
                val pct = (12 + (chars * 84) / 3600).coerceIn(12, 96)
                updateStage("llm", "active", pct, "正在流式生成三轨歌词（已输出 $chars 字）...")
                updateNotif("第 3 步：AI 生成中（已输出 $chars 字）", req.trackTitle, 70 + (pct * 28) / 100)
            }
        } catch (e: Exception) {
            val msg = e.message.orEmpty()
            if (disableThinking && msg.lowercase().contains("thinking")) {
                payload.remove("thinking")
                updateStage("llm", "active", 10, "该模型不支持关闭思考，已自动兼容重试...")
                ByokHttpHelper.postOpenAiStream(
                    applicationContext,
                    req.llmBaseUrl,
                    req.llmApiKey,
                    req.proxyUrl,
                    payload,
                    { cancelledFlag.get() }
                ) { chars ->
                    val pct = (12 + (chars * 84) / 3600).coerceIn(12, 96)
                    updateStage("llm", "active", pct, "正在流式生成三轨歌词（已输出 $chars 字）...")
                }
            } else {
                throw e
            }
        }

        updateStage("llm", "done", 100, "三轨歌词生成完成")
        markFinished("done", rawText, null)
    }

    private fun runSingleMultimodal(req: ByokJobRequest, sourceAudio: File, workDir: File) {
        updateStage("transcode", "active", 40, "正在压缩转码音频以适配移动端上传...")
        val compactMp3 = ByokHttpHelper.transcodeToCompactMp3(applicationContext, sourceAudio, workDir)
        checkCancel()
        val kb = compactMp3.length() / 1024L
        updateStage("transcode", "done", 100, "音频预处理完成（${kb} KB）")
        updateStage("asr", "skipped", 100, "单步原生音频模型直连，跳过 ASR 分段")

        updateStage("llm", "active", 15, "正在调用 ${req.mmModel} 直接听写并整理三轨歌词...")
        updateNotif("AI 原生音频听写中...", req.trackTitle, 45)

        val rawText = if (req.multimodalProvider == "gemini") {
            ByokHttpHelper.postGeminiAudio(applicationContext, req, compactMp3)
        } else {
            val b64 = Base64.encodeToString(compactMp3.readBytes(), Base64.NO_WRAP)
            val payload = JSONObject()
                .put("model", req.mmModel)
                .put("temperature", 0.2)
                .put("stream", true)
                .put(
                    "messages",
                    JSONArray()
                        .put(JSONObject().put("role", "system").put("content", req.skillPrompt))
                        .put(
                            JSONObject().put("role", "user").put(
                                "content",
                                JSONArray()
                                    .put(
                                        JSONObject()
                                            .put("type", "input_audio")
                                            .put(
                                                "input_audio",
                                                JSONObject().put("data", b64).put("format", "mp3")
                                            )
                                    )
                                    .put(
                                        JSONObject()
                                            .put("type", "text")
                                            .put("text", ByokHttpHelper.buildUserContext(req, null))
                                    )
                            )
                        )
                )
            ByokHttpHelper.postOpenAiStream(
                applicationContext,
                req.mmBaseUrl,
                req.mmApiKey,
                req.proxyUrl,
                payload,
                { cancelledFlag.get() }
            ) { chars ->
                val pct = (18 + (chars * 78) / 3600).coerceIn(18, 96)
                updateStage("llm", "active", pct, "正在流式生成三轨歌词（已输出 $chars 字）...")
                updateNotif("AI 流式生成中（已输出 $chars 字）", req.trackTitle, 40 + (pct * 55) / 100)
            }
        }

        updateStage("llm", "done", 100, "三轨歌词生成完成")
        markFinished("done", rawText, null)
    }

    private fun checkCancel() {
        if (cancelledFlag.get()) throw InterruptedException("任务已取消")
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "AI 歌词生成任务",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "BYOK AI 歌回三轨歌词后台解析进度"
                }
                nm.createNotificationChannel(ch)
            }
        }
    }

    private fun buildNotification(title: String, subtitle: String, percent: Int): Notification {
        val cancelIntent = Intent(this, MobileByokService::class.java).apply { action = ACTION_CANCEL }
        val cancelPending = PendingIntent.getService(
            this,
            4202,
            cancelIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val contentPending = launchIntent?.let {
            PendingIntent.getActivity(this, 4203, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(100, percent.coerceIn(0, 100), percent <= 0)
            .setContentIntent(contentPending)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "取消解析", cancelPending)
            .build()
    }

    private fun updateNotif(title: String, subtitle: String, percent: Int) {
        val nm = getSystemService(NotificationManager::class.java)
        nm.notify(NOTIFICATION_ID, buildNotification(title, subtitle, percent))
    }

    private fun acquireLocks() {
        runCatching {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HoneyStarlight:ByokWake").apply {
                acquire(20 * 60 * 1000L)
            }
        }
        runCatching {
            val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
            @Suppress("DEPRECATION")
            wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "HoneyStarlight:ByokWifi").apply {
                acquire()
            }
        }
    }

    private fun releaseLocks() {
        runCatching { if (wakeLock?.isHeld == true) wakeLock?.release() }
        wakeLock = null
        runCatching { if (wifiLock?.isHeld == true) wifiLock?.release() }
        wifiLock = null
    }

    companion object {
        private const val CHANNEL_ID = "hs_byok_channel"
        private const val NOTIFICATION_ID = 4202
        private const val ACTION_CANCEL = "com.honeystarlight.mobilebridge.CANCEL_BYOK"

        private val stateLock = Any()
        private val cancelledFlag = AtomicBoolean(false)

        @Volatile private var pendingRequest: ByokJobRequest? = null
        private var taskId: String = ""
        private var state: String = "idle"
        private var mode: String = "multimodal_single"
        private var transcode = ByokStageData()
        private var asr = ByokStageData()
        private var llm = ByokStageData()
        private var asrPreview: String = ""
        private var rawText: String = ""
        private var errorMsg: String? = null

        fun startJob(context: Context, req: ByokJobRequest) {
            synchronized(stateLock) {
                if (state == "running") {
                    throw IllegalStateException("已有 BYOK AI 解析任务正在运行，请等待完成或先取消")
                }
                cancelledFlag.set(false)
                taskId = req.taskId
                state = "running"
                mode = req.mode
                val twoStep = req.mode == "asr_plus_llm"
                transcode = ByokStageData("pending", 0, if (twoStep) "等待转码与 25 秒分段" else "等待音频预处理")
                asr = ByokStageData(
                    if (twoStep) "pending" else "skipped",
                    if (twoStep) 0 else 100,
                    if (twoStep) "等待分段语音识别" else "单步原生音频模型直连"
                )
                llm = ByokStageData("pending", 0, "等待流式三轨歌词生成")
                asrPreview = ""
                rawText = ""
                errorMsg = null
                pendingRequest = req
            }
            val intent = Intent(context.applicationContext, MobileByokService::class.java)
            ContextCompat.startForegroundService(context.applicationContext, intent)
        }

        fun updateStage(stageName: String, status: String, percent: Int, detail: String) {
            synchronized(stateLock) {
                val target = when (stageName) {
                    "transcode" -> transcode
                    "asr" -> asr
                    else -> llm
                }
                target.status = status
                target.percent = percent.coerceIn(0, 100)
                target.detail = detail
            }
        }

        fun markStageError(msg: String) {
            synchronized(stateLock) {
                val target = when {
                    transcode.status == "active" -> transcode
                    asr.status == "active" -> asr
                    else -> llm
                }
                target.status = "error"
                target.detail = msg.take(120)
            }
        }

        fun markFinished(finalState: String, resultText: String?, err: String?) {
            synchronized(stateLock) {
                state = finalState
                if (resultText != null) rawText = resultText
                errorMsg = err
            }
        }

        fun cancelInternal() {
            cancelledFlag.set(true)
            runCatching { ByokHttpHelper.activeFfmpeg?.destroy() }
        }

        fun resetCompleted() {
            synchronized(stateLock) {
                if (state == "running") return
                taskId = ""
                state = "idle"
                transcode = ByokStageData()
                asr = ByokStageData()
                llm = ByokStageData()
                asrPreview = ""
                rawText = ""
                errorMsg = null
            }
        }

        fun getStatusJson(): JSONObject {
            synchronized(stateLock) {
                return JSONObject()
                    .put("taskId", taskId)
                    .put("state", state)
                    .put("active", state == "running")
                    .put("mode", mode)
                    .put("transcode", transcode.toJson())
                    .put("asr", asr.toJson())
                    .put("llm", llm.toJson())
                    .put("asr_preview", asrPreview)
                    .put("raw_text", rawText)
                    .put("error", errorMsg ?: JSONObject.NULL)
            }
        }
    }
}
