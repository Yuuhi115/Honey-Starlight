# Honey & Starlight — 问题排查与历史 Bug 档案（TROUBLESHOOTING）

本文档持续记录项目从 M1 至后续版本在真机联调、打包、部署与日常使用中遇到的**真实报错、根本原因、修复方案与防复发规范**，便于后续开发与诊断快速查阅。

> **维护约定**：后续每解决一个有诊断价值的 Bug 或环境报错，均按「现象 → 根因 → 修复/绕行 → 关联提交与文件」格式追加至此文档，并在 `docs/SESSION_STATE.md` 保持入口索引。

---

## BUG-020（A2 v0.2.0 首轮实机审查 / 2026-12-29）：B 站解析被 `--proxy ""` 吞掉链接、弹窗底部按钮被播放栏遮挡、重进采集页重复弹 Toast、左滑直接退出 App

- **影响范围**：Android 移动端 `CrawlerEngine.kt`、`MobileBridgePlugin.kt`、`BottomSheet.tsx`、`MobileTapSyncOverlay.tsx`、`TierPosterModal.tsx`、`LyricsStudioPage.tsx`、`CrawlStudioPage.tsx`、`LibraryPage.tsx`、`FullscreenPlayer.tsx`、`App.tsx`
- **错误现象（v0.2.0 实机审查反馈 5 项）**：
  1. **B 站无论挂不挂梯子都解析失败**：从 A2.1 升至 v0.2.0 后，B 站视频全部卡在解析阶段报错；
  2. **所有页面内上滑弹窗底部按钮被播放栏/Tab 栏遮挡，且顶部横杠无法拖动**：歌词工作室的「搜词」「BYOK AI 三轨」、采集页的「网络/Cookies/内核」底部按钮均被底部播放栏盖住；
  3. **采集完成后划出页面再重进会重复弹出「已入库」成功 Toast**：除非点击「继续采集」重置，否则每次进页面都会再弹一次；
  4. **除首页外其他页面系统左滑返回直接退出整个 App**：必须点左上角小箭头才能返回，不符合安卓直觉。
- **根本原因**：
  1. **`youtubedl-android` 空参数陷阱**：`CrawlerEngine.applyCommonRequestOptions()` 对 B 站等国内站写了 `req.addOption("--proxy", "")`，反编译 `YoutubeDLOptions.buildOptions()` 确认其在参数长度 `<= 0` 时会跳过空值，导致实际传给 `yt-dlp` 的参数变成 `["--proxy", "--dump-json", "https://www.bilibili.com/..."]`——`--proxy` 把 `--dump-json` 当成代理服务器域名查 DNS，必报 `[Errno 7] No address associated with hostname`；
  2. **CSS 层叠上下文锁死**：`<main>` 带 `relative z-10`，而底部 `MiniPlayer + 4-Tab Nav` 在兄弟节点上为 `z-30`；写在页面组件内部的 `BottomSheet` / 弹窗虽然标了 `z-[90]`，却被锁在 `<main>` 的 `z-10` 内部，永远被 `z-30` 的播放栏遮盖；且 `BottomSheet` 顶部横杠只是静态装饰条，没有绑定拖拽手势；
  3. **组件卸载重置去重 Ref**：`CrawlStudioPage` 用组件内 `useRef` 记录已入库的 `taskId`，离开页面卸载后 `ref` 归零，重进页面轮询到 `stage === "done"` 再次触发入库 Toast；
  4. **未拦截原生返回分发器**：Tauri Android 单页应用使用 React 状态管理视图，未注册 `ComponentActivity.onBackPressedDispatcher`，导致任何页面边缘左滑都会直接退出 Activity。
- **修复方案（已全部落地并重签 `v0.2.0 / versionCode=2003` 覆盖升级包）**：
  - `CrawlerEngine.kt`：国内站分支直接**不传** `--proxy` / `--cookies` / `ejs:github`（彻底移除 `req.addOption("--proxy", "")`）；
  - `BottomSheet.tsx`：改为 `createPortal(..., document.body)` 渲染于 `z-[25]`（位于 `z-30` 底部播放栏与 4-Tab 栏之下，**绝不盖住播放栏**），并根据是否有播放曲目动态预留底部停靠边距（`136px` / `66px`），让弹窗本体和全部底部按钮完整落在播放栏正上方；顶部横杠与标题栏接入真实 `PointerEvent` 上拉展开（最高 `92dvh` 安全区）与下拉收起/关闭手势；在全屏播放器内唤起时自动升至 `z-[100]` 贴底显示；`MobileTapSyncOverlay`、`TierPosterModal`、`RangeReanchorModal` 保持 `Portal` 全屏显示；
  - `CrawlStudioPage.tsx`：已入库 `taskId` 去重改为模块级变量 + `sessionStorage` 持久化；
  - `MobileBridgePlugin.kt` + `src/lib/backHandler.ts` + `App.tsx` / `BottomSheet` / `FullscreenPlayer` / `MobileTapSyncOverlay` / `CrawlStudioPage` / `LibraryPage`：原生注册 `OnBackPressedCallback` 桥接前端 LIFO 返回栈，按「弹窗/打点台 → 全屏播放器 → 页内子视图/步骤 → 页面导航历史栈 → 根首页退出 App」逐级返回。
- **防复发规范**：
  1. 调用 `youtubedl-android` 的 `YoutubeDLRequest.addOption(key, value)` 时**严禁传入空字符串 `""`**；需要跳过某参数时直接不调用 `addOption`；
  2. 移动端所有 `fixed inset-0` 弹窗/抽屉/全屏遮罩**必须**使用 `createPortal(..., document.body)` 渲染并接入 `registerBackHandler()`；
  3. 跨页面保留状态的去重标记必须存放在模块级或 `sessionStorage`，不可仅依赖随组件卸载清空的 `useRef`。

---

## BUG-019（A2.1 真机审查 / 2026-12-29）：切换 VPN 开关导致永久断网需杀后台、采集完成后误闪 0%、B 站误走 YouTube 代理

