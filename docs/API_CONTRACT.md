# Honey & Starlight — 前后端接口契约（API_CONTRACT）

- **文档版本**：v1.7（对应产品 `PC v0.5.2 / Android v0.4.1 / M5.2` 邮箱验证码认证与管理端 SMTP 配置锁版）
- **接口前缀**：`/api/v1`（健康检查 `/api/v1/health` 与引导配置 `/api/v1/config/bootstrap` 公开，其余除登录/注册外均需鉴权）
- **通信协议**：HTTP/JSON（`Content-Type: application/json; charset=utf-8`），文件上传使用 `multipart/form-data`，时间格式统一 ISO 8601 UTC（如 `2026-12-17T00:00:00Z`），主键统一使用 `UUID` 字符串（或明确指定的短 ID）。
- **里程碑标注**：每个模块明确标注 `[M1]` / `[M2]` / `[M3]` / `[M4]` / `[M5]`，严格按阶段实现与验收。

---

## 1. 全局规范与错误处理

### 1.1 响应结构
- 成功直接返回对应 JSON 对象或分页对象：
  ```json
  {
    "items": [],
    "total": 42,
    "page": 1,
    "page_size": 20
  }
  ```
- 错误统一返回标准结构（配合对应 HTTP 状态码）：
  ```json
  {
    "error": {
      "code": "INVITE_CODE_INVALID",
      "message": "邀请码无效、已用完或已过期",
      "details": null
    }
  }
  ```

### 1.2 通用错误码
| HTTP | `error.code` | 说明 |
| :--- | :--- | :--- |
| 400 | `VALIDATION_ERROR` / `EMAIL_CODE_INVALID` | 参数校验失败 / 格式错误 / 邮箱验证码无效、过期或输错次数过多 |
| 401 | `UNAUTHORIZED` / `TOKEN_EXPIRED` | 未登录或 Access Token 过期 |
| 403 | `FORBIDDEN` / `USER_BANNED` / `ADMIN_REQUIRED` | 权限不足、账号封禁或非管理员调用管理接口 |
| 404 | `NOT_FOUND` / `USER_NOT_FOUND` | 资源不存在、曲目未上架或邮箱未注册 |
| 409 | `CONFLICT` / `EMAIL_EXISTS` / `INVITE_CODE_INVALID` | 唯一键冲突或邀请码不可用 |
| 413 | `PAYLOAD_TOO_LARGE` | 上传音频/图片超出限制 |
| 429 | `RATE_LIMITED` / `EMAIL_CODE_COOLDOWN` | 触发 Redis 限流或验证码 60 秒冷却 |
| 500 | `INTERNAL_ERROR` | 服务端内部错误 |
| 502 | `EMAIL_SEND_FAILED` | 上游 SMTP 邮件发送失败 |
| 503 | `EMAIL_SERVICE_DISABLED` | 管理员尚未配置并开启邮箱验证码服务 |

### 1.3 鉴权与媒体签名机制
1. **常规接口**：`Authorization: Bearer <access_token>`（Access Token 默认 30 分钟，Refresh Token 默认 30 天，Refresh 轮换并记录于 Redis 支持注销失效）。
2. **音频流与受保护图片（适配 `<audio src>` / `<img>` HTTP 直连）**：
   - 客户端请求 `POST /api/v1/tracks/{track_id}/play-ticket` 获取短期签名票据 `ticket`（默认有效期 2 小时，HMAC-SHA256 签名，含 `user_id`、`track_id`、`exp`），拼接为：
     `GET /api/v1/media/stream/{track_id}?ticket=<signed_ticket>`
   - 音频流端点**必须支持标准 HTTP `Range` 请求头**，返回 `206 Partial Content`、`Accept-Ranges: bytes`、`Content-Range`、`Content-Length` 与 `ETag`，确保拖拽进度条与本地缓存校验准确。
   - 封面、背景图与 Hero 图通过 `GET /api/v1/media/assets/{asset_path}?ticket=<user_asset_ticket>` 或随登录下发的短期静态资产签名票据访问（由 Nginx/FastAPI 统一校验并返回长效客户端 `Cache-Control`）。

---

## 2. 系统健康与认证接口 `[M1]`

### `GET /api/v1/health`（公开）
用于客户端登录页「测试服务器连通性」及容器健康检查。
- **200 响应**：`{ "status": "ok", "app": "honey-starlight", "version": "1.0.0", "server_time": "2026-12-17T00:00:00Z" }`

### `POST /api/v1/auth/email-code/send`（公开，防刷限流，`[M5.2]`）
按业务场景向指定邮箱发送 6 位数字验证码（有效期 10 分钟，Redis/Memory 仅存 SHA-256 摘要，输错 5 次立即作废）。
- **请求体**：
  ```json
  {
    "email": "fan@example.com",
    "purpose": "register",
    "invite_code": "HACHI-8K2P9Q"
  }
  ```
  - `purpose`: `"register" | "login" | "reset_password"`
  - `invite_code`: 仅 `purpose == "register"` 时必填，其余场景可省略或为 `null`。
- **前置校验与防刷（先校验再发信，保护 163 SMTP 额度）**：
  1. 若管理端未开启邮箱验证码服务（`email_verification_enabled == false`）→ `503 EMAIL_SERVICE_DISABLED`；
  2. 限流：同一 `purpose + email` 60 秒冷却（`429 EMAIL_CODE_COOLDOWN`，附 `Retry-After`）、同一邮箱 24 小时上限 10 次（`429 RATE_LIMITED`）、同一 IP 每小时上限 20 次（`429 RATE_LIMITED`）；
  3. `purpose == "register"`：必须传入有效可用邀请码（否则 `409 INVITE_CODE_INVALID`）且邮箱未注册（否则 `409 EMAIL_EXISTS`）；
  4. `purpose == "login"` / `"reset_password"`：邮箱必须已注册（否则 `404 USER_NOT_FOUND`）且账号未封禁（否则 `403 USER_BANNED`）；
  5. 若 SMTP 发送失败，立即回滚该次验证码与冷却锁并返回 `502 EMAIL_SEND_FAILED`。
