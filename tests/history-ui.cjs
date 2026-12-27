// Run: env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron tests/history-ui.cjs
'use strict';
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { dateKey, shiftDay } = require('../public/history-calendar');
const { historyView } = require('../lib/download-history');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'tmp'), { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(root, 'tmp/history-ui-')));
app.on('window-all-closed', () => {});
const today = dateKey(new Date(), 'Asia/Shanghai'), older = shiftDay(today, -9);
const hostile = '<img src=x onerror="window.unsafeTitle=true">';
const videos = Array.from({ length: 25 }, (_, i) => ({ id: `task-${i}`, jobId: i.toString(16).padStart(16, '0'), kind: 'videos',
  createdAt: `${today}T02:${String(i).padStart(2, '0')}:00Z`, title: i === 24 ? hostile : `视频 ${i + 1}：把信息转化成可用的知识`,
  sourceUrl: `https://example.com/video-${i}`, uploader: '示例作者', status: 'complete', hasTranscript: true, hasReading: false }));
videos.push({ ...videos[0], id: 'old', jobId: 'eeeeeeeeeeeeeeee', createdAt: `${older}T03:00:00Z`, title: '旧日期的视频记录' });
const files = [{ ...videos[0], id: 'file-one', kind: 'files', title: '原始文稿下载记录', fileName: '知识访谈.txt', format: 'raw' },
  { ...videos[0], id: 'file-two', kind: 'files', title: '双语文稿下载记录', fileName: '知识访谈-en-bilingual.md', format: 'bilingual', targetLanguage: 'en' }];
