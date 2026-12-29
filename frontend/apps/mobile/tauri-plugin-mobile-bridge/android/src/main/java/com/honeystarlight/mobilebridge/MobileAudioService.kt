package com.honeystarlight.mobilebridge

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.random.Random

data class MobileQueueTrack(
    val trackId: String,
    val title: String,
    val artist: String,
    val album: String,
    val coverUrl: String?,
    val localPath: String?,
    val streamUrl: String?,
    val durationSec: Int
)

data class MobileAuthContext(
    val serverUrl: String,
    val accessToken: String,
    val mediaTicket: String
)

data class MobileAudioSnapshot(
    val trackId: String?,
    val queueIndex: Int,
    val positionMs: Long,
    val durationMs: Long,
    val bufferedMs: Long,
    val isPlaying: Boolean,
    val isBuffering: Boolean,
    val speed: Float,
    val playMode: String,
    val error: String?
)

@OptIn(UnstableApi::class)
class MobileAudioService : MediaSessionService() {

    private lateinit var exoPlayer: ExoPlayer
    private lateinit var wrappedPlayer: ForwardingPlayer
    private var mediaSession: MediaSession? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val netExecutor = Executors.newSingleThreadExecutor()

    private val queue = mutableListOf<MobileQueueTrack>()
    @Volatile private var currentIndex: Int = -1
    @Volatile private var playMode: String = "list_loop"
    @Volatile private var playbackSpeed: Float = 1.0f
    @Volatile private var lastError: String? = null
    @Volatile private var hadNetworkError: Boolean = false
    @Volatile private var lastResumePositionMs: Long = 0L
    @Volatile private var loadSeq: Long = 0L

