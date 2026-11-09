'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { requestChat } = require('../lib/chat-client');

test('model streaming, bounded retries, timeouts and cancellation', async t => {
  let handler, calls = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => { calls++; handler(req, res, JSON.parse(body)); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const options = { url: `http://127.0.0.1:${server.address().port}`, apiKey: 'local-test-only',
    body: { model: 'qwen3.7-plus', messages: [], stream: true }, retryDelayMs: 1 };
  const sse = value => `data: ${JSON.stringify(value)}\n\n`;
  const delta = content => sse({ choices: [{ delta: { content } }] });
  const finish = 'data: [DONE]\n\n';

  await t.test('UTF-8 fragments arrive before completion, reasoning stays out of answer', async () => {
    let release, arrived;
    const gate = new Promise(resolve => release = resolve);
    const first = new Promise(resolve => arrived = resolve);
    handler = async (_req, res, body) => {
      assert.equal(body.enable_thinking, false);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(sse({ choices: [{ delta: { reasoning_content: 'private reasoning' } }] }));
      const bytes = Buffer.from(delta('第一段'));
      const index = bytes.indexOf(Buffer.from('第一段')) + 1;
      res.write(bytes.subarray(0, index)); res.write(bytes.subarray(index));
      await gate;
      res.end(delta(' / second') + finish);
    };
    const fragments = [];
    const result = requestChat({ ...options, onDelta: value => { fragments.push(value); arrived(); } });
    await first;
    assert.deepEqual(fragments, ['第一段']);
    release();
    assert.equal(await result, '第一段 / second');
  });

  await t.test('temporary HTTP failures retry once; auth failures never retry', async () => {
    const before = calls;
    handler = (_req, res) => {
      if (calls === before + 1) { res.writeHead(503); return res.end('{"message":"temporary"}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'Recovered' } }] }));
    };
    assert.equal(await requestChat(options), 'Recovered');
    assert.equal(calls, before + 2);
    handler = (_req, res) => { res.writeHead(401); res.end('{"error":{"message":"invalid key"}}'); };
    await assert.rejects(requestChat(options), /401.*invalid key/);
    assert.equal(calls, before + 3);
  });

  await t.test('silent streams time out, retry once and terminate', async () => {
    const before = calls;
    handler = (_req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.flushHeaders(); };
    await assert.rejects(requestChat({ ...options, firstByteMs: 60, idleMs: 60, totalMs: 1000 }),
      error => error.code === 'MODEL_TIMEOUT');
    assert.equal(calls, before + 2);
  });

  await t.test('productive streams reset idle timeout but obey total ceiling', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      let n = 0;
      const timer = setInterval(() => { res.write(delta('x')); if (++n === 6) { clearInterval(timer); res.end(finish); } }, 25);
      res.on('close', () => clearInterval(timer));
    };
    assert.equal(await requestChat({ ...options, firstByteMs: 500, idleMs: 80, totalMs: 1000 }), 'xxxxxx');
    // Emit immediately and keep streaming beyond the ceiling. A short ceiling
    // against a delayed first packet can expire before publication under load,
    // in which case a retry is valid and does not exercise this assertion.
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(delta('partial'));
      const timer = setInterval(() => res.write(delta('x')), 25);
      res.on('close', () => clearInterval(timer));
    };
    const before = calls;
    let published = false;
    await assert.rejects(requestChat({ ...options, onDelta: () => { published = true; }, firstByteMs: 1000, idleMs: 1000, totalMs: 500 }),
      error => error.code === 'MODEL_TIMEOUT');
    assert.equal(published, true, 'the timeout happens after publishing part of the answer');
    assert.equal(calls, before + 1, 'partial answers are never silently duplicated');
  });

  await t.test('truncated/error streams and output limits cannot become successful text', async () => {
    for (const [wire, code] of [
      [delta('unfinished'), 'MODEL_STREAM_INTERRUPTED'],
      [sse({ error: { message: 'provider error' } }), 'MODEL_STREAM_ERROR'],
      [sse({ choices: [{ delta: { content: 'cut' }, finish_reason: 'length' }] }), 'MODEL_OUTPUT_LIMIT'],
      [finish, 'MODEL_EMPTY_RESPONSE'],
    ]) {
      handler = (_req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end(wire); };
      await assert.rejects(requestChat({ ...options, retries: 0 }), error => error.code === code);
    }
  });

  await t.test('cancellation aborts the provider and does not retry', async () => {
    let arrived;
    const first = new Promise(resolve => arrived = resolve);
    handler = (_req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(delta('partial')); };
    const controller = new AbortController();
    const before = calls;
    const result = requestChat({ ...options, signal: controller.signal, onDelta: arrived });
    await first;
    controller.abort(new Error('User cancelled'));
    await assert.rejects(result, /User cancelled/);
    assert.equal(calls, before + 1);
  });
});
