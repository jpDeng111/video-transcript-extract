# 视频转写问答 Web 应用

本项目支持本机使用和多用户服务器两种模式：输入视频链接（B 站、YouTube、抖音等），优先下载音频，调用阿里云百炼 `qwen-audio-3.1-asr-flash` 将口播转成文字，并支持基于生成文稿继续提问。


## 把这台 Mac 作为多用户服务器

服务模式需要 Node.js 22.13 或更高版本，以及现有的 `yt-dlp`、`ffmpeg`、`ffprobe`。`npm start` 继续运行个人本机版；`npm run server` 运行多用户版，默认监听 `http://127.0.0.1:3081`。普通本机版拒绝对外监听。

### 首次启动与账号

1. 执行 `npm install`，确认 `.env` 内的 ASR 和问答模型配置可用。多用户版会复用这些服务端配置，费用由站点所有者承担。
2. 执行 `cp .env.server.example .env.server`，按需要修改端口和额度，然后执行 `npm run server`。
3. 浏览器打开 `http://127.0.0.1:3081/login`。读取 `server-data/data/server/owner-setup-token.txt` 的初始化码，创建管理员账号；初始化码使用后自动删除。通过公网抢先注册不能成为管理员。
4. 管理员创建后，其他用户可用邮箱、昵称和至少 10 位的密码注册。邮箱作为登录名，目前没有邮件验证或邮件找回功能。
5. 登录后，每个人只能看到自己的任务、文稿、问答与译文。使用同一视频链接也会分别建立私人工作区；知道他人的任务 ID 或视频链接不能读取或停止他人的任务。

管理员可在工作台上方展开“站点管理”，查看用户数、队列、磁盘和依赖状态，暂停/开放注册，停用/启用普通用户。停用会撤销该用户会话并停止其后台任务。所有用户均可修改密码、退出登录；修改密码会撤销所有设备的登录状态。会话保存 7 天，重启服务后仍有效。

用户忘记密码时，在服务器终端执行 `npm run accounts -- reset-password 用户邮箱`，生成临时密码并撤销旧会话。请私下交给该用户，再让其登录后修改。此命令不接收明文密码参数，避免密码留在命令历史中。

### 后台常驻

```bash
npm run service:install
npm run service:status
```

安装脚本在当前用户的 `~/Library/LaunchAgents/` 注册独立服务，随该用户登录启动，异常退出自动重启，并用 `caffeinate -i` 阻止空闲睡眠。它使用独立的 `server-data/` 数据目录，保留个人版已有 `jobs/` 和 `data/task-queue.json`。配置变化后再次执行 `npm run service:install` 重新载入。

关闭浏览器或终端不影响处理；服务重启后，队列自动从已保存分段恢复。电脑关机、网络断开、系统强制睡眠或笔记本合盖时，外部用户仍会无法访问；用户退出 macOS 登录也会停止该 LaunchAgent。此配置不是无需用户登录的系统 LaunchDaemon。

- `npm run service:stop`：停止后台服务。
- `npm run service:uninstall`：卸载自启动，保留数据。
- `npm run service:prepare`：仅生成可检查的 plist 和本机配置，不注册服务。
- 日志：`server-data/logs/server.log`、`server-data/logs/server-error.log`。
- 健康检查：`GET /healthz`（进程存活，不代表模型提供商可用）。

### 让其他用户访问

**同一局域网**：将 `.env.server` 的 `HOST` 改为 `0.0.0.0`，重启服务，访问 `http://这台Mac的局域网IP:3081`。HTTP 仅适用于可信网络内测试；实际账号密码应通过 HTTPS 传输。

**互联网**：需要一个实际可访问的域名及 HTTPS 入口。保持 `HOST=127.0.0.1`，将 `.env.server` 的 `PUBLIC_URL` 设置为浏览器使用的完整 HTTPS 根地址，例如 `https://video.example.com`，并在本机反向代理后设置 `TRUST_PROXY=1`。域名必须与浏览器访问地址完全匹配。配置后 Cookie 自动增加 `Secure`；此时应通过 HTTPS 地址登录，直接 HTTP 地址无法保留安全会话。

