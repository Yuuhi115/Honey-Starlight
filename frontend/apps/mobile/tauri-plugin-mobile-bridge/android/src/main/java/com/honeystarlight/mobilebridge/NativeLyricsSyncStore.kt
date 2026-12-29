package com.honeystarlight.mobilebridge

import android.content.Context
import android.net.ConnectivityManager
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors

data class NativeLyricLine(
    val timeMs: Long,
    val text: String,
    val translation: String?,
    val romaji: String?
)

data class FloatingLyricsConfig(
    val enabled: Boolean = false,
    val locked: Boolean = false,
    val hidden: Boolean = false,
    val displayMode: String = "dual_zh", // orig | dual_zh | dual_romaji | triple
    val visualStyle: String = "glass",   // glass | outline
    val fontSizeSp: Int = 16,
    val bgOpacity: Float = 0.62f,
    val textOpacity: Float = 0.98f,
    val posY: Int = 220,
    val lockScreenLyricsEnabled: Boolean = false
)

data class NativeActiveLyrics(
    val trackId: String,
    val offsetMs: Long,
    val lines: List<NativeLyricLine>
)

object NativeLyricsSyncStore {
    private const val PREFS_NAME = "hs_floating_lyrics_prefs"
    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExecutor = Executors.newSingleThreadExecutor()

    @Volatile private var cachedConfig: FloatingLyricsConfig? = null
    @Volatile private var activeLyrics: NativeActiveLyrics? = null
    @Volatile private var loadingTrackId: String? = null
    @Volatile private var currentTrack: MobileQueueTrack? = null
    @Volatile private var extraLocalOffsetMs: Long = 0L

    private val configListeners = CopyOnWriteArrayList<(FloatingLyricsConfig) -> Unit>()
    private val lyricsListeners = CopyOnWriteArrayList<() -> Unit>()

    fun addConfigListener(listener: (FloatingLyricsConfig) -> Unit) {
        configListeners.addIfAbsent(listener)
    }

    fun removeConfigListener(listener: (FloatingLyricsConfig) -> Unit) {
        configListeners.remove(listener)
    }

    fun addLyricsListener(listener: () -> Unit) {
        lyricsListeners.addIfAbsent(listener)
    }

    fun removeLyricsListener(listener: () -> Unit) {
        lyricsListeners.remove(listener)
    }

    fun getConfig(context: Context): FloatingLyricsConfig {
        cachedConfig?.let { return it }
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val loaded = FloatingLyricsConfig(
            enabled = prefs.getBoolean("enabled", false),
            locked = prefs.getBoolean("locked", false),
            hidden = prefs.getBoolean("hidden", false),
            displayMode = prefs.getString("displayMode", "dual_zh") ?: "dual_zh",
            visualStyle = prefs.getString("visualStyle", "glass") ?: "glass",
            fontSizeSp = prefs.getInt("fontSizeSp", 16).coerceIn(12, 26),
            bgOpacity = prefs.getFloat("bgOpacity", 0.62f).coerceIn(0f, 0.85f),
            textOpacity = prefs.getFloat("textOpacity", 0.98f).coerceIn(0.4f, 1f),
            posY = prefs.getInt("posY", 220).coerceAtLeast(0),
            lockScreenLyricsEnabled = prefs.getBoolean("lockScreenLyricsEnabled", false)
        )
        cachedConfig = loaded
        return loaded
    }

    fun saveConfig(context: Context, config: FloatingLyricsConfig): FloatingLyricsConfig {
        val normalized = config.copy(
            displayMode = when (config.displayMode) {
                "orig", "dual_zh", "dual_romaji", "triple" -> config.displayMode
                else -> "dual_zh"
            },
            visualStyle = if (config.visualStyle == "outline") "outline" else "glass",
            fontSizeSp = config.fontSizeSp.coerceIn(12, 26),
            bgOpacity = config.bgOpacity.coerceIn(0f, 0.85f),
            textOpacity = config.textOpacity.coerceIn(0.4f, 1f),
            posY = config.posY.coerceAtLeast(0)
        )
        cachedConfig = normalized
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean("enabled", normalized.enabled)
            .putBoolean("locked", normalized.locked)
            .putBoolean("hidden", normalized.hidden)
            .putString("displayMode", normalized.displayMode)
            .putString("visualStyle", normalized.visualStyle)
            .putInt("fontSizeSp", normalized.fontSizeSp)
            .putFloat("bgOpacity", normalized.bgOpacity)
            .putFloat("textOpacity", normalized.textOpacity)
            .putInt("posY", normalized.posY)
            .putBoolean("lockScreenLyricsEnabled", normalized.lockScreenLyricsEnabled)
            .apply()
        notifyConfigChanged(normalized)
        return normalized
    }

    fun updateConfig(context: Context, transform: (FloatingLyricsConfig) -> FloatingLyricsConfig): FloatingLyricsConfig {
        val next = transform(getConfig(context))
        return saveConfig(context, next)
    }

    fun getCurrentTrack(): MobileQueueTrack? = currentTrack
    fun getActiveLyrics(): NativeActiveLyrics? = activeLyrics
    fun getExtraLocalOffsetMs(): Long = extraLocalOffsetMs

    fun setExtraLocalOffsetMs(offsetMs: Long) {
        extraLocalOffsetMs = offsetMs
        notifyLyricsChanged()
    }

