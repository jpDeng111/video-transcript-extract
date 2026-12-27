"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

// Leave room for a format suffix and duplicate numbering on UTF-8 volumes.
function safePart(value, maxBytes) {
  const text = value.normalize("NFC").toWellFormed()
    .replace(/[\\/:*?"<>|\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "_")
    .replace(/^[.\s]+/u, "");
  let result = "", bytes = 0;
  for (const char of text) {
    bytes += Buffer.byteLength(char);
    if (bytes > maxBytes) break;
    result += char;
  }
  return result.replace(/[.\s]+$/u, "");
}

async function childDirectory(parent, name) {
  const directory = path.join(parent, name);
  try {
    await fs.mkdir(directory, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  // Never follow an existing shortcut/symlink outside the downloads tree.
  if (!(await fs.lstat(directory)).isDirectory()) throw new Error("下载路径被同名文件或链接占用。");
  return directory;
}

async function exportRoot(downloads, appName) {
  await fs.mkdir(downloads, { recursive: true });
  return childDirectory(downloads, appName);
}

async function saveExport(downloads, appName, { title, filename, data }) {
  const extension = path.extname(filename);
  if (![".txt", ".md", ".pdf", ".svg"].includes(extension) || !(data instanceof ArrayBuffer) || !data.byteLength) {
    throw new Error("无效的下载文件。");
  }
  const root = await exportRoot(downloads, appName);
  const folder = safePart(title, 230).replace(/\.(app|asar|bundle|pkg)$/i, "_$1") || "未命名视频";
  const directory = await childDirectory(root, folder);
  const stem = filename.slice(0, -extension.length);
  const suffix = stem.match(/-(?:reading|transcript|主题阅读版|思维导图|mind-map|[a-z]{2}(?:-[A-Z]{2})?(?:-bilingual)?)$/u)?.[0] || "";
  const base = safePart(stem.slice(0, stem.length - suffix.length), 230 - Buffer.byteLength(suffix)) || "文稿";
  for (let i = 0; ; i++) {
    const name = base + suffix + (i ? ` (${i})` : "") + extension;
    const file = path.join(directory, name);
    let handle;
    try {
      handle = await fs.open(file, "wx", 0o600);
    } catch (error) {
      if (error.code === "EEXIST") continue;
      throw error;
    }
    try {
      await handle.writeFile(new Uint8Array(data));
    } catch (error) {
      await fs.unlink(file).catch(() => {});
      throw error;
    } finally {
      await handle.close();
    }
    return { folder, name };
  }
}

function registerExports(contents, origin, downloads, appName) {
  contents.ipc.handle("app:save-export", async (event, payload) => {
    if (event.senderFrame !== contents.mainFrame || new URL(event.senderFrame.url).origin !== origin) {
      throw new Error("无效的下载来源。");
    }
    return saveExport(downloads, appName, payload);
  });
}

module.exports = { exportRoot, saveExport, registerExports };
