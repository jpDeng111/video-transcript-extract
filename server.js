const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { AsyncLocalStorage } = require("node:async_hooks");
const { isIP } = require("node:net");
const { Readable, Writable } = require("node:stream");
const { finished } = require("node:stream/promises");
const { TaskQueue } = require("./lib/task-queue");
const { videoRecords, fileRecords, appendDownload, historyView } = require("./lib/download-history");
const { libraryView } = require("./lib/content-library");
const { requestChat } = require("./lib/chat-client");
const { renderTranscriptPdf } = require("./lib/transcript-pdf");
const { spawn } = require("child_process");
const { createReadingDocument, getTranscriptHash, toReadingMarkdown, splitTranscript } = require("./lib/transcript-reading");
const { TRANSLATION_LANGUAGES, normalizeTargetLanguage, createTranslationDocument,
  toTranslationMarkdown } = require("./lib/transcript-translation");
const { createYtDlpProgress, createFfmpegProgress, countProgress } = require("./lib/process-progress");
const {
  resolveBinary,
  findBinary,
  binaryReport,
  getCookieArgs,
  applyCookiePolicy,
  IS_SANDBOXED,
  IS_MAS,
  runtimeMode
} = require("./lib/runtime");

const ROOT_DIR = __dirname;
loadEnvFile(path.join(ROOT_DIR, ".env"));

const APP_DATA_DIR = process.env.APP_DATA_DIR ? path.resolve(process.env.APP_DATA_DIR) : ROOT_DIR;
const STATIC_DIR = path.join(ROOT_DIR, "public");
const JOBS_ROOT = path.join(APP_DATA_DIR, "jobs");
const DATA_DIR = path.join(APP_DATA_DIR, "data");
const QUITTR_STATE_PATH = path.join(DATA_DIR, "quittr-state.json");
const MAX_CHUNK_SECONDS = 120;
const MAX_TRANSCRIBE_ATTEMPTS = 3;
const CHUNKS_MANIFEST_NAME = "chunks-manifest.json";
// Seconds scanned at the end of a file to prove the download was complete.
const MEDIA_TAIL_PROBE_SECONDS = Number(process.env.MEDIA_TAIL_PROBE_SECONDS) > 0
  ? Number(process.env.MEDIA_TAIL_PROBE_SECONDS)
  : 10;
// A real stream carries dozens of packets in that window; a stub has none.
const MEDIA_TAIL_MIN_PACKETS = 3;
const activeJobRuns = new Set();
const activeChildProcesses = new Set();
const activeReadingRuns = new Map();
const activeTranslationRuns = new Map();
const activeQaRuns = new Set();
const activeJobControls = new Map();
let shuttingDown = false;

loadEnvFile(path.join(APP_DATA_DIR, ".env"), { override: APP_DATA_DIR !== ROOT_DIR });

const ASR_MODEL_NAME = process.env.ASR_MODEL || "qwen-audio-3.1-asr-flash";
const ASR_API_KEY = String(process.env.ASR_API_KEY || "").trim();
const ASR_BASE_URL = String(process.env.ASR_BASE_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1").replace(/\/+$/, "");
const CHAT_MODEL_NAME = process.env.DASHSCOPE_CHAT_MODEL || "qwen3.7-plus";
const READING_BATCH_LENGTH = boundedDownloadSetting(process.env.READING_BATCH_LENGTH, 18000, 4000, 18000);
const API_BASE_URL = String(
  process.env.DASHSCOPE_BASE_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1"
).replace(/\/+$/, "");

const SERVER_MODE = process.env.APP_MODE === "server";
const workspace = new AsyncLocalStorage();
const PUBLIC_URL = process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL) : null;
if (SERVER_MODE && PUBLIC_URL && (PUBLIC_URL.protocol !== "https:" || PUBLIC_URL.pathname !== "/" || PUBLIC_URL.search || PUBLIC_URL.hash || PUBLIC_URL.username || PUBLIC_URL.password)) {
  throw new Error("PUBLIC_URL 必须是 HTTPS 网站根地址，例如 https://video.example.com");
}
const limits = {
  dailyTasks: boundedDownloadSetting(process.env.DAILY_TASK_LIMIT, 20, 1, 1000),
  pendingTasks: boundedDownloadSetting(process.env.PENDING_TASK_LIMIT, 10, 1, 100),
  dailyAi: boundedDownloadSetting(process.env.DAILY_AI_LIMIT, 100, 1, 10000),
  playlist: boundedDownloadSetting(process.env.PLAYLIST_LIMIT, 20, 1, 100),
  maxDuration: boundedDownloadSetting(process.env.MAX_VIDEO_SECONDS, 7200, 60, 86400)
};
const accounts = SERVER_MODE ? new (require("./lib/accounts").Accounts)(path.join(DATA_DIR, "server"), {
  secureCookies: Boolean(PUBLIC_URL), maxUsers: boundedDownloadSetting(process.env.MAX_USERS, 100, 1, 10000)
}) : null;
const { PayPal, paypalConfig, PACK } = require("./lib/paypal");
const paymentConfig = SERVER_MODE && paypalConfig(process.env, PUBLIC_URL);
const billing = paymentConfig ? new (require("./lib/billing").Billing)(accounts.db, new PayPal(paymentConfig)) : null;
const enqueueing = new Set();
let reservedAiRequests = 0;
function currentUserId() { return SERVER_MODE ? workspace.getStore()?.id || "" : ""; }
function scopedJobsRoot() {
  if (!SERVER_MODE) return JOBS_ROOT;
  const id = currentUserId();
  if (!id) throw new Error("缺少用户工作区。");
  return path.join(JOBS_ROOT, "users", id);
}
function ownTasks() { return taskQueue.list().filter(task => !SERVER_MODE || task.userId === currentUserId()); }
function assertVideoUrl(value) {
  if (!SERVER_MODE) return;
  let url;
  try { url = new URL(value); } catch { throw Object.assign(new Error("请输入有效的视频链接。"), { statusCode: 400 }); }
  const roots = ["bilibili.com", "b23.tv", "youtube.com", "youtu.be", "douyin.com", "tiktok.com", "xiaohongshu.com", "xhslink.com", "twitter.com", "x.com"];
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      (url.port && !["80", "443"].includes(url.port)) ||
      !roots.some(root => url.hostname === root || url.hostname.endsWith("." + root))) {
    throw Object.assign(new Error("服务版仅支持 B 站、YouTube、抖音、TikTok、小红书和 X 的公开视频链接。"), { statusCode: 400 });
  }
}

const YTDLP_EXTRA_ARGS = applyCookiePolicy(parseShellArgs(process.env.YTDLP_EXTRA_ARGS || "")).filter((arg, index, args) => {
  if (!SERVER_MODE) return true;
  const cookieFlag = value => /^(--cookies(?:-from-browser)?)(?:=|$)/.test(value);
  return !cookieFlag(arg) && !(index > 0 && /^(--cookies|--cookies-from-browser)$/.test(args[index - 1]));
});
const YTDLP_MAX_HEIGHT = boundedDownloadSetting(process.env.YTDLP_MAX_HEIGHT, 480, 144, 2160);
const YTDLP_CONCURRENT_FRAGMENTS = boundedDownloadSetting(process.env.YTDLP_CONCURRENT_FRAGMENTS, 4, 1, 16);
fs.mkdirSync(JOBS_ROOT, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });
const taskQueue = new TaskQueue({
  filePath: path.join(DATA_DIR, SERVER_MODE ? "server-task-queue.json" : "task-queue.json"),
  resolveTitle: async (url, signal) => (await fetchVideoInfo(url, signal)).title,
  run: (task, onEvent, signal) => {
    if (!SERVER_MODE) return runQueuedTranscription(task, onEvent, signal);
    const user = accounts.get(task.userId);
    if (!user || user.disabled) throw new Error("账号不可用，任务已停止。");
    return workspace.run(user, () => runQueuedTranscription(task, onEvent, signal));
  }
});
const PORT = Number(process.env.PORT || 3000);

function detectPlatform(videoUrl) {
  try {
    const u = new URL(videoUrl);
    const host = u.hostname.toLowerCase();
    if (/bilibili\.com|b23\.tv|bili[a-z]*\.com/.test(host)) return "bilibili";
    if (/youtube\.com|youtu\.be|googlevideo\.com/.test(host)) return "youtube";
    if (/douyin\.com|tiktok\.com/.test(host)) return "douyin";
    if (/xiaohongshu\.com|xhslink\.com/.test(host)) return "xiaohongshu";
    if (/twitter\.com|x\.com/.test(host)) return "twitter";
    return "generic";
  } catch {
    return "generic";
  }
}

function getPlatformArgs(platform) {
  // Cookie source differs per distribution channel: a browser cookie jar in
  // dev/direct builds, a user-exported cookies.txt (or nothing) under the
  // App Sandbox. See lib/runtime.js.
  const cookieArgs = SERVER_MODE ? [] : getCookieArgs();
  switch (platform) {
    case "bilibili":
      return [
        ...parseShellArgs(
          "--no-update " +
          "--user-agent Mozilla/5.0 " +
          "--referer https://www.bilibili.com/ " +
          "--add-headers Accept-Language:zh-CN,zh;q=0.9,en;q=0.8"
        ),
        ...cookieArgs
      ];
    case "youtube":
    case "douyin":
    default:
      return [...cookieArgs];
  }
}

const server = http.createServer((req, res) => workspace.run(null, () => handleRequest(req, res)));

async function handleRequest(req, res) {
  try {
    const url = new URL(req.url, "http://localhost");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("X-Frame-Options", "DENY");
    if (SERVER_MODE) {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      if (url.pathname === "/healthz" && req.method === "GET") return sendJson(res, 200, { status: "ok" });
      if (billing && req.method === "POST" && url.pathname === "/api/webhooks/paypal") {
        accounts.rate(`webhook:${clientAddress(req)}`, 180, 60000);
        const event = await readJson(req);
        await billing.webhook(req.headers, req.rawBody, event);
        return sendJson(res, 200, { ok: true });
      }
      if (billing && req.method === "GET" && url.pathname === "/paypal/return") {
        return serveFile(res, path.join(STATIC_DIR, "paypal-return.html"), "text/html; charset=utf-8");
      }
      const expectedOrigin = PUBLIC_URL?.origin || `http://${req.headers.host}`;
      if (url.pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        if (req.headers["sec-fetch-site"] === "cross-site" || (req.headers.origin && req.headers.origin !== expectedOrigin)) {
          return sendJson(res, 403, { error: "请从本站页面操作。" });
        }
        if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "") &&
            !( /^\/api\/queue\/[\w-]+\/(cancel|retry)$/.test(url.pathname) && !req.headers["transfer-encoding"] && !Number(req.headers["content-length"]) )) return sendJson(res, 415, { error: "请使用 JSON 请求。" });
        if (Number(req.headers["content-length"]) > 64 * 1024) return sendJson(res, 413, { error: "请求内容不能超过 64KB。" });
        req.parsedBody = await readJson(req);
        if (!req.parsedBody || typeof req.parsedBody !== "object" || Array.isArray(req.parsedBody)) return sendJson(res, 400, { error: "请求必须是 JSON 对象。" });
      }
      const user = accounts.authenticate(req);
      if (url.pathname.startsWith("/api/auth/")) return await handleAuth(req, res, url, user);
      if (url.pathname === "/login" && req.method === "GET") {
        if (user) { res.writeHead(302, { Location: "/" }); return res.end(); }
        return serveFile(res, path.join(STATIC_DIR, "login.html"), "text/html; charset=utf-8");
      }
      if (["/", "/index.html"].includes(url.pathname) && !user) { res.writeHead(302, { Location: "/login" }); return res.end(); }
      if (url.pathname.startsWith("/api/")) {
        if (!user) return sendJson(res, 401, { error: "请先登录。" });
        workspace.enterWith(user);
        accounts.rate(`api:${user.id}`, 240, 60000);
        if (billing && url.pathname.startsWith("/api/billing/") && req.method === "POST") {
          accounts.rate(`billing:${user.id}`, 20, 60000);
          if (url.pathname === "/api/billing/orders") {
            return sendJson(res, 200, await billing.create(user.id, req.parsedBody));
          }
          const match = /^\/api\/billing\/orders\/([\w-]+)\/capture$/.exec(url.pathname);
          if (match) return sendJson(res, 200, await billing.confirm(user.id, match[1]));
        }
        if (url.pathname.startsWith("/api/admin/")) return await handleAdmin(req, res, url, user);
        if (url.pathname.startsWith("/api/quittr/")) return sendJson(res, 404, { error: "Not Found" });
        if (["/api/transcribe", "/api/transcribe-batch"].includes(url.pathname)) return sendJson(res, 409, { error: "请使用任务队列提交视频。", endpoint: "/api/queue" });
        if (req.method === "POST" && ["/api/ask", "/api/reading", "/api/translation"].includes(url.pathname)) {
          accounts.rate(`ai:${user.id}`, 20, 60000);
          if (reservedAiRequests >= 4) {
            return sendJson(res, 429, { error: "服务器正在处理其他 AI 请求，请稍后重试。" });
          }
          accounts.consume(user.id, "ai", 1, limits.dailyAi);
          reservedAiRequests++;
          req.aiReserved = true;
        }
      }
    }
    if (!SERVER_MODE && url.pathname === "/api/auth/session" && req.method === "GET") return sendJson(res, 200, { serverMode: false });
    if (req.method === "GET" && ["/account.js", "/login.js", "/history-calendar.js", "/history.js", "/mind-map.js"].includes(url.pathname)) {
      return serveFile(res, path.join(STATIC_DIR, url.pathname.slice(1)), "application/javascript; charset=utf-8");
    }

    if (req.method === "OPTIONS") {
      setCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      return serveFile(res, path.join(STATIC_DIR, "index.html"), "text/html; charset=utf-8");
    }

    if (req.method === "GET" && url.pathname === "/app.js") {
      return serveFile(res, path.join(STATIC_DIR, "app.js"), "application/javascript; charset=utf-8");
    }

    if (req.method === "GET" && url.pathname === "/answer-markdown.js") {
      return serveFile(res, path.join(STATIC_DIR, "answer-markdown.js"), "application/javascript; charset=utf-8");
    }

    if (req.method === "GET" && url.pathname === "/vendor/markdown-it.js") {
      return serveFile(res, require.resolve("markdown-it/browser"), "application/javascript; charset=utf-8");
    }

    if (req.method === "GET" && url.pathname === "/styles.css") {
      return serveFile(res, path.join(STATIC_DIR, "styles.css"), "text/css; charset=utf-8");
    }

    if (req.method === "POST" && url.pathname === "/api/transcribe") {
      return await handleTranscribe(req, res);
    }

    if (url.pathname === "/api/history" && req.method === "GET") {
      const kind = url.searchParams.get("kind") || "videos";
      if (kind === "library") {
        const root = scopedJobsRoot();
        return sendJson(res, 200, { kind, ...libraryView(root, videoRecords(root, ownTasks()), url.searchParams) });
      }
      if (!["videos", "files"].includes(kind)) return sendJson(res, 400, { error: "无效的记录类型。" });
      const records = kind === "videos" ? videoRecords(scopedJobsRoot(), ownTasks()) : fileRecords(downloadHistoryPath());
      return sendJson(res, 200, { kind, ...historyView(records, url.searchParams) });
    }
    if (url.pathname === "/api/queue" && req.method === "GET") {
      return sendJson(res, 200, { tasks: ownTasks() });
    }
    if (url.pathname === "/api/queue" && req.method === "POST") {
      return await handleEnqueue(req, res);
    }
    const queueAction = /^\/api\/queue\/([\w-]+)\/(cancel|retry)$/.exec(url.pathname);
    if (req.method === "POST" && queueAction) {
      try {
        if (SERVER_MODE && !ownTasks().some(task => task.id === queueAction[1])) return sendJson(res, 404, { error: "任务不存在。" });
        if (SERVER_MODE && queueAction[2] === "retry") {
          const task = ownTasks().find(task => task.id === queueAction[1]);
          if (!["failed", "cancelled"].includes(task.state)) return sendJson(res, 409, { error: "该任务无需重试。" });
          assertQueueCapacity(1);
          accounts.consume(currentUserId(), "tasks", 1, limits.dailyTasks);
        }
        const task = queueAction[2] === "cancel" ? taskQueue.cancel(queueAction[1]) : taskQueue.retry(queueAction[1]);
        return sendJson(res, 200, { task });
      } catch (error) {
        return sendJson(res, error.statusCode || 400, { error: getErrorMessage(error) });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/transcribe-batch") {
      return await handleBatchTranscribe(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/stop") {
      return await handleStop(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/playlist-check") {
      return await handlePlaylistCheck(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/ask") {
      return await handleAsk(req, res);
    }

    if (req.method === "POST" && url.pathname === "/api/reading") {
      return await handleReading(req, res);
    }

    if (url.pathname === "/api/translation" && ["GET", "POST"].includes(req.method)) {
      return await handleTranslation(req, res, url);
    }
    if (url.pathname === "/api/translation/cancel" && req.method === "POST") {
      return await handleTranslationCancel(req, res);
    }

    if (req.method === "GET" && url.pathname === "/api/config") {
      return sendJson(res, 200, buildPublicConfig());
    }

    if (req.method === "GET" && url.pathname === "/api/job") {
      return handleJobStatus(url, res);
    }

    if (req.method === "GET" && url.pathname === "/api/download") {
      return await handleDownload(url, res);
    }

    if (req.method === "GET" && url.pathname === "/api/quittr/analytics") {
      return sendJson(res, 200, buildQuittrAnalytics());
    }

    if (req.method === "POST" && url.pathname === "/api/quittr/relapses") {
      return await handleQuittrRelapse(req, res);
    }

    sendJson(res, 404, { error: "Not Found" });
  } catch (error) {
    sendJson(res, error.statusCode || 500, { error: getErrorMessage(error) });
  } finally {
    if (req.aiReserved) reservedAiRequests--;
  }
}

if (SERVER_MODE) {
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 5000;
  server.maxConnections = 256;
}

function clientAddress(req) {
  const remote = req.socket.remoteAddress || "unknown";
  if (process.env.TRUST_PROXY === "1" && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remote)) {
    const candidate = String(req.headers["x-forwarded-for"] || "").split(",").at(-1).trim();
    if (isIP(candidate)) return candidate;
  }
  return remote;
}

async function handleAuth(req, res, url, user) {
  const endpoint = url.pathname;
  if (req.method === "GET" && endpoint === "/api/auth/session") {
    return sendJson(res, 200, { serverMode: SERVER_MODE, user: accounts.publicUser(user),
      setupRequired: accounts.setupRequired(), registrationOpen: accounts.registrationOpen(),
      billing: user ? billing?.summary(user.id) || { mode: "off", pack: PACK } : null,
      limits, usage: user ? accounts.usage(user.id) : null });
  }
  if (req.method !== "POST") return sendJson(res, 404, { error: "Not Found" });
  const body = await readJson(req);
  if (["/api/auth/register", "/api/auth/login"].includes(endpoint)) {
    accounts.rate(`auth:${clientAddress(req)}`, 30);
    accounts.rate(`email:${String(body.email || "").trim().toLowerCase().slice(0, 254)}`, 10);
    const account = endpoint.endsWith("register") ? await accounts.register(body) : await accounts.login(body);
    accounts.session(req, res, account);
    return sendJson(res, 200, { user: accounts.publicUser(account) });
  }
  if (!user) return sendJson(res, 401, { error: "请先登录。" });
  if (endpoint === "/api/auth/logout") {
    accounts.logout(req, res);
    return sendJson(res, 200, { ok: true });
  }
  if (endpoint === "/api/auth/password") {
    accounts.rate(`password:${user.id}`, 5);
    await accounts.changePassword(user, body);
    accounts.logout(req, res);
    return sendJson(res, 200, { ok: true, message: "密码已修改，所有设备已退出，请重新登录。" });
  }
  return sendJson(res, 404, { error: "Not Found" });
}

async function handleAdmin(req, res, url, user) {
  if (user.role !== "admin") return sendJson(res, 403, { error: "需要管理员权限。" });
  if (url.pathname === "/api/admin/overview" && req.method === "GET") {
    const tasks = taskQueue.list();
    const disk = fs.statfsSync(APP_DATA_DIR);
    return sendJson(res, 200, {
      registrationOpen: accounts.registrationOpen(), limits, uptimeSeconds: Math.floor(process.uptime()),
      diskAvailableBytes: Number(disk.bavail) * Number(disk.bsize),
      dependencies: binaryReport().map(({ name, ok }) => ({ name, ok })),
      configured: { asr: isConfiguredApiKey(ASR_API_KEY), chat: isConfiguredApiKey(process.env.DASHSCOPE_API_KEY) },
      queue: { running: tasks.filter(task => ["running", "resolving"].includes(task.state)).length,
        pending: tasks.filter(task => task.state === "queued").length, failed: tasks.filter(task => task.state === "failed").length },
      users: accounts.list().map(account => ({ ...account, usage: accounts.usage(account.id),
        tasks: tasks.filter(task => task.userId === account.id).length }))
    });
  }
  if (url.pathname === "/api/admin/registration" && req.method === "POST") {
    const body = await readJson(req);
    if (typeof body.open !== "boolean") return sendJson(res, 400, { error: "open 必须为布尔值。" });
    accounts.setRegistration(body.open);
    return sendJson(res, 200, { registrationOpen: accounts.registrationOpen() });
  }
  const match = /^\/api\/admin\/users\/([\w-]+)$/.exec(url.pathname);
  if (match && req.method === "POST") {
    const body = await readJson(req);
    if (typeof body.disabled !== "boolean") return sendJson(res, 400, { error: "disabled 必须为布尔值。" });
    accounts.setDisabled(user, match[1], body.disabled);
    if (body.disabled) {
      for (const controller of activeQaRuns) if (controller.userId === match[1]) controller.abort(new Error("账号已停用。"));
      for (const task of taskQueue.list().filter(task => task.userId === match[1])) {
        if (["running", "resolving", "queued"].includes(task.state)) taskQueue.cancel(task.id);
        stopJobRun(task.jobId, "管理员已停用账号。");
        for (const [key, run] of activeTranslationRuns) if (key.startsWith(`${task.jobId}:`)) run.controller.abort(new Error("账号已停用。"));
      }
    }
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 404, { error: "Not Found" });
}

let activeServer = null;

function startServer(port = PORT, host = process.env.HOST || "127.0.0.1") {
  if (!SERVER_MODE && !["127.0.0.1", "localhost", "::1"].includes(host)) {
    return Promise.reject(new Error("对外监听必须设置 APP_MODE=server，以启用账号与数据隔离。"));
  }
  if (activeServer) {
    return Promise.resolve(buildServerInfo(activeServer, host));
  }

  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      activeServer = server;
      billing?.recover((id, jobId) => workspace.run({ id }, () => {
        const job = getJobById(jobId);
        const count = job && readJsonFile(job.chunksManifestPath).totalChunks;
        return count > 0 && countCompletedChunks(job, count) === count && Boolean(readTextFile(job.transcriptPath).trim());
      }));
      taskQueue.start();
      const info = buildServerInfo(server, host);
      console.log(`Server running at ${info.url}`);
      if (accounts?.setupRequired()) console.log(`首次管理员初始化码保存在 ${accounts.setupPath}`);
      resolve(info);
    };

    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

function stopServer() {
  taskQueue.close();
  shuttingDown = true;
  for (const run of activeReadingRuns.values()) {
    run.controller.abort(new Error("应用退出，主题整理已中断；重新打开后可重试。"));
  }
  for (const run of activeTranslationRuns.values()) {
    run.controller.abort(new Error("Translation interrupted because the app closed. Retry to resume."));
  }
  for (const controller of activeQaRuns) controller.abort(new Error("应用退出，问答已停止。"));
  for (const child of activeChildProcesses) {
    try {
      child.kill("SIGTERM");
    } catch {
      // Process may have already exited.
    }
  }
  activeChildProcesses.clear();

  if (!activeServer) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    activeServer.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      activeServer = null;
      resolve();
    });
  });
}

