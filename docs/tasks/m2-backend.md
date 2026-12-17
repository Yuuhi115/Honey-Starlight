# Codex 派单任务书 — M2 歌词系统、远程客户端外观配置与部署配置修复

## 1. 必读文档（严格对照实现，不得偏离契约）
开始编写任何代码前，请先阅读已更新的最新版本文档：
- `docs/PRD.md`（M2 范围与约束）
- `docs/API_CONTRACT.md`（第 5 节「歌词接口 [M2]」与第 6 节「远程客户端外观配置 [M2]」）

## 2. 本次明确要实现的后端与部署内容

### 2.1 数据库与增量 Alembic 迁移（`0002_m2_lyrics_and_theme`）
注意：此迁移将来会在已有 M1 生产数据的 PostgreSQL 库上执行，**必须是无损增量迁移**，不可改动或破坏 `0001` 已有表与数据：
1. 新增 `track_lyrics` 表：
   - `track_id`: `UUID` 主键 + 外键 `tracks.id` (`ON DELETE CASCADE`)
   - `offset_ms`: `Integer`，默认 `0`
   - `source`: `String(32)`（`"lrclib" | "youtube_sub" | "netease" | "manual"`）
   - `lines_json`: `JSON`（PostgreSQL 上可用 `JSON`/`JSONB`，兼容 SQLite/Postgres 测试），存储 `[{ "time_ms": int, "text": str, "translation": str | null, "romaji": str | null }]`
   - `has_translation`: `Boolean`，默认 `False`
   - `has_romaji`: `Boolean`，默认 `False`
   - `updated_at`: `DateTime(timezone=True)`
2. 新增 `client_theme_config` 单例表（固定主键 `id = 1`）：
   - `id`: `Integer` 主键（默认 `1`）
   - `app_name`: `String(120)`，默认 `"Honey & Starlight"`
   - `hero_title`: `String(200)`，默认 `"Midnight Singing Stream"`
   - `hero_subtitle`: `String(300)`，默认 `"在深夜星光与蜂蜜旋律里慢慢听歌"`
   - `hero_image_path`: `String(500)` 可空（相对路径，如 `theme/hero_xxx.webp`）
   - `backdrop_image_dark_path`: `String(500)` 可空（深色模式背景图）
   - `backdrop_image_light_path`: `String(500)` 可空（浅色模式背景图）
   - `backdrop_blur_px`: `Integer`，默认 `18`（校验范围 `0..40`）
   - `backdrop_opacity`: `Float`，默认 `0.35`（校验范围 `0.0..0.9`）
   - `accent_honey_dark`: `String(16)`，默认 `"#F5B041"`（Hex 颜色格式校验）
   - `accent_honey_light`: `String(16)`，默认 `"#D48817"`（Hex 颜色格式校验）
   - `updated_at`: `DateTime(timezone=True)`
   - 说明：`GET /api/v1/config/client-theme` 若表中尚无记录，自动返回默认配置（或惰性初始化 `id=1`）；响应中将非空 `*_path` 转为 `/api/v1/media/assets/{path}`（空则为 `null`），复用现有 `/api/v1/media/assets/{asset_path:path}` 鉴权（`?ticket=` 或 Bearer）与磁盘统计（`system/stats` 的 `image_bytes` 涵盖 `images/` 与 `theme/`）。

### 2.2 歌词接口（`docs/API_CONTRACT.md` 第 5 节）
1. `GET /api/v1/tracks/{track_id}/lyrics`（需鉴权）：
   - 曲目不存在返回 `404`；普通用户不可访问草稿曲目（同 M1 曲目可见性规则，管理员可访问草稿曲目）。
   - 若曲目 `lyrics_supported == false` 或尚无歌词记录，返回 `200`：
     `{ "track_id": "...", "lyrics_supported": bool, "has_lyrics": false, "offset_ms": 0, "has_translation": false, "has_romaji": false, "source": null, "lines": [] }`
   - 若有歌词，返回按 `time_ms` 升序排列的完整结构（含 `updated_at`）。
