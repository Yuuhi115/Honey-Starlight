package com.honeystarlight.mobilebridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Receives instant button clicks from the persistent Floating Lyrics control notification
 * (unlock click-through, hide/show overlay, or close overlay) without background-service restrictions.
 */
class FloatingLyricsActionReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        when (action) {
            ACTION_TOGGLE_LOCK -> {
                val next = NativeLyricsSyncStore.updateConfig(context) { cfg ->
                    cfg.copy(locked = !cfg.locked, hidden = false)
                }
                FloatingLyricsService.syncState(context, next)
            }
            ACTION_TOGGLE_HIDE -> {
                val next = NativeLyricsSyncStore.updateConfig(context) { cfg ->
                    cfg.copy(hidden = !cfg.hidden)
                }
                FloatingLyricsService.syncState(context, next)
            }
            ACTION_CLOSE -> {
                val next = NativeLyricsSyncStore.updateConfig(context) { cfg ->
                    cfg.copy(enabled = false, hidden = false)
                }
                FloatingLyricsService.syncState(context, next)
            }
        }
    }

    companion object {
        const val ACTION_TOGGLE_LOCK = "com.honeystarlight.mobilebridge.FLOATING_TOGGLE_LOCK"
        const val ACTION_TOGGLE_HIDE = "com.honeystarlight.mobilebridge.FLOATING_TOGGLE_HIDE"
        const val ACTION_CLOSE = "com.honeystarlight.mobilebridge.FLOATING_CLOSE"
    }
}
