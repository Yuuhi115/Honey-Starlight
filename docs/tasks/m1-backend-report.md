已实现 Honey & Starlight M1 后端和 2C2G 部署配置。本次写入仅涉及 `backend/` 与 `deploy/`。Windows 自动化测试 **33 通过，0 失败**。

### 1. 新增文件

- `backend/app/` 包含 FastAPI 入口、认证与权限、曲库搜索、收藏与歌单、播放历史、媒体服务、管理员接口和数据模型。
- `backend/alembic/` 与 `alembic.ini` 包含九张 M1 数据表的初始迁移。
- `backend/tests/` 包含认证、曲库、媒体、管理员、迁移及并发测试。依赖见 [requirements.txt](<E:/hachi player/backend/requirements.txt>) 和 [requirements-dev.txt](<E:/hachi player/backend/requirements-dev.txt>)。
- `backend/` 新增 `Dockerfile`、`.dockerignore`、`docker-entrypoint.sh` 和 `pytest.ini`。`deploy/` 新增 `docker-compose.yml`、`nginx.conf`、`.env.example` 和 `README.md`。

### 2. 实测结果

用 `D:/anaconda/python.exe` 3.12.7 创建了虚拟环境。当前环境的 pip 网络请求受限，测试所需依赖通过本机缓存使用 `pip install --no-index --find-links` 安装，测试使用 SQLite 和内存会话存储。

```powershell
& backend/.venv/Scripts/python.exe -m pytest -q backend --basetemp backend/.venv/pytest-final -p no:cacheprovider
```

结果为 **33 通过，0 失败，1 条 Starlette 弃用警告**。Uvicorn 实际启动后健康检查返回 HTTP 200。PostgreSQL 迁移 SQL 离线生成成功，Compose 配置校验通过。

### 3. 启动方式

本地联调时，按 [部署文档](<E:/hachi player/deploy/README.md>) 设置 SQLite、内存会话、签名密钥和管理员环境变量，然后从仓库根目录运行：

```powershell
Set-Location backend
& ./.venv/Scripts/python.exe -m alembic upgrade head
& ./.venv/Scripts/python.exe -m uvicorn app.main:create_app --factory --reload --host 127.0.0.1 --port 8000
```

容器部署时，将 `deploy/.env.example` 复制为 `deploy/.env` 并填入配置，从仓库根目录运行：

```sh
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build
```

### 4. 联调与验收

- 封面 URL 需追加 `media_ticket`。播放使用 `play-ticket` 返回的 `stream_url`。拖动进度支持单段字节范围请求，越界返回 416。
- 歌单列表、最近播放和邀请码列表采用 `{items: [...]}` 包装。最近播放条目附带 `played_at`。系统统计字段和备份恢复命令见 [部署文档](<E:/hachi player/deploy/README.md>)。
- 当前 Docker 引擎未运行。真实 PostgreSQL、Redis、Nginx 的容器联跑及 2C2G 内存实测仍待部署验收。