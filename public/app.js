// UI language is independent of the transcript and translation languages.
let interfaceLanguage = "zh-CN";
try { if (localStorage.getItem("interface-language") === "en") interfaceLanguage = "en"; } catch {}
const uiTextSources = new Map();
const uiAttributeSources = [];
const englishUi = {
  "文稿侧栏": "Transcript sidebar", "收起侧栏": "Collapse sidebar", "对话记录": "Conversation",
  "基于当前文稿": "Current transcript", "输入问题": "Question", "针对这份文稿提问…": "Ask about this transcript…",
  "Shift + Enter 换行": "Shift + Enter for a new line", "关闭对话": "Close chat",
  "这期视频的核心观点是什么？": "What are the main arguments?",
  "哪些例子支持这些观点？": "What examples support these arguments?",
  "有哪些可以实践的建议？": "What can I put into practice?",
  "思维导图": "Mind map",
  "下载 PDF": "Download PDF", "下载阅读版 PDF": "Download reading PDF", "下载逐字稿 PDF": "Download transcript PDF", "正在排版…": "Preparing PDF…",
  "文稿下载失败，请稍后重试。": "Could not download the document. Try again.",
  "下载思维导图": "Download mind map", "正在准备导图…": "Preparing map…",
  "请打开文稿，生成主题阅读后再下载思维导图。": "Open the transcript and generate the reading view before downloading the mind map.",
  "请先完成转写再导出 PDF。": "Finish transcription before downloading a PDF.",
  "PDF 导出失败，请稍后重试。": "Could not export PDF. Please try again.",
  "正在导出其他 PDF，请稍后重试。": "Another PDF is being prepared. Please try again shortly.",
  "PDF 导出需要安装 Chromium 或 Chrome。": "PDF export requires Chromium or Chrome on the server.",
  "PDF 导出失败，请检查浏览器与字体配置。": "PDF export failed. Check the server browser and fonts.",
  "视频转写问答": "Video transcript reader", "界面语言": "Interface language", "视频处理工作台": "Video workspace", "处理状态": "Processing status", "文稿视图": "Transcript views", "翻译进度": "Translation progress", "翻译显示方式": "Translation display mode",
  "音频、分段和文稿保存在本机": "Audio, segments, and transcripts are saved on this computer in", "。仅识别声音，不包含画面文字；平台没有独立音轨时会提取含声音的视频。": ". Only speech is transcribed; on-screen text is excluded. A video stream may be used when separate audio is unavailable.", "本地结果：": "Local result: ",
  "https://www.bilibili.com/video/BV... 或其他视频平台链接": "https://www.youtube.com/watch?v=... or another video URL", "每完成一个视频分段，这里会显示已经写入本地的文字。": "Saved text appears here as each audio segment is transcribed.", "例如：这期视频的核心观点是什么？": "For example: What are the main arguments in this video?",
  "未收到当前文稿的翻译状态，请重试。": "No valid translation status was received for this transcript. Try again.", "未收到当前文稿的完整翻译，请重试。": "No complete translation was received for this transcript. Try again.",
  "输入视频链接（B 站、YouTube、抖音等），优先提取音频并按段识别口播。文稿生成后，可以直接围绕内容提问。": "Paste a video link to extract its audio and transcribe it in sections. Read the full transcript, translate it, and ask questions about its contents.",
  "视频链接": "Video URL", "提取并转写": "Extract and transcribe", "读取本地进度": "Load saved progress",
  "任务队列": "Task queue", "按添加顺序处理，可继续添加链接。任务会保存在本机；关闭窗口后继续处理，退出应用后下次启动继续。": "Videos run in order. Add more links at any time. The queue is saved on this computer and resumes when the app restarts.",
  "还没有任务，添加视频链接即可开始。": "No tasks yet. Add a video link to begin.",
  "等待提交视频链接。": "Waiting for a video link.", "等待提交视频链接，或读取本地进度。": "Add a video link or load saved progress.",
  "总进度 · 估算": "Overall progress · estimated", "总进度 · 已完成": "Overall progress · complete", "等待开始": "Waiting to start", "处理结束": "Processing complete",
  "准备与检测": "Preparation", "下载媒体": "Downloading media", "音频转换": "Converting audio", "音频分段": "Splitting audio", "逐段转写": "Transcribing", "主题整理": "Organizing topics",
  "各阶段加权估算，非实际完成比例。": "Weighted estimate across stages, not a measured completion ratio.", "真实分段完成数会单独显示；仅任务结束后到达 100%。": "Completed segments are shown separately. Progress reaches 100% only after processing ends.",
  "已完成": "Complete", "下次继续": "Resume from", "尚未开始": "Not started", "任务状态": "Task status", "等待": "Waiting", "尚未生成": "Not generated",
  "停止处理": "Stop processing", "合集进度": "Playlist progress", "已处理 · 估算": "Processed · estimated", "已处理 · 已结束": "Processed · finished",
  "已保存文稿": "Saved transcript", "下载阅读版 · Markdown": "Download reading view · Markdown", "下载原文": "Download transcript",
  "主题阅读": "Reading view", "逐字稿": "Transcript", "翻译": "Translation", "翻译为": "Translate into", "生成完整翻译": "Translate full transcript", "停止翻译": "Stop translation",
  "完整转写后，可将原始逐字稿翻译为其他语言。": "Complete the transcription to translate the full original transcript.",
  "只看译文": "Translation only", "双语对照": "Bilingual", "下载译文 · Markdown": "Download translation · Markdown", "下载双语 · Markdown": "Download bilingual · Markdown",
  "译文由 AI 生成，可能有误；请结合原文核对。原始逐字稿和问答依据保持独立。": "AI translations can contain errors. Check the original when needed. The original transcript and the source used for Q&A remain separate.",
  "转写结束后，将自动整理主题、重点与目录。原始逐字稿始终保留。": "Topics, highlights, and a contents list will be generated after transcription. The original transcript is preserved.",
  "主题整理 · 估算": "Topic organization · estimated", "主题整理 · 已完成": "Topic organization · complete", "等待整理批次进度。": "Waiting for organization progress.", "独立整理，不影响原始逐字稿。": "The reading view is generated separately from the original transcript.",
  "生成主题阅读": "Generate reading view", "主题阅读 / 概览": "Reading view / Overview", "文稿重点": "Highlights", "主题目录": "Contents",
  "概览、重点与主题标题由 AI 整理，可能有误，请对照原文核实。正文仅移除软件分块标记并分段，未作删改。": "AI-generated summaries, highlights, and topic headings may contain errors. Check the original. Body text only removes software chunk markers and adds paragraph breaks.",
  "文稿问答": "Transcript Q&A", "基于当前 transcript.txt": "Based on the original transcript", "提问": "Ask", "转写完成后，可以在这里提问。": "Ask questions here after transcription completes.",
  "处理日志": "Activity", "最近 8 条": "Last 8 entries", "加入任务队列": "Add to queue", "处理中...": "Processing…", "正在停止...": "Stopping…", "正在停止，请稍候...": "Stopping. Please wait…",
  "按主题阅读，原始逐字稿完整保留。": "Read by topic. The complete original transcript is preserved.",
  "正在整理主题、重点与目录，请稍候。你仍可切换查看逐字稿。": "Organizing topics, highlights, and contents. You can still read the original transcript.",
  "主题整理失败，原始逐字稿不受影响。可以重试。": "The reading view could not be generated. Your original transcript is safe. Try again.",
  "这份文稿尚未整理。生成主题阅读，更轻松地回看重点与原文。": "Generate a reading view to explore topics, highlights, and the original text.",
  "正在整理...": "Organizing…", "重试主题整理": "Retry reading view", "对应原文": "Original text", "视频文稿": "Video transcript", "主题": "Topic",
  "现在可以基于这份文稿提问。": "You can now ask questions about this transcript.", "正在根据文稿生成回答...": "Answering from the original transcript…", "没有生成回答。": "No answer was generated.", "思考中...": "Thinking…",
  "等待中": "Queued", "获取标题": "Fetching title", "处理中": "Processing", "失败": "Failed", "已停止": "Stopped", "查看文稿": "View transcript", "取消": "Cancel", "停止": "Stop", "继续处理": "Resume", "打开原视频": "Open original video",
  "等待处理": "Queued", "等待继续": "Waiting to resume", "等待恢复": "Waiting to resume", "正在处理音频": "Processing audio", "处理失败": "Processing failed", "已停止，已完成的分段保留": "Stopped. Completed segments are preserved.",
  "音频识别已完成，未识别到可转写的语音。": "Audio processing complete. No speech was detected.", "逐字稿已保存，正在整理主题、重点和目录...": "Transcript saved. Organizing topics, highlights, and contents…", "主题阅读版已保存。": "Reading view saved.", "主题整理暂未完成，逐字稿已保留，可以稍后重试。": "The reading view is not ready. The transcript is saved; try again later.",
  "找到已有规范化音频，跳过下载。": "Using existing converted audio. Download skipped.", "找到未完成的音频文件，重新生成。": "Rebuilding an incomplete audio file.", "找到未完成的源音频，重新下载。": "Downloading incomplete source audio again.", "正在用 yt-dlp 提取音频...": "Extracting audio…", "找到已有源音频，跳过下载。": "Using existing source audio. Download skipped.", "正在用 ffmpeg 规范化音频...": "Converting audio…", "找到未完成的音频分段，重新切分。": "Rebuilding incomplete audio segments.", "正在解析合集视频列表...": "Loading playlist videos…",
  "正在获取视频标题…": "Fetching video title…", "正在解析视频标题，现有队列会继续处理。": "Fetching the video title. Existing tasks continue processing.", "队列连接暂时中断，正在重试；后台任务会继续。": "Queue connection interrupted. Retrying; background tasks continue.",
  "等待阶段进度；总百分比为加权估算。": "Waiting for stage progress. Overall progress is a weighted estimate.", "已结束处理，可查看已保存文稿。": "Processing finished. Open the saved transcript to read the results.",
  "进度已停止，保留当前数值；可读取本地进度或重试。": "Processing stopped. Load saved progress or try again.",
  "暂未收到新进度，仍在等待处理结果；耗时较长不代表故障。估算不会跨越当前阶段或批次。": "Waiting for new progress. A long wait does not necessarily mean an error. Estimates stay within the current stage or batch.",
  "每次推进 1%；估算仅限当前阶段或批次，结束前不会到达 100%。": "Progress advances one point at a time within the current stage or batch and stays below 100% until completion.",
  "正在检测是否为合集...": "Checking for a playlist…", "准备任务...": "Preparing task…", "正在主题整理，请稍候。": "Organizing topics. Please wait…", "转写完成 · 主题整理待重试": "Transcription complete · retry reading view",
  "转写完成，结果已保存到本地。": "Transcription complete. Results saved on this computer.", "转写与主题整理完成，结果已保存到本地。": "Transcription and reading view complete. Results saved on this computer.",
  "原文已保存，主题整理待恢复；可读取本地进度或重试。": "Original saved. Load saved progress or retry the reading view.", "原文已保存，正在同步主题整理进度。": "Original saved. Syncing reading view progress.",
  "preparing": "Preparing", "downloading": "Downloading", "normalizing": "Converting audio", "splitting": "Splitting audio", "transcribing": "Transcribing", "complete": "Complete", "failed": "Failed", "stopped": "Stopped",
  "正在读取已保存的翻译…": "Loading saved translation…", "正在翻译完整文稿，可继续阅读原文。": "Translating the full transcript. You can keep reading the original.", "翻译完成，原文完整保留。": "Translation complete. The full original is preserved.", "翻译失败，可重试；原文不受影响。": "Translation failed. Try again; the original is unaffected.", "选择目标语言后，生成完整文稿翻译。": "Choose a language to translate the full transcript.", "已停止翻译，可重试。": "Translation stopped. You can try again.", "正在停止翻译…": "Stopping translation…", "正在翻译…": "Translating…", "重试翻译": "Retry translation", "原文": "Original", "译文": "Translation"
};
function ui(text) {
  const source = String(text ?? "");
  if (interfaceLanguage !== "en") return source;
  if (englishUi[source]) return englishUi[source];
  const patterns = [
    [/^已等待 (.+)$/, (_, time) => `Elapsed ${time}`],
    [/^(\d{1,2}:\d{2}:\d{2}) (.+)$/, (_, time, message) => `${time} ${ui(message)}`],
    [/^音频已就绪：(.+)$/, (_, title) => `Audio ready: ${title}`],
    [/^音频已切成 (\d+) 段。$/, (_, total) => `Audio split into ${total} segments.`],
    [/^跳过已完成音频段 (\d+)\/(\d+)。$/, (_, done, total) => `Skipping completed audio segment ${done}/${total}.`],
    [/^正在识别音频段 (\d+)\/(\d+)\.\.\.$/, (_, done, total) => `Transcribing audio segment ${done}/${total}…`],
    [/^已保存音频段 (\d+)\/(\d+) 到 transcript.txt。$/, (_, done, total) => `Saved audio segment ${done}/${total} to transcript.txt.`],
    [/^找到 (\d+) 个完整音频分段，跳过切分。$/, (_, total) => `Using ${total} saved audio segments. Splitting skipped.`],
    [/^音频 (\d+) 秒，正在按 (\d+) 秒切分\.\.\.$/, (_, duration, chunk) => `Splitting ${duration}s of audio into ${chunk}s segments…`],
    [/^实际已完成 (\d+)\/(\d+) (段|批)$/, (_, done, total, unit) => `${done}/${total} ${unit === "段" ? "segments" : "batches"} completed`],
    [/^正在(.+)，请稍候。$/, (_, stage) => `${ui(stage)}. Please wait…`],
    [/^(\d+) 个处理中 · (\d+) 个等待 · (\d+) 个已完成$/, (_, running, waiting, complete) => `${running} processing · ${waiting} queued · ${complete} complete`],
    [/^第 (\d+) 段$/, (_, n) => `Segment ${n}`], [/^正在第 (\d+) 段$/, (_, n) => `Processing segment ${n}`],
    [/^(\d+)\/(\d+) 个已处理 · (\d+) 个失败$/, (_, done, total, failed) => `${done}/${total} processed · ${failed} failed`],
    [/^(\d+)\/(\d+) 个视频$/, (_, done, total) => `${done}/${total} videos`],
    [/^翻译进度：(\d+)\/(\d+) 段 · (\d+)%$/, (_, done, total, percent) => `${done}/${total} paragraphs · ${percent}%`],
    [/^翻译进度：(\d+)%$/, (_, percent) => `Translation progress: ${percent}%`],
    [/^已加入队列：(.+)$/, (_, title) => `Added to queue: ${title}`], [/^已在队列中：(.+)$/, (_, title) => `Already queued: ${title}`],
    [/^添加失败：(.+)$/, (_, error) => `Could not add task: ${error}`], [/^提问失败：(.+)$/, (_, error) => `Question failed: ${error}`],
    [/^读取进度失败：(.+)$/, (_, error) => `Could not load progress: ${error}`],
    [/^本地进度：(\d+)\/(\d+) 段，(.+)。$/, (_, done, total, next) => `Saved progress: ${done}/${total} segments. ${ui(next)}.`],
    [/^下次从第 (\d+) 段继续$/, (_, n) => `Resume from segment ${n}`], [/^没有待处理片段$/, () => "No remaining segments"]
  ];
  for (const [pattern, replace] of patterns) if (pattern.test(source)) return source.replace(pattern, replace);
  return source;
}
function setUiText(element, source) {
  if (!element) return;
  const last = ui(source);
  if (element.textContent !== last) element.textContent = last;
  uiTextSources.set(element, { source, last });
}
function initializeUiLanguage() {
  for (const element of document.querySelectorAll("[data-ui]")) setUiText(element, element.textContent);
  const attributes = [["[aria-label]", "aria-label"], ["[placeholder]", "placeholder"]];
  for (const [selector, attribute] of attributes) for (const element of document.querySelectorAll(selector)) {
    uiAttributeSources.push({ element, attribute, source: element.getAttribute(attribute) });
  }
  applyUiLanguage();
}
function applyUiLanguage() {
  document.documentElement.lang = interfaceLanguage;
  document.title = ui("视频转写问答");
  for (const [element, entry] of uiTextSources) {
    // Answers and other source content may replace initial product copy.
    if (element.textContent !== entry.last) { uiTextSources.delete(element); continue; }
    entry.last = ui(entry.source);
    element.textContent = entry.last;
  }
  for (const { element, attribute, source } of uiAttributeSources) element.setAttribute(attribute, ui(source));
  const selector = document.querySelector("[data-interface-language]");
  if (selector) selector.value = interfaceLanguage;
}
initializeUiLanguage();
const interfaceLanguageSelect = document.querySelector("[data-interface-language]");
interfaceLanguageSelect?.addEventListener("change", () => {
  interfaceLanguage = interfaceLanguageSelect.value === "en" ? "en" : "zh-CN";
  try { localStorage.setItem("interface-language", interfaceLanguage); } catch {}
  applyUiLanguage();
  if (queueSupported) renderTaskQueue();
  renderReadingState();
  renderTranslationState();
  if (reading) renderReadingDocument();
  if (translation) renderTranslationDocument();
});

