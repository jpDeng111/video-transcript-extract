"use strict";
(async () => {
  const nativeFetch = window.fetch.bind(window);
  const $ = selector => document.querySelector(selector);
  const states = { paid: "已到账", awaiting: "等待确认", refunded: "已退款", reversed: "款项已撤销",
    failed: "支付失败", expired: "已失效", review: "退款待核对，剩余积分已冻结" };
  const capture = id => "/api/billing/orders/" + encodeURIComponent(id) + "/capture";
  const result = $("[data-payment-result]");
  if (result) {
    const params = new URLSearchParams(location.search);
    const id = params.get("order");
    history.replaceState(null, "", location.pathname);
    if (params.has("cancel")) { result.textContent = "已退出本次结账。"; return; }
    if (!id) { result.textContent = "请回到原账号查看订单。"; return; }
    try {
      const response = await nativeFetch(capture(id), { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      result.textContent = response.ok ? states[(await response.json()).state] || "等待确认" :
        "请在发起购买的账号中查询到账状态。";
    } catch { result.textContent = "暂未取得结果，请回到原账号查询。"; }
    return;
  }

  if (window.desktopBridge?.openCloud) {
    const open = $("[data-cloud-open]");
    const dialog = $("[data-cloud-dialog]");
    const form = $("[data-cloud-form]");
    try {
      form.elements.address.value = await window.desktopBridge.openCloud();
      open.hidden = false;
    } catch { /* Unavailable in builds without cloud support. */ }
    open.onclick = () => dialog.showModal();
    $("[data-cloud-close]").onclick = () => dialog.close();
    form.onsubmit = async event => {
      event.preventDefault();
      const button = form.querySelector("[type=submit]");
      const status = form.querySelector("[role=status]");
      button.disabled = true;
      status.textContent = "正在连接…";
      try {
        await window.desktopBridge.openCloud(form.elements.address.value.trim());
        status.textContent = "";
        dialog.close();
      } catch { status.textContent = "连接失败，请检查站点地址，使用 HTTPS 或本机服务地址。"; }
      finally { button.disabled = false; }
    };
  }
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
  const wallet = $("[data-wallet]");
  const openWallet = $("[data-wallet-open]");
  const buy = $("[data-wallet-buy]");
  const feedback = $("[data-wallet-status]");
  const format = seconds => Number((seconds / 60).toFixed(2)) + " 积分";
  const key = "checkout:" + user.id;
  function renderWallet() {
    const info = session.billing;
    if (!info) return;
    const { pack, mode, available, held, orders } = info;
    const active = mode !== "off";
    openWallet.hidden = false;
    openWallet.textContent = active ? (mode === "sandbox" ? "测试 · " : "") + format(available) + " · 充值" : "转写积分";
    $("[data-wallet-mode]").textContent = { sandbox: "PayPal 沙盒 · 测试积分", live: "PayPal · 一次性购买", off: "套餐预览 · 收款未开放" }[mode];
    $("[data-wallet-balance]").textContent = active ?
      "可用 " + format(available) + "（" + Math.floor(available/60) + " 分 " + available%60 + " 秒） · 已预留 " + format(held) :
      "当前按站点每日限额使用，不扣积分。";
    $("[data-wallet-offer]").textContent = pack.seconds / 60 + " 分钟 · " + pack.currency + " " + pack.price;
    buy.hidden = !active;
    buy.textContent = mode === "sandbox" ? "用 PayPal 沙盒测试购买" : "用 PayPal 购买";
    const list = $("[data-wallet-orders]");
    list.replaceChildren();
    for (const order of orders || []) {
      const row = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = new Date(order.createdAt).toLocaleString() + " · " + order.currency + " " + order.price + " · " + states[order.state];
      row.append(label);
      if (order.state === "awaiting") {
        const button = (text, action) => {
          const el = document.createElement("button");
          el.className = "secondary-button";
          el.textContent = text;
          el.onclick = action;
          row.append(el);
        };
        button("查询到账", async () => {
          feedback.textContent = "正在核对…";
          try {
            const data = await post(capture(order.id), {});
            feedback.textContent = states[data.state];
            await refresh();
          } catch (error) { feedback.textContent = error.message; }
        });
        if (order.link) button("继续付款", () => location.assign(order.link));
      }
      list.append(row);
    }
  }
  async function refresh() {
    if (document.hidden) return;
    try {
      const response = await fetch("/api/auth/session");
      const updated = await response.json();
      if (!updated.user) return location.replace("/login");
      if (updated.user.id !== user.id) return location.reload();
      session = updated;
      usageText();
      renderWallet();
    } catch { if (wallet.open) feedback.textContent = "余额刷新失败，请稍后重试。"; }
  }
  openWallet.onclick = () => { feedback.textContent = ""; wallet.showModal(); refresh(); };
  $("[data-wallet-close]").onclick = () => wallet.close();
  $("[data-wallet-refresh]").onclick = refresh;
  buy.onclick = async () => {
    buy.disabled = true;
    feedback.textContent = "正在创建订单…";
    try {
      const requestId = sessionStorage.getItem(key) || crypto.randomUUID();
      sessionStorage.setItem(key, requestId);
      const order = await post("/api/billing/orders", { pack: session.billing.pack.code, requestId });
      sessionStorage.removeItem(key);
      await refresh();
      if (order.state === "awaiting" && order.link) {
        feedback.textContent = "请在 PayPal 完成付款，再回来查询到账。";
        location.assign(order.link);
      } else feedback.textContent = states[order.state] || "请查看订单状态。";
    } catch (error) { feedback.textContent = error.message; }
    finally { buy.disabled = false; }
  };
  renderWallet();
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  setInterval(refresh, 30000);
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
})();
