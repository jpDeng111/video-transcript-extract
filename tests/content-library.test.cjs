"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { getTranscriptHash } = require("../lib/transcript-reading");
const { videoRecords } = require("../lib/download-history");
const { libraryView } = require("../lib/content-library");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "library-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  function add(i, title, text) {
    const dir = path.join(root, i.toString(16).padStart(16, "0"));
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir,"metadata.json"), JSON.stringify({title, uploader: "Ada", createdAt: new Date(2025,1,i).toISOString()}));
    fs.writeFileSync(path.join(dir,"transcript.txt"), text);
    return dir;
  }
  const browse = query => libraryView(root,videoRecords(root,[]),new URLSearchParams(query));
  return {add,browse,root};
}

test("topics, tags and text intersect across dates, before pagination, with repeat jobs deduplicated", t => {
  const {add,browse,root} = fixture(t);
  for (let i=1;i<=24;i++) add(i,"CS147 人机交互设计 "+i,"原型设计");
  add(25,"OpenAI tutorial", "ChatGPT");
  add(26,"Empty","  ");
  const filters = {topic:"design",tag:"ｃｓ１４７",q:"ada"};
  assert.equal(browse(filters).selectedCount,24);
  assert.equal(browse({...filters,page:2}).records.length,4);
  assert.equal(browse({...filters,q:"OpenAI"}).selectedCount,0);
  assert.equal(browse({q:"openai"}).selectedCount,1);
  const records=videoRecords(root,[]);
  assert.equal(libraryView(root,[...records,...records],new URLSearchParams()).selectedCount,25);
  assert.throws(()=>browse({page:"0"}),{statusCode:400});
  assert.throws(()=>browse({q:"q".repeat(121)}),{statusCode:400});
});

test("old transcripts gain labels without a model, stale summaries disappear when text changes", t => {
  const {add,browse} = fixture(t);
  const text = "深度学习和人工智能。原文不可见。";
  const dir = add(3, "Untitled Video", text);
  assert.equal(browse({topic:"ai"}).selectedCount,1);
  const file = path.join(dir,"reading.json");
  fs.writeFileSync(file,JSON.stringify({version:1,sourceHash:getTranscriptHash(text),summary:"罕见的概念",sections:[{title:"章节命中"}],tags:["原创术语"]}));
  const found=browse({q:"章节命中",tag:"原创术语"});
  assert.equal(found.selectedCount,1);
  assert.equal(browse({q:"罕见的概念"}).selectedCount,1);
  assert(!JSON.stringify(found).includes("原文不可见"));
  fs.writeFileSync(path.join(dir,"transcript.txt"),"运动与健身");
  assert.equal(browse({tag:"原创术语"}).selectedCount,0);
  assert.equal(browse({topic:"health"}).selectedCount,1);
  fs.writeFileSync(file,"broken");
  assert.equal(browse({q:"罕见的概念"}).selectedCount,0);
});
