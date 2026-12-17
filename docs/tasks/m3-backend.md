# M3 后端开发任务书（交由 Codex 实现）

## 1. 必读契约文档
开发前请先核对以下两份文档：
- `docs/PRD.md`（M3 里程碑范围与明确不做项）
- `docs/API_CONTRACT.md`（重点核对第 7 节评论与举报、第 7.5 节个人梯度分级与全站均分统计、第 8.3 节系统统计扩展）

## 2. 本次实现范围与核心业务规则

### 2.1 Alembic 无损增量迁移 `0004_m3_comments_and_tiers`
从当前 `head = 0003` 无损升级，**严禁改动任何已有表数据**，新增以下 5 张表及合理索引/外键约束：
1. `comments`：
   - `id` (UUID PK), `target_type` (`"track" | "album"`), `target_id` (UUID, indexed), `parent_id` (UUID nullable FK → `comments.id` `ON DELETE CASCADE`), `reply_to_nickname` (VARCHAR(64) nullable), `user_id` (UUID FK → `users.id` `ON DELETE CASCADE`), `content` (TEXT not null, 1~500 字符), `created_at` (TIMESTAMPTZ).
   - 复合索引 `(target_type, target_id, parent_id, created_at)` 加速评论列表查询。
2. `comment_likes`：
   - `comment_id` (UUID FK → `comments.id` `ON DELETE CASCADE`), `user_id` (UUID FK → `users.id` `ON DELETE CASCADE`), `created_at` (TIMESTAMPTZ)，复合主键 `(comment_id, user_id)`。
3. `comment_reports`：
   - `id` (UUID PK), `comment_id` (UUID nullable FK → `comments.id` `ON DELETE SET NULL`), `reporter_id` (UUID FK → `users.id` `ON DELETE CASCADE`), `reason` (VARCHAR(200) not null), `status` (`"pending" | "resolved" | "dismissed"`, default `"pending"`), `resolved_by` (UUID nullable FK → `users.id` `ON DELETE SET NULL`), `resolved_at` (TIMESTAMPTZ nullable), `created_at` (TIMESTAMPTZ).
4. `user_tier_configs`：
   - `user_id` (UUID PK FK → `users.id` `ON DELETE CASCADE`), `tier_count` (SMALLINT not null, 3~10, default 5), `tiers_json` (JSONB/JSON 存储 `[{ tier_index, label, color }]`), `updated_at` (TIMESTAMPTZ).
5. `user_tier_entries`：
   - `id` (UUID PK), `user_id` (UUID FK → `users.id` `ON DELETE CASCADE`), `track_id` (UUID FK → `tracks.id` `ON DELETE CASCADE`), `tier_index` (SMALLINT not null), `position` (INTEGER not null default 0), `raw_score` (SMALLINT not null), `normalized_score` (NUMERIC(5,2) / DOUBLE PRECISION not null), `updated_at` (TIMESTAMPTZ).
   - 唯一约束 `UNIQUE (user_id, track_id)` + 索引 `(track_id)` 用于全站均分聚合。

### 2.2 评论与举报模块（建议新建 `backend/app/comments.py`）
严格按 `docs/API_CONTRACT.md` 第 7 节实现：
- `GET /api/v1/tracks/{track_id}/comments?page=1&page_size=20&sort=latest|hot`
- `POST /api/v1/tracks/{track_id}/comments`
- `GET /api/v1/albums/{album_id}/comments?page=1&page_size=20&sort=latest|hot`
- `POST /api/v1/albums/{album_id}/comments`
- `POST /api/v1/comments/{comment_id}/like`（幂等，返回 `{ like_count, liked_by_me: true }`）
- `DELETE /api/v1/comments/{comment_id}/like`（幂等，返回 `{ like_count, liked_by_me: false }`）
- `DELETE /api/v1/comments/{comment_id}`（仅本人或管理员；删主评论级联删子回复与点赞；举报的 `comment_id` 置空）→ `204`
- `POST /api/v1/comments/{comment_id}/report`（1~200 字；同用户对同评论重复 pending 举报返回 `409 CONFLICT`）→ `201`
- `GET /api/v1/admin/comments?page=1&page_size=20&target_type=track|album&q=`（仅管理员，全站主评论与子回复按创建时间倒序，附带 `target_title`，`q` 匹配评论内容、作者昵称或所属曲目/专辑名）
- `GET /api/v1/admin/reports?status=pending|resolved|dismissed|all&page=1&page_size=20`（仅管理员，默认 `status=pending`，附带 `reporter` 与被举报 `comment` 摘要及 `target_title`）
- `PATCH /api/v1/admin/reports/{report_id}`（仅管理员，支持 `status: resolved|dismissed` 与 `delete_comment: bool`，当 `delete_comment=true` 且评论仍在时事务内同步删评并置其他指向该评论的 pending 举报一并 `resolved` 或保持清晰一致状态，返回更新后 `CommentReportItem`）
- **关键细节**：
  - 评论内容必须 `strip()` 后 `1 <= len <= 500`，严格纯文字（无图片字段）；
  - 二级楼中楼归一化：如果 `parent_id` 指向一条子评论，自动校验同属同一 `(target_type, target_id)`，将落库 `parent_id` 归一化为该子评论的根 `parent_id` 且 `reply_to_nickname = child.user.nickname`；如果 `parent_id` 指向根评论则 `reply_to_nickname = null`；跨目标的 `parent_id` 返回 `400 VALIDATION_ERROR`；
  - 发评接入 Redis 滑动窗口限流（复用现有 Redis / memory session 限流机制，例如每用户 60 秒最多 10 条，超限返回 `429 RATE_LIMITED`）；
  - 删除曲目或专辑时，顺带清理对应 `target_type + target_id` 的评论，防止孤儿评论残留；
  - `TrackSummary` 的 `comment_count` 和 `AlbumDetailResponse` 的 `comment_count` 返回真实评论总数（含回复）。

