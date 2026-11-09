"use strict";
// Local operator recovery. Passwords are generated, never accepted in argv/history.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { parseEnv } = require("node:util");
const { DatabaseSync } = require("node:sqlite");
const root = path.resolve(__dirname, "..");
const config = path.join(root, ".env.server");
const env = fs.existsSync(config) ? parseEnv(fs.readFileSync(config, "utf8")) : {};
const directory = path.resolve(process.env.APP_DATA_DIR || env.APP_DATA_DIR || path.join(root, "server-data"));
const file = path.join(directory, "data/server/accounts.sqlite");
if (!fs.existsSync(file)) throw new Error("尚未初始化多用户服务。");
const command = process.argv[2], email = String(process.argv[3] || "").trim().toLowerCase();
if (command !== "reset-password" || !email) throw new Error("用法：npm run accounts -- reset-password 用户邮箱");
const db = new DatabaseSync(file);
(async () => {
  const user = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (!user) throw new Error("用户不存在。");
  const password = crypto.randomBytes(18).toString("base64url");
  const { Accounts } = require("../lib/accounts");
  // Reuse the password format without constructing a second account database.
  const hash = await Accounts.prototype.passwordHash.call({ hashing: 0 }, password);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE users SET password = ? WHERE id = ?").run(hash, user.id);
    db.prepare("DELETE FROM sessions WHERE userId = ?").run(user.id);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
  console.log(`密码已重置，所有会话已退出。\n新密码（请私下交给用户，并让其登录后立即修改）：${password}`);
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.close());