- **影响范围**：Android 移动端 `AuthContext.tsx`、`MobileBridgePlugin.kt`、`MobileAudioService.kt`、`CrawlStudioPage.tsx`、`CrawlerEngine.kt`
- **错误现象（A2.1 真机全量审查反馈）**：
  1. **切换 VPN 开关 / 节点后永久断网**：使用 App 期间开关系统 VPN 或切换节点，界面卡死/无法正常发起请求或播歌，无法自动重连，必须杀后台重启 App 才能恢复；
  2. **采集完成后进度条回跳 0%**：单曲或歌回切片实际已完成入库，但页面立刻变成「等待启动，进度条 0%」，令用户误以为卡死或仍有后台任务；
  3. **B 站解析报 `[Errno 111] Connection refused`**：先前为 YouTube 配置了 `自定义代理: http://127.0.0.1:7890`，关闭代理软件后采集 B 站视频仍把请求发给已关闭的本地代理端口。
- **根本原因**：
  1. **VPN 切换断网（三层叠加）**：① 移动端接口走 WebView `fetch()`（Nginx HTTP/1.1 Keep-Alive 且无超时），切 VPN 后底层虚拟网卡 `tun0` 变更，Chromium 连接池继续复用死 Socket；② 小米/Android WebView 在切 VPN 时常触发 `window.offline` 却不补发 `online`，导致 `AuthContext.isOffline` 卡死为 `true`；③ ExoPlayer 流式播放中遇切网断流未自动重连；
  2. **完成回跳 0%**：`CrawlStudioPage.tsx` 轮询检测到 `stage === "done"` 入库后立刻调用 `crawlerReset()` 清空状态，650ms 后下一次轮询用 `idle / 0%` 覆盖了完成画面；
  3. **B 站误走代理**：`CrawlerEngine.applyCommonRequestOptions()` 未按域名区分国内站点（`bilibili.com` / `b23.tv`）与 YouTube，无条件附加了自定义代理、YouTube Cookies 与 `--remote-components ejs:github`。
- **修复方案（已全部代码落地并打包签发正式 `v0.2.0` / `versionCode=2001`，待真机复测）**：
  - **VPN/网络切换自愈**：Kotlin 注册 `ConnectivityManager.registerDefaultNetworkCallback()` 主动刷新 WebView 网络态并派发前端重连事件；移动端 API 请求切至 Kotlin 原生 `activeNetwork.openConnection()` 通道（绑定当前最新活跃网卡 + 10s 超时 + 断连重试）；`AuthContext` 移除对 `navigator.onLine` 的死锁拦截，改为切网/回前台静默探测 `/api/v1/health`；ExoPlayer 切网报错后网络恢复自动从当前进度续播；
  - **采集完成状态固定**：`CrawlStudioPage` 入库后不再自动 `crawlerReset()`，保持停留在 `100% 全部完成` 并展示已入库首数与已清理的临时源音频 MB，仅在点「继续采集」或新起任务时重置；
  - **域名智能分流与友好提示**：识别 `bilibili.com` / `b23.tv` 自动直连（绕过自定义代理、YouTube Cookies 与 `ejs:github`），并对 `Connection refused` 输出清晰中文引导提示。
- **防复发规范**：
  1. Android 移动端涉及云端长连接/接口调用，绝不单独依赖 WebView `fetch()` 默认连接池与 `navigator.onLine`，必须结合 `ConnectivityManager` 活跃网络回调与带超时的原生网络通道；
  2. 异步轮询任务的终态（`done` / `error`）由用户主动操作重置，严禁在轮询回调内部刚入库就立刻重置后端状态。

---

## BUG-018（A2.1 / 2026-12-28）：Android 端解析 YouTube 链接报 QuickJS `found 0 n function possibilities` / `The page needs to be reloaded`，且长报错撑满顶部 Toast

- **影响范围**：Android 移动端 `CrawlerEngine.kt`、`MobileBridgePlugin.kt`、`MobileCrawlerService.kt`、`CrawlStudioPage.tsx`、`ToastContext.tsx`
- **错误现象**：在小米真机使用内置 `youtubedl-android:0.18.1` 解析 YouTube 链接时报错：`Your yt-dlp version (2025.11.12) is older than 90 days! ... Error running QuickJS process (returncode: 1): found 0 n function possibilities ... ERROR: [youtube] ... The page needs to be reloaded.`；同时超长 stderr 字符串把顶部红色 Toast 撑满整个手机屏幕。
- **根本原因**：
  1. `youtubedl-android:0.18.1` 默认预装的 `yt-dlp 2025.11.12` 已过旧，其内嵌 EJS 挑战求解脚本与 2026 年新版 YouTube 播放器 JS 不兼容，且默认未传入 `--remote-components ejs:github` 拉取最新求解脚本；
  2. `CrawlerEngine` 未清洗 `YoutubeDLException` 冗长警告墙，且 `ToastContext.tsx` 未限制最大高度与行数，导致整段 stderr 覆盖全屏。
- **修复方案**（同密钥覆盖重签 `Honey-Starlight_android_v0.2.0-a2.1-arm64.apk`，零后端改动，待真机复测）：
  - `CrawlerEngine.applyCommonRequestOptions()` 默认补充 `--no-update` 与 `--remote-components ejs:github`，允许内置 QuickJS 自动拉取最新 EJS 求解组件；
  - `CrawlerEngine.updateYtDlpKernel()` 支持镜像失败自动回退直连 GitHub，并将更新后的 `yt-dlp` 版本号持久化到 `hs_crawler_prefs`；
  - 新增 `CrawlerEngine.formatFriendlyError()` 清洗冗长警告并识别 EJS/人机验证/登录权限错误；`CrawlStudioPage.tsx` 第一步内嵌错误提示卡与「一键热更新 `yt-dlp` 内核」快捷按钮；
  - `ToastContext.tsx` 限制最大高度（`max-h-32` + `line-clamp-4` + 点击即关闭），彻底杜绝 Toast 遮屏。
- **防复发规范**：
  1. 任何 `yt-dlp` / 外部 CLI 异常在传给前端 Toast 之前必须经过摘要清洗，且全局 Toast 必须有行数/高度上限与点击关闭能力；
  2. 集成 `youtubedl-android` 时始终携带 `--remote-components ejs:github`，并在解析遇旧内核报错时直接在报错卡片中提供「一键热更新 `yt-dlp`」入口。

