package com.honeystarlight.mobilebridge

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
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

class YoutubeCookiesActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var statusHint: TextView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.parseColor("#FDFBF7")
        window.navigationBarColor = Color.parseColor("#FDFBF7")
        val insetsController = WindowInsetsControllerCompat(window, window.decorView)
        insetsController.isAppearanceLightStatusBars = true
        insetsController.isAppearanceLightNavigationBars = true

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#FDFBF7"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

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
            text = "登录 YouTube 提取 Cookies"
            setTextColor(Color.parseColor("#2A2116"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(null, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginStart = dp(6)
                marginEnd = dp(6)
            }
        }

        val saveBtn = Button(this).apply {
            text = "提取并保存"
            isAllCaps = false
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#D48817"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(dp(14), dp(6), dp(14), dp(6))
            setOnClickListener { extractAndSaveCookies() }
        }

        topBar.addView(backBtn)
        topBar.addView(titleView)
        topBar.addView(saveBtn)

        statusHint = TextView(this).apply {
            text = "请在下方登录 YouTube 账号，看到个人头像后点击右上角「提取并保存」"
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
            // Strip "; wv" & "Version/4.0" so Google login treats it as standard Mobile Chrome
            val defaultUa = userAgentString ?: ""
            userAgentString = defaultUa
                .replace("; wv", "")
                .replace(Regex("Version/[0-9.]+\\s+"), "")
        }

        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                val u = url ?: return
                if (u.contains("youtube.com") && !u.contains("accounts.google.com")) {
                    val c = CookieManager.getInstance().getCookie("https://www.youtube.com") ?: ""
                    if (c.contains("SAPISID=") || c.contains("__Secure-3PSID=") || c.contains("LOGIN_INFO=")) {
                        statusHint.text = "检测到已登录 YouTube，点击右上角「提取并保存」即可完成！"
                    }
                }
            }
        }

        webView.loadUrl("https://m.youtube.com/")
    }

    private fun extractAndSaveCookies() {
        val cm = CookieManager.getInstance()
        cm.flush()

        val targets = listOf(
            "https://www.youtube.com" to ".youtube.com",
            "https://m.youtube.com" to ".youtube.com",
            "https://music.youtube.com" to ".youtube.com",
            "https://accounts.google.com" to ".google.com",
            "https://www.google.com" to ".google.com"
        )

        val expiry = (System.currentTimeMillis() / 1000L) + 365L * 24L * 3600L
        val seen = LinkedHashMap<String, String>()

        for ((url, domain) in targets) {
            val raw = cm.getCookie(url) ?: continue
            raw.split(";").forEach { pair ->
                val idx = pair.indexOf('=')
                if (idx <= 0) return@forEach
                val name = pair.substring(0, idx).trim()
                val value = pair.substring(idx + 1).trim()
                if (name.isBlank()) return@forEach
                val key = "$domain|$name"
                val secure = if (name.startsWith("__Secure-") || name.startsWith("__Host-")) "TRUE" else "TRUE"
                seen[key] = "$domain\tTRUE\t/\t$secure\t$expiry\t$name\t$value"
            }
        }

        if (seen.isEmpty()) {
            Toast.makeText(this, "暂未检测到有效 YouTube Cookies，请先完成登录", Toast.LENGTH_SHORT).show()
            return
        }

        val sb = StringBuilder("# Netscape HTTP Cookie File\n# Generated by Honey & Starlight Mobile\n")
        seen.values.forEach { sb.append(it).append('\n') }

        try {
            val status = LocalMediaHelpers.saveCookiesText(this, sb.toString())
            val data = Intent()
                .putExtra("lineCount", status.optInt("lineCount", 0))
                .putExtra("hasLoginSession", status.optBoolean("hasLoginSession", false))
                .putExtra("updatedAt", status.optLong("updatedAt", 0L))
            setResult(Activity.RESULT_OK, data)
            finish()
        } catch (e: Exception) {
            Toast.makeText(this, "保存 Cookies 失败：${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    override fun onDestroy() {
        runCatching { webView.destroy() }
        super.onDestroy()
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()
}
