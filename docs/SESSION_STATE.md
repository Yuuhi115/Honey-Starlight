# 项目断点状态（SESSION_STATE）

- **最后更新**：2026-12-24 00:00
- **当前阶段**：`M5.1（v0.5.1）BUG-013/014/015 修复与三段进度条/容错解析打包完成（待 GLM-ASR+GLM 终验）`（双端 BYOK AI 两步通道 `ffmpeg` 转码分段 + 智谱 `GLM-ASR-2512` 25s 分段 + LLM SSE 流式与默认禁用深度思考 + 三段实时进度条 + 4 级容错 JSON 解析器；零后端改动）
- **当前状态**：`阿里云 M5 后端（Alembic head = 0006）已上线健康运行；M5 桌面悬浮歌词 BUG-012 已真机验证通过；v0.5.1 双端已覆盖重打至 release\v0.5.1\，待复测智谱两步歌回三轨生成与三段实时进度条`

## 1. 关键入口索引（防幻觉精准定位，勿盲扫全仓）
- 设计文档：[PRD.md](file:///e:/hachi%20player/docs/PRD.md)、[UI_SPEC.md](file:///e:/hachi%20player/docs/UI_SPEC.md)、[API_CONTRACT.md](file:///e:/hachi%20player/docs/API_CONTRACT.md)（已升级至 `v1.6`，完整锁定 M1~M5 全部契约）
- 问题排查档案：[TROUBLESHOOTING.md](file:///e:/hachi%20player/docs/TROUBLESHOOTING.md)（持续归档 `BUG-001`~`BUG-015` 及后续全部报错、根因与防复发规范）
- 全版本交付档案：`docs/tasks/`（**强制归档规范**：无论后端走 CLI、走 MCP 或纯前端/Rust 改动，每个版本交付完均必须产出统一口径的 `docs/tasks/<阶段>-delivery-report.md`；已完整归档 `m1` ~ `m5.1` 共 12 份全量交付报告，同时保留原始 Codex 后端任务/报告）
- 前端 Monorepo（Gemini 负责）：
  - 共享层：`frontend/packages/shared/`（含 `types/local.ts`、`types/byok.ts`、`ByokLyricsModal.tsx`、`RangeReanchorModal.tsx`、`utils/lyrics.ts` 区间重锚定与三轨 JSON 解析）
  - 用户端桌面 App（`v0.5.1`）：`frontend/apps/player/`
    - Rust 层：`src-tauri/src/storage.rs`、`tools_manager.rs`、`local_library.rs`、`local_slicer.rs`、`desktop_lyrics.rs`（透明穿透副窗 + `Ctrl+Alt+L` 全局热键 + `BUG-012` 异步建窗修复）、`byok_ai.rs`（`BUG-013` 自动 `ffmpeg` 转 16kHz 单声道 MP3 + 智谱 25 秒分段切片）
    - UI 层：`LocalLibraryContext.tsx`、`LocalStudioPage.tsx`（含默认 `https://gh-proxy.com/` 镜像与本地歌词工作室 BYOK AI）、`TierExportModal.tsx`、`DesktopLyricsOverlay.tsx`、`AuthContext.tsx` / `AuthScreen.tsx` / `SettingsPage.tsx`（M4.2 集中治理）
  - 管理员端桌面 App（`v0.5.1`）：`frontend/apps/admin/`
    - Rust 层：`tools_manager.rs`、`crawler.rs`、`byok_ai.rs`（`BUG-013` 自动 `ffmpeg` 转码与智谱 25 秒分段切片）；UI 层：`LyricsPage.tsx` 全类型含歌回放开 + BYOK AI + 区间重锚定，`ThemeConfigPage.tsx` 下发客户端地址。
- 本机正式打包产物（`release/`，已 `.gitignore`；**强制归档规范**：所有桌面端正式 `.exe` 与安装包均按版本号放入 `release\vX.Y.Z\` 子目录，无对应版本文件夹则自动新建，根目录不再散放无版本号重复文件）：
  - `release\v0.5.1\Honey & Starlight_v0.5.1.exe`（10.38 MB，含 `BUG-012` 悬浮歌词修复 + `BUG-013` 智谱 GLM-ASR 自动转码分段修复）
  - `release\v0.5.1\Honey & Starlight_v0.5.1_Setup.exe`（2.32 MB 中文 NSIS 安装包）
  - `release\v0.5.1\Honey & Starlight Studio_v0.5.1.exe`（9.35 MB，同步含 `BUG-013` 智谱 GLM-ASR 自动转码分段修复）
  - 历史归档：`release\v0.1.0\` ~ `v0.5.0\`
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
- [x] **M5（`v0.5.0`）后端部署阿里云与桌面悬浮歌词 `BUG-012` 实测通过**：
  - 阿里云已成功部署 `hachi-m5-deploy.tar.gz` 并完成 `0006 (head)` 迁移；
  - 用户已实测确认 `BUG-012`（桌面悬浮歌词主线程死锁）恢复正常。
- [x] **M5.1（`v0.5.1`）`BUG-013` 双端修复与正式打包完成（零后端改动）**：
  - 双端 `byok_ai.rs` 补齐 `ffmpeg` 16kHz 单声道 MP3 转码 + 智谱 `GLM-ASR-2512` 25 秒自动分段切片识别与拼接，归档至 `release\v0.5.1\`。
- [ ] **待 `v0.5.1` 真机复测验收**：复测智谱 `GLM-ASR-2512 + GLM` 两步歌回三轨歌词生成及 M5 其余功能项。

## 4. 下一步唯一优先动作（Next Action）
1. 使用 `release\v0.5.1\` 中的最新用户端与管理员端复测智谱 `GLM-ASR-2512` 两步歌回歌词生成（无需重启/更新阿里云容器），并完成 M5 其余新功能实机验收；确认全部通过后按需 `git push origin master`。
