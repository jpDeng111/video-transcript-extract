"use strict";
(() => {
  const panel = document.querySelector("[data-history-panel]");
  if (!panel || !window.HistoryCalendar) return;
  const { dateKey, parseDay, shiftDay, calendarRange, heatLevel } = window.HistoryCalendar;
  const q = name => panel.querySelector(`[data-history-${name}]`);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
  let today = dateKey(new Date(), zone), selected = today, month = today.slice(0, 7), kind = "videos", page = 1;
  let data = null, requestId = 0, controller, loading = false, signature = "", refreshTimer;
  let topic = "", tag = "", query = "", searchTimer;
  const library = () => kind === "library";
  const tagKey = value => value.normalize("NFKC").toLowerCase().trim();
  const topicName = item => english() ? item.en : item.zh;
  const english = () => document.documentElement.lang === "en";
  const t = (zh, en) => english() ? en : zh;
  const countText = count => t(`${count} 条记录`, `${count} record${count === 1 ? "" : "s"}`);
  const dateText = day => new Intl.DateTimeFormat(english() ? "en-US" : "zh-CN", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(parseDay(day));
  function header() {
    q("filters").hidden = q("library-header").hidden = !library();
    panel.querySelector(".history-calendar").hidden = library();
    q("date").closest(".history-date-heading").hidden = library();
    q("selected-date").textContent = dateText(selected);
    q("selected-label").textContent = t("所选日期", "SELECTED DATE");
    q("date").value = selected; q("date").max = today;
    q("month").value = month; q("month").max = today.slice(0, 7);
    q("next").disabled = month >= today.slice(0, 7);
    q("today").textContent = t("今天", "Today");
    q("prev").setAttribute("aria-label", t("上个月", "Previous month"));
    q("next").setAttribute("aria-label", t("下个月", "Next month"));
    q("description").textContent = (kind === "videos"
      ? t("按视频添加时间归档，可打开已保存的文稿。", "Videos are grouped by the date added. Open any saved transcript.")
      : t("按文稿下载时间归档，可再次下载。历史下载从此功能启用后开始记录。", "Exports are grouped by download time. Earlier exports were not recorded.")) + ` · ${zone}`;
    q("total-label").textContent = kind === "videos" ? t("个视频记录", "videos in total") : t("次文稿下载", "file downloads");
    q("days-label").textContent = t("天有记录", "active days");
    q("window").textContent = t("最近 16 周", "16 weeks");
    q("legend-low").textContent = t("少", "Less"); q("legend-high").textContent = t("多", "More");
    q("page-prev").textContent = t("上一页", "Previous"); q("page-next").textContent = t("下一页", "Next");
    q("retry").textContent = t("重新读取", "Retry");
    panel.querySelector("h2").textContent = t("我的资料库", "My library");
    if (library()) {
      q("search-label").textContent = t("搜索文稿", "Search library");
      q("search").placeholder = t("标题、作者、章节、摘要或标签", "Title, creator, section, summary or tag");
      q("topic-label").textContent = t("主题", "Topics");
      q("tag-label").textContent = t("标签", "Tags");
      q("clear").textContent = t("清除筛选", "Clear filters");
      q("library-title").textContent = t("全部文稿", "All transcripts");
      q("description").textContent = t("跨日期自动归类，同一视频可属于多个主题。点击标签查看相关文稿。", "Transcripts can appear in multiple topics across all dates. Select a tag to find related videos.");
    }
    for (const button of panel.querySelectorAll("[data-history-kind]")) {
      button.setAttribute("aria-pressed", String(button.dataset.historyKind === kind));
      button.textContent = button.dataset.historyKind === "videos" ? t("按日期", "By date")
        : button.dataset.historyKind === "library" ? t("主题与标签", "Topics & tags") : t("文稿下载", "File downloads");
    }
    [...panel.querySelector(".history-weekdays").children].forEach((el, index) => { el.textContent = (english() ? ["M", "", "W", "", "F", "", "S"] : ["一", "", "三", "", "五", "", "日"])[index]; });
  }
  function renderCalendar() {
    if (library()) return;
    const range = calendarRange(month, today);
    const counts = new Map(data && data.kind === kind && data.from === range.from ? data.days.map(day => [day.date, day.count]) : []);
    const activeDay = document.activeElement?.dataset.historyDay;
    const cells = [];
    const labels = [];
    let lastMonth = "";
    for (let index = 0; index < 112; index++) {
      const day = shiftDay(range.from, index), count = counts.get(day) || 0;
      const button = document.createElement("button");
      button.type = "button"; button.dataset.historyDay = day;
      button.dataset.level = heatLevel(count); button.className = "history-day";
      button.setAttribute("aria-pressed", String(day === selected));
      button.title = `${dateText(day)} · ${countText(count)}`;
      button.setAttribute("aria-label", button.title);
      button.disabled = day > today;
      button.tabIndex = day === selected ? 0 : -1;
      button.addEventListener("click", () => chooseDate(day));
      const describe = () => { q("hover").textContent = button.title; };
      button.addEventListener("mouseenter", describe); button.addEventListener("focus", describe);
      button.addEventListener("keydown", event => {
        let target;
        if (event.key === "ArrowUp") target = shiftDay(day, -1);
        if (event.key === "ArrowDown") target = shiftDay(day, 1);
        if (event.key === "ArrowLeft") target = shiftDay(day, -7);
        if (event.key === "ArrowRight") target = shiftDay(day, 7);
        if (event.key === "Home") target = shiftDay(day, -(index % 7));
        if (event.key === "End") target = shiftDay(day, 6 - index % 7);
        if (!target) return;
        event.preventDefault();
        const cell = q("heatmap").querySelector(`[data-history-day="${target}"]:not(:disabled)`);
        if (cell) { button.tabIndex = -1; cell.tabIndex = 0; cell.focus(); }
      });
      cells.push(button);
      if (index % 7 === 0 && day.slice(0, 7) !== lastMonth) {
        const label = document.createElement("span");
        label.textContent = new Intl.DateTimeFormat(english() ? "en" : "zh-CN", { month: "short", timeZone: "UTC" }).format(parseDay(day));
        label.style.gridColumn = String(index / 7 + 1); labels.push(label); lastMonth = day.slice(0, 7);
      }
    }
    if (!cells.some(cell => cell.tabIndex === 0)) cells.filter(cell => !cell.disabled).at(-1).tabIndex = 0;
    q("heatmap").replaceChildren(...cells); q("month-labels").replaceChildren(...labels);
    if (activeDay) q("heatmap").querySelector(`[data-history-day="${activeDay}"]`)?.focus({ preventScroll: true });
    q("hover").textContent = `${dateText(selected)} · ${countText(counts.get(selected) || 0)}`;
  }
  function downloadLink(record, format, label) {
    const link = document.createElement("a");
    const params = new URLSearchParams({ jobId: record.jobId });
    if (format && format !== "raw") params.set("format", format);
    if (record.targetLanguage) params.set("targetLanguage", record.targetLanguage);
    link.href = `/api/download?${params}`; link.textContent = label; link.className = "history-action";
    link.addEventListener("click", event => {
      if (!window.desktopBridge?.saveExport) return setTimeout(() => load(true), 1500);
      event.preventDefault();
      downloadText(params);
    });
    return link;
  }
  function filterLibrary() {
    clearTimeout(searchTimer);
    query = q("search").value.trim();
    page = 1;
    load();
  }
  function chip(label, active, action) {
    const el = document.createElement("button");
    el.type = "button"; el.textContent = label;
    el.setAttribute("aria-pressed", String(active));
    el.addEventListener("click", action);
    return el;
  }
  function renderFilters() {
    const current = data.topics.find(item => item.id === topic);
    q("library-title").textContent = [current ? topicName(current) : t("全部文稿", "All transcripts"), tag ? "#" + (data.tags.find(item => item.key === tag)?.label || tag) : ""].filter(Boolean).join(" · ");
    const active = [...q("topics").children].indexOf(document.activeElement);
    const choices = [{ id: "", zh: "全部", en: "All" }, ...data.topics];
    q("topics").replaceChildren(...choices.map(item => chip(topicName(item) + (item.count ? " · " + item.count : ""), topic === item.id, () => {
      topic = topic === item.id ? "" : item.id;
      filterLibrary();
    })));
    if (active >= 0) q("topics").children[active]?.focus({ preventScroll: true });
    const options = data.tags.map(item => new Option("#" + item.label + " · " + item.count, item.key));
    if (tag && !data.tags.some(item => item.key === tag)) options.unshift(new Option("#" + tag, tag));
    q("tag").replaceChildren(new Option(t("全部标签", "All tags"), ""), ...options);
    q("tag").value = tag;
    q("clear").hidden = !(query || tag || topic);
  }
  function renderRecords() {
    if (library()) renderFilters();
    const states = { complete: t("已完成", "Complete"), failed: t("失败", "Failed"), cancelled: t("已停止", "Stopped"), stopped: t("已停止", "Stopped"), queued: t("等待中", "Queued"), resolving: t("解析中", "Resolving"), running: t("处理中", "Running"), transcribing: t("转写中", "Transcribing"), downloading: t("下载中", "Downloading") };
    const formats = { pdf: t("阅读版 PDF", "Reading PDF"), "raw-pdf": t("逐字稿 PDF", "Transcript PDF"),
      raw: t("原文 · TXT", "Transcript · TXT"), reading: t("阅读版 · Markdown", "Reading · Markdown"), translation: t("译文 · Markdown", "Translation · Markdown"), bilingual: t("双语 · Markdown", "Bilingual · Markdown") };
    const rows = data.records.map(record => {
      const row = document.createElement("li"); row.className = "history-record"; row.dataset.historyRecord = record.id;
      const meta = document.createElement("div"); meta.className = "history-record-meta";
      const time = document.createElement("time"); time.dateTime = record.createdAt;
      time.textContent = new Intl.DateTimeFormat(english() ? "en-GB" : "zh-CN", { timeZone: zone, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date(record.createdAt));
      const badge = document.createElement("span"); badge.className = "history-record-badge"; badge.dataset.state = record.status || "complete";
      badge.textContent = kind === "videos" ? states[record.status] || t("已保存", "Saved") : (formats[record.format] || t("文稿", "Document")) + (record.targetLanguage ? ` · ${record.targetLanguage}` : "");
      if (library()) {
        time.textContent = dateText(dateKey(record.createdAt, zone));
        if (record.status !== "complete" && record.status !== "unknown") time.textContent += t(" · 部分文稿", " · Partial transcript");
        badge.textContent = record.topics.map(id => data.topics.find(item => item.id === id)).filter(Boolean).map(topicName).join(" · ");
      }
      meta.append(time, badge);
      const title = document.createElement("strong"); title.className = "history-record-title"; title.textContent = record.title;
      const detail = document.createElement("p"); detail.className = "history-record-detail";
      let host = ""; try { const source = new URL(record.sourceUrl); if (["http:", "https:"].includes(source.protocol)) host = source.hostname.replace(/^www\./, ""); } catch {}
      detail.textContent = kind !== "files" ? [record.uploader, host].filter(Boolean).join(" · ") : record.fileName;
      const actions = document.createElement("div"); actions.className = "history-record-actions";
      if (record.hasTranscript || kind === "files") {
        const open = document.createElement("button"); open.type = "button"; open.className = "history-action"; open.textContent = t("查看文稿", "Open transcript");
        open.addEventListener("click", () => document.dispatchEvent(new CustomEvent("history:open", { detail: { ...record, fromLibrary: library() } })));
        actions.append(open);
      }
      const error = exportFeedback();
      const exportButton = (format, label) => savedExportButton(record.jobId, format, "history-action", error, label);
      if (kind === "files") {
        const label = t("再次下载", "Download again");
        actions.append(["pdf", "raw-pdf"].includes(record.format)
          ? exportButton(record.format, label) : downloadLink(record, record.format, label));
      } else if (record.hasTranscript && (record.status === "complete" || record.hasReading)) {
        actions.append(exportButton("pdf"));
        if (record.hasReading) actions.append(exportButton("map"));
      }
      if (kind !== "files" && record.hasTranscript) actions.append(downloadLink(record, "raw", t("下载原文", "Download transcript")));
      if (kind !== "files" && record.hasReading) actions.append(downloadLink(record, "reading", t("下载阅读版", "Download reading view")));
      row.append(meta, title, detail);
      if (library() && record.tags.length) {
        const tags = document.createElement("div"); tags.className = "library-chips record-tags";
        for (const label of record.tags) {
          const key = tagKey(label);
          tags.append(chip("#" + label, key === tag, () => { tag = key === tag ? "" : key; filterLibrary(); }));
        }
        row.append(tags);
      }
      row.append(actions, error); return row;
    });
    q("records").replaceChildren(...rows);
    q("feedback").textContent = data.selectedCount ? countText(data.selectedCount)
      : library() ? (query || topic || tag ? t("没有匹配的文稿，试试清除筛选。", "No matches. Try clearing the filters.") : t("转写后，文稿会自动归入这里。", "Transcripts will appear here automatically."))
      : kind === "videos" ? t("这一天还没有视频记录，试试其他日期。", "No videos on this date. Try another day.") : t("这一天还没有文稿下载记录。", "No file downloads on this date.");
    q("pagination").hidden = data.selectedCount <= data.pageSize;
    q("page").textContent = `${data.page} / ${Math.ceil(data.selectedCount / data.pageSize)}`;
    q("page-prev").disabled = page <= 1; q("page-next").disabled = !data.hasMore;
  }
  async function load(quiet = false) {
    clearTimeout(refreshTimer);
    controller?.abort(); const ownId = ++requestId; controller = new AbortController(); loading = true;
    const range = calendarRange(month, today);
    const target = `${kind}:${selected}:${month}:${page}`;
    if (!quiet) {
      header(); renderCalendar(); q("records").replaceChildren(); q("pagination").hidden = true;
      q("feedback").textContent = t("正在读取记录…", "Loading records…");
    }
    const recovering = !q("retry").hidden;
    q("retry").hidden = true; panel.setAttribute("aria-busy", "true");
    try {
      const params = new URLSearchParams(library() ? { kind, topic, tag, q: query, page: String(page) }
        : { kind, date: selected, ...range, timezone: zone, page: String(page) });
      const response = await fetch(`/api/history?${params}`, { signal: controller.signal });
      if (ownId !== requestId) return;
      if (response.status === 404) { panel.hidden = true; return; }
      if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.error || t("无法读取记录，请重试。", "Could not load records. Try again.")); }
      const next = await response.json();
      if (ownId !== requestId || target !== `${kind}:${selected}:${month}:${page}`) return;
      if (!Array.isArray(next.records) || (library() ? !Array.isArray(next.tags) || !Array.isArray(next.topics) : !Array.isArray(next.days))) throw new Error(t("记录格式错误，请重试。", "Invalid history response. Try again."));
      if (!library()) today = next.today;
      const nextSignature = JSON.stringify(next) + document.documentElement.lang;
      data = next; panel.hidden = false;
      if (!quiet || nextSignature !== signature || recovering) {
        signature = nextSignature; header(); renderCalendar(); renderRecords();
        if (!library()) { q("total").textContent = data.totalRecords; q("days").textContent = data.activeDays; }
        if (!quiet) q("records").scrollTop = 0;
      }
    } catch (error) {
      if (error.name === "AbortError" || ownId !== requestId) return;
      q("feedback").textContent = error.message; q("retry").hidden = false;
    } finally {
      if (ownId === requestId) {
        loading = false; panel.setAttribute("aria-busy", "false");
        refreshTimer = setTimeout(() => { if (!document.hidden) load(true); else refreshTimer = null; }, 30000);
      }
    }
  }
  function chooseDate(day) {
    try { parseDay(day); } catch { return; }
    if (day > today) return;
    selected = day; page = 1;
    const range = calendarRange(month, today);
    if (day < range.from || day > range.to) month = day.slice(0, 7);
    load();
  }
  function chooseMonth(value) {
    try { parseDay(`${value}-01`); } catch { return; }
    if (value > today.slice(0, 7)) return;
    month = value;
    const last = parseDay(`${month}-01`); last.setUTCMonth(last.getUTCMonth() + 1, 0);
    selected = month === today.slice(0, 7) ? today : last.toISOString().slice(0, 10);
    page = 1; load();
  }
  function moveMonth(amount) { const value = parseDay(`${month}-01`); value.setUTCMonth(value.getUTCMonth() + amount); chooseMonth(value.toISOString().slice(0, 7)); }
  q("prev").addEventListener("click", () => moveMonth(-1)); q("next").addEventListener("click", () => moveMonth(1));
  q("month").addEventListener("change", event => chooseMonth(event.target.value));
  q("date").addEventListener("change", event => chooseDate(event.target.value));
  q("today").addEventListener("click", () => { today = dateKey(new Date(), zone); month = today.slice(0, 7); chooseDate(today); });
  q("retry").addEventListener("click", () => load());
  q("search").addEventListener("input", event => {
    clearTimeout(searchTimer);
    if (!event.isComposing) searchTimer = setTimeout(filterLibrary, 250);
  });
  q("search").addEventListener("compositionend", () => { clearTimeout(searchTimer); searchTimer = setTimeout(filterLibrary, 250); });
  q("tag").addEventListener("change", event => { tag = event.target.value; filterLibrary(); });
  q("clear").addEventListener("click", () => { topic = tag = q("search").value = ""; filterLibrary(); });
  q("page-prev").addEventListener("click", () => { if (page > 1) { page--; load(); } });
  q("page-next").addEventListener("click", () => { if (data?.hasMore) { page++; load(); } });
  for (const button of panel.querySelectorAll("[data-history-kind]")) button.addEventListener("click", () => {
    if (kind === button.dataset.historyKind) return;
    clearTimeout(searchTimer);
    query = q("search").value.trim();
    kind = button.dataset.historyKind; page = 1; data = null;
    q("total").textContent = "—"; q("days").textContent = "—"; load();
  });
  document.querySelector("[data-interface-language]")?.addEventListener("change", () => { header(); renderCalendar(); if (data) renderRecords(); });
  document.addEventListener("history:refresh", () => { if (!loading) load(true); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !loading) load(true); });
  window.addEventListener("focus", () => { if (!loading) load(true); });
  header(); renderCalendar(); load();
})();