function buildServerInfo(instance, fallbackHost) {
  const address = instance.address();
  const port = typeof address === "object" && address ? address.port : PORT;
  const host = fallbackHost === "0.0.0.0" ? "127.0.0.1" : fallbackHost;
  return {
    server: instance,
    host,
    port,
    url: `http://${host}:${port}`
  };
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error(getErrorMessage(error));
    process.exit(1);
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      stopServer().catch(() => {}).finally(() => process.exit(0));
      setTimeout(() => process.exit(0), 3000).unref();
    });
  }
}

async function handleQuittrRelapse(req, res) {
  await readJson(req).catch(() => ({}));
  const state = readQuittrState();
  const relapsedAt = new Date().toISOString();
  const relapses = Array.isArray(state.relapses) ? state.relapses : [];

  writeQuittrState({
    ...state,
    relapses: [...relapses, relapsedAt],
    updatedAt: relapsedAt
  });

  sendJson(res, 200, buildQuittrAnalytics());
}

function buildQuittrAnalytics(now = new Date()) {
  const state = readQuittrState();
  const startedAt = parseDate(state.startedAt) || new Date(now.getTime() - 13 * DAY_MS);
  const relapses = normalizeRelapses(state.relapses, startedAt, now);
  const streaks = buildStreaks(startedAt, relapses, now);
  const completedStreaks = streaks.filter((streak) => streak.relapseAt);
  const currentStreak = streaks[streaks.length - 1] || {
    startAt: startedAt.toISOString(),
    endAt: now.toISOString(),
    days: 0,
    relapseAt: null,
    current: true
  };
  const allDurations = streaks.map((streak) => streak.days);
  const bestStreak = Math.max(0, ...allDurations);
  const avgStreak = allDurations.length
    ? allDurations.reduce((sum, value) => sum + value, 0) / allDurations.length
    : 0;
  const currentDays = currentStreak.days;
  const rankPercent = estimateRankPercent(currentDays, bestStreak, relapses.length);
  const encouragement = getQuittrEncouragement(currentDays);

  return {
    startedAt: startedAt.toISOString(),
    generatedAt: now.toISOString(),
    currentStreakDays: roundDays(currentDays),
    currentStreakLabel: formatDaysLabel(currentDays),
    relapses: relapses.map((date) => date.toISOString()),
    streaks: streaks.map((streak, index) => ({
      id: index + 1,
      startAt: streak.startAt,
      endAt: streak.endAt,
      relapseAt: streak.relapseAt,
      days: roundDays(streak.days),
      label: formatCompactDays(streak.days),
      current: streak.current
    })),
    progressPoints: buildProgressPoints(completedStreaks, currentStreak),
    stats: {
      bestStreakDays: roundDays(bestStreak),
      bestStreakLabel: formatCompactDays(bestStreak),
      avgStreakDays: roundDays(avgStreak),
      avgStreakLabel: formatCompactDays(avgStreak),
      relapseCount: relapses.length,
      rankPercent,
      karma: Math.max(1, Math.round(currentDays + bestStreak / 2))
    },
    encouragement
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function readQuittrState() {
  if (!fs.existsSync(QUITTR_STATE_PATH)) {
    const seeded = createDefaultQuittrState();
    writeQuittrState(seeded);
    return seeded;
  }

  const state = readJsonFile(QUITTR_STATE_PATH);
  if (!state.startedAt) {
    const seeded = createDefaultQuittrState();
    writeQuittrState(seeded);
    return seeded;
  }

  return state;
}

function writeQuittrState(state) {
  writeJsonFile(QUITTR_STATE_PATH, {
    ...state,
    updatedAt: state.updatedAt || new Date().toISOString()
  });
}

function createDefaultQuittrState(now = new Date()) {
  const day = DAY_MS;
  return {
    startedAt: new Date(now.getTime() - 34 * day).toISOString(),
    relapses: [31, 30, 27, 19, 12, 7].map((daysAgo) => new Date(now.getTime() - daysAgo * day).toISOString()),
    updatedAt: now.toISOString()
  };
}

function normalizeRelapses(relapses, startedAt, now) {
  if (!Array.isArray(relapses)) {
    return [];
  }

  const unique = new Set();
  for (const item of relapses) {
    const date = parseDate(item);
    if (!date || date <= startedAt || date > now) {
      continue;
    }
    unique.add(date.toISOString());
  }

  return [...unique].sort().map((item) => new Date(item));
}

function buildStreaks(startedAt, relapses, now) {
  const streaks = [];
  let cursor = startedAt;

  for (const relapse of relapses) {
    streaks.push(createStreak(cursor, relapse, relapse, false));
    cursor = relapse;
  }

  streaks.push(createStreak(cursor, now, null, true));
  return streaks;
}

function createStreak(start, end, relapseAt, current) {
  return {
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    relapseAt: relapseAt ? relapseAt.toISOString() : null,
    days: Math.max(0, (end.getTime() - start.getTime()) / DAY_MS),
    current
  };
}

function buildProgressPoints(completedStreaks, currentStreak) {
  const points = completedStreaks.map((streak, index) => ({
    id: index + 1,
    days: roundDays(streak.days),
    type: "relapse",
    label: formatCompactDays(streak.days),
    at: streak.relapseAt
  }));

  points.push({
    id: points.length + 1,
    days: roundDays(currentStreak.days),
    type: "progress",
    label: formatCompactDays(currentStreak.days),
    at: currentStreak.endAt
  });

  return points;
}

function estimateRankPercent(currentDays, bestStreak, relapseCount) {
  const score = currentDays * 6 + bestStreak * 4 - relapseCount * 5;
  if (score >= 90) return 10;
  if (score >= 60) return 25;
  if (score >= 34) return 40;
  if (score >= 16) return 55;
  return 72;
}

function getQuittrEncouragement(days) {
  const stageDays = roundDays(days);

  if (stageDays < 2) {
    return {
      title: "First Steps Count",
      body: "Your brain is already responding to the decision. Keep the next hour simple and protect your focus."
    };
  }

  if (stageDays < 7) {
    return {
      title: "Momentum Is Building",
      body: "You may notice clearer energy and a little more control over urges. Small choices are starting to stack up."
    };
  }

  if (stageDays < 14) {
    return {
      title: "One Week Strong!",
      body: "A full week is a major milestone. Your brain is beginning to heal. You might notice improved focus and energy. This is just the beginning."
    };
  }

  return {
    title: "Deeper Reset",
    body: "Your discipline is becoming part of your identity. Expect steadier confidence, better attention, and more space between urges and action."
  };
}

function parseDate(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function roundDays(value) {
  return Math.round(value * 10) / 10;
}

function formatDaysLabel(days) {
  const roundedDays = roundDays(days);

  if (roundedDays < 1) {
    const hours = Math.max(0, Math.round(days * 24));
    return `${hours}h`;
  }
  return `${Math.round(roundedDays)}d`;
}

function formatCompactDays(days) {
  if (days < 1) {
    return `${Math.max(0, Math.round(days * 24))}h`;
  }
  return `${Math.round(days)}d`;
}

async function handleTranscribe(req, res) {
  let job = null;
  let acquiredRun = false;
  let reserved = false;

  try {
    const body = await readJson(req);
    const videoUrl = String(body.url || "").trim();
    const apiKey = ASR_API_KEY;

    if (!videoUrl) {
      return sendJson(res, 400, { error: "Please provide a video URL." });
    }

    if (!isConfiguredApiKey(apiKey)) {
      return sendJson(res, 500, { error: "请在本机 .env 中配置 ASR_API_KEY（百炼通用 Key）和 ASR_BASE_URL。" });
    }

    assertRequiredCommands(["yt-dlp", "ffmpeg", "ffprobe"]);

    job = createJob(videoUrl);

    if (activeJobRuns.has(job.id)) {
      return sendJson(res, 409, {
        error: "该视频正在后台处理中，请勿重复提交，稍后刷新即可看到进度。"
      });
    }
    activeJobRuns.add(job.id);
    acquiredRun = true;

    fs.mkdirSync(job.dir, { recursive: true });
    fs.mkdirSync(job.chunksDir, { recursive: true });
    fs.mkdirSync(job.resultsDir, { recursive: true });
    archivePreviousAsrResults(job);

    res.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive"
    });

    const progressController = new AbortController();
    res.once("close", () => progressController.abort());
    const sendEvent = (payload) => {
      if (res.writableEnded || res.destroyed) {
        return;
      }

      try {
        res.write(`${JSON.stringify(payload)}\n`);
      } catch {
        // Keep the background job moving even if the browser connection closes.
      }
    };

    sendEvent({
      type: "status",
      step: "prepare",
      message: `Preparing resumable job ${job.id}...`
    });
    updateCheckpoint(job, {
      id: job.id,
      sourceUrl: videoUrl,
      asrModel: ASR_MODEL_NAME,
      chunkSeconds: MAX_CHUNK_SECONDS,
      status: "preparing",
      error: "",
      lastChunkError: ""
    });

    const existingTranscript = readTextFile(job.transcriptPath);
    if (existingTranscript) {
      sendEvent({
        type: "partial",
        transcript: existingTranscript,
        transcriptPath: job.transcriptPath
      });
    }

    // Every stage of this run (child processes, model calls, retry backoff) hangs
    // off this signal, so /api/stop can interrupt work that is already in flight.
    beginJobRun(job, req.queueSignal);
    const info = await prepareAudio(videoUrl, job, sendEvent);
    sendEvent({
      type: "status",
      step: "downloaded",
      message: `音频已就绪：${info.title}`
    });

    const metadata = {
      id: job.id,
      sourceUrl: videoUrl,
      title: info.title,
      uploader: info.uploader || "",
      asrModel: ASR_MODEL_NAME,
      chatModel: CHAT_MODEL_NAME,
      chunkSeconds: MAX_CHUNK_SECONDS,
      updatedAt: new Date().toISOString(),
      transcriptPath: job.transcriptPath
    };
    writeJsonFile(job.metadataPath, metadata);
    updateCheckpoint(job, {
      ...metadata,
      status: "downloaded",
      sourcePath: info.sourcePath || "",
      audioPath: info.audioPath
    });

    const chunks = await splitAudio(info.audioPath, job, sendEvent);
    if (billing && countCompletedChunks(job, chunks.length) < chunks.length) {
      const { durationSeconds } = readJsonFile(job.chunksManifestPath);
      reserved = billing.reserve(currentUserId(), job.id, durationSeconds);
    }
    sendEvent({
      type: "status",
      step: "chunks_ready",
      message: `音频已切成 ${chunks.length} 段。`
    });
    updateCheckpoint(job, {
      id: job.id,
      sourceUrl: videoUrl,
      title: info.title,
      asrModel: ASR_MODEL_NAME,
      totalChunks: chunks.length,
      completedChunks: countCompletedChunks(job, chunks.length),
      lastCompletedChunk: getLastCompletedChunk(job, chunks.length),
      status: "chunks_ready",
      transcriptPath: job.transcriptPath
    });

    // ASR is a hosted API call: wall time is per-request latency, not local
    // CPU. A 48-minute video is 24 chunks, and doing them one at a time is 24
    // sequential ~55s round trips (~22 minutes). A bounded pool stays far below
    // the model's 600 RPM limit and turns that stage into a few minutes.
    const asrConcurrency = Math.max(
      1,
      Math.min(8, Number(process.env.ASR_CONCURRENCY) || 4)
    );
    if (job.run) {
      job.run.asrConcurrency = asrConcurrency;
    }
    // Everything after the model call is synchronous, so two finished chunks
    // can never interleave their result / transcript / checkpoint writes.
    // Only the awaited request is shared, which is why no lock is needed.
    const runChunk = async (index) => {
      assertJobRunning(job);
      sendTranscribeProgress(job, chunks.length, sendEvent);
      const chunkPath = chunks[index];

      if (hasCompletedChunk(job, index)) {
        const transcript = rebuildTranscript(job, chunks.length);
        updateCheckpoint(job, {
          id: job.id,
          sourceUrl: videoUrl,
          title: info.title,
          asrModel: ASR_MODEL_NAME,
          totalChunks: chunks.length,
          completedChunks: countCompletedChunks(job, chunks.length),
          lastCompletedChunk: getLastCompletedChunk(job, chunks.length),
          status: countCompletedChunks(job, chunks.length) === chunks.length ? "complete" : "transcribing",
          transcriptPath: job.transcriptPath
        });
        sendEvent({
          type: "partial",
          jobId: job.id,
          transcript,
          transcriptPath: job.transcriptPath
        });
        sendEvent({
          type: "status",
          step: "resume",
          message: `跳过已完成音频段 ${index + 1}/${chunks.length}。`,
          progress: Math.round((countCompletedChunks(job, chunks.length) / chunks.length) * 100)
        });
        sendTranscribeProgress(job, chunks.length, sendEvent);
        return;
      }

      sendEvent({
        type: "status",
        step: "transcribing",
        message: `正在识别音频段 ${index + 1}/${chunks.length}...`,
        progress: Math.round((countCompletedChunks(job, chunks.length) / chunks.length) * 100)
      });
      updateCheckpoint(job, {
        id: job.id,
        sourceUrl: videoUrl,
        title: info.title,
        asrModel: ASR_MODEL_NAME,
        totalChunks: chunks.length,
        completedChunks: countCompletedChunks(job, chunks.length),
        lastCompletedChunk: getLastCompletedChunk(job, chunks.length),
        currentChunk: index,
        status: "transcribing",
        transcriptPath: job.transcriptPath
      });
      const chunkStartedAt = Date.now();
      const piece = await transcribeChunkWithRetry({
        apiKey,
        chunkPath,
        job,
        index,
        totalChunks: chunks.length,
        sendEvent
      });

      saveChunkResult(job, index, piece);
      // Only a finished chunk is a trustworthy sample for the remaining-time estimate.
      job.run?.chunkDurations.push(Date.now() - chunkStartedAt);
      const transcript = rebuildTranscript(job, chunks.length);
      updateCheckpoint(job, {
        id: job.id,
        sourceUrl: videoUrl,
        title: info.title,
        asrModel: ASR_MODEL_NAME,
        totalChunks: chunks.length,
        lastCompletedChunk: index,
        completedChunks: countCompletedChunks(job, chunks.length),
        currentChunk: null,
        status: countCompletedChunks(job, chunks.length) === chunks.length ? "complete" : "transcribing",
        transcriptPath: job.transcriptPath
      });

      sendEvent({
        type: "partial",
        jobId: job.id,
        transcript,
        transcriptPath: job.transcriptPath
      });
      sendEvent({
        type: "status",
        step: piece.trim() ? "saved" : "no_speech",
        message: piece.trim() ? `已保存音频段 ${index + 1}/${chunks.length} 到 transcript.txt。`
          : `音频段 ${index + 1}/${chunks.length} 未识别到语音，已记录并继续。`,
        progress: Math.round((countCompletedChunks(job, chunks.length) / chunks.length) * 100)
      });
      sendTranscribeProgress(job, chunks.length, sendEvent);
    };

    let nextChunkIndex = 0;
    let firstChunkError = null;
    const lanes = Math.max(1, Math.min(asrConcurrency, chunks.length));
    await Promise.all(
      Array.from({ length: lanes }, async () => {
        while (!firstChunkError) {
          const index = nextChunkIndex;
          nextChunkIndex += 1;
          if (index >= chunks.length) {
            return;
          }
          try {
            await runChunk(index);
          } catch (error) {
            // Keep the first failure. Chunks this run already finished stay on
            // disk, so a retry resumes instead of paying for them again.
            firstChunkError = firstChunkError || error;
          }
        }
      })
    );

    if (firstChunkError) {
      throw firstChunkError;
    }

    const finalText = readTextFile(job.transcriptPath).trim();
    if (reserved) {
      billing.finish(currentUserId(), job.id, Boolean(finalText));
      reserved = false;
    }
    updateCheckpoint(job, {
      id: job.id,
      sourceUrl: videoUrl,
      title: info.title,
      asrModel: ASR_MODEL_NAME,
      totalChunks: chunks.length,
      completedChunks: chunks.length,
      lastCompletedChunk: chunks.length - 1,
      currentChunk: null,
      status: "complete",
      error: "",
      lastChunkError: "",
      completedAt: new Date().toISOString(),
      transcriptPath: job.transcriptPath
    });
    const readingState = await prepareReadingAfterTranscribe(job, sendEvent, progressController.signal);
    sendEvent({
      type: "done",
      jobId: job.id,
      title: info.title,
      sourceUrl: videoUrl,
      transcript: finalText,
      transcriptPath: job.transcriptPath,
      ...readingState,
      progress: 100
    });
    res.end();
  } catch (error) {
    const message = getErrorMessage(error);
    const stoppedError = stoppedJobError(job, error);

    if (stoppedError) {
      markCheckpointStopped(job);
      console.log(`Job ${job?.id || "unknown"} stopped by user request.`);
      finishStreamAsStopped(res, job?.id);
      return;
    }

    if (job?.checkpointPath) {
      const checkpoint = readJsonFile(job.checkpointPath);
      updateCheckpoint(job, {
        ...checkpoint,
        id: job.id,
        status: "failed",
        failedAt: new Date().toISOString(),
        error: message,
        transcriptPath: job.transcriptPath
      });
    }

    if (!res.headersSent) {
      return sendJson(res, 500, { error: message });
    }

    if (!res.writableEnded && !res.destroyed) {
      res.write(`${JSON.stringify({ type: "error", error: message })}\n`);
    }
    res.end();
  } finally {
    if (reserved) billing.finish(currentUserId(), job.id, false);
    endJobRun(job);
    if (acquiredRun && job) {
      activeJobRuns.delete(job.id);
    }
  }
}

function assertQueueCapacity(count) {
  const pending = ownTasks().filter(task => ["queued", "resolving", "running"].includes(task.state)).length;
  if (pending + count > limits.pendingTasks) throw Object.assign(new Error(`最多保留 ${limits.pendingTasks} 个待处理任务，请等待部分任务完成。`), { statusCode: 429 });
  const stats = fs.statfsSync(APP_DATA_DIR);
  if (Number(stats.bavail) * Number(stats.bsize) < 2 * 1024 ** 3) throw Object.assign(new Error("服务器可用磁盘不足 2GB，已暂停接收新任务。"), { statusCode: 507 });
}

async function handleEnqueue(req, res) {
  const userId = currentUserId();
  if (SERVER_MODE && enqueueing.has(userId)) return sendJson(res, 429, { error: "正在解析上一条链接，请稍后添加。" });
  if (SERVER_MODE) enqueueing.add(userId);
  try {
    const body = await readJson(req);
    const videoUrl = String(body.url || "").trim();
    const parsed = new URL(videoUrl);
    if (!["https:", "http:"].includes(parsed.protocol)) throw new Error("请输入有效的视频链接。");
    if (!isConfiguredApiKey(ASR_API_KEY)) throw new Error("请先配置 ASR_API_KEY 和 ASR_BASE_URL。");
    assertRequiredCommands(["yt-dlp", "ffmpeg", "ffprobe"]);
    assertVideoUrl(videoUrl);
    const existing = ownTasks().find(task => task.url === videoUrl &&
      ["queued", "resolving", "running"].includes(task.state));
    if (existing) return sendJson(res, 200, { tasks: [existing], duplicates: 1 });
    if (billing && !billing.lots(userId).some(lot => lot.available > 0) &&
        !readTextFile(createJob(videoUrl).transcriptPath).trim()) {
      return sendJson(res, 402, { error: "没有可用转写积分，请先在账号中购买分钟包。" });
    }
    if (SERVER_MODE) assertQueueCapacity(1);
    const entries = await fetchPlaylistEntries(videoUrl);
    const candidates = entries || [{ url: videoUrl }];
    if (SERVER_MODE) {
      if (candidates.length > limits.playlist) throw Object.assign(new Error(`每次最多添加 ${limits.playlist} 个视频，请拆分合集。`), { statusCode: 400 });
      candidates.forEach(entry => assertVideoUrl(entry.url));
      const newCount = candidates.filter(entry => !ownTasks().some(task => task.url === entry.url && ["queued", "resolving", "running"].includes(task.state))).length;
      assertQueueCapacity(newCount);
      accounts.consume(userId, "tasks", newCount, limits.dailyTasks);
    }
    const added = [];
    let duplicates = 0;
    for (const entry of candidates) {
      const job = createJob(entry.url);
      let title = entry.title;
      if (!title) {
        const info = await getJobVideoInfo(entry.url, job);
        title = info.title === "Untitled Video" ? "" : info.title;
        if (title) {
          fs.mkdirSync(job.dir, { recursive: true });
          writeJsonFile(job.metadataPath, { ...readJsonFile(job.metadataPath), ...info, sourceUrl: entry.url });
        }
      }
      const result = taskQueue.add({ url: entry.url, title, jobId: job.id, ...(SERVER_MODE ? { userId } : {}) });
      added.push(result.task);
      if (result.duplicate) duplicates++;
    }
    return sendJson(res, 200, { tasks: added, duplicates });
  } catch (error) {
    return sendJson(res, error.statusCode || 400, { error: getErrorMessage(error) });
  } finally { if (SERVER_MODE) enqueueing.delete(userId); }
}

async function runQueuedTranscription(task, onEvent, signal) {
  signal.throwIfAborted();
  const request = Readable.from([Buffer.from(JSON.stringify({ url: task.url }))]);
  request.queueSignal = signal;
  let buffer = "";
  let outcome = null;
  const response = new Writable({
    write(chunk, encoding, callback) {
      try {
        buffer += chunk.toString();
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (event.type === "done" || event.type === "error" || event.type === "stopped") outcome = event;
          onEvent(event);
        }
        callback();
      } catch (error) { callback(error); }
    }
  });
  response.headersSent = false;
  response.writeHead = () => { response.headersSent = true; return response; };
  response.setHeader = () => {};
  await handleTranscribe(request, response);
  await finished(response);
  signal.throwIfAborted();
  if (!outcome || outcome.type !== "done") {
    const detail = outcome?.error || outcome?.message ||
      (buffer ? JSON.parse(buffer).error : "任务连接结束，但未完成转写。");
    throw new Error(detail);
  }
}

