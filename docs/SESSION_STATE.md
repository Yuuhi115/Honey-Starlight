# 项目断点状态（SESSION_STATE）

- **最后更新**：2026-12-19 03:30
- **当前阶段**：`M4.1（v0.4.1）全量交付与打包完成（待多设备/多人系统性测试）`（补齐用户端「单曲链接获取」纯本机采集能力，零后端改动；延续 M4 全部能力）
- **当前状态**：`M4.1 前端与 Player Rust 验收通过（全工作区 typecheck/build 全绿，Honey & Starlight_v0.4.1.exe 与 Setup 就绪；后端沿用 M4 130 passed 零改动）；用户暂缓系统性测试，待后续在其他设备与多人测试中统一验证`

## 1. 关键入口索引（防幻觉精准定位，勿盲扫全仓）
- 设计文档：[PRD.md](file:///e:/hachi%20player/docs/PRD.md)、[UI_SPEC.md](file:///e:/hachi%20player/docs/UI_SPEC.md)、[API_CONTRACT.md](file:///e:/hachi%20player/docs/API_CONTRACT.md)（已完整锁定 M1~M4 全部契约与 vNext 方向）
- 问题排查档案：[TROUBLESHOOTING.md](file:///e:/hachi%20player/docs/TROUBLESHOOTING.md)（持续归档 `BUG-001`~`BUG-009` 及后续全部报错、根因与防复发规范）
- 全版本交付档案：`docs/tasks/`（**强制归档规范**：无论后端走 CLI、走 MCP 或纯前端/Rust 改动，每个版本交付完均必须产出统一口径的 `docs/tasks/<阶段>-delivery-report.md`；已完整归档 `m1`、`m2`、`m2.1`、`m2.2`、`m3`、`m3.1`、`m3.2`、`m4`、`m4.1` 共 9 份全量交付报告，同时保留原始 Codex 后端任务/报告）
- 前端 Monorepo（Gemini 负责）：
  - 共享层：`frontend/packages/shared/`（M4 新增 `types/local.ts`：`LocalTrackRecord`、`HybridPlaylistsState`、`StoragePathsInfo`、`ManagedToolsStatus`、`ToolInstallProgress` 及 `isLocalTrack`/`localTrackToTrackSummary` 统一轨道适配器）
  - 用户端桌面 App（`v0.4.1`）：`frontend/apps/player/`
    - Rust 层：`src-tauri/src/storage.rs`（三目录持久化与动态 `asset_protocol_scope` 放行 + 原生目录/文件对话框）、`tools_manager.rs`（零 Python 一键安装 `yt-dlp.exe`/`ffmpeg.exe`/`ffprobe.exe`/`deno.exe`）、`local_library.rs`（完整拷贝导入 + 元数据/封面提取 + 本机歌词/混合歌单）、`local_slicer.rs`（`local_crawl_single_track` 单曲采集 + `local_slice_stream` 歌回切片，`m4a_192k` / `original` 音质切换 + `local_http_get`）
    - UI 层：`LocalLibraryContext.tsx`、`LocalStudioPage.tsx`（`LocalLibraryTab` / `LocalLyricsStudioTab` / `LocalLyricsSearchModal` / `LocalSlicerTab`）、升级 `PlayerContext.tsx` / `SyncedLyricsPanel.tsx` / `FullscreenPlayer.tsx` / `TrackRow.tsx` / `PlaylistsPage.tsx` / `SettingsPage.tsx`（三目录展示与自定义）
  - 管理员端桌面 App（`v0.4.0`）：`frontend/apps/admin/`
    - Rust 层新增 `src-tauri/src/tools_manager.rs`，与用户端共享 `%LOCALAPPDATA%\Honey & Starlight\tools\` 目录并自动适配 `node`/`deno` JS 运行时；`CrawlerPage.tsx` 接入一键安装缺失依赖与 GitHub 加速镜像前缀。
- 本机正式打包产物（`release/`，已 `.gitignore`；**强制归档规范**：所有桌面端正式 `.exe` 与安装包均按版本号放入 `release\vX.Y.Z\` 子目录，无对应版本文件夹则自动新建，根目录不再散放无版本号重复文件）：
  - `release\v0.4.1\Honey & Starlight_v0.4.1.exe`（9.85 MB，含 M4.1 本机单曲链接获取）
  - `release\v0.4.1\Honey & Starlight_v0.4.1_Setup.exe`（2.22 MB 中文 NSIS 安装包）
  - `release\v0.4.0\Honey & Starlight Studio_v0.4.0.exe`（9.11 MB，M4.1 管理员端无改动）
  - 历史归档：`release\v0.1.0\`、`v0.2.0\`、`v0.2.1\`、`v0.3.0\`、`v0.3.1\`、`v0.3.2\`、`v0.4.0\`
- 云端部署增量包目录（`deploy_tar_gz/`，已 `.gitignore`）：
  - `deploy_tar_gz\hachi-m1-deploy.tar.gz` ~ `hachi-m3.2-deploy.tar.gz`、`hachi-m4-deploy.tar.gz`（62.2 KB，零迁移）
- 后端与部署（Codex 负责）：
  - 增量迁移：`0001` → `0002` → `0003` → `0004`（当前 `head = 0004`，M3.1/M3.2/M4/M4.1 均零迁移）
  - M4 新增接口：`backend/app/lyrics.py` 开放 `GET /api/v1/lyrics/search`（普通用户只读歌词搜索代理 + Redis 每用户 20 次/60 秒限流）
  - 后端测试：`backend/tests/`（**130 passed, 0 failed**，含 M4 回归测试 `test_m4_lyrics_search.py` 7 例）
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

## 3. 中断点 / 未完成项（In Progress / Blocker）
- [ ] **M4 / M4.1 系统性测试暂缓（用户明确状态）**：用户暂不对 `v0.4.0` / `v0.4.1` 做系统性实机测试，后续计划在其他设备并邀请其他测试者统一进行系统性验证（云端仅需部署 `deploy_tar_gz/hachi-m4-deploy.tar.gz`，M4.1 无后端变更）。
- [ ] **vNext 已锁定方向（待 M4/M4.1 系统性验收后规划）**：
  1. 梯度表 2000×1200 分享长图导出（Canvas 2D）；
  2. Windows 透明置顶点击穿透桌面悬浮歌词；
  3. 歌回歌词方案（`Skill + BYOK AI` 生成含笑场与插话的日语原文/中文译文/罗马音三轨按序纯文本 → 歌词工作室敲空格打点 `Tap-to-Sync` + 区间重锚定）。

## 4. 下一步唯一优先动作（Next Action）
1. 等待用户在其他设备与多位测试者完成 M4 / M4.1（`v0.4.1` 用户端 + `v0.4.0` 管理员端 + `hachi-m4-deploy.tar.gz` 后端）的系统性测试后，根据测试反馈统一修复或启动 **vNext**。