---

## BUG-017（A1 / 2026-12-25）：Android `v0.1.0` 播放任意歌曲后精准 30 秒闪退（`ForegroundServiceDidNotStartInTimeException`）

- **影响范围**：Android 移动端 `frontend/apps/mobile/tauri-plugin-mobile-bridge/android/src/main/java/com/honeystarlight/mobilebridge/MobileAudioService.kt`、`MobileBridgePlugin.kt`、`src-tauri/src/lib.rs`、`src/state/PlayerContext.tsx`
- **错误现象**：打开 Android 端并随便播放任意一首歌曲后，精准在 30 秒时 App 直接闪退，且播放期间未出现系统通知栏/锁屏媒体播控卡片。
- **根本原因**：
  1. **Media3 `MediaSessionService` 未注册 Session 导致永远未调用 `startForeground()`（直接触发精准 30 秒强杀）**：`MobileAudioService.ensureAndRun()` 启动音频服务时直接调用了 `ContextCompat.startForegroundService(context, intent)`，向 Android `ActivityManagerService` 触发了 `DEFAULT_SERVICE_START_FOREGROUND_TIMEOUT_MS`（现代 Android / 澎湃 OS 为精准 `30,000 ms`）前台服务倒计时；然而 `MobileAudioService.onCreate()` 创建 `MediaSession` 后**遗漏调用 `addSession(session)`**，且没有外部 `MediaController` 绑定触发 `onGetSession()`，导致 `MediaSessionService` 内部的 `sessions` 映射为空、`MediaNotificationManager` 从未创建媒体通知也从未调用 `Service.startForeground()`，最终 30 秒倒计时归零触发 `ForegroundServiceDidNotStartInTimeException` 闪退；
  2. **自动离线缓存大文件 JSON IPC 潜在 OOM 隐患（顺手根治）**：默认 `cachePolicy = "auto"` 时，`PlayerContext.cacheTrackInBackground()` 在 WebView 里完整 `fetch()` 音频后通过 `Array.from(bytes)` 经 JSON IPC 传入 Rust，遇到大体积 FLAC/无损音轨易导致 WebView 卡顿或 OOM。
- **修复方案**（commit `a58c64c`，覆盖重签 `Honey-Starlight_android_v0.1.0-arm64.apk`，零后端改动，已真机复测通过）：
  - `MobileAudioService.onCreate()` 创建 `MediaSession` 后立即调用 `addSession(session)`（并在 `onDestroy()` 中 `removeSession(session)`、`onTaskRemoved()` 检查 `isPlaybackOngoing`），使 `MediaNotificationManager` 自动接管媒体通知卡片并同步完成 `startForegroundService` + `startForeground(..., FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)`；
  - `MobileAudioService.ensureAndRun()` 改为由前台 UI 调用 `appCtx.startService(intent)`（仅在极少数 `IllegalStateException` 时回退 `startForegroundService`），由 Media3 `MediaNotificationManager` 在真正开始播放时原子升格为前台服务，彻底杜绝「播放失败/秒暂停却残留 30 秒倒计时」的边界闪退；
  - 新增 Kotlin `MobileBridgePlugin.downloadToFile`（独立后台线程 `HttpURLConnection` 32KB 流式写 `.tmp` 并原子重命名）与 Rust `async fn cache_download_audio`，`PlayerContext` 全面切换至原生流式离线缓存，彻底消除 WebView `Array.from(bytes)` 内存峰值；
  - 全工作区 `npm run typecheck`、`npm run build:mobile`、Rust `aarch64-linux-android` release、`Gradle assembleArm64Release` 与同密钥 `zipalign + apksigner` 验签通过（新 SHA-256：`F4B77F128F0C38D5BF1F2F5694EC0A3C7BDD3B4F10C6B1F051344ED96FE22236`）。
- **防复发规范**：
  1. 凡是继承 Media3 `MediaSessionService` 并自行管理生命周期的服务，若未通过 `MediaController` 绑定触发 `onGetSession()`，**必须**在 `onCreate()` 构建 `MediaSession` 后立即显式调用 `addSession(session)`，且优先使用 `startService()` 启动交由 `MediaNotificationManager` 在起播时自行升格为前台服务；
  2. 移动端大文件（音频/视频）下载缓存严禁经过 WebView `Array.from(Uint8Array)` JSON IPC，必须走 Kotlin/Rust 原生流式落盘；
  3. 注意 `npx tauri android build --apk --target aarch64` 默认输出路径为 `apk/universal/release/`，签名归档 `arm64` 专用包前务必执行 `assembleArm64Release` 并核对产物的修改时间与新 SHA-256，防止误签旧包。

---

## BUG-016（A1 / 2026-12-25）：Android `v0.1.0` 登录后进入首页与曲库报「请求参数校验失败」且曲库空白

- **影响范围**：Android 移动端 `frontend/apps/mobile/src/pages/HomePage.tsx`、`LibraryPage.tsx`、`components/TrackActionSheet.tsx`
- **错误现象**：Android 端正常登录进入应用后，首页与切到曲库页顶部均弹出红色提示「请求参数校验失败」（HTTP 400 `VALIDATION_ERROR`），首页专辑/最新单曲与曲库列表均为空白。
- **根本原因（两处移动端与后端契约错配）**：
  1. **排序枚举不匹配（直接导致首页与曲库报错）**：后端 `backend/app/catalog.py` 的 `GET /api/v1/tracks` 仅允许 `sort: Literal["newest", "release_date", "title"]`，移动端 `HomePage.tsx` 与 `LibraryPage.tsx` 误传了 `sort=latest`（混淆了评论接口 `sort="latest" | "hot"`），触发 FastAPI `RequestValidationError` 返回 400「请求参数校验失败」；
  2. **加入歌单请求体字段不匹配（全量对表顺带扫出）**：后端 `POST /api/v1/playlists/{playlist_id}/tracks`（`PlaylistTracks` 开启 `extra="forbid"`）要求 `{ track_ids: [UUID] }`，但 `TrackActionSheet.tsx` 误传 `{ track_id: track.id }`。
