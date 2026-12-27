"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { getTranscriptHash } = require("./transcript-reading");

// Stable bilingual categories for grouping, specific terms for finding a video again.
const topics = [
  ["ai", "人工智能", "AI", "人工智能|大模型|机器学习|深度学习|自然语言处理|神经网络|智能体|生成式|機器學習|AI|LLM|ChatGPT|OpenAI|DeepSeek|Claude|Gemini|machine learning|deep learning|artificial intelligence"],
  ["tech", "编程与技术", "Technology", "技术|编程|代码|开发者|软件|程序员|数据库|算法|云计算|计算机|芯片|开源|编译|程式設計|Python|JavaScript|coding|software|programming|database|developer|docker|linux|computer science"],
  ["design", "产品与设计", "Product & design", "产品经理|产品设计|产品开发|交互|用户体验|用户研究|界面设计|原型|人機互動|UX|UI|Figma|design|prototype|product management"],
  ["business", "商业与创业", "Business", "创业|商业|營銷|行銷|营销|增长|获客|电商|企業|企业家|创始人|出海|变现|销售|商业模式|創業|business|entrepreneur|entrepreneurs|marketing|startup|startups|saas|founder|sales"],
  ["finance", "财经与投资", "Finance", "投资|理财|财富|经济|金融|股票|基金|美股|股市|房价|量化|比特币|加密货币|区块链|投資|貸款|經濟|finance|investing|investment|stocks|crypto|bitcoin|economy|wealth"],
  ["learning", "教育与学习", "Learning", "学习|课程|教育|讲座|大学|读书|阅读|英语|考试|教程|研究生|學習|大學|university|course|learning|lesson|lecture|tutorial|education|books|study|language"],
  ["growth", "职场与成长", "Career & growth", "职场|工作效率|成长|职业|面试|人生|自律|习惯|时间管理|求职|年轻人|認知|认知|沟通|career|interview|habits|productivity|self improvement|motivation"],
  ["society", "人文与社会", "Society & culture", "历史|政治|社会|选举|文化|哲学|战争|国际关系|总统|川普|特朗普|人文|訪談|歷史|history|politics|election|society|culture|philosophy"],
  ["health", "健康与运动", "Health & fitness", "健康|健身|运动|跑步|减肥|营养|疾病|医学|睡眠|训练|心理学|足球|篮球|瑜伽|health|fitness|sports|nutrition|workout|exercise|sleep|medicine|psychology"],
  ["life", "生活与旅行", "Lifestyle & travel", "生活|旅行|旅游|美食|恋爱|情感|婚姻|家庭|伴侣|親子|戀愛|料理|烹饪|酒店|美妆|女友|房车|travel|cooking|food|relationship|lifestyle|vlog"],
  ["arts", "影音与娱乐", "Arts & entertainment", "电影|影视|音乐|综艺|游戏|摄影|艺术|绘画|动画|导演|演唱会|電影|音樂|film|movie|movies|music|gaming|photography|art|cinema"],
  ["science", "科学与自然", "Science", "数学|物理学|天文|自然科学|宇宙|生物学|化学|地球|航天|科学家|生态|science|math|physics|biology|astronomy|space|chemistry"]
].map(([id, zh, en, terms]) => {
  const patterns = terms.split("|").map(term => /^[a-z]/i.test(term) ? "\\b" + term + "\\b" : term);
  return { id, zh, en, pattern: new RegExp(patterns.join("|"), "gi") };
});
const other = { id: "other", zh: "其他", en: "Other" };
const normalized = value => value.normalize("NFKC").toLowerCase().trim();
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
const stop = new Set(("这个 我们 他们 你们 大家 就是 因为 所以 一个 自己 这些 可以 现在 如何 什么 为什么 怎么 视频 今天 其实 然后 但是 时候 很多 这样 不是 如果 没有 可能 已经 我们 主要 比较 还有 那么 以及 一些 通过 这个 那个 一下 需要 进行 非常 真的 这种 最后 开始 这是 对于 关于 内容 讲述 介绍 完整 完结 字幕 英文 中文 中配 第一次 未命名 未获取 文稿 " +
  "当时 老师 之路 知道 四年 经历 社会 事情 里面 看看 节目 出来 清晰 class team yes yeah okay right thank thanks good very get well before " +
  "the this that those these how what why when who where and are for you your our not with from about will have has all into now more video untitled can just was one they their there than which then now but his her out get here she new only some first its make use like these want really very going been would could should them very other also").split(" "));

