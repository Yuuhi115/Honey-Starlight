# M4（v0.4.0）全量交付报告

- **版本 / 阶段**：`M4`（`v0.4.0`，用户端本地曲库、本地歌词工作室、混合歌单、三目录自定义与零 Python 一键工具安装器）
- **交付日期**：2026-12-19
- **关联提交**：`eb07e6d`
- **协作分工**：后端只读歌词搜索代理与限流由 Codex 通过 MCP `codex_reply` 交付（`session_id: 01a27fdc-a067-7353-aa2f-2217e6322232`，完整日志见 `2026-12-18T18-37-52-391Z-reply-01a27fdc.log`）；全套用户端本地曲库/歌词/切片引擎、混合歌单叠层、三目录自定义及双端共享零 Python 工具安装器由 Gemini 交付。
- **验收状态**：⏳ 自动化测试、全工作区编译与桌面打包均已验收通过；**用户明确暂缓系统性真机测试**，留待后续跨设备及多人测试统一验证（云端待部署 `hachi-m4-deploy.tar.gz`）。

---

## 1. 交付范围与核心能力

1. **后端只读歌词搜索代理（零迁移、零新增依赖）**
   - `backend/app/lyrics.py`：开放 `GET /api/v1/lyrics/search?title=&artist=&provider=all` 给活跃普通用户与管理员（未登录 401、封禁 403），复用网易云优先 + LRCLIB 自动降级查询逻辑；严格只读（零写库），接入 Redis 滑动窗口限流 **20 次 / 60 秒 / 用户**（超限 `429 RATE_LIMITED`）；原管理员接口权限不变。
   - `backend/tests/test_m4_lyrics_search.py`：新增 7 个回归测试用例（含 SQL 只读 `SELECT` 断言）。
2. **用户端纯本机曲库与统一混播模型（方案 A，零云端污染）**
   - `frontend/packages/shared/src/types/local.ts`：定义 `LocalTrackRecord`、`HybridPlaylistsState`、`StoragePathsInfo`、`ManagedToolsStatus`、`ToolInstallProgress` 及 `local:` 前缀统一轨道适配器。
   - `player/src-tauri/src/local_library.rs` & `LocalLibraryTab.tsx`：支持单/多文件选择、整文件夹递归扫描（`.mp3/.flac/.wav/.m4a/.opus/.ogg`）与**仅限「本地曲库」页内拖入文件/文件夹**（不与梯度排行拖拽冲突）；完整拷贝音频至本地目录，自动解析内嵌元数据与封面，支持编辑/删除。
   - `PlayerContext.tsx` / `TrackRow.tsx` / `SyncedLyricsPanel.tsx` / `FullscreenPlayer.tsx` / `PlaylistsPage.tsx`：云端与本机曲目统一队列无缝混播并标注 `云端`/`本机` 徽章；云端歌单通过本机 `hybrid_playlists.json` 叠层混入本机曲目（零云端表改动），同时支持纯本机歌单（离线可用）与本机收藏；本地曲目不参与全站梯度排行与评论区。
3. **用户端本地歌词工作室（仅限本机曲目）**
   - `LocalLyricsStudioTab.tsx` & `LocalLyricsSearchModal.tsx`：复用三轨可视化时间轴编辑器（试听、`-3s`、倍速、空格打点、`±ms` 偏移、实时预览），接入三通道来源：① 云端只读代理 `GET /api/v1/lyrics/search`；② 本机直连 LRCLIB/网易云（`local_http_get`）；③ 手动导入/粘贴 `.lrc`。