const form = document.querySelector("[data-form]");
const urlInput = document.querySelector("[data-url]");
const submitButton = document.querySelector("[data-submit]");
const statusText = document.querySelector("[data-status]");
const progressBar = document.querySelector("[data-progress]");
const transcriptOutput = document.querySelector("[data-transcript]");
const transcriptPath = document.querySelector("[data-transcript-path]");
const logList = document.querySelector("[data-log]");
const qaForm = document.querySelector("[data-qa-form]");
const questionInput = document.querySelector("[data-question]");
const askButton = document.querySelector("[data-ask]");
const answerOutput = document.querySelector("[data-answer]");
const checkStatusButton = document.querySelector("[data-check-status]");
const downloadButton = document.querySelector("[data-download]");
const pdfButton = document.querySelector("[data-download-pdf]");
const mapButton = document.querySelector("[data-download-map]");
const pdfError = document.querySelector("[data-pdf-error]");
let exportingPdf = false;
const summaryCompleted = document.querySelector("[data-summary-completed]");
const summaryNext = document.querySelector("[data-summary-next]");
const summaryStatus = document.querySelector("[data-summary-status]");
const statusPanel = document.querySelector(".status-panel");
const batchPanel = document.querySelector("[data-batch-panel]");
const batchSummary = document.querySelector("[data-batch-summary]");
const batchProgressBar = document.querySelector("[data-batch-progress]");
const batchList = document.querySelector("[data-batch-list]");
const readingView = document.querySelector("[data-reading-view]");
const viewTabs = [...document.querySelectorAll("[data-view]")];
const readingState = document.querySelector("[data-reading-state]");
const readingMessage = document.querySelector("[data-reading-message]");
const readingErrorOutput = document.querySelector("[data-reading-error]");
const readingDocument = document.querySelector("[data-reading-document]");
const readingTitle = document.querySelector("[data-reading-title]");
const readingSummary = document.querySelector("[data-reading-summary]");
const readingPoints = document.querySelector("[data-reading-points]");
const readingToc = document.querySelector("[data-reading-toc]");
const readingSections = document.querySelector("[data-reading-sections]");
const generateReadingButton = document.querySelector("[data-generate-reading]");
const readingDownloadButton = document.querySelector("[data-download-reading]");
const mindMap = createMindMap(document.getElementById("mind-map-view"), {
  saveFile: saveExportFile,
  generate: () => generateReadingButton.click(),
  openTopic(index) {
    selectTranscriptView("reading");
    readingToc.querySelectorAll("a")[index]?.click();
  }
});
const stopButton = document.querySelector("[data-stop]");
const etaText = document.querySelector("[data-progress-eta]");
const queuePanel = document.querySelector("[data-task-queue]");
const queueList = document.querySelector("[data-queue-list]");
const queueFeedback = document.querySelector("[data-queue-feedback]");
const translationView = document.querySelector("[data-translation-view]");
const translationLanguageSelect = document.querySelector("[data-translation-language]");
const generateTranslationButton = document.querySelector("[data-generate-translation]");
const stopTranslationButton = document.querySelector("[data-stop-translation]");
const translationDownloadButton = document.querySelector("[data-download-translation]");
const bilingualDownloadButton = document.querySelector("[data-download-bilingual]");
let translation = null;
let translationStatus = "missing";
let translationError = "";
let translationProgress = { completed: 0, total: 0, percent: 0 };
let translationMode = "translation";
let translationLoading = false;
let translationStopped = false;
let translationTargetKey = "";
let translationRequestId = 0;
let translationPollTimer = null;
let translationGetController = null;
let translationPostController = null;
try {
  const savedLanguage = localStorage.getItem("translation-language");
  if (translationLanguageSelect && [...translationLanguageSelect.options].some(option => option.value === savedLanguage)) translationLanguageSelect.value = savedLanguage;
} catch {}
let queueSupported = false;
let queueInitialized = !queuePanel;
let queueSubmitting = false;
let queueTasks = [];
let selectedQueueTask = "";
let queuePoll = null;
let queueRefreshing = false;
const queueReady = queuePanel ? refreshTaskQueue(true) : Promise.resolve();

let activeRequest = null;
let activeJobId = "";
let documentUrl = urlInput.value.trim();
let documentVersion = 0;
let historyRequestId = 0;
let readingRequestId = 0;
let pendingReadingRequest = 0;
let qaRequestId = 0;
let qaRequest = null;
let qaHasQuestion = false;
let answerRenderFrame = null;
let pendingAnswerMarkdown = "";
let reading = null;
// Validated batches of a run still in progress; never downloadable, never persisted.
let readingPartial = null;
let readingStatus = "missing";
let readingError = "";
let transcriptComplete = false;
let batchMode = false;
let batchVideos = [];
let batchTotalVideos = 0;
let batchCompletedVideos = 0;
let batchVideoIndex = -1;
let batchFinished = false;
let readingPollTimer = null;
let readingPollController = null;
let readingPostController = null;
let lastLegacyLog = { message: "", stage: "", at: -Infinity };
// Server-measured remaining time for the stage currently running. Cleared
// whenever the stage changes or the run stops, because a stale estimate reads
// as a promise the app cannot keep.
let eta = null;
let stopFallbackTimer = null;
// Per-video wall clock of a playlist run, used only for the batch-level estimate:
// the average of the videos this run actually finished, times the ones left.
let batchDurations = [];
let batchVideoStartedAt = 0;

// One injectable clock for progress only; network and UI event loops stay independent.
const progressClock = {
  now: () => Date.now(),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: id => clearInterval(id),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id)
};
const progressStages = [
  ["prepare", "准备与检测", 0, 3], ["download", "下载媒体", 3, 20],
  ["normalize", "音频转换", 20, 28], ["split", "音频分段", 28, 32],
  ["transcribe", "逐段转写", 32, 90], ["reading", "主题整理", 90, 99]
];

// Stage percent is NEVER an overall percent. The visual counter only consumes
// one integer point per tick; terminal results may settle immediately (cached jobs).
function createProgressTracker({ stages, render, clock = progressClock }) {
  let timer = null;
  let state;
  const bounded = value => Math.max(0, Math.min(100, value));
  const emit = () => render({ ...state });
  function reset() {
    clock.clearInterval(timer);
    timer = null;
    state = { value: 0, target: 0, stage: -1, label: "等待开始", running: false,
      outcome: "idle", elapsed: 0, started: 0, changed: 0, percent: null,
      completed: null, total: null, scope: "", estimated: false, authoritative: false };
    emit();
  }
  function tick() {
    if (!state.running) return;
    state.elapsed = Math.max(0, clock.now() - state.started);
    const [, , start, end] = stages[state.stage];
    const waited = Math.max(0, clock.now() - state.changed);
    let fraction = state.percent === null ? 0 : state.percent / 100;
    if (state.total) {
      // Only speculate inside ONE unfinished chunk/batch, never the next one.
      fraction = (state.completed + (state.completed < state.total ? Math.min(0.9, waited / 90000) : 0)) / state.total;
    } else if (state.percent === null && !["transcribe", "reading"].includes(stages[state.stage][0])) {
      fraction = Math.min(0.9, waited / 90000);
    }
    // With no AI batch denominator, wait honestly instead of inventing batches.
    const ceiling = end === 99 ? 99 : end - 1;
    state.target = Math.max(state.target, Math.min(ceiling, Math.floor(start + (end - start) * fraction)));
    if (state.value < state.target) state.value += 1;
    emit();
  }
  function start(stage = stages[0][0]) {
    reset();
    state.running = true;
    state.outcome = "running";
    state.started = clock.now();
    update({ stage, percent: null }, false);
    timer = clock.setInterval(tick, 120);
  }
  function update(event, authoritative = true) {
    if (!state.running) return;
    const index = stages.findIndex(item => item[0] === event.stage);
    if (index < state.stage || index < 0) return;
    if (index > state.stage) {
      Object.assign(state, { stage: index, label: stages[index][1], percent: null,
        completed: null, total: null, scope: "", estimated: false, authoritative: false, changed: clock.now() });
    }
    if (!authoritative && state.authoritative) return;
    const percent = Number.isFinite(event.percent) ? bounded(event.percent) : null;
    const total = Number.isFinite(event.total) && event.total > 0 ? event.total : null;
    const completed = total && Number.isFinite(event.completed) ? Math.max(0, Math.min(total, event.completed)) : null;
    // A delayed count must not rewind the unit being estimated. File percentages
    // may legitimately reset when a downloader switches from video to audio.
    if (total && total === state.total && completed !== null && completed < state.completed) return;
    if (percent !== state.percent || completed !== state.completed || total !== state.total) state.changed = clock.now();
    Object.assign(state, { percent, total: completed === null ? null : total, completed,
      scope: event.scope || "", estimated: Boolean(event.estimated), authoritative: authoritative || state.authoritative });
    // Do not advance here: bursts of network events must not skip a visual point.
    emit();
  }
  function finish(success) {
    if (state.running) state.elapsed = Math.max(0, clock.now() - state.started);
    clock.clearInterval(timer);
    timer = null;
    state.running = false;
    state.outcome = success ? "done" : "stopped";
    if (success) state.value = 100;
    state.target = state.value; // Drop queued animation on failure or cancellation.
    emit();
  }
  function snapshot(event, complete, keepRunning = false) {
    start(event.stage);
    update(event);
    tick();
    state.value = state.target;
    if (keepRunning) emit();
    else finish(complete);
  }
  reset();
  return { start, reset, update, finish, snapshot, get: () => ({ ...state }) };
}

