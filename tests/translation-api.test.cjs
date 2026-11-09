'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

test('translation API preserves originals, persists languages, and resumes long documents', async t => {
  const root = fs.mkdtempSync(path.resolve(__dirname, '../tmp/translation-api-'));
  const previousEnv = new Map(['APP_DATA_DIR', 'DASHSCOPE_API_KEY', 'DASHSCOPE_BASE_URL', 'DASHSCOPE_CHAT_MODEL']
    .map(key => [key, process.env[key]]));
  let calls = 0, failAt = 0, invalid = false, gate = null, arrived = null;
  const requests = [];
  const model = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      const request = JSON.parse(body);
      assert.equal(req.url, '/chat/completions');
      assert.equal(req.headers.authorization, 'Bearer translation-local-test-only');
      assert.equal(request.model, 'translation-test-model');
      assert.equal(request.max_tokens, 8192);
      const input = JSON.parse(request.messages[1].content);
      requests.push(input); calls++;
      if (arrived) arrived();
      if (gate) await gate;
      if (res.destroyed) return;
      if (failAt && calls >= failAt) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ message: 'local model unavailable' }));
      }
      const paragraphs = input.paragraphs.map(paragraph => ({ id: paragraph.id,
        translatedText: paragraph.sourceText.trim() ? `[${input.targetLanguage}] ${paragraph.sourceText}` : paragraph.sourceText }));
      const text = invalid ? JSON.stringify({ paragraphs: [] }) : JSON.stringify({ paragraphs });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  Object.assign(process.env, { APP_DATA_DIR: root, DASHSCOPE_API_KEY: 'translation-local-test-only',
    DASHSCOPE_BASE_URL: `http://127.0.0.1:${model.address().port}`, DASHSCOPE_CHAT_MODEL: 'translation-test-model' });
  const service = require('../server');
  const { url: base } = await service.startServer(0);
  t.after(async () => {
    gate = null;
    await service.stopServer();
    model.closeAllConnections();
    await new Promise(resolve => model.close(resolve));
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });
  function seed(name, raw = '## Chunk 1\n\nSpeaker: Preserve all details, names, and numbers 42.\n\nSecond paragraph.\n', status = 'complete') {
    const sourceUrl = `https://example.com/${name}`;
    const id = crypto.createHash('sha256').update(sourceUrl).digest('hex').slice(0, 16);
    const dir = path.join(root, 'jobs', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'transcript.txt'), raw);
    fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({ title: 'Original title', sourceUrl }));
    fs.writeFileSync(path.join(dir, 'checkpoint.json'), JSON.stringify({ status, totalChunks: 1 }));
    return { id, dir, url: sourceUrl, raw };
  }
  const post = (endpoint, input) => fetch(base + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  const get = (job, language = 'en') => fetch(`${base}/api/translation?jobId=${job.id}&targetLanguage=${language}`).then(response => response.json());
  const translate = (job, language = 'en') => post('/api/translation', { jobId: job.id, targetLanguage: language });

  await t.test('invalid, missing, unfinished, and empty inputs never call the model', async () => {
    const target = seed('validation');
    const unfinished = seed('unfinished', 'Unfinished text', 'transcribing');
    const empty = seed('empty', '');
    const before = calls;
    for (const [body, status] of [
      [{ jobId: target.id, targetLanguage: '../../en' }, 400],
      [{ jobId: '../escape', targetLanguage: 'en' }, 400],
      [{ url: 'file:///etc/passwd', targetLanguage: 'en' }, 400],
      [{ jobId: '1111111111111111', targetLanguage: 'en' }, 404],
      [{ jobId: unfinished.id, targetLanguage: 'en' }, 409],
      [{ jobId: empty.id, targetLanguage: 'en' }, 400],
    ]) assert.equal((await post('/api/translation', body)).status, status);
    assert.equal(calls, before);
    assert.equal((await get(target)).translationStatus, 'missing');
    const config = await (await fetch(base + '/api/config')).json();
    assert.equal(config.translation.languages.length, 13);
    assert(!JSON.stringify(config).includes('translation-local-test-only'));
  });

  await t.test('separate language documents and bilingual exports preserve every original paragraph', async () => {
    const target = seed('languages');
    const before = calls;
    for (const language of ['en', 'ja']) {
      const response = await translate(target, language);
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.translationStatus, 'ready');
      assert.equal(data.translation.targetLanguage, language);
      assert.equal(data.translation.paragraphs.map(p => p.sourceText).join(''), target.raw.replace(/^## Chunk \d+\n/gm, ''));
      assert.equal((await get(target, language)).translationStatus, 'ready');
      const download = await fetch(`${base}/api/download?jobId=${target.id}&format=bilingual&targetLanguage=${language}`);
      assert.equal(download.status, 200);
      assert.match(download.headers.get('content-type'), /text\/markdown/);
      assert.match(download.headers.get('content-disposition'), /bilingual/);
      assert((await download.text()).includes('Second paragraph'));
    }
    assert.equal(calls, before + 2);
    assert.equal((await translate(target)).status, 200);
    assert.equal(calls, before + 2, 'cached translations do not invoke the model again');
    assert.equal(fs.readFileSync(path.join(target.dir, 'transcript.txt'), 'utf8'), target.raw);
    assert.equal((await fetch(`${base}/api/download?jobId=${target.id}&format=translation&targetLanguage=fr`)).status, 404);
    assert.equal((await fetch(`${base}/api/download?jobId=${target.id}&format=translation&targetLanguage=..`)).status, 400);
    assert.equal(await (await fetch(`${base}/api/download?jobId=${target.id}`)).text(), target.raw);
  });

  await t.test('concurrent identical requests share one generation and expose live progress', async () => {
    const target = seed('shared');
    let release;
    gate = new Promise(resolve => { release = resolve; });
    const reached = new Promise(resolve => { arrived = resolve; });
    const before = calls;
    const first = translate(target);
    await reached;
    const second = translate(target);
    try {
      const live = await get(target);
      assert.equal(live.translationStatus, 'generating');
      assert(live.translationProgress.total > 0);
      assert(live.translationProgress.percent < 100);
      release();
      const responses = await Promise.all([first, second]);
      assert(responses.every(response => response.status === 200));
      assert.equal(calls, before + 1);
    } finally { release(); gate = null; arrived = null; }
  });

  await t.test('long-document retries resume validated prefixes and source edits invalidate cached output', async () => {
    const target = seed('resume', 'Full source sentence with details. '.repeat(1000));
    failAt = calls + 2;
    try { assert.equal((await translate(target, 'fr')).status, 500); }
    finally { failAt = 0; }
    const failed = await get(target, 'fr');
    assert.equal(failed.translationStatus, 'failed');
    assert(failed.translationProgress.completed > 0);
    assert(failed.translationProgress.percent < 100);
    const saved = JSON.parse(fs.readFileSync(path.join(target.dir, 'translations/fr.partial.json'), 'utf8'));
    assert(saved.paragraphs.length > 0);
    const resumedIndex = requests.length;
    assert.equal((await translate(target, 'fr')).status, 200);
    const resumedIds = requests.slice(resumedIndex).flatMap(request => request.paragraphs.map(p => p.id));
    assert(!resumedIds.some(id => saved.paragraphs.some(p => p.id === id)), 'saved paragraphs must not be billed again');
    assert.equal((await get(target, 'fr')).translationProgress.percent, 100);
    fs.appendFileSync(path.join(target.dir, 'transcript.txt'), '\nUpdated source.');
    assert.equal((await get(target, 'fr')).translationStatus, 'missing');
    assert.equal((await fetch(`${base}/api/download?jobId=${target.id}&format=translation&targetLanguage=fr`)).status, 404);
  });

  await t.test('invalid model output never completes and leaves the original intact', async () => {
    const target = seed('invalid-model');
    invalid = true;
    try { assert.equal((await translate(target)).status, 500); }
    finally { invalid = false; }
    const failed = await get(target);
    assert.equal(failed.translationStatus, 'failed');
    assert(!failed.translation);
    assert(failed.translationProgress.percent < 100);
    assert.equal(fs.readFileSync(path.join(target.dir, 'transcript.txt'), 'utf8'), target.raw);
    assert.equal((await translate(target)).status, 200);
  });

  await t.test('blank formatting slices remain cacheable and malformed cached documents are rejected', async () => {
    const target = seed('blank-formatting', ' '.repeat(1000) + 'Source content that must remain complete.');
    assert.equal((await translate(target)).status, 200);
    const before = calls;
    const ready = await get(target);
    assert.equal(ready.translationStatus, 'ready');
    assert.equal((await translate(target)).status, 200);
    assert.equal(calls, before);
    const file = path.join(target.dir, 'translations/en.json');
    const broken = JSON.parse(fs.readFileSync(file, 'utf8'));
    broken.paragraphs = [{ id: 'p-1', sourceText: broken.paragraphs.map(p => p.sourceText).join(''), translatedText: 'An incomplete replacement.' }];
    fs.writeFileSync(file, JSON.stringify(broken));
    assert.equal((await get(target)).translationStatus, 'missing');
    assert.equal((await translate(target)).status, 200);
    assert.equal(calls, before + 1);
  });

  await t.test('a corrupt partial checkpoint is discarded instead of trapping retries', async () => {
    const target = seed('corrupt-partial');
    const dir = path.join(target.dir, 'translations');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'en.partial.json'), JSON.stringify({ version: 1,
      sourceHash: crypto.createHash('sha256').update(target.raw.trim()).digest('hex'),
      targetLanguage: 'en', model: 'translation-test-model',
      paragraphs: [{ id: 'p-1', sourceText: 'wrong source text', translatedText: 'wrong translation' }] }));
    assert.equal((await translate(target)).status, 200);
    assert.equal((await get(target)).translationStatus, 'ready');
  });

  await t.test('concurrency is bounded and cancelling one language leaves another language running', async () => {
    const target = seed('language-isolation');
    let release, count = 0;
    gate = new Promise(resolve => { release = resolve; });
    const reached = new Promise(resolve => { arrived = () => { if (++count === 2) resolve(); }; });
    const before = calls;
    const first = translate(target, 'ja'), second = translate(target, 'es');
    await reached;
    try {
      assert.equal((await translate(target, 'de')).status, 429);
      assert.equal(calls, before + 2);
      const stopped = await post('/api/translation/cancel', { jobId: target.id, targetLanguage: 'ja' });
      assert.equal((await stopped.json()).translationStatus, 'failed');
      assert.equal((await first).status, 500);
      assert.equal((await get(target, 'es')).translationStatus, 'generating');
      release();
      assert.equal((await second).status, 200);
      assert.equal((await get(target, 'es')).translationStatus, 'ready');
    } finally { release(); gate = null; arrived = null; }
  });

  await t.test('source changes during an in-flight translation cannot publish stale results', async () => {
    const target = seed('edited-in-flight');
    let release;
    gate = new Promise(resolve => { release = resolve; });
    const reached = new Promise(resolve => { arrived = resolve; });
    const pending = translate(target);
    await reached;
    try {
      fs.appendFileSync(path.join(target.dir, 'transcript.txt'), '\nNew content.');
      release();
      assert.equal((await pending).status, 500);
      assert.equal((await get(target)).translationStatus, 'missing');
      assert(!fs.existsSync(path.join(target.dir, 'translations/en.json')));
    } finally { release(); gate = null; arrived = null; }
  });

  await t.test('stopping one language aborts its model call and leaves transcription complete', async () => {
    const target = seed('cancel');
    let release;
    gate = new Promise(resolve => { release = resolve; });
    const reached = new Promise(resolve => { arrived = resolve; });
    const pending = translate(target, 'es');
    await reached;
    try {
      const response = await post('/api/translation/cancel', { jobId: target.id, targetLanguage: 'es' });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).translationStatus, 'failed');
      assert.equal((await pending).status, 500);
      assert.equal(JSON.parse(fs.readFileSync(path.join(target.dir, 'checkpoint.json'), 'utf8')).status, 'complete');
    } finally { release(); gate = null; arrived = null; }
    assert.equal((await translate(target, 'es')).status, 200);
  });

  await t.test('shutdown aborts in-flight translation and persists a resumable failure', async () => {
    const target = seed('shutdown');
    let release;
    gate = new Promise(resolve => { release = resolve; });
    const reached = new Promise(resolve => { arrived = resolve; });
    const pending = translate(target);
    await reached;
    try {
      const stopped = service.stopServer();
      assert.equal((await pending).status, 500);
      await stopped;
      const state = JSON.parse(fs.readFileSync(path.join(target.dir, 'translations/en.state.json'), 'utf8'));
      assert.equal(state.status, 'failed');
      assert(state.translationProgress.percent < 100);
    } finally { release(); gate = null; arrived = null; }
  });
});
