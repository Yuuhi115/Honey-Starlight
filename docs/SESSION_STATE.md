# 项目断点状态（SESSION_STATE）

- **最后更新**：2026-12-18 01:32
- **当前阶段**：`M2.2 长音频上传上限与大文件 IPC 修复完成`（后端音频上限 100MB→500MB + 媒体卷同盘分块落盘；Nginx 520m / 600s / 413 CORS；管理员端 `v0.2.2` Tauri 二进制直传 IPC + 失败自动清理空曲目）
- **当前状态**：`M2.2 本地全量验收通过（96 passed），已更新管理员端 v0.2.2 与云端更新包 deploy_tar_gz/hachi-m2.2-deploy.tar.gz`

## 1. 关键入口索引（防幻觉精准定位，勿盲扫全仓）
- 设计文档：[PRD.md](file:///e:/hachi%20player/docs/PRD.md)、[UI_SPEC.md](file:///e:/hachi%20player/docs/UI_SPEC.md)、[API_CONTRACT.md](file:///e:/hachi%20player/docs/API_CONTRACT.md)（已同步 M2 网易云优先/本机直连兜底与深浅双背景契约）
- 前端 Monorepo（Gemini 负责）：
  - 共享层：`frontend/packages/shared/`（新增 `LyricLine`、`TrackLyricsResponse`、`LyricsSearchCandidate`、`ClientThemeConfig`、`AssetUploadResponse` 及 `src/utils/lyrics.ts` LRC/VTT/SRT 双语三轨解析器）
  - 用户端桌面 App（`v0.2.0`）：`frontend/apps/player/`（新增 `src/state/RemoteThemeContext.tsx`、`src/components/SyncedLyricsPanel.tsx`，接入深/浅远程背景图、Hero 主视觉、动态强调色与全屏同步双语/罗马音歌词）
  - 管理员端桌面 App（`v0.2.0`）：`frontend/apps/admin/`（新增 `src/pages/LyricsPage.tsx`、`src/pages/ThemeConfigPage.tsx`、`src/components/LyricsSearchModal.tsx`、`LyricsAudioBar.tsx`、`LyricsPreviewPane.tsx`、`src/lib/localLyricsSearch.ts` 及 Rust 命令 `fetch_youtube_subtitles` / `local_http_get`）
- 本机正式打包产物（`release/`，已 `.gitignore`）：
  - `release\Honey & Starlight.exe`（`v0.2.1`）
  - `release\Honey & Starlight_v0.2.1_Setup.exe`（`v0.2.1` 中文 NSIS 安装包）
  - `release\Honey & Starlight Studio.exe`（`v0.2.2`）
- 云端部署增量包目录（`deploy_tar_gz/`，已 `.gitignore`）：后续所有云端部署 `.tar.gz` 包统一归档至此目录（当前含 `hachi-m1-deploy.tar.gz`、`hachi-m2-deploy.tar.gz`、`hachi-m2.1-deploy.tar.gz`、`hachi-m2.2-deploy.tar.gz`）。
- 后端与部署（Codex 负责）：
  - 增量迁移：`0001` → `0002_m2_lyrics_and_theme.py` → `0003_m2_hero_overlay.py`（当前 `head = 0003`，M2.2 无新迁移）
  - 后端模块：`backend/app/lyrics.py`、`lyric_lookup.py`、`theme.py`、`media.py`（500 MiB 同盘流式落盘 `AudioFormParser`）等
  - 后端测试：`backend/tests/`（**96 passed, 0 failed**）
  - 容器部署：`deploy/docker-compose.yml`、`deploy/nginx.conf`（`520m` / `600s` / 413 CORS）与 `deploy/.env.example`
- **Codex 活跃 `session_id`**：`01a27fdc-a067-7353-aa2f-2217e6322232`（见 `docs/.codex-checkpoint.json`，M3 后端可直接复用续做）

## 2. 已完成且已验收（Verified — 恢复时默认跳过，仅在直接依赖时按需读取）
- [x] M1 全量交付、阿里云 2C2G 实机上线（`/opt/honey-starlight`，端口 `8000`，空闲 ~128 MiB）及真机端到端验证（Git commit `522b801`）。
- [x] **M2 后端与部署交付（Codex `session_id: 01a27fdc-a067-7353-aa2f-2217e6322232`）**：
  - 严格隔离在 `backend/` 与 `deploy/`；新增 `httpx` 运行依赖；
  - `0001 → 0002` 带数据无损迁移验证通过；
  - 网易云（原文/译文/罗马音三轨合并）+ LRCLIB 并发代理搜索与单源超时降级、歌词 CRUD、`live`/`stream_cut` 返回 `400 LYRICS_NOT_SUPPORTED`、深/浅双背景配置与 WebP 压缩上传鉴权全部通过独立复核；
  - 独立复跑 `backend\.venv\Scripts\python.exe -m pytest -v`：**83 passed, 0 failed**。
- [x] **M2 双端前端与 `v0.2.0` 桌面打包交付（Gemini）**：
  - 双端 `tsc --noEmit && vite build` 零错误零警告；
  - 管理员端新增 Rust 命令通过 `cargo check` 与正式 release 编译；
  - `release/` 已生成 `v0.2.0` 双端 `.exe` 与用户端中文 NSIS 安装包。

## 3. 中断点 / 未完成项（In Progress / Blocker）
- [ ] 待用户将 `deploy_tar_gz/hachi-m2.2-deploy.tar.gz` 升级至阿里云 `/opt/honey-starlight` 并复测 1.5 小时整场歌回上传（无需数据库迁移）。
- [ ] 待进入 **M3 阶段**（单曲/专辑纯文字评论与治理 + 3~10 层个人梯度表与 10 分制归一化全站均分排行榜 + 三档动效打磨 + **管理员端采集工作台各阶段可视化进度条**）。

## 4. 下一步唯一优先动作（Next Action）
1. 用户升级阿里云 M2.2 并验证长音频上传，同时确认 M3 的 4 个产品细节选项；
2. 确认后启动 **M3 并行开发**（复用 Codex `session_id: 01a27fdc-a067-7353-aa2f-2217e6322232`）。
