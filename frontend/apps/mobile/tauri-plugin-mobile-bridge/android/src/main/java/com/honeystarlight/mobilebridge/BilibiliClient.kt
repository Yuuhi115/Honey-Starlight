package com.honeystarlight.mobilebridge

import android.content.Context
import android.net.ConnectivityManager
import android.webkit.CookieManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.TreeMap

/**
 * Domestic-direct Bilibili Web API client (strictly bypasses YouTube proxy & YouTube cookies).
 * Bilibili session cookies (SESSDATA etc.) are stored exclusively in private app storage.
 */
object BilibiliClient {

    private const val PREFS = "hs_bili_prefs"
    private const val UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"

    private val MIXIN_KEY_ENC_TAB = intArrayOf(
        46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
        27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
        37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
        22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52
    )

    @Volatile private var cachedMixinKey: String? = null
    @Volatile private var cachedMixinTs: Long = 0L

    fun biliCookiesFile(context: Context): File =
        File(context.applicationContext.filesDir, "bili_cookies.txt")

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun saveSessionCookies(context: Context, cookieMap: Map<String, String>) {
        val clean = LinkedHashMap<String, String>()
        cookieMap.forEach { (k, v) ->
            val key = k.trim()
            val value = v.trim()
            if (key.isNotBlank() && value.isNotBlank()) {
                clean[key] = value
            }
        }
        val header = clean.entries.joinToString("; ") { "${it.key}=${it.value}" }
        prefs(context).edit()
            .putString("cookie_header", header)
            .putString("sessdata", clean["SESSDATA"] ?: "")
            .putString("bili_jct", clean["bili_jct"] ?: "")
            .putString("dede_userid", clean["DedeUserID"] ?: "")
            .apply()

        if (!clean["buvid3"].isNullOrBlank()) {
            prefs(context).edit().putString("buvid3", clean["buvid3"]).apply()
        }
        if (!clean["buvid4"].isNullOrBlank()) {
            prefs(context).edit().putString("buvid4", clean["buvid4"]).apply()
        }

        val expiry = (System.currentTimeMillis() / 1000L) + 180L * 24L * 3600L
        val sb = StringBuilder("# Netscape HTTP Cookie File\n# Honey & Starlight Bilibili Local Session\n")
        clean.forEach { (name, value) ->
            sb.append(".bilibili.com\tTRUE\t/\tTRUE\t").append(expiry).append('\t')
                .append(name).append('\t').append(value).append('\n')
        }
        biliCookiesFile(context).writeText(sb.toString(), Charsets.UTF_8)
        cachedMixinKey = null
    }

    fun clearSession(context: Context) {
        prefs(context).edit()
            .remove("cookie_header")
            .remove("sessdata")
            .remove("bili_jct")
            .remove("dede_userid")
            .apply()
        runCatching {
            val f = biliCookiesFile(context)
            if (f.exists()) f.delete()
        }
        runCatching {
            val cm = CookieManager.getInstance()
            val expireNames = listOf("SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "sid")
            expireNames.forEach { name ->
                cm.setCookie("https://.bilibili.com", "$name=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; Domain=.bilibili.com")
                cm.setCookie("https://www.bilibili.com", "$name=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/")
                cm.setCookie("https://m.bilibili.com", "$name=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/")
            }
            cm.flush()
        }
        cachedMixinKey = null
    }

    fun hasLoginCookies(context: Context): Boolean {
        return !prefs(context).getString("sessdata", "").isNullOrBlank()
    }

    private fun buildCookieHeader(context: Context, ensureBuvid: Boolean = true): String {
        val p = prefs(context)
        val raw = p.getString("cookie_header", "")?.trim().orEmpty()
        var buvid3 = p.getString("buvid3", "")?.trim().orEmpty()
        var buvid4 = p.getString("buvid4", "")?.trim().orEmpty()

        if (ensureBuvid && buvid3.isBlank()) {
            runCatching {
                val spi = httpGetJson(context, "https://api.bilibili.com/x/frontend/finger/spi", "", "https://www.bilibili.com/")
                val data = spi.optJSONObject("data")
                val b3 = data?.optString("b_3", "")?.trim().orEmpty()
                val b4 = data?.optString("b_4", "")?.trim().orEmpty()
                if (b3.isNotBlank()) {
                    buvid3 = b3
                    buvid4 = b4
                    p.edit().putString("buvid3", b3).putString("buvid4", b4).apply()
                }
            }
        }

        val parts = mutableListOf<String>()
        if (raw.isNotBlank()) parts.add(raw)
        if (buvid3.isNotBlank() && !raw.contains("buvid3=")) parts.add("buvid3=$buvid3")
        if (buvid4.isNotBlank() && !raw.contains("buvid4=")) parts.add("buvid4=$buvid4")
        return parts.joinToString("; ")
    }

    private fun httpGetJson(
        context: Context,
        urlStr: String,
        cookieHeader: String,
        referer: String = "https://www.bilibili.com/"
    ): JSONObject {
        val url = URL(urlStr)
        val cm = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val conn = ((cm?.activeNetwork?.openConnection(url) ?: url.openConnection()) as HttpURLConnection)
        try {
            conn.requestMethod = "GET"
            conn.connectTimeout = 10000
            conn.readTimeout = 12000
            conn.instanceFollowRedirects = true
            conn.setRequestProperty("User-Agent", UA)
            conn.setRequestProperty("Referer", referer)
            conn.setRequestProperty("Accept", "application/json, text/plain, */*")
            conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9")
            conn.setRequestProperty("Connection", "close")
            if (cookieHeader.isNotBlank()) {
                conn.setRequestProperty("Cookie", cookieHeader)
            }
            val code = conn.responseCode
            val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
                ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code == 412) {
                throw IllegalStateException("B 站接口触发临时风控（HTTP 412），请登录 B 站账号或点击右上角「网页版直搜」")
            }
            if (code !in 200..299) {
                throw IllegalStateException("B 站接口返回 HTTP $code")
            }
            return JSONObject(body)
        } finally {
            conn.disconnect()
        }
    }

