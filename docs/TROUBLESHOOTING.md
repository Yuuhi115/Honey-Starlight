# Honey & Starlight — 问题排查与历史 Bug 档案（TROUBLESHOOTING）

本文档持续记录项目从 M1 至后续版本在真机联调、打包、部署与日常使用中遇到的**真实报错、根本原因、修复方案与防复发规范**，便于后续开发与诊断快速查阅。

> **维护约定**：后续每解决一个有诊断价值的 Bug 或环境报错，均按「现象 → 根因 → 修复/绕行 → 关联提交与文件」格式追加至此文档，并在 `docs/SESSION_STATE.md` 保持入口索引。

---

## BUG-006（M3.1 / 2026-12-19）：`yt-dlp` 采集报 `WARNING: No title found` 中断且真实 `ERROR:` 被吞

- **影响范围**：管理员端 `Honey & Starlight Studio`（单曲采集、歌回批量切片）
- **错误现象**：
  ```text
  错误: yt-dlp 下载失败: WARNING: [youtube] No title found in player responses; falling back to title from initial data. Other metadata may also be missing
  ```
  下载在 2～3 秒内中断，但日志只出现了一条无害的 `WARNING`，看不到具体失败原因。
- **根本原因（双因素叠加）**：
  1. **外部真实失败原因**：YouTube 对当前代理出口 IP 触发了临时校验，第 2 行真实报错为：
     `ERROR: [youtube] <id>: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.`
  2. **日志截断代码 Bug**：M3 重构后台进度条时，`frontend/apps/admin/src-tauri/src/crawler.rs` 使用了 `BufReader::lines().map_while(Result::ok)` 读取 `yt-dlp` / `ffmpeg` 的管道输出。Windows 控制台默认 GBK/CP936 编码下，报错文本里的全角弯引号 `’`（或中日文标题字符）属于非法 UTF-8 字节，导致 `lines()` 返回 `Err(InvalidData)`，`.map_while(Result::ok)` **立即提前终止读取并丢弃后续所有 stderr 行**，把真正的 `ERROR:` 吞掉了。
- **修复与解决方案**：
  - **代码修复**（commit `280e462`，`frontend/apps/admin/src-tauri/src/crawler.rs`）：
    1. 改用 `BufRead::read_until(b'\n', &mut raw)` + `String::from_utf8_lossy(&raw)` 逐行容错读取 `stdout` 与 `stderr`，彻底杜绝非 UTF-8 字节截断日志；
    2. 给 `yt-dlp` 子进程强制注入环境变量 `PYTHONIOENCODING=utf-8` 与 `PYTHONUTF8=1`；
    3. 失败时优先提取所有 `ERROR:` 行输出，并在命中 `sign in to confirm` / `not a bot` 时追加中文排查提示。
  - **运维/使用侧解决**：切换代理软件的干净出口节点（香港/日本/新加坡/台湾等），或在管理员端「采集与切片」顶部环境栏填入浏览器扩展（如 *Get cookies.txt LOCALLY*）导出的 `cookies.txt` 路径。
- **防复发规范**：在 Windows Tauri Rust 代码中读取任何外部 CLI 进程输出时，**禁止使用 `BufRead::lines().map_while(Result::ok)`**，必须使用字节读取 + `from_utf8_lossy`。

---

## BUG-005（M3.1 / 2026-12-19）：Windows 桌面端梯度排行鼠标拖拽无反应

- **影响范围**：用户端 `Honey & Starlight`（梯度排行 → 我的梯度表）
- **错误现象**：前端组件已写 HTML5 `draggable` / `onDragStart` / `onDrop`，但在打包后的 Windows 桌面端里鼠标完全拖不动歌曲卡片，只能用下拉框选择分级。
- **根本原因**：Tauri v2 窗口在 Windows WebView2 上**默认开启 `dragDropEnabled: true`**（原生操作系统文件拖放拦截），会直接劫持并吞掉页面内的 HTML5 拖拽事件。
- **修复方案**（commit `322126c`）：
  - 在 `frontend/apps/player/src-tauri/tauri.conf.json` 主窗口显式配置 `"dragDropEnabled": false`；
  - 在 `MyTierBoardTab.tsx` 中补齐 `cursor-grab`、`select-none`、`onDragEnd` 清理及封面 `<img>` `draggable={false}` 防止图片拖拽残影干扰。

---

## BUG-004（M3 / 2026-12-18）：`yt-dlp` / `ffmpeg` 采集转码时管理员端整窗卡死无响应