- **修复方案**（commit `ce196fe`，覆盖重签 `Honey-Starlight_android_v0.1.0-arm64.apk`，零后端改动，已真机复测通过）：
  - 将 `HomePage.tsx` 与 `LibraryPage.tsx` 的 `/api/v1/tracks` 查询参数修正为 `sort=newest`（曲库单页上限提升至 `200`）；
  - 将 `TrackActionSheet.tsx` 加入歌单请求体修正为 `{ track_ids: [track.id] }`；
  - 逐一对照 `backend/app/schemas.py` 与全部后端路由复核了移动端所有其余接口（登录/注册/刷新/收藏/歌单/专辑/原唱/搜索/评论/歌词/播放票据/梯度榜/均分榜），确认 100% 匹配，并顺手补齐 `frontend/apps/mobile/package.json` 的 `"tauri": "tauri"` 脚本；
  - 同密钥增量重编并重签 `release\android\v0.1.0\Honey-Starlight_android_v0.1.0-arm64.apk`（用户真机直接覆盖安装后确认恢复正常）。
- **防复发规范**：
  1. 新增客户端（如 Android A2/A3）编写任何后端 API 调用前，必须直接核对 `backend/app/schemas.py` 与对应路由签名（尤其是 `Literal` 枚举值与 `extra="forbid"` 的 Pydantic Body 字段），或优先在 `frontend/packages/shared/` 复用强类型 API 封装，严禁凭记忆手拼 query 参数名与请求体字段。

---

## BUG-015（M5.1 / 2026-12-23）：轻量模型（如 `glm-4.5-flash`）生成长三轨 JSON 出现轻度标点瑕疵导致 `JSON.parse` 整包失败

- **影响范围**：双端共享层 `frontend/packages/shared/src/utils/lyrics.ts`、`ByokLyricsModal.tsx`
- **错误现象**：三段生成链路（ffmpeg 转码分段 → GLM-ASR-2512 → GLM 流式生成）全部跑通后，前端报错：`无法解析 AI 返回的 JSON 结构：Expected ':' after property name in JSON at position 120 (line 5 column 14)`，且无法看到模型原始返回文本。
- **根本原因**：
  1. 轻量模型输出 50～100 行多语言三轨 JSON 时，偶发漏冒号、全角冒号 `：`、未转义双引号 `"`、尾随逗号、`<think>` 标签或长度截断；
  2. 原 `parseByokLyricsJson()` 仅用 `indexOf("[")` 切分并严苛 `JSON.parse()`，一方面可能误截正文中的 `[笑场]` 括号，另一方面只要单行有一处语法瑕疵就会把整首歌词全盘判死，且弹窗未保留原始文本供人工兜底。
- **修复方案**（M5.1 / `v0.5.1` 覆盖更新，双端同步生效，零后端改动）：
  - 升级 `parseByokLyricsJson()` 为 4 级递进容错解析：剥离 BOM / `<think>` 块 → 优先定位 `[\s*{` 与对象包装并支持截断尾部自动补闭合 → 自动修复全角冒号/漏冒号/注释/尾随逗号 → 最终降级为**逐对象 `{...}` + 键锚点容错抽取**，即便个别行含未转义引号或坏标点也能完整救出三轨歌词；
  - `ByokLyricsModal.tsx` 保留 `rawOutput` 并在解析失败时自动展开「查看 / 手动编辑 AI 原始输出」与「重新解析原始输出」按钮，彻底避免白跑。
- **防复发规范**：
  1. 解析外部 LLM 生成的长结构化 JSON 时，必须配合「前置去 `<think>` + 常见标点修复 + 逐对象容错提取 + 原始文本可编辑兜底」，绝不依赖单次严苛 `JSON.parse()`。

---

## BUG-014（M5.1 / 2026-12-23）：智谱 `glm-4.5-flash` 非流式整理三轨歌词 240 秒 0 字节超时（`curl (28)`）

- **影响范围**：用户端与管理员端 `src-tauri/src/byok_ai.rs`、`lib.rs`、共享弹窗 `ByokLyricsModal.tsx`
- **错误现象**：`GLM-ASR-2512` 25 秒分段转写全部成功后，第 2 步文本 LLM（默认 `glm-4.5-flash`）持续等待 4 分钟后报错：`AI 接口网络请求失败: curl: (28) Operation timed out after 240013 milliseconds with 0 bytes received`。
- **根本原因**：
  1. 智谱 `glm-4.5` / `glm-4.5-flash` 默认启用深度思考（Thinking / CoT）模式，面对 50～100 行三轨 JSON 输出（3,000～5,000 tokens）叠加免费并发池限速，内部思维链 + 正文生成耗时极易突破 240 秒；
  2. 原实现采用非流式 `stream: false`，服务端需等待全部思考与正文彻底完成后才回传第 1 个字节，导致客户端 240 秒内 `0 bytes received` 被 `curl` 切断；且全流程缺少实时阶段进度反馈，用户无法直观分辨当前卡在转码、ASR 分段还是 LLM 环节。
- **修复方案**（M5.1 / `v0.5.1` 覆盖更新，零后端改动）：
  - **SSE 流式接收（`stream: true`）**：改用 `curl.exe -N` + `Stdio::piped()` 按字节行（`read_until(b'\n')` + `String::from_utf8_lossy`，严守 `BUG-006`）实时解析 SSE `data: {...}`，自动跳过 `reasoning_content` 仅拼接正式正文 `delta.content`，并将等待上限放宽至 480 秒（同时兼容非流式 JSON 兜底）；
  - **自动关闭智谱默认深度思考**：对 `glm-4.5` / `glm-4.6` / `glm-4.7` / `glm-4-` 等智谱文本模型默认附带 `"thinking": { "type": "disabled" }`（提速 3～5 倍）；若遇到强制思考模型返回含 `thinking` 的参数错误，自动移除该字段无感重试；
  - **三段真实进度条 + 清晰分阶段报错**：双端新增 `ByokProgressState` 与 `get_byok_lyrics_progress` 命令，`ByokLyricsModal.tsx` 实时展示「① `ffmpeg` 转码与 25s 分段（`-progress pipe:1`）」「② 25s 分段 ASR 语音转写（真分段计数 `i/N` + 实时草稿预览）」「③ AI 三轨歌词流式生成（实时输出行数与字数）」三条独立进度条；第 3 步失败时明确提示前两步 ASR 已完成的字数。