- **200 响应**：`{ "sent": true, "expires_in_sec": 600, "cooldown_sec": 60 }`

### `POST /api/v1/auth/register`（公开，Redis 限流，`[M1 / M5.2]`）
凭管理员生成的邀请码注册普通用户账号。
- **请求体**：`{ "invite_code": "HACHI-8K2P9Q", "email": "fan@example.com", "password": "Password123!", "nickname": "星夜听众", "verification_code": "123456" }`
  - `verification_code`：当 `email_verification_enabled == true` 时**强制必填**并校验 `purpose == "register"` 验证码（失败返回 `400 EMAIL_CODE_INVALID`）；当 `email_verification_enabled == false` 时允许省略或为 `null`，平滑兼容管理端尚未配置 SMTP 的过渡期。
- **201 响应**：`{ "user": UserProfile, "access_token": "...", "refresh_token": "...", "media_ticket": "..." }`

### `POST /api/v1/auth/login`（公开，Redis 限流）
- **请求体**：`{ "email": "admin@example.com", "password": "Password123!" }`
- **200 响应**：`{ "user": UserProfile, "access_token": "...", "refresh_token": "...", "media_ticket": "..." }`
- `UserProfile` 字段：`{ "id": "uuid", "email": "str", "nickname": "str", "role": "user" | "admin", "status": "active" | "banned", "created_at": "iso8601" }`

### `POST /api/v1/auth/login-code`（公开，Redis 限流，`[M5.2]`）
使用邮箱 + 6 位验证码免密登录（PC 用户端与 Android 用户端通用）。
- **请求体**：`{ "email": "fan@example.com", "verification_code": "123456" }`
- **逻辑**：未开启邮件服务返回 `503 EMAIL_SERVICE_DISABLED`；校验 `purpose == "login"` 验证码与账号活跃状态（封禁返回 `403 USER_BANNED`）；成功后核销验证码并签发全套 Token。
- **200 响应**：`{ "user": UserProfile, "access_token": "...", "refresh_token": "...", "media_ticket": "..." }`

### `POST /api/v1/auth/password/reset`（公开，Redis 限流，`[M5.2]`）
忘记密码后通过邮箱验证码重置密码。
- **请求体**：`{ "email": "fan@example.com", "verification_code": "123456", "new_password": "NewPassword123!" }`
- **逻辑**：未开启邮件服务返回 `503 EMAIL_SERVICE_DISABLED`；校验 `purpose == "reset_password"` 验证码与账号活跃状态；更新 Argon2 密码哈希、**吊销该用户全部现有 Refresh Token**、核销验证码。
- **204 No Content**

### `POST /api/v1/auth/refresh`
- **请求体**：`{ "refresh_token": "..." }`
- **200 响应**：`{ "access_token": "...", "refresh_token": "...", "media_ticket": "..." }`

### `POST /api/v1/auth/logout`（需鉴权）
- **请求体**：`{ "refresh_token": "..." }` → **204 No Content**

### `GET /api/v1/users/me` / `PATCH /api/v1/users/me` / `PUT /api/v1/users/me/password`（需鉴权）
- `PATCH /users/me`：`{ "nickname": "新昵称" }` → 返回更新后 `UserProfile`
- `PUT /users/me/password`：`{ "old_password": "...", "new_password": "..." }` → **204 No Content**

---

## 3. 用户端曲库、专辑、原唱与搜索 `[M1]`

> 所有用户端查询接口默认**仅返回 `status == "published"` 的曲目**。

### 核心数据对象 `TrackSummary`
```json
{
  "id": "uuid",
  "title": "Twilight Line",
  "artist": "HACHI",
  "album_id": "uuid-or-null",
  "album_title": "Midnight Blue",
  "release_date": "2024-10-16",
  "release_type": "album",
  "category": "original",
  "vocal": "solo",
  "original_artist": null,
  "duration_sec": 245,
  "disc_no": 1,
  "track_no": 3,
  "audio_mime": "audio/mp4",
  "audio_size_bytes": 5892341,
  "audio_sha256": "hex...",
  "cover_thumb_url": "/api/v1/media/assets/covers/thumb_xxx.webp",
  "cover_full_url": "/api/v1/media/assets/covers/full_xxx.jpg",
  "lyrics_supported": true,
  "has_lyrics": true,
  "is_favorited": false,
  "community_avg_score": 9.25,
  "community_rating_count": 12,
  "status": "published",
  "source_url": "https://www.youtube.com/watch?v=...",
  "notes": "深夜歌回 #42 切片",
  "aliases": [{ "id": "uuid", "alias": "トワイライトライン", "lang": "ja" }],
  "created_at": "2026-12-17T00:00:00Z"
}
```
- 枚举约定：
  - `release_type`: `"album" | "ep" | "single" | "cover" | "live" | "stream_cut"`
  - `category`: `"original" | "cover" | "live" | "collab"`
  - `vocal`: `"solo" | "duet" | "chorus"`
  - `status`: `"draft" | "published"`
  - `lyrics_supported`（派生布尔值）：M2~M4 仅对 `original`/`cover` 非现场切片返回 `true`；**自 M5（`v0.5.0`）起全面放开全类型曲目（含 `live` / `stream_cut` 歌回切片）支持歌词，`lyrics_supported` 统一返回 `true`**（保留该字段维持老客户端反序列化兼容，未配词曲目由 `has_lyrics: false` 区分）。
  - `community_avg_score` / `community_rating_count`（M3 字段，M1/M2 默认返回 `null` / `0`）：全站活跃用户梯度表归一化到 10 分制后的平均分与有效评分人数。

