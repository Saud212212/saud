import { createHmac } from "node:crypto";
import { halalasToSar, sarToHalalas } from "./money.js";
import { safeEqual } from "./moyasar.js";
import {
  ProviderError, WebhookAuthError,
  type CheckoutRequest, type CheckoutSession, type PaymentEvent, type PaymentProvider, type PaymentStatus,
} from "./provider.js";

/**
 * Tap Payments adapter (mada, Visa/Mastercard, Apple Pay, STC Pay). Charges are created with
 * source "src_all" so the customer pays on Tap's hosted page (SAQ-A). Webhooks are authenticated
 * with the documented `hashstring` header: HMAC-SHA256 (secret key) over
 * x_id…x_amount…x_currency…x_gateway_reference…x_payment_reference…x_status…x_created.
 * محوّل تاب: صفحة دفع مستضافة، والتحقق من الويب هوك بتوقيع hashstring.
 */
type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

const STATUS: Record<string, PaymentStatus> = {
  INITIATED: "INITIATED", IN_PROGRESS: "INITIATED", AUTHORIZED: "INITIATED", CAPTURED: "PAID",
  DECLINED: "FAILED", FAILED: "FAILED", CANCELLED: "FAILED", ABANDONED: "FAILED", RESTRICTED: "FAILED",
  VOID: "VOIDED", TIMEDOUT: "FAILED", UNKNOWN: "FAILED", REFUNDED: "REFUNDED",
};

/** The string Tap signs for a charge webhook. / النص الذي توقّعه تاب. */
export function tapHashInput(charge: Record<string, unknown>): string {
  const reference = isObj(charge.reference) ? charge.reference : {};
  const transaction = isObj(charge.transaction) ? charge.transaction : {};
  const halalas = sarToHalalas(charge.amount);
  const amount = halalas === null ? str(charge.amount) : halalasToSar(halalas); // SAR: always 2 decimals
  return `x_id${str(charge.id)}x_amount${amount}x_currency${str(charge.currency)}x_gateway_reference${str(reference.gateway)}`
    + `x_payment_reference${str(reference.payment)}x_status${str(charge.status)}x_created${str(transaction.created)}`;
}

export class TapProvider implements PaymentProvider {
  readonly name = "tap";
  private readonly base = "https://api.tap.company/v2";

  constructor(
    private readonly secretKey: string,
    /** Where Tap POSTs the webhook (our /v1/webhooks/payments/tap). / عنوان الويب هوك. */
    private readonly webhookUrl: string,
    private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike,
  ) {
    if (!secretKey) throw new Error("Tap secret key is required");
  }

  async createCheckout(req: CheckoutRequest): Promise<CheckoutSession> {
    if (!Number.isSafeInteger(req.amount) || req.amount < 100) throw new RangeError("amount must be >= 100 halalas");
    const res = await this.fetchImpl(`${this.base}/charges/`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.secretKey}`, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        amount: Number(halalasToSar(req.amount)),
        currency: req.currency,
        customer_initiated: true,
        threeDSecure: true,
        save_card: false,
        description: req.description.slice(0, 255),
        metadata: { udf1: req.reference },
        reference: { order: req.reference.slice(0, 64) },
        receipt: { email: false, sms: false },
        source: { id: "src_all" },
        post: { url: this.webhookUrl },
        redirect: { url: req.callbackUrl },
      }),
    });
    const data = await res.json().catch(() => null);
    const transaction = isObj(data) && isObj(data.transaction) ? data.transaction : null;
    if (res.status >= 300 || !isObj(data) || typeof data.id !== "string" || !transaction || typeof transaction.url !== "string") {
      throw new ProviderError(res.status, "Tap charge creation failed");
    }
    return { providerId: data.id, url: transaction.url, status: STATUS[str(data.status)] ?? "INITIATED" };
  }

  parseWebhook(rawBody: string, headers: Readonly<Record<string, string | undefined>>): PaymentEvent {
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new WebhookAuthError();
    }
    const posted = headers.hashstring ?? headers.Hashstring;
    if (!isObj(body) || !posted) throw new WebhookAuthError();
    const expected = createHmac("sha256", this.secretKey).update(tapHashInput(body)).digest("hex");
    if (!safeEqual(expected, posted.toLowerCase())) throw new WebhookAuthError();

    const amount = sarToHalalas(body.amount);
    if (typeof body.id !== "string" || amount === null) throw new ProviderError(400, "Malformed webhook");
    const metadata = isObj(body.metadata) ? body.metadata : {};
    const source = isObj(body.source) ? body.source : {};
    const transaction = isObj(body.transaction) ? body.transaction : {};
    const created = Number(str(transaction.created));
    return {
      providerPaymentId: body.id,
      status: STATUS[str(body.status)] ?? "FAILED",
      amount,
      reference: typeof metadata.udf1 === "string" ? metadata.udf1 : null,
      occurredAt: Number.isFinite(created) && created > 0 ? new Date(created) : new Date(),
      method: typeof source.payment_method === "string" ? source.payment_method.toLowerCase() : null,
    };
  }
}
