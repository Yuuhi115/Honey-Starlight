# Android A4（v0.4.0）阶段交付报告

- **交付阶段**：Android 用户端 A4（正式版 `v0.4.0` / `versionCode = 4000`）
- **交付日期**：2026-12-29
- **执行分工**：纯 Gemini 实现（零后端改动、阿里云 M5 容器 `Alembic head = 0006` 零变动；PC 双端 `frontend/apps/player/` 与 `frontend/apps/admin/` 严格冻结零改动；YouTube 原有采集流程零改动）
- **实机验收状态**：`已编译签名归档，待用户覆盖安装统一实测（A4 B 站站内搜/登录/收藏夹批量采集/分享接收 + A2 留待统一测的 BYOK AI 与触屏打点台）`

---

## 1. 本阶段交付内容

### 1.1 B 站独立原生客户端与隔离登录态（`BilibiliClient.kt` + `BilibiliWebActivity.kt`）
- **完全国内直连 & 凭证隔离**：所有 B 站 API 与下载请求强制通过 `activeNetwork` 国内直连，绝不走自定义海外代理、绝不混用 YouTube Cookies；B 站登录凭证（`SESSDATA` / `bili_jct` / `DedeUserID` / `buvid3` / `buvid4`）仅存于手机私有目录（`SharedPreferences` + `filesDir/bili_cookies.txt`），绝不上传阿里云服务器；退出登录一键清空。
- **双模式原生 WebView（`BilibiliWebActivity.kt`）**：
  - **登录模式**：加载 `passport.bilibili.com` H5 登录页，支持手机号验证码、密码与调起本机 B 站 App 授权登录，自动捕获并持久化本地 Cookie；登录后 `CrawlerEngine.kt` 为 B 站下载自动注入 `bili_cookies.txt` 以获取更高音质流；
  - **网页版直搜兜底模式**：加载 `m.bilibili.com` 并屏蔽外跳 App 劫持，进入任意 `BV` 视频页时底部自动浮出 **「采集此视频」** 与 **「送去歌回切片」** 按钮，即便搜索 API 遇临时风控也能 100% 照常使用。

### 1.2 B 站站内搜索 + 个人收藏夹/合集多选批量采集
- **WBI 签名站内搜（`BilibiliSearchPanel.tsx`）**：
  - 实现标准 WBI `w_rid` + `wts` 签名与 `buvid3/buvid4` 自动引导，支持「综合 / 最多播放 / 最新发布」排序与分页加载，自动清洗高亮 HTML 标签；
  - 根据本机曲库 `source_url` 自动识别并标记 **「已采集」**；对 `≥ 20 分钟` 长视频标 **「歌回 / 长视频」** 并主推一键 **「送去歌回切片」**；支持多 P 视频展开 **「选分 P」** 抽屉（`BilibiliMultiPSheet.tsx`）。
- **个人收藏夹 & 订阅合集多选批量采集（`BilibiliFavoritesPanel.tsx`）**：
  - 分组展示 **「我创建的收藏夹（含私密）」** 与 **「收藏与合集（他人公开收藏夹 + UGC 合集）」**，支持夹内关键词筛选与分页；
  - 自动置灰已失效视频、标记已采集 `BV` 号，提供 **「全选未采集单曲」** 快捷按钮；单次勾选超过 20 首弹出防风控软提醒；
  - 底部确认卡片支持：**歌手名填充（默认「保留 UP 主名」，一键可切「统一 HACHI」）**、**音质（192k M4A / 原音质）**、**自动创建或追加到同名本地歌单**（升级 `LocalLibraryContext.ingestCrawledTracks` 自动按歌单名去重追加）。
- **防风控串行批量队列（`MobileCrawlerService.kt` `mode = "batch"`）**：
  - 严格单线程串行（并发 = 1），每首之间随机暂停 `2~4 秒` 礼貌限速（每 250ms 响应取消）；
  - 前台服务保活通知栏实时显示 `正在采集 3/12：曲名`；每完成一首立即清理该首临时目录降低空间占用；
  - 单首失败记录进 `failedItems` 并跳过不中断整批；若触发 `412 / -352` 风控立即暂停剩余队列保护账号。

### 1.3 B 站分享口令自动提取 & Android 系统分享菜单接收
- **分享口令识别（`extractMediaUrlFromShareText`）**：在链接输入框粘贴 `【标题】https://b23.tv/xxx` 或裸 `BV` 号时自动提取纯净链接并回填标题。
- **Android 系统 `ACTION_SEND` 接收（`ShareReceiveActivity.kt` + `ShareIntentStore`）**：在受 Git 追踪的插件清单中注册透明跳板 Activity（标签 `采集到 Honey & Starlight`），在 B 站 / YouTube / 浏览器点击「分享 → 更多 → 采集到 Honey & Starlight」后无论冷启动还是热唤醒均自动跳转采集页并填好链接。

---

## 2. 改动文件清单

- **Kotlin 原生插件（`frontend/apps/mobile/tauri-plugin-mobile-bridge/android/`）**：
  - 新增 `BilibiliClient.kt`、`BilibiliWebActivity.kt`、`ShareReceiveActivity.kt`
  - 更新 `AndroidManifest.xml`、`CrawlerEngine.kt`、`MobileCrawlerService.kt`、`MobileBridgePlugin.kt`
- **Rust 宿主与版本配置（`frontend/apps/mobile/src-tauri/`）**：
  - 更新 `src/lib.rs`（注册 10 个 A4 命令）、`tauri.conf.json`、`Cargo.toml`、`gen/android/app/build.gradle.kts`（升级至 `0.4.0` / `versionCode=4000`）
- **移动端前端（`frontend/apps/mobile/src/`）**：
  - 新增 `lib/bilibiliBridge.ts`、`components/BilibiliMultiPSheet.tsx`、`components/BilibiliSearchPanel.tsx`、`components/BilibiliFavoritesPanel.tsx`
  - 更新 `lib/crawlerBridge.ts`、`state/LocalLibraryContext.tsx`、`pages/CrawlStudioPage.tsx`、`pages/SettingsPage.tsx`、`App.tsx`

---

## 3. 编译、验证与交付产物

- **全工作区 TypeScript 校验**：`npm run typecheck`（`shared` / `player` / `admin` / `mobile` 四包）**0 错误**。
- **前端构建**：`vite build` 通过（`dist/assets/index-Bz7rdRM8.js`，`450.81 kB`）。
- **Rust 交叉编译**：`aarch64-linux-android` release 编译 0 错误 0 警告。
- **Gradle Release 打包**：`assembleArm64Release` + `lintVitalArm64Release` **BUILD SUCCESSFUL**。
- **正式签名产物**：
  - 路径：`release\android\v0.4.0\Honey-Starlight_android_v0.4.0-arm64.apk`
  - 包名 / 版本：`com.honeystarlight.mobile` · `versionName = 0.4.0` · `versionCode = 4000`
  - 架构：`arm64-v8a`
  - 签名验证：`apksigner verify` 通过（同 `honey-starlight-release.jks`，`v2 = true`、`v3 = true`，可直接覆盖安装）
  - 体积：`65,535,854 bytes`（`62.50 MB`）
  - SHA-256：`BB058464EDCF98F1F6FC2B03E515E36E91EDFAA9FC929CF714CB2476F79AA3AB`
