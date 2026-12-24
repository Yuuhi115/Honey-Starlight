# Android A1（v0.1.0）全量交付报告

- **版本 / 阶段**：`Android A1（v0.1.0）` — Honey & Starlight 安卓用户端首个正式可安装版本（云端曲库/专辑/原唱/搜索 + Media3 后台播控音频引擎 + 全屏三轨滚动歌词 + 离线音频缓存 + 云端收藏/歌单/评论 + 手机触屏梯度排行与海报保存/分享 + 小米澎湃 OS / MIUI 14 保活引导），零后端改动、PC 双端零回归
- **交付日期**：2026-12-25
- **独立版本号**：`v0.1.0`（`versionCode: 1000`，应用包名 `com.honeystarlight.mobile`，与 PC 双端 `v0.5.1` 完全解耦）
- **职责范围**：
  - **后端（Codex）**：本阶段**零后端与数据库改动**（阿里云维持 M5 `Alembic head = 0006`、`142 passed`，无需重打包或重启容器）。
  - **PC 双端**：`frontend/apps/player/`、`frontend/apps/admin/` 与 `frontend/packages/shared/` **零改动冻结**。
  - **Android 移动端（Gemini）**：`frontend/apps/mobile/` 全栈实现（React 18 + Tailwind CSS + Tauri v2 Rust `aarch64-linux-android` + Kotlin Media3 原生桥接插件）、Gradle 构建签名、验签与归档。

---

## 1. 交付功能与代码清单

### 1.1 Kotlin 原生插件（`frontend/apps/mobile/tauri-plugin-mobile-bridge/`）
- **`MobileAudioService.kt`**：基于 `androidx.media3:media3-exoplayer:1.4.1` 与 `media3-session:1.4.1` 实现 `MediaSessionService` 前台音频服务：
  - 支持云端流式播放（自动携带 JWT/媒体票据）与本机缓存文件播放、倍速调节（`0.5x ~ 2.0x`）、队列切歌、单曲/列表/随机播放模式；
  - 原生接入系统媒体播控中心（小米澎湃 OS / MIUI 锁屏与下拉卡片）、蓝牙耳机线控、拔耳机自动暂停（`setHandleAudioBecomingNoisy(true)`）、音频焦点管理与网络唤醒锁（`WAKE_MODE_NETWORK`）。
- **`MobileBridgePlugin.kt`**：暴露完整 Tauri Mobile Plugin 命令桥接（`setAuthContext`、`setQueueAndPlay`、`updateQueue`、`setPlayMode`、`audioPlay`、`audioPause`、`audioSeek`、`audioNext`、`audioPrevious`、`audioSetSpeed`、`audioStop`、`getAudioState`、`setStatusBarStyle`、`saveImageToGallery`、`shareImageFile`、`openBatterySettings`、`openAutostartSettings`、`getDeviceInfo`、`downloadToFile` 原生流式缓存下载），冷启动自动设置浅色状态栏并按需申请 `POST_NOTIFICATIONS` 权限。
- **`SystemHelpers.kt`**：实现沉浸式状态栏/导航栏明暗切换、`MediaStore` 相册直存 PNG、基于 `FileProvider` 的系统分享面板、小米/红米/POCO 机型识别，以及一键直达澎湃 OS / MIUI 电池策略页（`HiddenAppsConfigActivity` + 标准回退）与自启动管理页。
- **`AndroidManifest.xml`**：声明网络、前台媒体播放服务、通知与唤醒锁权限，注册 `MobileAudioService`（`foregroundServiceType="mediaPlayback"`）；与宿主 `app/src/main/AndroidManifest.xml` 无冲突合并（共用 `FileProvider` 并全量启用 `usesCleartextTraffic="true"` 以直连阿里云 HTTP 后端）。

### 1.2 Rust 移动端容器与离线缓存（`frontend/apps/mobile/src-tauri/`）
- **`src/lib.rs`**：注册 `tauri-plugin-mobile-bridge` 插件，实现本机音频缓存命令（`cache_get_audio_path`、`cache_download_audio` 原生流式下载、`cache_save_audio`、`cache_delete_audio`、`cache_clear_all`、`cache_get_stats` + LRU 上限淘汰）并转发全部原生音频与系统桥接命令。
- **`tauri.conf.json`**：配置 `com.honeystarlight.mobile`、`v0.1.0`、`protocol-asset` 安全范围（`$APPCACHE/**`、`$APPDATA/**`）与默认图标。

### 1.3 Spotify 风格移动端前端（`frontend/apps/mobile/src/`）
- **状态管理（`state/`）**：`AuthContext`（支持 `.env.local` 隐式默认引导地址、启动静默热迁移 `/api/v1/config/bootstrap` 与 7 连击逃生舱）、`RemoteThemeContext`（默认亮色蜂蜜米白主题并同步管理端远程背景/主色）、`PlayerContext`（对接 Media3 原生播放队列、状态轮询与自动/手动离线缓存）、`SettingsContext`、`ToastContext`。
- **核心页面（`pages/`）**：
  - `HomePage.tsx`：远程 Hero 卡片、快捷入口（梯度排行 / 原唱歌手 / 离线缓存）、最新单曲、专辑横滑与最近播放；
  - `SearchPage.tsx`：全库实时搜索（曲名/别名/原唱/专辑）与分类/快捷浏览；
  - `LibraryPage.tsx`：全部歌曲（分类筛选）、我的歌单（新建/删除/整单播放与缓存）、我喜欢、专辑列表、原唱歌手二级页；
  - `AlbumDetailPage.tsx`：专辑封面/简介、整专播放、整专缓存与专辑评论抽屉；
  - `TierRankingsPage.tsx` + `MobileTierAssignSheet.tsx` + `MobileCommunityRankings.tsx` + `TierPosterModal.tsx`：手机触屏友好 3~10 层个人梯度表（底部抽屉一键选层、层级改名/改色、云端同步）、全站 10 分制归一化均分榜、2000px 高清 PNG 海报本机 Canvas 渲染 + 一键存相册 / 系统分享；
  - `CachePage.tsx`：离线音频缓存占用统计、离线列表播放、单首/一键清理与上限配置；
  - `MinePage.tsx`：用户概览、缓存/最近播放计数、梯度排行/缓存/设置入口及 A2/A3 功能路线预告；
  - `SettingsPage.tsx`：主题模式、音质/缓存上限、小米澎湃 OS 1 / MIUI 14 后台防杀一键跳转卡片（电池无限制 + 自启动）与连点版本号 7 次开发者服务器切换逃生舱。
