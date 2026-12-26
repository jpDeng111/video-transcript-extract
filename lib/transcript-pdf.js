"use strict";

const fs = require("node:fs/promises");
const { existsSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { findBinary } = require("./runtime");
const { splitTranscript } = require("./transcript-reading");

const run = promisify(execFile);
let printing = false;

function escape(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function sourceLink(value, label) {
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
      return `<a href="${escape(url.href)}">${escape(label)} ↗</a>`;
    }
  } catch { /* Older transcripts can have no source URL. */ }
  return "";
}

// A vector landscape with a sound wave running across the horizon.
function landscape() {
  const bars = Array.from({ length: 131 }, (_, i) => {
    const height = 3 + (0.55 + 0.45 * Math.sin(i * 7.23)) *
      (9 + 44 * Math.sin(i / 8) ** 4 + 22 * Math.cos(i / 3) ** 6);
    return `<path d="M${10 + 6 * i} ${(133 - height / 2).toFixed(2)}v${height.toFixed(2)}"/>`;
  });
  return `<svg viewBox="0 0 800 216" aria-hidden="true">
    <defs><linearGradient id="sky" x2="1" y2=".3"><stop stop-color="#182c60"/><stop offset=".56" stop-color="#5748a3"/><stop offset="1" stop-color="#e98492"/></linearGradient></defs>
    <rect width="800" height="216" fill="url(#sky)"/>
    <circle cx="615" cy="94" r="64" fill="#ffcc69"/>
    <g fill="none" stroke="#faf0e8" opacity=".46">
      <circle cx="615" cy="94" r="78"/><circle cx="615" cy="94" r="94"/>
      <path d="M0 54H153M55 65H260M370 38H485M696 53H800"/>
    </g>
    <path fill="#ee796e" d="M0 125 Q130 146 309 98 T597 102 Q675 104 800 58V216H0"/>
    <path fill="#a94974" d="M0 125 Q163 45 315 117 T612 124 Q715 65 800 109V216H0"/>
    <path fill="#218b8c" d="M0 85 Q120 73 256 133 T567 139 Q700 104 800 126V216H0"/>
    <path fill="#173b59" d="M0 149 Q93 177 248 142 T551 154 Q690 199 800 115V216H0"/>
    <path fill="#102940" d="M0 170 Q164 136 357 181 T800 164V216H0"/>
    <g stroke="#fff9e8" stroke-width="2.3" stroke-linecap="round" opacity=".94">${bars.join("")}</g>
  </svg>`;
}

