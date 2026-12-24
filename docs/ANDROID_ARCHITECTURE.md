# Honey & Starlight — Android 用户端技术架构文档（ANDROID_ARCHITECTURE）

- **文档版本**：v1.0（对应 Android 阶段规划 `A1 / A2 / A3`，独立版本号 `v0.1.0` 起算）
- **应用目录**：`frontend/apps/mobile/`（npm workspace 包名 `@honey-starlight/mobile`）
- **技术栈**：Tauri v2 Android + React 18 + TypeScript + Tailwind CSS + Rust (`aarch64-linux-android`) + Kotlin 原生插件
- **目标 ABI 与包体**：仅构建主流 64 位 **`arm64-v8a`**（预计 A1 约 15–25 MB，A2 集成 `youtubedl-android` 后约 60–80 MB）
- **重点适配目标机型**：小米澎湃 OS 1 / MIUI 14（Android 13 / 14+），同时兼容标准 Android 10+（API 29+）

---

## 1. 架构总览与核心原则

### 1.1 工程隔离与零回归原则
1. **PC 端严格冻结**：在 Android 开发期间，**不修改 `frontend/apps/player/`（v0.5.1）与 `frontend/apps/admin/`（v0.5.1）的任何代码**，保障已验收的 Windows 桌面双端零回归风险。
2. **共享层只增不改（Additive-Only）**：`frontend/packages/shared/` 已包含 `ApiClient`、全量 API/本地/BYOK 类型、三轨歌词与 4 级容错 JSON 解析器、时间轴解析、BYOK/区间重锚定组件与 `theme.css`。Android 端直接复用；若需新增共享纯工具函数（如梯度海报 Canvas 渲染），只增新导出、不改已有签名，每次提交均跑全仓 `npm run typecheck --workspaces`。
3. **共用同一套阿里云后端 Docker**：Android 端、PC 用户端、PC 管理端连接同一套阿里云 Docker Compose 服务（FastAPI + PostgreSQL + Redis + Nginx，`Alembic head = 0006`）。
   - `backend/app/config.py` 已默认放行 `"http://tauri.localhost"`（Tauri v2 Android 默认 WebView Origin）；
   - 当前阿里云为公网 IP HTTP 直连，Android 端只需在 `AndroidManifest.xml` 中启用 `android:usesCleartextTraffic="true"`，即可实现 **A1–A3 零后端改动、无需重建/重启阿里云容器**。

### 1.2 云端同步 vs 本机私有边界
- **云端 100% 实时同步**：账号与登录态、管理员下发默认服务器地址与远程主题配置、全部云端曲库/专辑/原唱/搜索/三轨歌词、云端收藏与纯云端歌单、个人主观分级排名与全站均分榜、曲目/专辑纯文字评论。
- **设备本机独立存储（不上传云端）**：手机本地导入的音频与封面、手机本机爬取的歌回切片、本机歌词工作室产出、混合歌单本机叠层、本机播放缓存、BYOK AI API Key、本机代理与 `cookies.txt`、悬浮歌词样式偏好。

### 1.3 服务器地址集中治理（零外露 + 防锁死）
- 与 PC 端 M4.2 保持一致：打包期通过被 `.gitignore` 忽略的本机 `frontend/apps/mobile/.env.local`（`VITE_DEFAULT_SERVER_URL`）注入默认云端地址，源码仓库绝不硬编码真实公网 IP；
- 启动后静默拉取 `GET /api/v1/config/bootstrap`，发现管理端更新了 `client_server_url` 且探测 `/api/v1/health` 正常后自动热迁移；
- **登录页与设置页彻底隐藏服务器地址输入框**（不让普通用户自行修改）；仅保留开发者排障隐蔽逃生舱：**设置页连续点击版本号 7 次**（或登录页连续点击品牌图标 7 次 / 断连报错提示内隐藏入口）才可临时切换测试地址。

---

## 2. 三大 Kotlin 原生插件设计（Tauri v2 Android Plugin）