- **核心组件（`components/`）**：`AuthScreen`、`MiniPlayer`、`FullscreenPlayer`（全屏封面/进度条/倍速/三轨歌词切换）、`MobileLyricsView`（原文/译文/罗马音三轨联动滚动）、`MobileCommentsSheet`（曲目/专辑评论、点赞、回复、举报）、`QueueSheet`、`TrackActionSheet`、`TrackListItem`、`BottomSheet`。

---

## 2. 编译、签名与产物验证

- **全工作区 TypeScript 校验**：`npm run typecheck`（`@honey-starlight/shared`、`@honey-starlight/player`、`@honey-starlight/admin`、`@honey-starlight/mobile`）全部 **0 错误**；
- **移动端前端生产构建**：`npm run build:mobile`（`vite build`，已注入 `.env.local` 生产引导地址）**0 错误**，产物 `index.js` `288.53 kB`（gzip `84.05 kB`）；
- **Rust Android 交叉编译**：`aarch64-linux-android` release 编译产出 `libhoney_starlight_mobile_lib.so` **0 错误**；
- **Gradle + Kotlin + Lint 打包**：使用会话级 JDK 21（`D:\Android Studio\jbr`）+ Android SDK 36 + NDK `r27c`（`27.2.12479018`）+ 本地 Gradle `8.13` / AGP `8.13.0` / Kotlin `2.1.20`，`assembleArm64Release` 与 `lintVitalArm64Release` 全部 **BUILD SUCCESSFUL**；
- **对齐与正式签名**：经 `build-tools 36.1.0` `zipalign -p 4` + `apksigner`（本地持久化 `.gitignore` 密钥 `honey-starlight-release.jks`，确保后续 `v0.2.0`/`v0.3.0` 可直接覆盖升级）签名并验签通过：
  - **归档路径**：`release\android\v0.1.0\Honey-Starlight_android_v0.1.0-arm64.apk`
  - **包体大小**：`18.08 MB`（`18,955,652 bytes`，符合 15–25 MB 预期）
  - **SHA-256**：`F4B77F128F0C38D5BF1F2F5694EC0A3C7BDD3B4F10C6B1F051344ED96FE22236`
  - **签名方案**：`APK Signature Scheme v2 = true`、`v3 = true`（`Verifies`）
  - **清单核验（`aapt2`）**：`package=com.honeystarlight.mobile`、`versionName=0.1.0`、`versionCode=1000`、`compileSdk/targetSdk=36`、`minSdk=26`、`native-code='arm64-v8a'`、`usesCleartextTraffic=true`、`MobileAudioService (mediaPlayback)` 均已确认无误。

---

## 3. 真机联调修复与实测清单
- **已修复真机缺陷（`BUG-016` / commit `ce196fe`，已真机复测通过）**：修复 `HomePage` / `LibraryPage` 请求 `/api/v1/tracks` 误传 `sort=latest`（应为 `sort=newest`）导致 400 校验失败与曲库空白，以及 `TrackActionSheet` 加入歌单误传 `track_id`（应为 `track_ids: [id]`）的契约错配；已按 `backend/app/schemas.py` 完成全量接口核对并同密钥重签覆盖归档。
- **已修复真机缺陷（`BUG-017`，已同密钥重签归档，待真机复测）**：修复 `MobileAudioService.onCreate()` 遗漏 `addSession(session)` 且 `ensureAndRun()` 提前调用 `startForegroundService()` 导致起播精准 30 秒触发 `ForegroundServiceDidNotStartInTimeException` 闪退及无通知栏播控卡片的问题；同时将自动离线缓存升级为 Kotlin 原生流式落盘（`downloadToFile` / `cache_download_audio`），避免大音频经 WebView JSON IPC 引发卡顿或 OOM。

- [x] 安装 `release\android\v0.1.0\Honey-Starlight_android_v0.1.0-arm64.apk` 并冷启动，确认默认亮色蜂蜜米白主题、隐式服务器直连登录及首页/曲库正常加载（`BUG-016` 修复后已复测通过）；
- [ ] 播放云端歌曲后锁屏/切后台，验证下拉控制中心与锁屏媒体播控卡片（封面、进度条、切歌、蓝牙耳机暂停/恢复）；
- [ ] 全屏播放页验证三轨滚动歌词、倍速切换、评论抽屉与离线缓存断网播放；
- [ ] 验证个人梯度表触屏分级、云端同步、全站均分榜，以及高清梯度海报「保存到相册」与「系统分享」；
- [ ] 在设置页验证「小米后台播放防杀引导」跳转电池策略/自启动页及连点版本号 7 次开发者逃生舱。
