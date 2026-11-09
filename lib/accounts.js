"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { promisify } = require("node:util");
const { DatabaseSync } = require("node:sqlite");
const scrypt = promisify(crypto.scrypt);
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const hashToken = token => crypto.createHash("sha256").update(token).digest("hex");
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

class Accounts {
  constructor(directory, { secureCookies = false, maxUsers = 100 } = {}) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.setupPath = path.join(directory, "owner-setup-token.txt");
    this.secureCookies = secureCookies;
    this.maxUsers = maxUsers;
    this.hashing = 0;
    this.rates = new Map();
    this.db = new DatabaseSync(path.join(directory, "accounts.sqlite"));
    fs.chmodSync(path.join(directory, "accounts.sqlite"), 0o600);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0,
        createdAt TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS usage (userId TEXT NOT NULL REFERENCES users(id), day TEXT NOT NULL,
        kind TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(userId, day, kind));`);
    this.db.prepare("DELETE FROM sessions WHERE expires < ?").run(Date.now());
    if (this.setupRequired() && !fs.existsSync(this.setupPath)) {
      fs.writeFileSync(this.setupPath, crypto.randomBytes(32).toString("hex") + "\n", { mode: 0o600, flag: "wx" });
    }
  }

  setupRequired() { return !this.db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get(); }
  registrationOpen() { return this.db.prepare("SELECT value FROM settings WHERE key = 'registration'").get()?.value !== "closed"; }
  publicUser(user) {
    if (!user) return null;
    const { id, name, email, role, createdAt, disabled } = user;
    return { id, name, email, role, createdAt, disabled: Boolean(disabled) };
  }
  list() { return this.db.prepare("SELECT * FROM users ORDER BY createdAt").all().map(user => this.publicUser(user)); }
  get(id) { return this.db.prepare("SELECT * FROM users WHERE id = ?").get(id); }
  rate(key, limit, windowMs = 15 * 60 * 1000) {
    const now = Date.now();
    if (this.rates.size > 10000) {
      for (const [key, value] of this.rates) if (value.until < now) this.rates.delete(key);
      if (this.rates.size > 10000) throw fail(429, "请求过于频繁，请稍后再试。");
    }
    let bucket = this.rates.get(key);
    if (!bucket || bucket.until < now) this.rates.set(key, bucket = { count: 0, until: now + windowMs });
    if (++bucket.count > limit) throw fail(429, "请求过于频繁，请稍后再试。");
  }
  async passwordHash(password, salt = crypto.randomBytes(16).toString("hex")) {
    if (this.hashing >= 4) throw fail(429, "登录服务繁忙，请稍后重试。");
    this.hashing++;
    try {
      const key = await scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
      return `${salt}:${key.toString("hex")}`;
    } finally { this.hashing--; }
  }
  validatePassword(password) {
    if (typeof password !== "string" || password.length < 10 || Buffer.byteLength(password) > 256) {
      throw fail(400, "密码至少 10 个字符，最多 256 字节。");
    }
  }
  async register(input) {
    const email = String(input.email || "").trim().toLowerCase();
    const name = String(input.name || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw fail(400, "请输入有效的邮箱地址。");
    if (!name || name.length > 50) throw fail(400, "昵称需为 1–50 个字符。");
    this.validatePassword(input.password);
    const setup = this.setupRequired();
    if (setup) {
      const expected = fs.readFileSync(this.setupPath, "utf8").trim();
      if (hashToken(String(input.setupToken || "")) !== hashToken(expected)) throw fail(403, "首次创建管理员需要服务器上的初始化码。");
    } else if (!this.registrationOpen()) throw fail(403, "管理员已暂停新用户注册。");
    const password = await this.passwordHash(input.password);
    // No await between these checks and insert: concurrent registrations cannot claim admin twice.
    if (setup !== this.setupRequired()) throw fail(409, "管理员已创建，请重新登录或注册。");
    if (!setup && !this.registrationOpen()) throw fail(403, "管理员已暂停新用户注册。");
    if (this.db.prepare("SELECT count(*) AS count FROM users").get().count >= this.maxUsers) throw fail(403, "用户数量已达服务器上限。");
    if (this.db.prepare("SELECT id FROM users WHERE email = ?").get(email)) throw fail(409, "该邮箱已注册，请登录。");
    const user = { id: crypto.randomUUID(), email, name, password, role: setup ? "admin" : "user", createdAt: new Date().toISOString() };
    this.db.prepare("INSERT INTO users (id,email,name,password,role,createdAt) VALUES (?,?,?,?,?,?)")
      .run(user.id, email, name, password, user.role, user.createdAt);
    if (setup) fs.rmSync(this.setupPath, { force: true });
    return user;
  }
  async login(input) {
    const email = String(input.email || "").trim().toLowerCase();
    const password = typeof input.password === "string" ? input.password : "";
    if (Buffer.byteLength(password) > 256) throw fail(401, "邮箱或密码错误。");
    const user = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    const stored = user?.password || "00000000000000000000000000000000:" + "0".repeat(128);
    const actual = await this.passwordHash(password, stored.split(":")[0]);
    if (!crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(stored)) || !user || this.get(user.id).disabled) {
      throw fail(401, "邮箱或密码错误，或账号已停用。");
    }
    return user;
  }
  token(req) {
    return /(?:^|;\s*)vse_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1] || "";
  }
  authenticate(req) {
    const token = this.token(req);
    if (!token) return null;
    return this.db.prepare(`SELECT users.* FROM sessions JOIN users ON users.id = sessions.userId
      WHERE sessions.token = ? AND sessions.expires > ? AND users.disabled = 0`).get(hashToken(token), Date.now()) || null;
  }
  setCookie(res, token, maxAge) {
    res.setHeader("Set-Cookie", `vse_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${this.secureCookies ? "; Secure" : ""}`);
  }
  session(req, res, user) {
    this.logout(req, res);
    this.db.prepare("DELETE FROM sessions WHERE expires < ?").run(Date.now());
    // Bound sessions per user while retaining several devices.
    this.db.prepare("DELETE FROM sessions WHERE userId = ? AND token NOT IN (SELECT token FROM sessions WHERE userId = ? ORDER BY expires DESC LIMIT 9)").run(user.id, user.id);
    const token = crypto.randomBytes(32).toString("hex");
    this.db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(hashToken(token), user.id, Date.now() + SESSION_MS);
    this.setCookie(res, token, SESSION_MS / 1000);
  }
  logout(req, res) {
    this.db.prepare("DELETE FROM sessions WHERE token = ?").run(hashToken(this.token(req)));
    this.setCookie(res, "", 0);
  }
  async changePassword(user, input) {
    this.validatePassword(input.password);
    await this.login({ email: user.email, password: input.currentPassword });
    const password = await this.passwordHash(input.password);
    this.db.prepare("UPDATE users SET password = ? WHERE id = ?").run(password, user.id);
    this.db.prepare("DELETE FROM sessions WHERE userId = ?").run(user.id);
  }
  setDisabled(actor, id, disabled) {
    const user = this.get(id);
    if (!user) throw fail(404, "用户不存在。");
    if (user.role === "admin") throw fail(400, "不能在此停用管理员。");
    this.db.prepare("UPDATE users SET disabled = ? WHERE id = ?").run(disabled ? 1 : 0, id);
    if (disabled) this.db.prepare("DELETE FROM sessions WHERE userId = ?").run(id);
  }
  setRegistration(open) {
    this.db.prepare("INSERT INTO settings VALUES ('registration',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(open ? "open" : "closed");
  }
  day() { return new Date().toISOString().slice(0, 10); }
  usage(id) { return Object.fromEntries(this.db.prepare("SELECT kind,count FROM usage WHERE userId = ? AND day = ?").all(id, this.day()).map(row => [row.kind, row.count])); }
  consume(id, kind, count, limit) {
    const used = this.usage(id)[kind] || 0;
    if (used + count > limit) throw fail(429, `今日${kind === "tasks" ? "视频任务" : "AI 请求"}额度已用完（上限 ${limit}），UTC 零点重置。`);
    this.db.prepare(`INSERT INTO usage VALUES (?,?,?,?) ON CONFLICT(userId,day,kind) DO UPDATE SET count=count+excluded.count`).run(id, this.day(), kind, count);
  }
}
module.exports = { Accounts, fail };
