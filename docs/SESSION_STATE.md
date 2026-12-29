# 项目断点状态（SESSION_STATE）

- **最后更新**：2026-12-29 21:16
- **当前阶段**：`Android A2 正式版（v0.2.0 / versionCode=2002，已含 BUG-020 五项实测修复）编译签名与归档完成，待用户覆盖安装复测通过后启动 Android A3（v0.3.0 全局悬浮歌词）`（PC 双端 `v0.5.1` 严格冻结，后端零改动）
- **当前状态**：`阿里云 M5 后端（Alembic head = 0006）在线稳定运行，A1/A2 零后端改动；正式包 release\android\v0.2.0\Honey-Starlight_android_v0.2.0-arm64.apk（62.40 MB，versionCode=2002，v2/v3 同密钥验签通过）及 docs/tasks/a2-delivery-report.md 已更新落盘`

## 1. 关键入口索引（防幻觉精准定位，勿盲扫全仓）
- 设计文档：[PRD.md](file:///e:/hachi%20player/docs/PRD.md)、[UI_SPEC.md](file:///e:/hachi%20player/docs/UI_SPEC.md)（已升级至 `v1.7`，锁定 Android A1–A3 规划与移动端交互规范）、[ANDROID_ARCHITECTURE.md](file:///e:/hachi%20player/docs/ANDROID_ARCHITECTURE.md)（已升级至 `v1.2`，锁定 A2.1 审查 5 项修复、方案 A 存储目录与 VPN 切换网络自愈设计）、[API_CONTRACT.md](file:///e:/hachi%20player/docs/API_CONTRACT.md)（`v1.6`，后端零改动直接复用）
- 问题排查档案：[TROUBLESHOOTING.md](file:///e:/hachi%20player/docs/TROUBLESHOOTING.md)（持续归档 `BUG-001`~`BUG-019` 及后续全部报错、根因与防复发规范）
- 全版本交付档案：`docs/tasks/`（**强制归档规范**：无论后端走 CLI、走 MCP 或纯前端/Rust/Kotlin 改动，每个版本交付完均必须产出统一口径的 `docs/tasks/<阶段>-delivery-report.md`；已完整归档 `m1` ~ `m5.1` 共 12 份全量交付报告，后续新增 `a1` ~ `a3` 交付报告）
- 前端 Monorepo（Gemini 负责）：
  - 共享层：`frontend/packages/shared/`（严格遵循**只增不改 Additive-Only**，含 `ApiClient`、`types/local.ts`、`types/byok.ts`、`ByokLyricsModal.tsx`、`RangeReanchorModal.tsx`、`utils/lyrics.ts` 4 级容错三轨 JSON 解析与区间重锚定）
  - PC 用户端桌面 App（`v0.5.1`，**已验收并暂停冻结，不动代码**）：`frontend/apps/player/`
  - PC 管理员端桌面 App（`v0.5.1`，**已验收并暂停冻结，不动代码**）：`frontend/apps/admin/`
  - Android 用户端 App（A1 `v0.1.0` 已验收，A2.1 `v0.2.0-a2.1` 已打包待真机验收，独立子包）：`frontend/apps/mobile/`（Tauri v2 Android + React 18 + Tailwind + Kotlin Media3 & `youtubedl-android:0.18.1` 插件 `tauri-plugin-mobile-bridge`，仅构建 `arm64-v8a`）
- 本机正式打包产物（`release/`，已 `.gitignore`；**强制归档规范**）：
  - Windows 桌面端：`release\vX.Y.Z\`（最新为 `release\v0.5.1\`：`Honey & Starlight_v0.5.1.exe`、`Honey & Starlight_v0.5.1_Setup.exe`、`Honey & Starlight Studio_v0.5.1.exe`；历史 `v0.1.0` ~ `v0.5.0`）
  - Android 移动端（独立版本号从 `v0.1.0` 起算）：`release\android\vX.Y.Z\Honey-Starlight_android_vX.Y.Z-arm64.apk`（A1 对应 `release\android\v0.1.0\`）
- 云端部署增量包目录（`deploy_tar_gz/`，已 `.gitignore`）：
  - `deploy_tar_gz\hachi-m1-deploy.tar.gz` ~ `hachi-m4.2-deploy.tar.gz`、`hachi-m5-deploy.tar.gz`（67.8 KB，含 `0006` 自动迁移与全类型歌回歌词放开）
- 后端与部署（Codex 负责）：
  - 增量迁移：`0001` → `0002` → `0003` → `0004` → `0005` → `0006`（当前 `head = 0006`，`0006_m5_lyrics_ai_byok.py` 扩展 `track_lyrics.source` 支持 `'ai_byok'` 并放开全类型曲目歌词读写）
  - M4 / M4.2 / M5 接口：`GET /api/v1/lyrics/search`（只读限流代理）、`GET /api/v1/config/bootstrap`（公开热迁移引导）、全类型曲目 `PUT/GET` 歌词与 `ai_byok` 来源标签
  - 后端测试：`backend/tests/`（**142 passed, 0 failed**，含 M5 4 例新测试）
- **Codex 活跃 `session_id`**：`01a27fdc-a067-7353-aa2f-2217e6322232`（见 `docs/.codex-checkpoint.json`）

## 2. 已完成且已验收（Verified）
- [x] **M1 全量交付与阿里云 2C2G 上线**
- [x] **M2 / M2.1 / M2.2 全量交付与真机修复**
- [x] **M3 / M3.1 / M3.2 全量交付与真机验收通过**（用户已确认 M3.2 实机复测无问题）
- [x] **M4（`v0.4.0`）后端交付与独立验收（Codex `session_id: 01a27fdc-a067-7353-aa2f-2217e6322232`）**：
  - 严格隔离在 `backend/`，零迁移、零新增依赖；
  - `GET /api/v1/lyrics/search` 支持活跃普通用户与管理员只读查询网易云优先+LRCLIB，接入 Redis 20 次/60 秒限流，绝不写库；
  - 独立复跑 `pytest`：**130 passed, 0 failed**。
- [x] **M4（`v0.4.0`）双端前端、Rust 本地引擎与桌面打包验收（Gemini）**：
  - 全工作区 `typecheck` + 双端 `vite build` 零错误零警告；
  - 双端 Rust `cargo check` 与 `--release` 编译零警告零错误；
  - 产出 `Honey & Starlight_v0.4.0.exe`、`Honey & Starlight_v0.4.0_Setup.exe`、`Honey & Starlight Studio_v0.4.0.exe` 及 `deploy_tar_gz\hachi-m4-deploy.tar.gz`。

- [x] **M4.1（`v0.4.1`）用户端本机单曲链接获取补齐（Gemini，零后端改动）**：
  - 同步更新 `PRD.md` / `UI_SPEC.md` / `API_CONTRACT.md`；
  - `local_slicer.rs` 新增 `local_crawl_single_track` 命令（复用零 Python 一键工具、代理/`cookies.txt`、`BUG-006` 容错日志及「标准 192k M4A / 保留原音质」开关，自动读取视频标题/频道并支持手动覆写元信息，直接落盘本机曲库）；
  - `LocalSlicerTab.tsx` / `LocalStudioPage.tsx` 升级为「在线采集与切片」含「单曲链接获取」与「歌回批量切片」双模式切换；打包 `Honey & Starlight_v0.4.1.exe` 与 `Setup.exe` 全绿。
- [x] **M4.2（`v0.4.2`）用户端服务器地址集中治理与防死锁热迁移（Codex + Gemini）**：
  - 后端（Codex）：`0005_m42_client_server_url.py` 无损新增 `client_server_url` 列，新增公开轻接口 `GET /api/v1/config/bootstrap` 与严格 URL 校验，全量 `pytest` **138 passed, 0 failed**；
  - 双端前端与打包（Gemini）：管理端登录页保留自定义地址、外观页新增「校验并下发」防锁死卡片；用户端 `.env.local` 注入默认引导地址（严格 `.gitignore` 不入源码）、登录页默认隐藏地址框（连点 Logo 5 次或断连报错可展开逃生舱）、设置页收口为折叠状态栏、启动自动静默热迁移；产出 `release\v0.4.2\` 三份产物与 `deploy_tar_gz\hachi-m4.2-deploy.tar.gz`。

## 3. 中断点 / 未完成项（In Progress / Blocker）
- [x] **M5 / M5.1（`v0.5.1`）PC 双端实测通过并暂停冻结**：
  - 阿里云 `hachi-m5-deploy.tar.gz`（`0006 head`）运行稳定；`BUG-012`（悬浮歌词）与 `BUG-013/014/015`（智谱 GLM-ASR+GLM 流式三段进度条与 4 级容错 JSON 解析）已全部完成实测；PC 端 `frontend/apps/player/` 与 `frontend/apps/admin/` 暂停冻结。
- [x] **Android 编译基础环境核验通过**：`D:\Android Studio\jbr`（JDK `21.0.8`）、`D:\Android_Studio_Sdk`（`android-36` / `build-tools 35.0.0 & 36.1.0`）、`D:\Android_Studio_Sdk\ndk\27.2.12479018`（`r27c`）均已就绪（开机/编译脚本将会话级注入，不污染系统全局 JDK 8）。
- [x] **Android A1 规划与架构文档落盘**：`docs/ANDROID_ARCHITECTURE.md`、`docs/PRD.md`（v1.7）、`docs/UI_SPEC.md`（v1.7）已更新对齐。
- [x] **Android A1（`v0.1.0`）全栈实现、编译签名与归档完成（Gemini，零后端改动、PC 零回归）**：
  - 完成 `frontend/apps/mobile/` Tauri v2 Android 工程、Kotlin Media3 音频服务与系统桥接插件（`MobileAudioService` / `MobileBridgePlugin` / `SystemHelpers`）、Rust 离线音频缓存及全部移动端 Spotify 风格 UI（首页/搜索/曲库/专辑/全屏三轨歌词/评论/离线缓存/触屏梯度排行与高清海报存相册分享/小米防杀引导与设置）；
  - 全工作区 `npm run typecheck`（4 包）、`npm run build:mobile`、Rust `aarch64-linux-android` release、`Gradle 8.13 + AGP 8.13.0` `assembleArm64Release` + `lintVital` 全部 0 错误；
  - 产出 `release\android\v0.1.0\Honey-Starlight_android_v0.1.0-arm64.apk`（`18.08 MB`，v2/v3 验签通过，`arm64-v8a` 单架构，`usesCleartextTraffic=true`，已含 `BUG-016` 与 `BUG-017` 修复），落盘 `docs/tasks/a1-delivery-report.md`。
- [x] **Android A1（`v0.1.0`）真机验收通过**：用户已在真机完成安装与全流程实测（`BUG-016` 参数错配与 `BUG-017` 起播 30 秒闪退均已复测通过）。
- [x] **Android A2.1（`v0.2.0-a2.1`）全栈开发、编译签名与归档完成（Gemini，零后端改动、PC 零回归）**：
  - 集成 Maven Central `youtubedl-android:0.18.1`（`library` + `ffmpeg`，内置 Python + `yt-dlp` + `ffmpeg` + `QuickJS`），实现懒加载初始化、独立 `dataSync` 前台服务（通知栏进度条/一键取消 + WakeLock/WifiLock + 临时文件自动清扫）；
  - 实现 3 步引导式采集与歌回智能双策略切片向导、内置 WebView 一键提取 YouTube Cookies + SAF/粘贴兜底、代理分流（默认跟随 VPN）与 GitHub 镜像 `yt-dlp` 内核热更新；
  - 实现手机纯本地曲库（SAF 导入复制到私有目录 + 元数据/封面编辑 + 导出至系统 `Music/HoneyStarlight`）与云端+本机混合歌单；
  - 产出 `release\android\v0.2.0-a2.1\Honey-Starlight_android_v0.2.0-a2.1-arm64.apk`（`62.32 MB`，`versionCode=2000`，v2/v3 同密钥验签通过），落盘 `docs/tasks/a2.1-delivery-report.md`。
- [x] **Android A2.1 首轮真机测试与审查收口（2026-12-29）**：YouTube 单曲采集、WebView 提取 Cookies、本地曲库与热更新已实机跑通；用户提交 5 项改进清单（完成态 0% 误显、临时源音频清理提示、方案 A 存储目录查看/切换、VPN 切换自愈断连、B 站域名直连与端口拒绝提示），全部已落盘文档，确定与 A2.2 一并开发交付正式 `v0.2.0`。
- [x] **Android A2（`v0.2.0` 正式版）全栈开发、编译签名与归档完成（2026-12-29，Gemini，零后端改动、PC 零回归）**：
  - 一次性修复 A2.1 首轮真机审查全部 5 项问题（`BUG-019` VPN/切网自愈原生 HTTP 通道 + `ConnectivityManager` 回调 + ExoPlayer 断流续播、采集完成态稳态保留与清理空间明示、方案 A 内部/外部专属存储目录查看切换、B 站自动直连与 `Connection refused` 中文引导）；
  - 完整落地 A2.2 手机歌词工作室：原生 `MobileByokService`（`dataSync` 前台服务 + 通知栏进度/取消 + 内置 ffmpeg 25s 分段 + 智谱 ASR/GLM 流式关闭思考 & Gemini/Qwen-Omni 多模态）、Rust 本地歌词原子持久化、网易云/LRCLIB 在线检索 + SAF `.lrc/.srt` 导入、全屏防息屏 `onPointerDown` 触屏打点台（实时原生毫秒查询 + `-120ms` 反应补偿 + 撤回）与区间重锚定，并打通本机曲目全屏三轨歌词滚动播放；
  - 产出 `release\android\v0.2.0\Honey-Starlight_android_v0.2.0-arm64.apk`（`62.40 MB`，`versionCode=2002`，含 `BUG-020` B 站直连修复、全弹窗 Portal 防遮挡与拖拽展开、采集 Toast 去重、全页面原生左滑返回栈；v2/v3 同密钥验签通过，`SHA-256: 2FC8028DEEE8E165C991CD58BBCFDB0990CB945D75A0D553A8FB00E6FD14C374`），落盘 `docs/tasks/a2-delivery-report.md`。
- [ ] **待用户真机验收 Android `v0.2.0` 后启动 Android A3（`v0.3.0` 安卓全局透明穿透悬浮歌词 + 通知栏防锁死解锁）**。

## 4. 下一步唯一优先动作（Next Action）
1. 等待用户覆盖安装 `release\android\v0.2.0\Honey-Starlight_android_v0.2.0-arm64.apk` 完成真机验收（重点复测 VPN 切换自愈、方案 A 存储切换、B 站直连、BYOK AI 前台歌词生成与全屏触屏打点台）；验收通过后启动 Android A3（`v0.3.0`）。