function formatElapsed(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function formatDuration(seconds) {
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600);
    return `${hours} 小时 ${Math.round((seconds % 3600) / 60)} 分`;
  }
  return formatElapsed(seconds * 1000);
}

function formatClock(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

// A stage-progress event either carries a fresh estimate or proves the stage
// has no denominator yet; silence must drop the old number, not keep it alive.
function setEta(event) {
  const seconds = Number.isFinite(event.etaSeconds) && event.etaSeconds > 0 ? Math.round(event.etaSeconds) : null;
  eta = seconds === null || !event.stage
    ? null
    : { stage: event.stage, seconds, basis: event.etaBasis || "", at: progressClock.now() };
}

const etaBasisLabels = {
  "chunk-rate": "按已完成分段均速",
  "stage-rate": "按本阶段已完成比例",
  "stage-time": "按本阶段已耗时"
};

function renderEta(state) {
  const stageName = state.stage >= 0 ? progressStages[state.stage][0] : "";
  const stageEta = eta && eta.stage === stageName && state.running
    ? eta.seconds - (progressClock.now() - eta.at) / 1000
    : null;
  // In batch mode the user waits for the whole playlist, so add the videos that
  // have not started yet on top of the current stage's remaining time. Waiting
  // rows only: the running video is already covered by its own stage estimate.
  const pendingVideos = batchMode && batchDurations.length
    ? batchVideos.filter(video => video.state === "waiting").length
    : 0;
  if (stageEta === null && pendingVideos === 0) {
    etaText.hidden = true;
    setUiText(etaText, "");
    return;
  }
  const averageVideo = batchDurations.length
    ? batchDurations.reduce((sum, value) => sum + value, 0) / batchDurations.length
    : 0;
  const remaining = Math.max(0, (stageEta || 0) + averageVideo * pendingVideos);
  if (remaining <= 0) {
    etaText.hidden = true;
    setUiText(etaText, "");
    return;
  }
  const basis = pendingVideos
    ? `合集剩余 ${pendingVideos} 个视频，按已完成 ${batchDurations.length} 个的平均耗时`
    : etaBasisLabels[eta.basis] || "";
  etaText.hidden = false;
  setUiText(etaText, `${pendingVideos ? "合集预计还需" : "预计还需"} ${formatDuration(remaining)} · 约 ${formatClock(new Date(progressClock.now() + remaining * 1000))} 完成`);
  etaText.title = basis;
}

function progressDetail(state) {
  if (state.total) return `实际已完成 ${state.completed}/${state.total} ${state.label === "逐段转写" ? "段" : "批"}`;
  if (state.percent !== null) return `${state.scope === "file" ? "当前媒体流" : "当前阶段"}${state.estimated ? " · 估算" : " · 实际"} ${Math.floor(state.percent)}%`;
  return state.running ? "等待阶段进度；总百分比为加权估算。" : "各阶段加权估算，非实际完成比例。";
}

function progressNote(state) {
  if (state.outcome === "done") return "已结束处理，可查看已保存文稿。";
  if (state.outcome === "stopped") return "进度已停止，保留当前数值；可读取本地进度或重试。";
  if (state.running && progressClock.now() - state.changed >= 15000) return "暂未收到新进度，仍在等待处理结果；耗时较长不代表故障。估算不会跨越当前阶段或批次。";
  return "每次推进 1%；估算仅限当前阶段或批次，结束前不会到达 100%。";
}

const overallProgress = createProgressTracker({ stages: progressStages, render(state) {
  setProgress(state.value);
  const label = state.outcome === "done" ? "总进度 · 已完成" : "总进度 · 估算";
  setUiText(document.querySelector("[data-progress-label]"), label);
  setUiText(document.querySelector("[data-progress-stage]"), state.outcome === "done" ? "处理结束" : state.label);
  setUiText(document.querySelector("[data-progress-elapsed]"), `已等待 ${formatElapsed(state.elapsed)}`);
  setUiText(document.querySelector("[data-progress-detail]"), progressDetail(state));
  setUiText(document.querySelector("[data-progress-note]"), progressNote(state));
  renderEta(state);
  progressBar.parentElement.setAttribute("aria-label", label);
  progressBar.parentElement.setAttribute("aria-valuetext", `${state.value}%，${label}，${state.label}`);
  if (batchMode) renderBatchProgress(state.value);
} });
const readingProgress = createProgressTracker({ stages: [["reading", "主题整理", 0, 99]], render(state) {
  document.querySelector("[data-reading-progress-panel]").hidden = state.outcome === "idle";
  document.querySelector("[data-reading-percent]").textContent = state.value;
  setUiText(document.querySelector("[data-reading-elapsed]"), `已等待 ${formatElapsed(state.elapsed)}`);
  setUiText(document.querySelector("[data-reading-progress-detail]"), progressDetail(state));
  setUiText(document.querySelector("[data-reading-progress-note]"), progressNote(state));
  const label = state.outcome === "done" ? "主题整理 · 已完成" : "主题整理 · 估算";
  setUiText(document.querySelector("[data-reading-progress-label]"), label);
  const bar = document.querySelector("[data-reading-progress]");
  bar.style.width = `${state.value}%`;
  bar.parentElement.setAttribute("aria-valuenow", String(state.value));
  bar.parentElement.setAttribute("aria-label", label);
  bar.parentElement.setAttribute("aria-valuetext", `${state.value}%，${label}，${progressDetail(state)}`);
} });

function cancelReadingPolling() {
  progressClock.clearTimeout(readingPollTimer);
  readingPollTimer = null;
  readingPollController?.abort();
  readingPollController = null;
  readingPostController?.abort();
  readingPostController = null;
}

function pollReadingProgress(target, requestId, { followResult = false } = {}) {
  const current = () => pendingReadingRequest === requestId && readingRequestId === requestId && isCurrentTarget(target);
  const schedule = () => {
    if (current()) readingPollTimer = progressClock.setTimeout(poll, 1500);
  };
  const settle = (data) => {
    pendingReadingRequest = 0;
    historyRequestId += 1;
    cancelReadingPolling();
    applyReadingState(data);
    const ready = data.readingStatus === "ready" && Boolean(data.reading);
    if (readingProgress.get().running) readingProgress.finish(false);
    overallProgress.finish(ready);
    setStatus(ready ? "转写与主题整理完成，结果已保存到本地。" : "原文已保存，主题整理待恢复；可读取本地进度或重试。");
    // Reading errors must not relabel the saved transcription as failed.
    setStatusKind("success");
  };
  const poll = async () => {
    readingPollTimer = null;
    if (!current()) return;
    const controller = new AbortController();
    readingPollController = controller;
    try {
      const params = new URLSearchParams(target.jobId ? { jobId: target.jobId } : { url: target.url });
      const response = await fetch(`/api/job?${params}`, { signal: controller.signal });
      const data = await response.json();
      if (!current()) return;
      if (!response.ok) throw new Error(data.error || `请求失败：${response.status}`);
      if (target.jobId && data.id && data.id !== target.jobId) throw new Error("进度属于其他文稿，请重新读取。");
      if (followResult && (!["generating", "ready", "failed", "missing"].includes(data.readingStatus)
        || (data.readingStatus === "ready" && data.reading?.version !== 1))) throw new Error("未收到有效的主题整理状态。");
      if (data.readingProgress) {
        readingProgress.update({ stage: "reading", ...data.readingProgress });
        if (followResult) overallProgress.update({ stage: "reading", ...data.readingProgress });
      }
      // Manual runs learn about finished batches from the polled state.
      if (data.readingStatus === "generating" && data.readingPartial) {
        applyReadingState({ readingPartial: data.readingPartial });
      }
      if (followResult && data.readingStatus !== "generating") settle(data);
    } catch (error) {
      // Manual POSTs own their result; history-only observers have no other
      // completion channel, so a lost connection must stop their clock.
      if (followResult && current()) settle({ readingStatus: "failed", readingError: `进度同步中断：${error.message}。请读取本地进度。` });
    } finally {
      if (readingPollController === controller) readingPollController = null;
      schedule(); // Non-overlapping, at least 1.5 seconds after the last response.
    }
  };
  schedule();
}

// A single conversation moves into a native modal on narrow screens.
const sidebar = document.querySelector("[data-sidebar]");
const chatPanel = document.querySelector("#qa-chat");
const chatThread = document.querySelector("[data-thread]");
const chatSource = document.querySelector("[data-qa-source]");
const suggestions = document.querySelector("[data-suggestions]");
const chatLaunch = document.querySelector("[data-qa-launch]");
const chatDrawer = document.querySelector("[data-qa-drawer]");
const chatTab = document.querySelector("[data-show-chat]");
const statusTab = document.querySelector("[data-show-status]");
const narrowReader = matchMedia("(max-width: 840px)");
let showChat = false;
let sidebarFolded = false;
let qaReady = false;
const recentTurns = [];

function layoutSidebar() {
  const mobile = narrowReader.matches;
  if (!mobile && chatDrawer.open) chatDrawer.close();
  const host = mobile ? chatDrawer : sidebar;
  if (chatPanel.parentElement !== host) host.append(chatPanel);
  sidebar.hidden = !mobile && sidebarFolded;
  chatPanel.hidden = !mobile && !showChat;
  document.querySelector("#qa-progress").hidden = !mobile && showChat;
  chatTab.setAttribute("aria-pressed", String(showChat));
  statusTab.setAttribute("aria-pressed", String(!showChat));
  chatLaunch.hidden = mobile ? !qaReady && !qaHasQuestion : !sidebarFolded;
}

function showQuestions() {
  sidebarFolded = false;
  showChat = true;
  layoutSidebar();
  if (narrowReader.matches) {
    if (!chatDrawer.open) chatDrawer.showModal();
  } else {
    const bounds = sidebar.getBoundingClientRect();
    if (bounds.top >= innerHeight || bounds.bottom < 0) sidebar.scrollIntoView({ block: "start" });
  }
  questionInput.focus({ preventScroll: true });
}

function syncSidebar() {
  // Polling the same job must never undo a user's tab or collapse choice.
  if (qaReady !== transcriptComplete) {
    qaReady = transcriptComplete;
    showChat = qaReady;
    layoutSidebar();
  }
  const title = reading?.title || document.querySelector("[data-current-task]").textContent;
  if (title && qaReady) {
    uiTextSources.delete(chatSource);
    if (chatSource.textContent !== title) chatSource.textContent = title;
    if (chatSource.title !== title) chatSource.title = title;
  } else {
    chatSource.removeAttribute("title");
    setUiText(chatSource, "基于当前文稿");
  }
  suggestions.hidden = !qaReady || qaHasQuestion;
}

function resetChat() {
  recentTurns.length = 0;
  questionInput.value = "";
  chatThread.replaceChildren(answerOutput, suggestions);
  if (chatDrawer.open) chatDrawer.close();
  sidebarFolded = false;
  showChat = false;
  qaReady = false;
  layoutSidebar();
}

function beginTurn(question) {
  if (qaHasQuestion) {
    const previous = answerOutput.cloneNode(true);
    previous.removeAttribute("data-answer");
    answerOutput.replaceWith(previous);
  }
  qaHasQuestion = true;
  suggestions.hidden = true;
  const turn = document.createElement("div");
  turn.className = "qa-turn";
  turn.append(textElement("p", question, "qa-question"), answerOutput);
  chatThread.append(turn);
  questionInput.value = "";
}

function rememberTurn(question, answer) {
  if (!answer) return;
  recentTurns.push({ question: question.slice(0, 400), answer: answer.slice(0, 1200) });
  if (recentTurns.length > 3) recentTurns.shift();
}

chatTab.addEventListener("click", showQuestions);
chatLaunch.addEventListener("click", showQuestions);
statusTab.addEventListener("click", () => { showChat = false; layoutSidebar(); });
document.querySelector("[data-sidebar-close]").addEventListener("click", () => {
  sidebarFolded = true;
  layoutSidebar();
  chatLaunch.focus({ preventScroll: true });
});
document.querySelector("[data-drawer-close]").addEventListener("click", () => chatDrawer.close());
narrowReader.addEventListener("change", layoutSidebar);
suggestions.addEventListener("click", event => {
  const choice = event.target.closest("button");
  if (!choice) return;
  questionInput.value = choice.textContent;
  questionInput.focus({ preventScroll: true });
});
questionInput.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.isComposing || event.keyCode === 229 || event.shiftKey) return;
  if (narrowReader.matches && !event.metaKey && !event.ctrlKey) return;
  event.preventDefault();
  if (!askButton.disabled && questionInput.value.trim()) qaForm.requestSubmit();
});
layoutSidebar();

