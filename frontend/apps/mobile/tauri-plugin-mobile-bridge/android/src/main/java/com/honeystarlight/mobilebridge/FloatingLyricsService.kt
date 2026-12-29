package com.honeystarlight.mobilebridge

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Renders the system-level transparent click-through Floating Lyrics window via WindowManager,
 * synced directly with MobileAudioService + NativeLyricsSyncStore (works even when WebView is suspended).
 */
class FloatingLyricsService : Service() {

    private lateinit var windowManager: WindowManager
    private val mainHandler = Handler(Looper.getMainLooper())

    private var rootView: LinearLayout? = null
    private var lyricCard: LinearLayout? = null
    private var toolbarRow: LinearLayout? = null
    private var primaryText: OutlinedLyricTextView? = null
    private var secondaryText: OutlinedLyricTextView? = null
    private var tertiaryText: OutlinedLyricTextView? = null
    private var layoutParams: WindowManager.LayoutParams? = null

    private var toolbarVisible = false
    private var currentConfig: FloatingLyricsConfig = FloatingLyricsConfig()
    private var lastRenderedKey: String = ""

    private val hideToolbarRunnable = Runnable {
        toolbarVisible = false
        toolbarRow?.visibility = View.GONE
    }

    private val configListener: (FloatingLyricsConfig) -> Unit = { cfg ->
        currentConfig = cfg
        applyConfigAndRender()
    }

    private val lyricsListener: () -> Unit = {
        lastRenderedKey = ""
        refreshLyricText()
    }

    private val tickRunnable = object : Runnable {
        override fun run() {
            val playing = refreshLyricText()
            val delay = if (playing) 140L else 550L
            mainHandler.postDelayed(this, delay)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        ensureChannel()
        currentConfig = NativeLyricsSyncStore.getConfig(this)
        NativeLyricsSyncStore.addConfigListener(configListener)
        NativeLyricsSyncStore.addLyricsListener(lyricsListener)
        activeInstance = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        currentConfig = NativeLyricsSyncStore.getConfig(this)
        if (!currentConfig.enabled || !Settings.canDrawOverlays(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        applyConfigAndRender()
        mainHandler.removeCallbacks(tickRunnable)
        mainHandler.post(tickRunnable)
        return START_STICKY
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(tickRunnable)
        mainHandler.removeCallbacks(hideToolbarRunnable)
        NativeLyricsSyncStore.removeConfigListener(configListener)
        NativeLyricsSyncStore.removeLyricsListener(lyricsListener)
        removeOverlayView()
        cancelControlNotification()
        if (activeInstance === this) activeInstance = null
        super.onDestroy()
    }

    private fun applyConfigAndRender() {
        val cfg = currentConfig
        if (!cfg.enabled || !Settings.canDrawOverlays(this)) {
            stopSelf()
            return
        }
        postControlNotification(cfg)
        if (cfg.hidden) {
            removeOverlayView()
            return
        }
        if (rootView == null) {
            attachOverlayView(cfg)
        } else {
            updateOverlayParams(cfg)
        }
        applyVisualStyle(cfg)
        lastRenderedKey = ""
        refreshLyricText()
    }

    private fun dp(value: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, resources.displayMetrics).roundToInt()

    private fun buildLayoutFlags(locked: Boolean): Int {
        var flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
        if (locked) {
            flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        }
        return flags
    }

    private fun attachOverlayView(cfg: FloatingLyricsConfig) {
        val screenWidth = resources.displayMetrics.widthPixels
        val targetWidth = (screenWidth * 0.92f).roundToInt().coerceAtMost(dp(420f))

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(4f), dp(2f), dp(4f), dp(2f))
        }

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(14f), dp(9f), dp(14f), dp(9f))
        }

