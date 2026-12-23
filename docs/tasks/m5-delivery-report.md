# M5（v0.5.0）全量交付报告

- **版本 / 阶段**：`M5（v0.5.0）` — 一次打包全量交付（用户端默认 GitHub 加速镜像 + 梯度表自适应分享长图 + Windows 透明置顶穿透桌面悬浮歌词 + 方案 A 双端 BYOK AI 歌回歌词与区间重锚定）
- **交付日期**：2026-12-23
- **文档基线**：`PRD.md` / `UI_SPEC.md` / `API_CONTRACT.md` 均统一升版至 `v1.6`
- **双模型分工**：
  - **Codex（后端 `backend/`）**：`session_id = 01a27fdc-a067-7353-aa2f-2217e6322232`
  - **Gemini（文档 `docs/` + 共享层 + 双端前端 & Tauri Rust + 打包验收）**

---

## 1. 后端改动清单（Codex 负责，`backend/`）

1. **Alembic 无损微迁移 `0006`**：
   - 新增 `backend/alembic/versions/0006_m5_lyrics_ai_byok.py`（`down_revision = "0005"`）：
     - 兼容 SQLite（`batch_alter_table`）与 PostgreSQL（`DROP CONSTRAINT lyrics_source` + `ADD CONSTRAINT lyrics_source`），无损扩展 `track_lyrics.source` 约束允许 `'ai_byok'`；
     - `downgrade` 自动先将 `'ai_byok'` 降级回 `'manual'` 再收窄约束，保证历史数据零丢失可逆。
2. **全类型曲目歌词读写放开（方案 A）**：
   - `backend/app/models.py`：`Track.lyrics_supported` 统一返回 `True`（保留属性向下兼容老客户端），`TrackLyrics` 约束新增 `'ai_byok'`；
   - `backend/app/schemas.py`：`LyricSource` 扩展为 `Literal["lrclib", "youtube_sub", "netease", "manual", "ai_byok"]`；
   - `backend/app/lyrics.py` & `backend/app/catalog.py`：移除 `PUT /api/v1/admin/tracks/{track_id}/lyrics` 对 `live` / `stream_cut` 曲目的 `400 LYRICS_NOT_SUPPORTED` 拦截，所有曲目均支持读写歌词（未配词以 `has_lyrics: false` 区分）。
3. **测试验证**：
   - 更新 `backend/tests/test_catalog.py`、`backend/tests/test_m2_lyrics.py`，新增 `backend/tests/test_m5_lyrics_open.py`；
   - 独立全量运行 `backend\.venv\Scripts\python.exe -m pytest -q tests/`：**142 passed, 0 failed**（+4 例 M5 新用例）；
   - 独立验证 PostgreSQL 离线迁移 SQL `alembic upgrade 0005:0006 --sql`：DDL 合法无误。

---

## 2. 前端、共享层与 Tauri Rust 改动清单（Gemini 负责，`frontend/`）

### 2.1 共享层（`frontend/packages/shared/`）
- `src/types/api.ts`：`LyricsSource` 新增 `"ai_byok"`；
- `src/types/byok.ts`：新增 BYOK AI 双通道配置模型（单步原生多模态 `gemini` / `openai_compatible` + 两步串联 `asr_plus_llm`）、内置 HACHI 歌回三轨转写 Skill Prompt（识别唱词、`[笑场]`、口播，按网易云三轨规范输出日语/中文/罗马音，绝不输出时间轴）及本机配置持久化；
- `src/utils/lyrics.ts`：新增区间重锚定函数 `reanchorLyricRange()`（单锚点整体平移 + 双锚点按比例线性重排）与 `parseByokLyricsJson()`（容错提取 JSON 并强制对齐网易云三轨结构）；
- `src/components/ByokLyricsModal.tsx` & `src/components/RangeReanchorModal.tsx`：双端共享弹窗组件，内置 Gemini 2.5 Flash / Qwen-Omni / 智谱 `GLM-ASR-2512 + GLM` 一键预设。

### 2.2 用户端（`frontend/apps/player/`，`v0.5.0`）
1. **默认 GitHub 加速镜像前缀（仅改用户端）**：
   - `src/components/LocalSlicerTab.tsx`：默认预填 `https://gh-proxy.com/`，兼容旧版空白缓存平滑升级，同时提供「默认」「直连」快捷按钮与完全自定义输入。
2. **梯度表 `2000px × ≥1200px` 自适应分享长图导出**：
   - `src/lib/tierPosterExporter.ts`：纯客户端 Canvas 2D 离屏高清渲染（宽固定 `2000px`、最小高 `1200px`，曲目多时向下自动加高；封面经 `fetch → blob → createImageBitmap` 彻底避免 Canvas 跨域污染）；
   - `src/components/TierExportModal.tsx` + `src/components/MyTierBoardTab.tsx` + Rust `storage.rs::save_file_native` & `save_binary_file_dialog`：支持预览、Windows 原生保存 PNG 与一键复制到剪贴板。