function selectTranscriptView(view) {
  readingView.hidden = view !== "reading";
  mindMap.show(view === "mind-map");
  transcriptOutput.hidden = view !== "raw";
  updatePdfButton();
  if (translationView) translationView.hidden = view !== "translation";
  for (const tab of viewTabs) {
    const selected = tab.dataset.view === view;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  if (view === "translation") syncTranslationTarget();
}

for (const tab of viewTabs) {
  tab.addEventListener("click", () => selectTranscriptView(tab.dataset.view));
  tab.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = viewTabs.indexOf(tab);
    const next = event.key === "Home" ? viewTabs[0] : event.key === "End" ? viewTabs.at(-1)
      : viewTabs[(index + (event.key === "ArrowRight" ? 1 : -1) + viewTabs.length) % viewTabs.length];
    selectTranscriptView(next.dataset.view);
    next.focus();
  });
}

function resetDocument() {
  pdfError.hidden = true;
  const taskHeading = document.querySelector("[data-current-task]");
  if (taskHeading) { taskHeading.hidden = true; taskHeading.textContent = ""; }
  documentVersion += 1;
  clearStopFallback();
  eta = null;
  historyRequestId += 1;
  readingRequestId += 1;
  pendingReadingRequest = 0;
  cancelReadingPolling();
  stopBatchAnimation();
  overallProgress.reset();
  readingProgress.reset();
  flushChunkNotify();
  lastLegacyLog = { message: "", stage: "", at: -Infinity };
  qaRequestId += 1;
  qaRequest?.abort();
  qaRequest = null;
  qaHasQuestion = false;
  resetChat();
  clearAnswerRender();
  documentUrl = urlInput.value.trim();
  activeJobId = "";
  transcriptComplete = false;
  resetTranslation();
  transcriptOutput.value = "";
  setUiText(transcriptPath, "尚未生成");
  reading = null;
  readingPartial = null;
  readingStatus = "missing";
  readingError = "";
  readingTitle.textContent = "";
  readingSummary.textContent = "";
  readingPoints.replaceChildren();
  readingToc.replaceChildren();
  readingSections.replaceChildren();
  setQaPrompt("转写完成后，可以在这里提问。");
  setAskBusy(false);
  selectTranscriptView("reading");
  renderReadingState();
}

function syncDocumentUrl() {
  if (documentUrl === urlInput.value.trim()) return;
  activeRequest?.abort();
  activeRequest = null;
  setBusy(false);
  batchMode = false;
  batchVideos = [];
  batchTotalVideos = 0;
  batchCompletedVideos = 0;
  batchDurations = [];
  batchVideoStartedAt = 0;
  batchVideoIndex = -1;
  batchFinished = false;
  setBatchProgress(0);
  resetDocument();
  updateJobSummary({});
  setStatusKind("idle");
  setStatus("等待提交视频链接，或读取本地进度。");
  batchPanel.hidden = true;
}

urlInput.addEventListener("input", syncDocumentUrl);
urlInput.addEventListener("change", syncDocumentUrl);

// UI requests never own the transcription lock. Both the version and target
// must still match before an asynchronous response may update this document.
function documentTarget() {
  return { version: documentVersion, url: urlInput.value.trim(), jobId: activeJobId };
}

function isCurrentTarget(target) {
  return target.version === documentVersion && target.url === urlInput.value.trim()
    && (!target.jobId || target.jobId === activeJobId);
}

function textElement(tag, text, className = "") {
  const element = document.createElement(tag);
  element.textContent = typeof text === "string" ? text : "";
  if (className) element.className = className;
  return element;
}

function appendPoints(list, points) {
  list.replaceChildren();
  for (const point of Array.isArray(points) ? points : []) {
    list.append(textElement("li", point));
  }
}

function renderReadingDocument(document_ = reading) {
  readingTitle.textContent = document_.title || "视频文稿";
  readingSummary.textContent = document_.summary || "";
  appendPoints(readingPoints, document_.keyPoints);
  readingToc.replaceChildren();
  readingSections.replaceChildren();
  for (const [index, section] of (document_.sections || []).entries()) {
    // Model-provided IDs/HTML never become selectors, anchors or markup.
    const id = `reading-topic-${index + 1}`;
    const article = document.createElement("section");
    article.className = "reading-topic";
    article.setAttribute("aria-labelledby", id);
    const title = textElement("h4", section.title || `主题 ${index + 1}`);
    title.id = id;
    title.tabIndex = -1;
    const link = textElement("a", `${String(index + 1).padStart(2, "0")} / ${section.title || "主题"}`);
    link.href = `#${id}`;
    link.addEventListener("click", (event) => {
      event.preventDefault();
      for (const item of readingToc.querySelectorAll("a")) item.removeAttribute("aria-current");
      link.setAttribute("aria-current", "location");
      title.focus({ preventScroll: true });
      title.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        block: "start"
      });
    });
    const item = document.createElement("li");
    item.append(link);
    readingToc.append(item);
    article.append(title);
    const points = document.createElement("ul");
    points.className = "topic-key-points";
    appendPoints(points, section.keyPoints);
    article.append(points, textElement("p", ui("对应原文"), "original-label"));
    for (const paragraph of section.paragraphs || []) {
      article.append(textElement("p", paragraph, "topic-paragraph"));
    }
    readingSections.append(article);
  }
}

function useReadingPdf() {
  return transcriptOutput.hidden && readingStatus === "ready" && Boolean(reading);
}

function updatePdfButton() {
  pdfButton.disabled = exportingPdf || downloadButton.disabled;
  setUiText(pdfButton, exportingPdf ? "正在排版…" : useReadingPdf() ? "下载阅读版 PDF" : transcriptComplete ? "下载逐字稿 PDF" : "下载 PDF");
}

function renderReadingState() {
  syncSidebar();
  const ready = readingStatus === "ready" && Boolean(reading);
  const generating = readingStatus === "generating" || (readingStatus === "ready" && !reading);
  const preview = generating && Boolean(readingPartial);
  readingState.dataset.state = readingStatus;
  readingView.setAttribute("aria-busy", String(generating));
  readingDocument.hidden = !(ready || preview);
  setUiText(readingMessage, ready ? "按主题阅读，原始逐字稿完整保留。"
    : preview ? `正在整理，已完成 ${readingPartial.sections.length} 个主题，可先阅读；全部完成后才能下载。`
    : generating ? "正在整理主题、重点与目录，请稍候。你仍可切换查看逐字稿。"
    : readingStatus === "failed" ? "主题整理失败，原始逐字稿不受影响。可以重试。"
    : transcriptComplete ? "这份文稿尚未整理。生成主题阅读，更轻松地回看重点与原文。"
    : "转写结束后，将自动整理主题、重点与目录。原始逐字稿始终保留。");
  readingErrorOutput.textContent = readingError;
  readingErrorOutput.hidden = readingStatus !== "failed" || !readingError;
  generateReadingButton.hidden = ready || !transcriptComplete;
  generateReadingButton.disabled = generating;
  setUiText(generateReadingButton, generating ? "正在整理..."
    : readingStatus === "failed" ? "重试主题整理" : "生成主题阅读");
  const hasTarget = Boolean(activeJobId || documentUrl);
  downloadButton.disabled = !transcriptComplete || !hasTarget;
  updatePdfButton();
  mapButton.disabled = !ready || !reading.sections?.length || !hasTarget;
  readingDownloadButton.disabled = !ready || !hasTarget;
  mindMap.update(ready ? reading : preview ? readingPartial : null, {
    generating, failed: readingStatus === "failed", transcriptComplete, english: interfaceLanguage === "en"
  });
}

function applyReadingState(data) {
  if (data.reading !== undefined) {
    reading = data.reading && data.reading.version === 1 ? data.reading : null;
  }
  if (data.readingPartial !== undefined) {
    readingPartial = data.readingPartial && data.readingPartial.version === 1 ? data.readingPartial : null;
  }
  if (data.readingStatus !== undefined) readingStatus = data.readingStatus;
  if (data.readingError !== undefined) readingError = data.readingError || "";
  if (readingStatus === "generating" && !readingProgress.get().running) readingProgress.start();
  if (data.readingProgress && readingStatus === "generating") readingProgress.update({ stage: "reading", ...data.readingProgress });
  if (readingStatus === "ready" && reading) {
    readingPartial = null;
    // The last batch's progress can arrive after polling has already stopped.
    const progress = readingProgress.get();
    if (progress.running && progress.total) {
      readingProgress.update({ stage: "reading", completed: progress.total, total: progress.total, percent: 100 });
    }
    readingProgress.finish(true);
    renderReadingDocument(reading);
  } else if (readingStatus === "failed") {
    // A preview is only trustworthy while its run is alive; drop it on failure.
    readingPartial = null;
    readingProgress.finish(false);
  } else if (readingStatus === "generating" && readingPartial) {
    renderReadingDocument(readingPartial);
  }
  renderReadingState();
}

// The raw view is a <textarea>, and assigning `.value` throws away its scroll
// offset and selection. During a running job that fires on every chunk, so the
// reader kept getting snapped back to the top mid-sentence. Keep them where
// they were, and only follow the tail when they are already at the bottom.
function transcriptAtTail(el) {
  if (el.hidden || el.clientHeight === 0) return false;
  return el.scrollTop + el.clientHeight >= el.scrollHeight - 32;
}

function renderTranscript(text) {
  const el = transcriptOutput;
  const followTail = transcriptAtTail(el);
  const previousScroll = el.scrollTop;
  const selectionStart = el.selectionStart;
  const selectionEnd = el.selectionEnd;
  const selectionDirection = el.selectionDirection;

  el.value = text;

  if (followTail) {
    el.scrollTop = el.scrollHeight;
    return;
  }

  el.scrollTop = previousScroll;
  try {
    el.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
  } catch {
    // A shrinking transcript can invalidate the old offsets; ignoring is fine.
  }
}

function completeDocument(event) {
  historyRequestId += 1;
  readingRequestId += 1;
  pendingReadingRequest = 0;
  cancelReadingPolling();
  activeJobId = event.jobId || activeJobId;
  if (typeof event.transcript === "string") renderTranscript(event.transcript);
  if (event.transcriptPath) transcriptPath.textContent = event.transcriptPath;
  transcriptComplete = Boolean(transcriptOutput.value.trim());
  syncTranslationTarget();
  applyReadingState(event);
  if (readingProgress.get().running) readingProgress.finish(false);
  if (document.getElementById("mind-map-view").hidden) selectTranscriptView("reading");
}

generateReadingButton.addEventListener("click", async () => {
  syncDocumentUrl();
  if (!transcriptComplete || generateReadingButton.disabled || readingStatus === "ready") return;
  const target = documentTarget();
  const requestId = ++readingRequestId;
  pendingReadingRequest = requestId;
  historyRequestId += 1;
  readingStatus = "generating";
  readingPartial = null;
  readingError = "";
  cancelReadingPolling();
  const controller = new AbortController();
  readingPostController = controller;
  readingProgress.start();
  pollReadingProgress(target, requestId);
  renderReadingState();
  try {
    const response = await fetch("/api/reading", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(target.jobId ? { jobId: target.jobId } : { url: target.url }),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!isCurrentTarget(target) || requestId !== readingRequestId) return;
    if (!response.ok) throw new Error(data.error || `请求失败：${response.status}`);
    if ((target.jobId && data.jobId !== target.jobId) || data.readingStatus !== "ready" || data.reading?.version !== 1) {
      throw new Error("未收到当前文稿的阅读版，请重试。");
    }
    if (data.jobId) activeJobId = data.jobId;
    applyReadingState({ ...data, readingError: "" });
  } catch (error) {
    if (!isCurrentTarget(target) || requestId !== readingRequestId) return;
    readingStatus = "failed";
    readingError = error.message;
    readingProgress.finish(false);
    renderReadingState();
  } finally {
    if (isCurrentTarget(target) && requestId === readingRequestId) {
      pendingReadingRequest = 0;
      cancelReadingPolling();
      historyRequestId += 1;
    }
  }
});

