# Codex 派单任务书 — M1 后端核心服务与 2C2G 容器化部署

## 1. 必读文档（严格对照实现，不得擅自偏离契约）
开始编写任何代码前，必须先完整阅读：
- `docs/PRD.md`（v1.1）
- `docs/API_CONTRACT.md`（v1.1）

## 2. 本次实现范围（仅限 M1 阶段 + 预留 M2/M3 可扩展 Schema 基础）
请在 `backend/` 与 `deploy/` 目录下实现 Honey & Starlight **M1 完整后端服务**、自动化测试与 Docker Compose 部署配置：

1. **工程脚手架与基础设施（`backend/`）**：
   - 技术栈：Python 3.12 + FastAPI + SQLAlchemy 2.0（Async/Sync 均可，推荐 Sync SQLAlchemy 2.0 或 Async + asyncpg，确保 Windows 本地 pytest 零门槛稳定运行）+ Alembic 数据库迁移 + Pydantic v2 + Redis 7 + Pillow（封面缩略图 WebP + 高清 JPG 生成）+ Argon2/bcrypt 密码哈希 + PyJWT。
   - **重要测试兼容性要求**：本地开发环境（Windows `D:\anaconda\python.exe`）可能未启动 Docker 里的 Postgres/Redis，因此：
     - 生产/Docker 默认连接 PostgreSQL 16 + Redis 7（通过环境变量 `DATABASE_URL`、`REDIS_URL` 注入）；
     - 自动化测试（`pytest`）必须能在无外部 Postgres/Redis 依赖的情况下开箱即跑（例如使用 SQLite 内存库 / 临时文件 + 内存 FakeRedis / fakeredis 降级注入），并确保全部核心 SQL 查询（含多语言别名模糊搜索、分页、唯一约束）兼容 PostgreSQL 与 SQLite。
   - 初始管理员引导：应用启动或通过初始化函数读取环境变量 `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` / `BOOTSTRAP_ADMIN_NICKNAME`，若不存在则幂等创建初始 `admin` 账号。
   - 全局统一错误结构：严格遵循 `docs/API_CONTRACT.md` 第 1.1 / 1.2 节格式 `{ "error": { "code": "...", "message": "...", "details": ... } }`，含所有指定错误码（含 `400 VALIDATION_ERROR`、`401 UNAUTHORIZED/TOKEN_EXPIRED`、`403 FORBIDDEN/USER_BANNED/ADMIN_REQUIRED`、`404 NOT_FOUND`、`409 CONFLICT/EMAIL_EXISTS/INVITE_CODE_INVALID`、`413 PAYLOAD_TOO_LARGE`、`429 RATE_LIMITED`）。
   - CORS 配置：允许桌面端 Tauri（`tauri://localhost`, `http://tauri.localhost`, `http://localhost:*`, `http://127.0.0.1:*`）及环境变量 `CORS_ORIGINS` 跨域访问。

2. **数据库模型与迁移（`backend/alembic/`）**：
   - `users`（id UUID, email unique, password_hash, nickname, role `user|admin`, status `active|banned`, created_at, updated_at）
   - `invite_codes`（id UUID, code unique, max_uses, used_count, expires_at, is_active, note, created_by, created_at）
   - `albums`（id UUID, title, release_date, release_type, description, cover_thumb_path, cover_full_path, created_at, updated_at）
   - `tracks`（id UUID, title, artist, album_id nullable FK, release_date, release_type, category, vocal, original_artist, duration_sec, disc_no, track_no, audio_path, audio_mime, audio_size_bytes, audio_sha256, cover_thumb_path, cover_full_path, has_lyrics default false, status `draft|published`, source_url, notes, created_at, updated_at）
   - `track_aliases`（id UUID, track_id FK cascade, alias, lang `ja|romaji|zh`）
   - `favorites`（user_id, track_id, created_at；复合主键或唯一约束）
   - `playlists`（id UUID, user_id FK, name, description, created_at, updated_at）
   - `playlist_tracks`（playlist_id FK cascade, track_id FK cascade, position, added_at）
   - `play_history`（id UUID, user_id FK, track_id FK cascade, played_at）
   - 注意：`TrackSummary` 需按 `docs/API_CONTRACT.md` v1.1 计算并返回 `lyrics_supported`（`category in ("original", "cover") and release_type not in ("stream_cut", "live")`）、`has_lyrics`、`is_favorited`、`community_avg_score`（M1 返回 `null`）、`community_rating_count`（M1 返回 `0`）。

