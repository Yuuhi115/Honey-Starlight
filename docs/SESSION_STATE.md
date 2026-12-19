# 项目断点状态（SESSION_STATE）

- **最后更新**：2026-12-19 10:26
- **当前阶段**：`M4.2（v0.4.2）全量交付与打包完成（待云端部署与多设备/多人系统性测试）`（用户端服务器地址集中治理：后端 `0005` 迁移入库下发热迁移 + 默认隐藏与应急逃生舱 + `.env.local` 构建期零泄露注入）
- **当前状态**：`M4.2 后端（138 passed，Alembic head = 0005）、双端前端与 v0.4.2 桌面/云端打包全部验收通过；用户暂缓系统性测试，待部署 hachi-m4.2-deploy.tar.gz 后统一在多设备与多人测试中验证`

## 1. 关键入口索引（防幻觉精准定位，勿盲扫全仓）
- 设计文档：[PRD.md](file:///e:/hachi%20player/docs/PRD.md)、[UI_SPEC.md](file:///e:/hachi%20player/docs/UI_SPEC.md)、[API_CONTRACT.md](file:///e:/hachi%20player/docs/API_CONTRACT.md)（已完整锁定 M1~M4 全部契约与 vNext 方向）
- 问题排查档案：[TROUBLESHOOTING.md](file:///e:/hachi%20player/docs/TROUBLESHOOTING.md)（持续归档 `BUG-001`~`BUG-011` 及后续全部报错、根因与防复发规范）
- 全版本交付档案：`docs/tasks/`（**强制归档规范**：无论后端走 CLI、走 MCP 或纯前端/Rust 改动，每个版本交付完均必须产出统一口径的 `docs/tasks/<阶段>-delivery-report.md`；已完整归档 `m1` ~ `m4.2` 共 10 份全量交付报告，同时保留原始 Codex 后端任务/报告）
- 前端 Monorepo（Gemini 负责）：
  - 共享层：`frontend/packages/shared/`（M4 新增 `types/local.ts`：`LocalTrackRecord`、`HybridPlaylistsState`、`StoragePathsInfo`、`ManagedToolsStatus`、`ToolInstallProgress` 及 `isLocalTrack`/`localTrackToTrackSummary` 统一轨道适配器）
  - 用户端桌面 App（`v0.4.2`）：`frontend/apps/player/`
    - Rust 层：`src-tauri/src/storage.rs`（三目录持久化与动态 `asset_protocol_scope` 放行 + 原生目录/文件对话框）、`tools_manager.rs`（零 Python 一键安装 `yt-dlp.exe`/`ffmpeg.exe`/`ffprobe.exe`/`deno.exe`）、`local_library.rs`（完整拷贝导入 + 元数据/封面提取 + 本机歌词/混合歌单）、`local_slicer.rs`（`local_crawl_single_track` 单曲采集 + `local_slice_stream` 歌回切片，`m4a_192k` / `original` 音质切换 + `local_http_get`）
    - UI 层：`LocalLibraryContext.tsx`、`LocalStudioPage.tsx`（`LocalLibraryTab` / `LocalLyricsStudioTab` / `LocalLyricsSearchModal` / `LocalSlicerTab`）、升级 `AuthContext.tsx` / `AuthScreen.tsx` / `SettingsPage.tsx`（M4.2 构建期注入 + `/config/bootstrap` 静默热迁移 + 登录页默认隐藏/逃生舱 + 设置页折叠连接栏）、`PlayerContext.tsx` / `SyncedLyricsPanel.tsx` / `FullscreenPlayer.tsx` / `TrackRow.tsx` / `PlaylistsPage.tsx`
  - 管理员端桌面 App（`v0.4.2`）：`frontend/apps/admin/`
    - Rust 层新增 `src-tauri/src/tools_manager.rs`，与用户端共享 `%LOCALAPPDATA%\Honey & Starlight\tools\` 目录并自动适配 `node`/`deno` JS 运行时；`CrawlerPage.tsx` 接入一键安装缺失依赖与 GitHub 加速镜像前缀；`ThemeConfigPage.tsx`（M4.2）顶部新增「用户端服务器地址下发（热迁移配置）」卡片与保存前强制健康检查保护。
- 本机正式打包产物（`release/`，已 `.gitignore`；**强制归档规范**：所有桌面端正式 `.exe` 与安装包均按版本号放入 `release\vX.Y.Z\` 子目录，无对应版本文件夹则自动新建，根目录不再散放无版本号重复文件）：
  - `release\v0.4.2\Honey & Starlight_v0.4.2.exe`（9.85 MB，内置生产引导地址、登录页默认隐藏地址框、支持启动热迁移）
  - `release\v0.4.2\Honey & Starlight_v0.4.2_Setup.exe`（2.22 MB 中文 NSIS 安装包）
  - `release\v0.4.2\Honey & Starlight Studio_v0.4.2.exe`（9.11 MB，含用户端服务器地址下发卡片，已修复 `BUG-010` `custom-protocol` 打包）
  - 历史归档：`release\v0.1.0\` ~ `v0.4.1\`
- 云端部署增量包目录（`deploy_tar_gz/`，已 `.gitignore`）：
  - `deploy_tar_gz\hachi-m1-deploy.tar.gz` ~ `hachi-m4-deploy.tar.gz`、`hachi-m4.2-deploy.tar.gz`（64.6 KB，含 M4 + M4.2 与 `0005` 自动迁移）
- 后端与部署（Codex 负责）：
  - 增量迁移：`0001` → `0002` → `0003` → `0004` → `0005`（当前 `head = 0005`，`0005_m42_client_server_url.py` 无损加列 `client_server_url`）
  - M4 / M4.2 新增接口：`backend/app/lyrics.py` 开放 `GET /api/v1/lyrics/search`（普通用户只读歌词搜索代理 + 20/60s 限流）；`backend/app/theme.py` 开放公开轻接口 `GET /api/v1/config/bootstrap`
  - 后端测试：`backend/tests/`（**138 passed, 0 failed**，含 M4 7 例 + M4.2 8 例）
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
- [ ] **M4 / M4.1 / M4.2 系统性测试暂缓（用户明确状态）**：用户暂不对 `v0.4.x` 做系统性实机测试，后续计划部署 `deploy_tar_gz/hachi-m4.2-deploy.tar.gz` 后在其他设备并邀请其他测试者统一验证。
- [ ] **vNext 已锁定方向（待 M4/M4.1 系统性验收后规划）**：
  1. 梯度表 2000×1200 分享长图导出（Canvas 2D）；
  2. Windows 透明置顶点击穿透桌面悬浮歌词；
  3. 歌回歌词方案（`Skill + BYOK AI` 生成含笑场与插话的日语原文/中文译文/罗马音三轨按序纯文本 → 歌词工作室敲空格打点 `Tap-to-Sync` + 区间重锚定）。

## 4. 下一步唯一优先动作（Next Action）
1. 等待用户将 `deploy_tar_gz/hachi-m4.2-deploy.tar.gz` 部署至阿里云（容器重启自动无损迁移至 `0005`），并在其他设备与多位测试者完成 M4 ~ M4.2（`v0.4.2` 双端）的系统性测试后，根据测试反馈统一修复或启动 **vNext**。
