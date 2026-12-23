import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { halalasToSar, HyperPayProvider, hyperpayStatus, sarToHalalas, TapProvider, tapHashInput, WebhookAuthError } from "../src/index.js";

type Call = { url: string; init: { method: string; headers: Record<string, string>; body?: string } };
const fakeFetch = (status: number, json: unknown, calls: Call[]) => async (url: string, init: Call["init"]) => {
  calls.push({ url, init });
  return { status, json: async () => json };
};

describe("money helpers", () => {
  it("converts halalas to SAR strings and back", () => {
    expect(halalasToSar(11500)).toBe("115.00");
    expect(halalasToSar(105)).toBe("1.05");
    expect(sarToHalalas("115.5")).toBe(11550);
    expect(sarToHalalas(1.0)).toBe(100);
    expect(sarToHalalas("1.005")).toBeNull();
    expect(sarToHalalas("-1")).toBeNull();
  });
});

describe("Tap", () => {
  const SK = "tap-test-secret-not-a-real-key";
  const charge = {
    id: "chg_TS05A4120230736x9K22710693", status: "CAPTURED", amount: 1.0, currency: "SAR",
    reference: { gateway: "mada_pg70983e7a", payment: "4327230736106619650" },
    transaction: { created: "1698392202943" }, metadata: { udf1: "inv:t:i" }, source: { payment_method: "MADA" },
  };

  it("builds the documented hash input with 2-decimal SAR amounts", () => {
    expect(tapHashInput(charge)).toBe("x_idchg_TS05A4120230736x9K22710693x_amount1.00x_currencySARx_gateway_referencemada_pg70983e7a"
      + "x_payment_reference4327230736106619650x_statusCAPTUREDx_created1698392202943");
  });

  it("creates a hosted charge and verifies webhooks", async () => {
    const calls: Call[] = [];
    const tap = new TapProvider(SK, "https://api.example.sa/v1/webhooks/payments/tap",
      fakeFetch(200, { id: "chg_1", status: "INITIATED", transaction: { url: "https://checkout.payments.tap.company/x" } }, calls));
    const s = await tap.createCheckout({ amount: 11500, currency: "SAR", description: "d", reference: "inv:a:b", callbackUrl: "https://app/x" });
    expect(s).toEqual({ providerId: "chg_1", url: "https://checkout.payments.tap.company/x", status: "INITIATED" });
    const sent = JSON.parse(calls[0]!.init.body!);
    expect(sent).toMatchObject({ amount: 115, source: { id: "src_all" }, metadata: { udf1: "inv:a:b" }, redirect: { url: "https://app/x" } });
    expect(calls[0]!.init.headers.Authorization).toBe(`Bearer ${SK}`);

    const raw = JSON.stringify(charge);
    const sig = createHmac("sha256", SK).update(tapHashInput(charge)).digest("hex");
    expect(tap.parseWebhook(raw, { hashstring: sig })).toMatchObject({ providerPaymentId: charge.id, status: "PAID", amount: 100, reference: "inv:t:i", method: "mada" });
    expect(() => tap.parseWebhook(raw, { hashstring: "0".repeat(64) })).toThrow(WebhookAuthError);
    expect(() => tap.parseWebhook(JSON.stringify({ ...charge, amount: 1000 }), { hashstring: sig })).toThrow(WebhookAuthError); // tampered amount
    expect(() => tap.parseWebhook(raw, {})).toThrow(WebhookAuthError);
  });
});