2. `PUT /api/v1/admin/tracks/{track_id}/lyrics`（仅管理员）：
   - **强制业务校验**：若目标曲目 `lyrics_supported == false`（即 `release_type in ("stream_cut", "live")` 或 `category not in ("original", "cover")`），必须拒绝并返回 `400`，错误码 `LYRICS_NOT_SUPPORTED`（如 `"歌回/现场曲目在当前版本不适用歌词系统"`）。
   - 请求体（严格校验，`extra="forbid"`）：`{ "offset_ms": int (-60000..60000), "source": "lrclib" | "youtube_sub" | "netease" | "manual", "lines": LyricLine[] }`。
   - 服务端按 `time_ms` 升序排序（`time_ms >= 0`），自动归一化空白字符串（`translation`/`romaji` 若为空白则存 `null`），自动计算 `has_translation`、`has_romaji`，写入/覆盖 `track_lyrics` 并同步置 `track.has_lyrics = len(lines) > 0`，返回保存后的完整歌词响应对象。
3. `DELETE /api/v1/admin/tracks/{track_id}/lyrics`（仅管理员）：
   - 删除 `track_lyrics`（若不存在也幂等处理），同步置 `track.has_lyrics = False`，返回 `204`。
4. `GET /api/v1/admin/lyrics/search?title=&artist=&provider=all`（仅管理员）：
   - 参数：`title`（必填非空）、`artist`（可选）、`provider`（`"all" | "netease" | "lrclib"`，默认 `"all"`）。
   - **优先级与容错**：
     - `provider == "all"` 时**优先返回网易云候选结果，其次返回 LRCLIB 候选结果**；
     - 使用 `httpx.AsyncClient`（或安全超时 `timeout=6.0s`），单源网络错误/超时/非 200 时静默降级返回空列表，**绝不导致整个接口 500**；
     - **网易云解析**：调用公开搜索 `https://music.163.com/api/search/get`（`type=1&limit=6`）与歌词接口 `https://music.163.com/api/song/lyric?id=<id>&lv=1&tv=1&rv=1`，合理携带 `Referer: https://music.163.com/` 与常见 `User-Agent`，合并同时间戳（或 ±300ms 内相近时间戳）的原文 `lrc.lyric`、中文译文 `tlyric.lyric`、罗马音 `romalrc.lyric` 三轨为 `LyricLine[]`，准确填充 `synced`、`has_translation`、`has_romaji`；
     - **LRCLIB 解析**：调用 `https://lrclib.net/api/search`，优先解析 `syncedLyrics`（解析标准 `[mm:ss.xx]` LRC），若无时间轴可降级解析 `plainLyrics`（`synced=false`，`time_ms=0`）。
   - 响应：`{ "items": LyricsSearchCandidate[] }`，每项字段严格对齐 `docs/API_CONTRACT.md`。
   - **可测试性**：将外部 HTTP 调用封装在可 Monkeypatch / 依赖注入的服务函数中，pytest 中必须覆盖 Mock 测试（含网易云三轨合并、LRCLIB 解析、单源超时降级不报错、无结果返回空列表）。

### 2.3 远程客户端外观配置与素材上传接口（`docs/API_CONTRACT.md` 第 6 节）
1. `GET /api/v1/config/client-theme`（需鉴权，普通用户与管理员均可调用）：
   - 返回完整 `ClientThemeConfig`（含 `app_name`, `hero_title`, `hero_subtitle`, `hero_image_url`, `backdrop_image_dark_url`, `backdrop_image_light_url`, `backdrop_blur_px`, `backdrop_opacity`, `accent_honey_dark`, `accent_honey_light`, `updated_at`）。
