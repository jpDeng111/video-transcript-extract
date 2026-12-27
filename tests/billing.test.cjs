"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { Billing } = require("../lib/billing");
const { PayPal, paypalConfig } = require("../lib/paypal");

const config = { mode:"sandbox", merchant:"SHOP", client:"test", secret:"secret", origin:"https://example.org", webhook:"hook" };
function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ('a'), ('b')");
  const provider = { config, async verify() {}, async create(row) { return {remote:row.id,link:"https://www.sandbox.paypal.com/"}; },
    async confirm(row) { return { state:"paid", capture:row.id }; } };
  const billing = new Billing(db,provider);
  const create = async requestId => (await billing.create("a",{pack:"starter",requestId})).id;
  const refund = async (capture,id,value="4.99") => billing.webhook({}, "", {
    id, event_type:"PAYMENT.CAPTURE.REFUNDED",resource:{amount:{currency_code:"USD",value},
      links:[{rel:"up",href:"https://api-m.sandbox.paypal.com/v2/payments/captures/"+capture}]}
  });
  return {db,provider,billing,create,refund};
}

test("PayPal requires explicit mode, HTTPS and separate live credentials", () => {
  const env = { PAYPAL_SANDBOX_CLIENT_ID:"client", PAYPAL_SANDBOX_CLIENT_SECRET:"secret",
    PAYPAL_SANDBOX_MERCHANT_ID:"merchant", PAYPAL_SANDBOX_WEBHOOK_ID:"hook" };
  assert.equal(paypalConfig(env),null);
  env.PAYPAL_MODE = "sandbox";
  assert.throws(() => paypalConfig(env,new URL("http://site.test")), /HTTPS/);
  assert.equal(paypalConfig(env,new URL(config.origin)).mode,"sandbox");
  env.PAYPAL_MODE = "live";
  assert.throws(() => paypalConfig(env,new URL(config.origin)), /LIVE_CLIENT_ID/);
});

test("two clients, competing captures, account and sandbox isolation", async t => {
  const {db,provider,billing,create} = setup(t);
  const [id,second] = await Promise.all([create("one"),create("one")]);
  assert.equal(second,id);
  await assert.rejects(billing.confirm("b",id), {statusCode:404});
  let confirmations = 0;
  provider.confirm = async () => { confirmations++; return {state:"paid",capture:"C1"}; };
  await Promise.all([billing.confirm("a",id),billing.confirm("a",id)]);
  await billing.confirm("a",id);
  assert.equal(confirmations,1);
  assert.equal(billing.summary("a").available,18000);
  assert.equal(billing.summary("b").orders.length,0);
  assert.equal(new Billing(db,{config:{...config,mode:"live"}}).summary("a").available,0);
  assert.equal(new Billing(db,provider).summary("a").available,18000);
});

test("atomic reservations, release, restart, per-job settlement and refunds across lots", async t => {
  const {billing,create,refund} = setup(t);
  const first = await create("one");
  await billing.confirm("a",first);
  assert.throws(() => billing.reserve("a","job",18001), {statusCode:402});
  assert.equal(billing.summary("a").available,18000);
  assert.equal(billing.reserve("a","job",1.01),true);
  assert.equal(billing.summary("a").held,2);
  billing.finish("a","job",false);
  assert.equal(billing.summary("a").available,18000);
  const second = await create("two");
  await billing.confirm("a",second);
  billing.reserve("a","finished",18002);
  billing.reserve("a","cancelled",31);
  billing.recover((user,job) => user === "a" && job === "finished");
  assert.equal(billing.summary("a").held,0);
  assert.equal(billing.reserve("a","finished",18002),false);
  await refund(first,"e1");
  await refund(first,"e1");
  assert.equal(billing.summary("a").available,17998);
  await refund(second,"e2","0.99");
  assert.equal(billing.summary("a").available,0);
  assert.equal(billing.summary("a").orders[0].state,"review");
});

test("a reversal delivered before capture blocks late checkout notifications", async t => {
  const {billing,create} = setup(t);
  const id = await create("one");
  await billing.webhook({},"",{id:"E1",event_type:"PAYMENT.CAPTURE.REVERSED",resource:{id}});
  await billing.webhook({},"",{id:"E2",event_type:"CHECKOUT.ORDER.APPROVED",resource:{id}});
  assert.equal((await billing.confirm("a",id)).state,"reversed");
  assert.equal(billing.summary("a").available,0);
});

test("verify exact amount, currency, merchant, order, capture and pending state before crediting", async () => {
  const order = {id:"ID",remote:"ORDER",captureKey:"KEY"};
  const provider = new PayPal(config);
  const amount = {currency_code:"USD",value:"4.99"};
  const result = {id:"ORDER",intent:"CAPTURE",status:"COMPLETED",purchase_units:[
    {custom_id:"ID",amount,payee:{merchant_id:"SHOP"},payments:{captures:[{id:"C1",status:"COMPLETED",amount}]}}]};
  for (const change of [
    x => x.amount.value="1.00", x => x.amount.currency_code="EUR", x => x.payee.merchant_id="OTHER",
    x => x.custom_id="other", x => x.payments.captures[0].amount={...amount,value:"0.01"},
    x => x.payments.captures.push(x.payments.captures[0])
  ]) {
    const wrong = structuredClone(result);
    change(wrong.purchase_units[0]);
    provider.api = async () => wrong;
    await assert.rejects(provider.confirm(order),{statusCode:409});
  }
  provider.api = async () => result;
  result.purchase_units[0].payments.captures[0].status="PENDING";
  assert.equal(await provider.confirm(order),null);
});