### 接口清单
- `GET /api/v1/tracks`：支持查询参数 `page`, `page_size`, `category`, `release_type`, `vocal`, `album_id`, `original_artist`, `favorited_only` (`bool`), `sort` (`newest` | `release_date` | `title`), `q`。返回分页 `{ items: TrackSummary[], total, page, page_size }`。
- `GET /api/v1/tracks/{track_id}`：返回单曲详情 `TrackSummary`（附 `comment_count`）。
- `POST /api/v1/tracks/{track_id}/play-ticket`：返回 `{ "stream_url": "/api/v1/media/stream/{track_id}?ticket=...", "expires_at": "iso8601", "audio_sha256": "...", "audio_size_bytes": 5892341 }`。
- `GET /api/v1/media/stream/{track_id}?ticket=...`：支持 `Range` 头的音频流响应（200/206）。
- `GET /api/v1/albums`：返回专辑列表 `{ items: AlbumSummary[], total }`；`AlbumSummary` 含 `id, title, release_date, release_type, description, cover_thumb_url, cover_full_url, track_count`。
  - **M3.2 过滤规则**：用户端 `GET /api/v1/albums` 与 `GET /api/v1/search`（`albums` 字段）仅返回至少包含 1 首已上架曲目（`track_count > 0`）的专辑，避免刚创建的纯草稿歌回专辑在用户端露出空专辑；管理员端 `GET /api/v1/admin/albums` 继续返回全部专辑（含 0 首草稿专辑）。
- `GET /api/v1/albums/{album_id}`：返回 `{ album: AlbumSummary, tracks: TrackSummary[], comment_count: int }`。
- `GET /api/v1/original-artists`：返回被翻唱原唱聚合列表 `{ items: [{ "name": "米津玄師", "track_count": 6 }] }`。
  - **M3.1 过滤规则（规则 A）**：仅统计 `status == "published"`、`category != "original"`、`original_artist` 非空且 `lower(trim(original_artist)) != "hachi"` 的曲目；`GET /api/v1/search` 中的 `original_artists` 聚合与该规则严格保持一致。
- `GET /api/v1/search?q=<keyword>&limit=20`：跨曲名、多语言别名（日文/罗马音/中文）、专辑名、原唱艺人模糊搜索，返回 `{ "tracks": TrackSummary[], "albums": AlbumSummary[], "original_artists": [...] }`。

---

## 4. 收藏、歌单与播放历史 `[M1]`

- `GET /api/v1/favorites`：当前用户收藏曲目分页列表。
- `POST /api/v1/favorites/{track_id}` → `204`；`DELETE /api/v1/favorites/{track_id}` → `204`。
- `GET /api/v1/playlists`：当前用户自建歌单列表。
- `POST /api/v1/playlists`：`{ "name": "深夜治愈", "description": "" }` → `201 Playlist`。
- `GET /api/v1/playlists/{playlist_id}`：返回歌单详情与按 `position` 排序的 `tracks`。
- `PATCH /api/v1/playlists/{playlist_id}` / `DELETE /api/v1/playlists/{playlist_id}`。
- `POST /api/v1/playlists/{playlist_id}/tracks`：`{ "track_ids": ["uuid1", "uuid2"] }`。
- `DELETE /api/v1/playlists/{playlist_id}/tracks/{track_id}`。
- `POST /api/v1/history/plays`：`{ "track_id": "uuid" }`（记录最近播放，用户端开始播放 5 秒后上报）→ `204`。
- `GET /api/v1/history/plays?limit=30`：返回最近播放曲目列表（去重按最近时间倒序）。

---

## 5. 歌词接口（M2 面向 Original/Cover，M5 全面开放含歌回/现场全类型曲目）`[M2 / M5]`

> **范围约定（M5 升级）**：自 M5（`v0.5.0`）起全面解除 `live` / `stream_cut` 曲目的歌词拦截，所有曲目均满足 `lyrics_supported == true`；管理员可对任意云端曲目（含歌回切片）调用 `PUT /api/v1/admin/tracks/{track_id}/lyrics` 保存歌词，用户端调用 `GET /api/v1/tracks/{track_id}/lyrics` 即可正常拉取并同步播放（未配词时返回 `has_lyrics: false, lyrics_supported: true, lines: []`）。同时通过 Alembic 无损微迁移 **`0006`** 扩展 `track_lyrics.source` 约束以新增 `"ai_byok"` 来源标签。

### 歌词行结构 `LyricLine`
```json
{
  "time_ms": 12450,
  "text": "夜空に溶ける声",
  "translation": "融化在夜空中的声音",
  "romaji": "Yozora ni tokeru koe"
}
```

### 接口清单
- `GET /api/v1/tracks/{track_id}/lyrics`（需鉴权）：
  - 若无歌词，返回 `200` 且 `{ "track_id": "...", "lyrics_supported": true, "has_lyrics": false, "offset_ms": 0, "has_translation": false, "has_romaji": false, "source": null, "lines": [] }`。
  - 若有歌词返回按 `time_ms` 升序排列的 `lines` 数组。
- `PUT /api/v1/admin/tracks/{track_id}/lyrics`（仅管理员）：
  - 请求体：`{ "offset_ms": 0, "source": "lrclib" | "youtube_sub" | "netease" | "manual" | "ai_byok", "lines": LyricLine[] }`（`"ai_byok"` 为 M5 新增，经迁移 `0006` 放开 DB `CheckConstraint`）
  - 后端同步更新曲目 `has_lyrics` 标记，返回保存后的完整歌词对象。