function clearTranslationNetwork() {
  clearTimeout(translationPollTimer);
  translationPollTimer = null;
  translationGetController?.abort();
  translationPostController?.abort();
  translationGetController = null;
  translationPostController = null;
}

function resetTranslation() {
  translationRequestId += 1;
  clearTranslationNetwork();
  translationTargetKey = "";
  translation = null;
  translationStatus = "missing";
  translationError = "";
  translationLoading = false;
  translationStopped = false;
  translationProgress = { completed: 0, total: 0, percent: 0 };
  document.querySelector("[data-translation-paragraphs]")?.replaceChildren();
  renderTranslationState();
}

function selectedTranslationLanguage() { return translationLanguageSelect?.value || "en"; }
function translationTarget() { return { ...documentTarget(), targetLanguage: selectedTranslationLanguage() }; }
function translationPayload(target) {
  return { ...(target.jobId ? { jobId: target.jobId } : { url: target.url }), targetLanguage: target.targetLanguage };
}
function isCurrentTranslation(target, requestId) {
  return requestId === translationRequestId && isCurrentTarget(target) && target.targetLanguage === selectedTranslationLanguage();
}

function renderTranslationDocument() {
  if (!translationView || !translation) return;
  const title = document.querySelector("[data-translation-title]");
  if (title) title.textContent = translation.title || ui("视频文稿");
  const container = document.querySelector("[data-translation-paragraphs]");
  if (!container) return;
  const fragment = document.createDocumentFragment();
  for (const paragraph of translation.paragraphs || []) {
    const section = document.createElement("section");
    section.className = "translation-paragraph";
    if (translationMode === "bilingual") {
      section.append(textElement("p", ui("原文"), "original-label"));
      const original = textElement("p", paragraph.sourceText, "translation-source");
      original.dir = "auto";
      section.append(original, textElement("p", ui("译文"), "original-label"));
    }
    const translated = textElement("p", paragraph.translatedText, "translation-text");
    translated.lang = selectedTranslationLanguage();
    translated.dir = selectedTranslationLanguage() === "ar" ? "rtl" : "auto";
    section.append(translated);
    fragment.append(section);
  }
  container.replaceChildren(fragment);
}

function renderTranslationState() {
  if (!translationView) return;
  const generating = translationStatus === "generating";
  const stopping = translationStatus === "stopping";
  const ready = translationStatus === "ready" && Boolean(translation);
  const state = document.querySelector("[data-translation-state]");
  if (state) state.dataset.state = translationStatus;
  translationView.setAttribute("aria-busy", String(generating || stopping || translationLoading));
  const message = translationLoading ? "正在读取已保存的翻译…"
    : stopping ? "正在停止翻译…"
    : generating ? "正在翻译完整文稿，可继续阅读原文。"
    : ready ? "翻译完成，原文完整保留。"
    : translationStopped ? "已停止翻译，可重试。"
    : translationStatus === "failed" ? "翻译失败，可重试；原文不受影响。"
    : transcriptComplete ? "选择目标语言后，生成完整文稿翻译。"
    : "完整转写后，可将原始逐字稿翻译为其他语言。";
  setUiText(document.querySelector("[data-translation-message]"), message);
  const error = document.querySelector("[data-translation-error]");
  if (error) { error.textContent = translationError; error.hidden = !translationError; }
  if (generateTranslationButton) {
    generateTranslationButton.disabled = !transcriptComplete || translationLoading || generating || stopping || ready;
    setUiText(generateTranslationButton, generating ? "正在翻译…" : translationStatus === "failed" || translationStopped ? "重试翻译" : "生成完整翻译");
  }
  if (stopTranslationButton) { stopTranslationButton.hidden = !generating && !stopping; stopTranslationButton.disabled = stopping; }
  const progressPanel = document.querySelector("[data-translation-progress-panel]");
  if (progressPanel) progressPanel.hidden = !generating && !stopping;
  const percent = Math.max(0, Math.min(100, Number(translationProgress.percent) || 0));
  const bar = document.querySelector("[data-translation-progress]");
  if (bar) { bar.value = percent; bar.setAttribute("aria-label", ui("翻译进度")); }
  setUiText(document.querySelector("[data-translation-progress-label]"), translationProgress.total
    ? `翻译进度：${translationProgress.completed}/${translationProgress.total} 段 · ${Math.floor(percent)}%`
    : `翻译进度：${Math.floor(percent)}%`);
  const actions = document.querySelector("[data-translation-actions]");
  const article = document.querySelector("[data-translation-document]");
  if (actions) actions.hidden = !ready;
  if (article) article.hidden = !ready;
  if (translationDownloadButton) translationDownloadButton.disabled = !ready;
  if (bilingualDownloadButton) bilingualDownloadButton.disabled = !ready;
  for (const button of document.querySelectorAll("[data-translation-mode]")) button.setAttribute("aria-pressed", String(button.dataset.translationMode === translationMode));
}

function applyTranslationState(data, target, requestId) {
  if (!isCurrentTranslation(target, requestId)) return false;
  if ((target.jobId && data.jobId !== target.jobId) || data.targetLanguage !== target.targetLanguage
    || !["missing", "generating", "ready", "failed"].includes(data.translationStatus)) throw new Error(ui("未收到当前文稿的翻译状态，请重试。"));
  if (data.translationStatus === "ready" && (data.translation?.version !== 1 || data.translation.targetLanguage !== target.targetLanguage || !Array.isArray(data.translation.paragraphs))) {
    throw new Error(ui("未收到当前文稿的完整翻译，请重试。"));
  }
  translationStatus = data.translationStatus;
  translation = data.translationStatus === "ready" ? data.translation : null;
  translationError = data.translationError || "";
  translationLoading = false;
  if (data.translationProgress) translationProgress = data.translationProgress;
  if (translation) renderTranslationDocument();
  renderTranslationState();
  return true;
}

function scheduleTranslationPoll(target, requestId) {
  if (!isCurrentTranslation(target, requestId) || translationStatus !== "generating") return;
  clearTimeout(translationPollTimer);
  translationPollTimer = setTimeout(() => loadTranslationState(target, requestId), 1200);
}

async function loadTranslationState(target, requestId) {
  if (!isCurrentTranslation(target, requestId)) return;
  const controller = new AbortController();
  translationGetController = controller;
  try {
    const response = await fetch(`/api/translation?${new URLSearchParams(translationPayload(target))}`, { signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (!isCurrentTranslation(target, requestId)) return;
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    if (!applyTranslationState(data, target, requestId)) return;
    if (translationStatus === "generating") scheduleTranslationPoll(target, requestId);
    else {
      translationRequestId += 1;
      clearTranslationNetwork();
    }
  } catch (error) {
    if (!isCurrentTranslation(target, requestId) || error.name === "AbortError") return;
    if (translationPostController) { scheduleTranslationPoll(target, requestId); return; }
    translationLoading = false;
    translationStatus = "failed";
    translationError = error.message;
    renderTranslationState();
  } finally {
    if (translationGetController === controller) translationGetController = null;
  }
}

function syncTranslationTarget() {
  if (!translationView) return;
  const target = translationTarget();
  const key = JSON.stringify([target.version, target.jobId, target.url, target.targetLanguage, transcriptComplete]);
  if (translationTargetKey === key) { renderTranslationState(); return; }
  resetTranslation();
  translationTargetKey = key;
  if (!transcriptComplete || !(target.jobId || target.url)) return;
  translationLoading = true;
  renderTranslationState();
  loadTranslationState(target, translationRequestId);
}

translationLanguageSelect?.addEventListener("change", () => {
  try { localStorage.setItem("translation-language", selectedTranslationLanguage()); } catch {}
  syncTranslationTarget();
});
for (const button of document.querySelectorAll("[data-translation-mode]")) button.addEventListener("click", () => {
  translationMode = button.dataset.translationMode === "bilingual" ? "bilingual" : "translation";
  renderTranslationState();
  renderTranslationDocument();
});

generateTranslationButton?.addEventListener("click", async () => {
  syncDocumentUrl();
  if (!transcriptComplete || generateTranslationButton.disabled) return;
  const target = translationTarget();
  const requestId = ++translationRequestId;
  clearTranslationNetwork();
  translation = null;
  translationStatus = "generating";
  translationStopped = false;
  translationError = "";
  translationProgress = { completed: 0, total: 0, percent: 0 };
  const controller = new AbortController();
  translationPostController = controller;
  renderTranslationState();
  scheduleTranslationPoll(target, requestId);
  try {
    const response = await fetch("/api/translation", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(translationPayload(target)), signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (!isCurrentTranslation(target, requestId)) return;
    if (!response.ok) throw new Error(data.error || data.translationError || `HTTP ${response.status}`);
    applyTranslationState(data, target, requestId);
    if (translationStatus === "generating") scheduleTranslationPoll(target, requestId);
    else { translationRequestId += 1; clearTranslationNetwork(); }
  } catch (error) {
    if (!isCurrentTranslation(target, requestId) || error.name === "AbortError") return;
    translationStatus = "failed";
    translationError = error.message;
    translationRequestId += 1;
    clearTranslationNetwork();
    renderTranslationState();
  } finally {
    if (translationPostController === controller) translationPostController = null;
  }
});

stopTranslationButton?.addEventListener("click", async () => {
  if (translationStatus !== "generating" || stopTranslationButton.disabled) return;
  const target = translationTarget();
  const requestId = ++translationRequestId;
  clearTranslationNetwork();
  translationStatus = "stopping";
  renderTranslationState();
  try {
    const response = await fetch("/api/translation/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(translationPayload(target)) });
    const data = await response.json().catch(() => ({}));
    if (!isCurrentTranslation(target, requestId)) return;
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    // Completion may win the cancellation race; keep that completed document.
    if (data.translationStatus === "ready") applyTranslationState(data, target, requestId);
    else { translationStatus = "missing"; translationStopped = true; translationError = ""; renderTranslationState(); }
  } catch (error) {
    if (!isCurrentTranslation(target, requestId)) return;
    translationStatus = "failed";
    translationError = error.message;
    renderTranslationState();
  }
});

function downloadTranslation(format) {
  if (!translation || translationStatus !== "ready") return;
  const params = new URLSearchParams({ ...translationPayload(translationTarget()), format });
  downloadText(params);
}
translationDownloadButton?.addEventListener("click", () => downloadTranslation("translation"));
bilingualDownloadButton?.addEventListener("click", () => downloadTranslation("bilingual"));
renderTranslationState();

function clearStopFallback() {
  if (stopFallbackTimer !== null) progressClock.clearTimeout(stopFallbackTimer);
  stopFallbackTimer = null;
}

// A packaged build from before /api/stop exists cannot confirm the halt, so the
// stream itself is the only thing left to close. Completed chunks stay on disk.
function finishStopLocally() {
  clearStopFallback();
  if (!overallProgress.get().running) return;
  activeRequest?.abort();
}

stopButton.addEventListener("click", async () => {
  if (stopButton.disabled) return;
  stopButton.disabled = true;
  setUiText(stopButton, "正在停止...");
  setStatus("正在停止，请稍候...");
  addLog("已发出停止请求：正在中断下载、转码与识别。");
  // A batch owns one job per video and the prepare stage may not have reported a
  // jobId yet, so the aggregate stop is the only request that always covers it.
  const payload = batchMode || !activeJobId ? { all: true } : { jobId: activeJobId };
  clearStopFallback();
  stopFallbackTimer = progressClock.setTimeout(finishStopLocally, 6000);
  try {
    const response = await fetch("/api/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!response.ok) finishStopLocally();
  } catch {
    finishStopLocally();
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!queueInitialized) await queueReady;
  if (queueSupported) {
    await enqueueVideo();
    return;
  }

  const url = urlInput.value.trim();
  if (!url || activeRequest) {
    return;
  }

  resetDocument();
  const request = new AbortController();
  activeRequest = request;
  batchMode = false;
  batchVideos = [];
  batchTotalVideos = 0;
  batchCompletedVideos = 0;
  batchDurations = [];
  batchVideoStartedAt = 0;
  batchVideoIndex = -1;
  batchFinished = false;
  batchPanel.hidden = true;
  setBatchProgress(0);
  requestNotifyPermission();
  flushChunkNotify();
  setStatusKind("running");
  setBusy(true);
  overallProgress.start();
  updateJobSummary({ completedChunks: 0, totalChunks: 0, status: "preparing" });
  setStatus("正在检测是否为合集...");
  addLog("提交视频链接，开始准备转写任务。");
  setQaPrompt("转写完成后，可以在这里提问。");

  try {
    // Step 1: Check if URL is a playlist
    const checkResponse = await fetch("/api/playlist-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
      signal: request.signal
    });
    const checkData = await checkResponse.json().catch(() => ({}));
    if (activeRequest !== request || urlInput.value.trim() !== url) return;
    if (!checkResponse.ok) throw new Error(checkData.error || `请求失败：${checkResponse.status}`);

    if (checkData.isPlaylist) {
      // Batch mode: process playlist
      batchMode = true;
      batchTotalVideos = checkData.count;
      batchCompletedVideos = 0;
      batchDurations = [];
      batchVideos = (checkData.entries || []).map((e, i) => ({
        index: i, title: e.title, url: e.url, state: "waiting", jobId: ""
      }));
      batchPanel.hidden = false;
      renderBatchList();
      setBatchProgress(0);
      setUiText(batchSummary, `0/${batchTotalVideos} 个视频`);
      setStatus(`检测到合集：${batchTotalVideos} 个视频，开始处理...`);
      addLog(`检测到合集，共 ${batchTotalVideos} 个视频。`);

      const batchResponse = await fetch("/api/transcribe-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
        signal: request.signal
      });

      if (!batchResponse.ok || !batchResponse.body) {
        const error = await batchResponse.json().catch(() => ({}));
        throw new Error(error.error || `请求失败：${batchResponse.status}`);
      }

      await readNdjsonStream(batchResponse.body, request, url);
    } else {
      // Single video mode
      setStatus("准备任务...");
      addLog("单个视频，开始转写。");

      const response = await fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
        signal: request.signal
      });

      if (!response.ok || !response.body) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || `请求失败：${response.status}`);
      }

      await readNdjsonStream(response.body, request, url);
    }
    if (activeRequest === request && (overallProgress.get().running || (batchMode && !batchFinished))) {
      throw new Error("连接已结束，但尚未收到完成确认。请读取本地进度后重试。");
    }
  } catch (error) {
    if (activeRequest !== request || urlInput.value.trim() !== url) return;
    overallProgress.finish(false);
    stopBatchAnimation();
    if (readingProgress.get().running) applyReadingState({ readingStatus: "failed", readingError: "处理已中断，请重试主题整理。" });
    const message = error.name === "AbortError" ? "已停止。" : `处理失败：${error.message}`;
    setStatusKind(error.name === "AbortError" ? "idle" : "error");
    flushChunkNotify();
    if (error.name !== "AbortError") {
      notifyDesktop("转写失败", message);
    }
    setStatus(message);
    addLog(message, error.name === "AbortError" ? "" : "error");
  } finally {
    clearStopFallback();
    if (activeRequest === request) {
      activeRequest = null;
      setBusy(false);
    }
  }
});

