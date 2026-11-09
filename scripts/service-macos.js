"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
if (process.platform !== "darwin") throw new Error("此脚本用于 macOS launchd。");
const root = path.resolve(__dirname, "..");
const label = "local.video-script-extract.server";
const destination = path.join(os.homedir(), "Library", "LaunchAgents", `${label}.plist`);
const service = `gui/${process.getuid()}/${label}`;
const command = process.argv[2] || "status";
function run(args, optional = false) {
  const result = spawnSync("/bin/launchctl", args, { encoding: "utf8" });
  if (result.status && !optional) throw new Error(result.stderr || result.stdout || "launchctl 执行失败。");
  return result;
}
const xml = value => String(value).replace(/[<>&"']/g, char => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[char]);
async function main() {
if (command === "install" || command === "prepare") {
  fs.mkdirSync(path.join(root, "server-data", "logs"), { recursive: true, mode: 0o700 });
  const config = path.join(root, ".env.server");
  if (!fs.existsSync(config)) fs.copyFileSync(path.join(root, ".env.server.example"), config);
  fs.chmodSync(config, 0o600);
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>/usr/bin/caffeinate</string><string>-i</string><string>${xml(process.execPath)}</string><string>${xml(path.join(root, "scripts/server-host.js"))}</string></array>
<key>WorkingDirectory</key><string>${xml(root)}</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml([path.dirname(process.execPath), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":"))}</string></dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
<key>Umask</key><integer>63</integer>
<key>StandardOutPath</key><string>${xml(path.join(root, "server-data/logs/server.log"))}</string>
<key>StandardErrorPath</key><string>${xml(path.join(root, "server-data/logs/server-error.log"))}</string>
</dict></plist>\n`;
  const preview = path.join(root, "deploy", `${label}.plist`);
  fs.writeFileSync(preview, plist);
  if (command === "prepare") { console.log(`配置已生成：${preview}`); process.exit(0); }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const loaded = run(["print", service], true).status === 0;
  const unchanged = fs.existsSync(destination) && fs.readFileSync(destination, "utf8") === plist;
  if (loaded && unchanged) {
    // A normal code/config update only needs a restart. Avoid racing bootout
    // against bootstrap while launchd is still removing the old registration.
    run(["kickstart", "-k", service]);
  } else {
    if (loaded) run(["bootout", service]);
    fs.writeFileSync(destination, plist, { mode: 0o600 });
    let result;
    for (let attempt = 0; attempt < 4; attempt++) {
      result = run(["bootstrap", `gui/${process.getuid()}`, destination], true);
      if (result.status === 0) break;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
    }
    if (result.status) throw new Error(result.stderr || "无法注册后台服务，请检查 launchd 状态。");
  }
  console.log("后台服务已安装，将随当前用户登录启动，异常退出自动恢复。关闭网页后继续处理。");
  console.log(`配置：${config}\n日志：${path.join(root, "server-data/logs")}`);
} else if (command === "stop") {
  run(["bootout", service], true);
  console.log("后台服务已停止。使用 npm run service:install 重新启动。");
} else if (command === "uninstall") {
  run(["bootout", service], true);
  fs.rmSync(destination, { force: true });
  console.log("已卸载自启动服务，账号与文稿数据保留。");
} else if (command === "status") {
  const result = run(["print", service], true);
  if (result.status) { console.log("后台服务未运行。"); process.exitCode = 1; }
  else console.log(result.stdout.split("\n").filter(line => /state =|pid =|last exit code/.test(line)).join("\n"));
} else throw new Error("用法：node scripts/service-macos.js install|prepare|status|stop|uninstall");

}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
