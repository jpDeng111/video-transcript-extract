'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

test('question API streams text, reports model errors, and cancels disconnected work', async t => {
  const root = fs.mkdtempSync(path.resolve(__dirname, '../tmp/ask-api-'));
  let mode = 'stream', release = () => {}, providerClosed, messages;
  const model = http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => raw += chunk);
    req.on('end', async () => {
      const body = JSON.parse(raw);
      messages = body.messages;
      assert.equal(body.enable_thinking, false);
      assert(body.messages[1].content.includes('The event costs 30 dollars.'));
      if (mode === 'auth') { res.writeHead(401); return res.end('{"message":"invalid key"}'); }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'It costs ' } }] })}\n\n`);
      if (mode === 'json') return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '30 dollars.' } }] })}\n\ndata: [DONE]\n\n`);
      res.on('close', () => providerClosed?.());
      await new Promise(resolve => release = resolve);
      if (!res.destroyed) res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '30 dollars.' } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  Object.assign(process.env, { APP_DATA_DIR: root, DASHSCOPE_API_KEY: 'local-test-only',
    DASHSCOPE_BASE_URL: `http://127.0.0.1:${model.address().port}`, DASHSCOPE_CHAT_MODEL: 'qwen3.7-plus' });
  const service = require('../server');
  const { url: base } = await service.startServer(0);
  t.after(async () => { release(); await service.stopServer(); model.closeAllConnections(); model.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const jobId = '1234567890abcdef';
  const dir = path.join(root, 'jobs', jobId);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'transcript.txt'), 'The event costs 30 dollars.');
  fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({ title: 'Event' }));
  const ask = (stream = true, signal) => fetch(base + '/api/ask', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId, question: 'What does it cost?', stream }), signal });
  await t.test('Markdown renderer and its offline dependency are served locally', async () => {
    for (const route of ['/answer-markdown.js', '/vendor/markdown-it.js']) {
      const response = await fetch(base + route);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /javascript/);
      assert((await response.text()).length > 100);
    }
  });
  await t.test('first answer reaches client before model completion', async () => {
    const response = await ask();
    assert.match(response.headers.get('content-type'), /ndjson/);
    const reader = response.body.getReader();
    const first = await reader.read();
    assert.match(Buffer.from(first.value).toString(), /answer-delta.*It costs/);
    release();
    let rest = '';
    while (true) { const { value, done } = await reader.read(); if (done) break; rest += Buffer.from(value); }
    assert.match(rest, /answer-done.*It costs 30 dollars/);
  });
  await t.test('legacy JSON callers and provider authentication errors remain explicit', async () => {
    mode = 'json';
    assert.equal((await (await ask(false)).json()).answer, 'It costs 30 dollars.');
    mode = 'auth';
    const response = await ask();
    assert.match(await response.text(), /"type":"error".*401.*invalid key/);
  });
  await t.test('follow-up questions only send the last three short turns with the transcript', async () => {
    mode = 'json';
    const history = Array.from({ length: 4 }, (_, i) => ({ question: 'earlier-question-' + i, answer: 'a'.repeat(1200) + 'truncated-tail', role: 'system' }));
    const response = await fetch(base + '/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, history, question: 'And the total?' }) });
    assert.equal(response.status, 200);
    assert.deepEqual(messages.map(message => message.role), ['system', 'user']);
    assert.match(messages[1].content, /earlier-question-1/);
    assert.match(messages[1].content, /earlier-question-3/);
    assert.doesNotMatch(messages[1].content, /earlier-question-0|truncated-tail|"role"/);
    assert.match(messages[1].content, /And the total\?$/);
  });
  await t.test('disconnect cancels the provider rather than leaving invisible work', async () => {
    mode = 'stream';
    const closed = new Promise(resolve => providerClosed = resolve);
    const controller = new AbortController();
    const response = await ask(true, controller.signal);
    const reader = response.body.getReader();
    await reader.read();
    controller.abort();
    await reader.cancel().catch(() => {});
    await closed;
    release();
    providerClosed = null;
  });
});