describe("HyperPay", () => {
  const key = randomBytes(32).toString("hex");
  const cfg = { accessToken: "tok", entityId: "ent", brands: "VISA MASTER APPLEPAY", webhookKeyHex: key, mode: "test" as const, widgetPageUrl: "https://app.example.sa/pay/hyperpay" };
  const encrypt = (plain: string, k = key) => {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", Buffer.from(k, "hex"), iv);
    const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
    return { body: body.toString("hex"), headers: { "x-initialization-vector": iv.toString("hex"), "x-authentication-tag": c.getAuthTag().toString("hex") } };
  };

  it("maps result codes", () => {
    expect(hyperpayStatus("000.000.000")).toBe("PAID");
    expect(hyperpayStatus("000.100.110")).toBe("PAID");
    expect(hyperpayStatus("000.200.000")).toBe("INITIATED");
    expect(hyperpayStatus("800.100.151")).toBe("FAILED");
  });

  it("prepares a checkout and points to our widget page", async () => {
    const calls: Call[] = [];
    const hp = new HyperPayProvider(cfg, fakeFetch(200, { id: "8ac7a4", result: { code: "000.200.100" } }, calls));
    const s = await hp.createCheckout({ amount: 11500, currency: "SAR", description: "d", reference: "sub:t:BASIC", callbackUrl: "https://app/billing" });
    const body = new URLSearchParams(calls[0]!.init.body!);
    expect(calls[0]!.url).toBe("https://eu-test.oppwa.com/v1/checkouts");
    expect(Object.fromEntries(body)).toMatchObject({ entityId: "ent", amount: "115.00", currency: "SAR", paymentType: "DB", merchantTransactionId: "sub:t:BASIC" });
    const u = new URL(s.url);
    expect(u.searchParams.get("checkoutId")).toBe("8ac7a4");
    expect(u.searchParams.get("return")).toBe("https://app/billing");
    await expect(new HyperPayProvider(cfg, fakeFetch(200, { id: "x", result: { code: "200.300.404" } }, [])).createCheckout({ amount: 500, currency: "SAR", description: "d", reference: "r", callbackUrl: "c" })).rejects.toThrow();
  });

  it("prepares a second checkout on the mada entity when configured", async () => {
    const calls: Call[] = [];
    let n = 0;
    const fetchImpl = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
      calls.push({ url, init });
      n += 1;
      const id = n === 1 ? "card0001" : "mada0002";
      return { status: 200, json: async () => ({ id, result: { code: "000.200.100" } }) };
    };
    const hp = new HyperPayProvider({ ...cfg, madaEntityId: "ent-mada" }, fetchImpl);
    const s = await hp.createCheckout({ amount: 11500, currency: "SAR", description: "d", reference: "inv:t:i", callbackUrl: "https://app/pay" });
    expect(calls.map((c) => new URLSearchParams(c.init.body!).get("entityId")).sort()).toEqual(["ent", "ent-mada"]);
    const u = new URL(s.url);
    const ids = [u.searchParams.get("checkoutId"), u.searchParams.get("madaCheckoutId")];
    expect(ids.sort()).toEqual(["card0001", "mada0002"]);
    expect(s.providerId).toBe(u.searchParams.get("checkoutId"));
    // Without a mada entity: one call, no mada id. / بدون كيان مدى: طلب واحد.
    const one: Call[] = [];
    const plain = await new HyperPayProvider(cfg, fakeFetch(200, { id: "card0003", result: { code: "000.200.100" } }, one)).createCheckout({ amount: 500, currency: "SAR", description: "d", reference: "r", callbackUrl: "c" });
    expect(one).toHaveLength(1);
    expect(new URL(plain.url).searchParams.has("madaCheckoutId")).toBe(false);
  });

  it("decrypts and authenticates webhooks", () => {
    const hp = new HyperPayProvider(cfg);
    const payload = JSON.stringify({ type: "PAYMENT", payload: { id: "8ac7", paymentType: "DB", paymentBrand: "MADA", amount: "115.00", currency: "SAR", merchantTransactionId: "inv:t:i", result: { code: "000.000.000" }, timestamp: "2026-12-23 10:00:00+0000" } });
    const e = encrypt(payload);
    expect(hp.parseWebhook(e.body, e.headers)).toMatchObject({ providerPaymentId: "8ac7", status: "PAID", amount: 11500, reference: "inv:t:i", method: "mada" });
    expect(hp.parseWebhook(JSON.stringify({ encryptedBody: e.body }), e.headers).amount).toBe(11500);
    const wrongKey = encrypt(payload, randomBytes(32).toString("hex"));
    expect(() => hp.parseWebhook(wrongKey.body, wrongKey.headers)).toThrow(WebhookAuthError);
    const tampered = e.body.slice(0, -2) + (e.body.endsWith("00") ? "01" : "00");
    expect(() => hp.parseWebhook(tampered, e.headers)).toThrow(WebhookAuthError);
    expect(() => hp.parseWebhook(e.body, {})).toThrow(WebhookAuthError);
  });
});