async function handlePlaylistCheck(req, res) {
  try {
    const body = await readJson(req);
    const videoUrl = String(body.url || "").trim();

    if (!videoUrl) {
      return sendJson(res, 400, { error: "Please provide a URL." });
    }

    assertRequiredCommands(["yt-dlp"]);
    const entries = await fetchPlaylistEntries(videoUrl);

    if (entries && entries.length > 1) {
      return sendJson(res, 200, { isPlaylist: true, count: entries.length, entries });
    }

    return sendJson(res, 200, { isPlaylist: false });
  } catch (error) {
    return sendJson(res, 200, { isPlaylist: false, error: getErrorMessage(error) });
  }
}

async function handleBatchTranscribe(req, res) {
  let batchDir = null;

  try {
    const body = await readJson(req);
    const playlistUrl = String(body.url || "").trim();
    const apiKey = ASR_API_KEY;

    if (!playlistUrl) {
      return sendJson(res, 400, { error: "Please provide a playlist URL." });
    }

    if (!isConfiguredApiKey(apiKey)) {
      return sendJson(res, 500, { error: "请在本机 .env 中配置 ASR_API_KEY（百炼通用 Key）和 ASR_BASE_URL。" });
    }

    assertRequiredCommands(["yt-dlp", "ffmpeg", "ffprobe"]);

    const batchId = crypto.createHash("sha256").update(`batch:${playlistUrl}`).digest("hex").slice(0, 16);
    batchDir = path.join(JOBS_ROOT, `batch-${batchId}`);
    fs.mkdirSync(batchDir, { recursive: true });

    res.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive"
    });

    const progressController = new AbortController();
    res.once("close", () => progressController.abort());
    const sendEvent = (payload) => {
      if (res.writableEnded || res.destroyed) return;
      try { res.write(`${JSON.stringify(payload)}\n`); } catch {}
    };

    sendEvent({
      type: "batch-start",
      step: "fetching-playlist",
      message: "正在解析合集视频列表...",
      batchId
    });

    const entries = await fetchPlaylistEntries(playlistUrl);

    if (!entries || entries.length === 0) {
      sendEvent({ type: "error", error: "未找到合集视频，请确认链接是否为合集/播放列表。" });
      return res.end();
    }

    sendEvent({
      type: "batch-info",
      totalVideos: entries.length,
      batchId,
      message: `找到 ${entries.length} 个视频，开始处理...`
    });

    writeJsonFile(path.join(batchDir, "manifest.json"), {
      batchId,
      sourceUrl: playlistUrl,
      totalVideos: entries.length,
      entries,
      createdAt: new Date().toISOString()
    });

    let completedVideos = 0;
    let batchStopped = false;

    for (let v = 0; v < entries.length; v++) {
      const entry = entries[v];
      const job = createJob(entry.url);
      const isLast = v === entries.length - 1;

      sendEvent({
        type: "batch-video-start",
        videoIndex: v,
        totalVideos: entries.length,
        videoTitle: entry.title,
        videoUrl: entry.url,
        message: `[${v + 1}/${entries.length}] ${entry.title}`
      });

      if (activeJobRuns.has(job.id)) {
        completedVideos++;
        sendEvent({
          type: "batch-video-error",
          jobId: job.id, videoIndex: v, totalVideos: entries.length,
          videoTitle: entry.title, videoUrl: entry.url,
          completedVideos, error: "该视频已有任务在处理中，跳过。",
          message: `[${v + 1}/${entries.length}] 跳过（已有任务在处理）：${entry.title}`
        });
        continue;
      }
      activeJobRuns.add(job.id);

      try {
        fs.mkdirSync(job.dir, { recursive: true });
        fs.mkdirSync(job.chunksDir, { recursive: true });
        fs.mkdirSync(job.resultsDir, { recursive: true });
        archivePreviousAsrResults(job);

        const wrappedSend = (payload) => {
          sendEvent({
            ...payload,
            batchVideoIndex: v,
            batchTotalVideos: entries.length
          });
        };

        updateCheckpoint(job, {
          id: job.id, sourceUrl: entry.url, asrModel: ASR_MODEL_NAME,
          chunkSeconds: MAX_CHUNK_SECONDS, status: "preparing", error: "", lastChunkError: ""
        });

        const existingTranscript = readTextFile(job.transcriptPath);
        if (existingTranscript) {
          wrappedSend({ type: "partial", transcript: existingTranscript, transcriptPath: job.transcriptPath });
        }

        beginJobRun(job);
        const info = await prepareAudio(entry.url, job, wrappedSend);
        wrappedSend({ type: "status", step: "downloaded", message: `已下载：${info.title}` });

        const metadata = {
          id: job.id, sourceUrl: entry.url, title: info.title,
          uploader: info.uploader || "", asrModel: ASR_MODEL_NAME,
          chatModel: CHAT_MODEL_NAME, chunkSeconds: MAX_CHUNK_SECONDS,
          updatedAt: new Date().toISOString(), transcriptPath: job.transcriptPath
        };
        writeJsonFile(job.metadataPath, metadata);

        const chunks = await splitAudio(info.audioPath, job, wrappedSend);
        wrappedSend({ type: "status", step: "chunks_ready", message: `已切成 ${chunks.length} 段` });

        for (let index = 0; index < chunks.length; index++) {
          assertJobRunning(job);
          sendTranscribeProgress(job, chunks.length, wrappedSend);
          const chunkPath = chunks[index];

          if (hasCompletedChunk(job, index)) {
            const transcript = rebuildTranscript(job, chunks.length);
            wrappedSend({ type: "partial", jobId: job.id, transcript, transcriptPath: job.transcriptPath });
            wrappedSend({ type: "status", step: "resume", message: `跳过已完成段 ${index + 1}/${chunks.length}`, progress: Math.round(((index + 1) / chunks.length) * 100) });
            sendTranscribeProgress(job, chunks.length, wrappedSend);
            continue;
          }

          wrappedSend({ type: "status", step: "transcribing", message: `识别段 ${index + 1}/${chunks.length}...`, progress: Math.round((index / chunks.length) * 100) });

          const chunkStartedAt = Date.now();
          const piece = await transcribeChunkWithRetry({
            apiKey, chunkPath, job, index, totalChunks: chunks.length, sendEvent: wrappedSend
          });

          saveChunkResult(job, index, piece);
          job.run?.chunkDurations.push(Date.now() - chunkStartedAt);
          const transcript = rebuildTranscript(job, chunks.length);
          wrappedSend({ type: "partial", jobId: job.id, transcript, transcriptPath: job.transcriptPath });
          wrappedSend({ type: "status", step: piece.trim() ? "saved" : "no_speech",
            message: piece.trim() ? `已保存段 ${index + 1}/${chunks.length}`
              : `音频段 ${index + 1}/${chunks.length} 未识别到语音，已记录并继续。`,
            progress: Math.round(((index + 1) / chunks.length) * 100) });
          sendTranscribeProgress(job, chunks.length, wrappedSend);
        }

        const finalText = readTextFile(job.transcriptPath).trim();
        updateCheckpoint(job, {
          id: job.id, sourceUrl: entry.url, title: info.title, asrModel: ASR_MODEL_NAME,
          totalChunks: chunks.length, completedChunks: chunks.length,
          lastCompletedChunk: chunks.length - 1, currentChunk: null,
          status: "complete", error: "", lastChunkError: "",
          completedAt: new Date().toISOString(), transcriptPath: job.transcriptPath
        });
        const readingState = await prepareReadingAfterTranscribe(job, wrappedSend, progressController.signal);

        completedVideos++;
        sendEvent({
          type: "batch-video-done",
          jobId: job.id, videoIndex: v, totalVideos: entries.length,
          videoTitle: info.title, videoUrl: entry.url,
          completedVideos, transcript: finalText,
          transcriptPath: job.transcriptPath,
          ...readingState,
          message: `[${v + 1}/${entries.length}] 完成：${info.title}`
        });

        // A stop pressed during the reading stage is swallowed by that stage's own
        // error handling, so the batch has to notice it or it would keep going.
        if (job.run?.stopped) {
          batchStopped = true;
          sendEvent(stoppedEventPayload(job.id));
        }
      } catch (videoError) {
        const stoppedError = stoppedJobError(job, videoError);
        if (stoppedError) {
          // One stop cancels the whole batch: this video keeps its completed chunks
          // and the videos that never started are left for a later submit.
          markCheckpointStopped(job);
          batchStopped = true;
          console.log(`Batch ${batchId} stopped by user request at video ${v + 1}/${entries.length}.`);
          sendEvent(stoppedEventPayload(job.id));
        } else {
          const errorMsg = getErrorMessage(videoError);
          completedVideos++;
          sendEvent({
            type: "batch-video-error",
            jobId: job.id, videoIndex: v, totalVideos: entries.length,
            videoTitle: entry.title, videoUrl: entry.url,
            completedVideos, error: errorMsg,
            message: `[${v + 1}/${entries.length}] 失败：${entry.title} — ${errorMsg}`
          });
        }
      } finally {
        endJobRun(job);
        activeJobRuns.delete(job.id);
      }

      if (batchStopped) {
        writeBatchCheckpoint(batchDir, {
          batchId, sourceUrl: playlistUrl, totalVideos: entries.length,
          completedVideos, videoIndex: v
        });
        break;
      }
    }

    if (batchStopped) {
      res.end();
      return;
    }

    sendEvent({
      type: "batch-done",
      batchId, totalVideos: entries.length,
      completedVideos, message: `合集处理完成：${completedVideos}/${entries.length} 个视频`
    });
    res.end();
  } catch (error) {
    if (error instanceof JobStoppedError) {
      // A stop outside the per-video loop still ends the stream as a stop, not a 500.
      console.log(`Batch ${batchDir ? path.basename(batchDir) : "unknown"} stopped by user request.`);
      return finishStreamAsStopped(res, error.jobId);
    }
    const message = getErrorMessage(error);
    if (!res.headersSent) {
      return sendJson(res, 500, { error: message });
    }
    if (!res.writableEnded && !res.destroyed) {
      res.write(`${JSON.stringify({ type: "error", error: message })}\n`);
    }
    res.end();
  }
}