### 2.3 个人梯度分级与全站均分排行榜（建议新建 `backend/app/rankings.py`）
严格按 `docs/API_CONTRACT.md` 第 7.5 节实现：
- `GET /api/v1/tier-list/me`：未初始化时返回默认 5 层（`S #F5B041`, `A #7AA2F7`, `B #4ADE80`, `C #A78BFA`, `D #9CA8C7`）空 `entries: []`，`updated_at: null`；已初始化时自动过滤掉已删除或下架曲目（或仅返回仍为 `published` 的条目），保证前后端一致。
- `PUT /api/v1/tier-list/me`：
  - 严格 Pydantic 校验（`extra="forbid"`）：`3 <= tier_count <= 10`，`len(tiers) == tier_count`，`tier_index` 必须恰好为 `0..tier_count-1` 且无重复，`label` trim 后 1~24 字符，`color` 为合法 `#RRGGBB`；
  - `entries` 中 `track_id` 不可重复且必须全部指向 `status == "published"` 的曲目，`0 <= tier_index < tier_count`，`position >= 0`；
  - 服务端统一计算 `raw_score = tier_count - tier_index` 与 `normalized_score = round((raw_score / tier_count) * 10, 2)`，并在单事务内全量替换当前用户的配置与条目，返回完整 `UserTierBoard`。
- `GET /api/v1/rankings/tracks`：
  - 查询参数：`page=1`, `page_size=30`, `category`（可选）, `sort`（`score_desc` | `score_asc` | `count_desc`，默认 `score_desc`）, `min_ratings`（默认 `1`，允许 `>= 0`）, `q`（支持按曲名/别名/原唱过滤，复用 `track_matches`）；
  - **统计口径**：仅统计 `user.status == "active"` 且 `track.status == "published"` 的 `user_tier_entries`；被封禁用户评分实时剔除；
  - `avg_score` 为 `round(avg(normalized_score), 2)`（无评分时为 `null`），`rating_count` 为有效人数；
  - 排序：`score_desc` 按有评分优先 → `avg_score DESC, rating_count DESC, track.created_at DESC`；`score_asc` 按有评分优先 → `avg_score ASC, rating_count DESC`；`count_desc` 按 `rating_count DESC, avg_score DESC NULLS LAST`；
  - 每项附带当前用户的 `my_tier_label`, `my_raw_score`, `my_tier_count`, `my_normalized_score`（未评均为 `null`），以及全局页内连续 `rank = (page - 1) * page_size + idx + 1`；
  - 同时在 `catalog.py` 的 `summarize_tracks` 中批量聚合填充真实 `community_avg_score`、`community_rating_count` 和 `comment_count`（避免 N+1 查询！）。

### 2.4 系统统计接口扩展
- `GET /api/v1/admin/system/stats` 在保留全部已有字段的基础上，补充：`comment_count`、`pending_report_count`、`rated_track_count`、`total_rating_entries`、`active_rater_count`（仅计活跃用户对已上架曲目的评分）。

## 3. 严格目录隔离要求
- **仅允许修改**：`backend/`（含 `backend/alembic/versions/`、`backend/app/`、`backend/tests/`）与（如有必要）`deploy/`；
- **严禁修改**：`docs/`、`frontend/` 及根目录其他文件。

## 4. 自动化测试与验收要求
1. 补充完整测试（建议 `backend/tests/test_comments_m3.py` 与 `backend/tests/test_rankings_m3.py`），覆盖：
   - Alembic `0003 → 0004 → 0003 → 0004` 无损迁移与回滚测试；
   - 单曲评论 & 专辑评论 CRUD、二级楼中楼归一化、`@reply_to_nickname`、跨目标 `parent_id` 拒绝、最新/最热排序、点赞/取消点赞幂等、删主评级联删子回复、作者/管理员删除权限校验、Redis 限流触发 `429`、举报去重 `409`、管理员全站评论搜索与举报处理（含 `delete_comment=true`）；
   - 个人梯度表 3~10 层保存与校验、10 分制归一化精度验证（如 5 层 `5/5 -> 10.00`、`1/5 -> 2.00`，10 层 `10/10 -> 10.00`、`5/10 -> 5.00`）、重复 `track_id` / 草稿曲目拒绝；
   - 全站均分榜 `score_desc`/`score_asc`/`count_desc`/`min_ratings=0|1`/分类/关键词筛选、封禁用户评分自动剔除、解封恢复、`TrackSummary` 真实 `community_avg_score`/`community_rating_count`/`comment_count` 与 `/admin/system/stats` 新增统计字段。
2. 在 `backend/.venv` 下运行全量 pytest：
   `.\.venv\Scripts\python.exe -m pytest -v`
   必须全部通过（0 failed）。

## 5. 交付回执格式
完成后请输出精简摘要：
- 改动与新增文件清单；
- 新增迁移版本与核心接口确认；
- pytest 完整通过计数与任何注意事项。
