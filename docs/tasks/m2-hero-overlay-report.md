M2.1 已完成，**全量测试 92 通过，0 失败**。

### 1. 改动文件

- `backend/alembic/versions/0003_m2_hero_overlay.py`（新增）
- `backend/app/models.py`
- `backend/app/schemas.py`
- `backend/app/theme.py`
- `backend/Dockerfile`
- `backend/tests/test_m2_theme.py`
- `backend/tests/test_m2_migration.py`

### 2. 迁移与功能核对

- `0002 → 0003` 无损升级及回滚测试通过，已有主题配置完整保留。
- 新增遮罩默认值 `dark` 和 `0.45`，GET/PUT 接口及边界、非法值校验通过。
- PostgreSQL 离线迁移 SQL 核对通过，仅新增两列。
- Dockerfile 默认使用阿里云 PyPI 镜像，支持 `PIP_INDEX_URL` 构建参数覆盖。

### 3. 实际测试结果

```powershell
Set-Location backend
$env:PYTEST_DEBUG_TEMPROOT = (Resolve-Path .venv).Path
.\.venv\Scripts\python.exe -m pytest -v
```

**92 passed，0 failed，1 warning，耗时 27.70 秒。**