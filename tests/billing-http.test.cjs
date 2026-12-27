"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");

test("web and desktop sessions share PayPal credits, actual queue debits, cached jobs and refunds", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),"shared-credits-"));
  const bin = path.join(root,"bin");
  fs.mkdirSync(bin);
  for (const name of ["yt-dlp","ffprobe","ffmpeg"]) {
    fs.writeFileSync(path.join(bin,name), `#!${process.execPath}
      const name=require("node:path").basename(process.argv[1]);
      if(name==="ffprobe") console.log("2.1");
      if(name==="yt-dlp") console.log(process.argv.includes("--flat-playlist") ?
        "id\\tTitle\\thttps://www.youtube.com/watch?v=shared" : "Test\\nAuthor");
    `, {mode:0o755});
  }
  Object.assign(process.env, {
    APP_MODE:"server", APP_DATA_DIR:root, PUBLIC_URL:"https://site.test", PAYPAL_MODE:"sandbox",
    PAYPAL_SANDBOX_CLIENT_ID:"client", PAYPAL_SANDBOX_CLIENT_SECRET:"test-secret",
    PAYPAL_SANDBOX_MERCHANT_ID:"SHOP", PAYPAL_SANDBOX_WEBHOOK_ID:"WH",
    PATH:bin+path.delimiter+process.env.PATH, ASR_API_KEY:"test-api", ASR_BASE_URL:"https://asr.test", DASHSCOPE_API_KEY:""
  });
  const request = global.fetch;
  let unit, captures = 0, transcriptions = 0, verifiedBody;
  const fakePayPal = (url,options) => {
    const route = new URL(url).pathname;
    if (route === "/v1/oauth2/token") return {access_token:"access", expires_in:3600};
    if (route === "/v1/notifications/verify-webhook-signature") {
      verifiedBody = JSON.parse(options.body);
      return {verification_status:verifiedBody.transmission_sig==="test-signature" ? "SUCCESS" : "FAILURE"};
    }
    if (route === "/v2/checkout/orders") {
      unit = JSON.parse(options.body).purchase_units[0];
      return {id:"REMOTE",links:[{rel:"payer-action",href:"https://www.sandbox.paypal.com/checkoutnow?token=REMOTE"}]};
    }
    if (route.endsWith("/capture")) {
      captures++;
      return {status:"COMPLETED"};
    }
    return {id:"REMOTE",intent:"CAPTURE",status:captures ? "COMPLETED" : "APPROVED",
      purchase_units:[{...unit,payee:{merchant_id:"SHOP"}, payments:captures ?
        {captures:[{id:"CAP",status:"COMPLETED",amount:unit.amount}]} : {}}]};
  };
  global.fetch = async (url,options) => {
    const origin = new URL(url).origin;
    if (origin === "https://api-m.sandbox.paypal.com") return Response.json(fakePayPal(url,options));
    if (origin === "https://asr.test") { transcriptions++; return Response.json({output:{text:"Test transcript."}}); }
    throw new Error("Unexpected network request");
  };
  const service = require("../server");
  const {url} = await service.startServer(0,"127.0.0.1");
  t.after(async () => {
    global.fetch = request;
    await service.stopServer();
    fs.rmSync(root,{recursive:true,force:true});
  });
  const post = (route,body,cookie="",extra={}) => request(url+route,{method:"POST",
    headers:{"Content-Type":"application/json",Cookie:cookie,...extra},body:JSON.stringify(body)});
  const get = (route,cookie) => request(url+route,{headers:{Cookie:cookie}}).then(r=>r.json());
  const balance = async cookie => (await get("/api/auth/session",cookie)).billing;
  const credentials = {email:"owner@example.org",password:"Strong User Password"};
  const registration = await post("/api/auth/register",{...credentials,name:"Test",
    setupToken:fs.readFileSync(path.join(root,"data/server/owner-setup-token.txt"),"utf8").trim()});
  const cookie = r => r.headers.get("set-cookie").split(";")[0];
  const web = cookie(registration);
  const desktop = cookie(await post("/api/auth/login",credentials));
  assert.notEqual(web,desktop);
  const video = {url:"https://www.youtube.com/watch?v=shared"};
  assert.equal((await post("/api/queue",video,desktop)).status,402);
  const input = {pack:"starter",requestId:"test",price:"0.01",seconds:9999999};
  assert.equal((await post("/api/billing/orders",input)).status,401);
  const order = await (await post("/api/billing/orders",input,web)).json();
  assert.deepEqual(unit.amount,{value:"4.99",currency_code:"USD"});
  assert.equal(unit.custom_id,order.id);
  assert.equal((await balance(desktop)).available,0);
  const event = {id:"event1",event_type:"CHECKOUT.ORDER.APPROVED",resource:{id:"REMOTE"}};
  const headers = {"paypal-auth-algo":"alg","paypal-cert-url":"https://example.test","paypal-transmission-id":"123",
    "paypal-transmission-sig":"wrong","paypal-transmission-time":"now"};
  const hook = data => post("/api/webhooks/paypal",data,"",headers);
  assert.equal((await hook(event)).status,403);
  assert.equal(captures,0);
  headers["paypal-transmission-sig"]="test-signature";
  assert.equal((await hook(event)).status,200);
  assert.deepEqual(verifiedBody.webhook_event,event);
  assert.equal(verifiedBody.webhook_id,"WH");
  assert.equal((await hook(event)).status,200);
  assert.equal((await post("/api/billing/orders/"+order.id+"/capture",{},desktop)).status,200);
  assert.equal(captures,1);
  assert.equal((await balance(web)).available,18000);
  assert.deepEqual(await balance(desktop),await balance(web));
  const id = (await registration.json()).user.id;
  const hash = crypto.createHash("sha256").update(id+":"+video.url).digest("hex").slice(0,16);
  const dir = path.join(root,"jobs/users",id,hash);
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,"audio.mp3"),"mock media");
  fs.writeFileSync(path.join(dir,"metadata.json"),JSON.stringify({title:"Test",sourceUrl:video.url}));
  for (const client of [desktop,web]) {
    const submission = await post("/api/queue",video,client);
    assert.equal(submission.status,200,await submission.clone().text());
    const task = (await submission.json()).tasks[0];
    for (let i=0;i<200;i++) {
      const current = (await get("/api/queue",web)).tasks.find(x=>x.id===task.id);
      if (current.state === "complete") break;
      assert.notEqual(current.state,"failed",JSON.stringify(current));
      assert.ok(i<199,"queue timed out");
      await new Promise(resolve=>setTimeout(resolve,30));
    }
    assert.equal((await balance(web)).available,17997);
    assert.equal((await balance(desktop)).held,0);
    assert.equal(transcriptions,1);
  }
  assert.equal((await hook({id:"refund1",event_type:"PAYMENT.CAPTURE.REFUNDED",resource:{amount:unit.amount,
    supplementary_data:{related_ids:{capture_id:"CAP"}}}})).status,200);
  assert.equal((await balance(desktop)).available,0);
  assert.equal((await balance(web)).orders[0].state,"refunded");
});
