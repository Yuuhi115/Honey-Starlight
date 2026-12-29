# Honey & Starlight — Android 用户端技术架构文档（ANDROID_ARCHITECTURE）

- **文档版本**：v1.2（对应 Android 阶段规划 `A1 / A2.1 / A2.2→v0.2.0 / A3`，独立版本号 `v0.1.0` 起算）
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

### 2.2 插件二（A2.1 / A2.2）：`youtubedl-android` 前台采集与转码服务（`MobileCrawlerPlugin`）
- **核心依赖（Maven Central，无需 JitPack）**：`io.github.junkfood02.youtubedl-android:library:0.18.1` + `:ffmpeg:0.18.1`（将 Python、`yt-dlp`、`ffmpeg` 以合规 `jniLibs/arm64-v8a/*.so` 打入 APK，配合 `extractNativeLibs="true"` + `useLegacyPackaging = true` 彻底绕过 Android 10+ SELinux `W^X` 限制，**用户零 Python 门槛开箱即用**）；
- **懒加载初始化**：绝不在 App 冷启动时初始化解压 Python/ffmpeg（避免拖慢听歌启动），仅在首次进入采集/切片或 BYOK 音频预处理时按需初始化；
- **核心能力（已与用户确认的 6 项 A2 架构决策）**：
  1. **前台服务防杀与断电保护**：运行在独立 Android Foreground Service（`foregroundServiceType="dataSync"`），通知栏实时展示阶段与百分比进度条并提供「取消任务」按钮；同时持 `PARTIAL_WAKE_LOCK` + `WifiLock`，锁屏/切后台不断线；App 冷启动自动清扫异常中断残留的临时大文件；
  2. **代理分流、按域名直连与内核热更新**：代理默认留空（自动跟随手机系统 VPN TUN 路由）；若手动填入本地/局域网代理（如 `127.0.0.1:7890` / `10809`），**仅作用于海外采集（YouTube）与 BYOK，不影响阿里云听歌直连**；识别 `bilibili.com` / `b23.tv` 等国内站点时**自动直连**（绕过自定义代理、YouTube Cookies 与 `--remote-components ejs:github`），遇 `Connection refused` 给出清晰中文引导；App 内一键热更新 `yt-dlp` 内核支持走用户代理与 GitHub 加速镜像前缀（默认 `https://gh-proxy.com/`，失败自动回退直连 GitHub）；
  3. **手机独立 YouTube Cookies 获取（三档递进）**：内置原生 `WebView`（剥离 `; wv` 标识伪装标准 Mobile Chrome）一键登录 YouTube 并用 `CookieManager` 自动导出 Netscape `cookies.txt` 存入私有目录；同时提供 SAF 文件导入与文本粘贴作为风控兜底；默认携带 `--remote-components ejs:github` 配合内置 `QuickJS` 求解 YouTube EJS 签名；
  4. **单曲采集与歌回智能双策略切片**：强制纯音频流，支持「保留原音质 / 标准 192k M4A」与自动创建本地歌单；歌回切片按曲数自动智能切换——**批量切 ≥3 首时整段下载一次纯音频再本地 `ffmpeg` 批量切片并立即清理整段临时源音频**（防 429 限速），**仅切 1~2 首短片段时优先 `--download-sections` 区间直下**（省流量与空间）；完成后保持 `100% 全部完成` 状态并明确展示已释放的临时空间大小（不提前重置为 0%）；
  5. **手机纯本地曲库、存储目录方案 A 与混合歌单**：
     - **存储目录（已锁定方案 A，免特殊权限）**：设置页/存储管理支持直观**查看**缓存目录与本地曲库目录路径及占用空间，并支持在**「App 内部私有目录（`filesDir` / `cacheDir`）」**与**「App 外部存储目录（`getExternalFilesDir` / `externalCacheDir`，即 `/Android/data/com.honeystarlight.mobile/...`，文件管理器与连接电脑可见、零权限直读直写）」**两档位置间切换，同时保留「导出单曲至系统公开 `Music/HoneyStarlight` 目录」；
     - 混合歌单以本机叠层无侵入兼容云端歌单；
  6. **网络切换 / VPN 开关自愈机制（`BUG-019` 根治）**：
     - Kotlin 注册 `ConnectivityManager.registerDefaultNetworkCallback()` 监听系统默认网卡（Wi-Fi / 蜂窝 / VPN `tun0`）切换，主动调用 `webView.setNetworkAvailable(true)` 并向前端派发网络恢复事件；
     - 移动端 API 请求支持经 Kotlin 原生 `activeNetwork.openConnection()` 通道发起（强制绑定最新活跃网络 + 10s 超时 + 断连换新 Socket 重试），彻底绕开 Android WebView HTTP Keep-Alive 死连接池与 `navigator.onLine` 假离线 Bug；
     - `MobileAudioService`（ExoPlayer）在遇到切网断流报错后，待网络恢复自动从当前进度重连续播；
  7. **BYOK AI 原生前台服务保活（A2.2）**：复用内置 `ffmpeg` 做只读 16kHz 单声道 25 秒分段，分段 ASR 与 LLM 流式请求全部下沉至 Kotlin/Rust 原生前台服务执行（通知栏实时显示 AI 进度，切微信/息屏不断连、不浪费 API 额度）。
