'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseDay, dateKey, shiftDay, calendarRange, heatLevel } = require('../public/history-calendar');
const { videoRecords, appendDownload, fileRecords, historyView } = require('../lib/download-history');

test('calendar dates handle leap years, timezone boundaries and Monday-first 16-week ranges', () => {
  assert.equal(shiftDay('2024-02-28', 1), '2024-02-29');
  assert.equal(shiftDay('2024-02-29', 1), '2024-03-01');
  assert.equal(shiftDay('2026-01-01', -1), '2025-12-31');
  assert.throws(() => parseDay('2026-02-29'));
  assert.throws(() => parseDay('2026-11-31'));
  assert.equal(dateKey('2026-11-08T16:01:00Z', 'Asia/Shanghai'), '2026-11-09');
  assert.equal(dateKey('2026-11-08T16:01:00Z', 'America/Los_Angeles'), '2026-11-08');
  const range = calendarRange('2026-11', '2026-11-09');
  assert.equal(parseDay(range.from).getUTCDay(), 1);
  assert.equal(parseDay(range.to).getUTCDay(), 0);
  assert.equal((parseDay(range.to) - parseDay(range.from)) / 86400000, 111);
  assert.deepEqual([0, 1, 2, 3, 4, 6, 7, 100].map(heatLevel), [0, 1, 2, 2, 3, 3, 4, 4]);
});

test('old local jobs join queued records without duplication, queued dates survive retries', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vse-library-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const jobId = '0123456789abcdef', legacyId = '1111111111111111';
  for (const id of [jobId, legacyId]) {
    fs.mkdirSync(path.join(root, id));
    fs.writeFileSync(path.join(root, id, 'metadata.json'), JSON.stringify({ title: 'Private video', sourceUrl: 'https://youtu.be/example', createdAt: '2026-11-01T23:59:00Z' }));
    fs.writeFileSync(path.join(root, id, 'transcript.txt'), 'Saved transcript');
  }
  fs.mkdirSync(path.join(root, 'batch-ignored'));
  const tasks = [{ id: 'task', jobId, url: 'https://youtu.be/example', title: 'Queued video', state: 'complete', createdAt: '2026-10-28T10:00:00Z', updatedAt: '2026-11-09T10:00:00Z' }];
  const records = videoRecords(root, tasks);
  assert.equal(records.length, 2);
  assert.equal(records.find(record => record.id === 'task').createdAt, new Date(tasks[0].createdAt).toISOString());
  assert.equal(records.find(record => record.jobId === legacyId).title, 'Private video');
  assert(records.every(record => record.hasTranscript));
  assert(!JSON.stringify(records).includes(root));
});

test('daily counts, empty days and pagination use the selected timezone and persist exports', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vse-exports-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'downloads.jsonl');
  appendDownload(file, { jobId: '0123456789abcdef', title: 'Reading', format: 'reading', fileName: 'reading.md' });
  assert.equal(fileRecords(file).length, 1);
  assert.equal(fileRecords(file)[0].format, 'reading');
  fs.appendFileSync(file, '{interrupted');
  assert.equal(fileRecords(file).length, 1);
  const records = Array.from({ length: 25 }, (_, i) => ({ id: String(i), createdAt: `2026-11-08T16:${String(i).padStart(2, '0')}:00Z` }));
  records.push({ id: 'earlier', createdAt: '2026-11-08T15:59:00Z' });
  const params = new URLSearchParams({ timezone: 'Asia/Shanghai', date: '2026-11-09', from: '2026-11-07', to: '2026-11-10' });
  let view = historyView(records, params, new Date('2026-11-09T01:00:00Z'));
  assert.equal(view.today, '2026-11-09');
  assert.deepEqual(view.days.map(day => day.count), [0, 1, 25, 0]);
  assert.equal(view.selectedCount, 25); assert.equal(view.records.length, 20); assert(view.hasMore);
  assert.equal(view.records[0].id, '24');
  params.set('page', '2'); view = historyView(records, params);
  assert.equal(view.records.length, 5); assert.equal(view.hasMore, false);
  params.set('date', '2026-11-07'); assert.equal(historyView(records, params).selectedCount, 0);
  for (const invalid of [{ timezone: 'not/a/zone' }, { date: '2026-02-29' }, { from: '2026-12-01', to: '2026-01-01' }, { from: '2020-01-01', to: '2026-01-01' }, { page: '-1' }]) {
    assert.throws(() => historyView(records, new URLSearchParams(invalid)), { statusCode: 400 });
  }
});
