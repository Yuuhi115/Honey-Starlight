# Android A2（v0.2.0 正式版）阶段交付报告

- **版本 / 阶段**：`Android A2（v0.2.0）` — 合并交付 **A2.1 首轮真机审查 5 项体验/稳定性修复（`BUG-019` + 存储目录方案 A）** 与 **A2.2 手机歌词工作室 / BYOK AI 原生前台服务 / 全屏触屏打点台**
- **交付日期**：2026-12-29
- **独立版本号**：`versionName: 0.2.0`、`versionCode: 2003`（包名 `com.honeystarlight.mobile`，与 `v0.1.0` / `v0.2.0-a2.1` / `build 2001` 同密钥签发，`versionCode` 严格递增支持直接无损覆盖升级）
- **职责范围**：
  - **后端（零改动）**：阿里云维持 M5（`Alembic head = 0006`），复用 `GET /api/v1/lyrics/search` 等现成接口，**0 处后端改动**、无需重建或重启容器。
  - **PC 双端（零改动冻结）**：`frontend/apps/player/`（`v0.5.1`）与 `frontend/apps/admin/`（`v0.5.1`）**零改动**。
  - **共享层（严格 Additive-Only）**：`frontend/packages/shared/src/api/client.ts` 仅新增可选钩子 `fetchImpl?: typeof fetch`，不改任何已有签名。
  - **Android 移动端（Gemini）**：`frontend/apps/mobile/` 全栈实现（Kotlin + Rust + React 18）、`arm64-v8a` 打包、同密钥签名与 `aapt2` 验签。

---

## 1. 交付功能与代码清单