- **防复发规范**：
  1. 对接可能默认开启思维链（Thinking/CoT）或长输出的外部 LLM 生成完整歌词 JSON 时，**必须采用 SSE 流式接收（`stream: true`）**并在纯格式化/翻译任务中默认关闭不必要的深度思考（同时做好不支持该参数的自动降级重试）。

---

## BUG-013（M5.1 / 2026-12-23）：智谱 GLM-ASR-2512 两步生成歌词报 `1214: transcriptions不支持当前文件格式`（含 30 秒上限隐患）

- **影响范围**：用户端与管理员端 `src-tauri/src/byok_ai.rs`、共享组件 `frontend/packages/shared/src/components/ByokLyricsModal.tsx`
- **错误现象**：在本地或云端歌词工作室点击「AI 歌回三轨」，选择通道 2（`智谱 GLM-ASR-2512 + GLM`）并填写 API Key 后开始生成，立刻报错：`ASR 服务报错: {"code":"1214","message":"transcriptions不支持当前文件格式"}`。
- **根本原因（三重叠加）**：
  1. **格式不匹配**：智谱 `POST /api/paas/v4/audio/transcriptions`（`glm-asr-2512`）官方仅支持 `.wav` / `.mp3`（且部分双声道 `.wav` 会被拒收，推荐 16kHz 单声道），而本项目采集/入库的标准音频与管理员端下载临时文件 `cloud_track.m4a` 均为 `.m4a`，`byok_ai.rs` 原实现直接上传了原始文件未做转码；
  2. **30 秒单次时长硬上限**：智谱 `glm-asr-2512` 官方硬性限制单次音频时长 `≤ 30 秒` 且大小 `≤ 25 MB`，一首 2～5 分钟歌回曲目即便转成单个 `.mp3`/`.wav` 也会立刻触发超时长报错；
  3. **路径特殊字符隐患**：Windows 本地音频路径若含 `;` / `,`，直接拼入 `curl -F file=@<path>` 可能被误解析为表单属性分隔符。
- **修复方案**（M5.1 / `v0.5.1`，零后端改动）：
  - 双端 `byok_ai.rs` 复用 `tools_manager` 解析本机 `ffmpeg.exe`，在通道 2 调用 ASR 前自动将任意格式音频统一转码为 **16kHz 单声道 64kbps `.mp3`**（`-vn -ac 1 -ar 16000 -c:a libmp3lame -b:a 64k`）；
  - 当检测到智谱接口/模型（`bigmodel.cn` / `z.ai` / `glm-asr`）时自动按 **25 秒**分段（`-f segment -segment_time 25`，其他 Whisper 兼容接口按 600 秒分段）输出纯 ASCII 临时片段 `asr_chunk_%03d.mp3`，逐段使用安全引号与显式 MIME（`file=@"<path>";filename=...;type=audio/mpeg`）调用 ASR 后按时间顺序拼接转写稿，再交由第 2 步文本 LLM 生成三轨 JSON；
  - 本机缺失 `ffmpeg` 时给出清晰引导提示去一键安装；`ByokLyricsModal.tsx` 同步补充预处理说明。
- **防复发规范**：
  1. 对接外部 ASR 接口时，不得假设服务端支持 `.m4a`/立体声/任意时长，必须前置 `ffmpeg` 标准化为单声道 16kHz `.mp3`/`.wav` 并按目标平台时长上限分段；
  2. 使用 `curl -F` 上传本机路径时，统一输出纯 ASCII 临时文件名并显式指定 `filename=` 与 `type=`。

---

## BUG-012（M5 / 2026-12-23）：点击桌面悬浮歌词按钮后歌词窗弹不出且整个用户端瞬间卡死未响应（已实机验证通过）

- **影响范围**：用户端 `Honey & Starlight`（`src-tauri/src/lib.rs`、`capabilities/default.json`）
- **错误现象**：点击底部迷你播放条或设置页的「开启桌面悬浮歌词」后，悬浮歌词窗口不出现，同时主窗口立刻彻底卡死（无法移动、最小化或关闭），几秒后 Windows 弹出程序未响应提示。
- **根本原因（Windows WebView2 UI 主线程死锁 + 副窗 ACL 遗漏）**：
  1. **同步命令内建窗死锁**：`desktop_lyrics_show` / `desktop_lyrics_toggle` 定义为了同步 `#[tauri::command] fn`（直接运行在 Windows 主 UI 线程），内部调用 `WebviewWindowBuilder::new(...).build()`；在 Windows 上创建第二个 WebView2 窗口时，`build()` 会向主 UI 线程消息泵派发初始化消息并阻塞等待返回，导致主 UI 线程与自身形成永久互等死锁。
  2. **托盘回调同源死锁**：系统托盘 `on_menu_event` 的 `"toggle_lyrics"` 同样运行在主 UI 线程，若首次从托盘创建副窗口会触发同样死锁。
  3. **副窗口权限遗漏**：`capabilities/default.json` 中 `"windows"` 仅包含 `["main"]`，漏掉了 `"desktop-lyrics"`，会导致副窗口创建后的 IPC 与拖动权限受限。
- **修复方案**：
  - 将 `desktop_lyrics_show` / `desktop_lyrics_toggle` 改为 `async fn` 并在 `tauri::async_runtime::spawn_blocking` 中调用 `WebviewWindowBuilder::build()`；托盘 `"toggle_lyrics"` 同步改为 `spawn_blocking` 异步执行；
  - 在 `capabilities/default.json` 中将 `"windows"` 扩展为 `["main", "desktop-lyrics"]`；
  - 使用 `@tauri-apps/cli@2 build` 重打并覆盖 `release/v0.5.0/Honey & Starlight_v0.5.0.exe` 与 `Setup.exe`。