3. **Windows 透明置顶点击穿透桌面悬浮歌词**：
   - `src-tauri/src/desktop_lyrics.rs` + `src-tauri/src/lib.rs`：独立透明无边框置顶副窗 `desktop-lyrics`（`transparent(true)`, `shadow(false)`, `skip_taskbar(true)`）、Win32 原生全局快捷键 `Ctrl + Alt + L`（零新增 crate）、系统托盘右键菜单双项控制（显示隐藏 / 穿透锁定）与跨窗口状态/播控队列；
   - `src/components/DesktopLyricsOverlay.tsx` + `src/lib/desktopLyricsBridge.ts` + `src/hooks/useDesktopLyricsSync.ts` + `src/main.tsx`：默认双行（日语原文 + 中文译文），悬停显现拖动/播控/切轨/字号/透明度/「锁定穿透」工具栏，锁定时隐藏工具栏并彻底鼠标穿透；
   - `src/components/MiniPlayer.tsx` + `src/pages/SettingsPage.tsx`：底栏与设置页同步接入桌面歌词开关、一键解除穿透锁定与外观配置；
   - `src/components/SyncedLyricsPanel.tsx`：移除歌回/现场硬屏蔽，已配词曲目全类型同步播放。
4. **本地歌词工作室 BYOK AI + Tap-to-Sync 升级**：
   - `src-tauri/src/byok_ai.rs` + `src/components/LocalLyricsStudioTab.tsx`：Rust 侧原生 `curl.exe` 直连外部 AI（避开 CORS，Key 仅存本机），接入「AI 歌回三轨」「区间重锚定」及打点模式 `Backspace` 回退上一行并自动倒带 `1.5s`。

### 2.3 管理员端（`frontend/apps/admin/`，`v0.5.0`）
- `src-tauri/src/byok_ai.rs` + `src-tauri/src/lib.rs` + `src/lib/adminDesktop.ts`：接入本机 BYOK AI 歌回三轨生成（支持自动下载云端签名音频流交由外部 AI 识别，API Key 严格仅存本机）；
- `src/pages/LyricsPage.tsx` + `src/components/LyricsAudioBar.tsx`：
  - 全面开放全类型曲目（含 `live` / `stream_cut` 歌回切片）编辑与保存至云端，左侧提供「全部 / 原创·翻唱 / 歌回·现场 / 待配词」4 档筛选；
  - 工具栏接入「AI 歌回三轨」「区间重锚定」；打点模式支持 `Space` 打点下移与 `Backspace` 回退倒带 `1.5s`；
- **镜像策略**：管理员端采集工具 GitHub 加速镜像前缀按约定保持默认留空（不跟随用户端预填）。

---

## 3. 编译、安全与打包验证

- **前端类型检查**：`@honey-starlight/shared`、`@honey-starlight/player`、`@honey-starlight/admin` 全部 `tsc --noEmit` 0 错误；
- **Rust 编译检查**：双端 `cargo check` 0 错误 0 警告；
- **正式打包（全部经 `@tauri-apps/cli@2 build`，严守 `BUG-010` 规范）**：
  - `release\v0.5.0\Honey & Starlight_v0.5.0.exe`（10.14 MB，自动注入 `.env.local` 生产引导地址）
  - `release\v0.5.0\Honey & Starlight_v0.5.0_Setup.exe`（2.29 MB，中文 NSIS 安装包）
  - `release\v0.5.0\Honey & Starlight Studio_v0.5.0.exe`（9.23 MB，正式 `custom-protocol` 绿色单文件）
- **云端增量部署包**：
  - `deploy_tar_gz\hachi-m5-deploy.tar.gz`（67.8 KB，含 `backend/` + `deploy/` 及 `0006` 自动迁移）
- **隐私安全审计**：`git grep "8\.148\.253\.180"` 在全部受追踪源码中为 **0 命中**。

---

## 4. 实机验收状态
- [x] 后端全量自动化测试（142 passed）与 PostgreSQL `0006` 离线 DDL 校验通过
- [x] `hachi-m5-deploy.tar.gz` 已部署至阿里云，Alembic `0006` 迁移与服务健康检查通过
- [x] 双端 TypeScript / Vite / Tauri v2 正式打包产物归档完成
- [x] `BUG-012`（桌面悬浮歌词主线程死锁）已修复并经真机实测恢复正常
- [ ] M5.1（`v0.5.1`）已针对 `BUG-013`（智谱 `GLM-ASR-2512` 音频转码与 25s 分段适配）定向修复，待复测验收
