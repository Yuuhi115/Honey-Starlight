package com.honeystarlight.mobilebridge

import android.content.ContentValues
import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URI
import java.time.Instant
import java.util.UUID

object LocalMediaHelpers {

    private const val PREFS_STORAGE = "hs_storage_prefs"
    private const val KEY_STORAGE_MODE = "storage_mode"

    fun getStorageMode(context: Context): String {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_STORAGE, Context.MODE_PRIVATE)
        val saved = prefs.getString(KEY_STORAGE_MODE, "internal") ?: "internal"
        return if (saved == "external" && context.applicationContext.getExternalFilesDir(null) != null) {
            "external"
        } else {
            "internal"
        }
    }

    fun setStorageMode(context: Context, mode: String): JSONObject {
        val appCtx = context.applicationContext
        val normalized = if (mode == "external" && appCtx.getExternalFilesDir(null) != null) {
            "external"
        } else {
            "internal"
        }
        appCtx.getSharedPreferences(PREFS_STORAGE, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_STORAGE_MODE, normalized)
            .apply()
        // Sync active audio cache dir path so Rust cache commands use the exact same directory
        val activeCache = audioCacheDir(appCtx)
        runCatching {
            File(appCtx.filesDir, "hs_active_cache_dir.txt").writeText(activeCache.absolutePath, Charsets.UTF_8)
        }
        // Ensure target directories exist
        localAudioDir(appCtx)
        localCoversDir(appCtx)
        return getStorageInfo(appCtx)
    }

    fun localLibraryRoot(context: Context): File {
        val appCtx = context.applicationContext
        val base = if (getStorageMode(appCtx) == "external") {
            appCtx.getExternalFilesDir(null) ?: appCtx.filesDir
        } else {
            appCtx.filesDir
        }
        val dir = File(base, "local_library")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun localAudioDir(context: Context): File {
        val dir = File(localLibraryRoot(context), "audio")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun localCoversDir(context: Context): File {
        val dir = File(localLibraryRoot(context), "covers")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun audioCacheDir(context: Context): File {
        val appCtx = context.applicationContext
        val base = if (getStorageMode(appCtx) == "external") {
            appCtx.externalCacheDir ?: appCtx.cacheDir
        } else {
            appCtx.cacheDir
        }
        val dir = File(base, "audio_cache")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun cookiesFile(context: Context): File {
        val dir = File(context.applicationContext.filesDir, "crawler_config")
        if (!dir.exists()) dir.mkdirs()
        return File(dir, "youtube_cookies.txt")
    }

    fun crawlTmpRoot(context: Context): File {
        val appCtx = context.applicationContext
        val base = if (getStorageMode(appCtx) == "external") {
            appCtx.externalCacheDir ?: appCtx.cacheDir
        } else {
            appCtx.cacheDir
        }
        val dir = File(base, "crawl_tmp")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun byokTmpRoot(context: Context): File {
        val appCtx = context.applicationContext
        val base = if (getStorageMode(appCtx) == "external") {
            appCtx.externalCacheDir ?: appCtx.cacheDir
        } else {
            appCtx.cacheDir
        }
        val dir = File(base, "byok_tmp")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun dirSizeBytes(file: File?): Long {
        if (file == null || !file.exists()) return 0L
        if (file.isFile) return file.length()
        var total = 0L
        file.listFiles()?.forEach { child ->
            total += dirSizeBytes(child)
        }
        return total
    }

    fun cleanupOrphanCrawlTmp(context: Context) {
        val appCtx = context.applicationContext
        val targets = listOfNotNull(
            File(appCtx.cacheDir, "crawl_tmp"),
            File(appCtx.cacheDir, "byok_tmp"),
            appCtx.externalCacheDir?.let { File(it, "crawl_tmp") },
            appCtx.externalCacheDir?.let { File(it, "byok_tmp") }
        )
        targets.forEach { root ->
            runCatching {
                if (root.exists()) {
                    root.listFiles()?.forEach { it.deleteRecursively() }
                }
            }
        }
    }

    fun clearAllTempDirs(context: Context): Long {
        val appCtx = context.applicationContext
        val targets = listOfNotNull(
            File(appCtx.cacheDir, "crawl_tmp"),
            File(appCtx.cacheDir, "byok_tmp"),
            appCtx.externalCacheDir?.let { File(it, "crawl_tmp") },
            appCtx.externalCacheDir?.let { File(it, "byok_tmp") }
        )
        var freed = 0L
        targets.forEach { root ->
            runCatching {
                if (root.exists()) {
                    freed += dirSizeBytes(root)
                    root.listFiles()?.forEach { it.deleteRecursively() }
                }
            }
        }
        return freed
    }

    fun getStorageInfo(context: Context): JSONObject {
        val appCtx = context.applicationContext
        val mode = getStorageMode(appCtx)
        val internalLocal = File(appCtx.filesDir, "local_library")
        val externalBase = appCtx.getExternalFilesDir(null)
        val externalLocal = externalBase?.let { File(it, "local_library") }
        val internalCache = File(appCtx.cacheDir, "audio_cache")
        val externalCache = appCtx.externalCacheDir?.let { File(it, "audio_cache") }

        val localBytes = dirSizeBytes(File(internalLocal, "audio")) +
            dirSizeBytes(File(internalLocal, "covers")) +
            dirSizeBytes(externalLocal?.let { File(it, "audio") }) +
            dirSizeBytes(externalLocal?.let { File(it, "covers") })
        val cacheBytes = dirSizeBytes(internalCache) + dirSizeBytes(externalCache)
        val tempBytes = dirSizeBytes(File(appCtx.cacheDir, "crawl_tmp")) +
            dirSizeBytes(File(appCtx.cacheDir, "byok_tmp")) +
            dirSizeBytes(appCtx.externalCacheDir?.let { File(it, "crawl_tmp") }) +
            dirSizeBytes(appCtx.externalCacheDir?.let { File(it, "byok_tmp") })

        return JSONObject()
            .put("mode", mode)
            .put("externalAvailable", externalBase != null)
            .put("localLibraryDir", localLibraryRoot(appCtx).absolutePath)
            .put("audioCacheDir", audioCacheDir(appCtx).absolutePath)
            .put("internalLocalDir", internalLocal.absolutePath)
            .put("externalLocalDir", externalLocal?.absolutePath ?: JSONObject.NULL)
            .put("internalCacheDir", internalCache.absolutePath)
            .put("externalCacheDir", externalCache?.absolutePath ?: JSONObject.NULL)
            .put("localBytes", localBytes)
            .put("cacheBytes", cacheBytes)
            .put("tempBytes", tempBytes)
    }

    fun parseProxy(proxyUrl: String?): Proxy {
        val raw = proxyUrl?.trim().orEmpty()
        if (raw.isBlank()) return Proxy.NO_PROXY
        val normalized = if (raw.contains("://")) raw else "http://$raw"
        val uri = URI(normalized)
        val host = uri.host ?: throw IllegalArgumentException("代理地址格式无效：$raw")
        val port = if (uri.port > 0) uri.port else 7890
        val type = if (uri.scheme?.lowercase()?.startsWith("socks") == true) {
            Proxy.Type.SOCKS
        } else {
            Proxy.Type.HTTP
        }
        return Proxy(type, InetSocketAddress(host, port))
    }

    fun getCookiesStatus(context: Context): JSONObject {
        val f = cookiesFile(context)
        if (!f.exists() || f.length() == 0L) {
            return JSONObject()
                .put("exists", false)
                .put("lineCount", 0)
                .put("hasLoginSession", false)
                .put("updatedAt", 0L)
        }
        val lines = runCatching { f.readLines() }.getOrDefault(emptyList())
            .filter { it.isNotBlank() && !it.trimStart().startsWith("#") }
        val hasLogin = lines.any { line ->
            val parts = line.split("\t")
            parts.size >= 7 && (
                parts[5] == "SID" ||
                    parts[5] == "SAPISID" ||
                    parts[5] == "__Secure-3PSID" ||
                    parts[5] == "LOGIN_INFO"
                )
        }
        return JSONObject()
            .put("exists", lines.isNotEmpty())
            .put("lineCount", lines.size)
            .put("hasLoginSession", hasLogin)
            .put("updatedAt", f.lastModified())
    }

    fun saveCookiesText(context: Context, rawText: String): JSONObject {
        val trimmed = rawText.trim()
        if (trimmed.isBlank()) {
            throw IllegalArgumentException("Cookies 内容为空")
        }
        val content = if (trimmed.startsWith("# Netscape HTTP Cookie File")) {
            trimmed
        } else {
            "# Netscape HTTP Cookie File\n$trimmed"
        }
        val f = cookiesFile(context)
        f.writeText("$content\n", Charsets.UTF_8)
        return getCookiesStatus(context)
    }

    fun clearCookies(context: Context) {
        val f = cookiesFile(context)
        if (f.exists()) f.delete()
    }

    fun importCookiesFromUri(context: Context, uri: Uri): JSONObject {
        val text = context.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use {
            it.readText()
        } ?: throw IllegalStateException("无法读取所选 Cookies 文件")
        return saveCookiesText(context, text)
    }

    fun importAudioUriToLocalLibrary(context: Context, uri: Uri): JSONObject {
        val displayName = queryDisplayName(context, uri) ?: "local_track.m4a"
        val ext = guessExtension(displayName, context.contentResolver.getType(uri))
        val id = UUID.randomUUID().toString()
        val destFile = File(localAudioDir(context), "$id.$ext")

        context.contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(destFile).use { output ->
                input.copyTo(output, bufferSize = 32 * 1024)
            }
        } ?: throw IllegalStateException("无法读取音频文件：$displayName")

        var title = displayName.substringBeforeLast(".").ifBlank { "未命名本地曲目" }
        var artist = "本地曲目"
        var album: String? = null
        var durationSec = 0
        var coverPath: String? = null

        val mmr = MediaMetadataRetriever()
        try {
            mmr.setDataSource(destFile.absolutePath)
            mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE)
                ?.trim()?.takeIf { it.isNotBlank() }?.let { title = it }
            mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST)
                ?.trim()?.takeIf { it.isNotBlank() }?.let { artist = it }
            mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM)
                ?.trim()?.takeIf { it.isNotBlank() }?.let { album = it }
            val durMs = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
            durationSec = ((durMs + 500L) / 1000L).toInt().coerceAtLeast(0)
            val art = mmr.embeddedPicture
            if (art != null && art.isNotEmpty()) {
                val cov = File(localCoversDir(context), "$id.jpg")
                cov.writeBytes(art)
                coverPath = cov.absolutePath
            }
        } catch (_: Exception) {
            // Keep filename fallback metadata
        } finally {
            runCatching { mmr.release() }
        }

        return JSONObject()
            .put("id", id)
            .put("title", title)
            .put("artist", artist)
            .put("album_title", album ?: JSONObject.NULL)
            .put("original_artist", JSONObject.NULL)
            .put("duration_sec", durationSec)
            .put("audio_path", destFile.absolutePath)
            .put("cover_path", coverPath ?: JSONObject.NULL)
            .put("file_size_bytes", destFile.length())
            .put("has_lyrics", false)
            .put("source_url", JSONObject.NULL)
            .put("created_at", Instant.now().toString())
    }

    fun importCoverUriToLocalLibrary(context: Context, uri: Uri): String {
        val displayName = queryDisplayName(context, uri) ?: "cover.jpg"
        val rawExt = displayName.substringAfterLast(".", "jpg").lowercase()
        val ext = if (rawExt in setOf("jpg", "jpeg", "png", "webp")) rawExt else "jpg"
        val destFile = File(localCoversDir(context), "${UUID.randomUUID()}.$ext")
        context.contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(destFile).use { output ->
                input.copyTo(output, bufferSize = 16 * 1024)
            }
        } ?: throw IllegalStateException("无法读取封面图片")
        return destFile.absolutePath
    }

    fun probeDurationSec(file: File): Int {
        val mmr = MediaMetadataRetriever()
        return try {
            mmr.setDataSource(file.absolutePath)
            val durMs = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
            ((durMs + 500L) / 1000L).toInt().coerceAtLeast(0)
        } catch (_: Exception) {
            0
        } finally {
            runCatching { mmr.release() }
        }
    }

    fun exportAudioToPublicMusic(context: Context, sourcePath: String, displayTitle: String): String {
        val src = File(sourcePath)
        if (!src.exists()) throw IllegalStateException("本地音频文件不存在")
        val ext = src.extension.ifBlank { "m4a" }.lowercase()
        val safeTitle = displayTitle
            .replace(Regex("[\\\\/:*?\"<>|]"), "_")
            .trim()
            .ifBlank { "HoneyStarlight_${System.currentTimeMillis()}" }
            .take(80)
        val fileName = "$safeTitle.$ext"
        val mime = when (ext) {
            "mp3" -> "audio/mpeg"
            "flac" -> "audio/flac"
            "wav" -> "audio/wav"
            "ogg", "opus" -> "audio/ogg"
            "webm" -> "audio/webm"
            else -> "audio/mp4"
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Audio.Media.DISPLAY_NAME, fileName)
                put(MediaStore.Audio.Media.MIME_TYPE, mime)
                put(MediaStore.Audio.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MUSIC}/HoneyStarlight")
                put(MediaStore.Audio.Media.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("无法创建系统 Music 音频条目")
            resolver.openOutputStream(uri)?.use { out ->
                FileInputStream(src).use { input ->
                    input.copyTo(out, bufferSize = 32 * 1024)
                }
                out.flush()
            } ?: throw IllegalStateException("无法写入系统 Music 目录")
            values.clear()
            values.put(MediaStore.Audio.Media.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
            return "Music/HoneyStarlight/$fileName"
        } else {
            val dir = File(
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC),
                "HoneyStarlight"
            )
            if (!dir.exists()) dir.mkdirs()
            val outFile = File(dir, fileName)
            src.copyTo(outFile, overwrite = true)
            return outFile.absolutePath
        }
    }

    private fun queryDisplayName(context: Context, uri: Uri): String? {
        return runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        }.getOrNull()
    }

    private fun guessExtension(displayName: String, mime: String?): String {
        val fromName = displayName.substringAfterLast(".", "").lowercase()
        if (fromName in setOf("m4a", "mp3", "flac", "wav", "ogg", "opus", "webm", "aac")) {
            return fromName
        }
        return when (mime?.lowercase()) {
            "audio/mpeg" -> "mp3"
            "audio/flac" -> "flac"
            "audio/wav", "audio/x-wav" -> "wav"
            "audio/ogg", "audio/opus" -> "ogg"
            "audio/webm" -> "webm"
            else -> "m4a"
        }
    }
}