- **防复发规范**：
  1. 在 Windows Tauri v2 中，任何调用 `WebviewWindowBuilder::build()` 的 `#[tauri::command]` **必须是 `async fn` + 后台线程**，托盘/菜单回调内建窗也必须通过 `tauri::async_runtime::spawn_blocking` 脱离主 UI 线程；
  2. 每新增独立窗口 `label`，必须同步将其加入 `src-tauri/capabilities/default.json` 的 `windows` 白名单。

---

## BUG-011（M4.2 / 2026-12-19）：本机工具位于系统 PATH（非 `tools` 目录）时采集下载 100% 后失败，且错误详情被吞

- **影响范围**：用户端与管理员端 `tools_manager.rs`、`local_slicer.rs`、`admin/lib.rs`、`LocalSlicerTab.tsx`
- **错误现象**：
  1. 工具检测面板显示 `yt-dlp.exe`、`ffmpeg / ffprobe`、`node` 全部绿勾就绪，但单曲链接获取进度走到 `100%` 后直接弹出笼统提示「单曲获取失败」，日志框无报错详情；
  2. 且单曲下载进度条文案错误显示为「正在下载歌回音轨」。
- **根本原因（双因素叠加）**：
  1. **裸命令名传给 `--ffmpeg-location`**：当 `ffmpeg.exe` 不在 `%LOCALAPPDATA%\Honey & Starlight\tools` 而是在系统 `PATH` 中时，`tools_manager::detect_tools()` 回退检测返回了裸字符串 `"ffmpeg"` 而非绝对路径；随后 `yt-dlp --ffmpeg-location ffmpeg` 将 `"ffmpeg"` 当作当前目录的相对路径 `./ffmpeg` 解析（不搜索 `PATH`），导致下载到 `100%` 进入封面转码 `--convert-thumbnails jpg` 时直接报找不到 ffmpeg 中断。
  2. **前端吞掉 Tauri `string` 错误与末帧快照**：Tauri v2 `invoke()` reject 抛出的是纯 `string` 而非 `Error` 实例，`err instanceof Error` 恒为 `false` 导致真实报错被替换成兜底文案；且 `finally` 清除轮询定时器前未补拉最终一次 `getLocalSliceProgress()` 快照。
- **修复方案**：
  - 双端 `tools_manager.rs` 新增 `resolve_executable_path()` 与 `ffmpeg_location_arg()`：命中系统 `PATH` 时自动解析为真实绝对路径（如 `D:\...\ffmpeg.exe`）；仅当解析出已存在的路径时才向 `yt-dlp` 传递 `--ffmpeg-location`，否则省略以交由 `yt-dlp` 自动搜索 `PATH`。
  - `LocalSlicerTab.tsx` 统一兼容 `string` / `Error` 错误提取、在 `finally` 补拉最终进度快照并展示详细报错，同时在工具状态卡片下方展示实际解析到的绝对路径；`local_slicer.rs` 区分单曲/歌回进度文案。
- **防复发规范**：
  1. 向 `yt-dlp` 等外部 CLI 传递 `--ffmpeg-location` 等路径参数时，**严禁传入裸命令名（如 `"ffmpeg"`）**，必须先解析为绝对路径；
  2. Tauri 前端 `catch (err)` 必须同时兼容 `typeof err === "string"` 与 `err instanceof Error`。

---

## BUG-010（M4.2 / 2026-12-19）：管理员端 `.exe` 打开报「嗯… 无法访问此页面，localhost 拒绝连接」

- **影响范围**：Tauri v2 桌面端正式打包流程（本次出现在 `Honey & Starlight Studio_v0.4.2.exe`）
- **错误现象**：双击打包好的 `Honey & Starlight Studio_v0.4.2.exe`，WebView2 白屏报错 `嗯… 无法访问此页面，localhost 拒绝连接`（试图访问 `http://localhost:1421`），未能加载内嵌的前端页面。
- **根本原因**：打包 `admin` 时直接执行了裸 `cargo build --release`，**漏掉了 Tauri 的 `custom-protocol` feature**（见 `Cargo.toml`：`custom-protocol = ["tauri/custom-protocol"]`）。未开启 `custom-protocol` 时，Tauri 二进制仍处于开发模式，会去连接 `tauri.conf.json` 中的 `devUrl`（`http://localhost:1421`），而不会把 `../dist` 生产静态资源打包进 `.exe`（表现为文件体积少了约 100 KB）。
- **修复方案**：
  - 改用 `npx --yes @tauri-apps/cli@2 build --no-bundle`（自动执行 `npm run build` 并注入 `--features custom-protocol`）重新编译并覆盖 `release/v0.4.2/Honey & Starlight Studio_v0.4.2.exe`（用户端 `Honey & Starlight_v0.4.2.exe` 本来就走的 `tauri build`，不受影响）。
- **防复发规范**：**严禁使用裸 `cargo build --release` 产出任何 Tauri 桌面端 `.exe`**！双端打包一律使用 `npx --yes @tauri-apps/cli@2 build`（绿色单文件加 `--no-bundle`），或在极端情况显式附加 `--features custom-protocol`。

---

## BUG-009（M3.2 / 2026-12-19）：采集曲目 `release_date` 恒为空 & 草稿歌回空专辑会在用户端露出

- **影响范围**：管理员端 `lib.rs` / `CrawlerPage.tsx`、后端 `catalog.py` / `admin.py`
- **错误现象**：
  1. 数据库中所有通过 `yt-dlp` 采集的单曲与歌回切片 `release_date` 字段均为空；
  2. 若歌回采集自动创建新专辑而切片暂存为草稿，用户端「专辑」列表会展示 `0 首` 空专辑。
- **根本原因**：
  1. `lib.rs` 仅从 `source.info.json` 提取了 `title` 与 `duration`，未读取 `release_date` / `upload_date`，且 `slice_stream_tracks` 未启用 `--write-info-json`；
  2. `backend/app/catalog.py` 中 `list_albums(published=True)` 未过滤 `track_count > 0`。