### 1.1 A2.1 首轮真机审查 5 项修复（`BUG-019` + 存储方案 A）
1. **VPN / 网络切换断连自愈（根治需杀后台重开）**：
   - [MobileBridgePlugin.kt](file:///e:/hachi%20player/frontend/apps/mobile/tauri-plugin-mobile-bridge/android/src/main/java/com/honeystarlight/mobilebridge/MobileBridgePlugin.kt)：冷启动注册 `ConnectivityManager.registerDefaultNetworkCallback()`，网络变化时主动刷新 `WebView.setNetworkAvailable(online)`、向前端派发 `hs-network-changed` 事件并触发 `MobileAudioService.onNetworkRecovered()`；新增 `nativeHttpRequest` 命令（使用 `cm.activeNetwork.openConnection()` + `Connection: close` + 15s 超时 + 幂等请求自动换新 Socket 重试），彻底绕开 WebView Keep-Alive 死连接池；同步升级 `downloadToFile` 走活跃网卡。
   - [client.ts](file:///e:/hachi%20player/frontend/packages/shared/src/api/client.ts) & [AuthContext.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/state/AuthContext.tsx)：移动端 `ApiClient` 注入 `nativeHttpFetch`（FormData 保持浏览器通道）；移除 `navigator.onLine` 假离线锁死，切网与切回前台自动探测 `/api/v1/health` 恢复在线态。
   - [MobileAudioService.kt](file:///e:/hachi%20player/frontend/apps/mobile/tauri-plugin-mobile-bridge/android/src/main/java/com/honeystarlight/mobilebridge/MobileAudioService.kt)：云端流式播歌遇切网报错记录断流进度，待网络恢复自动重新拉取播放票据并从断点续播。
2. **采集完成后不再误跳「等待启动 0%」**：
   - [CrawlStudioPage.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/pages/CrawlStudioPage.tsx)：入库完成后不再自动触发 `crawlerReset()`，稳态保留 `100% 全部完成` 结果页，仅在用户主动点「继续采集」或发起新任务时重置。
3. **明确展示临时源音频自动清理与释放空间**：
   - [MobileCrawlerService.kt](file:///e:/hachi%20player/frontend/apps/mobile/tauri-plugin-mobile-bridge/android/src/main/java/com/honeystarlight/mobilebridge/MobileCrawlerService.kt) & [crawlerBridge.ts](file:///e:/hachi%20player/frontend/apps/mobile/src/lib/crawlerBridge.ts)：清理临时目录前统计体积并通过 `cleanedTmpBytes` 回传前端结果卡片明示。
4. **存储目录方案 A（免特殊权限，查看 + 双目录切换）**：
   - [LocalMediaHelpers.kt](file:///e:/hachi%20player/frontend/apps/mobile/tauri-plugin-mobile-bridge/android/src/main/java/com/honeystarlight/mobilebridge/LocalMediaHelpers.kt)、[lib.rs](file:///e:/hachi%20player/frontend/apps/mobile/src-tauri/src/lib.rs)、[tauri.conf.json](file:///e:/hachi%20player/frontend/apps/mobile/src-tauri/tauri.conf.json)、[SettingsPage.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/pages/SettingsPage.tsx)：支持直观查看本地曲库、离线缓存及临时文件目录路径与占用体积，一键清理临时目录，并在「应用内部私有目录」与「外部专属目录（`/Android/data/com.honeystarlight.mobile/...`，免特殊权限）」间切换；同步将 `assetProtocol.scope` 放宽以正常加载外部目录本地封面，并同步 Rust `cache_dir` 缓存路径指针。
5. **B 站域名自动直连与 `Connection refused` 中文引导**：
   - [CrawlerEngine.kt](file:///e:/hachi%20player/frontend/apps/mobile/tauri-plugin-mobile-bridge/android/src/main/java/com/honeystarlight/mobilebridge/CrawlerEngine.kt) & [CrawlerSettingsSheet.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/components/CrawlerSettingsSheet.tsx)：识别 `bilibili.com` / `b23.tv` / `bilivideo.com` 等国内站点自动直连（绕过自定义代理、YouTube Cookies 与 `--remote-components ejs:github`），针对 `Errno 111 / Connection refused` 输出清晰中文引导。

### 1.2 A2.2 手机歌词工作室、BYOK AI 前台服务与触屏打点台
1. **原生 BYOK AI 前台服务（防息屏/切后台断连）**：
   - [ByokHttpHelper.kt](file:///e:/hachi%20player/frontend/apps/mobile/tauri-plugin-mobile-bridge/android/src/main/java/com/honeystarlight/mobilebridge/ByokHttpHelper.kt) & [MobileByokService.kt](file:///e:/hachi%20player/frontend/apps/mobile/tauri-plugin-mobile-bridge/android/src/main/java/com/honeystarlight/mobilebridge/MobileByokService.kt)：独立 `dataSync` 前台服务 + 通知栏实时进度与一键取消按钮 + `PARTIAL_WAKE_LOCK` / `WifiLock`；复用内置 `libffmpeg.so` 将音频转码并切分为 25 秒 16kHz 单声道 MP3 分段，完整支持 **两步模式（智谱 GLM-ASR-2512 + GLM 流式三轨，自动关闭智谱 `thinking` 并带不兼容自动重试）** 与 **单步原生音频多模态（Gemini / Qwen-Omni OpenAI 兼容流式）**；任务结束自动清理 `byok_tmp/`。
   - [MobileBridgePlugin.kt](file:///e:/hachi%20player/frontend/apps/mobile/tauri-plugin-mobile-bridge/android/src/main/java/com/honeystarlight/mobilebridge/MobileBridgePlugin.kt) & [AndroidManifest.xml](file:///e:/hachi%20player/frontend/apps/mobile/tauri-plugin-mobile-bridge/android/src/main/AndroidManifest.xml)：注册 `MobileByokService`，新增 `byokStartGenerate` / `byokGetStatus` / `byokCancel` / `byokReset`、`lyricsPickLrcFile`（SAF `.lrc/.srt/.txt` 选择器）以及 `setKeepScreenOn`（打点台屏幕常亮）。
2. **Rust 本地歌词持久化**：
   - [local_store.rs](file:///e:/hachi%20player/frontend/apps/mobile/src-tauri/src/local_store.rs) & [lib.rs](file:///e:/hachi%20player/frontend/apps/mobile/src-tauri/src/lib.rs)：新增 `local_get_lyrics` / `local_save_lyrics` / `local_delete_lyrics`（原子写入 `local_library/lyrics/<id>.json` 并同步曲目 `has_lyrics` 状态，删除曲目时自动连带清理歌词文件）。
3. **移动端歌词工作室、触屏打点台与播放联动**：
   - [lyricsBridge.ts](file:///e:/hachi%20player/frontend/apps/mobile/src/lib/lyricsBridge.ts)、[MobileByokSheet.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/components/MobileByokSheet.tsx)（含 3 段真实进度条、ASR 草稿预览、4 级容错 JSON 解析与原始输出兜底编辑器）、[MobileLyricsSearchSheet.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/components/MobileLyricsSearchSheet.tsx)（网易云优先 + LRCLIB 云端只读检索、本机 `.lrc/.srt` 导入与粘贴）、[MobileTapSyncOverlay.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/components/MobileTapSyncOverlay.tsx)（全屏防息屏、底部大尺寸 `onPointerDown` 零延迟拇指打点按钮、按下瞬间直读原生毫秒时间戳 + `-120ms` 反应提前补偿、撤回与 0.75x/1x/1.25x 变速）、[LyricsStudioPage.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/pages/LyricsStudioPage.tsx)（集成共享 `RangeReanchorModal` 区间重锚定、全局偏移与三轨行级编辑）。
   - [MobileLyricsView.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/components/MobileLyricsView.tsx)、[FullscreenPlayer.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/components/FullscreenPlayer.tsx)、[TrackActionSheet.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/components/TrackActionSheet.tsx)、[MinePage.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/pages/MinePage.tsx)、[App.tsx](file:///e:/hachi%20player/frontend/apps/mobile/src/App.tsx)：全面打通本机曲目三轨滚动歌词实时播放与各入口直达歌词工作室。

---

## 2. 编译、签名与产物验证

- **全工作区 TypeScript 校验**：`npm run typecheck`（`shared` / `player` / `admin` / `mobile`）全部 **0 错误**；
- **移动端前端构建**：`npm run build:mobile`（已注入 `.env.local` 生产引导地址）**0 错误**，产物 `index.js` `397.78 kB`（gzip `113.97 kB`）；
- **Rust Android 编译**：`aarch64-linux-android` release **0 错误 0 警告**；
- **Gradle + Kotlin + Lint**：`assembleArm64Release` + `lintVitalArm64Release` **BUILD SUCCESSFUL**；
- **对齐、同密钥签名与清单一览**：
  - **归档路径**：`release\android\v0.2.0\Honey-Starlight_android_v0.2.0-arm64.apk`
  - **包体大小**：`62.40 MB`（`65,433,454 bytes`，仅 `arm64-v8a` 单架构）
  - **SHA-256**：`35D9F2DB62D8B3966F33FDAEBC1357F6EE79B8809D51503FD7D14E999941315B`
  - **签名方案**：`v2 = true`、`v3 = true`（`Verifies`，与 `v0.1.0` / `v0.2.0-a2.1` 同密钥，`versionCode=2003` 可直接覆盖升级）
  - **Manifest 核验**：`package=com.honeystarlight.mobile`、`versionCode=2003`、`versionName=0.2.0`、`native-code='arm64-v8a'`、`extractNativeLibs=true`、`usesCleartextTraffic=true`、`MobileAudioService (mediaPlayback)`、`MobileCrawlerService (dataSync)`、`MobileByokService (dataSync)`。

---

## 3. v0.2.0 首轮实机审查修复（`BUG-020` / `build 2003`）与验收清单
- **已修复首轮实测发现的 5 项问题（`BUG-020`）**：
  1. 移除 `CrawlerEngine.kt` 中导致 `--proxy` 把 `--dump-json` 吃成代理域名的 `req.addOption("--proxy", "")`，恢复 B 站直连解析；
  2. 将 `BottomSheet` 通过 `createPortal(..., document.body)` 渲染在 `z-[25]`（不盖住 `z-30` 播放栏与 4-Tab 栏），并动态将底边停靠在播放栏正上方（`136px` / `66px`），彻底消除底部按钮被播放栏遮挡（在全屏播放器内唤起时自动置顶 `z-[100]`）；全屏打点台/海报预览/区间重锚定保持全屏显示；
  3. `BottomSheet` 顶部横杠与标题栏改为可实时拖拽上拉展开（最高 `92dvh` 安全区）/ 下拉收起或关闭的交互手柄；
  4. `CrawlStudioPage` 采集完成入库去重改为模块 + `sessionStorage` 持久化，重进采集页不再重复弹 Toast；
  5. `MobileBridgePlugin.kt` 接入原生 `OnBackPressedCallback` 联动前端 LIFO 返回栈（[backHandler.ts](file:///e:/hachi%20player/frontend/apps/mobile/src/lib/backHandler.ts)），实现全页面（含 4 个主 Tab 切换历史）左滑返回上一页/关闭弹窗、仅在根首页无弹窗左滑才退出 App。

- [ ] 直接覆盖安装 `Honey-Starlight_android_v0.2.0-arm64.apk`（设置页核对 `v0.2.0 (Android A2 · build 2003)`）；
- [ ] 验证 **B 站解析、弹窗防遮挡与上拉拖动、重进采集页不重复弹 Toast、全页面左滑返回**；
- [ ] 验证 **VPN 切换自愈、方案 A 存储切换、BYOK AI 前台歌词生成、全屏触屏打点台与三轨歌词持久化播放**。