let pending = [], hold = false, fail = false;
const errors = [], downloads = [];
const json = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/auth/session') return json(res, 200, { serverMode: false });
  if (url.pathname === '/api/queue') return json(res, 200, { tasks: [] });
  if (url.pathname === '/api/history') {
    if (fail) return json(res, 503, { error: '暂时无法读取记录' });
    const kind = url.searchParams.get('kind') || 'videos';
    if (kind === 'library') {
      const tag = url.searchParams.get("tag"), query = url.searchParams.get("q");
      const records = videos.filter(item => (!tag || item.id === "old") && (!query || item.title.includes(query)))
        .map(item => ({...item, topics:["design"], tags:item.id === "old" ? ["CS147"] : ["Design"]}));
      return json(res,200,{kind,topics:[{id:"design",zh:"产品与设计",en:"Product & design",count:videos.length}],
        tags:[{key:"cs147",label:"CS147",count:1},{key:"design",label:"Design",count:25}],
        selectedCount:records.length, page:1, pageSize:20, hasMore:records.length>20, records:records.slice(0,20)});
    }
    const payload = { kind, ...historyView(kind === 'files' ? files : videos, url.searchParams) };
    if (hold && kind === 'videos') { pending.push(() => json(res, 200, payload)); return; }
    return json(res, 200, payload);
  }
  if (url.pathname === '/api/job') return json(res, 200, { id: url.searchParams.get('jobId'), status: 'complete', transcript: '历史文稿完整原文', completedChunks: 1, totalChunks: 1, progress: 100, readingStatus: 'missing' });
  if (url.pathname === '/api/translation') return json(res, 200, { jobId: url.searchParams.get('jobId'), targetLanguage: 'en', translationStatus: 'missing' });
  if (url.pathname === '/api/download') { downloads.push(Object.fromEntries(url.searchParams)); res.writeHead(200, { 'Content-Disposition': 'attachment; filename="test.txt"' }); return res.end('Saved document'); }
  let file = url.pathname === '/' ? path.join(root, 'public/index.html') : path.join(root, 'public', path.basename(url.pathname));
  if (url.pathname === '/vendor/markdown-it.js') file = require.resolve('markdown-it/browser');
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    return res.end(fs.readFileSync(file));
  }
  res.writeHead(404); res.end('{}');
});
let win;
async function until(check) { const deadline = Date.now() + 10000; while (!await check()) { if (Date.now() > deadline) throw new Error('History UI timed out'); await new Promise(resolve => setTimeout(resolve, 35)); } }
setTimeout(() => { console.error('History UI exceeded 45 seconds'); app.exit(1); }, 45000).unref();
(async () => {
  console.log('Starting history UI');
  await app.whenReady(); console.log('Electron ready'); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  win = new BrowserWindow({ show: false, width: 1440, height: 1100, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && !message.includes('404')) errors.push(message); });
  win.webContents.session.on('will-download', (event, item) => { event.preventDefault(); item.cancel(); });
  await win.loadURL('about:blank');
  win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Shanghai' });
  const js = code => win.webContents.executeJavaScript(code);
  const wait = code => until(() => js(code));
  console.log('Loading history page');
  await win.loadURL(`http://127.0.0.1:${server.address().port}`); console.log('History page loaded');
  await wait(`document.querySelector('[data-history-feedback]').textContent==='25 条记录'`);
  console.log('History data rendered');
  assert.equal(await js(`document.querySelectorAll('[data-history-day]').length`), 112);
  assert.equal(await js(`document.querySelector('[data-history-day="${today}"]').dataset.level`), '4');
  assert.equal(await js(`document.querySelectorAll('[data-history-record]').length`), 20);
  assert.equal(await js(`document.querySelectorAll('[data-history-records] img').length`), 0);
  await js(`document.querySelector('[data-history-kind="library"]').click()`);
  await wait(`document.querySelector('[data-history-feedback]').textContent==='26 条记录'`);
  await js(`document.querySelector('[data-history-topics] button:last-child').click()`);
  await wait(`document.querySelector('[data-history-library-title]').textContent==='产品与设计'`);
  await js(`document.querySelector('[data-history-tag]').value='cs147';document.querySelector('[data-history-tag]').dispatchEvent(new Event("change"))`);
  await wait(`document.querySelector('[data-history-record="old"] .record-tags')?.textContent==='#CS147'`);
  await js(`document.querySelector('[data-history-search]').value='没有此视频';document.querySelector('[data-history-search]').dispatchEvent(new Event('input'))`);
  await wait(`document.querySelector('[data-history-feedback]').textContent.includes('没有匹配')`);
  await js(`document.querySelector('[data-history-clear]').click()`);
  await wait(`document.querySelector('[data-history-feedback]').textContent==='26 条记录'`);
  await js(`document.querySelector('[data-history-kind="videos"]').click()`);
  await wait(`document.querySelector('[data-history-feedback]').textContent==='25 条记录'`);
  assert.equal(await js(`document.querySelector('[data-history-records]').textContent.includes(${JSON.stringify(hostile)})`), true);
  await js(`document.querySelector('[data-history-page-next]').click()`);
  await wait(`document.querySelector('[data-history-page]').textContent==='2 / 2'`);
  assert.equal(await js(`document.querySelectorAll('[data-history-record]').length`), 5);
  await js(`document.querySelector('[data-history-day="${older}"]').click()`);
  await wait(`document.querySelector('[data-history-feedback]').textContent==='1 条记录'`);
  assert.equal(await js(`document.querySelector('[data-history-records]').textContent.includes('旧日期')`), true);
  await js(`document.querySelector('[data-history-records] button').click()`);
  await wait(`document.querySelector('[data-transcript]').value==='历史文稿完整原文'`);
  await js(`document.querySelector('[data-history-today]').click()`);
  await wait(`document.querySelector('[data-history-feedback]').textContent==='25 条记录'`);
  console.log('Switching to file history');
  await js(`document.querySelector('[data-history-kind="files"]').click()`);
  await wait(`document.querySelector('[data-history-feedback]').textContent==='2 条记录'`);
  assert.equal(await js(`document.querySelector('[data-history-kind="files"]').getAttribute('aria-pressed')`), 'true');
  await js(`document.querySelector('[data-history-record="file-two"] a').click()`);
  await until(() => downloads.length > 0);
  assert.equal(downloads[0].format, 'bilingual'); assert.equal(downloads[0].targetLanguage, 'en');
  const empty = shiftDay(today, -2);
  await js(`document.querySelector('[data-history-day="${empty}"]').click()`);
  await wait(`document.querySelector('[data-history-feedback]').textContent.includes('没有文稿下载记录')`);
  hold = true;
  await js(`document.querySelector('[data-history-kind="videos"]').click()`);
  await until(() => pending.length > 0);
  await js(`document.querySelector('[data-history-kind="files"]').click()`);
  await wait(`document.querySelector('[data-history-feedback]').textContent.includes('没有文稿下载记录')`);
  pending.splice(0).forEach(release => release()); hold = false;
  await js(`new Promise(resolve => setTimeout(resolve,100))`);
  assert.equal(await js(`document.querySelector('[data-history-kind="files"]').getAttribute('aria-pressed')`), 'true');
  fail = true; await js(`document.querySelector('[data-history-today]').click()`);
  await wait(`!document.querySelector('[data-history-retry]').hidden`);
  fail = false; await js(`document.querySelector('[data-history-retry]').click()`);
  await wait(`document.querySelector('[data-history-feedback]').textContent==='2 条记录'`);
  await js(`document.querySelector('[data-interface-language]').value='en';document.querySelector('[data-interface-language]').dispatchEvent(new Event('change'))`);
  assert.equal(await js(`document.querySelector('[data-history-kind="files"]').textContent`), 'File downloads');
  await js(`document.querySelector('[data-interface-language]').value='zh-CN';document.querySelector('[data-interface-language]').dispatchEvent(new Event('change'));document.querySelector('[data-history-kind="videos"]').click()`);
  await wait(`document.querySelector('[data-history-feedback]').textContent==='25 条记录'`);
  const heatCell = `[data-history-day="${today}"]`;
  await js(`document.querySelector('${heatCell}').focus();document.querySelector('${heatCell}').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))`);
  assert.equal(await js(`document.activeElement.dataset.historyDay`), shiftDay(today, -7));
  assert.equal(await js(`Math.abs(document.querySelector('[data-history-day]').getBoundingClientRect().width-document.querySelector('[data-history-day]').getBoundingClientRect().height)<1`), true, 'heatmap cells stay square despite global form button styles');
  videos[24].title = '把视频变成可追问的知识：从记录到理解';
  await js(`document.dispatchEvent(new Event('history:refresh'))`);
  await wait(`document.querySelector('[data-history-records]').textContent.includes('把视频变成可追问的知识')`);
  await js(`document.querySelector('[data-history-panel]').scrollIntoView({block:'center'})`);
  await new Promise(resolve => setTimeout(resolve, 150));
  const desktop = await win.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(root, 'tmp/history-desktop.png'), Buffer.from(desktop.data, 'base64'));
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: 390, height: 1100, deviceScaleFactor: 1, mobile: false });
  await js(`document.querySelector('[data-history-panel]').scrollIntoView({block:'start'})`);
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(await js('document.documentElement.scrollWidth > innerWidth'), false);
  const mobile = await win.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(root, 'tmp/history-mobile.png'), Buffer.from(mobile.data, 'base64'));
  assert.deepEqual(errors, []);
  console.log('PASS history UI: 112-day heatmap, date filtering, video/file switch, pagination, stored reader, bilingual re-download, empty/error recovery, stale-response isolation, safe titles, keyboard navigation, English and mobile layout.');
  win.destroy(); server.closeAllConnections(); server.close(() => app.exit(0));
})().catch(error => { console.error(error); win?.destroy(); server.closeAllConnections(); server.close(() => app.exit(1)); });
