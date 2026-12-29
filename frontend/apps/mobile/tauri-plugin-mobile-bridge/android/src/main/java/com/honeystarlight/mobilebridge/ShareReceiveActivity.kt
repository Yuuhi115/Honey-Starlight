package com.honeystarlight.mobilebridge

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Holds incoming shared text (e.g. from Bilibili / YouTube "Share -> Honey & Starlight")
 * across both cold start and warm resume.
 */
object ShareIntentStore {
    @Volatile private var pendingText: String? = null
    @Volatile private var listener: ((String) -> Unit)? = null

    fun setListener(cb: ((String) -> Unit)?) {
        listener = cb
    }

    fun pushSharedText(raw: String?) {
        val text = raw?.trim().orEmpty()
        if (text.isBlank()) return
        pendingText = text
        listener?.invoke(text)
    }

    fun consumePendingText(): String? {
        val current = pendingText
        pendingText = null
        return current
    }
}

/**
 * Lightweight translucent trampoline registered for ACTION_SEND (text/plain) inside the tracked
 * plugin manifest, forwarding shared links into MainActivity without losing cold-start payloads.
 */
class ShareReceiveActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleIncoming(intent)
        finish()
    }

    private fun handleIncoming(incoming: Intent?) {
        if (incoming?.action == Intent.ACTION_SEND) {
            val shared = incoming.getStringExtra(Intent.EXTRA_TEXT)
                ?: incoming.getStringExtra(Intent.EXTRA_SUBJECT)
            if (!shared.isNullOrBlank()) {
                ShareIntentStore.pushSharedText(shared)
            }
        }
        val launch = packageManager.getLaunchIntentForPackage(packageName)
        if (launch != null) {
            launch.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
            )
            startActivity(launch)
        }
    }
}
