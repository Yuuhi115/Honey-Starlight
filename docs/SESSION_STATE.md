# 项目断点状态（SESSION_STATE）

- **最后更新**：2026-12-23 20:55
- **当前阶段**：`M5（v0.5.0）全量开发与打包完成（待云端部署与真机验收）`（用户端默认 GitHub 加速镜像 + 梯度表自适应分享长图 + Windows 透明置顶穿透桌面悬浮歌词 + 方案 A 双端 BYOK AI 歌回歌词与区间重锚定，含后端 `0006` 无损微迁移）
- **当前状态**：`M5 后端（142 passed，Alembic head = 0006）、双端前端/Rust 与 v0.5.0 正式桌面/云端打包全部验收通过，等待部署 hachi-m5-deploy.tar.gz 并实机验收`

## 1. 关键入口索引（防幻觉精准定位，勿盲扫全仓）
- 设计文档：[PRD.md](file:///e:/hachi%20player/docs/PRD.md)、[UI_SPEC.md](file:///e:/hachi%20player/docs/UI_SPEC.md)、[API_CONTRACT.md](file:///e:/hachi%20player/docs/API_CONTRACT.md)（已升级至 `v1.6`，完整锁定 M1~M5 全部契约）
- 问题排查档案：[TROUBLESHOOTING.md](file:///e:/hachi%20player/docs/TROUBLESHOOTING.md)（持续归档 `BUG-001`~`BUG-011` 及后续全部报错、根因与防复发规范）
- 全版本交付档案：`docs/tasks/`（**强制归档规范**：无论后端走 CLI、走 MCP 或纯前端/Rust 改动，每个版本交付完均必须产出统一口径的 `docs/tasks/<阶段>-delivery-report.md`；已完整归档 `m1` ~ `m5` 共 11 份全量交付报告，同时保留原始 Codex 后端任务/报告）
- 前端 Monorepo（Gemini 负责）：
  - 共享层：`frontend/packages/shared/`（M4 新增 `types/local.ts`：`LocalTrackRecord`、`HybridPlaylistsState`、`StoragePathsInfo`、`ManagedToolsStatus`、`ToolInstallProgress` 及 `isLocalTrack`/`localTrackToTrackSummary` 统一轨道适配器）
  - 用户端桌面 App（`v0.4.2`）：`frontend/apps/player/`
    - Rust 层：`src-tauri/src/storage.rs`（三目录持久化与动态 `asset_protocol_scope` 放行 + 原生目录/文件对话框）、`tools_manager.rs`（零 Python 一键安装 `yt-dlp.exe`/`ffmpeg.exe`/`ffprobe.exe`/`deno.exe`）、`local_library.rs`（完整拷贝导入 + 元数据/封面提取 + 本机歌词/混合歌单）、`local_slicer.rs`（`local_crawl_single_track` 单曲采集 + `local_slice_stream` 歌回切片，`m4a_192k` / `original` 音质切换 + `local_http_get`）
    - UI 层：`LocalLibraryContext.tsx`、`LocalStudioPage.tsx`（`LocalLibraryTab` / `LocalLyricsStudioTab` / `LocalLyricsSearchModal` / `LocalSlicerTab`）、升级 `AuthContext.tsx` / `AuthScreen.tsx` / `SettingsPage.tsx`（M4.2 构建期注入 + `/config/bootstrap` 静默热迁移 + 登录页默认隐藏/逃生舱 + 设置页折叠连接栏）、`PlayerContext.tsx` / `SyncedLyricsPanel.tsx` / `FullscreenPlayer.tsx` / `TrackRow.tsx` / `PlaylistsPage.tsx`
  - 管理员端桌面 App（`v0.4.2`）：`frontend/apps/admin/`
    - Rust 层新增 `src-tauri/src/tools_manager.rs`，与用户端共享 `%LOCALAPPDATA%\Honey & Starlight\tools\` 目录并自动适配 `node`/`deno` JS 运行时；`CrawlerPage.tsx` 接入一键安装缺失依赖与 GitHub 加速镜像前缀；`ThemeConfigPage.tsx`（M4.2）顶部新增「用户端服务器地址下发（热迁移配置）」卡片与保存前强制健康检查保护。
- 本机正式打包产物（`release/`，已 `.gitignore`；**强制归档规范**：所有桌面端正式 `.exe` 与安装包均按版本号放入 `release\vX.Y.Z\` 子目录，无对应版本文件夹则自动新建，根目录不再散放无版本号重复文件）：
  - `release\v0.5.0\Honey & Starlight_v0.5.0.exe`（10.14 MB，含默认镜像、梯度分享长图、Windows 穿透桌面悬浮歌词、本地 BYOK AI 与区间重锚定）
  - `release\v0.5.0\Honey & Starlight_v0.5.0_Setup.exe`（2.29 MB 中文 NSIS 安装包）
  - `release\v0.5.0\Honey & Starlight Studio_v0.5.0.exe`（开放全类型含歌回歌词编辑、BYOK AI 三轨生成与区间重锚定）
  - 历史归档：`release\v0.1.0\` ~ `v0.4.2\`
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
- [x] **M5（`v0.5.0`）后端与双端开发打包完成**：
  - 后端（Codex）：`0006` 迁移 + 放开全类型曲目歌词读写，全量 `pytest` **142 passed, 0 failed**；
  - 双端前端 & Rust（Gemini）：默认镜像（仅用户端）、梯度长图导出、Windows 穿透桌面悬浮歌词、双端 BYOK AI 歌回三轨与区间重锚定全部打包完毕。
- [ ] **待云端部署与 `v0.5.0` 真机验收**：部署 `deploy_tar_gz/hachi-m5-deploy.tar.gz` 至阿里云后，实测上述 4 项新功能。

## 4. 下一步唯一优先动作（Next Action）
1. 用户部署 `deploy_tar_gz/hachi-m5-deploy.tar.gz` 至阿里云（容器重启自动无损迁移至 `0006`），并对 `release\v0.5.0\` 中的用户端与管理员端进行真机验收测试；如有问题随时记录入 `docs/TROUBLESHOOTING.md` 并定向修复。
