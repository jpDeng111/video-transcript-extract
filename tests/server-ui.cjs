// Run: env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron tests/server-ui.cjs
'use strict';
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(root, 'tmp/server-ui-'));
app.setPath('userData', path.join(temp, 'browser'));
app.on('window-all-closed', () => {});
let child, win;
const errors = [];
async function until(check) {
  const deadline = Date.now() + 10000;
  while (!await check()) {
    if (Date.now() > deadline) throw new Error('UI state timed out');
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}
(async () => {
  await app.whenReady();
  child = spawn(process.env.TEST_NODE || '/usr/local/bin/node', [path.join(root, 'scripts/server-host.js')], {
    cwd: root, env: { ...process.env, ELECTRON_RUN_AS_NODE: '', APP_MODE: 'server', APP_DATA_DIR: path.join(temp, 'data'), PORT: '0', HOST: '127.0.0.1', PUBLIC_URL: '' }, stdio: ['ignore', 'pipe', 'pipe']
  });
  const base = await new Promise((resolve, reject) => {
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) resolve(match[0]); });
    child.on('error', reject); child.on('exit', code => reject(new Error('Server exited: ' + code)));
    setTimeout(() => reject(new Error('Server startup timed out')), 10000).unref();
  });
  win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } });
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  const js = source => win.webContents.executeJavaScript(source);
  const at = suffix => until(async () => win.webContents.getURL() === base + suffix && await js('document.readyState === "complete"'));
  const waitText = (selector, value) => until(() => js(`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(value)})`));
  await win.loadURL(base + '/login');
  await waitText('[data-auth-submit]', '创建管理员');
  await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  await win.webContents.capturePage().then(image => fs.writeFileSync(path.join(root, 'tmp/server-login-desktop.png'), image.toPNG()));
  const token = fs.readFileSync(path.join(temp, 'data/data/server/owner-setup-token.txt'), 'utf8').trim();
  await js(`Object.assign(document.querySelector('[name=name]'),{value:'站点所有者'}); document.querySelector('[name=email]').value='owner@example.com'; document.querySelector('[name=password]').value='Owner strong password'; document.querySelector('[name=setupToken]').value=${JSON.stringify(token)}; document.querySelector('[data-auth-form]').requestSubmit();`);
  await at('/'); await waitText('[data-account-name]', '站点所有者');
  assert.equal(await js(`document.querySelector('[data-admin-panel]').hidden`), false);
  await waitText('[data-admin-summary]', '1 位用户');
  await js(`document.querySelector('[data-admin-panel]').open=true`);
  await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  await win.webContents.capturePage().then(image => fs.writeFileSync(path.join(root, 'tmp/server-admin-desktop.png'), image.toPNG()));
  await js(`document.querySelector('[data-logout]').click()`); await at('/login');
  await waitText('[data-auth-submit]', '登录');
  await js(`document.querySelector('[data-auth-toggle]').click(); document.querySelector('[name=name]').value='<img src=x onerror=alert(1)>'; document.querySelector('[name=email]').value='user@example.com'; document.querySelector('[name=password]').value='User strong password'; document.querySelector('[data-auth-form]').requestSubmit()`);
  await at('/'); await waitText('[data-account-name]', '<img');
  assert.equal(await js(`document.querySelector('[data-admin-panel]').hidden`), true);
  assert.equal(await js(`document.querySelectorAll('[data-account-name] img').length`), 0);
  await js(`document.querySelector('[data-password-open]').click()`);
  assert.equal(await js(`document.querySelector('[data-password-dialog]').open`), true);
  await js(`document.querySelector('[name=currentPassword]').value='User strong password'; document.querySelector('[data-password-form] [name=password]').value='User changed password'; document.querySelector('[data-password-form]').requestSubmit()`);
  await at('/login'); await waitText('[data-auth-submit]', '登录');
  win.setSize(390, 844);
  await until(() => js('window.innerWidth === 390'));
  assert.equal(await js('document.documentElement.scrollWidth <= window.innerWidth'), true);
  await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  await win.webContents.capturePage().then(image => fs.writeFileSync(path.join(root, 'tmp/server-login-mobile.png'), image.toPNG()));
  await js(`document.querySelector('[name=email]').value='user@example.com'; document.querySelector('[name=password]').value='User changed password'; document.querySelector('[data-auth-form]').requestSubmit()`);
  await at('/'); await waitText('[data-account-name]', '<img');
  assert.equal(await js('document.documentElement.scrollWidth <= window.innerWidth'), true);
  assert.deepEqual(errors, []);
  console.log('PASS: owner setup, registration, XSS-safe names, private dashboard, password change, logout, mobile layout');
  win.destroy(); child.kill('SIGTERM');
  await new Promise(resolve => child.once('exit', resolve)); app.exit(0);
})().catch(error => { console.error(error); win?.destroy(); child?.kill('SIGTERM'); app.exit(1); });