- `DELETE /api/v1/admin/tracks/{track_id}/lyrics`（仅管理员）→ `204` 并置 `has_lyrics = false`。
- `GET /api/v1/admin/lyrics/search?title=<title>&artist=<original_artist>&provider=all`（仅管理员）：
  - 服务端代理聚合查询公开歌词源（`provider`: `all` | `netease` | `lrclib`，`all` 时**优先网易云**（自动解析原文 `lrc` + 中文译文 `tlyric` + 罗马音 `romalrc` 三轨），其次 `LRCLIB`；单源超时或失败自动降级，不阻塞另一源），返回候选列表：
    ```json
    {
      "items": [
        {
          "provider": "netease",
          "title": "...",
          "artist": "...",
          "duration_sec": 240,
          "synced": true,
          "has_translation": true,
          "has_romaji": true,
          "lines": []
        }
      ]
    }
    ```
  - *注：YouTube 字幕提取由管理员端本地 `yt-dlp --write-subs` 完成；管理员端同时内置「本机直连搜索（LRCLIB / 网易云）」兜底，可直接走本机网络或代理并导入同一编辑器。*
- `GET /api/v1/lyrics/search?title=<title>&artist=<original_artist>&provider=all`（`[M4]`，**普通登录用户只读查询代理**）：
  - 复用 `GET /api/v1/admin/lyrics/search` 同款查询逻辑与返回结构（`provider`: `all` | `netease` | `lrclib`，网易云优先再 LRCLIB），**严格只读不落库**，用于用户端「本地歌词工作室」为本机曲目检索歌词；
  - 接入 Redis 滑动窗口限流：**20 次 / 60 秒 / 用户**（超限返回 `429 RATE_LIMITED`），防止滥用拖垮阿里云 2C2G 与上游接口。

---

## 6. 远程客户端外观配置 `[M2]`

### 配置结构 `ClientThemeConfig`
```json
{
  "app_name": "Honey & Starlight",
  "hero_title": "Midnight Singing Stream",
  "hero_subtitle": "在深夜星光与蜂蜜旋律里慢慢听歌",
  "hero_image_url": "/api/v1/media/assets/theme/hero_xxx.webp",
  "hero_overlay_color": "dark",
  "hero_overlay_opacity": 0.45,
  "backdrop_image_dark_url": "/api/v1/media/assets/theme/backdrop_dark_xxx.webp",
  "backdrop_image_light_url": "/api/v1/media/assets/theme/backdrop_light_xxx.webp",
  "backdrop_blur_px": 18,
  "backdrop_opacity": 0.35,
  "accent_honey_dark": "#F5B041",
  "accent_honey_light": "#D48817",
  "client_server_url": "http://203.0.113.10:8000",
  "updated_at": "2026-12-17T00:00:00Z"
}
```

### 接口清单
- `GET /api/v1/config/bootstrap`（`[M4.2 / M5.2]`，**公开无需鉴权**）：用户端冷启动热迁移与认证能力引导接口，不暴露任何隐私字段，返回 `{ "client_server_url": "http://..." | null, "email_verification_enabled": true | false, "updated_at": "iso8601" | null }`。用户端启动时静默请求当前服务器的该接口，若返回非空新地址且对新地址探测 `GET /api/v1/health` 成功，则自动持久化切换至新地址；同时根据 `email_verification_enabled` 告知登录/注册页邮件验证码服务状态。
- `GET /api/v1/config/client-theme`（需鉴权）：用户端与管理员端拉取当前生效主题、背景与 `client_server_url` 配置。图片 URL 为相对路径 `/api/v1/media/assets/...`（或 `null` 表示回退默认渐变），前端渲染时附加 `?ticket=<media_ticket>`。
- `PUT /api/v1/admin/config/client-theme`（仅管理员）：更新文案、`hero_image_url`、`hero_overlay_color`（`"dark" | "cream"`，默认 `"dark"`）、`hero_overlay_opacity`（`0.0~0.9`，默认 `0.45`）、`backdrop_image_dark_url`、`backdrop_image_light_url`（图片均可传 `null` 清空恢复默认）、模糊度（`0~40`）、透明度（`0.0~0.9`）、深/浅模式强调色，以及 `client_server_url`（`[M4.2]`，可传 `null` 或空串清空；非空时必须为合法 `http://` 或 `https://` URL 且含有效主机名，≤ 255 字符，后端自动去除首尾空白及末尾多余斜杠 `/`）。
- `POST /api/v1/admin/assets/upload`（仅管理员，`multipart/form-data`）：
  - 字段：`kind`（`"backdrop_dark"` | `"backdrop_light"` | `"backdrop"` | `"hero"` | `"album_cover"` | `"track_cover"`），`file`（PNG/JPG/WebP，≤ 10MB）。
  - 服务端使用 Pillow 自动生成优化后的 WebP（封面额外生成缩略图 `thumb_*.webp` 与高清图 `full_*.jpg`），返回 `{ "asset_url": "...", "thumb_url": "...", "full_url": "..." }`（非封面素材 `thumb_url` / `full_url` 可为 `null` 或同 `asset_url`）。

---

## 7. 评论与举报接口（纯文字，无图片、无公告栏）`[M3]`

### 评论对象 `CommentItem`
```json
{
  "id": "uuid",
  "target_type": "track",
  "target_id": "uuid",
  "parent_id": null,
  "reply_to_nickname": null,
  "user": { "id": "uuid", "nickname": "星夜听众", "role": "user" },
  "content": "这首深夜歌回的尾音太温柔了！",
  "like_count": 5,
  "liked_by_me": true,
  "reply_count": 1,
  "replies": [],
  "created_at": "2026-12-17T00:00:00Z"
}
```