- **影响范围**：管理员端 `Honey & Starlight Studio`
- **错误现象**：点击单曲采集或歌回切片后，整个窗口卡死假死直到命令行执行完毕。
- **根本原因**：Tauri 同步命令 `#[tauri::command] fn` 默认运行在 Windows 主 UI 线程上，直接调用阻塞的 `cmd.output()` 会冻结整个 WebView 渲染循环。
- **修复方案**（commit `9bd57ae`）：
  - 将所有阻塞型外部命令重构为 `async fn` + `tauri::async_runtime::spawn_blocking`，并附加 Windows `CREATE_NO_WINDOW (0x08000000)` 防止弹出黑框；
  - 新增 `CrawlerProgressState` 共享进度状态与四阶段实时进度条面板。

---

## BUG-003（M2.2 / 2026-12-18）：1.5 小时歌回直播上传阿里云 59 秒后报「无法连接到服务器」

- **影响范围**：管理员端大音频上传 + 阿里云 Nginx / FastAPI 后端
- **错误现象**：1.5 小时歌回转码 M4A 192kbps（约 130 MB）在上传至云端 59 秒时报错 `无法连接到服务器`，且在曲库留下了没有音频的孤儿记录。
- **根本原因**：
  1. 后端原音频大小上限 `AUDIO_LIMIT = 100 MiB`，Nginx `client_max_body_size 120m`；
  2. Nginx `@upload_too_large` 返回 `413` 时缺少 CORS 响应头，且 `proxy_request_buffering off` 提前断开连接，WebView2 `fetch()` 抛出 `TypeError: Failed to fetch`，被前端映射为通用网络断连提示；
  3. 上传前 Rust `read_local_file_bytes` 返回 `Vec<u8>` 经 JSON 数组序列化导致大文件 IPC 停顿约 11 秒；
  4. 先建曲目记录再传音频，上传失败未回滚删除。
- **修复方案**（commit `ae01271`）：
  - 后端上限升至 `500 MiB`，新增 `AudioFormParser` 直接流式落盘至媒体卷 `.staging/`（不占 `/tmp`、不撑爆 384m 内存限额）；
  - `deploy/nginx.conf` 放宽至 `520m` / `600s` 超时，并给 `413` 响应补齐 CORS 头；
  - 管理员端 Rust 改用 `tauri::ipc::Response` 二进制传输，且上传失败自动 `DELETE` 清理孤儿曲目记录。

---

## BUG-002（M2.1 / 2026-12-18）：全屏沉浸页播到最后几句歌词时背景连同收起按钮一起上抬

- **影响范围**：用户端 `Honey & Starlight`（全屏沉浸播放页）
- **错误现象**：歌词滚动到末尾几句时，触发外层视口滚动，把顶部「收起沉浸播放」按钮和背景一起顶出屏幕。
- **根本原因**：调用 `element.scrollIntoView()` 会连锁滚动外层祖先容器。
- **修复方案**（commit `cbec061`）：改为手动计算歌词滚动容器内部的 `container.scrollTop` 并锁定外层 `overflow-hidden`，彻底隔离滚动传播。

---

## BUG-001（M1 / 2026-12-17）：`yt-dlp` 下载 YouTube 缺少 JS 运行时 / 未找到 `ffmpeg`

- **影响范围**：管理员端本地采集（以及 M4 用户端采集规划）
- **错误现象**：新版 `yt-dlp` 解析 YouTube JS 签名挑战（EJS / n-sig）失败或合并音视频时找不到 `ffmpeg`。
- **修复与防踩坑规范**（commit `522b801`，延续至 M4 规划）：
  - 管理员端显式传入 `--js-runtimes node` 与 `--ffmpeg-location <ffmpeg_path>`；
  - **M4 面向普通用户规划**：`yt-dlp.exe` 与 `ffmpeg.exe` 均无需 Python，但必须在「一键依赖检测安装器」中同步检测 `node` / `deno`，若本机无 `node` 则自动下载单文件独立 `deno.exe` 并显式注入 `--js-runtimes`，避免普通用户重踩 M1 坑。

---

## 新增记录模板（后续报错按此格式追加）

```markdown
## BUG-XXX（阶段 / YYYY-MM-DD）：简明标题

- **影响范围**：用户端 / 管理员端 / 后端 / 部署
- **错误现象**：贴出关键日志或界面表现
- **根本原因**：定位到的根因
- **修复方案**：关联 commit、改动文件与验证结果
- **防复发规范**：后续开发需遵守的约束
```
