import { createDecipheriv } from "node:crypto";
import { halalasToSar, sarToHalalas } from "./money.js";
import {
  ProviderError, WebhookAuthError,
  type CheckoutRequest, type CheckoutSession, type PaymentEvent, type PaymentProvider, type PaymentStatus,
} from "./provider.js";

/**
 * HyperPay adapter (OPPWA COPYandPAY). Checkout is prepared server-to-server; the shopper pays in
 * HyperPay's widget (an iframe, so card data never reaches us). Webhooks are AES-256-GCM encrypted
 * with the 64-hex-character webhook secret; IV and tag come hex-encoded in X-Initialization-Vector /
 * X-Authentication-Tag and the body is hex. A valid GCM tag is the authentication.
 * HyperPay issues mada its own entity id. With `madaEntityId` set, a second checkout is prepared on
 * that entity and the payment page lets the shopper choose mada or card / Apple Pay; whichever is
 * paid first reports through the same webhook (same merchant webhook key).
 * محوّل هايبر باي: الويب هوك مشفّر AES-256-GCM ويُعدّ فك التشفير الناجح إثباتاً للمصدر.
 */
type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Result-code families from the OPPWA docs. / عائلات رموز النتيجة. */
export function hyperpayStatus(code: string): PaymentStatus {
  if (/^(000\.000\.|000\.100\.1|000\.[36])/.test(code)) return "PAID";
  if (/^(000\.200|800\.400\.5|100\.400\.500)/.test(code)) return "INITIATED";
  return "FAILED";
}

export interface HyperPayConfig {
  accessToken: string;
  entityId: string;
  /** Brands shown in the widget for this entity, e.g. "VISA MASTER APPLEPAY" or "MADA". */
  brands: string;
  webhookKeyHex: string;
  mode: "test" | "live";
  /** Our page hosting the widget, e.g. https://app.autocomply.sa/pay/hyperpay */
  widgetPageUrl: string;
  /** Separate entity for mada cards (HyperPay issues one per acquirer). / كيان مدى المنفصل. */
  madaEntityId?: string;
}

export function decryptHyperPayWebhook(bodyHex: string, ivHex: string, tagHex: string, keyHex: string): string {
  const hex = /^[0-9a-f]+$/i;
  if (!hex.test(bodyHex) || !hex.test(ivHex) || !hex.test(tagHex) || !/^[0-9a-f]{64}$/i.test(keyHex)) throw new WebhookAuthError();
  try {
    const d = createDecipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), Buffer.from(ivHex, "hex"));
    d.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([d.update(Buffer.from(bodyHex, "hex")), d.final()]).toString("utf8");
  } catch {
    throw new WebhookAuthError();
  }
}

export class HyperPayProvider implements PaymentProvider {
  readonly name = "hyperpay";

  constructor(private readonly cfg: HyperPayConfig, private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike) {
    if (!cfg.accessToken || !cfg.entityId) throw new Error("HyperPay access token and entity id are required");
    if (!/^[0-9a-f]{64}$/i.test(cfg.webhookKeyHex)) throw new Error("HyperPay webhook key must be 64 hex characters");
  }

  private get base() {
    return this.cfg.mode === "live" ? "https://eu-prod.oppwa.com" : "https://eu-test.oppwa.com";
  }

  async createCheckout(req: CheckoutRequest): Promise<CheckoutSession> {
    if (!Number.isSafeInteger(req.amount) || req.amount < 100) throw new RangeError("amount must be >= 100 halalas");
    const [cardId, madaId] = await Promise.all([
      this.prepare(this.cfg.entityId, req),
      this.cfg.madaEntityId ? this.prepare(this.cfg.madaEntityId, req) : Promise.resolve(null),
    ]);
    const page = new URL(this.cfg.widgetPageUrl);
    page.searchParams.set("checkoutId", cardId);
    page.searchParams.set("mode", this.cfg.mode);
    page.searchParams.set("brands", this.cfg.brands);
    if (madaId) page.searchParams.set("madaCheckoutId", madaId);
    page.searchParams.set("return", req.callbackUrl);
    return { providerId: cardId, url: page.toString(), status: "INITIATED" };
  }

  /** Prepare one COPYandPAY checkout on an entity; returns its id. / تجهيز عملية دفع على كيان. */
  private async prepare(entityId: string, req: CheckoutRequest): Promise<string> {
    const form = new URLSearchParams({
      entityId,
      amount: halalasToSar(req.amount),
      currency: req.currency,
      paymentType: "DB",
      merchantTransactionId: req.reference,
      "customParameters[description]": req.description.slice(0, 120),
    });
    const res = await this.fetchImpl(`${this.base}/v1/checkouts`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.accessToken}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const data = await res.json().catch(() => null);
    const code = isObj(data) && isObj(data.result) ? String(data.result.code ?? "") : "";
    if (res.status >= 300 || !isObj(data) || typeof data.id !== "string" || !/^000\.200\.100/.test(code)) {
      throw new ProviderError(res.status, "HyperPay checkout preparation failed");
    }
    return data.id;
  }

  parseWebhook(rawBody: string, headers: Readonly<Record<string, string | undefined>>): PaymentEvent {
    const iv = headers["x-initialization-vector"] ?? headers["X-Initialization-Vector"];
    const tag = headers["x-authentication-tag"] ?? headers["X-Authentication-Tag"];
    if (!iv || !tag) throw new WebhookAuthError();
    let raw = rawBody.trim();
    // Some HyperPay setups wrap the hex in JSON: {"encryptedBody": "..."}.
    if (raw.startsWith("{")) {
      try {
        const w: unknown = JSON.parse(raw);
        raw = isObj(w) && typeof w.encryptedBody === "string" ? w.encryptedBody : "";
      } catch {
        throw new WebhookAuthError();
      }
    }
    const plain = decryptHyperPayWebhook(raw, iv, tag, this.cfg.webhookKeyHex);
    let body: unknown;
    try {
      body = JSON.parse(plain);
    } catch {
      throw new ProviderError(400, "Malformed webhook");
    }
    const p = isObj(body) && isObj(body.payload) ? body.payload : null;
    if (!isObj(body) || body.type !== "PAYMENT" || !p) {
      // Registrations, schedules, risk events: authenticated but not payments.
      return { providerPaymentId: isObj(p) && typeof p.id === "string" ? p.id : "n/a", status: "INITIATED", amount: 0, reference: null, occurredAt: new Date(), method: null };
    }
    const amount = sarToHalalas(p.amount);
    if (typeof p.id !== "string" || amount === null) throw new ProviderError(400, "Malformed webhook");
    const result = isObj(p.result) ? p.result : {};
    const ts = typeof p.timestamp === "string" ? new Date(p.timestamp.replace(" ", "T").replace(/\+0000$/, "Z")) : new Date();
    return {
      providerPaymentId: p.id,
      status: p.paymentType === "RF" ? "REFUNDED" : hyperpayStatus(String(result.code ?? "")),
      amount,
      reference: typeof p.merchantTransactionId === "string" ? p.merchantTransactionId : null,
      occurredAt: Number.isNaN(ts.getTime()) ? new Date() : ts,
      method: typeof p.paymentBrand === "string" ? p.paymentBrand.toLowerCase() : null,
    };
  }
}
