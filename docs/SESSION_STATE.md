# 项目断点状态（SESSION_STATE）

- **最后更新**：2026-12-17 21:56
- **当前阶段**：`M1 真机云端联调与桌面端打包已通过`（已完成阿里云实机上线、本机桌面端打包与真机验证；M1 联调修复项已提交 Git，准备进入 `M2 歌词系统与远程视觉配置`）
- **当前状态**：`M1 全部归档提交，等待确认进入 M2`

## 1. 关键入口索引（防幻觉精准定位，勿盲扫全仓）
- 设计文档：`docs/PRD.md`（v1.1）、`docs/UI_SPEC.md`（v1.1）、`docs/API_CONTRACT.md`（v1.1）
- 前端 Monorepo（Gemini 负责）：
  - 共享层：`frontend/packages/shared/`（类型、自动续期 `ApiClient`、深夜蓝+蜂蜜金主题变量、`HoneyStarLoader`、格式化与切片时间戳解析）
  - 用户端桌面 App：`frontend/apps/player/`（Vite 端口 `1420`，含 `src-tauri/` 单实例/系统托盘/托盘图标/本地磁盘缓存/中文 NSIS 安装包配置 `v0.1.0`）
  - 管理员端桌面 App：`frontend/apps/admin/`（Vite 端口 `1421`，含 `src-tauri/` 本地 `yt-dlp`/`ffmpeg` 采集与切片命令，已补 `--js-runtimes node`、`--ffmpeg-location` 与完整报错透出）
- 本机开发辅助与发布产物：
  - 开发服启停脚本：`scripts/dev-services.ps1`、`启动前端服务.bat`、`停止前端服务.bat`
  - 正式打包产物（位于 `release/`，已 `.gitignore`）：`Honey & Starlight.exe`（绿色单文件）、`Honey & Starlight_v0.1.0_Setup.exe`（中文 NSIS 安装包，2.00 MB）、`Honey & Starlight Studio.exe`（管理员端）
- 后端与部署（Codex 负责）：
  - 后端服务：`backend/app/`（FastAPI + SQLAlchemy 2.0 + Alembic + Pillow + PyJWT + Argon2/bcrypt）
  - 后端测试：`backend/tests/`（33 个 pytest 用例）
  - 容器部署：`deploy/docker-compose.yml`、`deploy/nginx.conf`、`deploy/.env.example`、`deploy/README.md`
- **Codex 活跃 `session_id`**：`01a27fdc-a067-7353-aa2f-2217e6322232`（见 `docs/.codex-checkpoint.json`，M2 后端可直接用 `-SessionId` / `codex_reply` 续做）

## 2. 已完成且已验收（Verified — 恢复时默认跳过，仅在直接依赖时按需读取）
- [x] `docs/PRD.md`、`docs/UI_SPEC.md`、`docs/API_CONTRACT.md`（v1.1 全量设计基线）
- [x] **M1 云端真机部署（阿里云 Alibaba Cloud Linux 3，2C2G + 已有 1GB `/www/swap`）**：
  - 部署目录 `/opt/honey-starlight`，对外端口 `8000`（仅暴露 Nginx 8000，不与服务器原有 `3306/6379/8080/8083/8084/8443` 冲突）；
  - 4 容器全量 Healthy 且空闲总内存仅 **~128 MiB**（远低于 900 MB 预算），公网 `GET /api/v1/health` 实测通过；
  - 实机踩坑记录：`deploy/docker-compose.yml` 默认 `NGINX_PRIVATE_IP=172.29.217.2` 会与 `api` 自动分配 IP 撞车，线上已在 `deploy/.env` 覆盖为 `NGINX_PRIVATE_IP=172.29.217.10`（后续让 Codex 将默认模板同步改为 `.10`）；
  - 已验证通过 Xshell / Navicat SSH 隧道连接内网 PostgreSQL 容器（`172.18.0.2:5432`，不对外暴露 5432 端口，关闭 SSL）。
- [x] **M1 本机环境与双端桌面 `.exe` 实机联调通过**：
  - 本机已安装 **Rust (`rustc 1.100.1` / `cargo 1.100.1`) + Visual Studio 2022 C++ Build Tools + Windows SDK 10.0.26100.0**；
  - 本机 `D:\ytdlp\yt-dlp.exe` 已升级至 **`2026.12.12`**（解决 YouTube SABR 报错）；
  - 实机打通：管理员端桌面版 `yt-dlp + ffmpeg` 单曲爬取/转码/上传阿里云（香港无代理免 cookies 验证成功）、生成邀请码 → 用户端桌面版邀请码注册、Range 流式拖拽播放、搜索、新建歌单、最小化到托盘（托盘图标已修复）及打好 `v0.1.0` 中文 NSIS 安装包；
  - 尚未实机回归项：歌回时间戳批量切片流程（代码已补齐 `--js-runtimes node` / `--ffmpeg-location`）。

## 3. 中断点 / 未完成项（In Progress / Blocker）
- [ ] 待用户确认后进入 **M2 阶段**（Original/Cover 双语+罗马音歌词检索与可视化时间轴编辑器 + 管理员远程配置用户端背景图/Hero 主视觉；顺带让 Codex 修复 `deploy/docker-compose.yml` 中 `NGINX_PRIVATE_IP` 默认值 `.2` → `.10`，并注意**线上更新属于生产变更，部署前需红线审批与备份**）。
- [ ] 待后续进入 **M3 阶段**（单曲/专辑纯文字评论与治理 + 3~10 层个人梯度表与 10 分制归一化全站均分排行榜 + 三档动效打磨）。

## 4. 下一步唯一优先动作（Next Action）
1. 确认 M2 细节口径后启动 **M2 并行开发**：复用 Codex `session_id: 01a27fdc-a067-7353-aa2f-2217e6322232` 实现 M2 歌词接口与远程外观配置接口，Gemini 同步实现双端 M2 界面并重新打包客户端。
