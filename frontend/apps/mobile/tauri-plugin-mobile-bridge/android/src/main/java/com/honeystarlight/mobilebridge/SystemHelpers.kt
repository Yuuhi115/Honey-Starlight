package com.honeystarlight.mobilebridge

import android.app.Activity
import android.app.AppOpsManager
import android.content.ComponentName
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Process
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File

object SystemHelpers {

    private const val MIUI_OP_SHOW_WHEN_LOCKED = 10020
    private const val MIUI_OP_BACKGROUND_START_ACTIVITY = 10021

    fun isXiaomiDevice(): Boolean {
        val m = (Build.MANUFACTURER ?: "").lowercase()
        val b = (Build.BRAND ?: "").lowercase()
        return m.contains("xiaomi") || m.contains("redmi") || m.contains("poco") ||
            b.contains("xiaomi") || b.contains("redmi") || b.contains("poco")
    }

    fun canDrawOverlays(context: Context): Boolean {
        return Settings.canDrawOverlays(context)
    }

    fun checkMiuiBgStartStatus(context: Context): String {
        if (!isXiaomiDevice()) return "unknown"
        return checkMiuiOp(context, MIUI_OP_BACKGROUND_START_ACTIVITY)
    }

    fun checkMiuiLockScreenStatus(context: Context): String {
        if (!isXiaomiDevice()) return "unknown"
        return checkMiuiOp(context, MIUI_OP_SHOW_WHEN_LOCKED)
    }

    private fun checkMiuiOp(context: Context, opCode: Int): String {
        return try {
            val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            val method = ops.javaClass.getMethod(
                "checkOpNoThrow",
                Int::class.javaPrimitiveType,
                Int::class.javaPrimitiveType,
                String::class.java
            )
            val result = method.invoke(ops, opCode, Process.myUid(), context.packageName) as Int
            if (result == AppOpsManager.MODE_ALLOWED) "granted" else "denied"
        } catch (_: Exception) {
            "unknown"
        }
    }

    fun openOverlayPermissionSettings(activity: Activity): String {
        val pkg = activity.packageName
        val candidates = listOf(
            Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$pkg")),
            Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))
        )
        return launchFirstAvailable(activity, candidates)
    }

    fun openXiaomiPermissionSettings(activity: Activity): String {
        val pkg = activity.packageName
        val candidates = listOf(
            Intent("miui.intent.action.APP_PERM_EDITOR").apply {
                setClassName(
                    "com.miui.securitycenter",
                    "com.miui.permcenter.permissions.PermissionsEditorActivity"
                )
                putExtra("extra_pkgname", pkg)
            },
            Intent("miui.intent.action.APP_PERM_EDITOR").apply {
                setClassName(
                    "com.miui.securitycenter",
                    "com.miui.permcenter.permissions.AppPermissionsEditorActivity"
                )
                putExtra("extra_pkgname", pkg)
            },
            Intent("miui.intent.action.APP_PERM_EDITOR").apply {
                putExtra("extra_pkgname", pkg)
            },
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))
        )
        return launchFirstAvailable(activity, candidates)
    }

    fun setStatusBarStyle(activity: Activity, isLightTheme: Boolean) {
        activity.runOnUiThread {
            val window = activity.window
            WindowCompat.setDecorFitsSystemWindows(window, false)
            window.statusBarColor = Color.TRANSPARENT
            window.navigationBarColor = Color.TRANSPARENT
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = isLightTheme
            controller.isAppearanceLightNavigationBars = isLightTheme
        }
    }

    fun savePngToGallery(context: Context, fileName: String, base64Data: String): String {
        val cleanBase64 = base64Data.substringAfter(",", base64Data)
        val bytes = Base64.decode(cleanBase64, Base64.DEFAULT)
        val safeName = fileName.ifBlank { "HACHI_Tier_${System.currentTimeMillis()}.png" }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, safeName)
                put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/HoneyStarlight")
                put(MediaStore.Images.Media.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("无法创建相册图片条目")
            resolver.openOutputStream(uri)?.use { out ->
                out.write(bytes)
                out.flush()
            } ?: throw IllegalStateException("无法写入相册图片流")
            values.clear()
            values.put(MediaStore.Images.Media.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
            return "Pictures/HoneyStarlight/$safeName"
        } else {
            val dir = File(
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES),
                "HoneyStarlight"
            )
            if (!dir.exists()) dir.mkdirs()
            val outFile = File(dir, safeName)
            outFile.writeBytes(bytes)
            return outFile.absolutePath
        }
    }

    fun sharePngImage(activity: Activity, fileName: String, base64Data: String) {
        val cleanBase64 = base64Data.substringAfter(",", base64Data)
        val bytes = Base64.decode(cleanBase64, Base64.DEFAULT)
        val safeName = fileName.ifBlank { "HACHI_Tier_Poster.png" }

        val sharedDir = File(activity.cacheDir, "shared")
        if (!sharedDir.exists()) sharedDir.mkdirs()
        val file = File(sharedDir, safeName)
        file.writeBytes(bytes)

        val uri = FileProvider.getUriForFile(
            activity,
            "${activity.packageName}.fileprovider",
            file
        )
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(sendIntent, "分享 HACHI 个人梯度海报")
        activity.runOnUiThread {
            activity.startActivity(chooser)
        }
    }

    fun openBatterySettings(activity: Activity): String {
        val pkg = activity.packageName
        val candidates = listOf(
            // Xiaomi HyperOS / MIUI battery saver per-app setting
            Intent().apply {
                component = ComponentName(
                    "com.miui.powerkeeper",
                    "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"
                )
                putExtra("package_name", pkg)
                putExtra("package_label", "Honey & Starlight")
            },
            // Standard Android battery optimization ignore request / list
            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
            // Universal fallback: App details page
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))
        )
        return launchFirstAvailable(activity, candidates)
    }

    fun openAutostartSettings(activity: Activity): String {
        val pkg = activity.packageName
        val candidates = listOf(
            Intent().apply {
                component = ComponentName(
                    "com.miui.securitycenter",
                    "com.miui.permcenter.autostart.AutoStartManagementActivity"
                )
            },
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))
        )
        return launchFirstAvailable(activity, candidates)
    }

    private fun launchFirstAvailable(activity: Activity, intents: List<Intent>): String {
        for (intent in intents) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.startActivity(intent)
                return intent.component?.className ?: intent.action ?: "opened"
            } catch (_: Exception) {
                // try next fallback
            }
        }
        throw IllegalStateException("无法打开系统设置页，请手动前往系统设置 -> 应用管理调整")
    }
}
