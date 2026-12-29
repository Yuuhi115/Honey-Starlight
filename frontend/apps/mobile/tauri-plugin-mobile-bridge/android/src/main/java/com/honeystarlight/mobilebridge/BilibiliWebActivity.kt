package com.honeystarlight.mobilebridge

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.net.URLEncoder

/**
 * Dual-mode native Bilibili WebView:
 * - mode="login": H5 login (SMS / password / Bilibili app auth) -> captures local SESSDATA cookies only.
 * - mode="browse": Mobile Bilibili web fallback search/browse -> shows bottom floating bar on video pages
 *   to send the video directly into Single Crawl or Stream Slicing.
 */
class BilibiliWebActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var statusHint: TextView
    private var videoActionBar: LinearLayout? = null
    private var detectedBvid: String? = null
    private var detectedTitle: String = ""
    private var mode: String = "login"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        mode = intent?.getStringExtra("mode") ?: "login"
        val initialKeyword = intent?.getStringExtra("keyword")?.trim().orEmpty()

        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.parseColor("#FDFBF7")
        window.navigationBarColor = Color.parseColor("#FDFBF7")
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#FDFBF7"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        // Top Bar
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#FFF8EE"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }

        val backBtn = Button(this).apply {
            text = "返回"
            isAllCaps = false
            setTextColor(Color.parseColor("#4A3B28"))
            setBackgroundColor(Color.TRANSPARENT)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setOnClickListener {
                setResult(Activity.RESULT_CANCELED)
                finish()
            }
        }

        val titleView = TextView(this).apply {
            text = if (mode == "browse") "B 站网页版直搜" else "登录 B 站账号"
            setTextColor(Color.parseColor("#2A2116"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(null, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginStart = dp(6)
                marginEnd = dp(6)
            }
        }

        topBar.addView(backBtn)
        topBar.addView(titleView)

        if (mode == "login") {
            val confirmBtn = Button(this).apply {
                text = "完成并保存"
                isAllCaps = false
                setTextColor(Color.WHITE)
                setBackgroundColor(Color.parseColor("#D48817"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setPadding(dp(14), dp(6), dp(14), dp(6))
                setOnClickListener { extractAndSaveBiliCookies() }
            }
            topBar.addView(confirmBtn)
        }

        statusHint = TextView(this).apply {
            text = if (mode == "browse") {
                "在下方搜索并点开任意视频，底部将自动浮出「采集此视频」按钮"
            } else {
                "凭证仅存本机私有目录，绝不上传服务器；登录成功后点右上角「完成并保存」"
            }
            setTextColor(Color.parseColor("#7A654B"))
            setBackgroundColor(Color.parseColor("#F7EFE0"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(dp(14), dp(8), dp(14), dp(8))
        }

        webView = WebView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }

        root.addView(topBar)
        root.addView(statusHint)
        root.addView(webView)

        if (mode == "browse") {
            val bar = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundColor(Color.parseColor("#FFF8EE"))
                setPadding(dp(14), dp(10), dp(14), dp(10))
                visibility = View.GONE
            }
            val singleBtn = TextView(this).apply {
                text = "采集此视频"
                gravity = Gravity.CENTER
                setTextColor(Color.WHITE)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
                setTypeface(null, Typeface.BOLD)
                setPadding(dp(16), dp(11), dp(16), dp(11))
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#D48817"))
                    cornerRadius = dp(14).toFloat()
                }
                setOnClickListener { returnPickedVideo("single") }
            }
            val sliceBtn = TextView(this).apply {
                text = "送去歌回切片"
                gravity = Gravity.CENTER
                setTextColor(Color.parseColor("#4A3B28"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setTypeface(null, Typeface.BOLD)
                setPadding(dp(14), dp(11), dp(14), dp(11))
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#F2E5CE"))
                    cornerRadius = dp(14).toFloat()
                }
                setOnClickListener { returnPickedVideo("slice") }
            }
            bar.addView(singleBtn, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.2f).apply {
                marginEnd = dp(8)
            })
            bar.addView(sliceBtn, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            videoActionBar = bar
            root.addView(bar)
        }

        setContentView(root)

        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val sys = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(sys.left, sys.top, sys.right, sys.bottom)
            insets
        }

        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            val defaultUa = userAgentString ?: ""
            userAgentString = defaultUa
                .replace("; wv", "")
                .replace(Regex("Version/[0-9.]+\\s+"), "")
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onReceivedTitle(view: WebView?, title: String?) {
                super.onReceivedTitle(view, title)
                if (!title.isNullOrBlank()) {
                    detectedTitle = title.replace(Regex("[_\\-–]\\s*哔哩哔哩.*$"), "").trim()
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase() ?: ""
                if (scheme == "http" || scheme == "https") {
                    updateDetectedVideoFromUrl(uri.toString())
                    return false
                }
                // In login mode allow jumping to installed Bilibili app for one-tap auth;
                // in browse mode block app-hijack redirects so browsing stays inside WebView.
                if (mode == "login" && scheme == "bilibili") {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                }
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                val u = url ?: return
                updateDetectedVideoFromUrl(u)
                if (mode == "login") {
                    val c = CookieManager.getInstance().getCookie("https://www.bilibili.com") ?: ""
                    if (c.contains("SESSDATA=")) {
                        statusHint.text = "已检测到 B 站登录状态！点击右上角「完成并保存」即可使用收藏夹与高音质采集"
                    }
                }
            }

            override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                if (!url.isNullOrBlank()) updateDetectedVideoFromUrl(url)
            }
        }

        val startUrl = if (mode == "browse") {
            if (initialKeyword.isNotBlank()) {
                "https://m.bilibili.com/search?keyword=${URLEncoder.encode(initialKeyword, "UTF-8")}"
            } else {
                "https://m.bilibili.com/"
            }
        } else {
            "https://passport.bilibili.com/h5-app/passport/login"
        }
        webView.loadUrl(startUrl)
    }

    private fun updateDetectedVideoFromUrl(url: String) {
        if (mode != "browse") return
        val match = Regex("BV[0-9A-Za-z]{10}").find(url)
        if (match != null) {
            detectedBvid = match.value
            statusHint.text = "已识别视频 ${match.value}，可点底部按钮直接采集或送去切片"
            videoActionBar?.visibility = View.VISIBLE
        } else {
            detectedBvid = null
            videoActionBar?.visibility = View.GONE
        }
    }

    private fun returnPickedVideo(action: String) {
        val bv = detectedBvid ?: return
        val data = Intent()
            .putExtra("action", action)
            .putExtra("bvid", bv)
            .putExtra("url", "https://www.bilibili.com/video/$bv")
            .putExtra("title", detectedTitle)
        setResult(Activity.RESULT_OK, data)
        finish()
    }

    private fun extractAndSaveBiliCookies() {
        val cm = CookieManager.getInstance()
        cm.flush()

        val urls = listOf(
            "https://www.bilibili.com",
            "https://m.bilibili.com",
            "https://api.bilibili.com",
            "https://passport.bilibili.com"
        )
        val merged = LinkedHashMap<String, String>()
        for (u in urls) {
            val raw = cm.getCookie(u) ?: continue
            raw.split(";").forEach { pair ->
                val idx = pair.indexOf('=')
                if (idx <= 0) return@forEach
                val name = pair.substring(0, idx).trim()
                val value = pair.substring(idx + 1).trim()
                if (name.isNotBlank() && value.isNotBlank()) {
                    merged[name] = value
                }
            }
        }

        if (!merged.containsKey("SESSDATA")) {
            Toast.makeText(this, "暂未检测到登录凭证，请先完成 B 站登录", Toast.LENGTH_SHORT).show()
            return
        }

        try {
            BilibiliClient.saveSessionCookies(this, merged)
            setResult(Activity.RESULT_OK, Intent().putExtra("loggedIn", true))
            finish()
        } catch (e: Exception) {
            Toast.makeText(this, "保存登录态失败：${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    override fun onDestroy() {
        runCatching { webView.destroy() }
        super.onDestroy()
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()
}
