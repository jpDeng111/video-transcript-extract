// env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron tests/wallet-ui.cjs
"use strict";
const { app, BrowserWindow, shell } = require("electron");
const { registerCloud } = require("../electron/cloud");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const assert = require("node:assert/strict");
const tmp = fs.mkdtempSync(path.join(__dirname,"../tmp/wallet-"));
app.setPath("userData", tmp);
const files = path.join(__dirname,"../public");
let approved = false;
let paid = false;
let opened;
const link = "https://www.sandbox.paypal.com/checkoutnow?token=FAKE";
shell.openExternal = async url => { opened = url; };
const server = http.createServer((req,res) => {
  const route = new URL(req.url,"http://localhost").pathname;
  const json = data => { res.setHeader("Content-Type","application/json"); res.end(JSON.stringify(data)); };
  if (route === "/api/auth/session") return json({
    serverMode:true,user:{id:"u",name:"Test"},limits:{dailyTasks:10,dailyAi:10},usage:{},
    billing:{mode:"sandbox",pack:{code:"starter",seconds:18000,price:"4.99",currency:"USD"},
      available:paid ? 18000 : 0, held:0, orders:approved ? [{id:"one",state:paid ? "paid" : "awaiting",
        price:"4.99",currency:"USD",createdAt:Date.now(),link}] : []}
  });
  if (route === "/api/billing/orders") { approved = true; return json({state:"awaiting",link}); }
  if (route === "/api/billing/orders/one/capture") { paid = true; return json({state:"paid"}); }
  if (route.startsWith("/api/")) return json({tasks:[],records:[]});
  const file = route === "/" ? "index.html" : route === "/paypal/return" ? "paypal-return.html" : route.slice(1);
  if (!/^[a-z.-]+$/.test(file) || !fs.existsSync(path.join(files,file))) { res.writeHead(404); return res.end(); }
  res.setHeader("Content-Type",file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html");
  res.end(fs.readFileSync(path.join(files,file)));
});
async function until(check) {
  for (let i=0;i<150;i++) {
    if (await check()) return;
    await new Promise(resolve=>setTimeout(resolve,30));
  }
  throw Error("Timed out: "+check);
}
(async () => {
  await app.whenReady();
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const base = "http://127.0.0.1:"+server.address().port;
  const web = new BrowserWindow({show:false,webPreferences:{sandbox:true,backgroundThrottling:false}});
  const js = source=>web.webContents.executeJavaScript(source);
  await web.loadURL(base);
  const personal = new BrowserWindow({show:false,webPreferences:{sandbox:true,preload:path.join(__dirname,"../electron/preload.js")}});
  const local = base.replace("127.0.0.1","localhost");
  registerCloud(personal.webContents,local);
  await personal.loadURL(local);
  await personal.webContents.executeJavaScript("window.desktopBridge.openCloud("+JSON.stringify(base)+")");
  const cloud = BrowserWindow.getAllWindows().find(x=>x.origin===base);
  const run = source=>cloud.webContents.executeJavaScript(source);
  await until(()=>run("!document.querySelector('[data-wallet-buy]').hidden"));
  await run("document.querySelector('[data-wallet-open]').click();document.querySelector('[data-wallet-buy]').click()");
  await until(()=>opened===link);
  assert.equal(cloud.webContents.getURL(),base+"/");
  assert.equal(paid,false);
  await web.loadURL(base+"/paypal/return?order=one");
  await until(()=>js("document.querySelector('[data-payment-result]').textContent==='已到账'"));
  await run("document.querySelector('[data-wallet-refresh]').click()");
  await until(()=>run("document.querySelector('[data-wallet-balance]').textContent.includes('300 积分')"));
  console.log("PASS: desktop checkout opens browser, web confirmation updates desktop balance");
  server.close(); app.exit(0);
})().catch(error=>{console.error(error);app.exit(1);});