function classify(title, headings, summary, excerpt, suggested) {
  const terms = new Map(), scores = new Map();
  function score(term, weight) {
    const key = normalized(term);
    if (stop.has(key) || key.length > 32 || /^(?:\d+|[a-z]\d{1,2})$/i.test(key)) return;
    const item = terms.get(key) || { key, label: term, score: 0, occurrences: 0 };
    item.score += weight;
    item.occurrences++;
    terms.set(key, item);
  }
  for (const tag of suggested) {
    const key = normalized(tag);
    terms.set(key, { key, label: tag, score: 0, occurrences: 1 });
  }
  for (const [text, weight] of [[title, 12], [suggested.join(" "), 8], [headings, 6], [summary, 3], [excerpt, 1]]) {
    if (!text) continue;
    const clean = text.normalize("NFKC").replace(/^## Chunk \d+.*$/gmi, "");
    for (const topic of topics) {
      const hits = clean.match(topic.pattern) || [];
      if (hits.length) scores.set(topic.id, (scores.get(topic.id) || 0) + weight * Math.min(hits.length, 4));
      for (const term of new Set(hits)) score(term, weight * 1.6);
    }
    for (const word of clean.match(/人机交互|[\p{Script=Han}]{2,4}大学|财富自由|自然语言处理|\b[A-Z]{2,}\d{2,}[A-Z]*\b|\b(?:ChatGPT|DeepSeek|OpenAI|Claude|Gemini|Python|JavaScript)\b/giu) || []) score(word, 32);
    for (const { segment, isWordLike } of segmenter.segment(clean)) {
      if (isWordLike && segment.length >= 2 && !/^\p{Script=Latin}{1,2}$/u.test(segment)) score(segment, weight);
    }
  }
  const ranked = [...scores].sort((a, b) => b[1] - a[1]);
  const categories = ranked.filter(([, n]) => n >= Math.max(2, ranked[0][1] * 0.42)).slice(0, 3).map(([id]) => id);
  const tags = [...new Set(suggested.map(normalized))];
  for (const term of [...terms.values()].sort((a, b) => b.score - a.score)) {
    if (tags.length >= 5) break;
    if (term.score < 3 || (term.score < 6 && term.occurrences < 2)) continue;
    if (tags.some(tag => tag.includes(term.key) && (tag.length === term.key.length || /\p{Script=Han}/u.test(term.key)))) continue;
    tags.push(term.key);
  }
  return { topics: categories.length ? categories : ["other"], tags: tags.map(key => terms.get(key).label) };
}

// Bounded and scoped to an absolute private job directory. Never retain a transcript.
const cache = new Map();
function describe(directory, title) {
  const transcriptPath = path.join(directory, "transcript.txt");
  const readingPath = path.join(directory, "reading.json");
  const stat = file => { try { const s = fs.statSync(file); return s.size + ":" + s.ctimeMs; } catch { return ""; } };
  const signature = JSON.stringify([title, stat(transcriptPath), stat(readingPath)]);
  const cached = cache.get(directory);
  if (cached?.signature === signature) return cached.value;
  let text;
  try { text = fs.readFileSync(transcriptPath, "utf8"); } catch { return null; }
  if (!text.trim()) return null;
  let summary = "", headings = "", suggested = [];
  try {
    const reading = JSON.parse(fs.readFileSync(readingPath, "utf8"));
    if (reading.version === 1 && reading.sourceHash === getTranscriptHash(text) && Array.isArray(reading.sections)) {
      headings = reading.sections.map(section => section?.title).join(" ").slice(0, 3000);
      summary = typeof reading.summary === "string" ? reading.summary.slice(0, 3000) : "";
      if (Array.isArray(reading.keyPoints)) summary += " " + reading.keyPoints.join(" ").slice(0, 1800);
      if (Array.isArray(reading.tags)) suggested = reading.tags.filter(tag => typeof tag === "string" && tag.trim() && tag.length <= 24).slice(0,5);
    }
  } catch { /* Old transcripts can lack a reading edition. */ }
  const value = { ...classify(title, headings, summary, text.slice(0, 1800), suggested), search: normalized(summary + " " + headings) };
  if (cache.size >= 500) cache.delete(cache.keys().next().value);
  cache.set(directory, { signature, value });
  return value;
}

function libraryView(root, records, params) {
  const page = Number(params.get("page") || 1);
  const topic = params.get("topic") || "";
  const tag = normalized(params.get("tag") || "");
  const query = normalized(params.get("q") || "");
  if (!Number.isInteger(page) || page < 1 || page > 100000 || tag.length > 40 || query.length > 120) {
    throw Object.assign(new Error("无效的筛选条件。"), { statusCode: 400 });
  }
  const counts = new Map(), labels = new Map(), seen = new Set(), matches = [];
  for (const record of [...records].sort((a,b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))) {
    if (!record.hasTranscript || seen.has(record.jobId) || !/^[a-f0-9]{16}$/i.test(record.jobId)) continue;
    seen.add(record.jobId);
    const info = describe(path.join(root, record.jobId.toLowerCase()), record.title);
    if (!info) continue;
    const tagKeys = info.tags.map(normalized);
    for (const id of info.topics) counts.set(id, (counts.get(id) || 0) + 1);
    for (const [index, key] of tagKeys.entries()) {
      const item = labels.get(key) || { key, label: info.tags[index], count: 0 };
      item.count++;
      labels.set(key, item);
    }
    if (topic && !info.topics.includes(topic)) continue;
    if (tag && !tagKeys.includes(tag)) continue;
    if (query && !normalized([record.title, record.uploader, ...info.tags, info.search].join(" ")).includes(query)) continue;
    matches.push({ ...record, topics: info.topics, tags: info.tags });
  }
  const options = [...topics, other].filter(item => counts.has(item.id)).map(({id,zh,en}) => ({id,zh,en,count:counts.get(id)}));
  const tags = [...labels.values()].sort((a,b) => b.count - a.count);
  const pageSize = 20;
  return { topics: options.sort((a,b) => b.count - a.count), tags, selectedCount: matches.length,
    page, pageSize, hasMore: page * pageSize < matches.length, records: matches.slice((page-1)*pageSize,page*pageSize) };
}

module.exports = { libraryView };