### 用户端接口（均需鉴权，发评接入 Redis 限流）
> **二级楼中楼与级联删除规则**：
> - 所有评论严格纯文字（1~500 字，trim 后非空），禁止图片与 HTML 注入；
> - 固定**二级楼中楼**：回复主评论时 `parent_id = root.id`、`reply_to_nickname = null`；回复某条子评论时，后端自动归并 `parent_id = child.parent_id`（挂在对应主评论下）并写入 `reply_to_nickname = child.user.nickname`；
> - 删除主评论时**级联删除**其下全部子回复及关联点赞，关联举报记录将 `comment_id` 置空保留审计痕迹。
- `GET /api/v1/tracks/{track_id}/comments?page=1&page_size=20&sort=latest|hot`：获取单曲主评论分页列表（每条主评论内附按时间正序排列的 `replies` 子回复数组；`hot` 按 `like_count` 降序、再按 `created_at` 降序）。
- `POST /api/v1/tracks/{track_id}/comments`：`{ "content": "纯文字 1~500 字", "parent_id": "uuid-or-null" }` → `201 CommentItem`（目标曲目须已上架，或调用者为管理员）。
- `GET /api/v1/albums/{album_id}/comments?page=1&page_size=20&sort=latest|hot`：获取专辑主评论分页列表（含楼中楼子回复）。
- `POST /api/v1/albums/{album_id}/comments`：`{ "content": "纯文字 1~500 字", "parent_id": "uuid-or-null" }` → `201 CommentItem`。
- `POST /api/v1/comments/{comment_id}/like`：点赞（幂等）→ 返回 `{ "like_count": 6, "liked_by_me": true }`。
- `DELETE /api/v1/comments/{comment_id}/like`：取消点赞（幂等）→ 返回 `{ "like_count": 5, "liked_by_me": false }`。
- `DELETE /api/v1/comments/{comment_id}`：删除评论（仅评论作者本人或管理员可删；删主评论级联删子回复）→ `204`。
- `POST /api/v1/comments/{comment_id}/report`：`{ "reason": "垃圾广告/不友善内容" }`（1~200 字；同一用户对同一评论已有 `pending` 举报时返回 `409 CONFLICT`）→ `201 { "id", "comment_id", "reason", "status", "created_at" }`。

### 管理员端评论与举报治理接口（仅管理员）
- `GET /api/v1/admin/comments?page=1&page_size=20&target_type=track|album&q=`：全站评论（含主评论与子回复，按创建时间倒序）检索列表，返回分页 `AdminCommentItem`（在 `CommentItem` 基础上增加 `target_title: string`，`replies` 为 `[]`）。
- 管理员点赞、回复（自动带 `user.role == "admin"` 标识）、删除均直接复用上述 `/comments` 接口（回复调用 `POST /api/v1/tracks/{id}/comments` 或 `POST /api/v1/albums/{id}/comments` 传 `parent_id`）。
- `GET /api/v1/admin/reports?status=pending|resolved|dismissed|all&page=1&page_size=20`：举报列表（默认 `status=pending`），返回分页 `CommentReportItem`：
  ```json
  {
    "id": "uuid",
    "comment_id": "uuid",
    "reason": "垃圾广告/不友善内容",
    "status": "pending",
    "reporter": { "id": "uuid", "nickname": "举报人", "role": "user" },
    "comment": {
      "id": "uuid",
      "target_type": "track",
      "target_id": "uuid",
      "target_title": "曲名或专辑名",
      "parent_id": null,
      "content": "被举报评论正文",
      "user": { "id": "uuid", "nickname": "作者", "role": "user" },
      "created_at": "2026-12-18T00:00:00Z"
    },
    "created_at": "2026-12-18T00:00:00Z",
    "resolved_at": null,
    "resolved_by": null
  }
  ```
- `PATCH /api/v1/admin/reports/{report_id}`：`{ "status": "resolved" | "dismissed", "delete_comment": true | false }` → 处理举报（可选同步删除被举报评论，删评后 `comment_id` 与 `comment` 为 `null`），返回更新后的 `CommentReportItem`。

---

## 7.5 个人梯度分级与全站均分统计接口 `[M3]`

> **计分与归一化规则（前后端严格一致）**：
> - 每个用户拥有 1 份个人梯度表，可配置 `tier_count`（`3 <= tier_count <= 10`，默认 `5`），以及对应数量的层级定义 `tiers`（按排名从高到低排列：`rank = 1` 为最高层，对应原始分 `raw_score = tier_count`；`rank = tier_count` 为最底层，对应原始分 `raw_score = 1`）。
> - 每首已分级曲目的归一化标准分固定按 10 分制计算：
>   `normalized_score = round((raw_score / tier_count) * 10, 2)`
>   （例如 5 层顶档 `5/5 → 10.00`，5 层底档 `1/5 → 2.00`；10 层顶档 `10/10 → 10.00`，10 层第 6 档 `5/10 → 5.00`）。
> - 全站均分仅统计 `user.status == "active"` 且 `track.status == "published"` 的有效评分记录；单曲在单个用户的梯度表中最多出现一次（唯一约束 `(user_id, track_id)`）。

### 数据对象 `UserTierBoard`
```json
{
  "tier_count": 5,
  "tiers": [
    { "tier_index": 0, "label": "S", "color": "#F5B041", "raw_score": 5 },
    { "tier_index": 1, "label": "A", "color": "#7AA2F7", "raw_score": 4 },
    { "tier_index": 2, "label": "B", "color": "#4ADE80", "raw_score": 3 },
    { "tier_index": 3, "label": "C", "color": "#A78BFA", "raw_score": 2 },
    { "tier_index": 4, "label": "D", "color": "#9CA8C7", "raw_score": 1 }
  ],
  "entries": [
    {
      "track_id": "uuid",
      "tier_index": 0,
      "position": 0,
      "raw_score": 5,
      "normalized_score": 10.0,
      "updated_at": "2026-12-17T00:00:00Z"
    }
  ],
  "updated_at": "2026-12-17T00:00:00Z"
}
```