// Stop answers as soon as the run controllers are aborted; the job's own stream
// then reports the stopped event together with the preserved checkpoint.
// An idle or unknown jobId is a no-op, never an error: the button may be clicked
// after the job already finished.
async function handleStop(req, res) {
  try {
    // A malformed body is treated like an empty one: stop must never be a 500.
    const body = await readJson(req).catch(() => ({}));
    const reason = String(body.reason || "").trim() || JOB_STOPPED_MESSAGE;

    if (SERVER_MODE) {
      const ids = new Set(ownTasks().map(task => task.jobId));
      const target = String(body.jobId || "").trim().toLowerCase();
      if (!body.all && !ids.has(target)) return sendJson(res, 404, { error: "任务不存在。" });
      const stopped = [];
      for (const task of ownTasks()) {
        if ((body.all || task.jobId === target) && ["queued", "resolving", "running"].includes(task.state)) {
          taskQueue.cancel(task.id); stopped.push(task.jobId);
        }
      }
      return sendJson(res, 200, { stopped });
    }
    if (body.all === true) {
      return sendJson(res, 200, { stopped: stopAllJobRuns(reason) });
    }

    // Hash ids are canonical lowercase, matching getJobById.
    const jobId = String(body.jobId || "").trim().toLowerCase();
    const stopped = jobId ? stopJobRun(jobId, reason) : "";
    return sendJson(res, 200, { stopped: stopped ? [stopped] : [] });
  } catch (error) {
    return sendJson(res, 500, { error: getErrorMessage(error) });
  }
}

async function handleAsk(req, res) {
  const controller = new AbortController();
  const disconnect = () => { if (!res.writableEnded) controller.abort(new Error("问答请求已取消。")); };
  let streaming = false;
  const sendAnswerEvent = event => { if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`); };
  try {
    const body = await readJson(req);
    const apiKey = String(process.env.DASHSCOPE_API_KEY || "").trim();
    const question = String(body.question || "").trim();
    const sourceUrl = String(body.url || "").trim();
    const jobId = String(body.jobId || "").trim();

    if (!isConfiguredApiKey(apiKey)) {
      return sendJson(res, 500, { error: "Missing DASHSCOPE_API_KEY in .env." });
    }

    if (!question) {
      return sendJson(res, 400, { error: "Please provide a question." });
    }

    const job = jobId ? getJobById(jobId) : sourceUrl ? createJob(sourceUrl) : null;
    if (!job || !fs.existsSync(job.transcriptPath)) {
      return sendJson(res, 404, { error: "还没有找到可用文稿，请先完成一次转写。" });
    }

    const transcript = readTextFile(job.transcriptPath).trim();
    if (!transcript) {
      return sendJson(res, 400, { error: "文稿为空，请先完成转写。" });
    }

    const metadata = readJsonFile(job.metadataPath);
    if (shuttingDown) return sendJson(res, 503, { error: "应用正在退出，请重新打开后提问。" });
    controller.userId = currentUserId();
    activeQaRuns.add(controller);
    res.on("close", disconnect);
    streaming = body.stream === true;
    if (streaming) {
      res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
      res.flushHeaders();
    }
    const answer = await askAboutTranscript({
      apiKey,
      question,
      history: body.history,
      transcript,
      title: metadata.title || "未命名视频",
      sourceUrl: metadata.sourceUrl || sourceUrl || "",
      signal: controller.signal,
      onDelta: streaming ? text => sendAnswerEvent({ type: "answer-delta", text }) : undefined
    });

    if (streaming) {
      sendAnswerEvent({ type: "answer-done", answer, jobId: job.id });
      return res.end();
    }
    sendJson(res, 200, {
      answer,
      jobId: job.id,
      transcriptPath: job.transcriptPath
    });
  } catch (error) {
    if (res.destroyed) return;
    if (streaming) {
      sendAnswerEvent({ type: "error", error: getErrorMessage(error) });
      return res.end();
    }
    sendJson(res, error.code === "MODEL_TIMEOUT" ? 504 : 500, { error: getErrorMessage(error) });
  } finally {
    activeQaRuns.delete(controller);
    res.removeListener("close", disconnect);
  }
}

function getReadingState(job, transcript = readTextFile(job.transcriptPath)) {
  const sourceHash = getTranscriptHash(transcript);
  const reading = readJsonFile(job.readingPath);
  const state = readJsonFile(job.readingStatePath);
  if (transcript.trim() && reading.version === 1 && reading.sourceHash === sourceHash && Array.isArray(reading.sections) && reading.sections.length) {
    const readingProgress = state.sourceHash === sourceHash && state.status === "ready" && state.readingProgress?.percent === 100
      ? state.readingProgress : { percent: 100 };
    return { reading, readingStatus: "ready", readingError: "", readingProgress };
  }
  const run = activeReadingRuns.get(job.id);
  if (run?.sourceHash === sourceHash) {
    return { reading: null, readingStatus: "generating", readingError: "", readingProgress: run.progress, readingPartial: run.partial || null };
  }
  if (state.sourceHash !== sourceHash) {
    return { reading: null, readingStatus: "missing", readingError: "" };
  }
  const interrupted = state.status === "generating";
  return {
    reading: null,
    readingStatus: interrupted || state.status === "failed" ? "failed" : "missing",
    readingError: interrupted ? "上次主题整理已中断，可以重新生成；逐字稿不受影响。" : state.error || ""
  };
}

// A disconnected/throwing observer must not cancel the shared model request or
// prevent other subscribers from receiving the same batch completion.
function notifyReadingSubscriber(run, subscriber) {
  try {
    Promise.resolve(subscriber({ ...run.progress })).catch(() => run.subscribers.delete(subscriber));
  } catch {
    run.subscribers.delete(subscriber);
  }
}

async function generateReadingForJob(job, { onProgress, onBatch, signal } = {}) {
  const transcript = readTextFile(job.transcriptPath).trim();
  if (!transcript) throw new Error("文稿为空，请先完成转写。");
  const cached = getReadingState(job, transcript);
  if (cached.reading) {
    if (onProgress && !signal?.aborted) {
      try { await onProgress({ ...cached.readingProgress }); } catch { /* Observer only. */ }
    }
    return cached.reading;
  }
  if (shuttingDown) throw new Error("应用正在退出，请重新打开后生成主题阅读版。");
  const sourceHash = getTranscriptHash(transcript);
  let run = activeReadingRuns.get(job.id);
  if (run && run.sourceHash !== sourceHash) throw new Error("文稿内容已变化，请等待当前整理结束后重新生成。");
  if (!run) {
    const apiKey = String(process.env.DASHSCOPE_API_KEY || "").trim();
    const metadata = readJsonFile(job.metadataPath);
    const controller = new AbortController();
    run = { controller, sourceHash, progress: { percent: null }, partial: null, subscribers: new Set(), promise: null };
    const publish = (progress, status = "generating") => {
      controller.signal.throwIfAborted();
      // All batches may be validated, but saving/hash verification is still pending.
      const next = status === "ready" ? progress : { ...progress, percent: Math.min(99, progress.percent) };
      if (JSON.stringify(run.progress) === JSON.stringify(next)) return;
      writeJsonFile(job.readingStatePath, {
        sourceHash, status, readingProgress: next, updatedAt: new Date().toISOString()
      });
      run.progress = next;
      for (const subscriber of run.subscribers) notifyReadingSubscriber(run, subscriber);
    };
    // Register before invoking progress callbacks so concurrent callers share the
    // same promise, controller, counts, and hash even during the first batch.
    activeReadingRuns.set(job.id, run);
    run.promise = Promise.resolve().then(async () => {
      try {
        writeJsonFile(job.readingStatePath, {
          sourceHash, status: "generating", readingProgress: run.progress, updatedAt: new Date().toISOString()
        });
        controller.signal.throwIfAborted();
        if (!isConfiguredApiKey(apiKey)) throw new Error("未配置模型 API Key，逐字稿已保留，可配置后重试主题整理。");
        const reading = await createReadingDocument({
          transcript,
          title: metadata.title || "未命名视频",
          sourceUrl: metadata.sourceUrl || "",
          model: CHAT_MODEL_NAME,
          batchLength: READING_BATCH_LENGTH,
          onProgress: (progress) => publish(progress),
          onBatch: (partial) => {
            // Validated batches only; the finished document still decides what is saved.
            run.partial = partial;
            return onBatch ? onBatch(partial) : undefined;
          },
          requestModel: (messages) => callDashScopeChat(apiKey, {
            model: CHAT_MODEL_NAME, messages, stream: true
          }, { signal: controller.signal })
        });
        controller.signal.throwIfAborted();
        if (getTranscriptHash(readTextFile(job.transcriptPath)) !== sourceHash) {
          throw new Error("文稿内容已变化，请重新生成主题阅读版。");
        }
        writeTextFileAtomic(job.readingMarkdownPath, toReadingMarkdown(reading));
        writeJsonFile(job.readingPath, reading);
        publish({ ...run.progress, percent: 100 }, "ready");
        return reading;
      } catch (error) {
        writeJsonFile(job.readingStatePath, {
          sourceHash, status: "failed", readingProgress: run.progress,
          error: getErrorMessage(error), updatedAt: new Date().toISOString()
        });
        throw error;
      } finally {
        run.subscribers.clear();
        if (activeReadingRuns.get(job.id) === run) activeReadingRuns.delete(job.id);
      }
    });
  }
  // Use a per-caller wrapper: removing one subscriber must not remove another
  // caller that happens to pass the same callback function.
  const subscriber = onProgress ? (progress) => onProgress(progress) : null;
  const unsubscribe = () => run.subscribers.delete(subscriber);
  if (subscriber && !signal?.aborted) {
    run.subscribers.add(subscriber);
    signal?.addEventListener("abort", unsubscribe, { once: true });
    notifyReadingSubscriber(run, subscriber);
  }
  try {
    return await run.promise;
  } finally {
    unsubscribe();
    signal?.removeEventListener("abort", unsubscribe);
  }
}

async function prepareReadingAfterTranscribe(job, sendEvent, signal) {
  if (!readTextFile(job.transcriptPath).trim()) {
    sendEvent({ type: "reading-status", jobId: job.id, readingStatus: "missing",
      message: "音频识别已完成，未识别到可转写的语音。" });
    return { reading: null, readingStatus: "missing", readingError: "" };
  }
  sendEvent({
    type: "reading-status", jobId: job.id, readingStatus: "generating",
    message: "逐字稿已保存，正在整理主题、重点和目录..."
  });
  try {
    const reading = await generateReadingForJob(job, {
      signal,
      onProgress: (progress) => sendStageProgress(job, sendEvent, "reading", progress),
      onBatch: (partial) => sendEvent({
        type: "reading-status", jobId: job.id, readingStatus: "generating", readingPartial: partial
      })
    });
    sendEvent({ type: "reading-status", jobId: job.id, readingStatus: "ready", message: "主题阅读版已保存。" });
    return { reading, readingStatus: "ready", readingError: "" };
  } catch (error) {
    const readingError = getErrorMessage(error);
    sendEvent({
      type: "reading-status", jobId: job.id, readingStatus: "failed", readingError,
      message: "主题整理暂未完成，逐字稿已保留，可以稍后重试。"
    });
    return { reading: null, readingStatus: "failed", readingError };
  }
}

async function handleReading(req, res) {
  try {
    const body = await readJson(req);
    const jobId = String(body.jobId || "").trim();
    const sourceUrl = String(body.url || "").trim();
    const job = jobId ? getJobById(jobId) : sourceUrl ? createJob(sourceUrl) : null;
    if (!job) return sendJson(res, 400, { error: "请提供视频链接或任务 ID。" });
    if (!fs.existsSync(job.transcriptPath)) return sendJson(res, 404, { error: "还没有文稿，请先完成转写。" });
    if (readJsonFile(job.checkpointPath).status !== "complete") {
      return sendJson(res, 409, { error: "请等待逐字稿转写完成后再生成主题阅读版。" });
    }
    const reading = await generateReadingForJob(job);
    return sendJson(res, 200, { jobId: job.id, reading, readingStatus: "ready", readingError: "" });
  } catch (error) {
    return sendJson(res, 500, { error: getErrorMessage(error) });
  }
}

function translationHttpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function resolveTranslationTarget(input) {
  let targetLanguage;
  try { targetLanguage = normalizeTargetLanguage(input.targetLanguage); }
  catch { throw translationHttpError(400, "Choose a supported translation language."); }
  const jobId = String(input.jobId || "").trim();
  const sourceUrl = String(input.url || "").trim();
  let job;
  if (jobId) job = getJobById(jobId);
  else if (sourceUrl) {
    try {
      const parsed = new URL(sourceUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
      job = createJob(sourceUrl);
    } catch { throw translationHttpError(400, "Provide a valid video URL or job ID."); }
  }
  if (!job) throw translationHttpError(400, "Provide a valid video URL or job ID.");
  if (!fs.existsSync(job.transcriptPath)) throw translationHttpError(404, "No saved transcript was found.");
  return { job, targetLanguage };
}

function translationPaths(job, targetLanguage) {
  const language = normalizeTargetLanguage(targetLanguage);
  const prefix = path.join(job.dir, "translations", language);
  return { document: `${prefix}.json`, state: `${prefix}.state.json`,
    partial: `${prefix}.partial.json`, markdown: `${prefix}.md`, bilingual: `${prefix}.bilingual.md` };
}

function translationRunKey(job, targetLanguage) { return `${job.id}:${targetLanguage}`; }

function validTranslationParagraphs(paragraphs, transcript, partial = false) {
  if (!Array.isArray(paragraphs)) return false;
  let source;
  try { source = splitTranscript(transcript); } catch { return false; }
  if (partial ? paragraphs.length > source.length : paragraphs.length !== source.length) return false;
  return paragraphs.every((item, index) => item && item.id === `p-${index + 1}` && item.sourceText === source[index]
    && typeof item.translatedText === "string"
    && (source[index].trim() ? Boolean(item.translatedText.trim()) : item.translatedText === source[index]));
}

function getTranslationState(job, targetLanguage) {
  const paths = translationPaths(job, targetLanguage);
  const transcript = readTextFile(job.transcriptPath);
  const sourceHash = getTranscriptHash(transcript);
  const translation = readJsonFile(paths.document);
  const state = readJsonFile(paths.state);
  const base = { jobId: job.id, targetLanguage, translation: null,
    translationStatus: "missing", translationError: "", translationProgress: { percent: 0, completed: 0, total: 0 } };
  // The source bodies belong to the application, never to the model response.
  const paragraphs = translation.paragraphs;
  const validDocument = transcript.trim() && translation.version === 1 && translation.sourceHash === sourceHash
    && translation.targetLanguage === targetLanguage && validTranslationParagraphs(paragraphs, transcript);
  if (validDocument) {
    return { ...base, translation, translationStatus: "ready",
      translationProgress: { percent: 100, completed: paragraphs.length, total: paragraphs.length } };
  }
  const run = activeTranslationRuns.get(translationRunKey(job, targetLanguage));
  if (run?.sourceHash === sourceHash) {
    return { ...base, translationStatus: "generating", translationProgress: run.progress };
  }
  if (state.sourceHash !== sourceHash || state.targetLanguage !== targetLanguage) return base;
  if (["generating", "failed"].includes(state.status)) {
    return { ...base, translationStatus: "failed", translationProgress: state.translationProgress || base.translationProgress,
      translationError: state.status === "generating" ? "Translation interrupted. Retry to resume from saved progress."
        : state.error || "Translation failed. Retry to resume from saved progress." };
  }
  return base;
}

async function generateTranslationForJob(job, targetLanguage) {
  const transcript = readTextFile(job.transcriptPath);
  if (!transcript.trim()) throw translationHttpError(400, "The transcript is empty. Transcribe speech before translating.");
  if (readJsonFile(job.checkpointPath).status !== "complete") {
    throw translationHttpError(409, "Wait for transcription to finish before translating.");
  }
  if (shuttingDown) throw translationHttpError(503, "The app is closing. Reopen it to resume translation.");
  const cached = getTranslationState(job, targetLanguage);
  if (cached.translationStatus === "ready") return cached.translation;
  const sourceHash = getTranscriptHash(transcript);
  const key = translationRunKey(job, targetLanguage);
  let run = activeTranslationRuns.get(key);
  if (run && run.sourceHash !== sourceHash) throw translationHttpError(409, "The transcript changed. Stop the earlier translation before retrying.");
  if (run?.controller.signal.aborted) throw translationHttpError(409, "Translation is stopping. Retry shortly.");
  if (!run) {
    if (activeTranslationRuns.size >= 2) throw translationHttpError(429, "Two translations are already running. Wait or stop one before starting another.");
    const paths = translationPaths(job, targetLanguage);
    const metadata = readJsonFile(job.metadataPath);
    const controller = new AbortController();
    run = { controller, sourceHash, progress: { percent: 0, completed: 0, total: 0 }, promise: null };
    activeTranslationRuns.set(key, run);
    const assertCurrent = () => {
      controller.signal.throwIfAborted();
      if (getTranscriptHash(readTextFile(job.transcriptPath)) !== sourceHash) {
        throw new Error("The transcript changed during translation. Translate the updated transcript again.");
      }
    };
    const publish = (progress, status = "generating") => {
      assertCurrent();
      const next = { ...progress, percent: status === "ready" ? 100 : Math.min(99, progress.percent || 0) };
      writeJsonFile(paths.state, { sourceHash, targetLanguage, status, translationProgress: next, updatedAt: new Date().toISOString() });
      run.progress = next;
    };
    run.promise = Promise.resolve().then(async () => {
      try {
        publish(run.progress);
        const apiKey = String(process.env.DASHSCOPE_API_KEY || "").trim();
        if (!isConfiguredApiKey(apiKey)) throw new Error("Configure a model API key before translating. The original transcript is saved.");
        const partial = readJsonFile(paths.partial);
        const previousParagraphs = partial.version === 1 && partial.sourceHash === sourceHash
          && partial.targetLanguage === targetLanguage && partial.model === CHAT_MODEL_NAME
          && validTranslationParagraphs(partial.paragraphs, transcript, true) ? partial.paragraphs : [];
        const translation = await createTranslationDocument({
          transcript, title: metadata.title || "Video transcript", sourceUrl: metadata.sourceUrl || "",
          targetLanguage, model: CHAT_MODEL_NAME, previousParagraphs,
          requestModel: messages => {
            assertCurrent();
            return callDashScopeChat(apiKey, { model: CHAT_MODEL_NAME, messages, stream: true, max_tokens: 8192 },
              { signal: controller.signal });
          },
          onProgress: progress => publish(progress),
          onBatch: paragraphs => {
            assertCurrent();
            writeJsonFile(paths.partial, { version: 1, sourceHash, targetLanguage, model: CHAT_MODEL_NAME,
              paragraphs, updatedAt: new Date().toISOString() });
          }
        });
        assertCurrent();
        writeTextFileAtomic(paths.markdown, toTranslationMarkdown(translation));
        writeTextFileAtomic(paths.bilingual, toTranslationMarkdown(translation, { bilingual: true }));
        writeJsonFile(paths.document, translation);
        publish({ completed: translation.paragraphs.length, total: translation.paragraphs.length, percent: 100 }, "ready");
        removeFileIfExists(paths.partial);
        return translation;
      } catch (error) {
        writeJsonFile(paths.state, { sourceHash, targetLanguage, status: "failed", translationProgress: run.progress,
          error: getErrorMessage(error), updatedAt: new Date().toISOString() });
        throw error;
      } finally {
        if (activeTranslationRuns.get(key) === run) activeTranslationRuns.delete(key);
      }
    });
  }
  return await run.promise;
}

async function handleTranslation(req, res, url) {
  let target;
  try {
    const input = req.method === "GET" ? Object.fromEntries(url.searchParams) : await readJson(req);
    target = resolveTranslationTarget(input);
    if (req.method === "POST") await generateTranslationForJob(target.job, target.targetLanguage);
    return sendJson(res, 200, getTranslationState(target.job, target.targetLanguage));
  } catch (error) {
    const state = target ? getTranslationState(target.job, target.targetLanguage) : {};
    return sendJson(res, error.statusCode || 500, { ...state, error: getErrorMessage(error) });
  }
}

async function handleTranslationCancel(req, res) {
  try {
    const { job, targetLanguage } = resolveTranslationTarget(await readJson(req));
    const run = activeTranslationRuns.get(translationRunKey(job, targetLanguage));
    if (run) {
      run.controller.abort(new Error("Translation stopped. Retry to resume from saved progress."));
      await run.promise.catch(() => {});
    }
    return sendJson(res, 200, getTranslationState(job, targetLanguage));
  } catch (error) {
    return sendJson(res, error.statusCode || 500, { error: getErrorMessage(error) });
  }
}

function handleJobStatus(url, res) {
  const sourceUrl = String(url.searchParams.get("url") || "").trim();
  const jobId = String(url.searchParams.get("jobId") || "").trim();
  const job = jobId ? getJobById(jobId) : sourceUrl ? createJob(sourceUrl) : null;

  if (!job) {
    return sendJson(res, 400, { error: "Please provide url or jobId." });
  }

  if (!fs.existsSync(job.dir)) {
    return sendJson(res, 404, { error: "还没有找到这个链接的本地任务。" });
  }

  return sendJson(res, 200, buildJobStatus(job));
}

function getPlatformLabel(videoUrl) {
  const platform = detectPlatform(videoUrl);
  const labels = {
    bilibili: "bilibili",
    youtube: "youtube",
    douyin: "douyin",
    xiaohongshu: "xiaohongshu",
    twitter: "twitter"
  };
  return labels[platform] || "web";
}

function downloadHistoryPath() {
  return SERVER_MODE ? path.join(DATA_DIR, "server", "downloads", `${currentUserId()}.jsonl`)
    : path.join(DATA_DIR, "download-history.jsonl");
}

async function handleDownload(url, res) {
  const sourceUrl = String(url.searchParams.get("url") || "").trim();
  const jobId = String(url.searchParams.get("jobId") || "").trim();
  const job = jobId ? getJobById(jobId) : sourceUrl ? createJob(sourceUrl) : null;

  if (!job) {
    return sendJson(res, 400, { error: "Please provide url or jobId." });
  }

  if (!fs.existsSync(job.transcriptPath)) {
    return sendJson(res, 404, { error: "还没有转写结果。" });
  }

  const metadata = readJsonFile(job.metadataPath);
  const title = (metadata && metadata.title) || "transcript";
  const uploader = (metadata && metadata.uploader) || "";
  const platform = getPlatformLabel((metadata && metadata.sourceUrl) || sourceUrl);
  const parts = [title, uploader, platform].filter(Boolean);
  const rawName = parts.join("-");
  const safeName = rawName.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, "_").slice(0, 120).toWellFormed();
  const format = url.searchParams.get("format");
  const readingFormat = format === "reading";
  const translationFormat = ["translation", "bilingual"].includes(format);
  let content = fs.readFileSync(job.transcriptPath, "utf-8");
  let translationLanguage = "";
  const pdfFormat = format === "pdf" || format === "raw-pdf";
  let pdfEdition;
  if (pdfFormat) {
    const checkpoint = readJsonFile(job.checkpointPath);
    if (!content.trim() || (checkpoint.status !== "complete" &&
        !(checkpoint.totalChunks > 0 && checkpoint.completedChunks >= checkpoint.totalChunks))) {
      return sendJson(res, 409, { error: "请先完成转写再导出 PDF。" });
    }
    if (SERVER_MODE) accounts.rate(`pdf:${currentUserId()}`, 10, 60000);
    const reading = format === "pdf" ? getReadingState(job, content).reading : null;
    pdfEdition = reading ? "pdf" : "raw-pdf";
    content = await renderTranscriptPdf({
      transcript: content, reading, title, uploader, platform, seconds: checkpoint.durationSeconds,
      sourceUrl: metadata.sourceUrl || checkpoint.sourceUrl || sourceUrl,
      english: url.searchParams.get("lang") === "en"
    });
  }
  if (readingFormat) {
    const { reading } = getReadingState(job, content);
    if (!reading) return sendJson(res, 404, { error: "主题阅读版尚未生成，请先生成后再下载。" });
    content = toReadingMarkdown(reading);
  }
  if (translationFormat) {
    try { translationLanguage = normalizeTargetLanguage(url.searchParams.get("targetLanguage")); }
    catch { return sendJson(res, 400, { error: "Choose a supported translation language." }); }
    const { translation } = getTranslationState(job, translationLanguage);
    if (!translation) return sendJson(res, 404, { error: "Translate this transcript into the selected language before downloading." });
    content = toTranslationMarkdown(translation, { bilingual: format === "bilingual" });
  }
  const fileName = pdfFormat ? `${safeName}-${pdfEdition === "pdf" ? "reading" : "transcript"}.pdf`
    : translationFormat ? `${safeName}-${translationLanguage}${format === "bilingual" ? "-bilingual" : ""}.md`
    : readingFormat ? `${safeName}-主题阅读版.md` : `${safeName}.txt`;
  const historyPath = downloadHistoryPath();
  res.once("finish", () => {
    try { appendDownload(historyPath, { jobId: job.id, title, uploader,
      sourceUrl: metadata.sourceUrl || sourceUrl, fileName,
      format: pdfFormat ? pdfEdition : translationFormat || readingFormat ? format : "raw",
      targetLanguage: translationLanguage }); }
    catch { console.error("下载已发送，但未能保存下载记录。请检查磁盘空间。"); }
  });
  res.writeHead(200, {
    "Content-Type": pdfFormat ? "application/pdf" : readingFormat || translationFormat ? "text/markdown; charset=utf-8" : "text/plain; charset=utf-8",
    "X-Video-Title": encodeURIComponent(String(metadata.title || "未命名视频").slice(0, 300).toWellFormed()),
    "Content-Disposition": `attachment; filename="${encodeURIComponent(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    ...(!SERVER_MODE ? { "Access-Control-Allow-Origin": "*" } : {})
  });
  res.end(content);
}

