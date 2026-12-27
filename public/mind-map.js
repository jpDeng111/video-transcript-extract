"use strict";

// The interactive view and the standalone SVG use the same measured text and paths.
function createMindMap(panel, { generate, openTopic, saveFile }) {
  const find = selector => panel.querySelector(selector);
  const board = find(".map-board");
  const viewport = find(".map-scroll");
  const dialog = find("dialog");
  const toggle = find("[data-map-toggle]");
  const enlarge = find("[data-map-large]");
  const download = find("[data-map-download]");
  const start = find("[data-map-generate]");
  const measure = document.createElement("canvas").getContext("2d");
  const font = 'system-ui, "PingFang SC", "Noto Sans CJK SC", sans-serif';
  const palette = [
    ["#087867", "#ddf4eb"], ["#6952b7", "#eee9ff"], ["#b65029", "#ffeddf"],
    ["#2866ab", "#e3efff"], ["#ae416f", "#ffe6f0"], ["#837019", "#faf1ca"]
  ];
  let data = null;
  let narrow = false;
  let english = document.documentElement.lang === "en";
  const t = (zh, en) => english ? en : zh;
  const folded = new Set();

  function node(parent, name, attributes, text) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    if (text !== undefined) el.textContent = text;
    parent?.append(el);
    return el;
  }

  // Wrap Latin words together when possible. Break long tokens at grapheme boundaries.
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  function wrap(value, width, size, weight) {
    const clean = value.toWellFormed().replace(/[\p{Cc}\uFFFE\uFFFF]/gu, " ").trim();
    measure.font = weight + " " + size + "px " + font;
    const lines = [];
    let line = "";
    function add(token) {
      if (line && measure.measureText(line + token).width > width) {
        // Keep opening and closing punctuation with the adjacent text.
        const closing = /^[，。！？、；：）”」》,.!?)]$/.test(token);
        if (closing && measure.measureText(line + token).width <= width + 7) {
          line += token;
          return;
        }
        const tail = line.match(closing ? /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]$/u : /[（“「《(]$/)?.[0] || "";
        if (tail) line = line.slice(0, -tail.length);
        lines.push(line.trimEnd());
        line = tail;
      }
      if (line || token.trim()) line += token;
    }
    for (const token of clean.match(/[\w'-]+|\s+|[^\s\w'-]+/gu) || []) {
      if (/^[\w'-]+$/.test(token) && measure.measureText(token).width <= width) add(token);
      else for (const { segment } of segmenter.segment(token)) add(segment);
    }
    if (line) lines.push(line.trimEnd());
    return { lines, size, weight, height: lines.length * (size + 7) };
  }

  function label(parent, block, x, y, fill) {
    const text = node(parent, "text", { x, y, fill, "font-size": block.size, "font-weight": block.weight });
    block.lines.forEach((line, i) => {
      node(text, "tspan", { x, y: y + block.size + i * (block.size + 7) }, line);
    });
  }

  function draw(source, exporting = false) {
    const stacked = narrow && !exporting;
    const leafWidth = stacked ? 288 : 360;
    const topics = source.sections.map((section, index) => {
      const points = section.keyPoints || [];
      const expanded = points.length > 0 && (exporting || !folded.has(index));
      const leaves = expanded ? points.map(value => wrap(value, leafWidth - 40, 16, 400)) : [];
      return { heading: section.title || t("主题", "Topic"), index, expanded, count: points.length,
        leaves, leafHeight: leaves.reduce((sum, leaf) => sum + leaf.height + 30, 0) - 10 };
    });
    const detailed = topics.some(topic => topic.expanded);
    const rootWidth = stacked ? 328 : detailed ? 210 : 222;
    const topicX = stacked ? 48 : rootWidth + 88;
    const topicWidth = stacked ? 312 : detailed ? 212 : 294;
    const leafX = stacked ? 72 : topicX + topicWidth + 42;
    const width = stacked ? 376 : detailed ? leafX + leafWidth + 24 : topicX + topicWidth + 24;
    const title = source.title || t("视频文稿", "Video transcript");
    const root = wrap(title, rootWidth - 38, 19, 700);
    const rootHeight = root.height + 66;
    let total = 0;
    for (const topic of topics) {
      topic.title = wrap(topic.heading, topicWidth - (exporting ? 32 : 54), 17, 650);
      topic.height = topic.title.height + 51;
      topic.span = stacked ? topic.height + (topic.expanded ? 14 + topic.leafHeight : 0)
        : Math.max(topic.height, topic.leafHeight);
      total += topic.span + 26;
    }
    const height = stacked ? rootHeight + total + 44 : Math.max(total - 26, rootHeight) + 52;
    const svg = node(null, "svg", { viewBox: '0 0 ' + width + ' ' + height,
      width, height, "font-family": font, "aria-label": t("思维导图", "Mind map") });
    node(svg, "rect", { width, height, fill: "#f7faf8", rx: 14 });
    const dots = node(node(svg, "defs", {}), "pattern", { id: "map-dots", width: 18, height: 18, patternUnits: "userSpaceOnUse" });
    node(dots, "circle", { cx: 9, cy: 9, r: 1, fill: "#dce7e1" });
    node(svg, "rect", { width, height, fill: "url(#map-dots)" });

    function curve(x, y, endX, endY, stroke, thickness) {
      const mid = (x + endX) / 2;
      node(svg, "path", { d: `M${x} ${y} C${mid} ${y} ${mid} ${endY} ${endX} ${endY}`,
        stroke, "stroke-width": thickness, opacity: 0.68, fill: "none" });
    }

    function button(group, description, action) {
      if (exporting) return;
      group.setAttribute("role", "button");
      group.setAttribute("tabindex", "0");
      group.setAttribute("aria-label", description);
      group.addEventListener("click", action);
      group.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        action();
      });
    }

    let top = stacked ? rootHeight + 44 : (height - total + 26) / 2;
    for (const topic of topics) {
      const { index, expanded, count, heading } = topic;
      const [ink, tint] = palette[index % palette.length];
      const y = top + (stacked ? topic.height : topic.span) / 2;
      const view = () => { closeLarge(); openTopic(index); };
      if (stacked) {
        node(svg, "path", { d: `M30 ${top - 36} V${index === topics.length - 1 ? y - 12 : top + topic.span - 10}
          M30 ${y - 12} q0 12 12 12 h6`, stroke: ink, "stroke-width": 3, opacity: 0.7, fill: "none" });
      } else {
        curve(24 + rootWidth, height / 2, topicX, y, ink, 3.5);
      }
      const branch = node(svg, "g", { transform: `translate(${topicX},${y - topic.height / 2})` });
      node(branch, "rect", { width: topicWidth, height: topic.height, rx: 13, fill: tint, stroke: ink, "stroke-opacity": 0.34 });
      node(branch, "text", { x: 16, y: 24, "font-size": 14, "font-weight": 750, fill: ink }, String(index + 1).padStart(2, "0"));
      label(branch, topic.title, 16, 32, "#1c303b");
      const read = t("查看对应原文", "Read section");
      if (!exporting) {
        const controls = count ? t(expanded ? "收起" : "展开", expanded ? "Collapse" : "Expand") : read;
        branch.setAttribute("data-topic", index);
        button(branch, controls + " · " + heading, count ? () => {
          if (expanded) folded.add(index);
          else folded.delete(index);
          render(index);
        } : view);
        if (count) branch.setAttribute("aria-expanded", String(expanded));
        node(branch, "circle", { cx: topicWidth - 22, cy: topic.height / 2, r: 12, fill: ink });
        node(branch, "text", { x: topicWidth - 22, y: topic.height / 2 + 6, "text-anchor": "middle",
          "font-size": 18, fill: "#fff" }, count ? expanded ? "−" : "+" : "↗");
      }
      let leafY = stacked ? top + topic.height + 14 : y - topic.leafHeight / 2;
      for (const leaf of topic.leaves) {
        const middle = leafY + leaf.height / 2 + 10;
        if (stacked) {
          node(svg, "path", { d: `M58 ${top + topic.height} V${middle - 10} q0 10 10 10 h4`,
            fill: "none", stroke: ink, "stroke-width": 2 });
        } else curve(topicX + topicWidth, y, leafX, middle, ink, 2);
        const group = node(svg, "g", { transform: `translate(${leafX},${leafY})` });
        button(group, read + " · " + leaf.lines.join(" "), view);
        node(group, "rect", { width: leafWidth, height: leaf.height + 20, rx: 10, fill: "#fff", stroke: "#cfddd7" });
        node(group, "circle", { cx: 13, cy: leaf.height / 2 + 10, r: 4, fill: ink });
        label(group, leaf, 25, 10, "#283f49");
        leafY += leaf.height + 30;
      }
      top += topic.span + 26;
    }

    const center = node(svg, "g", { transform: `translate(24,${stacked ? 16 : (height - rootHeight) / 2})` });
    node(center, "rect", { width: rootWidth, height: rootHeight, rx: 17, fill: "#104c43" });
    node(center, "path", { d: "M20 26h6q4 0 4-4t4-4h7M26 26q4 0 4 4t4 4h7", fill: "none", stroke: "#97e4c5", "stroke-width": 2 });
    for (const [cx, cy] of [[20, 26], [41, 18], [41, 34]]) node(center, "circle", { cx, cy, r: 3.5, fill: "#ffce74" });
    node(center, "text", { x: 55, y: 31, "font-size": 14, "font-weight": 650, fill: "#acedd9" }, t("思维导图", "MIND MAP"));
    label(center, root, 18, 46, "#fff");
    return svg;
  }

  function render(focusIndex) {
    if (!data || panel.hidden) {
      viewport.replaceChildren();
      return;
    }
    narrow = viewport.clientWidth < 580;
    const svg = draw(data);
    viewport.replaceChildren(svg);
    const expandable = data.sections.filter(section => section.keyPoints?.length).length;
    toggle.hidden = !expandable;
    toggle.textContent = folded.size < expandable ? t("收起全部", "Collapse all") : t("展开全部", "Expand all");
    if (focusIndex !== undefined) {
      const topic = svg.querySelector('[data-topic="' + focusIndex + '"]');
      topic.focus({ preventScroll: true });
      topic.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  new ResizeObserver(() => {
    if (viewport.clientWidth && narrow !== (viewport.clientWidth < 580)) render();
  }).observe(viewport);

  function closeLarge() {
    if (!dialog.open) return;
    dialog.close();
    panel.insertBefore(board, dialog);
    enlarge.textContent = t("放大查看", "Large view");
    enlarge.focus({ preventScroll: true });
  }

  start.addEventListener("click", generate);
  dialog.addEventListener("cancel", event => { event.preventDefault(); closeLarge(); });
  enlarge.addEventListener("click", () => {
    if (dialog.open) return closeLarge();
    dialog.append(board);
    enlarge.textContent = t("退出大图", "Exit large view");
    dialog.showModal();
    enlarge.focus();
  });
  toggle.addEventListener("click", () => {
    const collapse = data.sections.some((section, i) => section.keyPoints?.length && !folded.has(i));
    folded.clear();
    if (collapse) data.sections.forEach((section, i) => { if (section.keyPoints?.length) folded.add(i); });
    render();
    viewport.scrollTo(0, 0);
  });
  // Library exports must not change the active document or its expanded branches.
  function save(source) {
    const xml = new XMLSerializer().serializeToString(draw(source, true));
    const name = (source.title || "Transcript").replace(/[\\/:*?"<>|\p{Cc}]/gu, "_").slice(0, 65).toWellFormed();
    return saveFile(source.title || "未命名视频", name + t("-思维导图.svg", "-mind-map.svg"),
      new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
  }
  download.addEventListener("click", () => {
    if (data && !download.disabled) save(data);
  });

  function update(next, state) {
    english = state.english;
    const { failed, generating, transcriptComplete } = state;
    if (!next?.sections?.length) next = null;
    if (!next || next.sourceHash !== data?.sourceHash) {
      closeLarge();
      folded.clear();
      viewport.replaceChildren();
      viewport.scrollTo(0, 0);
    }
    // New batches append branches without changing what the reader already opened.
    const previous = next && next.sourceHash === data?.sourceHash ? data?.sections.length || 0 : 0;
    data = next;
    board.hidden = !data;
    find("[data-map-empty]").hidden = Boolean(data);
    if (!data) {
      find("[data-map-message]").textContent = generating ? t("正在整理主题，完成首批后即可查看导图。", "Your map will appear as soon as the first topics are ready.")
        : failed ? t("主题整理失败，请重试以生成导图。", "Topic organization failed. Retry to create your map.")
        : transcriptComplete ? t("先生成主题阅读，即可查看思维导图。", "Generate the reading view to see your mind map.")
        : t("转写并整理主题后，这里会显示思维导图。", "Your mind map will appear after transcription and topic organization.");
      start.hidden = generating || !transcriptComplete;
      start.textContent = failed ? t("重试主题整理", "Retry reading view") : t("生成主题阅读", "Generate reading view");
      return;
    }
    data.sections.forEach((section, i) => {
      if (i >= previous && data.sections.length > 1 && section.keyPoints?.length) folded.add(i);
    });
    download.disabled = generating;
    download.textContent = t("下载完整 SVG", "Download full SVG");
    enlarge.textContent = dialog.open ? t("退出大图", "Exit large view") : t("放大查看", "Large view");
    viewport.setAttribute("aria-label", t("思维导图", "Mind map"));
    find("[data-map-hint]").textContent = (generating ? t("正在整理，完成后可下载。", "Still organizing. Downloads unlock when complete. ") : "")
      + t("点击主题展开或收起重点，点击重点或 ↗ 查看对应原文。", "Select a topic to toggle its highlights. Select a highlight or ↗ to read the section.");
    render();
  }

  return { update, save, show(visible) {
    panel.hidden = !visible;
    if (!visible && dialog.open) closeLarge();
    if (visible && !viewport.firstChild) render();
  } };
}