### 接口清单
- `GET /api/v1/tier-list/me`（需鉴权）：获取当前用户的个人梯度表（首次访问若未初始化，返回默认 5 层 `S/A/B/C/D` 空表结构）。
- `PUT /api/v1/tier-list/me`（需鉴权）：全量保存当前用户的个人梯度表配置与排位。
  - **请求体**：
    ```json
    {
      "tier_count": 5,
      "tiers": [
        { "tier_index": 0, "label": "S", "color": "#F5B041" }
      ],
      "entries": [
        { "track_id": "uuid", "tier_index": 0, "position": 0 }
      ]
    }
    ```
  - **后端校验**：`3 <= tier_count <= 10`，`len(tiers) == tier_count`，`entries` 中 `track_id` 必须无重复且均指向已上架曲目，`0 <= tier_index < tier_count`；服务端统一计算 `raw_score = tier_count - tier_index` 与 `normalized_score = round((raw_score / tier_count) * 10, 2)` 并事务落库。
  - **200 响应**：保存后的完整 `UserTierBoard`。
- `GET /api/v1/rankings/tracks`（需鉴权）：全站歌曲均分排行榜。
  - **查询参数**：`page=1`, `page_size=30`, `category`（可选：`original|cover|live|collab`）, `sort`（`score_desc` | `score_asc` | `count_desc`，默认 `score_desc`，同分按 `rating_count` 降序）, `min_ratings`（默认 `1`，传 `0` 可含未评分曲目）, `q`（按曲名/别名/原唱过滤）。
  - **200 响应**：分页结构 `{ items: TrackRankingItem[], total, page, page_size }`，每项为：
    ```json
    {
      "rank": 1,
      "track": "TrackSummary",
      "avg_score": 9.42,
      "rating_count": 18,
      "my_tier_label": "S",
      "my_raw_score": 5,
      "my_tier_count": 5,
      "my_normalized_score": 10.0
    }
    ```

---

## 8. 管理员曲库、专辑、邀请码与用户管理 `[M1]`

> 所有 `/api/v1/admin/*` 接口均强制校验 `current_user.role == "admin"`，否则返回 `403 ADMIN_REQUIRED`。

### 8.1 曲目管理
- `GET /api/v1/admin/tracks?page=1&page_size=30&status=draft|published|all&category=&q=`：全量曲目列表（含草稿）。
- `POST /api/v1/admin/tracks`：创建曲目元数据（支持附带 `aliases: [{ alias, lang }]`），返回 `201 TrackSummary`。
- `PATCH /api/v1/admin/tracks/{track_id}`：更新曲目全量元数据（含上架/下架 `status`、归属专辑、原唱、分类、备注等）。
- `DELETE /api/v1/admin/tracks/{track_id}`：删除曲目并清理服务器磁盘上的关联音频与专属封面文件 → `204`。
- `PUT /api/v1/admin/tracks/{track_id}/aliases`：`{ "aliases": [{ "alias": "...", "lang": "ja" | "romaji" | "zh" }] }`（全量替换该曲目别名）。
- `POST /api/v1/admin/tracks/{track_id}/audio`（`multipart/form-data`）：
  - 字段：`file`（`.m4a/.mp3/.opus/.ogg/.flac/.wav`，≤ 500MB，兼容长达 5 小时以上整场歌回 M4A 192kbps），可选 `duration_sec`。
  - 服务端落盘至 `/app/storage/audio/{track_id}.{ext}`，计算 `sha256`、`size_bytes`，记录 `audio_mime` 与时长，返回更新后 `TrackSummary`。
  - *部署侧要求*：`deploy/nginx.conf` 对应放宽 `client_max_body_size 520m` 与长文件上传超时（`client_body_timeout` / `proxy_read_timeout` / `proxy_send_timeout` ≥ `600s`），并在 `@upload_too_large` 413 响应中补齐 CORS 头（避免桌面端 WebView 将 413 误判为网络断连）。
- `POST /api/v1/admin/tracks/{track_id}/cover`（`multipart/form-data`）：上传单曲封面，自动生成缩略 WebP + 高清 JPG，返回更新后 `TrackSummary`。

### 8.2 专辑管理
- `GET /api/v1/admin/albums` / `POST /api/v1/admin/albums` / `PATCH /api/v1/admin/albums/{album_id}` / `DELETE /api/v1/admin/albums/{album_id}`。
  - **M3.2 歌回专辑发布时间联动规则**：当 `PATCH /api/v1/admin/albums/{album_id}` 更新了一张歌回专辑（`album.release_type == "live"`）的 `release_date`（即请求体显式传入 `release_date`）时，后端在同一事务内自动将该专辑下所有歌回切片曲目（`track.album_id == album.id` 且 `track.release_type == "stream_cut"` 或 `track.category == "live"`）的 `release_date` 同步更新为该值；普通专辑（`album` / `ep` / `single` / `cover`）及非歌回单曲保持完全独立，绝不联动修改。
- `POST /api/v1/admin/albums/{album_id}/cover`（`multipart/form-data`）：上传并生成专辑缩略/高清封面。

### 8.3 邀请码与用户治理
- `GET /api/v1/admin/invites`：查看所有邀请码（含已用次数 `used_count` / `max_uses` / `expires_at` / `is_active`）。
- `POST /api/v1/admin/invites`：`{ "count": 5, "max_uses": 1, "expires_in_days": 30, "note": "朋友内测" }` → 返回新生成邀请码列表。
- `DELETE /api/v1/admin/invites/{invite_id}`：禁用/撤销邀请码 → `204`。
- `GET /api/v1/admin/users?page=1&q=`：查看注册用户列表。
- `PATCH /api/v1/admin/users/{user_id}/status`：`{ "status": "active" | "banned" }`（禁止封禁自己；封禁后立即在 Redis 中作废该用户 Refresh Token）。
- `GET /api/v1/admin/system/stats`：返回曲目总数（草稿/已上架）、专辑数、用户数、音频与图片总磁盘占用（字节），并附带 M3 治理统计字段：`comment_count`、`pending_report_count`、`rated_track_count`、`total_rating_entries`、`active_rater_count`。