可使用 `deploy/Caddyfile.example` 配置 Caddy 反向代理至 `127.0.0.1:3081`。域名 DNS、公网入口和路由器端口转发需要实际网络条件支持。没有公网入站连接时，可使用提供 HTTPS 的隧道，将该域名转发至本机服务，再设置相同的 `PUBLIC_URL`。不要直接把个人本机版端口暴露到公网。

Caddy 的证书申请、续期和反向代理配置见 [自动 HTTPS](https://caddyserver.com/docs/automatic-https) 和 [reverse_proxy 文档](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)。macOS 常驻机制见 [Apple launchd 文档](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html)。

### 网页与 Mac 共用转写积分

网页版和独立安装的 Mac 版都连接同一个多用户站点。在 Mac 的「打开云端工作区」中填入网页版根地址，用相同账号登录。此窗口使用单独的登录会话，按站点保存，退出登录可清除当前会话。默认的 `http://127.0.0.1:3081` 只连接本机多用户服务，其他人的电脑需要填你的 HTTPS 站点。个人工作区仍使用本机密钥和文件，不上传历史文稿，也不消耗云端积分。

- `PAYPAL_MODE=off` 是默认值，只显示套餐预览，按原有每日上限使用。切换为 `sandbox` 或 `live` 后，多用户站点的所有账号（含管理员）新转写均需要积分。测试与正式余额按环境和商户分开，切换环境请使用不同的数据目录，以免混用文稿缓存和任务。
- 当前套餐由 `lib/paypal.js` 固定为 4.99 美元买 300 积分，长期有效。1 积分等于 60 秒。按服务端检测的音频总时长向上取整到秒，识别前预留，生成非空文稿后结算。转写失败、中途取消或无语音会释放预留。已完成文稿重复打开不扣费，整理或翻译失败不撤销已经完成的转写。每日任务数、AI 请求等限额仍生效。
- 两端连接的是同一套账号、队列和 SQLite 账本。余额在切回窗口或刷新时同步，前台每 30 秒自动刷新。每个数据目录只运行一个队列服务器，备份需包含账号数据库和任务文件。

#### 配置 PayPal

1. 先用单独的测试站点，设置 `PUBLIC_URL=https://你的站点`。按 [PayPal 开发者指南](https://developer.paypal.com/api/get-started/) 创建 Sandbox 商家应用。仅在服务器私有的 `.env.server` 中设置 `PAYPAL_MODE=sandbox`，填入 `.env.server.example` 列出的沙盒 Client ID、Client Secret、收款商户 Merchant ID 和下一步的 Webhook ID。不要把密钥放进安装包、网页或代码仓库。
2. 在对应应用的 [Webhook 设置](https://developer.paypal.com/api/rest/webhooks/rest/) 注册公网 HTTPS 地址 `https://你的站点/api/webhooks/paypal`，允许外部 POST，通过代理保留 PayPal 请求头和原始正文。订阅 [订单与收款事件](https://developer.paypal.com/api/rest/webhooks/event-names/) 中的 `CHECKOUT.ORDER.APPROVED`、`PAYMENT.CAPTURE.COMPLETED`、`PAYMENT.CAPTURE.DECLINED`（如果显示为 `DENIED` 也支持）、`PAYMENT.CAPTURE.REFUNDED`、`PAYMENT.CAPTURE.REVERSED`。
3. 重启服务。使用不同于收款商家的沙盒买家在「转写积分」下购买。Mac 会在系统浏览器打开 PayPal。支付后返回原工作区查询订单。服务器会向 PayPal 验证通知、核对商户、订单、金额和实际收款状态。仅收到跳转或买家批准不会直接发积分。使用真实沙盒交易测试回调，Webhook 模拟器不支持本项目使用的回传验签方式。
4. 验证两端到账与扣费、重复回调、取消和全额退款。全额退款和撤销收回该订单未使用的积分，部分退款冻结该订单的剩余额度，需人工核对。退款操作在 PayPal 商家端完成。已用积分不会从其他套餐追回。
5. 正式上线前确认定价、退款处理和商家收款资格。单独配置正式应用及 Webhook，填入四个 `PAYPAL_LIVE_*` 变量，将正式站点改为 `PAYPAL_MODE=live` 后重启。密钥不全或缺少 HTTPS 时会拒绝启动。停用计费后不会处理付款通知，应先处理在途订单并在恢复后核对 PayPal 交易记录。

### 处理能力与额度

所有用户共用一个 FIFO 转写队列，一次处理一个视频，视频内部继续使用 ASR 分段并发。关闭网页不会取消任务；多用户版仅允许通过队列提交，不能借旧流式接口绕过队列。翻译全站最多 2 个并发，主动问答/主题整理/翻译请求合计最多 4 个。

`.env.server` 默认设置：

| 配置 | 默认值 | 用途 |
| --- | --- | --- |
| `MAX_USERS` | 100 | 注册账号上限，包含已停用账号 |
| `DAILY_TASK_LIMIT` | 20 | 每用户每日接收的视频任务数，重试也计入 |
| `PENDING_TASK_LIMIT` | 10 | 每用户同时等待或处理的任务上限 |
| `DAILY_AI_LIMIT` | 100 | 每用户每日主动问答/整理/翻译请求数，失败请求也计入 |
| `PLAYLIST_LIMIT` | 20 | 单次允许解析的合集条目上限 |
| `MAX_VIDEO_SECONDS` | 7200 | 单个视频最大时长，默认 2 小时 |

日额度在 UTC 零点（北京时间早上 8 点）重置。自动主题整理包含在视频任务中。配额是请求与任务数限制，不是模型费用账单；重新提交已完成视频仍计为新任务。同一待处理链接重复添加会去重。合集同时受单次条目数、每日额度和待处理数量约束。磁盘空闲不足 2GB 时暂停接收新任务；单个媒体文件下载限制 1GB，直播不接收。

服务模式仅允许 B 站、YouTube、抖音、TikTok、小红书及 X 的站点域名，并关闭 yt-dlp 通用网页提取器、个人配置文件和 Chrome/文件 Cookies，避免远程用户借用电脑所有者的浏览器登录态。需要视频平台登录才能下载的内容可能无法处理。站点运营者的 API Key 仅保留在服务器，不发送给浏览器。密码使用 scrypt 加随机盐保存，会话使用随机令牌且数据库只保存其哈希；接口设置同源校验、请求大小和速率限制。

### 数据与备份

- 账号、哈希会话、额度与注册开关：`server-data/data/server/accounts.sqlite`（运行中还可能有 `-wal`、`-shm` 文件）。
- 多用户队列：`server-data/data/server-task-queue.json`。
- 私人文稿与媒体：`server-data/jobs/users/<用户ID>/<任务ID>/`。
- `.env.server`、`server-data/`、账号数据库和运行日志已加入 Git 忽略规则。

备份前执行 `npm run service:stop`，复制整个 `server-data/` 和 `.env.server`、`.env` 到安全位置，再执行 `npm run service:install`。恢复时先停服，再恢复整套目录及配置，避免只恢复文稿却丢失账号映射。用户数据不会自动清理，请定期检查磁盘与日志容量。

### 验证

`npm test` 包含账号、初始化保护、Cookie、会话撤销、每日额度、多用户同时提交同一视频、跨用户读取/下载/翻译/停止隔离以及原有转写回归。测试使用本机模拟提供商，不产生真实模型费用。`env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron tests/server-ui.cjs` 验证首次管理员创建、普通注册、修改密码、退出和手机布局。

## 功能特性

- **多平台支持**：自动识别 B 站、YouTube、抖音、小红书、Twitter 等平台，按平台适配下载参数
- **按转写需求下载**：优先下载约 64kbps 的独立音轨，原生 DASH/HLS 分片默认 4 路并发，减少下载体积和等待时间
- **合集批量转写**：粘贴合集/播放列表链接自动识别，逐个视频批量转写并实时显示每个视频进度
- **音频优先识别**：只下载独立音轨，按 120 秒切段发送到 `qwen-audio-3.1-asr-flash`；无独立音轨时回退到含声音的视频。不把画面字幕当作口播，不包含视觉内容识别
- **断点续传**：中断后重新提交同一链接，自动从断点继续
- **文稿下载**：转写完成后可一键下载 txt 文件，文件名格式为 `标题-博主名-平台.txt`
- **文稿问答**：基于生成的文稿内容向模型提问

### 我的资料库

「按日期」保留原来的视频添加日历，「文稿下载」记录导出历史。「主题与标签」跨日期汇总当前用户已有文字的任务，同一视频任务只展示一次。可按主题和标签组合筛选，或搜索标题、作者、章节、摘要、重点和标签。没有阅读版的记录会直接打开已保存的逐字稿。

新版主题整理会在同一次模型请求中提取关键词。旧文稿、未整理的文稿或缺少标签的结果使用本地分词及中英文关键词归类，参考标题、可用的主题阅读数据和原文开头。每份文稿最多展示 3 个主题、5 个标签。分类为自动推断，可能不准确，不修改原文。浏览资料库不触发模型调用。

### 桌面版下载目录

在 Mac 桌面版点击下载后，应用会按视频标题创建文件夹，例如 `~/Downloads/视频转写问答/学习与复盘/`。同一视频的原文、阅读版、译文、双语文稿、PDF 和思维导图都保存在这里。文件重名时自动加 ` (1)`、` (2)` 等编号，保留已有文件。路径中的特殊字符会替换成下划线，超长名称会截短。

保存后右下角会显示路径。选择菜单「视频转写问答 → 打开下载目录」可以在 Finder 查看。原有的「打开文稿目录」仍指向内部任务数据。网页版沿用浏览器的下载设置。

### 思维导图

在「已保存文稿」中选择「思维导图」，按视频标题、主题、重点浏览。点击主题可展开或收起分支，点击重点或 ↗ 可跳转到对应章节的原文。手机上会自动切换为纵向布局。

导图直接使用主题阅读数据，无需额外调用模型。尚未整理过的文稿可以在导图页发起主题整理。整理过程中可逐批预览。完成后，在「我的资料库」「任务队列」或「已保存文稿」点击「下载思维导图」即可保存 SVG 矢量图。导出始终包含全部分支，不受折叠状态影响。文件由浏览器生成，不计入服务器下载历史。

### 彩色 PDF 导出

转写完成后，在「我的资料库」或「任务队列」点击「下载 PDF」。已有主题阅读时会导出包含概览、可跳转目录、重点和分章原文的阅读版，否则导出逐字稿。在「已保存文稿」切换到「逐字稿」标签，随时可以单独下载逐字稿 PDF。导出使用已有文稿，不会调用模型。

桌面版使用 Electron 内置浏览器排版。运行 Node.js 本机版或多用户版时，需在运行服务的机器上安装 Chrome 或 Chromium 及中文字体（Linux 可用 `fonts-noto-cjk`），以普通用户运行服务。浏览器不在默认路径时，在环境变量 `PDF_BROWSER` 中指定可执行文件的绝对路径。每次导出使用独立的临时目录，完成后自动清理。

## 技术栈

- 前端：原生 HTML / CSS / JS（零依赖）
- 后端：原生 Node.js `http` 服务；服务模式使用内置 SQLite 保存账号、会话和用量
- 视频下载：`yt-dlp`
- 视频处理：`ffmpeg` / `ffprobe`
- 语音转写：阿里云百炼通用 API `qwen-audio-3.1-asr-flash`（原生 HTTP 接口，独立配置 Key 与地址）
- 文稿问答：阿里云百炼 Coding Plan `qwen3.7-plus`

## 本地启动

1. 复制环境变量文件：

```bash
cp .env.example .env
```

2. 编辑 `.env`，填入：

```env
DASHSCOPE_API_KEY=你的百炼 API Key
DASHSCOPE_BASE_URL=https://coding.dashscope.aliyuncs.com/v1
ASR_API_KEY=你的百炼通用APIKey
ASR_BASE_URL=https://你的工作空间ID.cn-beijing.maas.aliyuncs.com/compatible-mode/v1
ASR_MODEL=qwen-audio-3.1-asr-flash
DASHSCOPE_CHAT_MODEL=qwen3.7-plus
PORT=3002
# 可选：全局 yt-dlp 额外参数（如代理），各平台参数已自动适配
YTDLP_EXTRA_ARGS=
```

3. 安装系统依赖：

```bash
brew install yt-dlp ffmpeg
```

4. 启动服务：

```bash
npm start
```

5. 打开浏览器访问 `http://localhost:3002`

## 使用方式

1. 在页面输入视频链接（支持 B 站、YouTube、抖音等平台）。
2. 点击"加入任务队列"，等待显示视频标题后可继续添加其他链接。
3. 在队列点击"查看文稿"，已识别的音频分段会显示在页面上，同时写入 `jobs/<hash>/transcript.txt`。
4. 转写完成后，点击"下载文稿"按钮可下载 txt 文件（文件名为 `标题-博主名-平台.txt`）。
5. 文稿完成后，右侧栏自动切换到「文稿问答」。按 Enter 提问，Shift + Enter 换行。点击「处理状态」查看进度和日志。可收起侧栏，点击右下角「文稿问答」重新展开。窄屏上点同一按钮打开对话框。
6. 同一份文稿的对话仅保存在当前页面，追问附带最近三轮的部分内容。切换文稿或刷新页面会清空对话。

## 任务队列

提交链接后会先解析视频标题，再将任务加入本机队列；列表以视频标题命名，不以 URL 命名。处理期间可以继续添加其他链接，重复的待处理链接会去重。合集会展开为独立视频任务，并使用各自标题。

队列按提交顺序一次处理一个视频，每个视频内部仍使用现有 ASR 分段并发。列表显示等待、处理中、已完成、失败、已停止，以及分段进度；支持查看文稿、取消等待任务、停止处理和从断点继续。单个任务失败后自动处理下一项。

队列保存在应用数据目录的 `data/task-queue.json`，刷新或关闭浏览器窗口不会停止后台处理；退出服务或桌面应用后，未完成任务会在下次启动时恢复。标题提取失败时显示“未获取到视频标题”，识别完成后以实际标题更新。

API：`GET /api/queue` 查看队列；`POST /api/queue` 提交 `{ "url": "视频或合集链接" }`；`POST /api/queue/<id>/cancel` 停止；`POST /api/queue/<id>/retry` 从断点继续。原单视频、合集流式接口继续保留。

## 日期热力图与下载记录

视频输入框下方新增“下载记录”。左侧用最近 16 周的日历热力图显示每天的记录数量，颜色越深表示越多；点击日期，右侧仅显示当天的记录。可切换月份、直接选择日期或回到今天，日期按浏览器所在时区归档，页面会显示当前时区。当天记录较多时每页显示 20 条，支持翻页；键盘方向键可移动日期焦点，Enter 选中日期。

两种记录可独立切换：

- **视频记录**：按视频添加时间归档，显示处理状态，可打开已保存的文稿或下载原文/阅读版。重试保留原始添加日期。旧版直接转写产生的本地任务也会收录；缺少创建时间时使用任务目录的创建时间。
- **文稿下载**：记录原文、主题阅读版、PDF、译文与双语文件的下载时间、格式和目标语言，支持再次下载。只有成功发送文稿的请求才产生记录，失败的下载不计入。此记录表示服务器已发送文件，无法确认用户最终是否在浏览器中保存到磁盘。

之前的版本没有记录文稿下载事件，因此无法补齐启用该功能之前的文件下载历史。视频历史可以读取已有任务，不需要重新下载或转写。多用户模式下，两类记录都仅限当前账号；切换日期或翻页不会改变后台队列或停止处理。

文件下载日志：个人版 `data/download-history.jsonl`，多用户版 `server-data/data/server/downloads/<用户ID>.jsonl`。日志保存在服务器，刷新页面或重启服务后保留，已排除在 Git 提交之外。再次下载会生成一条新的下载记录。

API：`GET /api/history?kind=videos&date=2026-11-09&from=2026-08-01&to=2026-11-30&timezone=Asia%2FShanghai&page=1`。`kind=files` 查询文件下载；日期范围最多 371 天，返回每日计数及所选日期的分页记录。`env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron tests/history-ui.cjs` 验证日历交互、双视图切换、翻页、空状态、迟到响应隔离和响应式布局。

## 全文翻译与界面语言

转写完成后，打开“翻译”页签，选择目标语言，再点击“生成完整翻译”。支持英语、简体中文、繁体中文、日语、韩语、西班牙语、法语、德语、葡萄牙语、印尼语、越南语、泰语和阿拉伯语。可切换纯译文与逐段双语对照，分别下载 Markdown 文件；原始逐字稿与主题阅读版始终保留，问答仍以原文为依据。

翻译使用现有 `DASHSCOPE_API_KEY`、`DASHSCOPE_BASE_URL` 与 `DASHSCOPE_CHAT_MODEL`，无需重新下载视频或识别音频。模型按全文分批翻译，校验段落编号、顺序和覆盖范围；每个有效批次保存断点。中断或失败后可重试，已保存的段落不会重复请求。切换语言会保留各语言结果，原文发生变化后旧译文自动失效。最多同时处理两个翻译任务，“停止翻译”仅停止所选语言。

问答和翻译关闭 Qwen3 系列的深度思考，以减少等待。问答会逐步显示回答，切换文稿会取消旧请求。模型请求按首包等待、连续无数据和总时长分别设置超时，对临时网络故障或限流最多重试一次；已经向用户显示内容的问答不会自动重发。翻译每批输入最多 4500 字符（含提示词与 JSON），遇到超时或输出长度限制会继续拆小批次；已验证的完整段落持续保存，不会将截断的译文当作成功结果。

译文保存在 `jobs/<hash>/translations/<语言代码>.json`，并生成纯译文与双语 Markdown。翻译由 AI 生成，重要细节应对照原文核实。

页面右上角可在中文和 English 之间切换并记忆选择；界面语言与文稿翻译目标语言分别设置。

**English:** After transcription finishes, open **Translation**, choose a target language, and select **Translate full transcript**. Read the translation alone or alongside the original, then download translation or bilingual Markdown. Interrupted translations resume from saved batches. Use the language selector at the top of the page to switch the interface to English.

API：

- `GET /api/translation?jobId=<id>&targetLanguage=en`：读取结果及进度，也可使用 `url` 定位任务。
- `POST /api/translation`：提交 `{ "jobId": "<id>", "targetLanguage": "en" }`，生成或从断点继续翻译。
- `POST /api/translation/cancel`：同样的请求体，停止该任务的指定语言翻译。
- `GET /api/download?jobId=<id>&format=translation&targetLanguage=en`：下载译文；`format=bilingual` 下载双语文稿。

## 合集批量转写

直接在同一个输入框粘贴合集或播放列表链接即可，应用会自动判断：

- **单个视频** → 走常规单视频流程
- **合集 / 播放列表** → 自动解析所有视频，逐个转写

支持的合集链接示例：

| 平台 | 合集链接 |
|---|---|
| B 站 | 合集页 `collectiondetail?sid=xxx`、多 P 视频 |
| YouTube | 播放列表 `youtube.com/playlist?list=xxx` |

处理时页面会出现"合集进度"面板：

- 顶部显示总进度条与 `已完成/总数`
- 下方列出每个视频，实时更新状态（等待中 → 处理中 → 已完成 / 失败）
- 每个视频单独保存到自己的 `jobs/<hash>/` 目录，可分别下载文稿
- 单个视频失败不会中断整个合集，会自动继续下一个
- 重新提交同一合集会跳过已完成的视频（断点续传）

对应的 API：

- `POST /api/playlist-check`：探测链接是否为合集，返回 `{ isPlaylist, count, entries }`
- `POST /api/transcribe-batch`：批量转写合集，NDJSON 流式推送每个视频的进度事件

## 音频识别与分段策略

ASR 使用独立的 `ASR_API_KEY`、`ASR_BASE_URL` 和 `ASR_MODEL`，默认最新的短音频模型 `qwen-audio-3.1-asr-flash`（2026-11-03 核对）。请从百炼控制台复制同一地域、同一业务空间的通用 Key 和 Base URL，不能混用 Coding Plan Key。ASR 调用独立按量计费。

该模型使用百炼原生接口，应用自动将配置的 OpenAI 兼容地址转换为同一域名下的 `/api/v1/services/aigc/multimodal-generation/generation`，不会向问答模型的地址发送语音识别请求。音频以 `input_audio` Base64 Data URI 发送，读取 `output.text`，不需要 OSS。默认不启用转写润色，以保留口播；分段结果不会保证跨段说话人身份一致。

流程：下载独立音轨 → 转为 MP3（16kHz / 单声道 / 32kbps）→ 每 120 秒切段 → ASR → 保存逐字稿 → 主题整理与问答。分段完成数、停止、重试和断点保存均适用于音频流程。已有完整源视频或规范化视频会直接提取音频，避免重复下载。

当服务明确返回 `ASR_RESPONSE_HAVE_NO_WORDS` 时，该段记为“未识别到语音”并继续，不会中断整个视频。无语音分段单独保存完成标记，断点恢复时不会重复请求，也不会向逐字稿添加占位文字。整段音频均无识别文字时跳过主题整理；鉴权、格式及其他接口错误仍会正常报错。

### 转写并发（决定你等多久）

ASR 是托管接口，墙钟时间主要花在**每个请求的往返延迟**上，而不是本机 CPU。48 分钟视频切成 24 段，串行提交就是 24 次约 55 秒的排队，合计约 22 分钟——这就是"转写要一半时长"的来源。

现在改为**有界并发池**，默认 4 路：

```env
ASR_CONCURRENCY=4   # 有效范围 1–8
```

- 48 分钟视频：约 22 分钟 → **6～7 分钟**（不含下载）
- 并发上限受 `qwen-audio-3.1-asr-flash` 的 600 RPM 约束，4–6 路是安全带
- 每段结果按 `results/chunk-xxx.txt` 单独落盘，并发写入互不影响；文稿与检查点是同步写，不会交错
- 停止时已完成的段全部保留，再次提交从断点继续
- 网络不稳时可降到 1–2，避免大量重试反而更慢

尚未做的进一步优化：**边下边转**（下载与转写流水线重叠，可再省 1–3 分钟）、静音段跳过（省 10–20% 调用，但会影响时间轴对齐）。

旧视觉模型不支持理解视频音轨，因此从旧模型切换时，已有分段和文稿会移到任务目录的 `previous-transcription-<时间戳>/` 中备份，再以真实音频重做识别；源视频保留。同一 ASR 模型的任务仍可从已完成分段继续。

官方文档：[模型说明](https://help.aliyun.cn/zh/model-studio/qwen-audio-3-1-asr-flash)、[原生 HTTP API](https://help.aliyun.com/en/model-studio/qwen-audio-asr-http-api)。

## 断点续传

- 每个视频链接对应一个 `jobs/<hash>/` 目录，保存 `source.*`、`audio.mp3`、`transcript.txt`、`checkpoint.json` 等。
- 每个视频 chunk 完成后立即写入 `results/chunk-xxx.txt`，再重建 `transcript.txt`。
- 中途失败后，重新提交同一链接会跳过已完成 chunk，从断点继续。
- `checkpoint.json` 记录当前阶段、总段数、已完成段数、当前 chunk 和最近错误。
- 每个音频片段最多尝试 3 次。

## 多平台与下载排查

### 下载速度优化

旧版默认选择最高画质，再压缩到 640px 宽，长视频可能先下载数 GB 的 4K 视频。现在主流程只下载音轨，音频优先约 64kbps。平台没有独立音轨时，选择低分辨率的音画合一流后提取声音。视频下载工具仍保留 480p 优先策略供后续画面扩展使用，当前 ASR 不使用画面。

原生 DASH/HLS 分片默认 4 路并发；普通 HTTPS 整文件下载不受此并发参数影响。分片耗尽重试后会报错，避免跳过分片造成文稿缺失。网络下载和分片各重试 3 次、提取重试 2 次，单次连接超时 15 秒；YouTube 下载残缺时直接切换到无 Cookies 的 DASH 提取方式，避免重复下载同一残缺流。标题和作者会随下载保存，后续处理优先复用，减少重复提取请求。

可在 `.env` 中调整（桌面版配置目录可从应用菜单打开）：

```env
# 默认 480，可设为 720 以保留更多画面细节；有效范围 144–2160
YTDLP_MAX_HEIGHT=480
# 默认 4，有效范围 1–16；网络不稳定时可降至 2 或 1
YTDLP_CONCURRENT_FRAGMENTS=4
```

配置在服务或桌面应用重新启动后生效。`YTDLP_EXTRA_ARGS` 仍可覆盖默认并发、超时等参数。画质降低会减少下载量，但实际速度也受代理带宽、平台限速和连接质量影响；现有完整下载仍可复用。

这些选项的作用和限制见 [yt-dlp 官方下载参数](https://github.com/yt-dlp/yt-dlp#download-options)与[格式排序说明](https://github.com/yt-dlp/yt-dlp#sorting-formats)。

### 平台与代理

系统会根据 URL 自动检测平台并应用对应参数：

| 平台 | 自动参数 |
|---|---|
| B 站 | `--cookies-from-browser chrome --referer https://www.bilibili.com/` |
| YouTube | `--cookies-from-browser chrome` |
| 抖音 / TikTok | `--cookies-from-browser chrome` |
| 其他 | `--cookies-from-browser chrome` |

`YTDLP_EXTRA_ARGS` 中的参数会追加到所有平台，适合配置代理：

```env
YTDLP_EXTRA_ARGS="--proxy http://127.0.0.1:7890"
```

常用选项：

- `--proxy http://127.0.0.1:7890`：走本机代理（YouTube 等需要翻墙的网站必备）。
- `--cookies-from-browser chrome`：读取 Chrome 登录态。
- `--cookies cookies.txt`：使用导出的 Netscape cookies 文件。

## 重要说明

- API Key 只在本地服务端使用，不会暴露到前端。
- YouTube 等需要代理的网站，请确保本机终端可以访问，或在 `YTDLP_EXTRA_ARGS` 中配置代理。
- 文稿问答只基于 `transcript.txt` 回答；如果转写有遗漏，问答也会受影响。