由于 Android 系统在后台保活、SELinux `W^X` 可执行限制与系统级悬浮窗上的强约束，以下三大能力由 `apps/mobile/src-tauri/` 对应的 Kotlin 原生插件承担，通过 Tauri Command / Channel / Event 与 React 前端通信：

### 2.1 插件一（A1）：Media3 原生音频播放引擎（`MobileAudioPlugin`）
- **核心依赖**：`androidx.media3:media3-exoplayer`、`media3-session`、`media3-ui`
- **为什么不用 WebView `<audio>`**：手机锁屏或切后台 1–3 分钟后 WebView 会被挂起/杀进程，且无法接入系统媒体控制中心与蓝牙耳机线控。
- **核心能力**：
  1. 以 `MediaSessionService` 前台服务运行 ExoPlayer，支持 HTTP `Range 206` 云端流式播放、本地缓存/本地曲库 `file://` 播放与倍速调节（`0.5x ~ 2.0x`，含 `0.75x`）；
  2. 原生对接 **小米澎湃 OS / MIUI 播控中心**、锁屏媒体卡片、通知栏封面/进度条/上下首切歌、蓝牙耳机线控、拔耳机自动暂停（`ACTION_AUDIO_BECOMING_NOISY`）与音频焦点管理（来电或打开视频自动暂停）；
  3. 播放期间以 `100ms ~ 150ms` 节流向前端推送 `{ positionMs, durationMs, bufferedMs, isPlaying, trackId }` 状态，精准驱动全屏三轨滚动歌词、A2 触屏打点台与 A3 悬浮歌词。
- **前端桥接接口（契约草案）**：
  - `audio_load_and_play({ trackId, url, title, artist, album, coverUrl, headers, startMs })`
  - `audio_play()` / `audio_pause()` / `audio_seek({ positionMs })` / `audio_set_speed({ speed })`
  - `audio_get_state()` + 实时事件 `mobile-audio-state` / `mobile-audio-ended` / `mobile-audio-action`（通知栏上下首指令回传前端切队列）

### 2.2 插件二（A2）：`youtubedl-android` 前台采集与转码服务（`MobileCrawlerPlugin`）
- **核心依赖**：`io.github.junkfood02.youtubedl-android:library` + `:ffmpeg`（将 Python、`yt-dlp`、`ffmpeg` 以合规 `jniLibs/*.so` 打入 APK，彻底绕过 Android 10+ SELinux `W^X` 禁止执行下载二进制的限制，**用户零 Python 门槛开箱即用**）
- **核心能力**：
  1. 运行在独立 **Android Foreground Service** 中，通知栏实时展示采集/切片阶段与进度条，提供一键「取消任务」按钮，锁屏/切后台不断线；
  2. 支持 **App 内一键在线更新 `yt-dlp` 内核**（应对 YouTube 规则变动而无需重装 APK）；
  3. 支持配置本机代理 URL 与通过 SAF 导入 `cookies.txt`；
  4. **单曲采集**（保留原音质 / 标准 192k M4A）与 **歌回批量切片**（复用共享起止时间解析器，成品直接落盘手机本地曲库私有目录，不上传云端）；
  5. **复用内置 `ffmpeg` 服务于 BYOK AI**：以只读方式将原音频转为临时 16kHz 单声道 64k MP3 并按智谱 25 秒上限分段，处理完毕立即清理临时目录，绝不修改用户原曲库文件。

### 2.3 插件三（A3）：安卓全局悬浮歌词（`FloatingLyricsPlugin`）
- **核心能力**：
  1. 基于系统 `WindowManager` + `SYSTEM_ALERT_WINDOW` 渲染原生轻量悬浮歌词视图（默认双行：日语原文 + 中文译文，支持切换单/双/三轨、字号、透明度与拖动位置记忆）；
  2. 锁定穿透模式开启 `WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE`，彻底不拦截底层任意 App 点击；
  3. **双路防锁死解锁**：在媒体/常驻通知栏提供**「解锁穿透 / 显示隐藏悬浮歌词」**一键快捷按钮，同时支持回到主 App 设置页或播放页一键解锁。