3. **必须实现的 M1 全部 API 端点（严格对照 `docs/API_CONTRACT.md` 第 2、3、4、8 节）**：
   - 健康与认证：
     - `GET /api/v1/health`
     - `POST /api/v1/auth/register`（校验邀请码有效/未过期/未用满，原子递增 `used_count`，Redis 限流）
     - `POST /api/v1/auth/login`（校验密码与 `status != banned`，签发 Access JWT + Refresh Token + 静态资源 `media_ticket`，Redis 存储 refresh 会话与限流）
     - `POST /api/v1/auth/refresh`（Refresh 轮换，旧 Refresh 立即作废）
     - `POST /api/v1/auth/logout`（注销 Refresh Token，返回 204）
     - `GET /api/v1/users/me`、`PATCH /api/v1/users/me`、`PUT /api/v1/users/me/password`
   - 用户端曲库、专辑、原唱、搜索与签名流媒体（仅返回 `status == "published"` 曲目）：
     - `GET /api/v1/tracks`（全部查询参数 + 分页 + 排序）
     - `GET /api/v1/tracks/{track_id}`（含 `comment_count: 0`）
     - `POST /api/v1/tracks/{track_id}/play-ticket`（HMAC-SHA256 短期签名票据）
     - `GET /api/v1/media/stream/{track_id}?ticket=...`（验证签名票据、严格支持 HTTP `Range` 请求头返回 `206 Partial Content` / `Accept-Ranges: bytes` / `Content-Range` / `Content-Length` / `ETag`）
     - `GET /api/v1/media/assets/{asset_path:path}?ticket=...`（验证 `media_ticket`，安全防路径穿越，返回图片文件与 `Cache-Control`）
     - `GET /api/v1/albums`、`GET /api/v1/albums/{album_id}`
     - `GET /api/v1/original-artists`
     - `GET /api/v1/search?q=&limit=20`（跨曲名、多语言别名 `ja/romaji/zh`、专辑名、原唱模糊搜索）
   - 收藏、歌单与播放历史：
     - `GET /api/v1/favorites`、`POST /api/v1/favorites/{track_id}`、`DELETE /api/v1/favorites/{track_id}`
     - `GET/POST /api/v1/playlists`、`GET/PATCH/DELETE /api/v1/playlists/{playlist_id}`
     - `POST /api/v1/playlists/{playlist_id}/tracks`、`DELETE /api/v1/playlists/{playlist_id}/tracks/{track_id}`
     - `POST /api/v1/history/plays`、`GET /api/v1/history/plays?limit=30`（按最近时间去重倒序）
   - 管理员接口（全部强校验 `role == "admin"`，否则 `403 ADMIN_REQUIRED`）：
     - `GET/POST /api/v1/admin/tracks`、`PATCH/DELETE /api/v1/admin/tracks/{track_id}`（删除时同步清理磁盘上的音频与封面文件）
     - `PUT /api/v1/admin/tracks/{track_id}/aliases`
     - `POST /api/v1/admin/tracks/{track_id}/audio`（校验扩展名与 ≤ 100MB，落盘计算 `sha256`、`size_bytes`、MIME 与时长）
     - `POST /api/v1/admin/tracks/{track_id}/cover`（Pillow 生成 `thumb_*.webp` + `full_*.jpg`）
     - `GET/POST /api/v1/admin/albums`、`PATCH/DELETE /api/v1/admin/albums/{album_id}`、`POST /api/v1/admin/albums/{album_id}/cover`
     - `GET/POST /api/v1/admin/invites`、`DELETE /api/v1/admin/invites/{invite_id}`
     - `GET /api/v1/admin/users`、`PATCH /api/v1/admin/users/{user_id}/status`（禁止封禁自己，封禁后立即作废该用户 Redis Refresh 会话）
     - `GET /api/v1/admin/system/stats`（曲目草稿/已上架数、专辑数、用户数、音频与图片磁盘字节占用）

4. **2C2G 容器化部署配置（`deploy/`）**：
   - `backend/Dockerfile`（轻量 Python 3.12-slim 多阶段或精简构建，非 root 或安全目录权限）
   - `deploy/docker-compose.yml`（针对阿里云 2核 2GB 内存调优：`postgres:16-alpine` 低 `shared_buffers`/`work_mem` + `mem_limit: 384m`；`redis:7-alpine` `--maxmemory 64mb --maxmemory-policy allkeys-lru` + `mem_limit: 96m`；`api` 单/双 worker + `mem_limit: 384m`；`nginx:alpine` 反向代理与 Range 流透传 + `mem_limit: 64m`；健康检查与数据卷持久化）
   - `deploy/nginx.conf`（支持大文件音频上传 `client_max_body_size 120m`、Range 请求透传、`proxy_buffering off` 用于流式音频）
   - `deploy/.env.example` 与 `deploy/README.md`（包含 2GB Swap 配置建议、启动命令与数据库/存储备份说明）。

## 3. 严格目录隔离声明
- **允许创建/修改的目录**：仅限 `backend/` 与 `deploy/`。
- **严禁修改**：`docs/`（任何设计文档）、`frontend/`（由 Gemini 负责）、根目录 `.gitignore`。

## 4. 自动化测试与自测要求
- 在 `backend/tests/` 编写完整的 `pytest` 自动化测试套件，覆盖：
  1. 健康检查、初始管理员引导、邀请码生成/注册/用尽与过期拒绝、登录/Refresh 轮换/注销、改密；
  2. 权限隔离（普通用户调用 `/admin/*` 返回 `403 ADMIN_REQUIRED`；封禁用户立即拒绝访问）；
  3. 管理员曲目/专辑 CRUD、多语言别名更新、音频上传 + SHA256 校验、Pillow 封面上传生成缩略图/高清图、删除曲目同步清理磁盘文件；
  4. `lyrics_supported` 派生逻辑（`original`/`cover` 为 `true`，`live`/`stream_cut` 为 `false`）；
  5. 签名 `play-ticket` 生成与过期/篡改拒绝、HTTP `Range: bytes=0-1023` 返回 `206 Partial Content` 与准确 `Content-Range`；
  6. 跨别名（日文/罗马音/中文）与原唱聚合搜索、收藏/歌单/最近播放去重排序、系统磁盘统计。
- 你必须亲自安装必要依赖或使用当前 Python 环境运行 `pytest` 并确保 **全部用例 100% 通过**（请记录具体使用的 Python 命令与依赖安装方式，提供 `backend/requirements.txt`）。

## 5. 交付回执要求（请保持精简结构化）
完成后请按以下 4 点输出精简交付回执：
1. 新增/改动文件清单（按目录分组）；
2. 测试命令与真实执行结果（通过数/失败数）；
3. 本地直接运行 FastAPI（开发联调）与 Docker Compose 启动方式；
4. 已知注意事项或需要前端/验收关注的细节。