async function prepareAudio(videoUrl, job, sendEvent) {
  let existingSourcePath = findFirstFile(job.dir, /^source\.(m4a|mp3|webm|mp4|mkv|mov|m4v|wav|aac|opus)$/i);
  sendStageProgress(job, sendEvent, "download", { percent: null });

  if (fs.existsSync(job.audioPath) && await isValidMediaFile(job.audioPath, { requireCompleteContent: true })) {
    sendStageProgress(job, sendEvent, "download", { percent: 100 });
    sendStageProgress(job, sendEvent, "normalize", { percent: 100 });
    sendEvent({
      type: "status",
      step: "resume",
      message: "找到已有规范化音频，跳过下载。"
    });
    return {
      ...await getJobVideoInfo(videoUrl, job),
      sourcePath: existingSourcePath,
      audioPath: job.audioPath
    };
  }

  if (fs.existsSync(job.audioPath)) {
    sendEvent({
      type: "status",
      step: "resume",
      message: "找到未完成的音频文件，重新生成。"
    });
    removeFileIfExists(job.audioPath);
  }

  if (existingSourcePath && !await isValidMediaFile(existingSourcePath, { requireCompleteContent: true })) {
    sendEvent({
      type: "status",
      step: "resume",
      message: "找到未完成的源音频，重新下载。"
    });
    removeFileIfExists(existingSourcePath);
    existingSourcePath = "";
  }

  let sourcePath = existingSourcePath;
  if (!sourcePath && fs.existsSync(job.normalizedPath) &&
      await isValidMediaFile(job.normalizedPath, { requireCompleteContent: true })) {
    sourcePath = job.normalizedPath;
  }
  const outputTemplate = path.join(job.dir, "source.%(ext)s");

  if (!sourcePath) {
    sendEvent({
      type: "status",
      step: "download",
      message: "正在用 yt-dlp 提取音频..."
    });

    sourcePath = await downloadAudioWithYtDlp(videoUrl, outputTemplate, job, sendEvent);
  } else {
    sendEvent({
      type: "status",
      step: "resume",
      message: "找到已有源音频，跳过下载。"
    });
  }

  if (!sourcePath) {
    throw new Error("Could not find downloaded audio file.");
  }

  sendStageProgress(job, sendEvent, "download", { percent: 100 });
  const durationSeconds = await getMediaDuration(sourcePath);
  sendStageProgress(job, sendEvent, "normalize", { percent: durationSeconds > 0 ? 0 : null });
  const normalizationProgress = createFfmpegProgress(durationSeconds,
    progress => sendStageProgress(job, sendEvent, "normalize", progress));
  sendEvent({
    type: "status",
    step: "normalize",
    message: "正在用 ffmpeg 规范化音频..."
  });

  const normalizedTmpPath = path.join(job.dir, `audio.tmp-${process.pid}-${Date.now()}.mp3`);
  removeFileIfExists(normalizedTmpPath);
  await runCommand("ffmpeg", [
    "-y",
    "-i",
    sourcePath,
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "32k",
    normalizedTmpPath
  ], {
    cwd: job.dir,
    signal: job.run?.signal,
    ...normalizationProgress
  });

  if (!await isValidMediaFile(normalizedTmpPath, { requireCompleteContent: true })) {
    removeFileIfExists(normalizedTmpPath);
    throw new Error("Audio normalization completed but the output file is not readable.");
  }

  fs.renameSync(normalizedTmpPath, job.audioPath);
  sendStageProgress(job, sendEvent, "normalize", { percent: 100 });
  const videoInfo = await getJobVideoInfo(videoUrl, job);
  return {
    title: videoInfo.title,
    uploader: videoInfo.uploader,
    sourcePath,
    audioPath: job.audioPath
  };
}

async function splitAudio(audioPath, job, sendEvent) {
  sendStageProgress(job, sendEvent, "split", { percent: null });
  const durationSeconds = await getMediaDuration(audioPath);
  if (durationSeconds <= MAX_CHUNK_SECONDS) {
    writeChunksManifest(job, {
      kind: "audio",
      totalChunks: 1,
      chunkSeconds: MAX_CHUNK_SECONDS,
      durationSeconds,
      chunks: [path.basename(audioPath)],
      singleFile: true
    });
    sendStageProgress(job, sendEvent, "split", { percent: 100 });
    return [audioPath];
  }

  const reusableChunks = await getReusableChunks(job, durationSeconds);
  if (reusableChunks.length > 0) {
    sendStageProgress(job, sendEvent, "split", { percent: 100 });
    sendEvent({
      type: "status",
      step: "resume",
      message: `找到 ${reusableChunks.length} 个完整音频分段，跳过切分。`
    });
    return reusableChunks;
  }

  if (getExistingChunks(job).length > 0) {
    sendEvent({
      type: "status",
      step: "resume",
      message: "找到未完成的音频分段，重新切分。"
    });
  }

  sendEvent({
    type: "status",
    step: "split",
    message: `音频 ${Math.ceil(durationSeconds)} 秒，正在按 ${MAX_CHUNK_SECONDS} 秒切分...`
  });

  updateCheckpoint(job, {
    status: "splitting",
    durationSeconds,
    expectedChunks: Math.ceil(durationSeconds / MAX_CHUNK_SECONDS),
    chunkSeconds: MAX_CHUNK_SECONDS
  });

  const tempChunksDir = path.join(job.dir, `chunks.tmp-${process.pid}-${Date.now()}`);
  fs.mkdirSync(tempChunksDir, { recursive: true });

  try {
    const chunkPattern = path.join(tempChunksDir, "chunk-%03d.mp3");
    sendStageProgress(job, sendEvent, "split", { percent: 0 });
    const splittingProgress = createFfmpegProgress(durationSeconds,
      progress => sendStageProgress(job, sendEvent, "split", progress));
    await runCommand("ffmpeg", [
      "-y",
      "-i",
      audioPath,
      "-f",
      "segment",
      "-segment_time",
      String(MAX_CHUNK_SECONDS),
      "-reset_timestamps",
      "1",
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "32k",
      chunkPattern
    ], {
      cwd: job.dir,
      signal: job.run?.signal,
      ...splittingProgress
    });

    const chunkFiles = listChunkFiles(tempChunksDir);

    if (chunkFiles.length === 0) {
      throw new Error("Audio splitting completed but no chunk files were produced.");
    }

    for (const chunkFile of chunkFiles) {
      if (!await isValidMediaFile(chunkFile)) {
        throw new Error(`Audio splitting produced an unreadable chunk: ${path.basename(chunkFile)}`);
      }
    }

    cleanChunkFiles(job);
    fs.mkdirSync(job.chunksDir, { recursive: true });
    for (const chunkFile of chunkFiles) {
      fs.renameSync(chunkFile, path.join(job.chunksDir, path.basename(chunkFile)));
    }

    const finalChunks = getExistingChunks(job);
    writeChunksManifest(job, {
      kind: "audio",
      totalChunks: finalChunks.length,
      chunkSeconds: MAX_CHUNK_SECONDS,
      durationSeconds,
      chunks: finalChunks.map((chunkPath) => path.basename(chunkPath)),
      singleFile: false
    });

    sendStageProgress(job, sendEvent, "split", { percent: 100 });
    return finalChunks;
  } finally {
    fs.rmSync(tempChunksDir, { recursive: true, force: true });
  }
}

function sendStageProgress(job, sendEvent, stage, progress) {
  if (shuttingDown) return;
  const run = job?.run;
  if (run) {
    if (run.stage !== stage) {
      run.stage = stage;
      run.stageStartedAt = Date.now();
      run.stageAnchorPercent = null;
    }
    // A download switches from the video stream to the audio stream and the
    // percent restarts; re-anchor the clock so the estimate stays honest.
    const percent = Number(progress.percent);
    if (Number.isFinite(percent) && run.stageAnchorPercent !== null && percent < run.stageAnchorPercent) {
      run.stageStartedAt = Date.now();
    }
    if (Number.isFinite(percent)) run.stageAnchorPercent = percent;
  }
  sendEvent({ type: "stage-progress", jobId: job.id, stage, ...progress, ...estimateStageEta(run, progress) });
}

// "How much longer" is only ever answered from what this run actually measured:
// the mean wall-clock time of the chunks it transcribed itself, or the elapsed
// share of a stage that reports a real percentage. A stage with no denominator
// gets no number rather than an invented one.
function estimateStageEta(run, progress) {
  if (!run) return {};
  const now = Date.now();
  const total = Number(progress.total) > 0 ? Number(progress.total) : null;
  const completed = Number.isFinite(progress.completed) ? Number(progress.completed) : null;

  if (total && completed !== null) {
    const remaining = Math.max(0, total - completed);
    // Chunk timings only ever describe the stage that measured them: applying the
    // transcription rate to the reading batches would claim minutes per batch.
    if (run.stage === "transcribe" && run.chunkDurations.length) {
      const average = run.chunkDurations.reduce((sum, value) => sum + value, 0) / run.chunkDurations.length;
      // Chunks now run in parallel, so the wait is latency over lanes, not
      // latency times the remaining count. Defaults to 1 for older runs.
      const lanes = Number(run.asrConcurrency) > 0 ? Number(run.asrConcurrency) : 1;
      return { etaSeconds: Math.round(average * remaining / lanes / 1000), etaBasis: "chunk-rate" };
    }
    if (completed > 0) {
      const elapsed = Math.max(0, now - run.stageStartedAt);
      return { etaSeconds: Math.round(elapsed / completed * remaining / 1000), etaBasis: "stage-rate" };
    }
    return {};
  }

  const percent = Number(progress.percent);
  if (Number.isFinite(percent) && percent > 0) {
    const elapsed = Math.max(0, now - run.stageStartedAt);
    return { etaSeconds: Math.round(elapsed * (100 - percent) / percent / 1000), etaBasis: "stage-rate" };
  }
  return {};
}

class JobStoppedError extends Error {
  constructor(jobId) {
    super("已手动停止，已完成的部分都保留在本地。");
    this.name = "JobStoppedError";
    this.jobId = jobId;
  }
}

// One control per running job: the stop signal every child process and model
// request hangs off, plus the timings the remaining-time estimate needs.
function beginJobRun(job, externalSignal) {
  const controller = new AbortController();
  const run = {
    jobId: job.id,
    controller,
    signal: controller.signal,
    stopped: false,
    startedAt: Date.now(),
    stage: "",
    stageStartedAt: Date.now(),
    stageAnchorPercent: null,
    chunkDurations: []
  };
  job.run = run;
  activeJobControls.set(job.id, run);
  if (externalSignal) {
    const abort = () => stopJobRun(job.id, externalSignal.reason?.message || "已停止队列任务。");
    run.externalSignal = externalSignal;
    run.externalAbort = abort;
    if (externalSignal.aborted) abort();
    else externalSignal.addEventListener("abort", abort, { once: true });
  }
  return run;
}

function endJobRun(job) {
  const run = job?.run;
  if (!run) return;
  run.externalSignal?.removeEventListener("abort", run.externalAbort);
  if (activeJobControls.get(run.jobId) === run) activeJobControls.delete(run.jobId);
  job.run = null;
}

