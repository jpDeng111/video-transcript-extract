'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { saveExport } = require('../electron/export-files');

const appName = '视频转写问答';
async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'export-files-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const save = (title, filename, text = '测试') => saveExport(root, appName,
    { title, filename, data: new TextEncoder().encode(text).buffer });
  return { root, save };
}

test('parallel exports retain every version in the same video folder', async t => {
  const { root, save } = await setup(t);
  const files = await Promise.all(['one', 'two', 'three'].map(text => save('我的 视频', '文稿.txt', text)));
  assert.deepEqual(files.map(f => f.name).sort(), ['文稿 (1).txt', '文稿 (2).txt', '文稿.txt']);
  for (const [i, { folder, name }] of files.entries()) {
    assert.equal(folder, '我的 视频');
    assert.equal(await fs.readFile(path.join(root, appName, folder, name), 'utf8'), ['one', 'two', 'three'][i]);
  }
});

test('titles and filenames stay within the download folder and preserve extensions', async t => {
  const { save } = await setup(t);
  for (const title of ['../a:b/c', '...', '.hidden', 'a.asar', '🐬汉字'.repeat(90)]) {
    const { folder, name } = await save(title, '../' + '阅读'.repeat(90) + '-reading.pdf');
    for (const part of [folder, name]) {
      assert.doesNotMatch(part, /^\.|[/:\\]|\.asar$/);
      assert.ok(Buffer.byteLength(part) < 255);
    }
    assert.ok(name.endsWith('-reading.pdf'));
  }
  await assert.rejects(save('视频', 'video.js'));
});

test('existing directory and file symlinks cannot redirect writes', async t => {
  const { root, save } = await setup(t);
  const base = path.join(root, appName);
  await fs.symlink(root, base);
  await assert.rejects(save('视频', 'map.svg'));
  await fs.unlink(base);
  await fs.mkdir(base);
  await fs.symlink(root, path.join(base, '视频'));
  await assert.rejects(save('视频', 'map.svg'));
  await fs.mkdir(path.join(base, '其他'));
  await fs.symlink(path.join(root, 'external'), path.join(base, '其他', 'map.svg'));
  assert.equal((await save('其他', 'map.svg')).name, 'map (1).svg');
  await assert.rejects(fs.stat(path.join(root, 'external')), { code: 'ENOENT' });
});
