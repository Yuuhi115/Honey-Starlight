# Honey & Starlight 云端部署与本地联调

## 2 核 2 GB 服务器

在 Linux 服务器安装 Docker Engine 和 Compose v2。以下命令从仓库根目录运行。

~~~sh
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
openssl rand -hex 32
openssl rand -hex 32
openssl rand -hex 24
~~~

将前两次生成的密钥分别填入 `JWT_SECRET`、`MEDIA_SECRET`，第三次用于 `POSTGRES_PASSWORD`。将数据库密码写入 `DATABASE_URL=postgresql+psycopg://honey:<password>@postgres:5432/honey`。若密码含 URL 保留字符，请在连接串中对密码进行百分号编码。填写初始管理员邮箱、密码和昵称，核对 Nginx 的 `HTTP_BIND` 与 `HTTP_PORT`。

~~~sh
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d --build
docker compose --env-file deploy/.env -f deploy/docker-compose.yml ps
curl -fsS http://127.0.0.1:8000/api/v1/health
docker stats --no-stream
~~~

API 容器启动时执行 `alembic upgrade head`，然后按邮箱幂等引导管理员账号。可在首次登录后从部署配置移除引导邮箱和密码，更新现有密码请使用改密接口。数据库、Redis 和 API 仅在 Compose 网络内监听。按契约提供 HTTP 直连，在私有网络或受信任的 IP 范围开放 Nginx 端口。需要跨公网使用时可绑定内网并接入 HTTPS 反向代理，避免凭据经过明文网络。

PostgreSQL、Redis、API 和 Nginx 的内存上限分别为 384、96、384 和 64 MiB，默认 1 个 API worker。用 `docker stats` 检查目标机器上的空闲和上传峰值，PRD 的空闲目标为 900 MB。Redis 使用 64 MiB `allkeys-lru`，被淘汰的会话需要重新登录。API 与 Nginx 的访问日志默认关闭，减少 URL 中的媒体票据进入日志的机会。Nginx 默认代理地址为 `172.29.217.10`。若代理网段冲突，或现有 `.env` 仍配置旧地址，请更新 `NGINX_PRIVATE_IP` 与该地址所属的 `PROXY_SUBNET`。

### 2 GB Swap

先用 `swapon --show` 检查现有交换区。以下命令适用于没有现成 `/swapfile` 且支持交换文件的 Linux 文件系统。

~~~sh
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
swapon --show
~~~

确认启用后，将 `/swapfile none swap sw 0 0` 加入 `/etc/fstab` 一次。

### 备份和恢复

在 Linux shell 中执行。备份窗口暂停 Nginx/API，确保数据库记录与磁盘媒体来自同一状态。备份包含 PostgreSQL 自定义格式转储，以及 `audio`、`covers`、`images`、`theme` 的归档。另行安全保管部署配置和签名密钥。

~~~sh
compose() { docker compose --env-file deploy/.env -f deploy/docker-compose.yml "$@"; }
umask 077
mkdir -p backups
stamp=$(date -u +%Y%m%dT%H%M%SZ)
compose stop nginx api
compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "backups/$stamp.pg"
compose run --rm --no-deps -T --entrypoint tar api -C /app/storage -czf - audio covers images theme > "backups/$stamp.media.tgz"
compose up -d
~~~

先在隔离环境建立并启动 PostgreSQL，初始化 API 所用的媒体卷，然后确认 API 与 Nginx 已停止。使用同一时间戳的文件恢复到专用数据库和空媒体卷。

~~~sh
compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error --single-transaction --clean --if-exists --no-owner' < "backups/$stamp.pg"
compose run --rm --no-deps -T --entrypoint tar api -C /app/storage -xzf - < "backups/$stamp.media.tgz"
compose up -d
~~~

Redis 卷保存会话和限流状态。灾备恢复可使用空 Redis 卷，恢复后用户重新登录。应用服务启动会把恢复的数据库迁移到镜像包含的版本。

## Windows 本地 FastAPI

从仓库根目录启动 PowerShell，创建环境并安装依赖。

~~~powershell
Set-Location backend
& D:/anaconda/python.exe -m venv .venv
& ./.venv/Scripts/python.exe -m pip install -r requirements-dev.txt
$env:ENVIRONMENT = 'development'
$env:DATABASE_URL = 'sqlite:///./dev.db'
$env:REDIS_BACKEND = 'memory'
$env:JWT_SECRET = & ./.venv/Scripts/python.exe -c 'import secrets; print(secrets.token_hex(32))'
$env:MEDIA_SECRET = & ./.venv/Scripts/python.exe -c 'import secrets; print(secrets.token_hex(32))'
$env:BOOTSTRAP_ADMIN_EMAIL = 'admin@example.com'
$env:BOOTSTRAP_ADMIN_PASSWORD = Read-Host '输入本地管理员密码' -MaskInput
$env:BOOTSTRAP_ADMIN_NICKNAME = 'Studio'
& ./.venv/Scripts/python.exe -m alembic upgrade head
& ./.venv/Scripts/python.exe -m uvicorn app.main:create_app --factory --reload --host 127.0.0.1 --port 8000 --no-access-log
~~~

`Read-Host -MaskInput` 适用于 PowerShell 7。Windows PowerShell 5.1 可用 `$env:BOOTSTRAP_ADMIN_PASSWORD = Read-Host '输入本地管理员密码'`。联调 URL 为 `http://127.0.0.1:8000`，开发模式的 Swagger UI 在 `/docs`。内存会话用于单进程联调，应用重载后要重新登录。运行 `& ./.venv/Scripts/python.exe -m pytest -q` 可验证独立测试库和会话存储。

## 前端响应约定

- 封面 URL 为相对路径，追加 `?ticket=<media_ticket>`。播放接口返回包含票据的相对 `stream_url`。登录和 Refresh 会签发新的封面票据。
- 只在曲目已有音频且上架后签发播放票据。拖动进度和分片下载可用单段 `Range`，支持闭合区间、开放尾部和后缀范围。越界返回 416，`Content-Range` 为 `bytes */<size>`。
- 歌单详情在歌单字段旁返回按位置排序的 `tracks`。批量添加曲目返回同一结构。专辑详情使用契约中的 `{album, tracks, comment_count}`。
- 歌单列表、最近播放和邀请码批量生成/列表以 `{items: [...]}` 返回。最近播放的条目在 `TrackSummary` 之外包含 `played_at`。管理端用户列表和收藏采用标准分页。系统统计字段为 `track_count`、`draft_track_count`、`published_track_count`、`album_count`、`user_count`、`audio_bytes` 和 `image_bytes`。M3 新增的治理统计字段为 `comment_count`、`pending_report_count`、`rated_track_count`、`total_rating_entries` 和 `active_rater_count`。
- 音频和图片上传限制分别为 500 MiB 和 10 MiB。Nginx 请求体上限为 520 MiB，上传和代理读写超时均为 600 秒。音频分块写入媒体卷的 `.staging/`，校验完成后在同一卷内重命名。每个并发上传需预留一份新文件的磁盘空间，替换时旧文件会保留到提交成功。若提交 `duration_sec`，服务端保存该值，否则从文件读取时长并取整秒。封面缩略图最长边 320 px，高清图最长边 1600 px。上传替换后刷新媒体地址、SHA256 和本地缓存索引。
