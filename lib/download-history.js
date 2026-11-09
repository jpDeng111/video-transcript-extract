"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { parseDay, shiftDay, dateKey } = require("../public/history-calendar");

function json(file) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } }
function iso(value, fallback) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? date.toISOString() : fallback;
}
function videoRecords(jobsRoot, tasks) {
  const records = [];
  const queuedJobs = new Set();
  function add(jobId, task) {
    if (!/^[a-f0-9]{16}$/i.test(jobId || "")) return;
    const directory = path.join(jobsRoot, jobId.toLowerCase());
    const metadata = json(path.join(directory, "metadata.json"));
    const checkpoint = json(path.join(directory, "checkpoint.json"));
    let stat;
    try { stat = fs.statSync(directory); } catch { if (!task) return; }
    const fallback = stat ? (stat.birthtimeMs > 0 ? stat.birthtime : stat.mtime).toISOString() : null;
    const createdAt = iso(task?.createdAt, iso(metadata.createdAt, iso(checkpoint.createdAt, fallback)));
    if (!createdAt) return;
    records.push({
      id: task?.id || `job-${jobId}`, jobId, kind: "videos", createdAt,
      title: task?.title || metadata.title || "未获取到视频标题",
      sourceUrl: task?.url || metadata.sourceUrl || checkpoint.sourceUrl || "",
      uploader: metadata.uploader || "", status: task?.state || checkpoint.status || "unknown",
      hasTranscript: fs.existsSync(path.join(directory, "transcript.txt")),
      hasReading: fs.existsSync(path.join(directory, "reading.md"))
    });
  }
  for (const task of tasks) { queuedJobs.add(task.jobId); add(task.jobId, task); }
  let entries = [];
  try { entries = fs.readdirSync(jobsRoot, { withFileTypes: true }); } catch {}
  for (const entry of entries) if (entry.isDirectory() && !queuedJobs.has(entry.name)) add(entry.name);
  return records;
}
function fileRecords(filePath) {
  let text = "";
  try { text = fs.readFileSync(filePath, "utf8"); } catch { return []; }
  const records = [];
  for (const line of text.split("\n")) {
    try {
      const record = JSON.parse(line);
      if (record.id && /^[a-f0-9]{16}$/i.test(record.jobId) && iso(record.createdAt, null)) records.push({ ...record, kind: "files" });
    } catch { /* An interrupted final line does not hide earlier download events. */ }
  }
  return records;
}
function appendDownload(filePath, event) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  fs.appendFileSync(filePath, JSON.stringify({ ...event, id: randomUUID(), createdAt: new Date().toISOString() }) + "\n", { mode: 0o600 });
}
function historyView(records, params, now = new Date()) {
  const timeZone = params.get("timezone") || "Asia/Shanghai";
  let today;
  try { today = dateKey(now, timeZone); } catch { throw Object.assign(new Error("请选择有效时区。"), { statusCode: 400 }); }
  const selectedDate = params.get("date") || today;
  const from = params.get("from") || shiftDay(today, -111);
  const to = params.get("to") || today;
  try { [selectedDate, from, to].forEach(parseDay); } catch { throw Object.assign(new Error("日期格式应为 YYYY-MM-DD。"), { statusCode: 400 }); }
  if (from > to || (parseDay(to) - parseDay(from)) / 86400000 > 370) throw Object.assign(new Error("日期范围不能超过 371 天。"), { statusCode: 400 });
  const page = Number(params.get("page") || 1);
  if (!Number.isInteger(page) || page < 1 || page > 100000) throw Object.assign(new Error("页码无效。"), { statusCode: 400 });
  const counts = new Map();
  const selected = [];
  for (const record of records) {
    let day;
    try { day = dateKey(record.createdAt, timeZone); } catch { continue; }
    counts.set(day, (counts.get(day) || 0) + 1);
    if (day === selectedDate) selected.push(record);
  }
  selected.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  const days = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) days.push({ date: day, count: counts.get(day) || 0 });
  const pageSize = 20;
  return { timeZone, today, selectedDate, from, to, days, totalRecords: records.length,
    activeDays: counts.size, rangeTotal: days.reduce((total, day) => total + day.count, 0),
    selectedCount: selected.length, page, pageSize, hasMore: page * pageSize < selected.length,
    records: selected.slice((page - 1) * pageSize, page * pageSize) };
}
module.exports = { videoRecords, fileRecords, appendDownload, historyView };
