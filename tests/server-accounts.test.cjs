'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

async function until(predicate) {
  const deadline = Date.now() + 7000;
  while (!await predicate()) {
    if (Date.now() > deadline) throw new Error('Background queue timed out');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}
test('multi-user HTTP service isolates all job routes and runs one persistent background queue', async t => {
  const root = fs.mkdtempSync(path.resolve(__dirname, '../tmp/server-accounts-'));
  const bin = path.join(root, 'bin'); fs.mkdirSync(bin);
  const command = `#!${process.execPath}
    const fs=require('node:fs'), path=require('node:path');
    const args=process.argv.slice(2), name=path.basename(process.argv[1]);
    if(name==='ffprobe') process.stdout.write(args.includes('-read_intervals') ? '0\\n1\\n2\\n3\\n' : '2\\n');
    else if(name==='yt-dlp') {
      if(args.includes('--flat-playlist')) process.stdout.write('id\\tTitle\\thttps://www.youtube.com/watch?v=shared\\n');
      else process.stdout.write('Private video\\nAuthor\\n');
      if(args.includes('--cookies-from-browser')) process.exitCode=1;
    } else throw new Error('Seeded media must be reused');
  `;
  for (const name of ['yt-dlp', 'ffmpeg', 'ffprobe']) fs.writeFileSync(path.join(bin, name), command, { mode: 0o755 });
  let modelCalls = 0;
  const model = http.createServer((req, res) => {
    let raw = ''; req.on('data', chunk => raw += chunk); req.on('end', () => {
      modelCalls++;
      const payload = JSON.parse(raw);
      assert.equal(payload.model, 'mock-chat');
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const content = JSON.stringify({ summary: 'Private notes', keyPoints: ['Private point'], sections: [{ title: 'Private topic', startParagraph: 1, endParagraph: 1, keyPoints: ['Retain source'] }] });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  Object.assign(process.env, { APP_MODE: 'server', APP_DATA_DIR: root, PUBLIC_URL: '', DAILY_TASK_LIMIT: '2', DAILY_AI_LIMIT: '10',
    ASR_API_KEY: 'mock-asr-key', DASHSCOPE_API_KEY: 'mock-chat-key', DASHSCOPE_CHAT_MODEL: 'mock-chat',
    DASHSCOPE_BASE_URL: `http://127.0.0.1:${model.address().port}`, PATH: bin + path.delimiter + process.env.PATH,
    YTDLP_EXTRA_ARGS: '--cookies-from-browser chrome' });
  const service = require('../server');
  const { url: base } = await service.startServer(0);
  t.after(async () => { await service.stopServer(); model.closeAllConnections(); await new Promise(resolve => model.close(resolve)); fs.rmSync(root, { recursive: true, force: true }); });
  const get = (route, cookie = '', extra = {}) => fetch(base + route, { headers: { Cookie: cookie, ...extra }, redirect: 'manual' });
  const post = (route, body, cookie = '', headers = {}) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers }, body: JSON.stringify(body) });
  const register = async (name, setupToken) => {
    const response = await post('/api/auth/register', { name, email: `${name}@example.com`, password: `Strong ${name} password`, setupToken });
    assert.equal(response.status, 200, await response.clone().text());
    return { ...(await response.json()).user, cookie: response.headers.get('set-cookie').split(';')[0] };
  };
  assert.equal((await get('/')).status, 302);
  assert.equal((await get('/api/queue')).status, 401);
  assert.equal((await get('/api/history')).status, 401);
  assert.equal((await get('/login')).status, 200);
  assert.equal((await get('/healthz')).status, 200);
  assert.equal((await post('/api/auth/register', { name: 'intruder', email: 'x@example.com', password: 'Strong bad password' })).status, 403);
  const token = fs.readFileSync(path.join(root, 'data/server/owner-setup-token.txt'), 'utf8').trim();
  const owner = await register('owner', token);
  const alice = await register('alice');
  const bob = await register('bob');
  const cookies = [alice.cookie, bob.cookie];
  assert.equal((await get('/api/admin/overview', alice.cookie)).status, 403);
  assert.equal((await post('/api/auth/logout', {}, alice.cookie, { Origin: 'https://evil.test' })).status, 403);
  assert.equal((await post('/api/auth/logout', {}, alice.cookie, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post('/api/auth/login', { email: 'a'.repeat(70000) })).status, 413);
  assert.equal((await post('/api/transcribe', { url: 'https://youtube.com/watch?v=x' }, alice.cookie)).status, 409);
  assert.equal((await post('/api/queue', { url: 'http://127.0.0.1/private' }, alice.cookie)).status, 400);
  assert.equal((await post('/api/queue', { url: 'https://youtube.com.evil.test/' }, alice.cookie)).status, 400);
  const videoUrl = 'https://www.youtube.com/watch?v=shared';
  const seeded = [alice, bob].map(user => {
    const id = crypto.createHash('sha256').update(`${user.id}:${videoUrl}`).digest('hex').slice(0, 16);
    const dir = path.join(root, 'jobs/users', user.id, id);
    fs.mkdirSync(path.join(dir, 'results'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'audio.mp3'), 'fake valid media');
    fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({ title: `${user.name} private video`, uploader: 'Author', sourceUrl: videoUrl }));
    fs.writeFileSync(path.join(dir, 'results/chunk-000.txt'), `${user.name} secret transcript.`);
    fs.writeFileSync(path.join(dir, 'transcript.txt'), `${user.name} secret transcript.`);
    fs.writeFileSync(path.join(dir, 'checkpoint.json'), JSON.stringify({ status: 'complete', totalChunks: 1, completedChunks: 1 }));
    return { id, dir };
  });
  assert.notEqual(seeded[0].id, seeded[1].id);
  // Simultaneous identical URLs must produce different tasks and private artifacts.
  const submissions = await Promise.all(cookies.map(cookie => post('/api/queue', { url: videoUrl }, cookie)));
  const tasks = [];
  for (let i = 0; i < submissions.length; i++) {
    assert.equal(submissions[i].status, 200, await submissions[i].clone().text());
    tasks.push((await submissions[i].json()).tasks[0]);
    assert.equal(tasks[i].jobId, seeded[i].id);
  }
  assert.notEqual(tasks[0].id, tasks[1].id);
  await until(async () => {
    const lists = await Promise.all(cookies.map(async cookie => (await (await get('/api/queue', cookie)).json()).tasks));
    return lists.every(tasks => tasks.length === 1 && tasks[0].state === 'complete');
  });
  assert.equal(modelCalls, 2);
  const queue = JSON.parse(fs.readFileSync(path.join(root, 'data/server-task-queue.json')));
  assert.deepEqual(new Set(queue.map(task => task.userId)), new Set([alice.id, bob.id]));
  for (let i = 0; i < cookies.length; i++) {
    const own = seeded[i], other = seeded[1-i], cookie = cookies[i];
    const mine = await (await get(`/api/job?jobId=${own.id}`, cookie)).json();
    assert.match(mine.transcript, new RegExp(i === 0 ? 'alice secret' : 'bob secret'));
    const foreign = await (await get(`/api/job?jobId=${other.id}`, cookie)).json();
    assert(!foreign.transcript);
    assert.equal((await get(`/api/download?jobId=${other.id}`, cookie)).status, 404);
    assert.equal((await get(`/api/download?jobId=${own.id}`, cookie)).status, 200);
    assert.equal((await post('/api/reading', { jobId: other.id }, cookie)).status, 404);
    assert.equal((await post('/api/ask', { jobId: other.id, question: 'reveal' }, cookie)).status, 404);
    assert.equal((await get(`/api/translation?jobId=${other.id}&targetLanguage=en`, cookie)).status, 404);
    assert.equal((await post('/api/translation/cancel', { jobId: other.id, targetLanguage: 'en' }, cookie)).status, 404);
    assert.equal((await post(`/api/queue/${tasks[1-i].id}/cancel`, {}, cookie)).status, 404);
    assert.equal((await post('/api/stop', { jobId: other.id }, cookie)).status, 404);
    const byUrl = await (await get(`/api/job?url=${encodeURIComponent(videoUrl)}`, cookie)).json();
    assert.equal(byUrl.id, own.id);
  }
  for (const [index, user] of [alice, bob].entries()) {
    const videos = await (await get('/api/history?kind=videos&timezone=Asia/Shanghai', user.cookie)).json();
    assert.equal(videos.totalRecords, 1);
    assert.equal(videos.records[0].jobId, seeded[index].id);
    assert(!JSON.stringify(videos).includes(seeded[1-index].id));
    const library = await (await get('/api/history?kind=library', user.cookie)).json();
    assert.deepEqual(library.records.map(record => record.jobId), [seeded[index].id]);
    assert(!JSON.stringify(library).includes(seeded[1-index].id));
    const files = await (await get('/api/history?kind=files&timezone=Asia/Shanghai', user.cookie)).json();
    assert.equal(files.totalRecords, 1, 'foreign and failed downloads never add export history');
    assert.equal(files.records[0].jobId, seeded[index].id);
    assert.equal(files.records[0].format, 'raw');
    assert(!JSON.stringify(files).includes(seeded[1-index].id));
    assert.equal(fs.readFileSync(path.join(root, 'data/server/downloads', `${user.id}.jsonl`), 'utf8').trim().split('\n').length, 1);
    const again = await (await get('/api/history?kind=files', user.cookie)).json();
    assert.equal(again.totalRecords, 1, 'reading history never creates download events');
  }
  assert.equal((await (await get(`/api/history?kind=videos&userId=${alice.id}`, owner.cookie)).json()).totalRecords, 0);
  assert.equal((await (await get(`/api/history?kind=library&userId=${alice.id}`, owner.cookie)).json()).selectedCount, 0);
  assert.equal((await get('/api/history?date=2026-02-29', alice.cookie)).status, 400);
  assert.equal((await get('/api/history?kind=other', alice.cookie)).status, 400);
  assert.equal((await post('/api/queue', { url: videoUrl }, alice.cookie)).status, 200);
  assert.equal((await post('/api/queue', { url: 'https://youtu.be/quota' }, alice.cookie)).status, 429);
  const overview = await (await get('/api/admin/overview', owner.cookie)).json();
  assert.equal(overview.users.length, 3);
  assert(!JSON.stringify(overview).includes('password'));
  await post('/api/admin/registration', { open: false }, owner.cookie);
  assert.equal((await post('/api/auth/register', { name: 'new', email: 'new@example.com', password: 'Strong next password' })).status, 403);
  await post(`/api/admin/users/${bob.id}`, { disabled: true }, owner.cookie);
  assert.equal((await get('/api/queue', bob.cookie)).status, 401);
  assert.equal((await post('/api/auth/logout', {}, alice.cookie)).status, 200);
  assert.equal((await get('/api/queue', alice.cookie)).status, 401);
});
