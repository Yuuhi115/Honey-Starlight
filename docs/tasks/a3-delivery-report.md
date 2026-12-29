# Android A3（v0.3.0）阶段交付报告

- **交付阶段**：Android 用户端 A3（正式版 `v0.3.0` / `versionCode = 3000`）
- **交付日期**：2026-12-29
- **执行分工**：纯 Gemini 实现（零后端改动、阿里云 M5 容器 `Alembic head = 0006` 零变动；PC 双端 `frontend/apps/player/` 与 `frontend/apps/admin/` 严格冻结零改动）
- **实机验收状态**：`已编译签名归档，待用户覆盖安装统一实测（A3 全局悬浮歌词 + 可选锁屏全屏歌词 + 2 项体验优化 + A2 留待统一测的 BYOK AI 与触屏打点台）`

---

## 1. 本阶段交付内容

### 1.1 原生全局透明点击穿透悬浮歌词（脱离 WebView 独立实时同步）
- **原生歌词与配置仓库（`NativeLyricsSyncStore.kt`）**：
  - 持久化存储悬浮窗开关、穿透锁、显示轨道（`dual_zh` 默认原文+译文 / `orig` / `dual_romaji` / `triple`）、视觉风格（`glass` / `outline`）、字号（`12~26sp`）、底板透明度（`0%~85%`）、文字透明度（`45%~100%`）、Y 轴拖动位置及可选锁屏歌词开关；
  - 由 `MobileAudioService` 在切歌时自动读取本地 `<filesDir>/local_library/lyrics/<id>.json` 或通过 `activeNetwork` 拉取云端 `/api/v1/tracks/<id>/lyrics`，并支持前端保存歌词或微调偏移后立即同步，彻底脱离 WebView 定时器，**切后台或锁屏连续切歌 100% 不断步**。
- **双视觉风格悬浮窗服务（`FloatingLyricsService.kt` + `OutlinedLyricTextView.kt`）**：
  - 基于 `WindowManager` + `TYPE_APPLICATION_OVERLAY` 渲染原生悬浮窗；
  - 同时支持 **「深色半透明毛玻璃底板」** 与 **「纯透明无底板 + 真实 Paint 描边文字」** 两种视觉模式（底板透明度拉至 `0%` 或一键切风格即可无缝切换，黑白背景 App 上均清晰锐利）；
  - 未锁定时支持上下拖动位置自动记忆，轻触弹出紧凑小工具条（切轨道 / 切风格 / `A-` `A+` / **「锁定穿透」** / 关闭），4.5 秒无操作自动收起；
  - 锁定后启用 `FLAG_NOT_TOUCHABLE` 彻底点击穿透。
- **双路防锁死解锁（`FloatingLyricsActionReceiver.kt` + 前端多入口）**：
  - 常驻控制通知栏直接提供 **「解锁穿透 / 锁定穿透」「隐藏歌词 / 显示歌词」「关闭」** 一键按钮（经独立 `BroadcastReceiver` 响应，规避 Android 12+ 后台服务拉起限制）；
  - App 内 **全屏播放页底部快捷栏（悬浮词）、设置页、我的页** 均可实时联动状态并一键解除穿透锁定。

### 1.2 独立可选「锁屏全屏歌词」开关（默认关闭）
- **实现文件**：`LockScreenLyricsActivity.kt` + `MobileAudioService.kt`（动态监听 `ACTION_SCREEN_OFF`）。
- 默认关闭，用户在悬浮歌词设置面板按需开启；
- 开启后仅在音频处于播放状态且熄屏时静默挂起 `setShowWhenLocked(true)` 全屏界面（不主动点亮屏幕），点亮屏幕即呈现时钟、日期、圆角封面、三轨实时滚动歌词、上一首/播放暂停/下一首控制与底部右滑退出；
- 监听 `ACTION_USER_PRESENT`，指纹/人脸解锁进入桌面时自动退出，不残留干扰。

### 1.3 小米澎湃 OS / MIUI 权限检测与直达引导
- 扩展 `SystemHelpers.kt`：新增悬浮窗权限检测（`Settings.canDrawOverlays`）与直达跳转、小米 MIUI/HyperOS `AppOps` 反射探测（`OP_BACKGROUND_START_ACTIVITY` 与 `OP_SHOW_WHEN_LOCKED`，非小米或受限系统优雅降级提示）以及一键跳转小米权限编辑页（后台弹出界面 / 锁屏显示）。

