M2 歌词、远程外观和素材上传已完成。**83 个测试全部通过，0 失败**，包含原有 33 个 M1 用例和新增 50 个 M2 用例。本次改动仅在 `backend/` 和 `deploy/`。

### 1. 改动文件

- `backend/alembic/versions/` 新增 [0002_m2_lyrics_and_theme.py](<E:/hachi player/backend/alembic/versions/0002_m2_lyrics_and_theme.py>)。
- `backend/app/` 新增 `lyrics.py`、`lyric_lookup.py`、`theme.py`，并更新模型、请求校验、路由、曲库摘要、媒体鉴权和磁盘统计。
- `backend/tests/` 新增 `test_m2_lyrics.py`、`test_m2_lookup.py`、`test_m2_theme.py` 和 `test_m2_migration.py`。
- 更新 `backend/requirements*.txt`、`deploy/docker-compose.yml`、`deploy/.env.example` 和 `deploy/README.md`。

### 2. 迁移与契约核对

带数据的 SQLite 从 `0001` 升到 `0002` 后，九张 M1 表的记录逐项一致。PostgreSQL 离线 SQL 确认迁移仅创建两张新表、初始化默认主题并推进迁移版本。

歌词读写与权限、网易云三轨合并、LRCLIB 时间轴和纯文本解析、单源失败降级、双背景配置、素材鉴权及路径校验均已通过测试。Uvicorn 启动后，已登录请求主题接口返回 HTTP 200。

### 3. 实际测试命令

```powershell
Set-Location backend
$env:PYTEST_DEBUG_TEMPROOT = (Resolve-Path .venv).Path
.\.venv\Scripts\python.exe -m pytest -v
```

结果为 **83 passed，0 failed**，另有 1 条 Starlette 测试客户端弃用警告。

### 4. 依赖与部署注意事项

- `httpx` 已纳入运行依赖，`backend/.venv` 中确认版本为 `0.28.1`。歌词上游调用使用 Mock 验证。
- Compose 已验证 Nginx 默认地址 `172.29.217.10`，也验证了环境变量覆盖。已有 `deploy/.env` 若显式写着旧地址，部署前需更新。
- Docker 引擎当前未运行，镜像构建及真实 PostgreSQL 容器迁移仍待实机验收。