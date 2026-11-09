"use strict";
const authForm = document.querySelector("[data-auth-form]");
const authMessage = document.querySelector("[data-auth-message]");
const authSubmit = document.querySelector("[data-auth-submit]");
const authToggle = document.querySelector("[data-auth-toggle]");
let registering = false;
let setupRequired = false;
let registrationOpen = false;
function renderAuth() {
  document.querySelector("[data-name-label]").hidden = !registering;
  document.querySelector("[data-setup-label]").hidden = !setupRequired;
  authForm.elements.name.required = registering;
  authForm.elements.setupToken.required = setupRequired;
  authForm.elements.password.minLength = registering ? 10 : 1;
  authForm.elements.password.autocomplete = registering ? "new-password" : "current-password";
  document.querySelector("#auth-title").textContent = setupRequired ? "创建站点管理员" : registering ? "创建你的工作区" : "登录你的工作区";
  document.querySelector("[data-auth-eyebrow]").textContent = setupRequired ? "首次启动" : registering ? "从这里开始" : "欢迎回来";
  document.querySelector("[data-auth-description]").textContent = setupRequired ? "使用服务器初始化码创建所有者账号，然后开放注册。" : registering ? "密码至少 10 个字符。注册后即可提交视频。" : "使用邮箱和密码继续。";
  authSubmit.textContent = setupRequired ? "创建管理员" : registering ? "注册并进入" : "登录";
  authSubmit.disabled = false;
  authToggle.hidden = setupRequired || !registrationOpen;
  authToggle.textContent = registering ? "已有账号？登录" : "没有账号？注册";
}
authToggle.addEventListener("click", () => { registering = !registering; authMessage.textContent = ""; renderAuth(); });
authForm.addEventListener("submit", async event => {
  event.preventDefault();
  authSubmit.disabled = true;
  authMessage.textContent = "正在验证，请稍候…";
  try {
    const response = await fetch(`/api/auth/${registering ? "register" : "login"}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(authForm)))
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "操作失败，请重试。");
    location.replace("/");
  } catch (error) { authMessage.textContent = error.message; authSubmit.disabled = false; }
});
(async () => {
  try {
    const response = await fetch("/api/auth/session");
    if (!response.ok) throw new Error("无法连接服务器，请刷新重试。");
    const data = await response.json();
    if (data.user) return location.replace("/");
    setupRequired = data.setupRequired;
    registrationOpen = data.registrationOpen;
    registering = setupRequired;
    const setupToken = new URLSearchParams(location.hash.slice(1)).get("setup");
    if (setupRequired && setupToken) { authForm.elements.setupToken.value = setupToken; history.replaceState(null, "", "/login"); }
    renderAuth();
  } catch (error) { authMessage.textContent = error.message; authSubmit.textContent = "连接失败，请刷新"; }
})();
