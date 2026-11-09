"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");
const root = path.resolve(__dirname, "..");
const config = path.join(root, ".env.server");
if (fs.existsSync(config)) {
  for (const [key, value] of Object.entries(parseEnv(fs.readFileSync(config, "utf8")))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
process.env.APP_MODE = "server";
process.env.APP_DATA_DIR ||= path.join(root, "server-data");
process.env.HOST ||= "127.0.0.1";
process.env.PORT ||= "3081";
// This launcher intentionally uses an independent data directory and queue.
const service = require("../server");
service.startServer().catch(error => { console.error(error.message); process.exit(1); });
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => {
  if (stopping) return;
  stopping = true;
  service.stopServer().catch(error => console.error(error.message)).finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 10000).unref();
});
