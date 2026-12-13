import { describe, expect, it, vi } from "vitest";
import { MoyasarProvider, WebhookAuthError, platformFee, reconcile } from "../src/index.js";

describe("MoyasarProvider", () => {
  const fetchMock = vi.fn().mockResolvedValue({ status: 201, json: async () => ({ id: "inv_1", url: "https://checkout.moyasar.com/inv_1", status: "initiated" }) });
  const p = new MoyasarProvider("sk_test_x", "whsec", fetchMock);

  it("creates hosted checkout with basic auth and reference metadata", async () => {
    const s = await p.createCheckout({ amount: 34385, currency: "SAR", description: "Basic plan", reference: "inv-123", callbackUrl: "https://app/cb" });
    expect(s).toEqual({ providerId: "inv_1", url: "https://checkout.moyasar.com/inv_1", status: "INITIATED" });
    const [, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string>; body: string }];
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from("sk_test_x:").toString("base64")}`);
    expect(JSON.parse(init.body).metadata.reference).toBe("inv-123");
  });

  it("rejects tiny amounts", async () => {
    await expect(p.createCheckout({ amount: 50, currency: "SAR", description: "x", reference: "r", callbackUrl: "u" })).rejects.toThrow();
  });

  it("authenticates webhooks by secret token", () => {
    const body = JSON.stringify({ secret_token: "whsec", created_at: "2026-12-01T10:00:00Z", data: { id: "pay_1", amount: 34385, status: "paid", metadata: { reference: "inv-123" }, source: { type: "creditcard" } } });
    expect(p.parseWebhook(body)).toMatchObject({ providerPaymentId: "pay_1", status: "PAID", reference: "inv-123", method: "creditcard" });
    expect(() => p.parseWebhook(body.replace("whsec", "wrong"))).toThrow(WebhookAuthError);
    expect(() => p.parseWebhook("not json")).toThrow(WebhookAuthError);
  });
});

describe("reconcile", () => {
  const d = new Date("2026-12-01");
  const invoices = [
    { id: "i1", number: "INV-0001", customerId: "c1", outstanding: 1000, issuedAt: d },
    { id: "i2", number: "INV-0002", customerId: "c2", outstanding: 2500, issuedAt: d },
    { id: "i3", number: "INV-0003", customerId: "c3", outstanding: 2500, issuedAt: d },
    { id: "i4", number: "INV-00010", customerId: "c4", outstanding: 700, issuedAt: d },
  ];
  it("matches by reference, invoice number and unique amount", () => {
    const r = reconcile(invoices, [
      { id: "t1", amount: 1000, reference: "i1", receivedAt: d },
      { id: "t2", amount: 2000, reference: null, narrative: "TRF REF inv-0002 ACME", receivedAt: d },
      { id: "t3", amount: 2500, reference: null, customerId: "c3", receivedAt: d },
      { id: "t4", amount: 999, reference: null, receivedAt: d },
    ]);
    expect(r.matches.map((m) => [m.transactionId, m.invoiceId, m.kind, m.result])).toEqual([
      ["t1", "i1", "REFERENCE", "PAID"],
      ["t2", "i2", "INVOICE_NUMBER", "PARTIAL"],
      ["t3", "i3", "AMOUNT_CUSTOMER", "PAID"],
    ]);
    expect(r.unmatched).toEqual(["t4"]);
  });
  it("does not confuse INV-0001 with INV-00010 and refuses ambiguous amounts", () => {
    const r = reconcile(invoices, [
      { id: "t5", amount: 700, reference: null, narrative: "payment INV-00010", receivedAt: d },
      { id: "t6", amount: 2500, reference: null, receivedAt: d },
    ]);
    expect(r.matches[0]).toMatchObject({ invoiceId: "i4", kind: "INVOICE_NUMBER" });
    expect(r.unmatched).toEqual(["t6"]);
  });
  it("computes the 0.5% platform fee", () => {
    expect(platformFee(100_000)).toBe(500);
  });
});