    private val screenOffReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != Intent.ACTION_SCREEN_OFF) return
            val cfg = NativeLyricsSyncStore.getConfig(this@MobileAudioService)
            if (!cfg.lockScreenLyricsEnabled) return
            mainHandler.post {
                if (!exoPlayer.isPlaying || currentIndex !in queue.indices) return@post
                runCatching {
                    val launch = Intent(this@MobileAudioService, LockScreenLyricsActivity::class.java).apply {
                        addFlags(
                            Intent.FLAG_ACTIVITY_NEW_TASK or
                                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                                Intent.FLAG_ACTIVITY_NO_ANIMATION
                        )
                    }
                    startActivity(launch)
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        val audioAttrs = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()

        exoPlayer = ExoPlayer.Builder(this)
            .setAudioAttributes(audioAttrs, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()

        exoPlayer.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_READY) {
                    hadNetworkError = false
                    lastError = null
                } else if (state == Player.STATE_ENDED) {
                    handleTrackEnded()
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                lastError = error.localizedMessage ?: "音频解码或网络流异常"
                hadNetworkError = true
                lastResumePositionMs = exoPlayer.currentPosition.coerceAtLeast(0L)
            }
        })

        wrappedPlayer = object : ForwardingPlayer(exoPlayer) {
            override fun getAvailableCommands(): Player.Commands {
                return super.getAvailableCommands().buildUpon()
                    .add(Player.COMMAND_SEEK_TO_NEXT)
                    .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                    .add(Player.COMMAND_SEEK_TO_PREVIOUS)
                    .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                    .build()
            }

            override fun isCommandAvailable(command: Int): Boolean {
                return when (command) {
                    Player.COMMAND_SEEK_TO_NEXT,
                    Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                    Player.COMMAND_SEEK_TO_PREVIOUS,
                    Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> queue.isNotEmpty()
                    else -> super.isCommandAvailable(command)
                }
            }

            override fun hasNextMediaItem(): Boolean = queue.isNotEmpty()
            override fun hasPreviousMediaItem(): Boolean = queue.isNotEmpty()

            override fun seekToNext() = playNext(userTriggered = true)
            override fun seekToNextMediaItem() = playNext(userTriggered = true)
            override fun seekToPrevious() = playPrevious()
            override fun seekToPreviousMediaItem() = playPrevious()
        }

        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val sessionPendingIntent = if (launchIntent != null) {
            PendingIntent.getActivity(
                this,
                0,
                launchIntent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
        } else null

        val builder = MediaSession.Builder(this, wrappedPlayer)
        if (sessionPendingIntent != null) {
            builder.setSessionActivity(sessionPendingIntent)
        }
        val session = builder.build()
        mediaSession = session
        addSession(session)
        activeService = this

        val screenFilter = IntentFilter(Intent.ACTION_SCREEN_OFF)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(screenOffReceiver, screenFilter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(screenOffReceiver, screenFilter)
        }

        pendingAction?.let { action ->
            pendingAction = null
            action(this)
        }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!isPlaybackOngoing && !exoPlayer.isPlaying && !exoPlayer.playWhenReady) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        if (activeService === this) activeService = null
        runCatching { unregisterReceiver(screenOffReceiver) }
        netExecutor.shutdownNow()
        mediaSession?.let { session ->
            if (isSessionAdded(session)) {
                removeSession(session)
            }
            session.player.release()
            session.release()
        }
        mediaSession = null
        super.onDestroy()
    }

    fun setQueueAndPlay(items: List<MobileQueueTrack>, startIndex: Int, mode: String, speed: Float) {
        mainHandler.post {
            queue.clear()
            queue.addAll(items)
            playMode = mode
            playbackSpeed = speed.coerceIn(0.5f, 2.0f)
            exoPlayer.playbackParameters = PlaybackParameters(playbackSpeed)
            if (queue.isEmpty()) {
                currentIndex = -1
                exoPlayer.stop()
                exoPlayer.clearMediaItems()
                return@post
            }
            val safeIdx = startIndex.coerceIn(0, queue.size - 1)
            playIndexInternal(safeIdx, autoPlay = true)
        }
    }

    fun updateQueue(items: List<MobileQueueTrack>, activeTrackId: String?) {
        mainHandler.post {
            queue.clear()
            queue.addAll(items)
            if (activeTrackId != null) {
                currentIndex = queue.indexOfFirst { it.trackId == activeTrackId }
            } else if (currentIndex >= queue.size) {
                currentIndex = queue.size - 1
            }
        }
    }

    fun setPlayMode(mode: String) {
        playMode = mode
    }

    fun play() {
        mainHandler.post {
            if (exoPlayer.playbackState == Player.STATE_ENDED && currentIndex in queue.indices) {
                exoPlayer.seekTo(0)
            }
            exoPlayer.play()
        }
    }

    fun pause() {
        mainHandler.post { exoPlayer.pause() }
    }

    fun seekTo(positionMs: Long) {
        mainHandler.post { exoPlayer.seekTo(positionMs.coerceAtLeast(0L)) }
    }

    fun setSpeed(speed: Float) {
        playbackSpeed = speed.coerceIn(0.5f, 2.0f)
        mainHandler.post { exoPlayer.playbackParameters = PlaybackParameters(playbackSpeed) }
    }

    fun stopPlayback() {
        mainHandler.post {
            exoPlayer.stop()
            exoPlayer.clearMediaItems()
            currentIndex = -1
            NativeLyricsSyncStore.onTrackChanged(applicationContext, null, authContext)
        }
    }

    fun getCurrentTrack(): MobileQueueTrack? {
        return queue.getOrNull(currentIndex)
    }

    fun playNext(userTriggered: Boolean) {
        mainHandler.post {
            if (queue.isEmpty()) return@post
            val nextIdx = when {
                !userTriggered && playMode == "single_loop" -> currentIndex.coerceAtLeast(0)
                playMode == "shuffle" && queue.size > 1 -> {
                    var pick = Random.nextInt(queue.size)
                    if (pick == currentIndex) pick = (pick + 1) % queue.size
                    pick
                }
                currentIndex + 1 < queue.size -> currentIndex + 1
                playMode == "list_loop" || userTriggered -> 0
                else -> {
                    exoPlayer.pause()
                    return@post
                }
            }
            playIndexInternal(nextIdx, autoPlay = true)
        }
    }

    fun playPrevious() {
        mainHandler.post {
            if (queue.isEmpty()) return@post
            if (exoPlayer.currentPosition > 3500L) {
                exoPlayer.seekTo(0)
                return@post
            }
            val prevIdx = if (currentIndex > 0) currentIndex - 1 else queue.size - 1
            playIndexInternal(prevIdx, autoPlay = true)
        }
    }

    private fun handleTrackEnded() {
        if (queue.isEmpty()) return
        if (playMode == "single_loop") {
            exoPlayer.seekTo(0)
            exoPlayer.play()
        } else {
            playNext(userTriggered = false)
        }
    }

    fun onNetworkRecovered() {
        mainHandler.post {
            if (!hadNetworkError || currentIndex !in queue.indices) return@post
            val current = queue[currentIndex]
            // Only auto-reconnect cloud streams
            val isLocal = !current.localPath.isNullOrBlank() && File(current.localPath).exists()
            if (isLocal) return@post
            hadNetworkError = false
            lastError = null
            playIndexInternal(currentIndex, autoPlay = true, resumePositionMs = lastResumePositionMs)
        }
    }

    private fun playIndexInternal(index: Int, autoPlay: Boolean, resumePositionMs: Long = 0L) {
        if (index !in queue.indices) return
        currentIndex = index
        lastError = null
        hadNetworkError = false
        val track = queue[index]
        val seq = ++loadSeq
        NativeLyricsSyncStore.onTrackChanged(applicationContext, track, authContext)

        val localFile = track.localPath?.takeIf { it.isNotBlank() }?.let { File(it) }
        if (localFile != null && localFile.exists()) {
            loadMediaUri(track, Uri.fromFile(localFile), autoPlay, resumePositionMs)
            return
        }
        val presetStream = track.streamUrl?.takeIf { it.isNotBlank() }
        if (presetStream != null && resumePositionMs == 0L) {
            loadMediaUri(track, Uri.parse(presetStream), autoPlay, 0L)
            return
        }

        // Resolve fresh signed play-ticket natively so background/lockscreen advance never stalls
        val auth = authContext
        if (auth == null || auth.serverUrl.isBlank() || auth.accessToken.isBlank()) {
            lastError = "未登录或服务器配置缺失，无法获取播放流"
            return
        }

        netExecutor.execute {
            try {
                val resolvedUrl = fetchPlayTicketStreamUrl(auth, track.trackId)
                mainHandler.post {
                    if (seq != loadSeq) return@post
                    loadMediaUri(track, Uri.parse(resolvedUrl), autoPlay, resumePositionMs)
                }
            } catch (e: Exception) {
                mainHandler.post {
                    if (seq != loadSeq) return@post
                    hadNetworkError = true
                    lastError = "获取播放流失败: ${e.message ?: "网络异常"}"
                }
            }
        }
    }

    private fun loadMediaUri(track: MobileQueueTrack, uri: Uri, autoPlay: Boolean, resumePositionMs: Long = 0L) {
        val metaBuilder = MediaMetadata.Builder()
            .setTitle(track.title)
            .setArtist(track.artist)
            .setAlbumTitle(track.album)
        track.coverUrl?.takeIf { it.isNotBlank() }?.let { cover ->
            metaBuilder.setArtworkUri(Uri.parse(cover))
        }
        val mediaItem = MediaItem.Builder()
            .setMediaId(track.trackId)
            .setUri(uri)
            .setMediaMetadata(metaBuilder.build())
            .build()

        exoPlayer.setMediaItem(mediaItem)
        exoPlayer.playbackParameters = PlaybackParameters(playbackSpeed)
        exoPlayer.prepare()
        if (resumePositionMs > 0L) {
            exoPlayer.seekTo(resumePositionMs)
        }
        if (autoPlay) {
            exoPlayer.play()
        }
    }

    private fun fetchPlayTicketStreamUrl(auth: MobileAuthContext, trackId: String): String {
        val base = auth.serverUrl.trimEnd('/')
        val url = URL("$base/api/v1/tracks/$trackId/play-ticket")
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val conn = ((cm?.activeNetwork?.openConnection(url) ?: url.openConnection()) as HttpURLConnection)
        conn.requestMethod = "POST"
        conn.connectTimeout = 10000
        conn.readTimeout = 12000
        conn.setRequestProperty("Authorization", "Bearer ${auth.accessToken}")
        conn.setRequestProperty("Content-Type", "application/json")
        conn.setRequestProperty("Connection", "close")
        conn.doOutput = true
        conn.outputStream.use { it.write("{}".toByteArray()) }

        val code = conn.responseCode
        val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
            ?.bufferedReader()?.use { it.readText() } ?: ""
        conn.disconnect()
        if (code !in 200..299) {
            throw IllegalStateException("HTTP $code")
        }
        val streamUrl = JSONObject(body).optString("stream_url", "")
        if (streamUrl.isBlank()) throw IllegalStateException("空播放地址")
        return if (streamUrl.startsWith("http://") || streamUrl.startsWith("https://")) {
            streamUrl
        } else {
            val path = if (streamUrl.startsWith("/")) streamUrl else "/$streamUrl"
            "$base$path"
        }
    }

    fun getSnapshot(): MobileAudioSnapshot {
        var snap = MobileAudioSnapshot(
            trackId = queue.getOrNull(currentIndex)?.trackId,
            queueIndex = currentIndex,
            positionMs = 0L,
            durationMs = (queue.getOrNull(currentIndex)?.durationSec ?: 0) * 1000L,
            bufferedMs = 0L,
            isPlaying = false,
            isBuffering = false,
            speed = playbackSpeed,
            playMode = playMode,
            error = lastError
        )
        if (Looper.myLooper() == Looper.getMainLooper()) {
            snap = readPlayerStateOnMain()
        } else {
            val latch = java.util.concurrent.CountDownLatch(1)
            mainHandler.post {
                snap = readPlayerStateOnMain()
                latch.countDown()
            }
            latch.await(250, java.util.concurrent.TimeUnit.MILLISECONDS)
        }
        return snap
    }

    private fun readPlayerStateOnMain(): MobileAudioSnapshot {
        val currentTrack = queue.getOrNull(currentIndex)
        val rawDur = exoPlayer.duration
        val durationMs = if (rawDur != C.TIME_UNSET && rawDur > 0) {
            rawDur
        } else {
            (currentTrack?.durationSec ?: 0) * 1000L
        }
        return MobileAudioSnapshot(
            trackId = currentTrack?.trackId,
            queueIndex = currentIndex,
            positionMs = exoPlayer.currentPosition.coerceAtLeast(0L),
            durationMs = durationMs,
            bufferedMs = exoPlayer.bufferedPosition.coerceAtLeast(0L),
            isPlaying = exoPlayer.isPlaying,
            isBuffering = exoPlayer.playbackState == Player.STATE_BUFFERING,
            speed = playbackSpeed,
            playMode = playMode,
            error = lastError
        )
    }

    companion object {
        @Volatile var activeService: MobileAudioService? = null
        @Volatile var authContext: MobileAuthContext? = null
        @Volatile private var pendingAction: ((MobileAudioService) -> Unit)? = null

        fun ensureAndRun(context: Context, action: (MobileAudioService) -> Unit) {
            val existing = activeService
            if (existing != null) {
                action(existing)
                return
            }
            pendingAction = action
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, MobileAudioService::class.java)
            try {
                // Start as normal service from foreground UI; MediaNotificationManager
                // automatically promotes to foreground service once playback starts.
                appCtx.startService(intent)
            } catch (_: IllegalStateException) {
                ContextCompat.startForegroundService(appCtx, intent)
            }
        }
    }
}