4. **用户端本地歌回切片 & 双端共享零 Python 一键工具安装器（防踩 M1 坑）**
   - `player/src-tauri/src/local_slicer.rs` & `LocalSlicerTab.tsx`：支持起止时间区间解析与逐行编辑预览、「标准 192k M4A（响度均衡）/ 保留原音质（无损封装）」切换、自动打包本机歌单，成品仅落盘本地曲库。
   - `player/src-tauri/src/tools_manager.rs` & `admin/src-tauri/src/tools_manager.rs`：双端共享 `%LOCALAPPDATA%\Honey & Starlight\tools\`，基于 Windows 内置 `curl.exe` + `tar.exe` 零新增 Cargo 依赖一键检测并下载独立绿色 `yt-dlp.exe`、`ffmpeg.exe`/`ffprobe.exe` 及缺失 `node` 时的单文件 `deno.exe`（显式注入 `--js-runtimes`）；内置代理输入、可选 GitHub 镜像加速前缀与实时进度条。
5. **设置页三目录展示与自定义（绿色版开箱零门槛）**
   - `player/src-tauri/src/storage.rs` & `SettingsPage.tsx`：展示并支持浏览/自定义/打开/恢复默认三大目录（本地曲库目录、一键工具目录、云端播放缓存目录），持久化于 `%LOCALAPPDATA%\com.honeystarlight.player\storage_paths.json` 并动态更新 Tauri v2 `asset_protocol_scope`。

---

## 2. 改动文件清单（汇总）

| 区域 | 新增 / 修改文件（共 40 个文件，+6107 / -258） |
|---|---|
| `backend/` | 新增 `tests/test_m4_lyrics_search.py`；修改 `app/lyrics.py` |
| `frontend/packages/shared/` | 新增 `src/types/local.ts`；修改 `src/types/api.ts`、`src/index.ts` |
| `frontend/apps/player/` | 新增 `src-tauri/src/{storage,tools_manager,local_library,local_slicer}.rs`、`src/lib/localDesktop.ts`、`src/state/LocalLibraryContext.tsx`、`src/pages/LocalStudioPage.tsx`、`src/components/{LocalLibraryTab,LocalLyricsStudioTab,LocalLyricsSearchModal,LocalSlicerTab}.tsx`；修改 `src-tauri/src/lib.rs`、`App.tsx`、`AppShell.tsx`、`PlayerContext.tsx`、`PlaylistsPage.tsx`、`SettingsPage.tsx`、`TrackRow.tsx`、`SyncedLyricsPanel.tsx`、`FullscreenPlayer.tsx` |
| `frontend/apps/admin/` | 新增 `src-tauri/src/tools_manager.rs`；修改 `src-tauri/src/lib.rs`、`src/lib/adminDesktop.ts`、`src/pages/CrawlerPage.tsx` |
| `docs/` | `PRD.md`、`UI_SPEC.md`、`API_CONTRACT.md`、`SESSION_STATE.md`、`.codex-checkpoint.json` |

---

## 3. 验证与交付产物

- **后端测试**：独立复跑 `backend/.venv/Scripts/python.exe -m pytest -q backend/tests/` → **130 passed, 0 failed**（原有 123 例 + M4 新增 7 例，耗时 40.54 秒，1 条 Starlette 警告）；Alembic 保持 `head = 0004`（零迁移）。
- **前端与打包**：修复 `LocalLibraryTab.tsx` 中 `WebkitEntry` 与 DOM `FileSystemEntry` 类型冲突后，三工作区 `typecheck` / `build` 与双端 Rust `cargo check` / `--release` 全绿零警告。
- **交付产物**：
  - 桌面端：`release/v0.4.0/Honey & Starlight_v0.4.0.exe`（9.83 MB）、`Honey & Starlight_v0.4.0_Setup.exe`（2.22 MB）、`Honey & Starlight Studio_v0.4.0.exe`（9.11 MB）
  - 云端部署包：`deploy_tar_gz/hachi-m4-deploy.tar.gz`（62.2 KB，仅重建 `api` 容器，零迁移）
- **后续补齐说明**：用户检视 M4 功能清单时发现用户端缺少「单曲链接获取」，随即在 **M4.1（`v0.4.1`）** 补齐。