- **修复方案**（M3.2 / `v0.3.2`）：
  - Rust 侧统一解析 `release_date || upload_date` 为 `YYYY-MM-DD`，单曲独立传参、歌回切片支持自动建 `live` 专辑并共享视频发布日；
  - 后端用户端 `list_albums(published=True)` 仅返回 `track_count > 0` 的专辑，并在 `PATCH /api/v1/admin/albums/{id}` 修改 `live` 专辑 `release_date` 时联动同步其下属歌回切片日期（普通专辑与单曲保持独立）。

---

## BUG-008（M3.2 / 2026-12-19）：超过 30 分钟后双端偶发「登录凭据或票据已过期」中断采集或退出登录

- **影响范围**：共享层 `client.ts`、用户端 `AuthContext.tsx`、管理员端 `AdminAuthContext.tsx`
- **错误现象**：单曲/歌回长任务耗时超过 30 分钟，或隔半小时重新打开用户端时，界面报错「登录凭据或票据已过期」，上传中断或直接被踢回登录页。
- **根本原因（React Ref 异步竞态）**：
  - 后端 `access_token` 有效期 30 分钟（`1800s`），`refresh_token` 有效期 30 天且 Redis Sorted Set 支持多端并发登录；
  - 满 30 分钟撞上 `401` 时，`ApiClient.tryRefresh()` 明明已经成功换回新 Token 并调用 `onTokensRefreshed(res)`，但双端 AuthContext 仅调用了异步 `setTokens(next)`，**未同步写入 `tokensRef.current = next`**；
  - `ApiClient` 在下一微任务立刻重发请求时，从 `tokensRef.current` 读到的仍是过期旧 Token，再次触发 `401` 并因 `_retried = true` 直接报错失败。
- **修复方案**（M3.2 / `v0.3.2`）：
  - 在 `AuthContext.tsx` 与 `AdminAuthContext.tsx` 的 `onTokensRefreshed`、`login`/`applyAuthResponse`、`clearSession` 中全部**同步更新 `tokensRef.current`**；
  - `ApiClient` 重试时直接透传刚刷新得到的 `access_token`，并提供 `ensureFreshToken()` 供长采集任务在每步上传前主动检查 JWT `exp`（剩余 < 5 分钟提前静默续期）；
  - 管理员端同步新增本地分阶段断点检查点（`crawlerCheckpoint.ts`），即使断网中断也可一键跳过下载转码与已上传曲目继续续传，杜绝重复建歌。
- **防复发规范**：凡是供 `ApiClient` / 异步回调立即读取的 React `useRef` 状态，更新 `setState` 时必须**同步更新 `ref.current`**，切勿等待下一次 React 渲染周期。

---

## BUG-007（M3.2 / 2026-12-19）：梯度排行已分级卡片展开下拉菜单被下方梯度行遮挡

- **影响范围**：用户端 `Honey & Starlight`（`MyTierBoardTab.tsx`）
- **错误现象**：`S` 行的已分级卡片点击右侧 `⌄` 展开菜单后，除第一项外其余选项全部被紧邻的 `A` 行、`B` 行卡片挡住。
- **根本原因**：每条梯度行都使用了毛玻璃类 `hs-glass`（含 `backdrop-filter: blur(...)`），按 CSS 规范会创建独立层叠上下文（Stacking Context）；子菜单即使设置 `z-50` 也无法跨越父行层叠边界，会被 DOM 顺序靠后的兄弟梯度行覆盖。
- **修复方案**（M3.2 / `v0.3.2`）：将打开的卡片下拉菜单改为 `createPortal(..., document.body)` 固定定位渲染，自动计算视口空间（靠近底部自动向上弹出）并在滚动/缩放/Esc/点击外部时自动关闭。
- **防复发规范**：任何位于 `backdrop-filter` / `transform` / `overflow` 容器内的浮层下拉菜单，一律使用 `Portal` 挂载到 `document.body`。

---

## BUG-006（M3.1 / 2026-12-19）：`yt-dlp` 采集报 `WARNING: No title found` 中断且真实 `ERROR:` 被吞

- **影响范围**：管理员端 `Honey & Starlight Studio`（单曲采集、歌回批量切片）
- **错误现象**：
  ```text
  错误: yt-dlp 下载失败: WARNING: [youtube] No title found in player responses; falling back to title from initial data. Other metadata may also be missing
  ```
  下载在 2～3 秒内中断，但日志只出现了一条无害的 `WARNING`，看不到具体失败原因。
- **根本原因（双因素叠加）**：
  1. **外部真实失败原因**：YouTube 对当前代理出口 IP 触发了临时校验，第 2 行真实报错为：
     `ERROR: [youtube] <id>: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.`
  2. **日志截断代码 Bug**：M3 重构后台进度条时，`frontend/apps/admin/src-tauri/src/crawler.rs` 使用了 `BufReader::lines().map_while(Result::ok)` 读取 `yt-dlp` / `ffmpeg` 的管道输出。Windows 控制台默认 GBK/CP936 编码下，报错文本里的全角弯引号 `’`（或中日文标题字符）属于非法 UTF-8 字节，导致 `lines()` 返回 `Err(InvalidData)`，`.map_while(Result::ok)` **立即提前终止读取并丢弃后续所有 stderr 行**，把真正的 `ERROR:` 吞掉了。
- **修复与解决方案**：
  - **代码修复**（commit `280e462`，`frontend/apps/admin/src-tauri/src/crawler.rs`）：
    1. 改用 `BufRead::read_until(b'\n', &mut raw)` + `String::from_utf8_lossy(&raw)` 逐行容错读取 `stdout` 与 `stderr`，彻底杜绝非 UTF-8 字节截断日志；
    2. 给 `yt-dlp` 子进程强制注入环境变量 `PYTHONIOENCODING=utf-8` 与 `PYTHONUTF8=1`；
    3. 失败时优先提取所有 `ERROR:` 行输出，并在命中 `sign in to confirm` / `not a bot` 时追加中文排查提示。
  - **运维/使用侧解决**：切换代理软件的干净出口节点（香港/日本/新加坡/台湾等），或在管理员端「采集与切片」顶部环境栏填入浏览器扩展（如 *Get cookies.txt LOCALLY*）导出的 `cookies.txt` 路径。
