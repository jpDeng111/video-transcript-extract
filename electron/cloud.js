"use strict";

const { app, BrowserWindow, shell } = require("electron");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

let cloud;

function cloudOrigin(address) {
  const url = new URL(address);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.pathname !== "/" || url.username || url.password || url.search || url.hash) {
    throw new Error("请输入可信的 HTTPS 网站根地址。");
  }
  return url.origin;
}

async function openCloud(origin) {
  if (cloud && !cloud.isDestroyed() && cloud.origin === origin) {
    if (cloud.isMinimized()) cloud.restore();
    cloud.show();
    cloud.focus();
    return;
  }
  const partition = "persist:cloud-" + createHash("sha256").update(origin).digest("hex");
  const win = new BrowserWindow({
    width: 1180, height: 860, minWidth: 840, minHeight: 640, show: false,
    title: "云端工作区 · " + origin, backgroundColor: "#f6f3ee",
    webPreferences: { partition, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.origin = origin;
  const contents = win.webContents;
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  contents.session.setPermissionCheckHandler(() => false);
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.on("page-title-updated", event => event.preventDefault());
  const navigate = (event, address) => {
    const url = new URL(address);
    if (url.origin === origin && url.protocol === new URL(origin).protocol) return;
    event.preventDefault();
    if (url.protocol === "https:" && !url.username && !url.password &&
        ["https://www.paypal.com", "https://www.sandbox.paypal.com"].includes(url.origin)) {
      shell.openExternal(url.href).catch(() => {});
    }
  };
  contents.on("will-navigate", navigate);
  contents.on("will-redirect", navigate);
  try {
    await win.loadURL(origin);
    if (cloud && !cloud.isDestroyed()) cloud.close();
    cloud = win;
    win.show();
  } catch {
    if (!win.isDestroyed()) win.destroy();
    throw new Error("无法连接云端工作区，请检查站点地址和服务状态。");
  }
}

function registerCloud(contents, localOrigin) {
  const file = path.join(app.getPath("userData"), "cloud-origin.txt");
  contents.ipc.handle("app:cloud", async (event, address) => {
    if (event.senderFrame !== contents.mainFrame || new URL(event.senderFrame.url).origin !== localOrigin) {
      throw new Error("请从本机工作区打开。");
    }
    if (address === undefined) {
      try { return cloudOrigin(fs.readFileSync(file, "utf8").trim()); }
      catch { return "http://127.0.0.1:3081"; }
    }
    const origin = cloudOrigin(address);
    if (origin === localOrigin) throw new Error("请输入多用户站点地址。");
    await openCloud(origin);
    fs.writeFileSync(file, origin, { mode: 0o600 });
  });
}

module.exports = { registerCloud, cloudOrigin };