        val pText = OutlinedLyricTextView(this).apply {
            gravity = Gravity.CENTER
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
            typeface = Typeface.DEFAULT_BOLD
            setLineSpacing(dp(2f).toFloat(), 1.05f)
        }
        val sText = OutlinedLyricTextView(this).apply {
            gravity = Gravity.CENTER
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(3f), 0, 0)
        }
        val tText = OutlinedLyricTextView(this).apply {
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(2f), 0, 0)
        }

        card.addView(pText, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))
        card.addView(sText, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))
        card.addView(tText, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))

        val toolbar = buildToolbarRow()
        toolbar.visibility = View.GONE

        container.addView(card, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))
        container.addView(toolbar, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply {
            topMargin = dp(6f)
        })

        installDragAndTapTouchListener(card)

        val params = WindowManager.LayoutParams(
            targetWidth,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            buildLayoutFlags(cfg.locked),
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            x = 0
            y = cfg.posY.coerceIn(dp(24f), (resources.displayMetrics.heightPixels - dp(120f)).coerceAtLeast(dp(60f)))
        }

        try {
            windowManager.addView(container, params)
            rootView = container
            lyricCard = card
            toolbarRow = toolbar
            primaryText = pText
            secondaryText = sText
            tertiaryText = tText
            layoutParams = params
        } catch (_: Exception) {
            removeOverlayView()
        }
    }

    private fun buildToolbarRow(): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(8f), dp(5f), dp(8f), dp(5f))
            background = GradientDrawable().apply {
                setColor(Color.argb(225, 24, 21, 30))
                cornerRadius = dp(20f).toFloat()
                setStroke(dp(1f), Color.argb(65, 245, 176, 65))
            }
        }

        fun makeBtn(label: String, accent: Boolean = false, onClick: () -> Unit): TextView {
            return TextView(this).apply {
                text = label
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                setTextColor(if (accent) Color.parseColor("#F5B041") else Color.WHITE)
                typeface = if (accent) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                setPadding(dp(9f), dp(4f), dp(9f), dp(4f))
                setOnClickListener {
                    scheduleAutoHideToolbar()
                    onClick()
                }
            }
        }

        bar.addView(makeBtn("轨") {
            val nextMode = when (currentConfig.displayMode) {
                "dual_zh" -> "triple"
                "triple" -> "orig"
                "orig" -> "dual_romaji"
                else -> "dual_zh"
            }
            NativeLyricsSyncStore.updateConfig(this) { it.copy(displayMode = nextMode) }
        })
        bar.addView(makeBtn("风格") {
            NativeLyricsSyncStore.updateConfig(this) { cfg ->
                if (cfg.visualStyle == "outline" || cfg.bgOpacity <= 0.02f) {
                    cfg.copy(visualStyle = "glass", bgOpacity = 0.62f)
                } else {
                    cfg.copy(visualStyle = "outline", bgOpacity = 0f)
                }
            }
        })
        bar.addView(makeBtn("A-") {
            NativeLyricsSyncStore.updateConfig(this) { it.copy(fontSizeSp = (it.fontSizeSp - 1).coerceAtLeast(12)) }
        })
        bar.addView(makeBtn("A+") {
            NativeLyricsSyncStore.updateConfig(this) { it.copy(fontSizeSp = (it.fontSizeSp + 1).coerceAtMost(26)) }
        })
        bar.addView(makeBtn("锁定穿透", accent = true) {
            toolbarVisible = false
            toolbarRow?.visibility = View.GONE
            NativeLyricsSyncStore.updateConfig(this) { it.copy(locked = true) }
        })
        bar.addView(makeBtn("×") {
            NativeLyricsSyncStore.updateConfig(this) { it.copy(enabled = false, hidden = false) }
        })
        return bar
    }

    private fun installDragAndTapTouchListener(target: View) {
        var initialY = 0
        var touchStartY = 0f
        var touchStartX = 0f
        var moved = false
        val slop = dp(6f)

        target.setOnTouchListener { _, event ->
            if (currentConfig.locked) return@setOnTouchListener false
            val params = layoutParams ?: return@setOnTouchListener false
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    initialY = params.y
                    touchStartY = event.rawY
                    touchStartX = event.rawX
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dy = (event.rawY - touchStartY).roundToInt()
                    val dx = (event.rawX - touchStartX).roundToInt()
                    if (abs(dy) > slop || abs(dx) > slop) moved = true
                    if (moved) {
                        val maxY = (resources.displayMetrics.heightPixels - dp(100f)).coerceAtLeast(dp(60f))
                        params.y = (initialY + dy).coerceIn(dp(20f), maxY)
                        runCatching { windowManager.updateViewLayout(rootView, params) }
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (moved) {
                        NativeLyricsSyncStore.updateConfig(this) { it.copy(posY = params.y) }
                    } else {
                        toolbarVisible = !toolbarVisible
                        toolbarRow?.visibility = if (toolbarVisible) View.VISIBLE else View.GONE
                        if (toolbarVisible) {
                            scheduleAutoHideToolbar()
                        } else {
                            mainHandler.removeCallbacks(hideToolbarRunnable)
                        }
                    }
                    true
                }
                else -> false
            }
        }
    }

    private fun scheduleAutoHideToolbar() {
        mainHandler.removeCallbacks(hideToolbarRunnable)
        mainHandler.postDelayed(hideToolbarRunnable, 4500L)
    }

    private fun updateOverlayParams(cfg: FloatingLyricsConfig) {
        val params = layoutParams ?: return
        val view = rootView ?: return
        params.flags = buildLayoutFlags(cfg.locked)
        if (cfg.locked && toolbarVisible) {
            toolbarVisible = false
            toolbarRow?.visibility = View.GONE
        }
        runCatching { windowManager.updateViewLayout(view, params) }
    }

    private fun applyVisualStyle(cfg: FloatingLyricsConfig) {
        val card = lyricCard ?: return
        val pText = primaryText ?: return
        val sText = secondaryText ?: return
        val tText = tertiaryText ?: return

        val isOutline = cfg.visualStyle == "outline" || cfg.bgOpacity <= 0.02f
        val textAlpha = (cfg.textOpacity * 255f).roundToInt().coerceIn(90, 255)

        if (isOutline) {
            card.background = null
        } else {
            val bgAlpha = (cfg.bgOpacity * 255f).roundToInt().coerceIn(25, 225)
            card.background = GradientDrawable().apply {
                setColor(Color.argb(bgAlpha, 20, 17, 26))
                cornerRadius = dp(18f).toFloat()
                setStroke(dp(1f), Color.argb((bgAlpha * 0.45f).roundToInt().coerceIn(20, 100), 245, 176, 65))
            }
        }

        val mainSp = cfg.fontSizeSp.toFloat()
        val subSp = (cfg.fontSizeSp - 2.5f).coerceAtLeast(11f)
        val romaSp = (cfg.fontSizeSp - 4f).coerceAtLeast(10f)

        pText.setTextSize(TypedValue.COMPLEX_UNIT_SP, mainSp)
        sText.setTextSize(TypedValue.COMPLEX_UNIT_SP, subSp)
        tText.setTextSize(TypedValue.COMPLEX_UNIT_SP, romaSp)

        pText.setTextColor(Color.argb(textAlpha, 255, 249, 238))
        sText.setTextColor(Color.argb((textAlpha * 0.92f).roundToInt(), 245, 198, 104))
        tText.setTextColor(Color.argb((textAlpha * 0.82f).roundToInt(), 220, 224, 235))

        val strokePx = if (isOutline) dp(2.4f).toFloat() else 0f
        val shadowRadius = if (isOutline) 6f else 3f
        val shadowColor = if (isOutline) Color.argb(230, 0, 0, 0) else Color.argb(140, 0, 0, 0)
        listOf(pText, sText, tText).forEach { tv ->
            tv.strokeEnabled = isOutline
            tv.outlineWidthPx = strokePx
            tv.outlineColor = Color.argb(235, 14, 11, 18)
            tv.setShadowLayer(shadowRadius, 0f, 1.5f, shadowColor)
        }
    }

    private fun refreshLyricText(): Boolean {
        val svc = MobileAudioService.activeService
        val snap = svc?.getSnapshot()
        val track = svc?.getCurrentTrack() ?: NativeLyricsSyncStore.getCurrentTrack()
        val isPlaying = snap?.isPlaying == true

        if (track != null) {
            NativeLyricsSyncStore.ensureLyricsLoaded(this, track.trackId, MobileAudioService.authContext)
        }

        val lyrics = NativeLyricsSyncStore.getActiveLyrics()
        val cfg = currentConfig

        var mainLine = ""
        var subLine: String? = null
        var thirdLine: String? = null

        if (track == null) {
            mainLine = "Honey & Starlight · 等待播放"
        } else if (lyrics == null || lyrics.trackId != track.trackId || lyrics.lines.isEmpty()) {
            mainLine = "♪ ${track.title}"
            subLine = track.artist.ifBlank { null }
        } else {
            val effectiveMs = (snap?.positionMs ?: 0L) + lyrics.offsetMs + NativeLyricsSyncStore.getExtraLocalOffsetMs()
            val idx = NativeLyricsSyncStore.findActiveLineIndex(lyrics.lines, effectiveMs)
            if (idx < 0) {
                mainLine = "♪ ${track.title}"
                subLine = lyrics.lines.firstOrNull()?.text
            } else {
                val active = lyrics.lines[idx]
                mainLine = active.text
                when (cfg.displayMode) {
                    "orig" -> {
                        subLine = null
                        thirdLine = null
                    }
                    "dual_romaji" -> {
                        subLine = active.romaji ?: active.translation
                        thirdLine = null
                    }
                    "triple" -> {
                        subLine = active.translation
                        thirdLine = active.romaji
                    }
                    else -> { // dual_zh
                        subLine = active.translation
                        thirdLine = null
                    }
                }
            }
        }

        val key = "$mainLine|${subLine.orEmpty()}|${thirdLine.orEmpty()}|${cfg.displayMode}"
        if (key != lastRenderedKey) {
            lastRenderedKey = key
            primaryText?.text = mainLine
            if (!subLine.isNullOrBlank()) {
                secondaryText?.text = subLine
                secondaryText?.visibility = View.VISIBLE
            } else {
                secondaryText?.visibility = View.GONE
            }
            if (!thirdLine.isNullOrBlank()) {
                tertiaryText?.text = thirdLine
                tertiaryText?.visibility = View.VISIBLE
            } else {
                tertiaryText?.visibility = View.GONE
            }
        }
        return isPlaying
    }

    private fun removeOverlayView() {
        rootView?.let { view ->
            runCatching { windowManager.removeView(view) }
        }
        rootView = null
        lyricCard = null
        toolbarRow = null
        primaryText = null
        secondaryText = null
        tertiaryText = null
        layoutParams = null
        toolbarVisible = false
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID,
                "全局悬浮歌词控制",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "用于快速解除悬浮歌词点击穿透锁定或临时隐藏悬浮歌词"
                setShowBadge(false)
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun postControlNotification(cfg: FloatingLyricsConfig) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        val lockIntent = Intent(this, FloatingLyricsActionReceiver::class.java).apply {
            action = FloatingLyricsActionReceiver.ACTION_TOGGLE_LOCK
        }
        val lockPi = PendingIntent.getBroadcast(this, 3101, lockIntent, flags)

        val hideIntent = Intent(this, FloatingLyricsActionReceiver::class.java).apply {
            action = FloatingLyricsActionReceiver.ACTION_TOGGLE_HIDE
        }
        val hidePi = PendingIntent.getBroadcast(this, 3102, hideIntent, flags)

        val closeIntent = Intent(this, FloatingLyricsActionReceiver::class.java).apply {
            action = FloatingLyricsActionReceiver.ACTION_CLOSE
        }
        val closePi = PendingIntent.getBroadcast(this, 3103, closeIntent, flags)

        val launchPi = packageManager.getLaunchIntentForPackage(packageName)?.let {
            PendingIntent.getActivity(this, 3100, it, flags)
        }

        val statusTitle = when {
            cfg.hidden -> "悬浮歌词已临时隐藏"
            cfg.locked -> "悬浮歌词已锁定穿透"
            else -> "悬浮歌词运行中"
        }
        val statusText = when {
            cfg.hidden -> "点下方「显示」恢复桌面悬浮歌词"
            cfg.locked -> "当前完全点击穿透，点下方「解锁穿透」即可拖动或调节"
            else -> "轻触桌面歌词可调样式或锁定穿透"
        }

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(statusTitle)
            .setContentText(statusText)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(0, if (cfg.locked) "解锁穿透" else "锁定穿透", lockPi)
            .addAction(0, if (cfg.hidden) "显示歌词" else "隐藏歌词", hidePi)
            .addAction(0, "关闭", closePi)

        if (launchPi != null) {
            builder.setContentIntent(launchPi)
        }

        runCatching { nm.notify(NOTIF_ID, builder.build()) }
    }

    private fun cancelControlNotification() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        runCatching { nm.cancel(NOTIF_ID) }
    }

    companion object {
        private const val CHANNEL_ID = "hs_floating_lyrics_ctrl"
        private const val NOTIF_ID = 3140
        @Volatile private var activeInstance: FloatingLyricsService? = null

        fun syncState(context: Context, config: FloatingLyricsConfig) {
            val appCtx = context.applicationContext
            if (config.enabled && Settings.canDrawOverlays(appCtx)) {
                val intent = Intent(appCtx, FloatingLyricsService::class.java)
                runCatching { appCtx.startService(intent) }
            } else {
                appCtx.stopService(Intent(appCtx, FloatingLyricsService::class.java))
                val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                runCatching { nm?.cancel(NOTIF_ID) }
            }
        }
    }
}