### 8.4 发信邮箱（SMTP）配置与测试发信 `[M5.2]`
> 单例配置表 `smtp_config`（`id = 1`，Alembic 迁移 `0007`）；SMTP 授权码使用 `Fernet`（密钥基于 `SHA-256(JWT_SECRET + ":smtp-config-v1")` 派生，零 `.env` 变更）加密落盘，**绝不向前端回显明文或密文**。默认兼容 163 邮箱 SSL 465 端口（规避阿里云 25 端口封禁），`From` 头默认使用 `username` 规避 163 `553` 退信。
- `GET /api/v1/admin/config/smtp`：返回当前发信配置（不含密码）：
  ```json
  {
    "enabled": false,
    "host": "smtp.163.com",
    "port": 465,
    "security": "ssl",
    "username": "xxx@163.com",
    "has_password": true,
    "from_name": "Honey & Starlight",
    "from_email": "xxx@163.com",
    "is_ready": true,
    "updated_at": "2026-12-29T16:00:00Z"
  }
  ```
- `PUT /api/v1/admin/config/smtp`：更新 SMTP 配置；请求体支持 `{ "enabled", "host", "port", "security": "ssl" | "starttls" | "none", "username", "password", "clear_password", "from_name", "from_email" }`。
  - 若 `password` 未传/为空且 `clear_password` 不为 `true`，保留已有加密授权码；
  - 若 `clear_password == true`，清空已存授权码并自动将 `enabled` 置为 `false`；
  - 若请求将 `enabled` 设为 `true` 但 `host` / `username` / 授权码任一缺失，返回 `400 VALIDATION_ERROR`。
- `POST /api/v1/admin/config/smtp/test`：请求体 `{ "to_email": "target@example.com" }`，使用当前已保存 SMTP 配置发送测试邮件。
  - 配置不完整返回 `400 VALIDATION_ERROR`；发信成功返回 `200 { "ok": true, "message": "测试邮件已发送至 target@example.com" }`；发信失败返回 `502 EMAIL_SEND_FAILED` 并附可读诊断信息（不含授权码）。

---

## 9. M4 用户端本地曲库、混合歌单与一键工具依赖契约（纯本机，不污染云端）`[M4]`

> **架构红线（方案 A：纯本机叠层）**：M4 用户端本地音频、本地曲目元数据、本地歌词与歌单本地叠层**全部仅存在用户本机**，无需改动云端 PostgreSQL 的 `tracks` / `lyrics` / `playlists` 表结构，后端在 M4 仅需新增 `GET /api/v1/lyrics/search` 只读代理与限流。

### 9.1 统一可播放轨道模型（前端共享层，直接扩展 `TrackSummary`）
- 云端轨道：`source` 为 `"cloud"`（或省略），直接沿用原云端 UUID 作为 `id`（不加前缀），走现有签名流式播放与三级缓存链路。
- 本机轨道：本机持久化记录 `LocalTrackRecord` 包含 `id`（`loc_<ms>_<seq>` / `cut_<ms>_<seq>`）、`title`、`artist`、`album_title`、`original_artist`、`duration_sec`、`audio_path`、`cover_path`、`file_size_bytes`、`has_lyrics`、`source_url`、`created_at`；通过 `localTrackToTrackSummary()` 适配为 `TrackSummary` 时，`source = "local"`、`id = "local:<id>"`、附带 `local_audio_path` 与 `local_cover_path`，经 Tauri `asset://` 协议直接播放，不触发云端播放上报或云端缓存逻辑。

### 9.2 本机持久化与三目录自定义配置（绿色单文件 `.exe` 免安装开箱可用）
- `storage_paths.json`（存于 `%LOCALAPPDATA%\com.honeystarlight.player\`）：记录可由用户在「设置」中查看与自定义的三大目录，更改后 Rust 动态调用 `asset_protocol_scope().allow_directory(..., true)` 放行任意盘符音频/封面播放：
  1. `local_library_dir`（默认 `%LOCALAPPDATA%\com.honeystarlight.player\local_library`）：存放拷贝入库的 `audio/<local_id>.<ext>`、`covers/<local_id>.<ext>`、`local_library.json`、`local_lyrics/<local_id>.json`、`hybrid_playlists.json`（含云端歌单本机叠层、纯本机歌单与本机收藏）；
  2. `tools_dir`（默认 `%LOCALAPPDATA%\Honey & Starlight\tools`，用户端与管理员端共享）：存放一键下载的 `yt-dlp.exe`、`ffmpeg.exe`、`ffprobe.exe`、`deno.exe`；
  3. `audio_cache_dir`（默认 `%LOCALAPPDATA%\com.honeystarlight.player\audio_cache`）：存放云端自动/手动缓存的音频文件。
- `local_lyrics/<local_id>.json`：与云端 `LyricLine[]` + `offset_ms` + `source` 完全同构，直接复用同一套歌词编辑器与全屏滚动歌词渲染器（**仅面向本机曲库歌曲**，不覆盖云端歌曲歌词）。
- `hybrid_playlists.json`：按 `playlist_id` 记录用户加入云端歌单的 `local:<local_id>` 叠层条目，并支持独立存储纯本机歌单与本机收藏集合 `favorite_local_ids`。

### 9.3 零 Python 依赖一键工具管理器（Tauri Rust 层，用户端 & 管理员端双端共享）
- 默认共享目录：`%LOCALAPPDATA%\Honey & Starlight\tools\`（用户端设置中可自定义）；
- 检测与下载清单（全部为 Windows 绿色独立单文件，**零 Python 依赖**）：
  1. `yt-dlp.exe`（GitHub Releases 官方 PyInstaller 单文件版）；
  2. `ffmpeg.exe` + `ffprobe.exe`（GitHub `FFmpeg-Builds` 官方静态构建 `ffmpeg-master-latest-win64-gpl.zip` 解压提取，与 `yt-dlp`/`deno` 共用可选 GitHub 镜像加速前缀）；
  3. **JS 运行时防踩坑（避开 M1 YouTube EJS 失败问题）**：先检测系统 PATH 或工具目录是否已有 `node.exe` / `deno.exe`；若两者皆无，自动下载独立单文件 `deno.exe` 并在执行 `yt-dlp` 时显式注入 `--js-runtimes deno:<path>`（或 `node:<path>`）。
- 下载能力：在 Rust 后台异步线程执行，支持**代理地址**（默认留空跟随系统/直连）、**GitHub 下载加速镜像前缀**（**M5 起用户端默认预填 `https://gh-proxy.com/`**，支持自定义修改、一键恢复默认与清空走直连；**管理员端保持默认留空**）、实时汇报下载阶段与百分比进度，并保留手动覆盖路径作为离线兜底。
- 用户端本地在线采集包含 `local_crawl_single_track`（M4.1 单曲链接获取）与 `local_slice_stream`（歌回批量切片）两个纯本机 Rust 命令，均提供音质切换参数 `quality_mode: "m4a_192k" | "original"`（标准 192k M4A / 保留原音质），切片模式另支持 `auto_create_playlist: bool`；全程仅落盘本机曲库，**零后端接口变更**。