    fun setLyricsFromFrontend(trackId: String, offsetMs: Long, lines: List<NativeLyricLine>, localOffsetMs: Long = 0L) {
        extraLocalOffsetMs = localOffsetMs
        activeLyrics = NativeActiveLyrics(
            trackId = trackId,
            offsetMs = offsetMs,
            lines = lines.sortedBy { it.timeMs }
        )
        loadingTrackId = null
        notifyLyricsChanged()
    }

    fun onTrackChanged(context: Context, track: MobileQueueTrack?, auth: MobileAuthContext?) {
        currentTrack = track
        extraLocalOffsetMs = 0L
        if (track == null) {
            activeLyrics = null
            loadingTrackId = null
            notifyLyricsChanged()
            return
        }
        if (activeLyrics?.trackId == track.trackId && activeLyrics?.lines?.isNotEmpty() == true) {
            notifyLyricsChanged()
            return
        }
        activeLyrics = NativeActiveLyrics(track.trackId, 0L, emptyList())
        notifyLyricsChanged()
        fetchLyricsAsync(context.applicationContext, track.trackId, auth)
    }

    fun ensureLyricsLoaded(context: Context, trackId: String, auth: MobileAuthContext?) {
        if (activeLyrics?.trackId == trackId && activeLyrics?.lines?.isNotEmpty() == true) return
        if (loadingTrackId == trackId) return
        fetchLyricsAsync(context.applicationContext, trackId, auth)
    }

    fun findActiveLineIndex(lines: List<NativeLyricLine>, effectiveMs: Long): Int {
        if (lines.isEmpty()) return -1
        var active = -1
        for (i in lines.indices) {
            if (lines[i].timeMs <= effectiveMs) {
                active = i
            } else {
                break
            }
        }
        return active
    }

    private fun fetchLyricsAsync(appContext: Context, trackId: String, auth: MobileAuthContext?) {
        loadingTrackId = trackId
        ioExecutor.execute {
            try {
                val loaded = if (trackId.startsWith("local:")) {
                    loadLocalLyricsFile(appContext, trackId)
                } else {
                    loadCloudLyrics(appContext, trackId, auth)
                }
                if (currentTrack?.trackId == trackId || activeLyrics?.trackId == trackId) {
                    activeLyrics = loaded ?: NativeActiveLyrics(trackId, 0L, emptyList())
                    loadingTrackId = null
                    notifyLyricsChanged()
                }
            } catch (_: Exception) {
                if (loadingTrackId == trackId) loadingTrackId = null
            }
        }
    }

    private fun loadLocalLyricsFile(context: Context, trackId: String): NativeActiveLyrics? {
        val rawId = trackId.removePrefix("local:")
            .filter { it.isLetterOrDigit() || it == '-' || it == '_' }
        if (rawId.isBlank()) return null
        val file = File(File(context.filesDir, "local_library/lyrics"), "$rawId.json")
        if (!file.exists()) return null
        val json = JSONObject(file.readText(Charsets.UTF_8))
        val offset = json.optLong("offset_ms", 0L)
        val lines = parseLines(json.optJSONArray("lines"))
        return NativeActiveLyrics(trackId, offset, lines)
    }

    private fun loadCloudLyrics(context: Context, trackId: String, auth: MobileAuthContext?): NativeActiveLyrics? {
        if (auth == null || auth.serverUrl.isBlank() || auth.accessToken.isBlank()) return null
        val base = auth.serverUrl.trimEnd('/')
        val url = URL("$base/api/v1/tracks/$trackId/lyrics")
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val conn = ((cm?.activeNetwork?.openConnection(url) ?: url.openConnection()) as HttpURLConnection)
        conn.requestMethod = "GET"
        conn.connectTimeout = 8000
        conn.readTimeout = 10000
        conn.setRequestProperty("Authorization", "Bearer ${auth.accessToken}")
        conn.setRequestProperty("Connection", "close")
        val code = conn.responseCode
        val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
            ?.bufferedReader()?.use { it.readText() } ?: ""
        conn.disconnect()
        if (code !in 200..299 || body.isBlank()) return null
        val json = JSONObject(body)
        if (!json.optBoolean("has_lyrics", true)) {
            return NativeActiveLyrics(trackId, 0L, emptyList())
        }
        val offset = json.optLong("offset_ms", 0L)
        val lines = parseLines(json.optJSONArray("lines"))
        return NativeActiveLyrics(trackId, offset, lines)
    }

    private fun parseLines(arr: JSONArray?): List<NativeLyricLine> {
        if (arr == null) return emptyList()
        val list = ArrayList<NativeLyricLine>(arr.length())
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val text = obj.optString("text", "").trim()
            if (text.isEmpty()) continue
            val trans = if (obj.isNull("translation")) null else obj.optString("translation", "").trim().ifEmpty { null }
            val romaji = if (obj.isNull("romaji")) null else obj.optString("romaji", "").trim().ifEmpty { null }
            list.add(NativeLyricLine(obj.optLong("time_ms", 0L), text, trans, romaji))
        }
        list.sortBy { it.timeMs }
        return list
    }

    private fun notifyConfigChanged(cfg: FloatingLyricsConfig) {
        mainHandler.post {
            configListeners.forEach { listener ->
                try {
                    listener(cfg)
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun notifyLyricsChanged() {
        mainHandler.post {
            lyricsListeners.forEach { listener ->
                try {
                    listener()
                } catch (_: Exception) {
                }
            }
        }
    }
}