async function readNdjsonStream(body, request, url) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const dispatch = (line) => {
    if (activeRequest === request && urlInput.value.trim() === url) handleEvent(JSON.parse(line));
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (line.trim()) {
        dispatch(line);
      }
    }
  }

  if (buffer.trim()) {
    dispatch(buffer);
  }
}

function handleEvent(event) {
  const expectedJob = activeJobId || (batchMode ? batchVideos[batchVideoIndex]?.jobId : "");
  if (event.type !== "batch-video-start" && event.jobId && expectedJob && event.jobId !== expectedJob) return;
  if (event.type !== "batch-video-start" && event.batchVideoIndex !== undefined && event.batchVideoIndex !== batchVideoIndex) return;
  if (["batch-video-done", "batch-video-error"].includes(event.type) && event.videoIndex !== batchVideoIndex) return;
  // Stream updates supersede any earlier history snapshot.
  historyRequestId += 1;
  if (event.type === "stopped") {
    // The server confirms the stop only after its child processes are gone, so
    // this event — not the local fetch abort — is what ends the run.
    clearStopFallback();
    eta = null;
    batchFinished = true;
    if (overallProgress.get().running) overallProgress.finish(false);
    if (readingProgress.get().running) readingProgress.finish(false);
    stopBatchAnimation();
    setStatusKind("idle");
    setStatus(event.message || "已手动停止，已完成的部分都保留在本地。");
    addLog("已停止处理，已完成的分段保存在本地，重新提交同一链接会从断点继续。", "");
    flushChunkNotify();
    // Release the form immediately: a server that keeps the stream open while its
    // children wind down must not leave the UI stuck on "正在停止...".
    activeRequest = null;
    setBusy(false);
    return;
  }
  if (event.type === "stage-progress") {
    if (!overallProgress.get().running) return;
    if (event.jobId) activeJobId = event.jobId;
    const previousStage = overallProgress.get().stage;
    overallProgress.update(event);
    const current = overallProgress.get();
    if (progressStages[current.stage]?.[0] !== event.stage) return;
    setEta(event);
    if (current.stage !== previousStage) setStatus(`正在${current.label}，请稍候。`);
    setUiText(summaryStatus, current.label);
    if (event.stage === "transcribe" && current.total) {
      updateJobSummary({ completedChunks: current.completed, totalChunks: current.total, status: current.label });
    }
    if (event.stage === "reading" && !pendingReadingRequest) {
      if (!readingProgress.get().running && !["ready", "failed"].includes(readingStatus)) applyReadingState({ readingStatus: "generating" });
      readingProgress.update(event);
    }
    return; // High-frequency stage values belong in the meter, not the log.
  }
  if (event.type === "reading-status") {
    if (!overallProgress.get().running) return;
    if (event.jobId) activeJobId = event.jobId;
    readingRequestId += 1;
    pendingReadingRequest = 0;
    cancelReadingPolling();
    if (event.readingStatus === "generating") {
      overallProgress.update({ stage: "reading", percent: null }, false);
      setStatus("正在主题整理，请稍候。");
    }
    applyReadingState(event);
    if (event.message) addLog(event.message);
    return; // Theme-generation errors must not change transcription status.
  }

  // Batch-specific events
  if (event.type === "batch-start" || event.type === "batch-info") {
    if (event.type === "batch-info" && batchVideoIndex < 0 && Number.isSafeInteger(event.totalVideos) && event.totalVideos > 0) {
      // The server resolves the playlist again: that result, not preflight,
      // defines the denominator and which waiting rows belong to this run.
      batchTotalVideos = event.totalVideos;
      batchVideos = Array.from({ length: batchTotalVideos }, (_, index) => ({
        index, title: `视频 ${index + 1}`, url: "", state: "waiting", jobId: ""
      }));
      renderBatchList();
      renderBatchProgress();
    }
    if (event.message) {
      setStatus(event.message);
      addLog(event.message);
    }
    return;
  }

  if (event.type === "batch-video-start") {
    if (batchFinished || event.videoIndex <= batchVideoIndex) return;
    batchVideoIndex = event.videoIndex;
    batchVideoStartedAt = progressClock.now();
    stopBatchAnimation();
    resetDocument();
    overallProgress.start();
    updateJobSummary({ status: "preparing" });
    setStatusKind("running");
    const video = batchVideos[event.videoIndex];
    updateBatchVideo(event.videoIndex, { state: "processing", jobId: event.jobId || "",
      title: event.videoTitle || video?.title || `视频 ${event.videoIndex + 1}`,
      url: event.videoUrl || video?.url || "" });
    scrollToBatchVideo(event.videoIndex);
    setStatus(event.message);
    addLog(event.message);
    return;
  }

  if (event.type === "batch-video-done") {
    updateBatchVideo(event.videoIndex, { state: "done", jobId: event.jobId });
    if (batchVideoStartedAt) batchDurations.push(progressClock.now() - batchVideoStartedAt);
    batchVideoStartedAt = 0;
    overallProgress.finish(true);
    flushChunkNotify();
    notifyDesktop("合集进度", event.message || "一个视频已完成。");
    completeDocument(event);
    setQaPrompt("现在可以基于这份文稿提问。");
    setStatus(readingStatus === "failed" ? "转写完成 · 主题整理待重试" : event.message);
    addLog(event.message);
    return;
  }

  if (event.type === "batch-video-error") {
    updateBatchVideo(event.videoIndex, { state: "error" });
    batchVideoStartedAt = 0; // A failed video says nothing about the average length.
    overallProgress.finish(false);
    if (readingProgress.get().running) applyReadingState({ readingStatus: "failed", readingError: "处理已中断，请重试主题整理。" });
    setStatusKind("error");
    flushChunkNotify();
    notifyDesktop("合集视频失败", event.message || "合集中的一个视频处理失败。");
    setStatus(event.message);
    addLog(event.message, "error");
    return;
  }

  if (event.type === "batch-done") {
    batchFinished = true;
    if (overallProgress.get().running) overallProgress.finish(false);
    if (readingProgress.get().running) readingProgress.finish(false);
    renderBatchProgress();
    const failed = batchVideos.filter(video => video.state === "error").length;
    const unfinished = batchVideos.filter(video => !["done", "error"].includes(video.state)).length;
    const message = unfinished ? `合集已停止，${unfinished} 个视频未结束，${failed} 个失败。`
      : failed ? `合集已处理完毕，${failed} 个视频失败，可重试。` : "合集内全部视频转写完成。";
    setStatusKind(failed || unfinished ? "error" : "success");
    setStatus(message);
    addLog(message, failed || unfinished ? "error" : "success");
    flushChunkNotify();
    notifyDesktop("合集转写完成", message);
    return;
  }

  // Late stream payloads cannot resurrect a terminated video's state.
  if (!overallProgress.get().running) return;
  // Single video events
  if (event.jobId) {
    activeJobId = event.jobId;
  }

  const legacyStages = {
    prepare: "prepare", playlist: "prepare", download: "download", download_retry: "download",
    normalize: "normalize", downloaded: "normalize", split: "split", chunks_ready: "transcribe",
    transcribing: "transcribe", saved: "transcribe", retry: "transcribe"
  };
  // Media reuse and damaged-file recovery also use "resume". Only a resume
  // carrying chunk progress identifies transcription; its message alone does not.
  const resumedChunk = event.step === "resume" && (Number.isFinite(event.progress)
    || (event.totalChunks > 0 && Number.isFinite(event.completedChunks)));
  const legacyStage = legacyStages[event.step] || (resumedChunk || event.type === "progress" ? "transcribe" : null);
  if (legacyStage) overallProgress.update({
    stage: legacyStage, percent: event.progress,
    completed: event.completedChunks, total: event.totalChunks
  }, false);
  const staleStage = legacyStage && progressStages.findIndex(stage => stage[0] === legacyStage) < overallProgress.get().stage;

  if (event.message && !staleStage) {
    setStatus(event.message);
    const kind = event.type === "done" || event.step === "saved" ? "success"
      : event.type === "error" ? "error"
      : "running";
    const progressMessage = event.type === "progress" || (event.type === "status" && event.progress !== undefined);
    if (!progressMessage || (event.message !== lastLegacyLog.message
      && (legacyStage !== lastLegacyLog.stage || progressClock.now() - lastLegacyLog.at >= 5000))) {
      addLog(event.message, kind);
      if (progressMessage) lastLegacyLog = { message: event.message, stage: legacyStage, at: progressClock.now() };
    }
    if (event.step === "saved") {
      notifyChunkProgress(event.message);
    }
  }

  if (event.transcript !== undefined) {
    renderTranscript(event.transcript);
  }

  if (event.transcriptPath) {
    transcriptPath.textContent = event.transcriptPath;
  }

  if (event.progress !== undefined && !staleStage) {
    setUiText(summaryStatus, overallProgress.get().label);
  }

  if (event.type === "done") {
    overallProgress.finish(true);
    setStatusKind("success");
    setStatus(event.readingStatus === "failed" || readingStatus === "failed"
      ? "转写完成 · 主题整理待重试" : "转写完成，结果已保存到本地。");
    addLog("全部视频分段已完成。", "success");
    flushChunkNotify();
    notifyDesktop("转写完成", event.title ? `《${event.title}》已全部转写完毕。` : "全部视频分段已完成。");
    setQaPrompt("现在可以基于这份文稿提问。");
    completeDocument(event);
    loadJobStatus({ summaryOnly: true }).catch(() => {});
  }

  if (event.type === "error") {
    flushChunkNotify();
    setStatusKind("error");
    addLog(event.error || "未知错误", "error");
    notifyDesktop("转写失败", event.error || "未知错误");
    throw new Error(event.error || "未知错误");
  }
}

function setBusy(isBusy) {
  submitButton.disabled = isBusy;
  urlInput.disabled = isBusy;
  checkStatusButton.disabled = isBusy;
  setUiText(submitButton, queueSupported ? "加入任务队列" : isBusy ? "处理中..." : "提取并转写");
  stopButton.hidden = !isBusy;
  stopButton.disabled = false;
  setUiText(stopButton, "停止处理");
}

function setStatus(message) {
  setUiText(statusText, message);
}

function setProgress(value) {
  const progress = Math.max(0, Math.min(100, Math.floor(Number(value) || 0)));
  progressBar.style.width = `${progress}%`;
  document.querySelector("[data-progress-percent]").textContent = progress;
  progressBar.parentElement.setAttribute("aria-valuenow", String(progress));
}

