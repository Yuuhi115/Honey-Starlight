package com.honeystarlight.mobilebridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Optional full-screen lock-screen lyrics overlay (disabled by default in Settings).
 * Auto-finishes when the user unlocks the phone (ACTION_USER_PRESENT) or swipes right.
 */
class LockScreenLyricsActivity : AppCompatActivity() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val imgExecutor = Executors.newSingleThreadExecutor()

    private lateinit var clockText: TextView
    private lateinit var dateText: TextView
    private lateinit var coverView: ImageView
    private lateinit var titleText: TextView
    private lateinit var artistText: TextView
    private lateinit var playBtn: TextView
    private lateinit var lyricsScroll: ScrollView
    private lateinit var lyricsColumn: LinearLayout
    private lateinit var emptyLyricsText: TextView

    private val lineRowViews = mutableListOf<Triple<TextView, TextView?, TextView?>>()
    private var renderedLyricsTrackId: String? = null
    private var renderedLyricsCount: Int = -1
    private var lastActiveIndex: Int = -2
    private var lastCoverUrl: String? = null
    private var userScrollingUntilMs: Long = 0L

    private val unlockReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_USER_PRESENT) {
                finish()
            }
        }
    }

    private val lyricsListener: () -> Unit = {
        renderedLyricsTrackId = null
        updateUiTick()
    }

    private val tickRunnable = object : Runnable {
        override fun run() {
            updateUiTick()
            mainHandler.postDelayed(this, 180L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        setContentView(buildContentView())

        val filter = IntentFilter(Intent.ACTION_USER_PRESENT)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(unlockReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(unlockReceiver, filter)
        }

        NativeLyricsSyncStore.addLyricsListener(lyricsListener)
        updateUiTick()
        mainHandler.post(tickRunnable)
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(tickRunnable)
        NativeLyricsSyncStore.removeLyricsListener(lyricsListener)
        runCatching { unregisterReceiver(unlockReceiver) }
        imgExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun dp(value: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, resources.displayMetrics).roundToInt()

    private fun buildContentView(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(
                    Color.parseColor("#14111B"),
                    Color.parseColor("#211A2B"),
                    Color.parseColor("#131018")
                )
            )
            setPadding(dp(22f), dp(52f), dp(22f), dp(36f))
        }

        // Top Row: Clock + Date + Close
        val topRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val clockCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        clockText = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 40f)
            setTextColor(Color.WHITE)
            typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
        }
        dateText = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setTextColor(Color.argb(180, 235, 226, 214))
        }
        clockCol.addView(clockText)
        clockCol.addView(dateText)

        val closeBtn = TextView(this).apply {
            text = "收起"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            setTextColor(Color.argb(215, 255, 244, 225))
            setPadding(dp(14f), dp(7f), dp(14f), dp(7f))
            background = GradientDrawable().apply {
                setColor(Color.argb(55, 255, 255, 255))
                cornerRadius = dp(18f).toFloat()
            }
            setOnClickListener { finish() }
        }
        topRow.addView(clockCol, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        topRow.addView(closeBtn)
        root.addView(topRow)

        // Track Card
        val trackRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12f), dp(12f), dp(12f), dp(12f))
            background = GradientDrawable().apply {
                setColor(Color.argb(42, 255, 255, 255))
                cornerRadius = dp(20f).toFloat()
                setStroke(dp(1f), Color.argb(45, 245, 176, 65))
            }
        }
        coverView = ImageView(this).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#33293E"))
                cornerRadius = dp(14f).toFloat()
            }
            clipToOutline = true
        }
        val metaCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14f), 0, 0, 0)
        }
        titleText = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16.5f)
            setTextColor(Color.WHITE)
            typeface = Typeface.DEFAULT_BOLD
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        artistText = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            setTextColor(Color.argb(195, 245, 198, 104))
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(3f), 0, 0)
        }
        metaCol.addView(titleText)
        metaCol.addView(artistText)
        trackRow.addView(coverView, LinearLayout.LayoutParams(dp(54f), dp(54f)))
        trackRow.addView(metaCol, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(trackRow, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(20f) })

        // Center Lyrics Area
        val lyricsFrame = FrameLayout(this)
        lyricsScroll = ScrollView(this).apply {
            isVerticalScrollBarEnabled = false
            setOnTouchListener { _, ev ->
                if (ev.actionMasked == MotionEvent.ACTION_DOWN || ev.actionMasked == MotionEvent.ACTION_MOVE) {
                    userScrollingUntilMs = System.currentTimeMillis() + 3000L
                }
                false
            }
        }
        lyricsColumn = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(8f), dp(96f), dp(8f), dp(140f))
        }
        lyricsScroll.addView(lyricsColumn, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        ))

        emptyLyricsText = TextView(this).apply {
            text = "沉浸聆听 HACHI 的声音 ♪"
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTextColor(Color.argb(175, 235, 226, 214))
            visibility = View.GONE
        }

        lyricsFrame.addView(lyricsScroll, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ))
        lyricsFrame.addView(emptyLyricsText, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ))
        root.addView(lyricsFrame, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            0,
            1f
        ).apply {
            topMargin = dp(12f)
            bottomMargin = dp(12f)
        })

        // Transport Controls
        val ctrlRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        val prevBtn = makeControlButton("⏮", false) {
            MobileAudioService.activeService?.playPrevious()
        }
        playBtn = makeControlButton("❚❚", true) {
            val svc = MobileAudioService.activeService ?: return@makeControlButton
            if (svc.getSnapshot().isPlaying) svc.pause() else svc.play()
        }
        val nextBtn = makeControlButton("⏭", false) {
            MobileAudioService.activeService?.playNext(userTriggered = true)
        }
        ctrlRow.addView(prevBtn, LinearLayout.LayoutParams(dp(54f), dp(54f)).apply { marginEnd = dp(24f) })
        ctrlRow.addView(playBtn, LinearLayout.LayoutParams(dp(64f), dp(64f)))
        ctrlRow.addView(nextBtn, LinearLayout.LayoutParams(dp(54f), dp(54f)).apply { marginStart = dp(24f) })
        root.addView(ctrlRow)

        // Swipe Right Hint Bar
        val swipeHint = TextView(this).apply {
            text = "向右滑动退出锁屏歌词  →"
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            setTextColor(Color.argb(175, 255, 244, 225))
            setPadding(dp(16f), dp(14f), dp(16f), dp(10f))
        }
        installSwipeToDismiss(swipeHint)
        root.addView(swipeHint, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(14f) })

        return root
    }

    private fun makeControlButton(symbol: String, primary: Boolean, onClick: () -> Unit): TextView {
        return TextView(this).apply {
            text = symbol
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, if (primary) 22f else 20f)
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(if (primary) Color.parseColor("#E09627") else Color.argb(46, 255, 255, 255))
            }
            setOnClickListener { onClick() }
        }
    }

    private fun installSwipeToDismiss(view: View) {
        var startX = 0f
        val threshold = dp(90f).toFloat()
        view.setOnTouchListener { v, ev ->
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    startX = ev.rawX
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (ev.rawX - startX).coerceAtLeast(0f)
                    v.translationX = dx * 0.45f
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    val dx = ev.rawX - startX
                    if (dx >= threshold || abs(dx) < dp(6f)) {
                        finish()
                    } else {
                        v.animate().translationX(0f).setDuration(160L).start()
                    }
                    true
                }
                else -> false
            }
        }
    }

    private fun updateUiTick() {
        val now = Date()
        clockText.text = SimpleDateFormat("HH:mm", Locale.getDefault()).format(now)
        dateText.text = SimpleDateFormat("M月d日 EEEE", Locale.CHINA).format(now)

        val svc = MobileAudioService.activeService
        val snap = svc?.getSnapshot()
        val track = svc?.getCurrentTrack() ?: NativeLyricsSyncStore.getCurrentTrack()
        playBtn.text = if (snap?.isPlaying == true) "❚❚" else "▶"

        if (track != null) {
            titleText.text = track.title
            artistText.text = track.artist.ifBlank { track.album }
            loadCoverIfChanged(track.coverUrl)
            NativeLyricsSyncStore.ensureLyricsLoaded(this, track.trackId, MobileAudioService.authContext)
        } else {
            titleText.text = "Honey & Starlight"
            artistText.text = "暂无播放中曲目"
        }

        val lyrics = NativeLyricsSyncStore.getActiveLyrics()
        val cfg = NativeLyricsSyncStore.getConfig(this)

        if (track == null || lyrics == null || lyrics.trackId != track.trackId || lyrics.lines.isEmpty()) {
            if (renderedLyricsCount != 0) {
                lyricsColumn.removeAllViews()
                lineRowViews.clear()
                renderedLyricsCount = 0
                renderedLyricsTrackId = track?.trackId
                lastActiveIndex = -2
            }
            emptyLyricsText.visibility = View.VISIBLE
            return
        }

        emptyLyricsText.visibility = View.GONE
        if (renderedLyricsTrackId != lyrics.trackId || renderedLyricsCount != lyrics.lines.size) {
            rebuildLyricsList(lyrics.lines, cfg.displayMode)
            renderedLyricsTrackId = lyrics.trackId
            renderedLyricsCount = lyrics.lines.size
            lastActiveIndex = -2
        }

        val effectiveMs = (snap?.positionMs ?: 0L) + lyrics.offsetMs + NativeLyricsSyncStore.getExtraLocalOffsetMs()
        val activeIdx = NativeLyricsSyncStore.findActiveLineIndex(lyrics.lines, effectiveMs)
        if (activeIdx != lastActiveIndex) {
            highlightLine(activeIdx)
            lastActiveIndex = activeIdx
        }
    }

    private fun rebuildLyricsList(lines: List<NativeLyricLine>, displayMode: String) {
        lyricsColumn.removeAllViews()
        lineRowViews.clear()
        val showTrans = displayMode == "dual_zh" || displayMode == "triple"
        val showRoma = displayMode == "dual_romaji" || displayMode == "triple"

        for (line in lines) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                setPadding(dp(6f), dp(9f), dp(6f), dp(9f))
            }
            val mainTv = TextView(this).apply {
                text = line.text
                gravity = Gravity.CENTER
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
                setTextColor(Color.argb(135, 235, 230, 224))
            }
            row.addView(mainTv)

            val transTv = if (showTrans && !line.translation.isNullOrBlank()) {
                TextView(this).apply {
                    text = line.translation
                    gravity = Gravity.CENTER
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                    setTextColor(Color.argb(115, 235, 210, 175))
                    setPadding(0, dp(3f), 0, 0)
                }.also { row.addView(it) }
            } else null

            val romaTv = if (showRoma && !line.romaji.isNullOrBlank()) {
                TextView(this).apply {
                    text = line.romaji
                    gravity = Gravity.CENTER
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                    setTextColor(Color.argb(95, 210, 215, 228))
                    setPadding(0, dp(2f), 0, 0)
                }.also { row.addView(it) }
            } else null

            lyricsColumn.addView(row, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ))
            lineRowViews.add(Triple(mainTv, transTv, romaTv))
        }
    }

    private fun highlightLine(activeIdx: Int) {
        for (i in lineRowViews.indices) {
            val (mainTv, transTv, romaTv) = lineRowViews[i]
            val active = i == activeIdx
            mainTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, if (active) 19f else 15.5f)
            mainTv.typeface = if (active) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
            mainTv.setTextColor(if (active) Color.parseColor("#FFF8EC") else Color.argb(120, 228, 224, 218))
            transTv?.setTextColor(if (active) Color.parseColor("#F5C369") else Color.argb(95, 220, 200, 175))
            romaTv?.setTextColor(if (active) Color.argb(225, 220, 228, 242) else Color.argb(80, 200, 205, 220))
        }
        if (activeIdx in 0 until lyricsColumn.childCount && System.currentTimeMillis() > userScrollingUntilMs) {
            val targetRow = lyricsColumn.getChildAt(activeIdx)
            val scrollY = (targetRow.top - (lyricsScroll.height * 0.36f).roundToInt()).coerceAtLeast(0)
            lyricsScroll.smoothScrollTo(0, scrollY)
        }
    }

    private fun loadCoverIfChanged(url: String?) {
        if (url == lastCoverUrl) return
        lastCoverUrl = url
        if (url.isNullOrBlank()) {
            coverView.setImageDrawable(null)
            return
        }
        imgExecutor.execute {
            val bmp: Bitmap? = runCatching {
                if (url.startsWith("file://")) {
                    val file = File(url.removePrefix("file://"))
                    if (file.exists()) BitmapFactory.decodeFile(file.absolutePath) else null
                } else {
                    val conn = URL(url).openConnection() as HttpURLConnection
                    conn.connectTimeout = 6000
                    conn.readTimeout = 8000
                    conn.inputStream.use { BitmapFactory.decodeStream(it) }
                }
            }.getOrNull()
            mainHandler.post {
                if (lastCoverUrl == url && !isDestroyed) {
                    if (bmp != null) coverView.setImageBitmap(bmp) else coverView.setImageDrawable(null)
                }
            }
        }
    }
}
