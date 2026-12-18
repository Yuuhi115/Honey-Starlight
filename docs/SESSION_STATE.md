# 项目断点状态（SESSION_STATE）

- **最后更新**：2026-12-19 00:09
- **当前阶段**：`M3.1（v0.3.1）体验收口全量交付与打包完成`（歌回起止时间戳与可编辑预览表 + 桌面端梯度拖拽修复 + 已分级卡片 `⌄` 菜单精简 + 首页最新上架限 5 条 + 原唱艺人索引规则 A 过滤）
- **当前状态**：`M3.1 前后端本地全量验收通过（pytest 117 passed, 0 failed；前端全工作区 typecheck/build 全绿；双端 v0.3.1 产物与 deploy_tar_gz/hachi-m3.1-deploy.tar.gz 就绪）`

## 1. 关键入口索引（防幻觉精准定位，勿盲扫全仓）
- 设计文档：[PRD.md](file:///e:/hachi%20player/docs/PRD.md)、[UI_SPEC.md](file:///e:/hachi%20player/docs/UI_SPEC.md)、[API_CONTRACT.md](file:///e:/hachi%20player/docs/API_CONTRACT.md)（已完整锁定 M1/M2/M3/M3.1/M4 全部契约）
- 问题排查档案：[TROUBLESHOOTING.md](file:///e:/hachi%20player/docs/TROUBLESHOOTING.md)（持续归档 M1→M3.1 及后续全部报错、根因与防复发规范）
- 前端 Monorepo（Gemini 负责）：
  - 共享层：`frontend/packages/shared/`（M3 新增评论/举报/梯度/排行全套类型、`ApiClient.uploadWithProgress` 实时上传进度通道、三档动效 CSS）
  - 用户端桌面 App（`v0.3.0`）：`frontend/apps/player/`（新增 `CommentsSection.tsx`、`MyTierBoardTab.tsx`、`CommunityRankingsTab.tsx`、`TierRankingsPage.tsx`，接入全屏沉浸页/专辑页纯文字评论与三档氛围光晕）
  - 管理员端桌面 App（`v0.3.0`）：`frontend/apps/admin/`（Rust `src-tauri/src/crawler.rs` + `lib.rs` 全部异步后台线程 + `CREATE_NO_WINDOW` + `yt-dlp`/`ffmpeg` 实时进度；新增 `CrawlerProgressPanel.tsx`、`CommentsModerationPage.tsx`、`RankingsOverviewPage.tsx` 及总览治理指标）
- 本机正式打包产物（`release/`，已 `.gitignore`）：
  - `release\Honey & Starlight_v0.3.1.exe`
  - `release\Honey & Starlight_v0.3.1_Setup.exe`（中文 NSIS 安装包）
  - `release\Honey & Starlight Studio_v0.3.1.exe`
- 云端部署增量包目录（`deploy_tar_gz/`，已 `.gitignore`）：
  - `deploy_tar_gz\hachi-m1-deploy.tar.gz`、`hachi-m2-deploy.tar.gz`、`hachi-m2.1-deploy.tar.gz`、`hachi-m2.2-deploy.tar.gz`、`hachi-m3-deploy.tar.gz`、`hachi-m3.1-deploy.tar.gz`
- 后端与部署（Codex 负责）：
  - 增量迁移：`0001` → `0002_m2_lyrics_and_theme.py` → `0003_m2_hero_overlay.py` → `0004_m3_comments_and_tiers.py`（当前 `head = 0004`，M3.1 零迁移）
  - 后端模块：M3 新增 `backend/app/comments.py`、`backend/app/rankings.py`；M3.1 修复 `backend/app/catalog.py` 原唱索引规则 A 过滤
  - 后端测试：`backend/tests/`（**117 passed, 0 failed**，含 M3.1 原唱索引回归测试 3 例）
  - 容器部署：`deploy/docker-compose.yml`、`deploy/nginx.conf`（520m / 600s / 413 CORS，无新增依赖）
- **Codex 活跃 `session_id`**：`01a27fdc-a067-7353-aa2f-2217e6322232`（见 `docs/.codex-checkpoint.json`）

## 2. 已完成且已验收（Verified）
- [x] **M1 全量交付与阿里云 2C2G 上线**（曲库、本地采集/切片、流式播放、三级本地缓存、歌单与托盘/单实例）。
- [x] **M2 / M2.1 / M2.2 全量交付与真机修复**（网易云优先+LRCLIB+本机直连双语/罗马音歌词工作室、深浅双背景与 Hero 黑/米白遮罩、500 MB 长歌回同盘流式上传与二进制 IPC）。
- [x] **M3 后端交付与独立验收（Codex `session_id: 01a27fdc-a067-7353-aa2f-2217e6322232`）**：
  - 严格隔离在 `backend/`；Alembic `0003 → 0004 → 0003 → 0004` 无损往返迁移通过；
  - 单曲/专辑纯文字评论、二级楼中楼归一化、级联删评、Redis 滑动窗口限流、举报防重 `409` 与管理员处置全部达标；
  - 3~10 层个人梯度表、10 分制归一化全站均分榜、`min_ratings=1` 默认门槛、封禁用户评分自动剔除、曲库聚合与系统统计全部通过独立复核；
  - 独立复跑 `pytest`：**114 passed, 0 failed**。
- [x] **M3 双端前端与 `v0.3.0` 桌面正式打包（Gemini）**：
  - 全工作区 `typecheck` + 双端 `vite build` 零错误零警告；
  - 管理员端 Rust 异步工作线程与四阶段实时进度条通过 release 编译；
  - 用户端 `v0.3.0` `.exe` 与中文 NSIS 安装包打包完成。
- [x] **M3.1（`v0.3.1`）全量交付与打包验收**：
  - 后端（Codex `session_id: 01a27fdc-a067-7353-aa2f-2217e6322232`）：`backend/app/catalog.py` 规则 A 排除 `original` 与 `HACHI`（保留外部原唱与 `hachitaya`），独立复跑 `pytest` **117 passed, 0 failed**；
  - 前端（Gemini）：`format.ts` 起止时间戳解析、`SlicePreviewTable.tsx` 逐行可编辑预览表、`tauri.conf.json` 关闭 `dragDropEnabled` 修复拖拽、`MyTierBoardTab.tsx` 已分级卡片 `⌄` 菜单重构、`HomePage.tsx` 最新上架限 5 条；全工作区 `typecheck` + `build` + 双端 `v0.3.1` 桌面打包全绿。

## 3. 中断点 / 未完成项（In Progress / Blocker）
- [ ] 待用户升级阿里云 `deploy_tar_gz/hachi-m3.1-deploy.tar.gz`（零迁移，仅重启重建 `api` 容器即可）并用 `v0.3.1` 双端复测 5 项体验修复。
- [ ] **M4（`v0.4.0`）待开工**：
  1. 后端（派单 Codex）开放普通用户只读歌词搜索代理 `GET /api/v1/lyrics/search`（含限流）；
  2. 用户端本地曲库、本地歌词工作室、纯本机叠层混合歌单（方案 A）、本地歌回切片；
  3. 零 Python 依赖一键工具安装器（`yt-dlp.exe` + `ffmpeg.exe`/`ffprobe.exe` + 无 `node` 时自动下 `deno.exe` 注入 `--js-runtimes`，规避 M1 坑）。
- [ ] **vNext 已锁定方向**：① 梯度表 2000×1200 分享长图导出；② Windows 透明置顶点击穿透桌面悬浮歌词；③ 歌回歌词方案（`Skill + BYOK AI` 仅生成含笑场与插话的**日语原文 + 中文译文 + 罗马音三轨**按序文本，排列规则与网易云三轨接口完全一致 → 歌词工作室敲空格打点 `Tap-to-Sync` + 区间重锚定）。

## 4. 下一步唯一优先动作（Next Action）
1. 用户升级阿里云并真机验证 `v0.3.1` 5 项修复；
2. 确认无误后按 `PRD.md v1.2` / `API_CONTRACT.md` 启动 **M4（`v0.4.0`）** 开发。