let batchAnimation = null;
let batchVisible = 0;
let batchTarget = 0;
function stopBatchAnimation() {
  progressClock.clearInterval(batchAnimation);
  batchAnimation = null;
  batchTarget = batchVisible;
}

function setBatchProgress(value) {
  stopBatchAnimation();
  batchVisible = Math.max(0, Math.min(100, Math.floor(Number(value) || 0)));
  batchTarget = batchVisible;
  paintBatchProgress();
}

function paintBatchProgress() {
  batchProgressBar.style.width = `${batchVisible}%`;
  document.querySelector("[data-batch-percent]").textContent = batchVisible;
  batchProgressBar.parentElement.setAttribute("aria-valuenow", String(batchVisible));
  batchProgressBar.parentElement.setAttribute("aria-valuetext", `${batchVisible}%，${batchSummary.textContent}`);
}

function renderBatchProgress(current = 0) {
  const failed = batchVideos.filter(video => video.state === "error").length;
  batchCompletedVideos = batchVideos.filter(video => ["done", "error"].includes(video.state)).length;
  const fraction = batchVideos[batchVideoIndex]?.state === "processing" ? current / 100 : 0;
  setUiText(batchSummary, `${batchCompletedVideos}/${batchTotalVideos} 个已处理 · ${failed} 个失败`);
  const ended = batchFinished && batchCompletedVideos === batchTotalVideos;
  setUiText(document.querySelector("[data-batch-label]"), batchFinished ? "已处理 · 已结束" : "已处理 · 估算");
  batchProgressBar.parentElement.setAttribute("aria-label", batchFinished ? "合集已处理进度" : "合集已处理进度 · 估算");
  const value = batchTotalVideos ? Math.floor((batchCompletedVideos + fraction) / batchTotalVideos * 100) : 0;
  if (batchFinished) {
    setBatchProgress(ended ? 100 : Math.max(batchVisible, Math.min(99, value)));
    return;
  }
  batchTarget = Math.max(batchTarget, Math.min(99, value));
  paintBatchProgress();
  if (batchTarget > batchVisible && batchAnimation === null) {
    batchAnimation = progressClock.setInterval(() => {
      if (batchVisible < batchTarget) batchVisible += 1;
      paintBatchProgress();
      if (batchVisible >= batchTarget) stopBatchAnimation();
    }, 120);
  }
}

function renderBatchList() {
  batchList.replaceChildren();
  for (const video of batchVideos) {
    const li = document.createElement("li");
    li.className = "batch-video-item";
    li.dataset.state = video.state;
    li.dataset.index = video.index;

    const indexSpan = document.createElement("span");
    indexSpan.className = "bv-index";
    indexSpan.textContent = String(video.index + 1);

    const titleSpan = document.createElement("span");
    titleSpan.className = "bv-title";
    titleSpan.textContent = video.title;
    titleSpan.title = video.title;

    const statusSpan = document.createElement("span");
    statusSpan.className = "bv-status";
    setUiText(statusSpan, video.state === "waiting" ? "等待中" : video.state === "processing" ? "处理中" : video.state === "done" ? "已完成" : "失败");

    li.append(indexSpan, titleSpan, statusSpan);
    batchList.appendChild(li);
  }
}

function updateBatchVideo(index, updates) {
  const video = batchVideos[index];
  if (!video) return;

  Object.assign(video, updates);

  const item = batchList.children[index];
  if (!item) return;

  item.dataset.state = video.state;
  const titleEl = item.querySelector(".bv-title");
  if (titleEl) {
    titleEl.textContent = video.title;
    titleEl.title = video.title;
  }
  const statusEl = item.querySelector(".bv-status");
  if (statusEl) {
    setUiText(statusEl, video.state === "waiting" ? "等待中" : video.state === "processing" ? "处理中" : video.state === "done" ? "已完成" : "失败");
  }
}

function scrollToBatchVideo(index) {
  const item = batchList.children[index];
  if (item) {
    item.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "nearest" });
  }
}

function addLog(message, kind = "") {
  const item = document.createElement("li");
  const time = new Date().toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  setUiText(item, `${time} ${message}`);
  if (kind) {
    item.dataset.kind = kind;
  }
  logList.prepend(item);

  while (logList.children.length > 8) {
    logList.lastElementChild.remove();
  }
}

// contextBridge exposes a non-configurable global property; a same-named
// top-level const would prevent this entire script from loading in Electron.
const desktopNotifications = window.desktopBridge || null;

function notifyDesktop(title, body) {
  if (desktopNotifications?.notify) {
    desktopNotifications.notify({ title, body });
    return;
  }
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    try {
      new Notification(title, { body });
    } catch {
      // Browser without Notification support; ignore.
    }
  }
}

let chunkNotifyTimer = null;

// Chunk completions arrive every few seconds; coalesce them so macOS
// notification center doesn't get flooded mid-task.
function notifyChunkProgress(message) {
  if (!chunkNotifyTimer) {
    notifyDesktop("转写进度", message);
  }
  clearTimeout(chunkNotifyTimer);
  chunkNotifyTimer = setTimeout(() => {
    chunkNotifyTimer = null;
  }, 20000);
}

function flushChunkNotify() {
  clearTimeout(chunkNotifyTimer);
  chunkNotifyTimer = null;
}

function setStatusKind(kind) {
  statusPanel.dataset.statusKind = kind;
}

function requestNotifyPermission() {
  if (desktopNotifications || typeof Notification === "undefined" || Notification.permission !== "default") {
    return;
  }
  Notification.requestPermission().catch(() => {});
}

qaForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  syncDocumentUrl();
  const question = questionInput.value.trim();
  const url = urlInput.value.trim();
  if (!question || askButton.disabled) {
    return;
  }

  const target = documentTarget();
  const requestId = ++qaRequestId;
  const request = new AbortController();
  qaRequest?.abort();
  qaRequest = request;
  beginTurn(question);
  setAskBusy(true);
  clearAnswerRender();
  delete answerOutput.dataset.format;
  setUiText(answerOutput, "正在根据文稿生成回答...");
  chatThread.scrollTop = chatThread.scrollHeight;
  let partialAnswer = "";

  try {
    const response = await fetch("/api/ask", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        question,
        history: recentTurns,
        url,
        jobId: activeJobId,
        stream: true
      }),
      signal: request.signal
    });

    if (response.ok && response.headers.get("content-type")?.includes("application/x-ndjson")) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "", answer = "", completed = false;
      const dispatch = line => {
        if (!line.trim() || !isCurrentTarget(target) || requestId !== qaRequestId) return;
        const event = JSON.parse(line);
        if (event.type === "error") throw new Error(event.error || "问答连接中断，请重试。");
        if (event.type === "answer-delta") { answer += event.text || ""; partialAnswer = answer; renderAnswerMarkdown(answer); }
        if (event.type === "answer-done") {
          completed = true;
          rememberTurn(question, event.answer || answer);
          renderAnswerMarkdown(event.answer || answer || ui("没有生成回答。"), true);
          if (event.jobId && (!target.jobId || event.jobId === target.jobId)) activeJobId = event.jobId;
        }
      };
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n"); buffer = lines.pop() || "";
          for (const line of lines) dispatch(line);
        }
        buffer += decoder.decode();
        dispatch(buffer);
        if (!completed && isCurrentTarget(target) && requestId === qaRequestId) throw new Error("问答连接中断，回答尚未完成，请重试。");
      } finally { await reader.cancel().catch(() => {}); }
      return;
    }

    const data = await response.json().catch(() => ({}));
    if (!isCurrentTarget(target) || requestId !== qaRequestId) return;
    if (!response.ok) {
      throw new Error(data.error || `请求失败：${response.status}`);
    }

    if (data.jobId && (!target.jobId || data.jobId === target.jobId)) {
      activeJobId = data.jobId;
    }
    rememberTurn(question, data.answer);
    renderAnswerMarkdown(data.answer || ui("没有生成回答。"), true);
  } catch (error) {
    if (isCurrentTarget(target) && requestId === qaRequestId) {
      const message = ui(`提问失败：${error.message}`);
      if (!questionInput.value) questionInput.value = question;
      if (partialAnswer) {
        renderAnswerMarkdown(partialAnswer, true);
        answerOutput.append(textElement("p", message, "answer-error"));
      } else {
        clearAnswerRender();
        delete answerOutput.dataset.format;
        answerOutput.textContent = message;
      }
    }
  } finally {
    if (qaRequest === request) qaRequest = null;
    if (isCurrentTarget(target) && requestId === qaRequestId) setAskBusy(false);
  }
});

checkStatusButton.addEventListener("click", async () => {
  try {
    await loadJobStatus();
  } catch (error) {
    const message = `读取进度失败：${error.message}`;
    setStatus(message);
    addLog(message);
  }
});

async function loadJobStatus({ summaryOnly = false, quiet = false } = {}) {
  syncDocumentUrl();
  const target = documentTarget();
  const requestId = ++historyRequestId;
  const params = new URLSearchParams();
  if (target.jobId) {
    params.set("jobId", target.jobId);
  } else if (target.url) {
    params.set("url", target.url);
  } else {
    throw new Error("请先输入视频链接。");
  }

  try {
    const response = await fetch(`/api/job?${params.toString()}`);
    const data = await response.json().catch(() => ({}));
    if (!isCurrentTarget(target) || requestId !== historyRequestId) return;
    if (!response.ok) throw new Error(data.error || `请求失败：${response.status}`);
    if (target.jobId && data.id && data.id !== target.jobId) return;

    if (data.id) activeJobId = data.id;
    updateJobSummary(data);
    // A summary refresh must never reset completed progress, timers or the view.
    if (summaryOnly) return;
    const followReading = !pendingReadingRequest && !activeRequest && data.readingStatus === "generating";
    if (!pendingReadingRequest && !activeRequest) {
      if (followReading) overallProgress.snapshot({ stage: "reading", ...data.readingProgress }, false, true);
      else overallProgress.snapshot({ stage: data.totalChunks > 0 ? "transcribe" : "prepare",
        completed: data.completedChunks, total: data.totalChunks, percent: data.progress
      }, data.status === "complete");
    }
    if (data.transcriptPath) transcriptPath.textContent = data.transcriptPath;
    if (typeof data.transcript === "string") renderTranscript(data.transcript);
    // Never substitute transcriptPreview (which may be truncated to 2,000 chars).
    transcriptComplete = Boolean(transcriptOutput.value.trim()) && (data.status === "complete"
      || (data.completedChunks > 0 && data.completedChunks >= (data.totalChunks || 1)));
    syncTranslationTarget();
    if (!pendingReadingRequest) applyReadingState(data);
    else renderReadingState();
    if (followReading) {
      cancelReadingPolling();
      const followId = ++readingRequestId;
      pendingReadingRequest = followId;
      pollReadingProgress(documentTarget(), followId, { followResult: true });
    }
    if (!quiet) selectTranscriptView("reading");
    if (transcriptComplete) setQaPrompt("现在可以基于这份文稿提问。");

    const next = data.nextResumeChunkHuman ? `下次从第 ${data.nextResumeChunkHuman} 段继续` : "没有待处理片段";
    setStatus(followReading ? "原文已保存，正在同步主题整理进度。" : `本地进度：${data.completedChunks}/${data.totalChunks || 0} 段，${next}。`);
    if (!quiet) addLog(`读取本地进度：${data.completedChunks}/${data.totalChunks || 0} 段。`);
  } catch (error) {
    if (isCurrentTarget(target) && requestId === historyRequestId) throw error;
  }
}