    private fun getWbiMixinKey(context: Context): String {
        val now = System.currentTimeMillis()
        val existing = cachedMixinKey
        if (!existing.isNullOrBlank() && now - cachedMixinTs < 3600_000L) {
            return existing
        }
        val cookie = buildCookieHeader(context, ensureBuvid = true)
        val nav = httpGetJson(context, "https://api.bilibili.com/x/web-interface/nav", cookie)
        val wbiImg = nav.optJSONObject("data")?.optJSONObject("wbi_img")
            ?: throw IllegalStateException("无法获取 B 站搜索签名参数")
        val imgUrl = wbiImg.optString("img_url", "")
        val subUrl = wbiImg.optString("sub_url", "")
        val imgKey = imgUrl.substringAfterLast('/').substringBefore('.')
        val subKey = subUrl.substringAfterLast('/').substringBefore('.')
        val raw = imgKey + subKey
        if (raw.length < 64) {
            throw IllegalStateException("B 站签名参数异常")
        }
        val sb = StringBuilder(32)
        for (i in 0 until 32) {
            sb.append(raw[MIXIN_KEY_ENC_TAB[i]])
        }
        val key = sb.toString()
        cachedMixinKey = key
        cachedMixinTs = now
        return key
    }

    private fun signWbiQuery(context: Context, params: Map<String, String>): String {
        val mixinKey = getWbiMixinKey(context)
        val sorted = TreeMap<String, String>()
        params.forEach { (k, v) ->
            sorted[k] = v.replace(Regex("[!'()*]"), "")
        }
        sorted["wts"] = (System.currentTimeMillis() / 1000L).toString()
        val query = sorted.entries.joinToString("&") { (k, v) ->
            "${encodeUriComponent(k)}=${encodeUriComponent(v)}"
        }
        val md5 = MessageDigest.getInstance("MD5")
            .digest((query + mixinKey).toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        return "$query&w_rid=$md5"
    }

    private fun encodeUriComponent(s: String): String =
        URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    fun getAccountStatus(context: Context): JSONObject {
        val hasSess = hasLoginCookies(context)
        if (!hasSess) {
            return JSONObject()
                .put("loggedIn", false)
                .put("mid", 0L)
                .put("uname", "")
                .put("face", "")
                .put("vipStatus", 0)
        }
        val cookie = buildCookieHeader(context, ensureBuvid = true)
        val nav = httpGetJson(context, "https://api.bilibili.com/x/web-interface/nav", cookie)
        val data = nav.optJSONObject("data")
        val isLogin = data?.optBoolean("isLogin", false) == true
        if (!isLogin) {
            return JSONObject()
                .put("loggedIn", false)
                .put("expired", true)
                .put("mid", 0L)
                .put("uname", "")
                .put("face", "")
                .put("vipStatus", 0)
        }
        return JSONObject()
            .put("loggedIn", true)
            .put("expired", false)
            .put("mid", data.optLong("mid", 0L))
            .put("uname", data.optString("uname", ""))
            .put("face", normalizeHttps(data.optString("face", "")))
            .put("vipStatus", data.optInt("vipStatus", 0))
    }

    fun searchVideos(context: Context, keyword: String, page: Int, order: String): JSONObject {
        val kw = keyword.trim()
        if (kw.isBlank()) throw IllegalArgumentException("请输入搜索关键词")
        val cookie = buildCookieHeader(context, ensureBuvid = true)
        val params = mapOf(
            "search_type" to "video",
            "keyword" to kw,
            "page" to page.coerceAtLeast(1).toString(),
            "page_size" to "20",
            "order" to order.ifBlank { "totalrank" }
        )
        val signed = signWbiQuery(context, params)
        val url = "https://api.bilibili.com/x/web-interface/wbi/search/type?$signed"
        val res = httpGetJson(context, url, cookie, "https://search.bilibili.com/all?keyword=${encodeUriComponent(kw)}")
        val code = res.optInt("code", -1)
        if (code == -412 || code == -352) {
            throw IllegalStateException("B 站搜索触发风控校验（$code），建议先登录 B 站账号或点击右上角「网页版直搜」")
        }
        if (code != 0) {
            throw IllegalStateException(res.optString("message", "B 站搜索失败 ($code)"))
        }
        val data = res.optJSONObject("data") ?: JSONObject()
        val rawList = data.optJSONArray("result") ?: JSONArray()
        val items = JSONArray()
        for (i in 0 until rawList.length()) {
            val obj = rawList.optJSONObject(i) ?: continue
            val bvid = obj.optString("bvid", "").trim()
            if (bvid.isBlank()) continue
            val title = stripHtml(obj.optString("title", ""))
            val durSec = parseDurationText(obj.optString("duration", "0:00"))
            items.put(
                JSONObject()
                    .put("bvid", bvid)
                    .put("title", title)
                    .put("uploader", obj.optString("author", ""))
                    .put("cover", normalizeHttps(obj.optString("pic", "")))
                    .put("durationSec", durSec)
                    .put("playCount", obj.optLong("play", 0L))
                    .put("pageCount", 1)
                    .put("invalid", false)
                    .put("url", "https://www.bilibili.com/video/$bvid")
            )
        }
        val numPages = data.optInt("numPages", 1)
        return JSONObject()
            .put("page", page.coerceAtLeast(1))
            .put("numPages", numPages)
            .put("hasMore", page < numPages && items.length() > 0)
            .put("items", items)
    }

    fun getFavoriteFolders(context: Context): JSONObject {
        val account = getAccountStatus(context)
        if (!account.optBoolean("loggedIn", false)) {
            throw IllegalStateException("请先登录 B 站账号后再查看收藏夹")
        }
        val mid = account.optLong("mid", 0L)
        val cookie = buildCookieHeader(context, ensureBuvid = true)

        val createdJson = httpGetJson(
            context,
            "https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=$mid",
            cookie,
            "https://space.bilibili.com/$mid/favlist"
        )
        val createdArr = createdJson.optJSONObject("data")?.optJSONArray("list") ?: JSONArray()
        val created = JSONArray()
        for (i in 0 until createdArr.length()) {
            val f = createdArr.optJSONObject(i) ?: continue
            created.put(
                JSONObject()
                    .put("id", f.optLong("id", 0L))
                    .put("title", f.optString("title", "未命名收藏夹"))
                    .put("mediaCount", f.optInt("media_count", 0))
                    .put("isSeason", false)
                    .put("group", "created")
                    .put("upperName", account.optString("uname", ""))
            )
        }

        val collected = JSONArray()
        runCatching {
            val colJson = httpGetJson(
                context,
                "https://api.bilibili.com/x/v3/fav/folder/collected/list?up_mid=$mid&pn=1&ps=40&platform=web",
                cookie,
                "https://space.bilibili.com/$mid/favlist"
            )
            val colArr = colJson.optJSONObject("data")?.optJSONArray("list") ?: JSONArray()
            for (i in 0 until colArr.length()) {
                val f = colArr.optJSONObject(i) ?: continue
                val type = f.optInt("type", 11)
                val upper = f.optJSONObject("upper")?.optString("name", "") ?: ""
                collected.put(
                    JSONObject()
                        .put("id", f.optLong("id", 0L))
                        .put("title", f.optString("title", "收藏合集"))
                        .put("mediaCount", f.optInt("media_count", 0))
                        .put("isSeason", type == 21)
                        .put("group", "collected")
                        .put("upperName", upper)
                )
            }
        }

        return JSONObject()
            .put("account", account)
            .put("created", created)
            .put("collected", collected)
    }

    fun getFavoriteItems(
        context: Context,
        mediaId: Long,
        page: Int,
        keyword: String,
        isSeason: Boolean
    ): JSONObject {
        val cookie = buildCookieHeader(context, ensureBuvid = true)
        val pn = page.coerceAtLeast(1)
        val kw = keyword.trim()

        if (isSeason) {
            val url = "https://api.bilibili.com/x/space/fav/season/list?season_id=$mediaId&pn=$pn&ps=20"
            val res = httpGetJson(context, url, cookie)
            if (res.optInt("code", -1) != 0) {
                throw IllegalStateException(res.optString("message", "读取合集失败"))
            }
            val data = res.optJSONObject("data") ?: JSONObject()
            val medias = data.optJSONArray("medias") ?: JSONArray()
            val items = JSONArray()
            for (i in 0 until medias.length()) {
                val m = medias.optJSONObject(i) ?: continue
                val title = m.optString("title", "")
                if (kw.isNotBlank() && !title.contains(kw, ignoreCase = true)) continue
                val bvid = m.optString("bvid", "").trim()
                val invalid = bvid.isBlank() || m.optInt("attr", 0) != 0 || title == "已失效视频"
                items.put(
                    JSONObject()
                        .put("bvid", bvid)
                        .put("title", title)
                        .put("uploader", m.optJSONObject("upper")?.optString("name", "") ?: "")
                        .put("cover", normalizeHttps(m.optString("cover", "")))
                        .put("durationSec", m.optInt("duration", 0))
                        .put("pageCount", m.optInt("page", 1).coerceAtLeast(1))
                        .put("invalid", invalid)
                        .put("url", if (bvid.isNotBlank()) "https://www.bilibili.com/video/$bvid" else "")
                )
            }
            val total = data.optJSONObject("info")?.optInt("media_count", items.length()) ?: items.length()
            return JSONObject()
                .put("page", pn)
                .put("total", total)
                .put("hasMore", pn * 20 < total && medias.length() >= 20)
                .put("items", items)
        }

        val kwParam = if (kw.isNotBlank()) "&keyword=${encodeUriComponent(kw)}" else ""
        val url = "https://api.bilibili.com/x/v3/fav/resource/list?media_id=$mediaId&pn=$pn&ps=20&platform=web$kwParam"
        val res = httpGetJson(context, url, cookie)
        val code = res.optInt("code", -1)
        if (code != 0) {
            throw IllegalStateException(res.optString("message", "读取收藏夹内容失败 ($code)"))
        }
        val data = res.optJSONObject("data") ?: JSONObject()
        val medias = data.optJSONArray("medias") ?: JSONArray()
        val items = JSONArray()
        for (i in 0 until medias.length()) {
            val m = medias.optJSONObject(i) ?: continue
            val bvid = m.optString("bvid", "").trim()
            val title = m.optString("title", "")
            val attr = m.optInt("attr", 0)
            val invalid = bvid.isBlank() || attr != 0 || title == "已失效视频"
            items.put(
                JSONObject()
                    .put("bvid", bvid)
                    .put("title", title)
                    .put("uploader", m.optJSONObject("upper")?.optString("name", "") ?: "")
                    .put("cover", normalizeHttps(m.optString("cover", "")))
                    .put("durationSec", m.optInt("duration", 0))
                    .put("pageCount", m.optInt("page", 1).coerceAtLeast(1))
                    .put("invalid", invalid)
                    .put("url", if (bvid.isNotBlank()) "https://www.bilibili.com/video/$bvid" else "")
            )
        }
        val info = data.optJSONObject("info")
        val total = info?.optInt("media_count", items.length()) ?: items.length()
        return JSONObject()
            .put("page", pn)
            .put("total", total)
            .put("hasMore", data.optBoolean("has_more", false))
            .put("items", items)
    }

    fun getVideoPages(context: Context, bvid: String): JSONArray {
        val cleanBv = bvid.trim()
        val cookie = buildCookieHeader(context, ensureBuvid = true)
        val res = httpGetJson(context, "https://api.bilibili.com/x/player/pagelist?bvid=$cleanBv", cookie)
        val arr = res.optJSONArray("data") ?: JSONArray()
        val out = JSONArray()
        for (i in 0 until arr.length()) {
            val p = arr.optJSONObject(i) ?: continue
            val num = p.optInt("page", i + 1)
            out.put(
                JSONObject()
                    .put("page", num)
                    .put("part", p.optString("part", "P$num"))
                    .put("durationSec", p.optInt("duration", 0))
                    .put("url", "https://www.bilibili.com/video/$cleanBv?p=$num")
            )
        }
        return out
    }

    private fun normalizeHttps(raw: String): String {
        val s = raw.trim()
        return when {
            s.startsWith("//") -> "https:$s"
            s.startsWith("http://") -> "https://${s.removePrefix("http://")}"
            else -> s
        }
    }

    private fun stripHtml(raw: String): String {
        return raw
            .replace(Regex("<[^>]+>"), "")
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&apos;", "'")
            .trim()
    }

    private fun parseDurationText(raw: String): Int {
        val parts = raw.trim().split(":").mapNotNull { it.toIntOrNull() }
        return when (parts.size) {
            2 -> parts[0] * 60 + parts[1]
            3 -> parts[0] * 3600 + parts[1] * 60 + parts[2]
            1 -> parts[0]
            else -> 0
        }
    }
}
