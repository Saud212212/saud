import { timingSafeEqual } from "node:crypto";
import {
  ProviderError, WebhookAuthError,
  type CheckoutRequest, type CheckoutSession, type PaymentEvent, type PaymentProvider, type PaymentStatus,
} from "./provider.js";

/**
 * Moyasar adapter (mada, Visa/Mastercard, Apple Pay, STC Pay). Uses hosted invoices so card data
 * never touches our servers (keeps us at PCI-DSS SAQ-A scope).
 * محوّل ميسّر: صفحة دفع مستضافة حتى لا تمر بيانات البطاقات عبر خوادمنا.
 */
type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{
  status: number;
  json(): Promise<unknown>;
}>;

const STATUS: Record<string, PaymentStatus> = {
  initiated: "INITIATED", paid: "PAID", failed: "FAILED", refunded: "REFUNDED", voided: "VOIDED",
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export class MoyasarProvider implements PaymentProvider {
  readonly name = "moyasar";
  private readonly base = "https://api.moyasar.com/v1";

  constructor(
    private readonly secretKey: string,
    /** Shared secret configured on the Moyasar webhook. / السر المشترك للويب هوك. */
    private readonly webhookSecret: string,
    private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike,
  ) {
    if (!secretKey || !webhookSecret) throw new Error("Moyasar keys are required");
  }

  async createCheckout(req: CheckoutRequest): Promise<CheckoutSession> {
    if (!Number.isSafeInteger(req.amount) || req.amount < 100) throw new RangeError("amount must be >= 100 halalas");
    const res = await this.fetchImpl(`${this.base}/invoices`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.secretKey}:`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: req.amount,
        currency: req.currency,
        description: req.description.slice(0, 255),
        callback_url: req.callbackUrl,
        metadata: { reference: req.reference },
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.status >= 300 || !isObj(data) || typeof data.id !== "string" || typeof data.url !== "string") {
      throw new ProviderError(res.status, "Moyasar invoice creation failed");
    }
    return { providerId: data.id, url: data.url, status: STATUS[String(data.status)] ?? "INITIATED" };
  }

  parseWebhook(rawBody: string): PaymentEvent {
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new WebhookAuthError();
    }
    if (!isObj(body) || typeof body.secret_token !== "string" || !safeEqual(body.secret_token, this.webhookSecret)) {
      throw new WebhookAuthError();
    }
    const data = body.data;
    if (!isObj(data) || typeof data.id !== "string" || typeof data.amount !== "number") throw new ProviderError(400, "Malformed webhook");
    const metadata = isObj(data.metadata) ? data.metadata : {};
    const source = isObj(data.source) ? data.source : {};
    return {
      providerPaymentId: data.id,
      status: STATUS[String(data.status)] ?? "INITIATED",
      amount: data.amount,
      reference: typeof metadata.reference === "string" ? metadata.reference : null,
      occurredAt: new Date(typeof body.created_at === "string" ? body.created_at : Date.now()),
      method: typeof source.type === "string" ? source.type : null,
    };
  }
}