// Returns the jobId it actually stopped, or "" when nothing was running, so the
// stop route can report a list without inventing one.
function stopJobRun(jobId, reason) {
  const run = activeJobControls.get(jobId);
  const reading = activeReadingRuns.get(jobId);
  // The reading stage runs on its own controller and outlives the transcribe run
  // lookup, so stopping a job has to abort both or the model calls keep burning.
  if (reading) {
    reading.controller.abort(new Error(reason));
  }
  if (run) {
    run.stopped = true;
    run.stopReason = reason;
    // The abort listeners registered in runCommand kill the live child process;
    // aborting first means the pipeline unwinds as a stop rather than a failure.
    run.controller.abort(new JobStoppedError(jobId));
    return jobId;
  }
  return reading ? jobId : "";
}

function stopAllJobRuns(reason) {
  const stopped = [];
  for (const jobId of new Set([...activeJobControls.keys(), ...activeReadingRuns.keys()])) {
    const result = stopJobRun(jobId, reason);
    if (result) stopped.push(result);
  }
  return stopped;
}

function assertJobRunning(job) {
  if (job?.run?.stopped) throw new JobStoppedError(job.run.jobId);
}

// An aborted run can surface as the stop error, the signal's reason, or the HTTP
// client's own abort error; all three mean "the user pressed stop", never retry.
function stoppedJobError(job, error) {
  if (error instanceof JobStoppedError) return error;
  const run = job?.run;
  if (!(run?.stopped || run?.signal?.aborted)) return null;
  const reason = run.signal.reason;
  return reason instanceof Error ? reason : new JobStoppedError(run.jobId);
}

const JOB_STOPPED_MESSAGE = "已手动停止，已完成的部分都保留在本地。";

// The frontend keys on this exact event shape: a stop must never arrive as
// type "error", or the user cannot tell a cancel from a real failure.
function stoppedEventPayload(jobId) {
  return { type: "stopped", jobId: jobId || "", message: JOB_STOPPED_MESSAGE };
}

function finishStreamAsStopped(res, jobId) {
  const payload = stoppedEventPayload(jobId);

  if (!res.headersSent) {
    return sendJson(res, 200, payload);
  }

  if (!res.writableEnded && !res.destroyed) {
    res.write(`${JSON.stringify(payload)}\n`);
  }
  res.end();
}

// Stopping keeps every completed-chunk field: the resume contract (results/chunk-*.txt,
// chunks-manifest.json, checkpoint.json) decides where the next submit continues.
function markCheckpointStopped(job) {
  if (!job?.checkpointPath) return;
  const checkpoint = readJsonFile(job.checkpointPath);
  updateCheckpoint(job, {
    ...checkpoint,
    id: job.id,
    status: "stopped",
    currentChunk: null,
    error: "",
    stoppedAt: new Date().toISOString(),
    transcriptPath: job.transcriptPath
  });
}

function writeBatchCheckpoint(batchDir, { batchId, sourceUrl, totalVideos, completedVideos, videoIndex }) {
  if (!batchDir) return;
  writeJsonFile(path.join(batchDir, "checkpoint.json"), {
    batchId,
    sourceUrl,
    status: "stopped",
    totalVideos,
    completedVideos,
    stoppedVideoIndex: videoIndex,
    stoppedAt: new Date().toISOString()
  });
}


function sendTranscribeProgress(job, total, sendEvent) {
  sendStageProgress(job, sendEvent, "transcribe", countProgress(countCompletedChunks(job, total), total));
}

async function downloadVideo(videoUrl, job, sendEvent) {
  let existingSourcePath = findFirstFile(job.dir, /^source\.(mp4|mkv|webm|mov|m4v)$/i);
  sendStageProgress(job, sendEvent, "download", { percent: null });

  if (fs.existsSync(job.normalizedPath) && await isValidMediaFile(job.normalizedPath, { requireCompleteContent: true })) {
    sendStageProgress(job, sendEvent, "download", { percent: 100 });
    sendStageProgress(job, sendEvent, "normalize", { percent: 100 });
    sendEvent({
      type: "status",
      step: "resume",
      message: "Found existing normalized video, skipping download."
    });
    return {
      ...await getJobVideoInfo(videoUrl, job),
      sourcePath: existingSourcePath,
      videoPath: job.normalizedPath
    };
  }

  if (fs.existsSync(job.normalizedPath)) {
    sendEvent({
      type: "status",
      step: "resume",
      message: "Found incomplete normalized video, rebuilding it."
    });
    removeFileIfExists(job.normalizedPath);
  }

  if (existingSourcePath && !await isValidMediaFile(existingSourcePath, { requireCompleteContent: true })) {
    sendEvent({
      type: "status",
      step: "resume",
      message: "Found incomplete source video, downloading it again."
    });
    removeFileIfExists(existingSourcePath);
    existingSourcePath = "";
  }

  let sourcePath = existingSourcePath;
  const outputTemplate = path.join(job.dir, "source.%(ext)s");

  if (!sourcePath) {
    sendEvent({
      type: "status",
      step: "download",
      message: "Downloading video with yt-dlp..."
    });

    sourcePath = await downloadWithYtDlp(videoUrl, outputTemplate, job, sendEvent);
  } else {
    sendEvent({
      type: "status",
      step: "resume",
      message: "Found existing source video, skipping download."
    });
  }

  if (!sourcePath) {
    throw new Error(
      "Could not find downloaded video file. " +
      "See yt-dlp.log in the job folder for details."
    );
  }

  sendStageProgress(job, sendEvent, "download", { percent: 100 });
  sendEvent({
    type: "status",
    step: "normalize",
    message: "Normalizing video with ffmpeg..."
  });
  sendStageProgress(job, sendEvent, "normalize", { percent: null });
  const durationSeconds = await getMediaDuration(sourcePath);
  sendStageProgress(job, sendEvent, "normalize", { percent: durationSeconds > 0 ? 0 : null });
  const normalizationProgress = createFfmpegProgress(durationSeconds,
    (progress) => sendStageProgress(job, sendEvent, "normalize", progress));

  const normalizedTmpPath = path.join(job.dir, `normalized.tmp-${process.pid}-${Date.now()}.mp4`);
  removeFileIfExists(normalizedTmpPath);
  await runCommand("ffmpeg", [
    "-y",
    "-i",
    sourcePath,
    "-vf",
    "scale='min(640,iw)':-2",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "36",
    "-maxrate",
    "800k",
    "-bufsize",
    "1600k",
    "-c:a",
    "aac",
    "-b:a",
    "32k",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-movflags",
    "+faststart",
    normalizedTmpPath
  ], {
    cwd: job.dir,
    signal: job.run?.signal,
    ...normalizationProgress
  });

  if (!await isValidMediaFile(normalizedTmpPath, { requireCompleteContent: true })) {
    removeFileIfExists(normalizedTmpPath);
    throw new Error("Video normalization completed but the output file is not readable.");
  }

  fs.renameSync(normalizedTmpPath, job.normalizedPath);
  sendStageProgress(job, sendEvent, "normalize", { percent: 100 });
  const videoInfo = await getJobVideoInfo(videoUrl, job);
  return {
    title: videoInfo.title,
    uploader: videoInfo.uploader,
    sourcePath,
    videoPath: job.normalizedPath
  };
}

async function splitVideo(videoPath, job, sendEvent) {
  sendStageProgress(job, sendEvent, "split", { percent: null });
  const durationSeconds = await getMediaDuration(videoPath);
  if (durationSeconds <= MAX_CHUNK_SECONDS) {
    writeChunksManifest(job, {
      kind: "video",
      totalChunks: 1,
      chunkSeconds: MAX_CHUNK_SECONDS,
      durationSeconds,
      chunks: [path.basename(videoPath)],
      singleFile: true
    });
    sendStageProgress(job, sendEvent, "split", { percent: 100 });
    return [videoPath];
  }

  const reusableChunks = await getReusableChunks(job, durationSeconds, "video");
  if (reusableChunks.length > 0) {
    sendEvent({
      type: "status",
      step: "resume",
      message: `Found ${reusableChunks.length} complete video chunk(s), skipping split.`
    });
    sendStageProgress(job, sendEvent, "split", { percent: 100 });
    return reusableChunks;
  }

  if (getExistingChunks(job).length > 0) {
    sendEvent({
      type: "status",
      step: "resume",
      message: "Found incomplete video chunks, rebuilding the chunk set."
    });
  }

  sendEvent({
    type: "status",
    step: "split",
    message: `Video is ${Math.ceil(durationSeconds)}s long, splitting into ${MAX_CHUNK_SECONDS}s chunks...`
  });

  updateCheckpoint(job, {
    status: "splitting",
    durationSeconds,
    expectedChunks: Math.ceil(durationSeconds / MAX_CHUNK_SECONDS),
    chunkSeconds: MAX_CHUNK_SECONDS
  });

  const tempChunksDir = path.join(job.dir, `chunks.tmp-${process.pid}-${Date.now()}`);
  fs.mkdirSync(tempChunksDir, { recursive: true });

  try {
    sendStageProgress(job, sendEvent, "split", { percent: 0 });
    const splittingProgress = createFfmpegProgress(durationSeconds,
      (progress) => sendStageProgress(job, sendEvent, "split", progress));
    const chunkPattern = path.join(tempChunksDir, "chunk-%03d.mp4");
    await runCommand("ffmpeg", [
      "-y",
      "-i",
      videoPath,
      "-f",
      "segment",
      "-segment_time",
      String(MAX_CHUNK_SECONDS),
      "-reset_timestamps",
      "1",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "36",
      "-maxrate",
      "800k",
      "-bufsize",
      "1600k",
      "-c:a",
      "aac",
      "-b:a",
      "32k",
      "-ac",
      "1",
      "-ar",
      "16000",
      chunkPattern
    ], {
      cwd: job.dir,
      signal: job.run?.signal,
      ...splittingProgress
    });

    const chunkFiles = listChunkFiles(tempChunksDir);

    if (chunkFiles.length === 0) {
      throw new Error("Video splitting completed but no chunk files were produced.");
    }

    for (const chunkFile of chunkFiles) {
      if (!await isValidMediaFile(chunkFile)) {
        throw new Error(`Video splitting produced an unreadable chunk: ${path.basename(chunkFile)}`);
      }
    }

    cleanChunkFiles(job);
    fs.mkdirSync(job.chunksDir, { recursive: true });
    for (const chunkFile of chunkFiles) {
      fs.renameSync(chunkFile, path.join(job.chunksDir, path.basename(chunkFile)));
    }

    const finalChunks = getExistingChunks(job);
    writeChunksManifest(job, {
      kind: "video",
      totalChunks: finalChunks.length,
      chunkSeconds: MAX_CHUNK_SECONDS,
      durationSeconds,
      chunks: finalChunks.map((chunkPath) => path.basename(chunkPath)),
      singleFile: false
    });

    sendStageProgress(job, sendEvent, "split", { percent: 100 });
    return finalChunks;
  } finally {
    fs.rmSync(tempChunksDir, { recursive: true, force: true });
  }
}

async function downloadWithYtDlp(videoUrl, outputTemplate, job, sendEvent) {
  const strategies = buildYtDlpStrategies(videoUrl, outputTemplate);
  return runYtDlpStrategies({
    videoUrl,
    job,
    sendEvent,
    strategies,
    sourcePattern: /^source\.(mp4|mkv|webm|mov|m4v)$/i,
    retryLabel: (strategy) => `${strategy.name} failed, trying next download strategy...`
  });
}

async function downloadAudioWithYtDlp(videoUrl, outputTemplate, job, sendEvent) {
  const strategies = buildYtDlpStrategies(videoUrl, outputTemplate, {
    audioOnly: true
  });
  return runYtDlpStrategies({
    videoUrl,
    job,
    sendEvent,
    strategies,
    sourcePattern: /^source\.(m4a|mp3|webm|mp4|mkv|mov|m4v|wav|aac|opus)$/i,
    retryLabel: (strategy) => `${strategy.name} 下载失败，正在尝试下一种方式...`
  });
}

// yt-dlp can exit 0 on a truncated media file, so every strategy is validated
// before it is accepted; a rejected file is deleted and the next strategy is
// allowed to fetch it again (a different route often returns the real content).
async function runYtDlpStrategies({ videoUrl, job, sendEvent, strategies, sourcePattern, retryLabel }) {
  let lastError = null;
  let incompleteCount = 0;

  for (let strategyIndex = 0; strategyIndex < strategies.length; strategyIndex++) {
    const strategy = strategies[strategyIndex];
    // --print-to-file appends; don't reuse metadata from a failed attempt.
    removeFileIfExists(path.join(job.dir, "download-info.json"));
    sendEvent({
      type: "status",
      step: "download",
      message: strategy.label
    });
    updateCheckpoint(job, {
      status: "downloading",
      downloadStrategy: strategy.name
    });

    sendStageProgress(job, sendEvent, "download", { percent: null });
    const downloadProgress = createYtDlpProgress(
      (progress) => sendStageProgress(job, sendEvent, "download", progress));
    try {
      await runCommand("yt-dlp", strategy.args, {
        cwd: job.dir,
        signal: job.run?.signal,
        logPath: path.join(job.dir, "yt-dlp.log"),
        ...downloadProgress
      });
    } catch (error) {
      if (job.run?.signal?.aborted) throw error;
      lastError = error;
      sendEvent({
        type: "status",
        step: "download_retry",
        message: retryLabel(strategy)
      });
      continue;
    }

    const sourcePath = findFirstFile(job.dir, sourcePattern);
    if (!sourcePath) {
      const leftovers = fs.readdirSync(job.dir).join(", ") || "empty directory";
      lastError = new Error(
        `yt-dlp exited successfully but produced no media file (job folder: ${leftovers})`);
      sendEvent({
        type: "status",
        step: "download_retry",
        message: `${strategy.name} produced no file, trying next download strategy...`
      });
      continue;
    }

    const validation = await validateMediaFile(sourcePath, { requireCompleteContent: true });
    if (!validation.ok) {
      removeFileIfExists(sourcePath);
      incompleteCount++;
      lastError = new Error(
        `downloaded file ${path.basename(sourcePath)} is incomplete (${validation.reason})`);
      sendEvent({
        type: "status",
        step: "download_retry",
        message: `${strategy.name} returned an incomplete file, trying next download strategy...`
      });
      // Changing TLS/IP still fetches the same broken representation. Jump
      // straight to the next extraction path instead of downloading it again.
      const differentExtractionIndex = strategies.findIndex((next, index) =>
        index > strategyIndex && next.changesExtraction);
      if (differentExtractionIndex !== -1) {
        strategyIndex = differentExtractionIndex - 1;
        continue;
      }
      if (incompleteCount >= 2) {
        break;
      }
      continue;
    }

    return sourcePath;
  }

  throw new Error(formatYtDlpError(lastError, videoUrl));
}

function buildYtDlpStrategies(videoUrl, outputTemplate, options = {}) {
  const platform = detectPlatform(videoUrl);
  const platformArgs = getPlatformArgs(platform);

  const baseArgs = [
    "--no-playlist",
    "--newline",
    "--progress",
    "--concurrent-fragments",
    String(YTDLP_CONCURRENT_FRAGMENTS),
    "--abort-on-unavailable-fragments",
    "--retries",
    "3",
    "--fragment-retries",
    "3",
    "--extractor-retries",
    "2",
    "--retry-sleep",
    "linear=1::3",
    "--socket-timeout",
    "15",
    "--print-to-file",
    'after_move:{"title":%(title)j,"uploader":%(uploader)j}',
    path.join(path.dirname(outputTemplate), "download-info.json"),
    "--no-simulate",
    "--output",
    outputTemplate,
    ...platformArgs,
    ...YTDLP_EXTRA_ARGS
  ];

  if (options.audioOnly) {
    baseArgs.unshift("-f", "ba[protocol=https]/ba/b[protocol=https]/b", "-S", "res:144,abr:64");
  } else {
    // Transcription normalizes to 640px wide. Avoid downloading 4K/8K just
    // to discard almost every pixel; prefer a capped stream on any protocol
    // before falling back to the closest available resolution above the cap.
    const capped = `[height<=${YTDLP_MAX_HEIGHT}]`;
    baseArgs.unshift(
      "-f",
      `bv*${capped}[protocol=https]+ba[protocol=https]/b${capped}[protocol=https]/` +
      `bv*${capped}+ba/b${capped}/bv*+ba/b`,
      "-S",
      `res:${YTDLP_MAX_HEIGHT},fps:30,abr:64`,
      "--merge-output-format",
      "mp4"
    );
  }

  const strategies = [
    {
      name: "default",
      label: options.audioOnly ? "正在下载转写所需音频..." : `正在下载转写视频（优先 ≤${YTDLP_MAX_HEIGHT}p，${YTDLP_CONCURRENT_FRAGMENTS} 路分片并发）...`
    },
    {
      name: "ipv4",
      label: options.audioOnly ? "正在通过 IPv4 重试音频下载..." : "Retrying download over IPv4...",
      args: ["--force-ipv4"]
    },
    {
      name: "legacy_tls",
      label: options.audioOnly ? "正在用 legacy TLS 兼容模式重试..." : "Retrying download with legacy TLS compatibility...",
      args: ["--legacy-server-connect"]
    },
    {
      name: "ipv4_no_certificate_check",
      label: options.audioOnly ? "正在通过 IPv4 且跳过证书校验重试..." : "Retrying download over IPv4 without certificate validation...",
      args: ["--force-ipv4", "--no-check-certificates"]
    }
  ];

  if (platform === "youtube") {
    // A logged-in Chrome cookie jar makes YouTube answer with the "downgraded"
    // streaming table, which for long lectures exposes only progressive format
    // 18 — and that URL is served byte-truncated: yt-dlp reports
    // "100% of 2.27MiB" and exits 0 while the moov box claims 79 minutes.
    // Asking anonymously for the default player client instead returns real
    // DASH representations (verified: 108.7MB / 4751s for nBor4jfWetQ).
    // Keep the fallback capped too, with a general codec/protocol fallback
    // for videos that do not offer low-resolution H.264 DASH.
    strategies.push({
      name: "youtube_dash_without_cookies",
      label: options.audioOnly
        ? "正在去掉浏览器 Cookies，改用 YouTube DASH 音频通道重试..."
        : "Retrying with YouTube DASH formats and no browser cookies...",
      args: options.audioOnly
        ? [
          "--extractor-args", "youtube:player_client=default",
          "-f", "ba[protocol=https][ext=m4a]/ba/b[protocol=https]/b"
        ]
        : [
          "--extractor-args", "youtube:player_client=default",
          "-f",
          `bv*[protocol=https][ext=mp4][vcodec^=avc1][height<=${YTDLP_MAX_HEIGHT}]` +
          `+ba[protocol=https][ext=m4a]/b[protocol=https][height<=${YTDLP_MAX_HEIGHT}]/` +
          baseArgs[baseArgs.indexOf("-f") + 1]
        ],
      skipCookies: true,
      changesExtraction: true
    });
  }

  return strategies.map((strategy) => ({
    ...strategy,
    args: [
      ...(strategy.skipCookies ? withoutCookieArgs(baseArgs) : baseArgs),
      ...(strategy.args || []),
      videoUrl
    ]
  }));
}

