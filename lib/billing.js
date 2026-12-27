"use strict";

const { randomUUID } = require("node:crypto");
const { PACK, fail, identifier } = require("./paypal");

// The account database is shared by all clients. Each completed payment is
// a separate lot so refunds cannot remove minutes bought in a different order.
class Billing {
  constructor(db, provider) {
    this.db = db;
    this.provider = provider;
    this.mode = provider.config.mode;
    this.scope = this.mode + ":" + provider.config.merchant;
    this.pending = new Map();
    db.exec(`
      CREATE TABLE IF NOT EXISTS billing_orders (
        id TEXT PRIMARY KEY, scope TEXT NOT NULL, userId TEXT NOT NULL REFERENCES users(id),
        requestId TEXT NOT NULL, captureKey TEXT NOT NULL, remote TEXT, link TEXT, capture TEXT,
        state TEXT NOT NULL, seconds INTEGER NOT NULL, price TEXT NOT NULL, currency TEXT NOT NULL,
        createdAt INTEGER NOT NULL, UNIQUE(scope,userId,requestId), UNIQUE(scope,remote), UNIQUE(scope,capture)
      );
      CREATE TABLE IF NOT EXISTS billing_events (
        scope TEXT, id TEXT, kind TEXT NOT NULL, capture TEXT, restriction TEXT, createdAt INTEGER NOT NULL,
        PRIMARY KEY(scope,id)
      );
      CREATE INDEX IF NOT EXISTS by_capture ON billing_events(scope,capture);
      CREATE TABLE IF NOT EXISTS billing_usage (
        orderId TEXT REFERENCES billing_orders(id), jobId TEXT, seconds INTEGER NOT NULL CHECK(seconds>0),
        state TEXT NOT NULL CHECK(state IN ('held','spent')), createdAt INTEGER NOT NULL,
        PRIMARY KEY(orderId,jobId)
      );
      CREATE INDEX IF NOT EXISTS by_job ON billing_usage(jobId);
    `);
  }

  transaction(work) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = work();
      this.db.exec("COMMIT");
      return value;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  lots(userId) {
    return this.db.prepare(`SELECT o.id, o.seconds - COALESCE(SUM(u.seconds),0) AS available,
      SUM(CASE WHEN u.state='held' THEN u.seconds ELSE 0 END) AS held
      FROM billing_orders o LEFT JOIN billing_usage u ON u.orderId=o.id
      WHERE o.scope=? AND o.userId=? AND o.state='paid' GROUP BY o.id ORDER BY o.createdAt,o.rowid`).all(this.scope,userId);
  }

  summary(userId) {
    const lots = this.lots(userId);
    const orders = this.db.prepare(`SELECT id,state,createdAt,price,currency,seconds,
      CASE WHEN state='awaiting' THEN link END AS link FROM billing_orders
      WHERE scope=? AND userId=? AND state!='creating' ORDER BY createdAt DESC,rowid DESC LIMIT 10`).all(this.scope,userId);
    return { mode:this.mode, pack:PACK, available:lots.reduce((n,x) => n+x.available,0),
      held:lots.reduce((n,x) => n+x.held,0), orders };
  }

  reserve(userId, jobId, duration) {
    const seconds = Math.ceil(duration);
    if (!Number.isSafeInteger(seconds) || seconds <= 0) throw fail(400, "无法核实视频时长，未扣积分。");
    return this.transaction(() => {
      const previous = this.db.prepare(`SELECT u.state FROM billing_usage u JOIN billing_orders o ON o.id=u.orderId
        WHERE o.scope=? AND o.userId=? AND u.jobId=?`).get(this.scope,userId,jobId);
      if (previous?.state === "spent") return false;
      if (previous) throw fail(409, "已为这条视频预留积分。");
      let remaining = seconds;
      for (const lot of this.lots(userId)) {
        const take = Math.min(remaining,lot.available);
        if (take > 0) this.db.prepare("INSERT INTO billing_usage VALUES(?,?,?,'held',?)").run(lot.id,jobId,take,Date.now());
        remaining -= take;
        if (!remaining) return true;
      }
      throw fail(402, "转写积分不足，还差 " + remaining + " 秒。请购买积分后重试，未扣费。");
    });
  }

  finish(userId, jobId, success) {
    const action = success ? "UPDATE billing_usage SET state='spent'" : "DELETE FROM billing_usage";
    this.db.prepare(action + ` WHERE state='held' AND jobId=? AND orderId IN
      (SELECT id FROM billing_orders WHERE scope=? AND userId=?)`).run(jobId,this.scope,userId);
  }

  recover(isComplete) {
    const holds = this.db.prepare(`SELECT DISTINCT userId,jobId FROM billing_usage u JOIN billing_orders o
      ON o.id=u.orderId WHERE o.scope=? AND u.state='held'`).all(this.scope);
    for (const { userId, jobId } of holds) this.finish(userId,jobId,isComplete(userId,jobId));
  }