---

## 3. BYOK AI 移动端运行时方案（A2）

PC 端 `byok_ai.rs` 依赖 Windows `curl.exe` 与外部 `ffmpeg.exe`。Android 端将替换为完全跨平台与手机原生的实现，**同时 100% 保留 PC 端 v0.5.1 的三段真实进度条与 4 级容错解析体验**：
- **网络层**：使用 Rust `reqwest`（开启 `stream` + `rustls-tls`）或 Kotlin `OkHttp` 执行直连外部 AI 的 Multipart ASR 上传与 SSE 流式 LLM 请求（默认禁用智谱 `thinking` 并保留失败回退重试，完整兼容 Gemini / Qwen-Omni / 智谱 GLM-ASR-2512 + GLM）；
- **安全存储**：用户 API Key 严格仅保存在手机 App 私有存储，绝不回传阿里云服务器；
- **音频预处理**：调用插件二内置的 `ffmpeg` 生成临时 16kHz 单声道 MP3 与 25 秒切片，三段真实进度（转码分段 / 分段 ASR / AI 流式生成）实时同步到前端向导卡片。

---

## 4. 小米澎湃 OS 1 / MIUI 14 专项适配清单

1. **媒体播控中心**：通过 Media3 `MediaSession` 自动接入锁屏与下拉控制中心播控卡片（含高清封面、可拖进度条、蓝牙线控）。
2. **省电与后台保活引导**：MIUI 14 / HyperOS 1 默认会在息屏约 10 分钟后冻结非白名单后台 App。A1 设置页将内置轻量「小米后台播放防杀引导」卡片，提供一键跳转本应用电池策略页（引导选「无限制」）与自启动管理页。
3. **沉浸式状态栏与安全区**：亮色默认主题下配置浅色状态栏 + 深色系统图标（`WindowInsetsControllerCompat.isAppearanceLightStatusBars = true`），底部 Tab 栏与打点台适配 `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` 避开挖孔屏与手势横条。
4. **悬浮窗双权限（A3）**：除系统「显示在其他应用上层」外，针对小米机型增加「后台弹出界面」权限检测与直达跳转按钮。

---

## 5. 本地 Windows 构建环境与产物归档规范

### 5.1 本机环境（无侵入隔离，不破坏全局 JDK 8）
本机系统全局 `JAVA_HOME` 指向旧版 `OpenJDK 8`，**严禁修改系统全局环境变量**。所有 Android 构建命令均在会话级或脚本内临时注入以下路径：
- `JAVA_HOME`：`D:\Android Studio\jbr`（已验证：JetBrains JDK `21.0.8`）
- `ANDROID_HOME`：`D:\Android_Studio_Sdk`（已验证：含 `android-36`、`build-tools 35.0.0 / 36.1.0`、`platform-tools`）
- `NDK_HOME`：`D:\Android_Studio_Sdk\ndk\27.2.12479018`（已验证：`r27c` 稳定 LTS 版）
- Rust 编译目标：`rustup target add aarch64-linux-android`

### 5.2 版本号与归档规范
- **独立版本号**：Android 端从 `v0.1.0` 起算，与 PC 端（当前 `v0.5.1`）完全解耦：
  - `A1` → `v0.1.0`、`A2` → `v0.2.0`、`A3` → `v0.3.0`（修复补丁依次递进 `v0.1.1` 等）
- **APK 归档路径（已 `.gitignore`）**：
  - `release\android\v<主>.<次>.<补丁>\Honey-Starlight_android_v<主>.<次>.<补丁>-arm64.apk`
- **后端部署包**：仅当某阶段确实改动后端代码时才在 `deploy_tar_gz\` 产出 `hachi-a<N>-deploy.tar.gz`；零后端改动阶段不打后端包、不动阿里云容器。
- **交付档案**：每阶段完成后必须在 `docs/tasks/a<N>-delivery-report.md` 落盘完整交付报告。
