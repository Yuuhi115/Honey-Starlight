# M1（v0.1.0）全量交付报告

- **版本 / 阶段**：`M1`（`v0.1.0`）
- **交付日期**：2026-12-17
- **关联提交**：`b761126`、`8493050`、`522b801`
- **协作分工**：后端与部署由 Codex 交付（详见 [m1-backend.md](./m1-backend.md)、[m1-backend-report.md](./m1-backend-report.md)）；设计文档、双桌面端前端/Rust 与真机联调打包由 Gemini 交付。
- **验收状态**：✅ 已完成阿里云 2C2G 线上部署与 Windows 真机全链路验收。

---

## 1. 交付范围与核心能力

1. **后端（FastAPI + PostgreSQL 16 + Redis 7 + Nginx + Docker Compose）**
   - 初始迁移 `0001_initial_m1_schema.py` 建立 9 张核心数据表（用户、邀请码、专辑、曲目、多语别名、收藏、歌单、歌单曲目、播放历史）。
   - 邀请码注册 + Argon2id/bcrypt 密码哈希 + JWT Access/Refresh 令牌与 Redis 会话管理 + 登录/注册限流。
   - 曲库、专辑、翻唱原唱索引、多语种模糊搜索（日文/罗马音/中文别名）、收藏、自建歌单、M3U8 导入导出与最近播放。
   - HMAC 短期媒体签名票据、HTTP `206 Partial Content` Range 流式播放、音频/封面上传、系统磁盘统计与 2C2G 容器内存配额配置。
2. **用户端桌面 App（`Honey & Starlight`，Tauri v2 + React + TS）**
   - 邀请码注册/登录、自定义服务器地址、Honey & Starlight 深浅主题与毛玻璃视觉系统。
   - 首页、曲库、专辑、翻唱原唱索引、多语搜索、我的收藏、自建歌单、缓存管理、系统设置、迷你播控条与沉浸全屏播放页。
   - 本地缓存三模式（自动缓存 / 手动缓存 / 关闭 + LRU 清理）、关闭按钮行为配置（最小化至托盘 / 直接退出）与 Windows 单实例锁。
3. **管理员端桌面 App（`Honey & Starlight Studio`，独立 Windows `.exe`）**
   - 仅限 `admin` 登录与自定义服务器地址；仪表盘、曲目管理、专辑管理、邀请码与用户管理。
   - 本机 `yt-dlp` + `ffmpeg` 单曲采集转码（M4A 192kbps + loudnorm + faststart）与歌回时间戳切片上传；M1 联调阶段修复 `--js-runtimes node` 与 `--ffmpeg-location` 显式透传（见 [TROUBLESHOOTING.md](../TROUBLESHOOTING.md) `BUG-001`）。

---

## 2. 改动文件清单（汇总）

| 区域 | 关键新增 / 修改路径 |
|---|---|
| `backend/` | `alembic/versions/0001_initial_m1_schema.py`、`app/{main,auth,catalog,collection,media,admin,models,schemas,security,sessions,config,db,dependencies,errors}.py`、`tests/{conftest,test_auth,test_catalog,test_media_admin,test_persistence}.py`、`Dockerfile`、`docker-entrypoint.sh` |
| `deploy/` | `docker-compose.yml`、`nginx.conf`、`.env.example`、`README.md` |
| `frontend/packages/shared/` | `src/api/client.ts`、`src/types/api.ts`、`src/styles/theme.css`、`src/utils/format.ts`、`src/components/HoneyStarLoader.tsx` |
| `frontend/apps/player/` | `src-tauri/`（托盘、单实例锁、缓存读写与图标/权限）、`src/{App,pages/*,components/*,state/*,lib/desktop}.ts(x)` |
| `frontend/apps/admin/` | `src-tauri/`（本地 `yt-dlp`/`ffmpeg` 采集与切片命令）、`src/{App,pages/*,components/*,state/*,lib/adminDesktop}.ts(x)` |
| `scripts/` | `scripts/dev-services.ps1` 与本机启停脚本 |

---

## 3. 验证与交付产物

- **后端测试**：`backend/.venv/Scripts/python.exe -m pytest -q` → **33 passed, 0 failed**（1 条 Starlette 弃用警告）；Alembic `head = 0001`。
- **前端与打包**：三工作区 `typecheck` / `build` 与双端 Tauri `--release` 编译通过。
- **关联 Bug 档案**：`BUG-001`（YouTube EJS JS 运行时与 `ffmpeg` 路径问题）。
- **交付产物**：
  - 桌面端：`release/v0.1.0/Honey & Starlight_v0.1.0_Setup.exe`（2.00 MB）及对应管理员端 `.exe`
  - 云端部署包：`deploy_tar_gz/hachi-m1-deploy.tar.gz`（35.4 KB）