2. `PUT /api/v1/admin/config/client-theme`（仅管理员）：
   - 请求体（`extra="forbid"`）：支持更新上述全部可编辑字段；图片 URL 字段接受 `null`（清空恢复默认）或本站已存在的合法相对素材路径 `/api/v1/media/assets/theme/...` 或 `/api/v1/media/assets/images/...`（需防路径穿越与非法外链注入）；校验 `0 <= backdrop_blur_px <= 40`、`0.0 <= backdrop_opacity <= 0.9`、`accent_honey_dark/light` 为 `#RRGGBB` 合法色值。
   - 更新成功后，若替换掉旧的 `theme/` 图片且不再被任何字段引用，可安全清理旧文件避免占用 40GB 云盘。
3. `POST /api/v1/admin/assets/upload`（仅管理员，`multipart/form-data`）：
   - 字段：`kind`（`"backdrop_dark" | "backdrop_light" | "backdrop" | "hero" | "album_cover" | "track_cover"`），`file`（PNG/JPG/WebP，≤ 10MB）。
   - 使用 Pillow + 并发信号量保护内存（复现 M1 的 2C2G 低内存原则）：
     - `backdrop_dark` / `backdrop_light` / `backdrop` / `hero`：缩放限制最大边（如 `1920px`）并保存优化 WebP 至 `storage/theme/{kind}_{uuid}.webp`，返回 `{ "asset_url": "/api/v1/media/assets/theme/...", "thumb_url": null, "full_url": null }`；
     - `album_cover` / `track_cover`：生成缩略 WebP + 高清 JPG 保存至 `storage/images/...`，返回 `{ "asset_url": full_url, "thumb_url": ..., "full_url": ... }`。
   - 确保 `/api/v1/media/assets/{asset_path:path}` 可以安全读取 `storage/theme/...` 与 `storage/images/...`（同时禁止读取 `audio/` 或越界路径）。

### 2.4 顺手修复部署配置（`deploy/`）
- M1 在阿里云实机部署时，`deploy/docker-compose.yml` 默认 `NGINX_PRIVATE_IP:-172.29.217.2` 会与 Docker 优先分配给 `api` 容器的 `.2` IP 碰撞导致 `Address already in use`。
- 请将 `deploy/docker-compose.yml` 与 `deploy/.env.example`（以及 `deploy/README.md` 如提及）中的 `NGINX_PRIVATE_IP` 默认值统一修改为 `172.29.217.10`（同时保留环境变量覆盖能力）。

## 3. 严格目录隔离声明
- 你**只允许**修改 `backend/` 和 `deploy/` 目录下的文件；
- **严禁修改** `frontend/`、`docs/`、`scripts/` 或根目录 `.bat`/`.gitignore` 等文件。

## 4. 必须通过的自测与验证要求
1. 如新增依赖（如 `httpx`），同步更新 `backend/pyproject.toml` / `requirements` 并确保安装到 `backend/.venv`（以及 `backend/Dockerfile` 能正常构建）。
2. 在 `backend/tests/` 新增完整的 M2 自动化测试用例，覆盖：
   - Alembic `0001 -> 0002` 升级后所有表与接口正常；
   - `GET/PUT/DELETE` 歌词完整闭环、`has_lyrics` 联动、`live`/`stream_cut` 返回 `400 LYRICS_NOT_SUPPORTED`、普通用户无权修改返回 `403`；
   - `GET /api/v1/admin/lyrics/search` Mock 测试（网易云三轨原文+中文+罗马音合并、LRCLIB LRC 解析、`all` 优先级网易云在前、单源异常/超时降级不报错）；
   - `GET/PUT` 客户端外观配置（含深色/浅色双背景图、参数越界校验、路径穿越拦截、清空恢复默认）与 `POST /api/v1/admin/assets/upload`（上传校验 + `/api/v1/media/assets/...` 可带 ticket 正常读取）。
3. 亲自在 `backend/` 下运行全量测试：`.\.venv\Scripts\python.exe -m pytest -v`，确保 **原有 33 个 M1 用例 + 新增全部 M2 用例 100% 通过（0 failed）**。

## 5. 精简交付回执格式
完成后请输出精简摘要：
1. 改动/新增文件清单；
2. 迁移与接口契约核对结果；
3. 实际执行的 `pytest` 命令与通过数量；
4. 已知注意事项或依赖变更。