---

## 10. M5 客户端专属能力契约（纯本机 / 零新增云端表）`[M5]`

> **架构边界**：除第 5 节的后端 `0006` 轻量歌词约束放开外，M5 的梯度长图导出、Windows 穿透桌面悬浮歌词、用户端默认镜像及 BYOK AI 歌回转写均在**客户端本地**完成；所有外部 AI API Key 严格仅存于本机存储，绝不上传至阿里云后端。

### 10.1 梯度表分享长图导出（用户端）
- 离屏 Canvas 2D 渲染规范：**固定画布宽度 `2000px`，最小画布高度 `1200px`，曲目溢出时向下自动延展高度（自适应长图）**；
- 输出格式：`image/png`，支持 Tauri 原生保存文件对话框写入磁盘（`save_binary_file`）与一键写入系统剪贴板。

### 10.2 Windows 透明置顶点击穿透桌面悬浮歌词（用户端）
- Tauri v2 独立副窗口：`label = "desktop-lyrics"`，透明无边框（`transparent: true, decorations: false, alwaysOnTop: true, skipTaskbar: true`）；
- 状态同步：主窗口播放状态、当前曲目、实时播放时间戳与解析后的三轨歌词通过 Tauri 事件/状态桥实时同步至 `desktop-lyrics` 窗口（支持云端曲目与 `local:` 本机曲目）；副窗口播控按钮反向触发主窗口动作；
- 点击穿透与防锁死：调用 `window.set_ignore_cursor_events(locked)`；全局快捷键默认注册 **`Ctrl + Alt + L`** 切换锁定状态，并与系统托盘右键菜单、主窗口按钮/设置页三路状态强一致；
- 默认展示配置：`display_mode = "text_translation"`（双行：日语原文 + 中文译文），支持切换 `text_only` / `text_translation` / `text_romaji` / `all_three`，并持久化字号、透明度与窗口坐标。

### 10.3 BYOK AI 歌回三轨纯文本生成与区间重锚定（管理员端 + 用户端共用）
- **本机配置存储**：AI Provider 配置文件独立落盘本机（不提交云端、不进入日志）：
  - `mode`: `"multimodal_single"`（原生音频直出，如 Gemini 2.5 Flash / Qwen-Omni）| `"asr_plus_llm"`（两步串联，如 `GLM-ASR-2512` / Whisper 兼容 + `GLM-5.3-Flash` / OpenAI 兼容）；
  - 每通道配置 `base_url`、`api_key`、`model`、`proxy_url`（可选）与可自定义的 `skill_prompt`（内置 HACHI 歌回默认模板）；
- **Rust 原生直连请求**：由 Tauri Rust 命令读取本地音频文件（或管理员端按短期签名票据下载至临时缓存的云端音频）并发起外部 HTTPS 请求，规避 WebView CORS 限制并支持大音频分片/提示；
- **输出数据结构（与网易云三轨完全对齐，不含时间轴）**：
  - AI 仅返回有序行数组 `[{ "text": "...", "translation": "...", "romaji": "..." }]`（包含实际演唱歌词、`[笑场]` 标注与唱歌中途口播，按时间顺序排列），导入歌词编辑器时默认赋 `time_ms = 0`（或保留草稿态）交由人工打点；
- **Tap-to-Sync 与区间重锚定算法**：
  - 空格打点写入当前音频播放毫秒数并递增选中行；`Backspace` 回退至上一行并将音频倒带 `1500ms`；
  - 区间重锚定选定行区间 `[start_idx, end_idx]`：
    1. **平移模式**：给定 `new_start_ms`，计算 `delta = new_start_ms - lines[start_idx].time_ms`，将区间内每行平移 `max(0, time_ms + delta)`；
    2. **双锚点线性重排模式**：给定 `new_start_ms` 与 `new_end_ms`（`new_end_ms > new_start_ms`），若区间原跨度 `old_span > 0` 则按原比例线性映射 `new_start_ms + (t - old_start) / old_span * (new_end_ms - new_start_ms)`，若原时间戳均为 0 则在区间内均匀分布。
