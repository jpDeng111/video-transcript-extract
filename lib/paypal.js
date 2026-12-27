"use strict";

const PACK = Object.freeze({ code: "starter", price: "4.99", currency: "USD", seconds: 18000 });
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const identifier = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
const correctAmount = amount => amount?.currency_code === PACK.currency && amount.value === PACK.price;

function paypalConfig(env, publicUrl) {
  const mode = env.PAYPAL_MODE || "off";
  if (mode === "off") return null;
  if (!["sandbox", "live"].includes(mode) || publicUrl?.protocol !== "https:") {
    throw new Error("启用 PayPal 需要设置 PAYPAL_MODE=sandbox 或 live 和 HTTPS PUBLIC_URL。");
  }
  const prefix = "PAYPAL_" + mode.toUpperCase() + "_";
  const required = name => {
    const value = env[prefix + name]?.trim();
    if (!value) throw new Error("缺少 " + prefix + name);
    return value;
  };
  return { mode, origin: publicUrl.origin, client: required("CLIENT_ID"), secret: required("CLIENT_SECRET"),
    merchant: required("MERCHANT_ID"), webhook: required("WEBHOOK_ID") };
}

class PayPal {
  constructor(config, request = fetch) {
    this.config = config;
    this.request = request;
    this.base = config.mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
  }

  async send(path, options) {
    try {
      const response = await this.request(this.base + path, { ...options, redirect: "error", signal: AbortSignal.timeout(15000) });
      const data = await response.json();
      if (response.ok) return data;
      if (response.status === 404 && path.startsWith("/v2/checkout/orders/")) throw fail(404, "PayPal 订单已过期或不存在。");
    } catch (error) {
      if (error.statusCode === 404) throw error;
    }
    throw fail(502, "暂时无法确认 PayPal 交易，请稍后在原订单中重试。");
  }

  async api(path, body, requestId) {
    if (!this.token || this.until < Date.now()) {
      const auth = Buffer.from(this.config.client + ":" + this.config.secret).toString("base64");
      const result = await this.send("/v1/oauth2/token", { method: "POST", body: "grant_type=client_credentials",
        headers: { Authorization: "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded" } });
      if (!result.access_token) throw fail(502, "PayPal 认证失败。");
      this.token = result.access_token;
      this.until = Date.now() + Math.max(0, Number(result.expires_in || 0) - 90) * 1000;
    }
    return this.send(path, { method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + this.token, "Content-Type": "application/json",
        ...(requestId ? { "PayPal-Request-Id": requestId, Prefer: "return=representation" } : {}) },
      body: typeof body === "string" ? body : body ? JSON.stringify(body) : undefined });
  }

  async create(order) {
    const back = this.config.origin + "/paypal/return?order=" + order.id;
    const result = await this.api("/v2/checkout/orders", {
      intent: "CAPTURE", purchase_units: [{ custom_id: order.id, invoice_id: order.id,
        description: "Video transcription - 300 minutes", amount: { currency_code: PACK.currency, value: PACK.price } }],
      payment_source: { paypal: { experience_context: { shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW",
        return_url: back, cancel_url: back + "&cancel=1" } } }
    }, order.id);
    const link = result.links?.find(x => ["payer-action", "approve"].includes(x.rel))?.href;
    const expected = this.config.mode === "live" ? "https://www.paypal.com" : "https://www.sandbox.paypal.com";
    if (!identifier(result.id) || !link || !URL.canParse(link) || new URL(link).origin !== expected) {
      throw fail(502, "PayPal 未返回有效的结账地址。");
    }
    return { remote: result.id, link };
  }

  async confirm(order) {
    const path = "/v2/checkout/orders/" + order.remote;
    const check = result => {
      const unit = result.purchase_units?.[0];
      if (result.id !== order.remote || result.intent !== "CAPTURE" || result.purchase_units?.length !== 1 ||
          unit.custom_id !== order.id || unit.payee?.merchant_id !== this.config.merchant || !correctAmount(unit.amount)) {
        throw fail(409, "订单、收款方或金额不匹配，未发放积分。");
      }
    };
    let result = await this.api(path);
    check(result);
    if (result.status === "APPROVED") {
      await this.api(path + "/capture", {}, order.captureKey);
      result = await this.api(path);
      check(result);
    }
    if (result.status === "VOIDED") return { state: "expired" };
    const captures = result.purchase_units[0].payments?.captures;
    if (!captures?.length) return null;
    const capture = captures[0];
    if (captures.length !== 1 || !identifier(capture.id) || !correctAmount(capture.amount)) {
      throw fail(409, "实际收款与订单不匹配。");
    }
    if (["REFUNDED", "PARTIALLY_REFUNDED"].includes(capture.status)) {
      return { state: capture.status === "REFUNDED" ? "refunded" : "review", capture: capture.id };
    }
    if (["DECLINED", "FAILED", "DENIED"].includes(capture.status)) return { state: "failed" };
    if (result.status !== "COMPLETED" || capture.status !== "COMPLETED") return null;
    return { state: "paid", capture: capture.id };
  }

  async verify(headers, raw) {
    const fields = { webhook_id: this.config.webhook };
    for (const name of ["auth_algo", "cert_url", "transmission_id", "transmission_sig", "transmission_time"]) {
      const value = headers["paypal-" + name.replaceAll("_", "-")];
      if (!value) throw fail(400, "缺少 PayPal 签名。");
      fields[name] = value;
    }
    // Keep the signed JSON bytes intact, including whitespace and number formatting.
    const body = JSON.stringify(fields).slice(0, -1) + ',"webhook_event":' + raw + '}';
    const verification = await this.api("/v1/notifications/verify-webhook-signature", body);
    if (verification.verification_status !== "SUCCESS") throw fail(403, "PayPal 签名无效。");
  }
}

module.exports = { PayPal, paypalConfig, PACK, fail, identifier };
