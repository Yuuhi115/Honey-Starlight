# M2（v0.2.0）全量交付报告

- **版本 / 阶段**：`M2`（`v0.2.0`）
- **交付日期**：2026-12-17
- **关联提交**：`9232f81`
- **协作分工**：后端与部署由 Codex 交付（详见 [m2-backend.md](./m2-backend.md)、[m2-backend-report.md](./m2-backend-report.md)）；契约文档、歌词工作室、远程主题双端 UI/Rust 与打包由 Gemini 交付。
- **验收状态**：✅ 已完成阿里云部署与 Windows 真机验收。

---

## 1. 交付范围与核心能力

1. **后端（增量迁移 `0002`）**
   - 新增 `0002_m2_lyrics_and_theme.py`（创建 `track_lyrics`、`client_theme_config` 表并初始化默认主题，无损保留 M1 全部 9 张表数据）。
   - 歌词系统（`lyrics.py`、`lyric_lookup.py`）：仅面向 `original` / `cover` 曲目开放匹配（歌回/现场显式不启用）；网易云公开接口优先（自动合并 `lrc` + `tlyric` + `romalrc` 三轨），LRCLIB 兜底，单源失败自动降级。
   - 远程客户端主题与素材接口（`theme.py`）：支持深色/浅色模式分别上传独立背景图、首页 Hero 主视觉图、副标题、遮罩透明度与背景模糊度配置，新增主题素材签权静态访问。
   - 运行依赖新增 `httpx`（`0.28.1`）；更新 `deploy/docker-compose.yml` Nginx 内网地址配置兼容。
2. **管理员端（`Honey & Starlight Studio v0.2.0`）**
   - 新增「歌词工作室」（`LyricsPage.tsx`、`LyricsAudioBar.tsx`、`LyricsPreviewPane.tsx`、`LyricsSearchModal.tsx`）：支持网易云/LRCLIB 后端检索、**本机直连 LRCLIB 搜索兜底**（`localLyricsSearch.ts` + Rust `local_http_get`）、YouTube 字幕提取、手动导入 `.lrc`、边听边空格打点、整体时间轴偏移及原文/中文译文/罗马音三轨编辑预览。
   - 新增「客户端外观配置」（`ThemeConfigPage.tsx`）：深/浅双背景图上传、Hero 主视觉上传、模糊度/遮罩实时预览与一键下发。
3. **用户端（`Honey & Starlight v0.2.0`）**
   - 新增同步歌词组件（`SyncedLyricsPanel.tsx`）接入全屏沉浸页：支持原文/中文译文/罗马音独立显示开关、点击歌词跳转进度、播放页临时 `±ms` 偏移微调。
   - 新增 `RemoteThemeContext.tsx`：启动自动拉取云端主题，随深浅模式自动切换对应背景图，并在设置页提供远程背景开关。

---

## 2. 改动文件清单（汇总）

| 区域 | 新增 / 修改文件（共 52 个文件，+3399 / -142） |
|---|---|
| `backend/` | 新增 `0002_m2_lyrics_and_theme.py`、`app/{lyrics,lyric_lookup,theme}.py`、`tests/test_m2_{lyrics,lookup,theme,migration}.py`；更新 `admin.py`、`catalog.py`、`dependencies.py`、`main.py`、`media.py`、`models.py`、`schemas.py`、`requirements*.txt` |
| `deploy/` | `docker-compose.yml`、`.env.example`、`README.md` |
| `frontend/packages/shared/` | 新增 `src/utils/lyrics.ts`；更新 `src/types/api.ts`、`src/index.ts` |
| `frontend/apps/admin/` | 新增 `LyricsPage.tsx`、`ThemeConfigPage.tsx`、`LyricsAudioBar.tsx`、`LyricsPreviewPane.tsx`、`LyricsSearchModal.tsx`、`localLyricsSearch.ts`；更新 `src-tauri/src/lib.rs`、`adminDesktop.ts`、`App.tsx` |
| `frontend/apps/player/` | 新增 `SyncedLyricsPanel.tsx`、`RemoteThemeContext.tsx`；更新 `AppShell.tsx`、`FullscreenPlayer.tsx`、`HomePage.tsx`、`SettingsPage.tsx`、`App.tsx` |

---

## 3. 验证与交付产物

- **后端测试**：`pytest -v` → **83 passed, 0 failed**（M1 33 例 + M2 50 例，1 条 Starlette 警告）；Alembic `head = 0002`。
- **前端与打包**：三工作区 `typecheck` / `build` 与双端 Tauri `--release` 编译全绿。
- **交付产物**：
  - 桌面端：`release/v0.2.0/Honey & Starlight_v0.2.0_Setup.exe`（2.00 MB）及对应双端绿色 `.exe`
  - 云端部署包：`deploy_tar_gz/hachi-m2-deploy.tar.gz`（46.2 KB）
