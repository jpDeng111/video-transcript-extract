// Run: env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron tests/translation-ui.cjs
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'tmp'), { recursive: true });
app.setName('Translation UI regression');
app.setPath('userData', fs.mkdtempSync(path.join(root, 'tmp/translation-ui-')));
app.on('window-all-closed', () => {});
const hostile = '<img src=x onerror="window.modelHtmlExecuted=true">';
const tasks = [
  { id: 'first', jobId: '0123456789abcdef', title: '英文访谈与完整语境', url: 'https://example.com/one', state: 'complete', message: '转写完成，结果已保存到本地。' },
  { id: 'second', jobId: '1111111111111111', title: '第二个视频', url: 'https://example.com/two', state: 'complete', message: '转写完成，结果已保存到本地。' },
  { id: 'third', jobId: '2222222222222222', title: '尚未完成的视频', url: 'https://example.com/three', state: 'running', message: '正在转写' }
];
const source = 'Original detail, without translation.\nEvery paragraph is retained.';
const saved = new Map();
const pending = [];
const requests = [];
const downloads = [];
let postMode = 'success';
let holdGet = false;
let win;
const errors = [];
function fixture(jobId, targetLanguage, status = 'missing') {
  return { jobId, targetLanguage, translationStatus: status,
    translation: status === 'ready' ? { version: 1, sourceHash: 'fixture', targetLanguage,
      title: '视频标题 ' + hostile, sourceUrl: tasks.find(task => task.jobId === jobId)?.url,
      paragraphs: [{ id: 'p-1', sourceText: source, translatedText: `${targetLanguage}: 完整译文 ${hostile}` },
        { id: 'p-2', sourceText: 'Second original paragraph.', translatedText: `${targetLanguage}: Second translation.` }],
      generatedAt: new Date().toISOString(), model: 'mock' } : null,
    translationProgress: { completed: status === 'ready' ? 2 : 1, total: 2, percent: status === 'ready' ? 100 : 50 },
    translationError: status === 'failed' ? 'Mock provider error' : '' };
}
const keyFor = (job, lang) => `${job}:${lang}`;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  if (pathname === '/vendor/markdown-it.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript' });
    return res.end(fs.readFileSync(require.resolve('markdown-it/browser')));
  }
  const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/styles.css': ['styles.css', 'text/css'],
    '/mind-map.js': ['mind-map.js', 'text/javascript'],
    '/answer-markdown.js': ['answer-markdown.js', 'text/javascript'] };
  if (files[pathname]) {
    res.writeHead(200, { 'Content-Type': files[pathname][1] + '; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(root, 'public', files[pathname][0])));
  }
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    const data = body ? JSON.parse(body) : Object.fromEntries(url.searchParams);
    requests.push({ pathname, method: req.method, data });
    const json = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (pathname === '/api/queue') return json(200, { tasks });
    if (pathname === '/api/job') {
      const task = tasks.find(item => item.jobId === data.jobId || item.url === data.url);
      return json(200, { id: task.jobId, sourceUrl: task.url, title: task.title,
        status: task.id === 'third' ? 'transcribing' : 'complete', completedChunks: task.id === 'third' ? 1 : 2,
        totalChunks: 2, transcript: source, readingStatus: 'missing' });
    }
    if (pathname === '/api/translation') {
      const key = keyFor(data.jobId, data.targetLanguage);
      if (req.method === 'GET') {
        const value = saved.get(key) || fixture(data.jobId, data.targetLanguage);
        if (holdGet) { holdGet = false; pending.push(() => json(200, value)); return; }
        return json(200, value);
      }
      if (postMode === 'failure') return json(502, { error: 'Mock provider error' });
      if (postMode === 'hold') {
        saved.set(key, fixture(data.jobId, data.targetLanguage, 'generating'));
        pending.push(() => {
          const ready = fixture(data.jobId, data.targetLanguage, 'ready');
          saved.set(key, ready); json(200, ready);
        });
        return;
      }
      const value = fixture(data.jobId, data.targetLanguage, 'ready');
      saved.set(key, value); return json(200, value);
    }
    if (pathname === '/api/translation/cancel') {
      const value = fixture(data.jobId, data.targetLanguage, 'missing');
      saved.set(keyFor(data.jobId, data.targetLanguage), value);
      return json(200, value);
    }
    if (pathname === '/api/ask') return json(200, { jobId: data.jobId, answer: 'Original-answer ' + hostile });
    json(404, { error: 'Not found' });
  });
});
const timeout = setTimeout(() => finish(1, new Error('Translation UI regression timed out')), 45000);
function finish(code, error) {
  if (error) console.error(error);
  clearTimeout(timeout);
  win?.destroy();
  server.close();
  app.exit(code);
}
(async () => {
  await app.whenReady();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  win = new BrowserWindow({ width: 1120, height: 980,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.on('console-message', (_event, level, message) => { if (level === 3 && !message.includes('404')) errors.push(message); });
  win.webContents.on('will-navigate', (event, url) => { if (url.includes('/api/download?')) { event.preventDefault(); downloads.push(url); } });
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => callback({ cancel: new URL(details.url).hostname !== '127.0.0.1' }));
  const js = code => win.webContents.executeJavaScript(code, true);
  const wait = code => js(`new Promise((resolve,reject)=>{const end=Date.now()+6000;const poll=()=>{if(${code})resolve();else if(Date.now()>end)reject(new Error('UI wait timed out: '+${JSON.stringify(code)}));else setTimeout(poll,20)};poll()})`);
  const selectTask = async id => {
    await js(`document.querySelector('[data-task-id="${id}"] button').click()`);
    await wait(`document.querySelector('[data-current-task]').textContent===${JSON.stringify(tasks.find(task => task.id === id).title)}`);
  };
  const language = async value => {
    await js(`document.querySelector('[data-translation-language]').value=${JSON.stringify(value)};document.querySelector('[data-translation-language]').dispatchEvent(new Event('change',{bubbles:true}))`);
    await wait(`document.querySelector('[data-translation-view]').getAttribute('aria-busy')==='false'`);
  };
  const clickTranslation = () => js(`document.querySelector('[data-view="translation"]').click()`);
  const url = `http://127.0.0.1:${server.address().port}`;
  await win.loadURL(url);
  await wait(`document.querySelectorAll('.task-queue-item').length===3`);
  assert.equal(await js(`document.documentElement.lang`), 'zh-CN');
  await clickTranslation();
  assert.equal(await js(`document.querySelector('[data-generate-translation]').disabled`), true);
  await selectTask('third');
  await clickTranslation();
  assert.equal(await js(`document.querySelector('[data-generate-translation]').disabled`), true, 'partial transcripts must not be translated');
  await selectTask('first');
  await clickTranslation();
  await wait(`!document.querySelector('[data-generate-translation]').disabled`);
  await js(`document.querySelector('[data-generate-translation]').click()`);
  await wait(`document.querySelector('[data-translation-state]').dataset.state==='ready'`);
  assert.equal(await js(`document.querySelector('[data-transcript]').value`), source);
  assert.equal(await js(`document.querySelectorAll('[data-translation-document] img, [data-translation-document] script').length`), 0);
  assert.equal(await js(`window.modelHtmlExecuted===true`), false);
  assert.equal(await js(`document.querySelector('[data-translation-paragraphs]').textContent.includes(${JSON.stringify(hostile)})`), true);
  assert.equal(await js(`document.querySelectorAll('.translation-source').length`), 0);
  await js(`document.querySelector('[data-translation-mode="bilingual"]').click()`);
  assert.equal(await js(`document.querySelectorAll('.translation-source').length`), 2);
  assert.equal(await js(`document.querySelector('.translation-source').textContent`), source);
  await js(`document.querySelector('[data-download-translation]').click()`);
  await new Promise(resolve => setTimeout(resolve, 80));
  await js(`document.querySelector('[data-download-bilingual]').click()`);
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.deepEqual(downloads.map(value => new URL(value).searchParams.get('format')), ['translation', 'bilingual']);
  assert.ok(downloads.every(value => new URL(value).searchParams.get('targetLanguage') === 'en'));

  await js(`document.querySelector('[data-question]').value='What did the speaker say?';document.querySelector('[data-qa-form]').requestSubmit()`);
  await wait(`document.querySelector('[data-answer]').textContent.startsWith('Original-answer ')`);
  const questionRequest = requests.findLast(request => request.pathname === '/api/ask');
  assert.deepEqual(Object.keys(questionRequest.data).sort(), ['history', 'jobId', 'question', 'stream', 'url']);
  assert.deepEqual(questionRequest.data.history, [], 'first question must not include translated text or another document’s chat');
  assert.equal(questionRequest.data.stream, true);
  assert.equal(questionRequest.data.jobId, tasks[0].jobId);

  await js(`document.querySelector('[data-interface-language]').value='en';document.querySelector('[data-interface-language]').dispatchEvent(new Event('change',{bubbles:true}))`);
  assert.equal(await js(`document.querySelector('h1').textContent`), 'Video transcript reader');
  assert.equal(await js(`document.querySelector('[data-submit]').textContent`), 'Add to queue');
  assert.equal(await js(`document.querySelector('[data-view="translation"]').textContent`), 'Translation');
  assert.equal(await js(`document.querySelector('[data-current-task]').textContent`), tasks[0].title);
  assert.equal(await js(`document.querySelector('[data-transcript]').value`), source);
  assert.equal(await js(`document.querySelector('[data-answer]').textContent`), 'Original-answer ' + hostile);

  postMode = 'failure';
  await language('ja');
  await js(`document.querySelector('[data-generate-translation]').click()`);
  await wait(`document.querySelector('[data-translation-state]').dataset.state==='failed'`);
  assert.equal(await js(`document.querySelector('[data-generate-translation]').textContent`), 'Retry translation');
  assert.equal(await js(`document.querySelector('[data-translation-error]').textContent`), 'Mock provider error');
  postMode = 'hold';
  await js(`document.querySelector('[data-generate-translation]').click()`);
  await wait(`!document.querySelector('[data-stop-translation]').hidden`);
  await wait(`document.querySelector('[data-translation-progress-label]').textContent.includes('1/2')`);
  await js(`document.querySelector('[data-stop-translation]').click()`);
  await wait(`document.querySelector('[data-translation-message]').textContent==='Translation stopped. You can try again.'`);
  assert.equal(requests.findLast(request => request.pathname === '/api/translation/cancel').data.targetLanguage, 'ja');
  pending.shift()?.();
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(await js(`document.querySelector('[data-translation-document]').hidden`), true, 'cancelled POST must not restore a document');

  // A late GET for another language must never replace the selected language.
  saved.set(keyFor(tasks[0].jobId, 'fr'), fixture(tasks[0].jobId, 'fr', 'ready'));
  holdGet = true;
  await js(`document.querySelector('[data-translation-language]').value='fr';document.querySelector('[data-translation-language]').dispatchEvent(new Event('change',{bubbles:true}))`);
  await language('en');
  pending.shift()?.();
  await wait(`document.querySelector('[data-translation-state]').dataset.state==='ready'`);
  assert.equal(await js(`document.querySelector('.translation-text').lang`), 'en');

  // A late POST for another video must not populate the new video's view.
  await language('de');
  await js(`document.querySelector('[data-generate-translation]').click()`);
  await wait(`document.querySelector('[data-translation-state]').dataset.state==='generating'`);
  await selectTask('second');
  await clickTranslation();
  await wait(`!document.querySelector('[data-generate-translation]').disabled`);
  pending.shift()?.();
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(await js(`document.querySelector('[data-translation-document]').hidden`), true);

  // Browser reload restores explicit UI/target choices and saved translations.
  await language('en');
  await new Promise(resolve => { win.webContents.once('did-finish-load', resolve); win.reload(); });
  await wait(`document.querySelectorAll('.task-queue-item').length===3`);
  assert.equal(await js(`document.documentElement.lang`), 'en');
  assert.equal(await js(`document.querySelector('[data-translation-language]').value`), 'en');
  await selectTask('first');
  await clickTranslation();
  await wait(`document.querySelector('[data-translation-state]').dataset.state==='ready'`);
  assert.equal(await js(`document.querySelector('.translation-text').lang`), 'en');
  postMode = 'success';
  await language('ar');
  await js(`document.querySelector('[data-generate-translation]').click()`);
  await wait(`document.querySelector('[data-translation-state]').dataset.state==='ready'`);
  assert.equal(await js(`document.querySelector('.translation-text').dir`), 'rtl');
  await js(`document.querySelector('[data-translation-mode="bilingual"]').click();window.scrollTo({top:document.querySelector('[data-translation-view]').getBoundingClientRect().top+scrollY-120,behavior:'instant'});new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
  fs.writeFileSync(path.join(root, 'tmp/translation-desktop.png'), (await win.webContents.capturePage()).toPNG());
  await win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: 390, height: 1000, deviceScaleFactor: 1, mobile: false });
  await js(`window.scrollTo({top:document.querySelector('[data-translation-view]').getBoundingClientRect().top+scrollY-120,behavior:'instant'});new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
  assert.equal(await js(`document.documentElement.scrollWidth>innerWidth`), false);
  fs.writeFileSync(path.join(root, 'tmp/translation-mobile.png'), (await win.webContents.capturePage()).toPNG());
  assert.deepEqual(errors, []);
  console.log('PASS translation UI: completion gate, saved recovery, generation, bilingual text, safe rendering, downloads, failures/retry, cancellation, stale language/video responses, English UI persistence and mobile layout.');
  finish(0);
})().catch(error => finish(1, error));
