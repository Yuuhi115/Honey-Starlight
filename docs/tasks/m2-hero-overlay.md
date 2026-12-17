# Codex 派单任务书 — M2.1 Hero 遮罩配置扩展与 Dockerfile 镜像源优化

## 1. 必读文档
- `docs/API_CONTRACT.md`（第 6 节最新 `ClientThemeConfig` 定义）

## 2. 本次明确要实现的后端与部署改动

### 2.1 数据库增量迁移（`0003_m2_hero_overlay`）
在已有 `client_theme_config` 表上执行**无损增量加列**（不可影响已有 M1/M2 数据）：
- `hero_overlay_color`: `String(16)`，非空，server_default `"dark"`（允许值：`"dark"` | `"cream"`）
- `hero_overlay_opacity`: `Float`，非空，server_default `"0.45"`（校验范围：`0.0 <= hero_overlay_opacity <= 0.9`）

### 2.2 后端模型、Schema 与路由更新
1. `backend/app/models.py`：`ClientThemeConfig` 新增 `hero_overlay_color`（默认 `"dark"`）与 `hero_overlay_opacity`（默认 `0.45`）。
2. `backend/app/schemas.py`：`ThemeUpdate` 新增：
   - `hero_overlay_color: Literal["dark", "cream"] | None = None`
   - `hero_overlay_opacity: Annotated[float, Field(strict=True, ge=0, le=0.9)] | None = None`
   - 同步加入 `required_on_update()` 防止传 `null`。
3. `backend/app/theme.py`：`TEXT_AND_STYLE_FIELDS` 加入 `hero_overlay_color` 与 `hero_overlay_opacity`，使 `GET /api/v1/config/client-theme` 与 `PUT /api/v1/admin/config/client-theme` 完整返回并支持更新这两个字段。

### 2.3 Dockerfile 国内加速顺手优化（`backend/Dockerfile`）
- 在 `backend/Dockerfile` 中添加可选构建参数 `ARG PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/`，安装依赖时使用 `-i "${PIP_INDEX_URL}"`，避免阿里云内地机房 `docker compose build api` 下载 PyPI 包缓慢。

## 3. 严格目录隔离声明
- 只允许修改 `backend/` 和 `deploy/`；
- 严禁修改 `frontend/`、`docs/`、`scripts/` 或根目录其他文件。

## 4. 必须通过的自测要求
1. 在 `backend/tests/test_m2_theme.py` 与 `backend/tests/test_m2_migration.py` 补充测试：
   - `0002 -> 0003` 无损升级后已有 `client_theme_config` 自动获得 `hero_overlay_color="dark"`、`hero_overlay_opacity=0.45`；
   - `PUT /api/v1/admin/config/client-theme` 正确更新 `"cream"` / `"dark"` 与 `0.0` / `0.9`；非法值（如 `"white"`、`-0.1`、`0.95`、`null`）返回 `422`/`400`。
2. 运行全量测试：`Set-Location backend; .\.venv\Scripts\python.exe -m pytest -v`，确保 **0 failed**。

## 5. 精简交付回执格式
返回改动文件清单、迁移核对结果与 `pytest` 通过总数即可。
