// Add --desktop to check the real preload bridge and grouped files.
// Run: env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron tests/exports-ui.cjs
'use strict';
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const desktop = process.argv.includes("--desktop");
const { registerExports } = require("../electron/export-files");
const { getTranscriptHash, splitTranscript } = require('../lib/transcript-reading');
const tmp = path.resolve(__dirname, '../tmp/pdfs');
fs.mkdirSync(tmp, { recursive: true });
const root = fs.mkdtempSync(path.join(tmp, 'exports-'));
app.setPath('userData', root);
process.env.APP_DATA_DIR = root;
process.env.APP_MODE = 'local';
const tasks = ['学习与复盘', '时间管理'].map((title, index) => {
  const jobId = String(index + 1).repeat(16);
  const dir = path.join(root, 'jobs', jobId);
  const url = 'https://example.com/' + index;
  fs.mkdirSync(dir, { recursive: true });
  const write = (file, value) => fs.writeFileSync(path.join(dir, file), typeof value === 'string' ? value : JSON.stringify(value));
  const transcript = title + '的第一段。\n这是第二段。';
  write('metadata.json', { title, sourceUrl: url, uploader: '示例作者' });
  write('checkpoint.json', { status: 'complete', totalChunks: 1, completedChunks: 1 });
  write('transcript.txt', transcript);
  if (!index) {
    fs.mkdirSync(path.join(dir, 'translations'));
    write('translations/en.json', { version: 1, title, sourceUrl: url, targetLanguage: 'en', sourceHash: getTranscriptHash(transcript),
      paragraphs: splitTranscript(transcript).map((sourceText, i) => ({ id: 'p-' + (i+1), sourceText, translatedText: 'Practice.' })) });
    write('reading.json', { version: 1, title, sourceUrl: url, sourceHash: getTranscriptHash(transcript),
      summary: '怎样通过练习和复盘提高学习效率？', keyPoints: ['从实践中学习。'],
      sections: [{ title: '练习', paragraphs: ['学习与复盘的第一段。'], keyPoints: ['每周安排练习。'] },
        { title: '复盘', paragraphs: ['这是第二段。'], keyPoints: ['核对结果 & 调整计划。'] }] });
    write('reading.md', '# ' + title);
  }
  return { id: 'item' + index, jobId, title, url, state: 'complete', createdAt: new Date().toISOString() };
});
fs.mkdirSync(path.join(root, 'data'), { recursive: true });
fs.writeFileSync(path.join(root, 'data/task-queue.json'), JSON.stringify(tasks));
const service = require('../server');
const timeout = setTimeout(() => { console.error('Export UI timed out'); app.exit(1); }, 35000);
(async () => {
  await app.whenReady();
  const { url } = await service.startServer(0, '127.0.0.1');
  const win = new BrowserWindow({ show: false, width: 1360, height: 1000,
    webPreferences: { sandbox: true, backgroundThrottling: false,
      ...(desktop ? { preload: path.resolve(__dirname, '../electron/preload.js') } : {}) } });
  const downloads = path.join(root, 'Downloads');
  if (desktop) require("../electron/cloud").registerCloud(win.webContents, url);
  if (desktop) registerExports(win.webContents, url, downloads, '视频转写问答');
  const js = code => win.webContents.executeJavaScript(code, true);
  const click = selector => js(`document.querySelector('${selector}').click()`);
  const wait = async selector => {
    for (let i = 0; i < 150; i++) {
      if (await js(`!!document.querySelector('${selector}')`)) return;
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    throw new Error('Missing ' + selector);
  };
  async function save(selector, suffix, title = tasks[0].title) {
    await wait(selector + ':not(:disabled)');
    if (desktop) {
      const folder = path.join(downloads, '视频转写问答', title);
      const before = fs.existsSync(folder) ? fs.readdirSync(folder) : [];
      await js('document.querySelector("[data-export-notice]").hidePopover()');
      await click(selector);
      await wait('[data-export-notice]:popover-open');
      const notice = await js('document.querySelector("[data-export-notice]").textContent');
      assert.ok(notice.includes(' / 视频转写问答 / ' + title + ' / '), notice);
      const added = fs.readdirSync(folder).filter(f => !before.includes(f));
      assert.equal(added.length, 1);
      const [name] = added;
      assert.ok(name.replace(/ \(\d+\)(?=\.[^.]+$)/, '').endsWith(suffix), name);
      const content = fs.readFileSync(path.join(folder, name));
      assert.ok(content.length);
      if (name.endsWith('.pdf')) assert.equal(content.subarray(0, 5).toString(), '%PDF-');
      if (name.endsWith('.svg')) assert.match(content.toString(), /核对结果 &amp; 调整计划/);
      return;
    }
    const download = new Promise(resolve => win.webContents.session.once('will-download', (_, item) => {
      const file = path.join(root, path.basename(item.getFilename()));
      item.setSavePath(file);
      item.once('done', (_, status) => resolve({ file, status }));
    }));
    await click(selector);
    const { file, status } = await download;
    assert.equal(status, 'completed');
    assert.ok(file.endsWith(suffix), file);
    const bytes = fs.readFileSync(file);
    if (suffix.endsWith('.pdf')) assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
    else {
      assert.match(bytes.toString(), /每周安排练习/);
      assert.match(bytes.toString(), /核对结果 &amp; 调整计划/);
      assert.doesNotMatch(bytes.toString(), /role="button"|时间管理/);
    }
  }
  await win.loadURL(url);
  const row = '[data-history-record="item0"] ';
  await wait(row + '[data-export="map"]');
  await click('[data-history-record="item1"] button');
  await wait('[data-download-pdf]:enabled');
  assert.equal(await js('document.querySelector("[data-download-map]").disabled'), true);
  await save(row + '[data-export="map"]', '学习与复盘-思维导图.svg');
  assert.equal(await js('document.querySelector("[data-transcript]").value.startsWith("时间管理")'), true);
  await save(row + '[data-export="pdf"]', '-reading.pdf');
  if (desktop) await save(row + 'a:not([href*="format"])', '.txt');
  await click('[data-history-kind="library"]');
  await wait('[data-history-filters]:not([hidden])');
  await wait(row + '[data-export="map"]');
  await click(row + '.history-record-actions button');
  await wait('[data-download-map]:enabled');
  await click('[data-view="mind-map"]');
  await save('[data-download-map]', '-思维导图.svg');
  assert.equal(await js('document.querySelectorAll("[aria-expanded=false][data-topic]").length'), 2);
  await click('[data-view="raw"]');
  await save('[data-download-pdf]', '-transcript.pdf');
  await click('[data-view="reading"]');
  await save('[data-download-pdf]', '-reading.pdf');
  if (desktop) {
    await save('[data-download]', '.txt');
    await save('[data-download-reading]', '-主题阅读版.md');
    await click('[data-view="translation"]');
    await save('[data-download-translation]', '-en.md');
    await save('[data-download-bilingual]', '-en-bilingual.md');
  }
  await save('[data-task-id="item1"] [data-export="pdf"]', '-transcript.pdf', tasks[1].title);
  await click('[data-task-id="item1"] [data-export="map"]');
  await wait('[data-task-id="item1"] .reading-error:not([hidden])');
  await save('[data-task-id="item0"] [data-export="map"]', '-思维导图.svg');
  await click('[data-history-kind="files"]');
  await save('[data-history-records] [data-export="raw-pdf"]', '-transcript.pdf', tasks[1].title);
  await js(`const language = document.querySelector('[data-interface-language]');
    language.value = 'en'; language.dispatchEvent(new Event('change'))`);
  await save('[data-download-map]', '-mind-map.svg');
  win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',
    { width: 375, height: 900, deviceScaleFactor: 1, mobile: false });
  assert.equal(await js('document.documentElement.scrollWidth > innerWidth'), false);
  console.log('PASS saved PDF and SVG downloads across library, queue and reader', root);
  clearTimeout(timeout);
  win.destroy();
  await service.stopServer();
  app.exit(0);
})().catch(error => { console.error(error); app.exit(1); });