- **防复发规范**：在 Windows Tauri Rust 代码中读取任何外部 CLI 进程输出时，**禁止使用 `BufRead::lines().map_while(Result::ok)`**，必须使用字节读取 + `from_utf8_lossy`。

---

## BUG-005（M3.1 / 2026-12-19）：Windows 桌面端梯度排行鼠标拖拽无反应

- **影响范围**：用户端 `Honey & Starlight`（梯度排行 → 我的梯度表）
- **错误现象**：前端组件已写 HTML5 `draggable` / `onDragStart` / `onDrop`，但在打包后的 Windows 桌面端里鼠标完全拖不动歌曲卡片，只能用下拉框选择分级。
- **根本原因**：Tauri v2 窗口在 Windows WebView2 上**默认开启 `dragDropEnabled: true`**（原生操作系统文件拖放拦截），会直接劫持并吞掉页面内的 HTML5 拖拽事件。
- **修复方案**（commit `322126c`）：
  - 在 `frontend/apps/player/src-tauri/tauri.conf.json` 主窗口显式配置 `"dragDropEnabled": false`；
  - 在 `MyTierBoardTab.tsx` 中补齐 `cursor-grab`、`select-none`、`onDragEnd` 清理及封面 `<img>` `draggable={false}` 防止图片拖拽残影干扰。

---

## BUG-004（M3 / 2026-12-18）：`yt-dlp` / `ffmpeg` 采集转码时管理员端整窗卡死无响应

- **影响范围**：管理员端 `Honey & Starlight Studio`
- **错误现象**：点击单曲采集或歌回切片后，整个窗口卡死假死直到命令行执行完毕。
- **根本原因**：Tauri 同步命令 `#[tauri::command] fn` 默认运行在 Windows 主 UI 线程上，直接调用阻塞的 `cmd.output()` 会冻结整个 WebView 渲染循环。
- **修复方案**（commit `9bd57ae`）：
  - 将所有阻塞型外部命令重构为 `async fn` + `tauri::async_runtime::spawn_blocking`，并附加 Windows `CREATE_NO_WINDOW (0x08000000)` 防止弹出黑框；
  - 新增 `CrawlerProgressState` 共享进度状态与四阶段实时进度条面板。

---

## BUG-003（M2.2 / 2026-12-18）：1.5 小时歌回直播上传阿里云 59 秒后报「无法连接到服务器」

- **影响范围**：管理员端大音频上传 + 阿里云 Nginx / FastAPI 后端
- **错误现象**：1.5 小时歌回转码 M4A 192kbps（约 130 MB）在上传至云端 59 秒时报错 `无法连接到服务器`，且在曲库留下了没有音频的孤儿记录。
- **根本原因**：
  1. 后端原音频大小上限 `AUDIO_LIMIT = 100 MiB`，Nginx `client_max_body_size 120m`；
  2. Nginx `@upload_too_large` 返回 `413` 时缺少 CORS 响应头，且 `proxy_request_buffering off` 提前断开连接，WebView2 `fetch()` 抛出 `TypeError: Failed to fetch`，被前端映射为通用网络断连提示；
  3. 上传前 Rust `read_local_file_bytes` 返回 `Vec<u8>` 经 JSON 数组序列化导致大文件 IPC 停顿约 11 秒；
  4. 先建曲目记录再传音频，上传失败未回滚删除。
- **修复方案**（commit `ae01271`）：
  - 后端上限升至 `500 MiB`，新增 `AudioFormParser` 直接流式落盘至媒体卷 `.staging/`（不占 `/tmp`、不撑爆 384m 内存限额）；
  - `deploy/nginx.conf` 放宽至 `520m` / `600s` 超时，并给 `413` 响应补齐 CORS 头；
  - 管理员端 Rust 改用 `tauri::ipc::Response` 二进制传输，且上传失败自动 `DELETE` 清理孤儿曲目记录。

---

## BUG-002（M2.1 / 2026-12-18）：全屏沉浸页播到最后几句歌词时背景连同收起按钮一起上抬

- **影响范围**：用户端 `Honey & Starlight`（全屏沉浸播放页）
- **错误现象**：歌词滚动到末尾几句时，触发外层视口滚动，把顶部「收起沉浸播放」按钮和背景一起顶出屏幕。
- **根本原因**：调用 `element.scrollIntoView()` 会连锁滚动外层祖先容器。
- **修复方案**（commit `cbec061`）：改为手动计算歌词滚动容器内部的 `container.scrollTop` 并锁定外层 `overflow-hidden`，彻底隔离滚动传播。

---

## BUG-001（M1 / 2026-12-17）：`yt-dlp` 下载 YouTube 缺少 JS 运行时 / 未找到 `ffmpeg`

- **影响范围**：管理员端本地采集（以及 M4 用户端采集规划）
- **错误现象**：新版 `yt-dlp` 解析 YouTube JS 签名挑战（EJS / n-sig）失败或合并音视频时找不到 `ffmpeg`。
- **修复与防踩坑规范**（commit `522b801`，M4 已于 commit `eb07e6d` 落地）：
  - 管理员端显式传入 `--js-runtimes node` 与 `--ffmpeg-location <ffmpeg_path>`；
  - **M4 已落地防踩坑实现（`v0.4.0` / `eb07e6d`）**：`yt-dlp.exe` 与 `ffmpeg.exe` 均无需 Python，双端共享的「一键依赖检测安装器」已同步检测 `node` / `deno`，若本机无 `node` 则自动下载单文件独立 `deno.exe` 至 `%LOCALAPPDATA%\Honey & Starlight\tools\` 并在调用 `yt-dlp` 时显式注入 `--js-runtimes`，彻底避免普通用户重踩 M1 坑。

---

## 新增记录模板（后续报错按此格式追加）

```markdown
## BUG-XXX（阶段 / YYYY-MM-DD）：简明标题

- **影响范围**：用户端 / 管理员端 / 后端 / 部署
- **错误现象**：贴出关键日志或界面表现
- **根本原因**：定位到的根因
- **修复方案**：关联 commit、改动文件与验证结果
- **防复发规范**：后续开发需遵守的约束
```
