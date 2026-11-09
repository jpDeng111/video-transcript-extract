"use strict";
(async () => {
  const nativeFetch = window.fetch.bind(window);
  let session;
  try {
    const response = await nativeFetch("/api/auth/session");
    session = await response.json();
  } catch { return; }
  if (!session.serverMode) return;
  if (!session.user) { location.replace("/login"); return; }
  window.fetch = async (...args) => {
    const response = await nativeFetch(...args);
    if (response.status === 401) location.replace("/login");
    return response;
  };
  const accountBar = document.querySelector("[data-account-bar]");
  accountBar.hidden = false;
  const user = session.user;
  document.querySelector("[data-account-name]").textContent = user.name;
  document.querySelector("[data-account-role]").textContent = user.role === "admin" ? "站点管理员" : "私人工作区";
  document.querySelector("[data-check-status]").textContent = "读取已保存进度";
  const pathLabel = document.querySelector(".path-line [data-ui]");
  if (pathLabel) pathLabel.textContent = "已保存文稿：";
  const usageText = () => document.querySelector("[data-account-usage]").textContent = `今日视频 ${session.usage.tasks || 0}/${session.limits.dailyTasks} · AI 请求 ${session.usage.ai || 0}/${session.limits.dailyAi} · UTC 零点重置`;
  usageText();
  document.querySelector("[data-storage-hint]").textContent = "音频和文稿保存在服务器的私人工作区。仅识别声音，不包含画面文字。";
  document.querySelector("[data-queue-description]").textContent = "所有用户共用后台处理队列，按提交顺序处理。关闭网页后任务继续运行；服务器重启后自动恢复。";
  const post = async (endpoint, body) => {
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "操作失败。");
    return data;
  };
  const notice = document.querySelector("[data-account-notice]");
  document.querySelector("[data-logout]").addEventListener("click", async () => {
    try { await post("/api/auth/logout", {}); location.replace("/login"); } catch (error) { notice.textContent = error.message; }
  });
  const dialog = document.querySelector("[data-password-dialog]");
  document.querySelector("[data-password-open]").addEventListener("click", () => dialog.showModal());
  document.querySelector("[data-password-close]").addEventListener("click", () => dialog.close());
  document.querySelector("[data-password-form]").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const feedback = form.querySelector("[role=status]");
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    try { await post("/api/auth/password", Object.fromEntries(new FormData(form))); location.replace("/login"); }
    catch (error) { feedback.textContent = error.message; submit.disabled = false; }
  });
  async function loadAdmin() {
    const response = await fetch("/api/admin/overview");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    document.querySelector("[data-admin-summary]").textContent = `${data.users.length} 位用户 · ${data.queue.running} 个处理中 · ${data.queue.pending} 个等待 · 磁盘可用 ${(data.diskAvailableBytes / 1024 ** 3).toFixed(1)} GB`;
    const unready = [...data.dependencies.filter(item => !item.ok).map(item => item.name), ...(!data.configured.asr ? ["ASR 配置"] : []), ...(!data.configured.chat ? ["问答配置"] : [])];
    document.querySelector("[data-admin-health]").textContent = unready.length ? `请在服务器补充：${unready.join("、")}` : "转写和问答服务已就绪";
    const toggle = document.querySelector("[data-registration-toggle]");
    toggle.textContent = data.registrationOpen ? "暂停新用户注册" : "开放新用户注册";
    toggle.onclick = async () => {
      toggle.disabled = true;
      try { await post("/api/admin/registration", { open: !data.registrationOpen }); await loadAdmin(); }
      catch (error) { notice.textContent = error.message; }
      finally { toggle.disabled = false; }
    };
    const list = document.querySelector("[data-admin-users]");
    list.replaceChildren(...data.users.map(account => {
      const row = document.createElement("li");
      const info = document.createElement("span");
      const title = document.createElement("strong"); title.textContent = account.name;
      const description = document.createElement("small");
      description.textContent = `${account.email} · 今日 ${account.usage.tasks || 0} 个视频 / ${account.usage.ai || 0} 次 AI · 共 ${account.tasks} 个任务${account.disabled ? " · 已停用" : ""}`;
      info.append(title, description); row.append(info);
      if (account.role !== "admin") {
        const button = document.createElement("button"); button.className = "secondary-button";
        button.textContent = account.disabled ? "启用" : "停用";
        button.addEventListener("click", async () => {
          button.disabled = true;
          try { await post(`/api/admin/users/${account.id}`, { disabled: !account.disabled }); await loadAdmin(); }
          catch (error) { notice.textContent = error.message; button.disabled = false; }
        }); row.append(button);
      } else { const badge = document.createElement("small"); badge.textContent = "管理员"; row.append(badge); }
      return row;
    }));
  }
  if (user.role === "admin") {
    document.querySelector("[data-admin-panel]").hidden = false;
    document.querySelector("[data-admin-refresh]").addEventListener("click", () => loadAdmin().catch(error => { notice.textContent = error.message; }));
    await loadAdmin().catch(error => { notice.textContent = error.message; });
  }
  setInterval(async () => {
    if (document.hidden) return;
    try { const response = await fetch("/api/auth/session"); const updated = await response.json(); if (!updated.user) return location.replace("/login"); session = updated; usageText(); } catch {}
  }, 30000);
})();