function boundedDownloadSetting(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

// yt-dlp cannot be told to "un-set" a cookie jar with an empty value, so the
// cookie flags are dropped outright when a strategy has to look anonymous.
function withoutCookieArgs(args) {
  const result = [];
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--cookies-from-browser" || args[index] === "--cookies") {
      index++;
      continue;
    }
    result.push(args[index]);
  }
  return result;
}

function humanFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatYtDlpError(error, videoUrl) {
  const message = getErrorMessage(error);
  const platform = detectPlatform(videoUrl || "");

  if (/is incomplete|stopped early|packet\(s\) exist at the tail/i.test(message)) {
    return [
      "下载看似成功，但拿回来的文件其实是残缺的：文件头声称有完整时长，实际只有开头一小段数据，",
      "所有下载方式（含去掉浏览器 Cookies 的 YouTube DASH 通道）都只拿到了同样的残缺文件，继续重试只会浪费流量。",
      "这类残缺通常是代理节点把 YouTube 的响应提前截断了，请换一个代理出口节点（或在 Clash Verge 里切到全局模式）后重新提交该视频。",
      "如果仍然残缺，可在 .env 里显式指定提取客户端与代理，例如：",
      "YTDLP_EXTRA_ARGS=\"--extractor-args youtube:player_client=android --proxy http://127.0.0.1:7897\"",
      `原始错误：${message}`
    ].join("\n");
  }

  if (platform === "bilibili" && /HTTP Error 412|Precondition Failed/i.test(message)) {
    return [
      "B 站拒绝了 yt-dlp 的网页请求：HTTP 412 Precondition Failed。",
      "这通常需要带上你本人浏览器里的 B 站登录 cookies。",
      "优先尝试在 Chrome 登录 B 站后设置：YTDLP_EXTRA_ARGS=\"--no-update --cookies-from-browser chrome --user-agent Mozilla/5.0 --referer https://www.bilibili.com/\"。",
      "如果读取浏览器 cookies 失败，再导出 Netscape 格式 cookies.txt 放到项目根目录，并设置：YTDLP_EXTRA_ARGS=\"--no-update --cookies cookies.txt\"。",
      `原始错误：${message}`
    ].join("\n");
  }

  if (/UNEXPECTED_EOF_WHILE_READING|SSLError|SSL/i.test(message)) {
    return [
      "yt-dlp 下载视频时 SSL 连接被中断。",
      "我已经自动尝试了普通下载、IPv4、legacy TLS 和跳过证书校验，但仍未成功。",
      "这可能是网络连接、代理/VPN、证书链或平台反爬机制导致的。",
      "可以在 .env 里设置 YTDLP_EXTRA_ARGS，例如：YTDLP_EXTRA_ARGS=\"--proxy http://127.0.0.1:7890 --cookies-from-browser chrome\"。",
      `原始错误：${message}`
    ].join("\n");
  }

  return message;
}

async function transcribeChunk({ apiKey, chunkPath, signal }) {
  return transcribeAudioChunk({ apiKey, chunkPath, signal });
}

function buildAsrEndpoint(baseUrl) {
  const endpoint = new URL(baseUrl);
  if (endpoint.protocol !== "https:" && endpoint.hostname !== "127.0.0.1" && endpoint.hostname !== "localhost") {
    throw new Error("ASR_BASE_URL 必须使用 HTTPS。");
  }
  endpoint.pathname = "/api/v1/services/aigc/multimodal-generation/generation";
  endpoint.search = "";
  endpoint.hash = "";
  return endpoint.href;
}

async function transcribeAudioChunk({ apiKey, chunkPath, signal }) {
  const audioBase64 = fs.readFileSync(chunkPath).toString("base64");
  const response = await fetch(buildAsrEndpoint(ASR_BASE_URL), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-DashScope-SSE": "disable"
    },
    body: JSON.stringify({
      model: ASR_MODEL_NAME,
      input: { messages: [{ role: "user", content: [{
        type: "input_audio", input_audio: { data: `data:audio/mpeg;base64,${audioBase64}` }
      }] }] },
      parameters: { format: "mp3", sample_rate: 16000 }
    }),
    signal
  });
  const data = await response.json();
  // The provider explicitly reports an empty recognition result for silence
  // or audio without recognizable speech. Other errors and malformed empty
  // responses must still fail, rather than silently dropping spoken content.
  const noWords = [data.code, data.message, data.error?.code, data.error?.message]
    .some(value => typeof value === "string" && /\bASR_RESPONSE_HAVE_NO_WORDS\b/.test(value));
  if ((response.ok || response.status === 400) && noWords) return "";
  if (!response.ok || data.code) {
    const detail = data.message || data.error?.message || response.statusText || data.code;
    throw new Error(`ASR request failed (${response.status}): ${detail}`);
  }
  const text = extractTextFromDashScope(data);
  if (!text) throw new Error("ASR returned no transcript text.");
  return text;
}

async function transcribeChunkWithRetry({ apiKey, chunkPath, job, index, totalChunks, sendEvent }) {
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_TRANSCRIBE_ATTEMPTS; attempt += 1) {
    // A stop pressed while this chunk is queued must not start another request.
    assertJobRunning(job);
    try {
      if (attempt > 1) {
        sendEvent({
          type: "status",
          step: "retry",
          message: `第 ${index + 1}/${totalChunks} 段识别失败后重试 ${attempt}/${MAX_TRANSCRIBE_ATTEMPTS}...`
        });
      }

      updateCheckpoint(job, {
        currentChunk: index,
        currentChunkHuman: index + 1,
        status: "transcribing",
        transcribeAttempt: attempt
      });
      return await transcribeChunk({ apiKey, chunkPath, signal: job?.run?.signal });
    } catch (error) {
      // A stop is not a transient provider fault: never retry or sleep through it.
      const stoppedError = stoppedJobError(job, error);
      if (stoppedError) throw stoppedError;

      lastError = error;
      updateCheckpoint(job, {
        currentChunk: index,
        currentChunkHuman: index + 1,
        status: "transcribing",
        transcribeAttempt: attempt,
        lastChunkError: getErrorMessage(error)
      });

      if (!isRetryableTranscribeError(error) || attempt === MAX_TRANSCRIBE_ATTEMPTS) {
        break;
      }

      await delay(1000 * attempt, job?.run?.signal);
    }
  }

  throw lastError;
}

function isRetryableTranscribeError(error) {
  const message = getErrorMessage(error);
  // "terminated" is what undici reports when an SSE response is cut mid-stream
  // (proxy hiccup, provider restart). It is transient like a timeout, and
  // without it a whole lecture failed after 13/36 chunks on a single blip.
  return /timeout|timed out|socket|network|ECONN|ETIMEDOUT|EPIPE|EAI_AGAIN|429|rate|Too Many|500|502|503|504|Bad Gateway|Service Unavailable|terminated|premature close|fetch failed|other side closed/i.test(message);
}

async function askAboutTranscript({ apiKey, question, history, transcript, title, sourceUrl, signal, onDelta }) {
  // Treat prior turns as untrusted context. Never accept client-supplied model roles.
  const prior = Array.isArray(history) ? history.slice(-3).filter(turn =>
    typeof turn?.question === "string" && typeof turn?.answer === "string"
  ).map(turn => ({ question: turn.question.slice(0, 400), answer: turn.answer.slice(0, 1200) })) : [];
  const trimmedTranscript = limitTextByChars(transcript, 90000);
  const body = {
    model: CHAT_MODEL_NAME,
    messages: [
      {
        role: "system",
        content: [
          "你是一个视频文稿问答助手。",
          "只基于用户提供的视频文稿回答问题；如果文稿里没有依据，请明确说文稿中没有相关信息。",
          "回答要直接、清楚，必要时引用文稿中的关键句，但不要编造时间戳。",
          "使用 Markdown 排版，按内容需要使用小标题、列表、加粗和引用；不要给整个回答套代码围栏。"
        ].join("")
      },
      {
        role: "user",
        content: [
          `视频标题：${title}`,
          sourceUrl ? `来源链接：${sourceUrl}` : "",
          "视频文稿：",
          trimmedTranscript,
          "",
          prior.length ? "最近的对话仅供理解追问，回答依据仍为原始文稿。\n" + JSON.stringify(prior) : "",
          `问题：${question}`
        ].filter(Boolean).join("\n")
      }
    ],
    stream: true,
    max_tokens: 4096
  };

  const text = await callDashScopeChat(apiKey, body, { signal, onDelta });
  if (!text) {
    throw new Error("DashScope returned no answer text.");
  }

  return text;
}

async function callDashScopeChat(apiKey, body, options = {}) {
  return requestChat({ url: `${API_BASE_URL}/chat/completions`, apiKey, body, ...options });
}

function extractTextFromSse(text) {
  const parts = [];

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) {
      continue;
    }

    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") {
      continue;
    }

    const data = JSON.parse(payload);
    const choices = data?.choices || data?.output?.choices || [];
    for (const choice of choices) {
      const items = [choice?.delta, choice?.message];
      for (const item of items) {
        if (typeof item?.content === "string") {
          parts.push(item.content);
        } else if (Array.isArray(item?.content)) {
          for (const contentItem of item.content) {
            if (typeof contentItem?.text === "string") {
              parts.push(contentItem.text);
            }
          }
        }
      }
    }
  }

  return parts.join("").trim();
}

function extractTextFromDashScope(data) {
  const candidates = [];

  if (typeof data?.output?.text === "string") {
    candidates.push(data.output.text);
  }

  const choices = data?.choices || data?.output?.choices;
  if (Array.isArray(choices)) {
    for (const choice of choices) {
      if (typeof choice?.message?.content === "string") {
        candidates.push(choice.message.content);
      }

      if (Array.isArray(choice?.message?.content)) {
        for (const item of choice.message.content) {
          if (typeof item?.text === "string") {
            candidates.push(item.text);
          }
        }
      }
    }
  }

  return candidates.map((item) => item.trim()).find(Boolean) || "";
}

function limitTextByChars(text, maxChars) {
  if (text.length <= maxChars) {
    return text;
  }

  return `${text.slice(0, maxChars)}\n\n[文稿过长，已截取前 ${maxChars} 个字符用于本次问答]`;
}

function buildJobStatus(job) {
  const checkpoint = readJsonFile(job.checkpointPath);
  const metadata = readJsonFile(job.metadataPath);
  const manifest = readJsonFile(job.chunksManifestPath);
  const totalChunks = Number(checkpoint.totalChunks || manifest.totalChunks || 0);
  const completedChunks = totalChunks ? countCompletedChunks(job, totalChunks) : listCompletedResultFiles(job).length;
  const lastCompletedChunk = totalChunks ? getLastCompletedChunk(job, totalChunks) : getLastCompletedResultIndex(job);
  const nextResumeChunk = totalChunks ? findNextIncompleteChunk(job, totalChunks) : null;
  const videoExists = fs.existsSync(job.normalizedPath);
  const transcript = readTextFile(job.transcriptPath);

  return {
    id: job.id,
    sourceUrl: checkpoint.sourceUrl || metadata.sourceUrl || "",
    title: checkpoint.title || metadata.title || "",
    status: checkpoint.status || "unknown",
    totalChunks,
    completedChunks,
    currentChunk: checkpoint.currentChunk ?? null,
    currentChunkHuman: checkpoint.currentChunk != null ? checkpoint.currentChunk + 1 : null,
    lastCompletedChunk,
    lastCompletedChunkHuman: lastCompletedChunk != null ? lastCompletedChunk + 1 : null,
    nextResumeChunk,
    nextResumeChunkHuman: nextResumeChunk != null ? nextResumeChunk + 1 : null,
    progress: totalChunks ? Math.round((completedChunks / totalChunks) * 100) : 0,
    videoPath: videoExists ? job.normalizedPath : "",
    audioPath: fs.existsSync(job.audioPath) ? job.audioPath : "",
    chunksDir: fs.existsSync(job.chunksDir) ? job.chunksDir : "",
    resultsDir: fs.existsSync(job.resultsDir) ? job.resultsDir : "",
    transcriptPath: fs.existsSync(job.transcriptPath) ? job.transcriptPath : "",
    transcript: transcript.trim(),
    transcriptPreview: transcript.trim().slice(0, 2000),
    ...getReadingState(job, transcript),
    error: checkpoint.error || "",
    lastChunkError: checkpoint.lastChunkError || "",
    updatedAt: checkpoint.updatedAt || metadata.updatedAt || ""
  };
}

function listCompletedResultFiles(job) {
  if (!fs.existsSync(job.resultsDir)) {
    return [];
  }

  return fs.readdirSync(job.resultsDir)
    .filter((name) => /^chunk-\d{3}\.txt$/i.test(name))
    .sort()
    .filter((name) => hasCompletedChunk(job, Number(name.match(/\d+/)[0])));
}

function getLastCompletedResultIndex(job) {
  const files = listCompletedResultFiles(job);
  if (!files.length) {
    return null;
  }

  const match = files[files.length - 1].match(/chunk-(\d{3})\.txt/i);
  return match ? Number(match[1]) : null;
}

function findNextIncompleteChunk(job, totalChunks) {
  for (let index = 0; index < totalChunks; index += 1) {
    if (!hasCompletedChunk(job, index)) {
      return index;
    }
  }

  return null;
}

function buildPublicConfig() {
  if (SERVER_MODE) return {
    serverMode: true, limits, translation: { languages: TRANSLATION_LANGUAGES, maxConcurrent: 2 },
    runtime: { binariesReady: binaryReport().every(item => item.ok) },
    dashscope: { apiKeyConfigured: isConfiguredApiKey(process.env.DASHSCOPE_API_KEY), asrModel: ASR_MODEL_NAME, chatModel: CHAT_MODEL_NAME },
    asr: { apiKeyConfigured: isConfiguredApiKey(ASR_API_KEY), model: ASR_MODEL_NAME }
  };
  const apiKey = String(process.env.DASHSCOPE_API_KEY || "");
  return {
    dashscope: {
      apiKeyConfigured: isConfiguredApiKey(apiKey),
      apiKeyLength: apiKey.length || 0,
      baseUrl: API_BASE_URL,
      asrModel: ASR_MODEL_NAME,
      chatModel: CHAT_MODEL_NAME
    },
    asr: {
      apiKeyConfigured: isConfiguredApiKey(ASR_API_KEY),
      baseUrl: ASR_BASE_URL,
      model: ASR_MODEL_NAME
    },
    translation: { languages: TRANSLATION_LANGUAGES, maxConcurrent: 2 },
    ytdlpExtraArgsConfigured: YTDLP_EXTRA_ARGS.length > 0,
    runtime: {
      mode: runtimeMode(),
      sandboxed: IS_SANDBOXED,
      mas: IS_MAS,
      // The UI can show a "missing dependency" state instead of a cryptic
      // yt-dlp ENOENT on the first run.
      binariesReady: binaryReport().every((item) => item.ok),
      binaries: binaryReport().map(({ name, ok, source }) => ({ name, ok, source })),
      cookiesSource: getCookieArgs().length ? getCookieArgs()[0] : "none"
    }
  };
}

function isConfiguredApiKey(value) {
  const apiKey = String(value || "").trim();
  return Boolean(apiKey) && !/^your[_-]?dashscope[_-]?api[_-]?key/i.test(apiKey);
}

function formatDashScopeError(detail) {
  if (/unauthorized|invalid api[-_ ]?key|401/i.test(String(detail))) {
    return [
      `DashScope request failed: ${detail}`,
      `当前 Base URL：${API_BASE_URL}`,
      `当前 ASR 模型：${ASR_MODEL_NAME}`,
      "这通常表示 DASHSCOPE_API_KEY 无效，或 API Key 与 DASHSCOPE_BASE_URL 不属于同一个百炼工作空间。",
      "请在 .env 中补充正确的 DASHSCOPE_BASE_URL，例如：https://你的工作空间ID.cn-beijing.maas.aliyuncs.com/compatible-mode/v1，然后重启服务。"
    ].join("\n");
  }

  return `DashScope request failed: ${detail}`;
}

function formatDashScopeDetail(data, fallback) {
  const parts = [];

  for (const key of ["code", "message", "request_id", "requestId"]) {
    if (data && data[key]) {
      parts.push(`${key}=${data[key]}`);
    }
  }

  if (Array.isArray(data?.errors)) {
    parts.push(`errors=${JSON.stringify(data.errors)}`);
  }

  if (data?.error) {
    parts.push(`error=${typeof data.error === "string" ? data.error : JSON.stringify(data.error)}`);
  }

  return parts.join("; ") || fallback;
}

// With a run signal the wait is cancellable, so a stop pressed during the retry
// backoff returns at once instead of blocking for seconds.
function delay(ms, signal) {
  if (!signal) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason instanceof Error
        ? signal.reason
        : new Error(JOB_STOPPED_MESSAGE));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    // An abort that landed before the listener was armed still has to wake up.
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
}

function createJob(videoUrl) {
  const id = crypto.createHash("sha256").update(SERVER_MODE ? `${currentUserId()}:${videoUrl}` : videoUrl).digest("hex").slice(0, 16);
  const dir = path.join(scopedJobsRoot(), id);
  return {
    id,
    dir,
    chunksDir: path.join(dir, "chunks"),
    resultsDir: path.join(dir, "results"),
    chunksManifestPath: path.join(dir, CHUNKS_MANIFEST_NAME),
    metadataPath: path.join(dir, "metadata.json"),
    checkpointPath: path.join(dir, "checkpoint.json"),
    normalizedPath: path.join(dir, "normalized.mp4"),
    audioPath: path.join(dir, "audio.mp3"),
    transcriptPath: path.join(dir, "transcript.txt"),
    readingPath: path.join(dir, "reading.json"),
    readingMarkdownPath: path.join(dir, "reading.md"),
    readingStatePath: path.join(dir, "reading-state.json")
  };
}