- **分阶段交付节奏**：
  - **A2.1（已完成首轮真机验证）**：落地 `youtubedl-android:0.18.1` 前台采集切片、WebView Cookies 提取、代理与 `yt-dlp` 热更新、本地曲库导入/编辑/导出与混合歌单；首轮真机已跑通 YouTube 单曲/Cookies 与基本采集，收集到 5 项体验与稳定性改进点；
  - **A2.2 合拢正式 `v0.2.0`（下一步整体交付）**：先一次性修复 A2.1 审查的 5 项改进点（完成态 0% 误显、清理空间明示、方案 A 存储目录查看/切换、VPN 切换自愈断连根治、B 站域名直连与友好提示），紧接着完成手机歌词工作室 + BYOK AI 前台流式三轨生成 + 全屏触屏 Tap-to-Sync 打点台（`onPointerDown` + 实时原生毫秒查询 + 屏幕常亮）+ 区间重锚定，合并打包发布正式 **`v0.2.0`**。

### 2.3 插件三（A3）：安卓全局悬浮歌词与可选锁屏全屏歌词（`FloatingLyricsService` + `LockScreenLyricsActivity`）
- **核心能力**：
  1. **原生脱离 WebView 实时同步（`NativeLyricsSyncStore`）**：由 `MobileAudioService` 在切歌时自动读取本地 `<filesDir>/local_library/lyrics/<id>.json` 或通过 `activeNetwork` 拉取云端 `/api/v1/tracks/<id>/lyrics`（同时支持前端编辑保存后立即推送），以 120ms 节流直连 ExoPlayer 实时进度，**切后台或锁屏连续切歌 100% 不断步**；
  2. **全局悬浮歌词（`WindowManager` + `SYSTEM_ALERT_WINDOW`）**：默认双行（日语原文 + 中文译文），支持 `orig / dual_zh / dual_romaji / triple` 四档轨道、字号、透明度与 Y 轴拖动记忆；同时支持**半透明深色毛玻璃胶囊**与**纯透明无底板强描边文字**两种视觉风格；
  3. **点击穿透与双路防锁死解锁**：锁定后开启 `FLAG_NOT_TOUCHABLE` 彻底不拦截底层 App 点击；常驻通知栏提供**「解锁穿透 / 锁定穿透」与「隐藏 / 显示悬浮窗」**一键快捷按钮，同时支持在主 App 全屏播放页 / 设置页 / 我的页一键解锁；
  4. **独立可选锁屏全屏歌词（默认关闭）**：通过 `MobileAudioService` 动态监听 `ACTION_SCREEN_OFF`，播放中拉起带 `setShowWhenLocked(true)` 的原生 `LockScreenLyricsActivity`（展示时钟、大封面、三轨滚动歌词、上/下一首/播放控制与右滑解锁），配合小米「锁屏显示 + 后台弹出界面」权限引导。

### 2.4 下一阶段规划（A4 / `v0.4.0`）：B 站内嵌搜索与收藏夹批量采集
- 仅针对 B 站流程（YouTube 流程不变）：复用原生 WebView 登录 B 站并独立本地隔离保存 B 站 Cookie（绝不上传云端、不与 YouTube 混用）；接入 B 站 WBI 搜索（配内嵌网页版兜底直搜）、收藏夹多选串行限速批量采集队列（自动去重 + 长视频歌回分流 + 自动建歌单）与 B 站分享口令 / `ACTION_SEND` 系统分享接收。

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
