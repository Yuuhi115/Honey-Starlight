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
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import kotlin.math.roundToInt

data class SliceItemSpec(
    val title: String,
    val artist: String,
    val originalArtist: String?,
    val albumTitle: String?,
    val startSec: Double,
    val endSec: Double
)

data class BatchItemSpec(
    val url: String,
    val title: String,
    val artist: String,
    val originalArtist: String?,
    val albumTitle: String?
)

data class CrawlJobRequest(
    val taskId: String,
    val mode: String, // "single" | "slice" | "batch"
    val url: String,
    val qualityMode: String, // "m4a_192k" | "original"
    val strategy: String, // "auto" | "full_audio" | "sections"
    val proxyUrl: String?,
    val useCookies: Boolean,
    val extractorArgs: String?,
    val singleTitle: String,
    val singleArtist: String,
    val singleOriginalArtist: String?,
    val singleAlbumTitle: String?,
    val slices: List<SliceItemSpec>,
    val batchItems: List<BatchItemSpec> = emptyList(),
    val batchPlaylistName: String? = null
)

class MobileCrawlerService : Service() {

    private val workerExecutor = Executors.newSingleThreadExecutor()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL) {
            cancelInternal()
            return START_NOT_STICKY
        }

        val job = pendingJob
        if (job == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        pendingJob = null

        promoteForeground("准备开始采集任务...", 0)

        workerExecutor.execute {
            runJobWithLocks(job)
        }
        return START_NOT_STICKY
    }

    private fun runJobWithLocks(job: CrawlJobRequest) {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        val wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HoneyStarlight:CrawlerWakeLock")
        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        val wifiLock = wm?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "HoneyStarlight:CrawlerWifiLock")

        runCatching { wakeLock.acquire(45 * 60 * 1000L) }
        runCatching { wifiLock?.acquire() }

        val jobTmpDir = File(LocalMediaHelpers.crawlTmpRoot(this), job.taskId)
        try {
            cancelRequested = false
            activeProcessId = job.taskId
            statusCleanedTempBytes = 0L
            statusBatchPlaylistName = job.batchPlaylistName
            logs.clear()
            completedTracks = JSONArray()
            failedItems = JSONArray()
            val expectedTotal = when (job.mode) {
                "slice" -> job.slices.size
                "batch" -> job.batchItems.size
                else -> 1
            }
            updateState(
                active = true,
                taskId = job.taskId,
                mode = job.mode,
                stage = "init",
                percent = 3,
                detail = "初始化内置采集内核...",
                currentIndex = 0,
                totalItems = expectedTotal,
                error = null
            )

            CrawlerEngine.ensureInitialized(this) { appendLog(it) }
            checkCancelled()

            val freeBytes = CrawlerEngine.availableSpaceBytes(LocalMediaHelpers.crawlTmpRoot(this))
            if (freeBytes < 180L * 1024L * 1024L) {
                throw IllegalStateException("手机可用存储空间不足 180MB，请先清理空间后再采集")
            }

            jobTmpDir.mkdirs()
            when (job.mode) {
                "single" -> executeSingleTrack(job, jobTmpDir)
                "batch" -> executeBatchTracks(job, jobTmpDir)
                else -> executeStreamSlices(job, jobTmpDir)
            }

            checkCancelled()
            val remainingBytes = LocalMediaHelpers.dirSizeBytes(jobTmpDir)
            runCatching { jobTmpDir.deleteRecursively() }
            statusCleanedTempBytes += remainingBytes
            val freedMb = String.format(java.util.Locale.US, "%.1f", statusCleanedTempBytes / (1024.0 * 1024.0))
            appendLog("已自动清理临时缓存 ${freedMb} MB")
            val failNote = if (failedItems.length() > 0) "，跳过 ${failedItems.length()} 首异常" else ""
            updateState(
                active = false,
                taskId = job.taskId,
                mode = job.mode,
                stage = "done",
                percent = 100,
                detail = "全部采集完成，共入库 ${completedTracks.length()} 首本地曲目$failNote · 已清理 ${freedMb} MB 临时文件",
                currentIndex = expectedTotal,
                totalItems = expectedTotal,
                error = null
            )
        } catch (e: Exception) {
            val isCancelled = cancelRequested || e is YoutubeDL.CanceledException || e is InterruptedException
            if (isCancelled) {
                appendLog("用户已取消采集任务")
                updateState(
                    active = false,
                    taskId = job.taskId,
                    mode = job.mode,
                    stage = "cancelled",
                    percent = statusPercent,
                    detail = "已取消采集任务",
                    currentIndex = statusCurrentIndex,
                    totalItems = statusTotalItems,
                    error = null
                )
            } else {
                val rawMsg = e.message ?: "采集过程中发生未知错误"
                appendLog("任务失败: $rawMsg")
                val friendly = CrawlerEngine.formatFriendlyError(rawMsg)
                updateState(
                    active = false,
                    taskId = job.taskId,
                    mode = job.mode,
                    stage = "error",
                    percent = statusPercent,
                    detail = "采集失败",
                    currentIndex = statusCurrentIndex,
                    totalItems = statusTotalItems,
                    error = friendly
                )
            }
        } finally {
            activeProcessId = null
            runCatching { jobTmpDir.deleteRecursively() }
            runCatching { if (wakeLock.isHeld) wakeLock.release() }
            runCatching { if (wifiLock?.isHeld == true) wifiLock.release() }
            runCatching { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE) }
            stopSelf()
        }
    }

    private fun executeSingleTrack(job: CrawlJobRequest, tmpDir: File) {
        updateState(true, job.taskId, "single", "downloading", 12, "正在下载音频流与封面...", 0, 1, null)
        val outTemplate = File(tmpDir, "track.%(ext)s").absolutePath
        val req = YoutubeDLRequest(job.url.trim())
        CrawlerEngine.applyCommonRequestOptions(this, job.url.trim(), req, job.proxyUrl, job.useCookies, job.extractorArgs)
        req.addOption("-f", "bestaudio/best")
        req.addOption("--write-thumbnail")
        req.addOption("--convert-thumbnails", "jpg")
        req.addOption("-o", outTemplate)
        if (job.qualityMode == "m4a_192k") {
            req.addOption("-x")
            req.addOption("--audio-format", "m4a")
            req.addOption("--audio-quality", "192K")
        }

        appendLog("开始单曲下载 (${if (job.qualityMode == "m4a_192k") "192k M4A" else "保留原音质"})")
        YoutubeDL.getInstance().execute(req, job.taskId) { progress, _, line ->
            if (!line.isNullOrBlank()) appendLog(line.trim())
            if (progress >= 0f) {
                val pct = (12 + (progress * 0.72f)).roundToInt().coerceIn(12, 84)
                updateState(true, job.taskId, "single", "downloading", pct, "正在下载音频 (${progress.roundToInt()}%)...", 0, 1, null)
            }
        }
        checkCancelled()

        updateState(true, job.taskId, "single", "saving", 88, "正在入库至本机曲库...", 0, 1, null)
        val audioFile = findDownloadedAudio(tmpDir)
            ?: throw IllegalStateException("未找到下载完成的音频文件")
        val thumbFile = findDownloadedThumbnail(tmpDir)

        val record = saveToLocalLibrary(
            audioSrc = audioFile,
            coverSrc = thumbFile,
            title = job.singleTitle.ifBlank { "未命名单曲" },
            artist = job.singleArtist.ifBlank { "HACHI" },
            originalArtist = job.singleOriginalArtist,
            albumTitle = job.singleAlbumTitle,
            sourceUrl = job.url.trim()
        )
        completedTracks.put(record)
        appendLog("已入库本地曲目：${record.optString("title")}")
    }

    private fun executeBatchTracks(job: CrawlJobRequest, tmpDir: File) {
        val total = job.batchItems.size
        if (total == 0) throw IllegalArgumentException("批量采集列表不能为空")

        appendLog("开始串行批量采集（共 $total 首，已开启 2~4 秒礼貌间隔防风控）")

        job.batchItems.forEachIndexed { idx, item ->
            checkCancelled()
            val itemTmp = File(tmpDir, "batch_$idx").apply { mkdirs() }
            val basePct = (8 + (idx.toFloat() / total.toFloat()) * 86f).roundToInt().coerceIn(8, 94)
            val spanPct = (86f / total.toFloat()).coerceAtLeast(1f)
            val label = item.title.ifBlank { "第 ${idx + 1} 首" }
            val shortLabel = if (label.length > 20) "${label.take(20)}…" else label

            updateState(
                active = true,
                taskId = job.taskId,
                mode = "batch",
                stage = "downloading",
                percent = basePct,
                detail = "正在采集 ${idx + 1}/$total：$shortLabel",
                currentIndex = idx + 1,
                totalItems = total,
                error = null
            )

            try {
                val outTemplate = File(itemTmp, "track.%(ext)s").absolutePath
                val procId = "${job.taskId}_b$idx"
                activeProcessId = procId
                val req = YoutubeDLRequest(item.url.trim())
                CrawlerEngine.applyCommonRequestOptions(
                    this,
                    item.url.trim(),
                    req,
                    job.proxyUrl,
                    job.useCookies,
                    job.extractorArgs
                )
                req.addOption("-f", "bestaudio/best")
                req.addOption("--write-thumbnail")
                req.addOption("--convert-thumbnails", "jpg")
                req.addOption("-o", outTemplate)
                if (job.qualityMode == "m4a_192k") {
                    req.addOption("-x")
                    req.addOption("--audio-format", "m4a")
                    req.addOption("--audio-quality", "192K")
                }

                YoutubeDL.getInstance().execute(req, procId) { progress, _, line ->
                    if (!line.isNullOrBlank()) appendLog(line.trim())
                    if (progress >= 0f) {
                        val pct = (basePct + (progress / 100f) * spanPct * 0.85f).roundToInt().coerceIn(basePct, 96)
                        updateState(
                            true,
                            job.taskId,
                            "batch",
                            "downloading",
                            pct,
                            "正在采集 ${idx + 1}/$total：$shortLabel (${progress.roundToInt()}%)",
                            idx + 1,
                            total,
                            null
                        )
                    }
                }
                checkCancelled()

                val audioFile = findDownloadedAudio(itemTmp)
                    ?: throw IllegalStateException("未找到下载音频文件")
                val thumbFile = findDownloadedThumbnail(itemTmp)

                val record = saveToLocalLibrary(
                    audioSrc = audioFile,
                    coverSrc = thumbFile,
                    title = item.title.ifBlank { "未命名单曲" },
                    artist = item.artist.ifBlank { "HACHI" },
                    originalArtist = item.originalArtist,
                    albumTitle = item.albumTitle,
                    sourceUrl = item.url.trim()
                )
                completedTracks.put(record)
                appendLog("✓ [${idx + 1}/$total] 已入库：${record.optString("title")}")
            } catch (e: Exception) {
                if (cancelRequested || e is YoutubeDL.CanceledException || e is InterruptedException) {
                    throw e
                }
                val rawErr = e.message ?: "下载失败"
                val lower = rawErr.lowercase(java.util.Locale.US)
                // Immediately stop remaining queue if Bilibili anti-bot 412/-352 triggers
                if (lower.contains("412") || lower.contains("-352")) {
                    throw IllegalStateException("触发 B 站临时风控（412/352），已自动暂停剩余队列保护账号；已完成 ${completedTracks.length()} 首入库，请稍后再试。")
                }
                val friendly = CrawlerEngine.formatFriendlyError(rawErr)
                failedItems.put(
                    JSONObject()
                        .put("title", label)
                        .put("url", item.url)
                        .put("reason", friendly)
                )
                appendLog("✗ [${idx + 1}/$total] 跳过「$shortLabel」：$friendly")
            } finally {
                statusCleanedTempBytes += LocalMediaHelpers.dirSizeBytes(itemTmp)
                runCatching { itemTmp.deleteRecursively() }
            }

            // Polite 2.0~4.0s rate-limit pause between tracks
            if (idx < total - 1) {
                val delayMs = kotlin.random.Random.nextLong(2000L, 4000L)
                val endAt = System.currentTimeMillis() + delayMs
                while (System.currentTimeMillis() < endAt) {
                    checkCancelled()
                    Thread.sleep(250L)
                }
            }
        }

        if (completedTracks.length() == 0 && failedItems.length() > 0) {
            val firstReason = failedItems.optJSONObject(0)?.optString("reason") ?: "批量采集全部失败"
            throw IllegalStateException(firstReason)
        }
    }

    private fun executeStreamSlices(job: CrawlJobRequest, tmpDir: File) {
        val total = job.slices.size
        if (total == 0) throw IllegalArgumentException("切片列表不能为空")

        val useSections = (job.strategy == "sections") || (job.strategy == "auto" && total <= 2)
        appendLog("歌回切片策略：${if (useSections) "区间直下 (--download-sections，共 $total 首)" else "整段纯音频 + 本地 ffmpeg 批量切片（共 $total 首）"}")

        if (useSections) {
            // Download thumbnail once (skip media)
            val thumbDir = File(tmpDir, "thumb").apply { mkdirs() }
            runCatching {
                val tReq = YoutubeDLRequest(job.url.trim())
                CrawlerEngine.applyCommonRequestOptions(this, job.url.trim(), tReq, job.proxyUrl, job.useCookies, job.extractorArgs)
                tReq.addOption("--skip-download")
                tReq.addOption("--write-thumbnail")
                tReq.addOption("--convert-thumbnails", "jpg")
                tReq.addOption("-o", File(thumbDir, "cover.%(ext)s").absolutePath)
                YoutubeDL.getInstance().execute(tReq, "${job.taskId}_thumb")
            }
            val thumbFile = findDownloadedThumbnail(thumbDir)

            job.slices.forEachIndexed { idx, slice ->
                checkCancelled()
                val clipDir = File(tmpDir, "clip_$idx").apply { mkdirs() }
                val basePct = 8 + ((idx * 85) / total)
                updateState(true, job.taskId, "slice", "downloading", basePct, "正在区间下载第 ${idx + 1}/$total 首：${slice.title}", idx, total, null)

                val sectionExpr = "*${CrawlerEngine.formatSec(slice.startSec)}-${CrawlerEngine.formatSec(slice.endSec)}"
                val req = YoutubeDLRequest(job.url.trim())
                CrawlerEngine.applyCommonRequestOptions(this, job.url.trim(), req, job.proxyUrl, job.useCookies, job.extractorArgs)
                req.addOption("-f", "bestaudio/best")
                req.addOption("--download-sections", sectionExpr)
                req.addOption("--force-keyframes-at-cuts")
                req.addOption("-o", File(clipDir, "clip.%(ext)s").absolutePath)
                if (job.qualityMode == "m4a_192k") {
                    req.addOption("-x")
                    req.addOption("--audio-format", "m4a")
                    req.addOption("--audio-quality", "192K")
                }

                val procId = "${job.taskId}_s$idx"
                activeProcessId = procId
                YoutubeDL.getInstance().execute(req, procId) { progress, _, line ->
                    if (!line.isNullOrBlank()) appendLog(line.trim())
                    if (progress >= 0f) {
                        val subPct = basePct + ((progress * (85f / total)) / 100f).roundToInt()
                        updateState(true, job.taskId, "slice", "downloading", subPct.coerceIn(8, 94), "下载第 ${idx + 1}/$total 首：${slice.title} (${progress.roundToInt()}%)", idx, total, null)
                    }
                }
                checkCancelled()

                val clipAudio = findDownloadedAudio(clipDir)
                    ?: throw IllegalStateException("第 ${idx + 1} 首「${slice.title}」区间下载未产出音频")
                val rec = saveToLocalLibrary(
                    audioSrc = clipAudio,
                    coverSrc = thumbFile,
                    title = slice.title,
                    artist = slice.artist.ifBlank { "HACHI" },
                    originalArtist = slice.originalArtist,
                    albumTitle = slice.albumTitle,
                    sourceUrl = job.url.trim()
                )
                completedTracks.put(rec)
                runCatching { clipDir.deleteRecursively() }
                appendLog("已完成第 ${idx + 1}/$total 首：${slice.title}")
            }
        } else {
            // Mode A: Download full pure audio once, then slice locally with bundled ffmpeg
            updateState(true, job.taskId, "slice", "downloading", 10, "正在下载歌回整段纯音频...", 0, total, null)
            val req = YoutubeDLRequest(job.url.trim())
            CrawlerEngine.applyCommonRequestOptions(this, job.url.trim(), req, job.proxyUrl, job.useCookies, job.extractorArgs)
            req.addOption("-f", "bestaudio/best")
            req.addOption("--write-thumbnail")
            req.addOption("--convert-thumbnails", "jpg")
            req.addOption("-o", File(tmpDir, "full_source.%(ext)s").absolutePath)

            YoutubeDL.getInstance().execute(req, job.taskId) { progress, _, line ->
                if (!line.isNullOrBlank()) appendLog(line.trim())
                if (progress >= 0f) {
                    val pct = (10 + (progress * 0.48f)).roundToInt().coerceIn(10, 58)
                    updateState(true, job.taskId, "slice", "downloading", pct, "正在下载歌回纯音频 (${progress.roundToInt()}%)...", 0, total, null)
                }
            }
            checkCancelled()

            val sourceAudio = findDownloadedAudio(tmpDir)
                ?: throw IllegalStateException("未找到下载完成的歌回源音频")
            val thumbFile = findDownloadedThumbnail(tmpDir)
            val srcExt = sourceAudio.extension.ifBlank { "m4a" }.lowercase()

            job.slices.forEachIndexed { idx, slice ->
                checkCancelled()
                val pct = 60 + (((idx + 1) * 35) / total)
                updateState(true, job.taskId, "slice", "slicing", pct.coerceIn(60, 96), "正在本地切片第 ${idx + 1}/$total 首：${slice.title}", idx + 1, total, null)

                val outExt = if (job.qualityMode == "m4a_192k") "m4a" else srcExt
                val sliceOut = File(tmpDir, "slice_${idx}.$outExt")
                CrawlerEngine.runFfmpegSlice(
                    context = this,
                    inputFile = sourceAudio,
                    outputFile = sliceOut,
                    startSec = slice.startSec,
                    endSec = slice.endSec,
                    qualityMode = job.qualityMode,
                    onLog = { appendLog(it) }
                )
                val rec = saveToLocalLibrary(
                    audioSrc = sliceOut,
                    coverSrc = thumbFile,
                    title = slice.title,
                    artist = slice.artist.ifBlank { "HACHI" },
                    originalArtist = slice.originalArtist,
                    albumTitle = slice.albumTitle,
                    sourceUrl = job.url.trim()
                )
                completedTracks.put(rec)
                appendLog("切片完成 (${idx + 1}/$total)：${slice.title}")
            }
        }
    }

    private fun saveToLocalLibrary(
        audioSrc: File,
        coverSrc: File?,
        title: String,
        artist: String,
        originalArtist: String?,
        albumTitle: String?,
        sourceUrl: String
    ): JSONObject {
        val id = UUID.randomUUID().toString()
        val ext = audioSrc.extension.ifBlank { "m4a" }.lowercase()
        val destAudio = File(LocalMediaHelpers.localAudioDir(this), "$id.$ext")
        if (!audioSrc.renameTo(destAudio)) {
            audioSrc.copyTo(destAudio, overwrite = true)
            audioSrc.delete()
        }

        var coverPath: String? = null
        if (coverSrc != null && coverSrc.exists() && coverSrc.length() > 0L) {
            val destCover = File(LocalMediaHelpers.localCoversDir(this), "$id.jpg")
            coverSrc.copyTo(destCover, overwrite = true)
            coverPath = destCover.absolutePath
        }

        val durationSec = LocalMediaHelpers.probeDurationSec(destAudio)
        return JSONObject()
            .put("id", id)
            .put("title", title)
            .put("artist", artist)
            .put("album_title", albumTitle?.takeIf { it.isNotBlank() } ?: JSONObject.NULL)
            .put("original_artist", originalArtist?.takeIf { it.isNotBlank() } ?: JSONObject.NULL)
            .put("duration_sec", durationSec)
            .put("audio_path", destAudio.absolutePath)
            .put("cover_path", coverPath ?: JSONObject.NULL)
            .put("file_size_bytes", destAudio.length())
            .put("has_lyrics", false)
            .put("source_url", sourceUrl)
            .put("created_at", Instant.now().toString())
    }

    private fun findDownloadedAudio(dir: File): File? {
        val audioExts = setOf("m4a", "opus", "webm", "mp3", "ogg", "aac", "flac", "wav")
        return dir.listFiles()
            ?.filter { it.isFile && it.length() > 1024L && it.extension.lowercase() in audioExts }
            ?.maxByOrNull { it.length() }
    }

    private fun findDownloadedThumbnail(dir: File): File? {
        val imgExts = setOf("jpg", "jpeg", "png", "webp")
        return dir.listFiles()
            ?.filter { it.isFile && it.length() > 256L && it.extension.lowercase() in imgExts }
            ?.maxByOrNull { it.length() }
    }

    private fun checkCancelled() {
        if (cancelRequested) throw InterruptedException("Task cancelled")
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val existing = nm.getNotificationChannel(CHANNEL_ID)
            if (existing == null) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "歌曲采集与切片任务",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "后台执行 YouTube 单曲下载与歌回本地切片进度"
                    setShowBadge(false)
                }
                nm.createNotificationChannel(ch)
            }
        }
    }

    private fun buildNotification(detail: String, percent: Int): Notification {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val contentPi = if (launchIntent != null) {
            PendingIntent.getActivity(this, 10, launchIntent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        } else null

        val cancelIntent = Intent(this, MobileCrawlerService::class.java).apply { action = ACTION_CANCEL }
        val cancelPi = PendingIntent.getService(
            this,
            11,
            cancelIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Honey & Starlight 采集与切片")
            .setContentText(detail)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(100, percent.coerceIn(0, 100), percent <= 0)
            .setContentIntent(contentPi)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "取消任务", cancelPi)
            .build()
    }

    private fun promoteForeground(detail: String, percent: Int) {
        val notif = buildNotification(detail, percent)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                this,
                NOTIF_ID,
                notif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(NOTIF_ID, notif)
        }
    }

    private fun updateNotification(detail: String, percent: Int) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID, buildNotification(detail, percent))
    }

    private fun updateState(
        active: Boolean,
        taskId: String?,
        mode: String,
        stage: String,
        percent: Int,
        detail: String,
        currentIndex: Int,
        totalItems: Int,
        error: String?
    ) {
        statusActive = active
        statusTaskId = taskId
        statusMode = mode
        statusStage = stage
        statusPercent = percent
        statusDetail = detail
        statusCurrentIndex = currentIndex
        statusTotalItems = totalItems
        statusError = error
        if (active) {
            runCatching { updateNotification(detail, percent) }
        }
    }

    override fun onDestroy() {
        workerExecutor.shutdownNow()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL_ID = "hs_crawler_channel"
        private const val NOTIF_ID = 2042
        private const val ACTION_CANCEL = "com.honeystarlight.mobilebridge.CANCEL_CRAWL"

        @Volatile private var pendingJob: CrawlJobRequest? = null
        @Volatile private var activeProcessId: String? = null
        @Volatile private var cancelRequested: Boolean = false

        @Volatile private var statusActive: Boolean = false
        @Volatile private var statusTaskId: String? = null
        @Volatile private var statusMode: String = "idle"
        @Volatile private var statusStage: String = "idle"
        @Volatile private var statusPercent: Int = 0
        @Volatile private var statusDetail: String = ""
        @Volatile private var statusCurrentIndex: Int = 0
        @Volatile private var statusTotalItems: Int = 0
        @Volatile private var statusCleanedTempBytes: Long = 0L
        @Volatile private var statusBatchPlaylistName: String? = null
        @Volatile private var statusError: String? = null
        @Volatile private var completedTracks: JSONArray = JSONArray()
        @Volatile private var failedItems: JSONArray = JSONArray()
        private val logs = CopyOnWriteArrayList<String>()

        private fun appendLog(line: String) {
            if (line.isBlank()) return
            logs.add(line)
            while (logs.size > 120) {
                logs.removeAt(0)
            }
        }

        fun startJob(context: Context, job: CrawlJobRequest) {
            if (statusActive) {
                throw IllegalStateException("已有采集任务正在运行，请等待完成或先取消")
            }
            pendingJob = job
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, MobileCrawlerService::class.java)
            appCtx.startService(intent)
        }

        fun cancelInternal() {
            cancelRequested = true
            activeProcessId?.let { id ->
                runCatching { YoutubeDL.getInstance().destroyProcessById(id) }
            }
            runCatching { CrawlerEngine.activeFfmpegProcess?.destroy() }
        }

        fun getStatusJson(): JSONObject {
            val logArr = JSONArray()
            logs.forEach { logArr.put(it) }
            return JSONObject()
                .put("active", statusActive)
                .put("taskId", statusTaskId ?: JSONObject.NULL)
                .put("mode", statusMode)
                .put("stage", statusStage)
                .put("percent", statusPercent)
                .put("detail", statusDetail)
                .put("currentIndex", statusCurrentIndex)
                .put("totalItems", statusTotalItems)
                .put("cleanedTempBytes", statusCleanedTempBytes)
                .put("batchPlaylistName", statusBatchPlaylistName ?: JSONObject.NULL)
                .put("error", statusError ?: JSONObject.NULL)
                .put("logs", logArr)
                .put("completedTracks", completedTracks)
                .put("failedItems", failedItems)
        }

        fun resetCompleted() {
            if (!statusActive) {
                statusStage = "idle"
                statusMode = "idle"
                statusPercent = 0
                statusDetail = ""
                statusCleanedTempBytes = 0L
                statusBatchPlaylistName = null
                statusError = null
                completedTracks = JSONArray()
                failedItems = JSONArray()
                logs.clear()
            }
        }
    }
}