async function enqueueVideo() {
  const url = urlInput.value.trim();
  if (!url || queueSubmitting) return;
  queueSubmitting = true;
  submitButton.disabled = true;
  setUiText(submitButton, "正在获取视频标题…");
  setUiText(queueFeedback, "正在解析视频标题，现有队列会继续处理。");
  try {
    const response = await fetch("/api/queue", { method: "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "添加任务失败。");
    setUiText(queueFeedback, data.tasks.length === 1
      ? `${data.duplicates ? "已在队列中" : "已加入队列"}：${data.tasks[0].title}`
      : `已解析 ${data.tasks.length} 个视频并加入队列${data.duplicates ? `，其中 ${data.duplicates} 个已存在` : ""}。`);
    if (!selectedQueueTask && data.tasks[0]) selectedQueueTask = data.tasks[0].id;
    await refreshTaskQueue();
  } catch (error) {
    setUiText(queueFeedback, `添加失败：${error.message}`);
  } finally {
    queueSubmitting = false;
    submitButton.disabled = false;
    setUiText(submitButton, "加入任务队列");
  }
}

async function refreshTaskQueue(initial = false) {
  if (queueRefreshing) return;
  queueRefreshing = true;
  try {
    const response = await fetch("/api/queue");
    if (!response.ok) throw new Error("队列暂时不可用");
    const data = await response.json();
    if (!Array.isArray(data.tasks)) throw new Error("队列格式错误");
    queueSupported = true;
    queuePanel.hidden = false;
    if (!queueSubmitting) setUiText(submitButton, "加入任务队列");
    const historyChanged = JSON.stringify(queueTasks.map(task => [task.id, task.state])) !== JSON.stringify(data.tasks.map(task => [task.id, task.state]));
    // Keep focus and in-flight download buttons intact between unchanged polls.
    const queueChanged = initial || JSON.stringify(queueTasks) !== JSON.stringify(data.tasks);
    queueTasks = data.tasks;
    if (queueChanged) renderTaskQueue();
    if (historyChanged) document.dispatchEvent(new Event("history:refresh"));
    const selected = queueTasks.find(task => task.id === selectedQueueTask);
    if (selected && selected.url === urlInput.value.trim()) {
      const heading = document.querySelector("[data-current-task]");
      heading.hidden = false;
      heading.textContent = selected.title;
      if (!["queued", "resolving"].includes(selected.state)) {
        await loadJobStatus({ quiet: true }).catch(() => {});
      }
      setStatus(selected.error || selected.message);
      setStatusKind(selected.state === "failed" ? "error" : selected.state === "complete" ? "success" : selected.state === "cancelled" ? "idle" : "running");
    }
  } catch {
    // Older packaged servers retain the single-task UI. Once the queue is
    // supported, a temporary connection failure never changes submission mode.
    if (queueSupported) setUiText(queueFeedback, "队列连接暂时中断，正在重试；后台任务会继续。");
  } finally {
    if (initial) queueInitialized = true;
    queueRefreshing = false;
    if (queueSupported) {
      clearTimeout(queuePoll);
      queuePoll = setTimeout(() => refreshTaskQueue(), 1500);
    }
  }
}

function renderTaskQueue() {
  const labels = { queued: "等待中", resolving: "获取标题", running: "处理中",
    complete: "已完成", failed: "失败", cancelled: "已停止" };
  document.querySelector("[data-queue-empty]").hidden = queueTasks.length > 0;
  const waiting = queueTasks.filter(task => ["queued", "resolving"].includes(task.state)).length;
  const running = queueTasks.filter(task => task.state === "running").length;
  setUiText(document.querySelector("[data-queue-summary]"), `${running} 个处理中 · ${waiting} 个等待 · ${queueTasks.filter(task => task.state === "complete").length} 个已完成`);
  const rows = queueTasks.map(task => {
    const row = document.createElement("li");
    row.className = "task-queue-item";
    row.dataset.state = task.state;
    row.dataset.taskId = task.id;
    const content = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = task.title;
    try {
      const videoUrl = new URL(task.url);
      if (["https:", "http:"].includes(videoUrl.protocol)) {
        const link = document.createElement("a");
        link.href = videoUrl.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.title = ui("打开原视频");
        link.textContent = task.title;
        name.replaceChildren(link);
      }
    } catch {}
    content.append(name);
    const state = document.createElement("p");
    const progress = task.progress;
    const counts = progress?.total ? ` · ${progress.completed}/${progress.total} ${progress.stage === "reading" ? (interfaceLanguage === "en" ? "batches" : "批") : (interfaceLanguage === "en" ? "segments" : "段")}` : "";
    state.textContent = `${ui(labels[task.state] || task.state)}${counts}${task.error ? ` · ${task.error}` : ""}`;
    content.append(state);
    row.append(content);
    const actions = document.createElement("div");
    actions.className = "task-queue-actions";
    const button = (label, action) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = "secondary-button";
      element.textContent = ui(label);
      element.addEventListener("click", action);
      actions.append(element);
    };
    button("查看文稿", async () => {
      selectedQueueTask = task.id;
      urlInput.value = task.url;
      syncDocumentUrl();
      activeJobId = task.jobId;
      await refreshTaskQueue();
    });
    if (task.state === "complete") {
      const feedback = exportFeedback();
      content.append(feedback);
      actions.append(savedExportButton(task.jobId, "pdf", "secondary-button", feedback),
        savedExportButton(task.jobId, "map", "secondary-button", feedback));
    }
    if (["queued", "resolving", "running"].includes(task.state)) button(task.state === "queued" ? "取消" : "停止", () => queueTaskAction(task, "cancel"));
    if (["failed", "cancelled"].includes(task.state)) button("继续处理", () => queueTaskAction(task, "retry"));
    row.append(actions);
    return row;
  });
  queueList.replaceChildren(...rows);
  for (const [element] of uiTextSources) if (!element.isConnected) uiTextSources.delete(element);
}

async function queueTaskAction(task, action) {
  try {
    const response = await fetch(`/api/queue/${encodeURIComponent(task.id)}/${action}`, { method: "POST" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "操作失败。");
    await refreshTaskQueue();
  } catch (error) { setUiText(queueFeedback, error.message); }
}

function updateJobSummary(data) {
  const total = Number(data.totalChunks || 0);
  const completed = Number(data.completedChunks || 0);
  summaryCompleted.textContent = `${completed}/${total}`;
  setUiText(summaryStatus, data.status || "等待");

  if (data.nextResumeChunkHuman) {
    setUiText(summaryNext, `第 ${data.nextResumeChunkHuman} 段`);
  } else if (total > 0 && completed >= total) {
    setUiText(summaryNext, "已完成");
  } else if (data.currentChunkHuman) {
    setUiText(summaryNext, `正在第 ${data.currentChunkHuman} 段`);
  } else {
    setUiText(summaryNext, "尚未开始");
  }
}

// Background job/queue updates own the prompt only until the first question.
// Loading, completed, and failed answers belong to the current document's Q&A.
function clearAnswerRender() {
  if (answerRenderFrame !== null) cancelAnimationFrame(answerRenderFrame);
  answerRenderFrame = null;
  pendingAnswerMarkdown = "";
}

function renderAnswerMarkdown(source, immediate = false) {
  pendingAnswerMarkdown = source;
  uiTextSources.delete(answerOutput);
  const draw = () => {
    answerRenderFrame = null;
    const atEnd = chatThread.scrollHeight - chatThread.scrollTop - chatThread.clientHeight < 48;
    answerOutput.dataset.format = "markdown";
    if (window.AnswerMarkdown) answerOutput.innerHTML = window.AnswerMarkdown.render(pendingAnswerMarkdown);
    else answerOutput.textContent = pendingAnswerMarkdown;
    if (atEnd && !immediate) chatThread.scrollTop = chatThread.scrollHeight;
  };
  if (immediate) {
    if (answerRenderFrame !== null) cancelAnimationFrame(answerRenderFrame);
    draw();
  } else if (answerRenderFrame === null) answerRenderFrame = requestAnimationFrame(draw);
}

function setQaPrompt(message) {
  if (!qaHasQuestion) {
    clearAnswerRender();
    delete answerOutput.dataset.format;
    setUiText(answerOutput, message);
  }
}

function setAskBusy(isBusy) {
  askButton.disabled = isBusy;
  chatThread.setAttribute("aria-busy", String(isBusy));
  setUiText(askButton, isBusy ? "思考中..." : "提问");
}

function exportFeedback() {
  const message = document.createElement("p");
  message.hidden = true;
  message.className = "reading-error";
  message.setAttribute("role", "alert");
  return message;
}

// Export a saved job without switching the reader or interrupting an active question.
function savedExportButton(jobId, format, className, feedback, label) {
  const button = document.createElement("button");
  const map = format === "map";
  button.type = "button";
  button.className = className;
  button.dataset.export = format;
  button.textContent = label || ui(map ? "下载思维导图" : "下载 PDF");
  const original = button.textContent;
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = ui(map ? "正在准备导图…" : "正在排版…");
    feedback.hidden = true;
    try {
      const params = new URLSearchParams({ jobId });
      if (map) {
        const response = await fetch(`/api/job?${params}`);
        const job = await response.json();
        if (!response.ok || job.id !== jobId || job.readingStatus !== "ready" || !job.reading?.sections?.length) {
          throw new Error(job.error || "请打开文稿，生成主题阅读后再下载思维导图。");
        }
        await mindMap.save(job.reading);
      } else {
        params.set("format", format);
        await fetchExport(params);
      }
    } catch (error) {
      feedback.textContent = ui(error.message);
      feedback.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  });
  return button;
}

let exportNoticeTimer;
function showExportNotice(message, failed = false) {
  const notice = document.querySelector("[data-export-notice]");
  notice.textContent = message;
  notice.classList.toggle("failed", failed);
  if (!notice.matches(":popover-open")) notice.showPopover();
  clearTimeout(exportNoticeTimer);
  exportNoticeTimer = setTimeout(() => notice.hidePopover(), failed ? 8000 : 4500);
}

async function saveExportFile(title, filename, blob) {
  if (window.desktopBridge?.saveExport) {
    try {
      const { folder, name } = await window.desktopBridge.saveExport(title, filename, await blob.arrayBuffer());
      const prefix = interfaceLanguage === "en" ? "Saved to Downloads" : "已保存到下载";
      showExportNotice(`${prefix} / 视频转写问答 / ${folder} / ${name}`);
    } catch {
      showExportNotice(interfaceLanguage === "en" ? "Could not save the file. Check Downloads permissions and free space."
        : "保存失败，请检查下载目录权限、同名文件夹和磁盘空间。", true);
    }
    return;
  }
  const link = document.createElement("a");
  link.download = filename;
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

async function fetchExport(params) {
  const pdf = ["pdf", "raw-pdf"].includes(params.get("format"));
  if (pdf) params.set("lang", interfaceLanguage);
  const response = await fetch(`/api/download?${params}`);
  const type = response.headers.get("Content-Type")?.split(";")[0];
  if (!response.ok || !(pdf ? type === "application/pdf" : ["text/plain", "text/markdown"].includes(type))) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || (pdf ? "PDF 导出失败，请稍后重试。" : "文稿下载失败，请稍后重试。"));
  }
  const filename = response.headers.get("Content-Disposition")?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const fallback = pdf ? "transcript.pdf" : type === "text/markdown" ? "reading.md" : "transcript.txt";
  const title = decodeURIComponent(response.headers.get("X-Video-Title") || "未命名视频");
  await saveExportFile(title, filename ? decodeURIComponent(filename) : fallback, await response.blob());
  document.dispatchEvent(new Event("history:refresh"));
}

function downloadText(params) {
  if (!window.desktopBridge?.saveExport) {
    window.location.href = `/api/download?${params}`;
    return;
  }
  fetchExport(params).catch(error => showExportNotice(ui(error.message), true));
}

pdfButton.addEventListener("click", async () => {
  syncDocumentUrl();
  if (pdfButton.disabled || !(activeJobId || documentUrl)) return;
  const params = new URLSearchParams(activeJobId ? { jobId: activeJobId } : { url: documentUrl });
  params.set("format", useReadingPdf() ? "pdf" : "raw-pdf");
  const version = documentVersion;
  exportingPdf = true;
  pdfError.hidden = true;
  updatePdfButton();
  try {
    await fetchExport(params);
  } catch (error) {
    if (version !== documentVersion) return;
    setUiText(pdfError, error.message || "PDF 导出失败，请稍后重试。");
    pdfError.hidden = false;
  } finally {
    exportingPdf = false;
    updatePdfButton();
  }
});

function downloadDocument(format) {
  syncDocumentUrl();
  const button = format === "reading" ? readingDownloadButton : downloadButton;
  if (button.disabled) return;
  const params = new URLSearchParams();
  if (activeJobId) params.set("jobId", activeJobId);
  else if (documentUrl) params.set("url", documentUrl);
  else return;
  if (format === "reading") params.set("format", "reading");
  downloadText(params);
}

downloadButton.addEventListener("click", () => downloadDocument("raw"));
readingDownloadButton.addEventListener("click", () => downloadDocument("reading"));
mapButton.addEventListener("click", () => {
  syncDocumentUrl();
  if (!mapButton.disabled) mindMap.save(reading);
});

// History entries reuse the current reader, translation, and Q&A workspace.
document.addEventListener("history:open", async event => {
  const record = event.detail;
  if (!record || !/^[a-f0-9]{16}$/i.test(record.jobId || "")) return;
  selectedQueueTask = queueTasks.find(task => task.jobId === record.jobId)?.id || "";
  urlInput.value = record.sourceUrl || "";
  if (activeJobId && activeJobId !== record.jobId && documentUrl === urlInput.value.trim()) resetDocument();
  syncDocumentUrl();
  activeJobId = record.jobId;
  const target = documentTarget();
  try {
    await loadJobStatus();
    if (!isCurrentTarget(target)) return;
    if (record.fromLibrary && !reading && !readingPartial && transcriptOutput.value) selectTranscriptView("raw");
    const heading = document.querySelector("[data-current-task]");
    heading.textContent = record.title; heading.hidden = false;
    syncSidebar();
    document.querySelector(".transcript-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) { if (isCurrentTarget(target)) setUiText(queueFeedback, error.message); }
});