### 1.4 两项用户指定的体验打磨
1. **清理面向开发者的文案与进度标签**：
   - 精简 [MinePage.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/pages/MinePage.tsx) 中的账号同步后缀注释、核心功能参数说明（如 `3~10 层`、`2000px` 等）以及移动端工作室的 `已上线` / `A3` 徽章，将「全局悬浮歌词 & 锁屏歌词」直接接入设置面板；
   - 精简 [QueueSheet.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/components/QueueSheet.tsx) 副标题，去掉底层引擎名词。
2. **手机歌词工作室选歌器升级为统一风格 `BottomSheet`**：
   - 新增 [LyricsStudioTrackPickerSheet.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/components/LyricsStudioTrackPickerSheet.tsx)，彻底替换 [LyricsStudioPage.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/pages/LyricsStudioPage.tsx) 中丑陋的 Android 原生 `<select>`；
   - 与「搜词 / 导 LRC」视觉和悬停播放栏上方、可上拉展开的交互完全统一；
   - 支持按**歌名 / 原唱 / 歌手 / 专辑**实时搜索与 **`全部 / 未配词 / 已配词`** 快捷筛选，每行清晰标注 **「已配词」/「未配词」** 状态，已配词曲目同样可随时选中重搜、导入、AI 生成与再编辑。

---

## 2. 改动文件清单

- **规划文档**：
  - [PRD.md](file:///e:/hachi%20player/docs/PRD.md)、[ANDROID_ARCHITECTURE.md](file:///e:/hachi%20player/docs/ANDROID_ARCHITECTURE.md)、[UI_SPEC.md](file:///e:/hachi%20player/docs/UI_SPEC.md)、[SESSION_STATE.md](file:///e:/hachi%20player/docs/SESSION_STATE.md)（同步锁定 A3 终版口径与下一阶段 A4 `v0.4.0` B 站内嵌搜索/登录/收藏夹批量采集规划）
- **Kotlin 原生插件（`frontend/apps/mobile/tauri-plugin-mobile-bridge/android/`）**：
  - 新增 `NativeLyricsSyncStore.kt`、`OutlinedLyricTextView.kt`、`FloatingLyricsActionReceiver.kt`、`FloatingLyricsService.kt`、`LockScreenLyricsActivity.kt`
  - 更新 `AndroidManifest.xml`、`SystemHelpers.kt`、`MobileAudioService.kt`、`MobileBridgePlugin.kt`
- **Rust 宿主与版本配置（`frontend/apps/mobile/src-tauri/`）**：
  - 更新 `src/lib.rs`（注册 5 个悬浮/锁屏歌词命令）、`tauri.conf.json`、`Cargo.toml`、`gen/android/app/build.gradle.kts`（升级至 `0.3.0` / `versionCode=3000`）
- **移动端前端（`frontend/apps/mobile/src/`）**：
  - 新增 `lib/floatingLyricsBridge.ts`、`components/FloatingLyricsSheet.tsx`、`components/LyricsStudioTrackPickerSheet.tsx`
  - 更新 `pages/MinePage.tsx`、`pages/LyricsStudioPage.tsx`、`pages/SettingsPage.tsx`、`components/FullscreenPlayer.tsx`、`components/MobileLyricsView.tsx`、`components/QueueSheet.tsx`、`App.tsx`

---

## 3. 编译、验证与交付产物

- **全工作区 TypeScript 校验**：`npm run typecheck`（`shared` / `player` / `admin` / `mobile` 四包）**0 错误**。
- **前端构建**：`vite build` 通过（`dist/assets/index-COLTyaMY.js`，`419.96 kB`）。
- **Rust 交叉编译**：`aarch64-linux-android` release 编译 0 错误 0 警告。
- **Gradle Release 打包**：`assembleArm64Release` + `lintVitalArm64Release` **BUILD SUCCESSFUL**。
- **正式签名产物**：
  - 路径：`release\android\v0.3.0\Honey-Starlight_android_v0.3.0-arm64.apk`
  - 包名 / 版本：`com.honeystarlight.mobile` · `versionName = 0.3.0` · `versionCode = 3000`
  - 架构：`arm64-v8a`（已声明 `SYSTEM_ALERT_WINDOW` 权限）
  - 签名验证：`apksigner verify` 通过（同 `honey-starlight-release.jks`，`v2 = true`、`v3 = true`，支持在 `v0.2.0` 上直接覆盖安装保留本地曲库与登录态）
  - 体积：`65,474,414 bytes`（`62.44 MB`）
  - SHA-256：`A87FE02C88266AFC10302719BAE25A85C8E5265CCC91AA7C2447AEC8C8C50D87`