function paragraphs(text) {
  // Keep each sentence intact while breaking up very long speech blocks.
  const lines = [];
  for (const block of text.trim().split(/\r?\n/)) {
    let offset = 0;
    for (const match of block.matchAll(/[。！？!?]["'”’」』）)]*|\.(?=\s|$)/gu)) {
      const end = match.index + match[0].length;
      if (end - offset >= 130 && block.length - end > 42) {
        lines.push(block.slice(offset, end));
        offset = end;
      }
    }
    if (block.slice(offset).trim()) lines.push(block.slice(offset));
  }
  return lines.map(line => `<p dir="auto">${escape(line)}</p>`).join("");
}

function transcriptHtml({ transcript, reading, title, sourceUrl, uploader, platform, seconds, english }) {
  const t = (zh, en) => english ? en : zh;
  const number = n => String(n + 1).padStart(2, "0");
  const label = reading ? t("主题阅读", "Reading edition") : t("逐字稿", "Transcript");
  const heading = title.split(/\s*[|｜]\s*/u);
  const subtitle = heading.length === 2 && heading.every(Boolean) ? heading[1] : "";
  const duration = Number.isFinite(seconds) && seconds > 0
    ? t(`${Math.ceil(seconds / 60)} 分钟`, `${Math.ceil(seconds / 60)} min`) : "";
  const sections = reading?.sections || [];
  const meta = [escape(uploader), sourceLink(sourceUrl, platform), duration,
    sections.length ? t(`${sections.length} 个主题`, `${sections.length} topics`) : ""].filter(Boolean);
  const points = items => items.map(item => `<li dir="auto">${escape(item)}</li>`).join("");
  const overview = reading ? `
    <h2>${t("内容概览", "Overview")}</h2>
    <div class="summary">${paragraphs(reading.summary)}</div>
    <h2>${t("主题目录", "Contents")}</h2>
    <nav>${sections.map((section, i) => `<a class="tone${i % 4}" href="#topic-${i}">
      <b>${number(i)}</b>${escape(section.title)}</a>`).join("")}</nav>
    <small>${t("概览、重点与标题由 AI 整理，请结合原文核对。", "AI-generated summaries, highlights and headings may contain errors.")}</small>
    ${reading.keyPoints.length ? `<h2 class="highlights">${t("文稿重点", "Highlights")}</h2>
      <ul class="notes">${points(reading.keyPoints)}</ul>` : ""}` : "";
  const body = reading ? sections.map((section, i) => `
    <section class="tone${i % 4}" id="topic-${i}">
      <h3><a href="#top">${number(i)}</a>${escape(section.title)}</h3>
      ${section.keyPoints.length ? `<ul class="focus">${points(section.keyPoints)}</ul>` : ""}
      ${section.paragraphs.map(paragraphs).join("")}
    </section>`).join("") : splitTranscript(transcript).map(paragraphs).join("");

  return `<!doctype html><html lang="${english ? "en" : "zh-CN"}"><head>
    <meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
    <title>${escape(title)}</title><style>
    @page {
      size: A4; margin: 20mm 19mm 19mm;
      @top-left { content: "V O I C E   /   ${label}"; color: #38606c; font: bold 9pt sans-serif }
      @top-right { content: "▰    ▰    ▰"; color: #13867d; font: 11pt sans-serif }
      @bottom-left { content: "${t("视频文稿", "VIDEO TRANSCRIPT")}"; color: #586b7d; font: 9pt sans-serif }
      @bottom-right { content: counter(page) "   /   " counter(pages); color: #284664; font: bold 10pt sans-serif }
    }
    * { box-sizing: border-box; print-color-adjust: exact; -webkit-print-color-adjust: exact }
    body { margin: 0; color: #192f45; font: 11.5pt/1.86 "PingFang SC","Noto Sans CJK SC",sans-serif; overflow-wrap: anywhere }
    a { color: inherit; text-decoration: none }
    svg { display: block; width: 100%; margin-bottom: 19pt }
    h1,h2,h3 { line-height: 1.36; break-after: avoid; text-wrap: balance; margin: 0 }
    h1 { font-size: 25pt; font-weight: 800; letter-spacing: -.4pt }
    h1 span { display: block; margin-top: 5pt; font-size: 17pt; color: #59478f }
    .meta { font-size: 10.5pt; color: #4b6377; margin: 9pt 0 20pt; padding-bottom: 11pt; border-bottom: 1pt solid #cfdae1 }
    .meta a { color: #006e68; font-weight: bold }
    h2 { font-size: 16pt; margin: 17pt 0 8pt; color: #154f67 }
    p { margin: 0 0 10pt; orphans: 3; widows: 3; white-space: pre-wrap }
    .summary p { font-size: 11pt; line-height: 1.72; margin-bottom: 5pt }
    .tone0 { --ink: #006f68; --tint: #e7f6f2 }
    .tone1 { --ink: #57459c; --tint: #f2eefc }
    .tone2 { --ink: #ac432d; --tint: #fff0e8 }
    .tone3 { --ink: #205ba2; --tint: #eaf3ff }
    nav a { display: flex; gap: 13pt; align-items: baseline; padding: 8pt 0; line-height: 1.5; border-bottom: .6pt solid #dee4e9; break-inside: avoid }
    nav b { font: bold 12pt monospace; color: var(--ink) }
    small { display: block; margin-top: 10pt; color: #596c7d; font-size: 9pt; break-before: avoid }
    .highlights { break-before: page; margin-top: 0; font-size: 20pt }
    ul { margin: 0 0 15pt; padding: 0; list-style: none; line-height: 1.7; font-size: 11pt }
    li { break-inside: avoid; padding-left: 14pt; position: relative }
    li::before { content: ""; position: absolute; left: 0; top: .63em; width: 5pt; height: 5pt; background: var(--ink); border-radius: 50% }
    .notes li { padding: 6pt 0 6pt 17pt; border-bottom: .6pt solid #dde5eb }
    .notes li::before { top: 13pt; background: #e56a4b }
    h3 { font-size: 18pt; color: var(--ink); border-top: 2pt solid; margin: 21pt 0 12pt; padding-top: 11pt }
    h3 a { font: bold 17pt monospace; margin-right: 13pt }
    .focus { padding: 10pt 15pt; background: var(--tint); border-left: 3pt solid var(--ink); break-inside: avoid }
    .focus li + li { margin-top: 4pt }
    </style></head><body id="top">
    ${landscape()}<h1 dir="auto">${subtitle ? `${escape(heading[0])}<span>${escape(subtitle)}</span>` : escape(title)}</h1>
    ${meta.length ? `<div class="meta">${meta.join("　 / 　")}</div>` : ""}
    ${overview}${body}</body></html>`;
}

async function printFile(directory, input) {
  if (process.versions.electron && process.type === "browser") {
    const { BrowserWindow } = require("electron");
    const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
    try {
      await window.loadFile(input);
      return await window.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    } finally {
      window.destroy();
    }
  }
  const chrome = process.env.PDF_BROWSER || [
    "chromium", "chromium-browser", "google-chrome", "google-chrome-stable",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  ].map(name => path.isAbsolute(name) ? name : findBinary(name)).find(file => file && existsSync(file));
  if (!chrome) throw Object.assign(new Error("PDF 导出需要安装 Chromium 或 Chrome。"), { statusCode: 503 });
  const output = path.join(directory, "document.pdf");
  await run(chrome, ["--headless", "--no-first-run", "--disable-background-networking",
    "--disable-extensions", "--no-pdf-header-footer", `--user-data-dir=${path.join(directory, "profile")}`,
    `--print-to-pdf=${output}`, input], { timeout: 45000 });
  return fs.readFile(output);
}

async function renderTranscriptPdf(document) {
  if (printing) throw Object.assign(new Error("正在导出其他 PDF，请稍后重试。"), { statusCode: 429 });
  printing = true;
  let directory;
  try {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "transcript-"));
    const input = path.join(directory, "document.html");
    await fs.writeFile(input, transcriptHtml(document), { mode: 0o600 });
    const pdf = await printFile(directory, input);
    if (!pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw new Error("Invalid PDF");
    return pdf;
  } catch (error) {
    if (error.statusCode) throw error;
    console.error("PDF export failed:", error.message);
    throw new Error("PDF 导出失败，请检查浏览器与字体配置。");
  } finally {
    printing = false;
    if (directory) await fs.rm(directory, { recursive: true, force: true, maxRetries: 3 }).catch(() => console.error("无法清理 PDF 临时目录。"));
  }
}

module.exports = { renderTranscriptPdf };