  async once(key, work) {
    if (this.pending.has(key)) return this.pending.get(key);
    const promise = work();
    this.pending.set(key,promise);
    try { return await promise; } finally { this.pending.delete(key); }
  }

  async create(userId, { pack, requestId }) {
    if (pack !== PACK.code || !identifier(requestId)) throw fail(400, "无效的套餐或订单请求。");
    return this.once("create:"+userId+":"+requestId, async () => {
      this.db.prepare(`INSERT INTO billing_orders(id,scope,userId,requestId,captureKey,state,seconds,price,currency,createdAt)
        VALUES(?,?,?,?,?,'creating',?,?,?,?) ON CONFLICT(scope,userId,requestId) DO NOTHING`)
        .run(randomUUID(),this.scope,userId,requestId,randomUUID(),PACK.seconds,PACK.price,PACK.currency,Date.now());
      const row = this.db.prepare("SELECT * FROM billing_orders WHERE scope=? AND userId=? AND requestId=?")
        .get(this.scope,userId,requestId);
      if (row.state === "creating") {
        const { remote, link } = await this.provider.create(row);
        this.db.prepare("UPDATE billing_orders SET state='awaiting',remote=?,link=? WHERE id=? AND state='creating'")
          .run(remote,link,row.id);
      }
      return this.db.prepare("SELECT id,state,link FROM billing_orders WHERE id=?").get(row.id);
    });
  }

  async confirm(userId, id) {
    const get = () => this.db.prepare("SELECT * FROM billing_orders WHERE scope=? AND userId=? AND id=?").get(this.scope,userId,id);
    const order = get();
    if (!order) throw fail(404, "当前账号没有此订单。");
    return this.once("check:"+id, async () => {
      if (order.state === "awaiting") {
        const result = await this.provider.confirm(order);
        if (result) this.transaction(() => {
          const capture = result.capture || null;
          const block = this.db.prepare(`SELECT restriction FROM billing_events WHERE scope=? AND capture=?
            AND restriction IS NOT NULL ORDER BY restriction='review',createdAt DESC LIMIT 1`).get(this.scope,capture);
          this.db.prepare("UPDATE billing_orders SET state=?,capture=?,link=NULL WHERE id=? AND state='awaiting'")
            .run(block?.restriction || result.state,capture,id);
        });
      }
      return { state:get().state };
    });
  }

  async webhook(headers, raw, event) {
    await this.provider.verify(headers,raw);
    const { id, event_type:kind, resource } = event || {};
    if (!identifier(id) || typeof kind !== "string" || !resource) throw fail(400, "无效的 PayPal 事件。");
    if (this.db.prepare("SELECT 1 FROM billing_events WHERE scope=? AND id=?").get(this.scope,id)) return;
    const related = resource.supplementary_data?.related_ids;
    let restriction = null;
    let capture = null;
    if (kind === "PAYMENT.CAPTURE.REVERSED" || kind === "PAYMENT.CAPTURE.REFUNDED") {
      if (kind.endsWith(".REVERSED")) {
        capture = resource.id;
        restriction = "reversed";
      } else {
        const parent = resource.links?.find(x => x.rel === "up")?.href;
        capture = related?.capture_id || /\/v2\/payments\/captures\/([\w-]+)\/?$/.exec(parent)?.[1];
        restriction = resource.amount?.currency_code === PACK.currency && resource.amount.value === PACK.price ? "refunded" : "review";
      }
      if (!identifier(capture)) throw fail(422, "退款缺少收款编号。");
    } else if (["CHECKOUT.ORDER.APPROVED","PAYMENT.CAPTURE.COMPLETED","PAYMENT.CAPTURE.DECLINED","PAYMENT.CAPTURE.DENIED"].includes(kind)) {
      const remote = kind === "CHECKOUT.ORDER.APPROVED" ? resource.id : related?.order_id;
      const order = this.db.prepare("SELECT id,userId FROM billing_orders WHERE scope=? AND (remote=? OR id=?)")
        .get(this.scope,remote || null,resource.custom_id || null);
      // An app can also receive events for orders belonging to a different site.
      if (order && (await this.confirm(order.userId,order.id)).state === "awaiting") throw fail(503, "等待 PayPal 同步交易状态。");
    } else return;
    this.transaction(() => {
      this.db.prepare("INSERT OR IGNORE INTO billing_events VALUES(?,?,?,?,?,?)").run(this.scope,id,kind,capture,restriction,Date.now());
      if (restriction) this.db.prepare(`UPDATE billing_orders SET state=? WHERE scope=? AND capture=?
        AND state IN ('paid','review')`).run(restriction,this.scope,capture);
    });
  }
}

module.exports = { Billing };