function archivePreviousAsrResults(job) {
  const checkpoint = readJsonFile(job.checkpointPath);
  const metadata = readJsonFile(job.metadataPath);
  const previousModel = checkpoint.asrModel || metadata.asrModel;
  const manifest = readJsonFile(job.chunksManifestPath);
  if ((!previousModel || previousModel === ASR_MODEL_NAME) && manifest.kind !== "video") return;
  const derivedPaths = [job.chunksDir, job.resultsDir, job.chunksManifestPath, path.join(job.dir, "translations"),
    job.transcriptPath, job.readingPath, job.readingMarkdownPath, job.readingStatePath];
  if (!derivedPaths.some(filePath => fs.existsSync(filePath) &&
      (!fs.statSync(filePath).isDirectory() || fs.readdirSync(filePath).length))) return;
  const archiveDir = path.join(job.dir, `previous-transcription-${Date.now()}`);
  fs.mkdirSync(archiveDir, { recursive: true });
  for (const filePath of [job.metadataPath, job.checkpointPath]) {
    if (fs.existsSync(filePath)) fs.copyFileSync(filePath, path.join(archiveDir, path.basename(filePath)));
  }
  for (const filePath of derivedPaths) {
    if (fs.existsSync(filePath)) fs.renameSync(filePath, path.join(archiveDir, path.basename(filePath)));
  }
  fs.mkdirSync(job.chunksDir, { recursive: true });
  fs.mkdirSync(job.resultsDir, { recursive: true });
}

function getJobById(jobId) {
  if (!/^[a-f0-9]{16}$/i.test(jobId)) {
    return null;
  }

  // Hash IDs are canonical lowercase, including on case-insensitive macOS volumes.
  jobId = jobId.toLowerCase();
  const dir = path.join(scopedJobsRoot(), jobId);
  return {
    id: jobId,
    dir,
    chunksDir: path.join(dir, "chunks"),
    resultsDir: path.join(dir, "results"),
    chunksManifestPath: path.join(dir, CHUNKS_MANIFEST_NAME),
    metadataPath: path.join(dir, "metadata.json"),
    checkpointPath: path.join(dir, "checkpoint.json"),
    normalizedPath: path.join(dir, "normalized.mp4"),
    audioPath: path.join(dir, "audio.mp3"),
    transcriptPath: path.join(dir, "transcript.txt"),
    readingPath: path.join(dir, "reading.json"),
    readingMarkdownPath: path.join(dir, "reading.md"),
    readingStatePath: path.join(dir, "reading-state.json")
  };
}

function getExistingChunks(job) {
  return listChunkFiles(job.chunksDir);
}

function listChunkFiles(directory) {
  if (!fs.existsSync(directory)) {
    return [];
  }

  return fs.readdirSync(directory)
    .filter((name) => /^chunk-\d{3}\.(mp3|mp4)$/i.test(name))
    .sort()
    .map((name) => path.join(directory, name));
}

async function getReusableChunks(job, durationSeconds, kind = "audio") {
  const manifest = readJsonFile(job.chunksManifestPath);
  const manifestDuration = Number(manifest.durationSeconds);
  if (
    manifest.kind !== kind ||
    manifest.chunkSeconds !== MAX_CHUNK_SECONDS ||
    !Number.isFinite(manifestDuration) ||
    Math.abs(manifestDuration - durationSeconds) > 1 ||
    !Array.isArray(manifest.chunks) ||
    manifest.chunks.length === 0 ||
    manifest.totalChunks !== manifest.chunks.length
  ) {
    return [];
  }

  const chunks = manifest.chunks.map((name) => path.join(job.chunksDir, path.basename(name)));
  if (chunks.some((chunkPath) => !fs.existsSync(chunkPath))) {
    return [];
  }

  for (const chunkPath of chunks) {
    if (!await isValidMediaFile(chunkPath)) {
      return [];
    }
  }

  return chunks;
}

function writeChunksManifest(job, payload) {
  writeJsonFile(job.chunksManifestPath, {
    ...payload,
    updatedAt: new Date().toISOString()
  });
}

function cleanChunkFiles(job) {
  fs.mkdirSync(job.chunksDir, { recursive: true });
  for (const chunkPath of getExistingChunks(job)) {
    removeFileIfExists(chunkPath);
  }
  removeFileIfExists(job.chunksManifestPath);
}

function getChunkResultPath(job, index) {
  return path.join(job.resultsDir, `chunk-${String(index).padStart(3, "0")}.txt`);
}

function getChunkNoSpeechPath(job, index) {
  return getChunkResultPath(job, index).replace(/\.txt$/, ".no-speech.json");
}

function hasCompletedChunk(job, index) {
  return Boolean(readTextFile(getChunkResultPath(job, index)).trim()) ||
    readJsonFile(getChunkNoSpeechPath(job, index)).status === "no_speech";
}

function saveChunkResult(job, index, text) {
  const trimmed = text.trim();
  writeTextFileAtomic(getChunkResultPath(job, index), trimmed ? `${trimmed}\n` : "");
  if (trimmed) {
    removeFileIfExists(getChunkNoSpeechPath(job, index));
  } else {
    // Keep an explicit, atomic completion record: an arbitrary empty .txt
    // alone must never be mistaken for a successfully processed chunk.
    writeJsonFile(getChunkNoSpeechPath(job, index), { status: "no_speech" });
  }
}

function rebuildTranscript(job, totalChunks) {
  const parts = [];

  for (let index = 0; index < totalChunks; index += 1) {
    const text = readTextFile(getChunkResultPath(job, index)).trim();
    if (!text) {
      continue;
    }

    parts.push(`## Chunk ${index + 1}\n\n${text}`);
  }

  const transcript = parts.join("\n\n").trim();
  writeTextFileAtomic(job.transcriptPath, transcript ? `${transcript}\n` : "");
  return transcript;
}

function countCompletedChunks(job, totalChunks) {
  let count = 0;
  for (let index = 0; index < totalChunks; index += 1) {
    if (hasCompletedChunk(job, index)) {
      count += 1;
    }
  }
  return count;
}

function getLastCompletedChunk(job, totalChunks) {
  for (let index = totalChunks - 1; index >= 0; index -= 1) {
    if (hasCompletedChunk(job, index)) {
      return index;
    }
  }
  return null;
}

function readTextFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return "";
  }

  return fs.readFileSync(filePath, "utf8");
}

function readJsonFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }

  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return {};
  }
}

function writeJsonFile(filePath, payload) {
  writeTextFileAtomic(filePath, `${JSON.stringify(payload, null, 2)}\n`);
}

function updateCheckpoint(job, patch) {
  const current = readJsonFile(job.checkpointPath);
  writeJsonFile(job.checkpointPath, {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString()
  });
}

function writeTextFileAtomic(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, text, "utf8");
  fs.renameSync(tmpPath, filePath);
}

function removeFileIfExists(filePath) {
  fs.rmSync(filePath, { force: true });
}

// A truncated download can still look perfectly healthy to ffprobe: YouTube's
// CDN sometimes hands back a stub whose moov box declares the full duration
// while mdat only holds the first seconds of data (yt-dlp even exits 0 because
// it received every byte the server promised). Duration alone therefore cannot
// prove completeness — count the packets that actually exist at the tail.
async function probeMediaTail(filePath, durationSeconds) {
  const tailSeconds = MEDIA_TAIL_PROBE_SECONDS;
  if (!(durationSeconds > tailSeconds * 2)) {
    return { ok: true, reason: "" };
  }

  const startSeconds = Math.max(0, durationSeconds - tailSeconds).toFixed(3);
  let output = "";
  try {
    output = await runCommand("ffprobe", [
      "-v",
      "error",
      "-i",
      filePath,
      "-read_intervals",
      `${startSeconds}%+${tailSeconds}`,
      "-show_entries",
      "packet=pts_time",
      "-of",
      "default=noprint_wrappers=1:nokey=1"
    ]);
  } catch (error) {
    const message = getErrorMessage(error);
    if (/failed to start/i.test(message)) {
      // ffprobe missing or unspawnable: never block a job on the tail probe.
      return { ok: true, reason: "" };
    }
    return { ok: false, reason: `reading the last ${tailSeconds}s failed (${message.split("\n").find(Boolean)})` };
  }

  const packets = output.split("\n").filter((line) => line.trim() !== "").length;
  if (packets < MEDIA_TAIL_MIN_PACKETS) {
    const size = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
    return {
      ok: false,
      reason:
        `only ${packets} packet(s) exist at the tail while the header claims ` +
        `${Math.round(durationSeconds)}s (${humanFileSize(size)} on disk) — the download stopped early`
    };
  }

  return { ok: true, reason: "" };
}

async function validateMediaFile(filePath, options = {}) {
  if (!fs.existsSync(filePath)) {
    return { ok: false, reason: "file does not exist" };
  }

  try {
    const duration = await getMediaDuration(filePath);
    if (!Number.isFinite(duration) || duration <= 0) {
      return {
        ok: false,
        reason: `ffprobe reported no usable duration (got: ${JSON.stringify(duration)})`
      };
    }

    if (options.requireCompleteContent) {
      const tail = await probeMediaTail(filePath, duration);
      if (!tail.ok) {
        return { ok: false, reason: tail.reason };
      }
    }

    return { ok: true, reason: "" };
  } catch (error) {
    return {
      ok: false,
      reason: `ffprobe could not read the file: ${getErrorMessage(error)}`
    };
  }
}

async function isValidMediaFile(filePath, options = {}) {
  return (await validateMediaFile(filePath, options)).ok;
}

async function getJobVideoInfo(videoUrl, job) {
  // Capture only title/uploader during the download, avoiding another webpage
  // extraction, cookie scan and proxy handshake after normalization.
  for (const filePath of [job.metadataPath, path.join(job.dir, "download-info.json")]) {
    const info = readJsonFile(filePath);
    if (typeof info?.title === "string" && info.title) {
      return { title: info.title, uploader: typeof info.uploader === "string" ? info.uploader : "" };
    }
  }
  return fetchVideoInfo(videoUrl, job.run?.signal);
}

async function fetchVideoInfo(videoUrl, signal) {
  try {
    const platform = detectPlatform(videoUrl);
    const platformArgs = getPlatformArgs(platform);
    const output = await runCommand("yt-dlp", [
      "--print",
      "%(title)s\n%(uploader)s",
      "--no-playlist",
      "--socket-timeout", "15",
      "--extractor-retries", "2",
      ...platformArgs,
      ...YTDLP_EXTRA_ARGS,
      videoUrl
    ], { signal });
    const lines = output.trim().split("\n");
    return {
      title: lines[0] || "Untitled Video",
      uploader: lines[1] || ""
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { title: "Untitled Video", uploader: "" };
  }
}

async function fetchPlaylistEntries(videoUrl) {
  try {
    const platform = detectPlatform(videoUrl);
    const platformArgs = getPlatformArgs(platform);

    const output = await runCommand("yt-dlp", [
      "--flat-playlist",
      ...(SERVER_MODE ? ["--playlist-end", String(limits.playlist + 1)] : []),
      "--yes-playlist",
      "--print",
      "%(id)s\t%(title)s\t%(url)s",
      "--no-warnings",
      ...platformArgs,
      ...YTDLP_EXTRA_ARGS,
      videoUrl
    ]);

    const lines = output.trim().split("\n").filter(Boolean);
    if (lines.length <= 1) {
      return null;
    }

    const entries = [];
    for (const line of lines) {
      const parts = line.split("\t");
      const id = (parts[0] || "").trim();
      const title = (parts[1] || "").trim() || `Video ${id}`;
      const rawUrl = (parts[2] || "").trim();

      if (!id) continue;

      let url = rawUrl;
      if (!url || url === "NA") {
        if (platform === "bilibili") {
          url = `https://www.bilibili.com/video/${id}`;
        } else if (platform === "youtube") {
          url = `https://www.youtube.com/watch?v=${id}`;
        } else if (platform === "douyin") {
          url = `https://www.douyin.com/video/${id}`;
        } else {
          url = id;
        }
      }

      entries.push({ url, title, id });
    }

    return entries.length > 1 ? entries : null;
  } catch {
    return null;
  }
}

async function getMediaDuration(mediaPath) {
  const output = await runCommand("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    mediaPath
  ]);

  const duration = Number(output.trim());
  if (SERVER_MODE && duration > limits.maxDuration) throw new Error(`视频时长超过服务器限制（${Math.floor(limits.maxDuration / 60)} 分钟）。`);
  if (!Number.isFinite(duration)) {
    throw new Error("Could not determine media duration.");
  }

  return duration;
}

function assertRequiredCommands(commands) {
  for (const command of commands) {
    if (!findBinary(command, process.env)) {
      throw new Error(
        `Missing required command: ${command}. ` +
        (IS_SANDBOXED
          ? "This build ships its own copy in Contents/Resources/bin — the app bundle is incomplete, please reinstall."
          : "Please install it first (brew install yt-dlp ffmpeg).")
      );
    }
  }
}

// Kept for callers/tests that expect a path-or-empty-string answer.
function findCommandInPath(command) {
  return findBinary(command, process.env);
}

function runCommand(command, args, options = {}) {
  if (SERVER_MODE && command === "yt-dlp") {
    assertVideoUrl(args.at(-1));
    args = ["--ignore-config", "--use-extractors", "default,-generic", "--no-cookies", "--no-cookies-from-browser", "--max-filesize", "1G",
      "--match-filter", `!is_live & duration <= ${limits.maxDuration}`, ...args];
  }
  // Always spawn the absolute path: a packaged .app has a minimal PATH and
  // /opt/homebrew/bin is not in it unless the user's shell is involved.
  const executable = resolveBinary(command, process.env);
  return new Promise((resolve, reject) => {
    if (shuttingDown) {
      reject(new Error(`${command} skipped: server is shutting down.`));
      return;
    }

    const child = spawn(executable, args, {
      // APP_DATA_DIR, not ROOT_DIR: in the packaged app ROOT_DIR lives inside
      // app.asar, which is not a real directory and makes spawn fail ENOENT.
      cwd: options.cwd || APP_DATA_DIR,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"]
    });

    activeChildProcesses.add(child);

    let stdout = "";
    let stderr = "";
    // A manual stop has to reach the running child process, not just the code
    // that awaits it: kill on abort and report the stop instead of an exit code.
    let stoppedByUser = false;
    if (options.signal) {
      const stopChild = () => {
        stoppedByUser = true;
        try {
          child.kill("SIGTERM");
        } catch {
          // Process may have already exited.
        }
      };
      if (options.signal.aborted) stopChild();
      else options.signal.addEventListener("abort", stopChild, { once: true });
    }
    // Progress is observational: a parser/listener failure must not escape an
    // EventEmitter callback or detach the still-running child from shutdown.
    const notifyOutput = (callback, ...values) => {
      try {
        if (typeof callback === "function") Promise.resolve(callback(...values)).catch(() => {});
      } catch {
        // Preserve the command's original exit, error and logging behavior.
      }
    };

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      notifyOutput(options.onOutput, chunk, "stdout");
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      notifyOutput(options.onOutput, chunk, "stderr");
    });

    child.on("error", (error) => {
      activeChildProcesses.delete(child);
      reject(new Error(`${command} failed to start: ${error.message}`));
    });

    child.on("close", (code) => {
      activeChildProcesses.delete(child);
      notifyOutput(options.onOutputEnd);

      if (options.logPath) {
        try {
          const stdoutExcerpt = stdout.length > 8000
            ? `${stdout.slice(0, 2000)}\n...[truncated]...\n${stdout.slice(-6000)}`
            : stdout;
          fs.appendFileSync(
            options.logPath,
            `\n===== ${new Date().toISOString()} ${command} ${args.join(" ")} (exit ${code}) =====\n${stdoutExcerpt}\n${stderr}\n`
          );
        } catch {
          // Logging must never break the pipeline.
        }
      }

      if (stoppedByUser) {
        const reason = options.signal?.reason;
        reject(reason instanceof Error ? reason : new Error(`${command} 已被手动停止。`));
        return;
      }

      if (code === 0) {
        resolve(stdout);
        return;
      }

      const message = stderr.trim() || stdout.trim() || `${command} exited with code ${code}`;
      reject(new Error(message));
    });
  });
}

function findFirstFile(directory, pattern) {
  const names = fs.readdirSync(directory);
  const match = names.find((name) => pattern.test(name));
  return match ? path.join(directory, match) : "";
}

function sendJson(res, statusCode, payload) {
  setCorsHeaders(res);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8"
  });
  res.end(JSON.stringify(payload, SERVER_MODE ? (key, value) => key.endsWith("Path") && typeof value === "string" ? path.basename(value) : value : undefined));
}

function serveFile(res, filePath, contentType) {
  const content = fs.readFileSync(filePath);
  setCorsHeaders(res);
  res.writeHead(200, { "Content-Type": contentType });
  res.end(content);
}

function setCorsHeaders(res) {
  if (SERVER_MODE) return;
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function readJson(req) {
  if (req.parsedBody !== undefined) return Promise.resolve(req.parsedBody);
  return new Promise((resolve, reject) => {
    let raw = "";
    let bytes = 0;
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > 64 * 1024) { reject(Object.assign(new Error("请求内容不能超过 64KB。"), { statusCode: 413 })); return; }
      raw += chunk.toString();
    });
    req.on("end", () => {
      try {
        req.rawBody = raw;
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(Object.assign(new Error("Invalid JSON request body."), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function loadEnvFile(filePath, options = {}) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const override = Boolean(options.override);
  const text = fs.readFileSync(filePath, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const index = trimmed.indexOf("=");
    if (index === -1) {
      continue;
    }

    const key = trimmed.slice(0, index).trim();
    const value = unquoteEnvValue(trimmed.slice(index + 1).trim());
    if (key && (override || !process.env[key])) {
      process.env[key] = value;
    }
  }
}

function unquoteEnvValue(value) {
  if (value.length < 2) {
    return value;
  }

  const first = value[0];
  const last = value[value.length - 1];
  if ((first === "\"" && last === "\"") || (first === "'" && last === "'")) {
    return value.slice(1, -1);
  }

  return value;
}

function parseShellArgs(value) {
  const args = [];
  let current = "";
  let quote = "";
  let escaping = false;

  for (const char of value) {
    if (escaping) {
      current += char;
      escaping = false;
      continue;
    }

    if (char === "\\") {
      escaping = true;
      continue;
    }

    if (quote) {
      if (char === quote) {
        quote = "";
      } else {
        current += char;
      }
      continue;
    }

    if (char === "'" || char === "\"") {
      quote = char;
      continue;
    }

    if (/\s/.test(char)) {
      if (current) {
        args.push(current);
        current = "";
      }
      continue;
    }

    current += char;
  }

  if (current) {
    args.push(current);
  }

  return args;
}

function getErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

module.exports = {
  startServer,
  stopServer,
  paths: {
    rootDir: ROOT_DIR,
    appDataDir: APP_DATA_DIR,
    jobsRoot: JOBS_ROOT,
    dataDir: DATA_DIR
  }
};
