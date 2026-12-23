/**
 * Payment-provider abstraction so Moyasar / HyperPay / Tap can be swapped per tenant.
 * واجهة موحّدة لمزوّدي الدفع.
 */
export type PaymentStatus = "INITIATED" | "PAID" | "FAILED" | "REFUNDED" | "VOIDED";

export interface CheckoutRequest {
  /** Amount in halalas incl. VAT. / المبلغ بالهللة شامل الضريبة. */
  readonly amount: number;
  readonly currency: "SAR";
  readonly description: string;
  /** Our internal invoice id, echoed back in webhooks for reconciliation. */
  readonly reference: string;
  readonly callbackUrl: string;
}

export interface CheckoutSession {
  readonly providerId: string;
  readonly url: string;
  readonly status: PaymentStatus;
}

export interface PaymentEvent {
  readonly providerPaymentId: string;
  readonly status: PaymentStatus;
  readonly amount: number;
  readonly reference: string | null;
  readonly occurredAt: Date;
  readonly method: string | null;
}

export interface PaymentProvider {
  readonly name: string;
  createCheckout(req: CheckoutRequest): Promise<CheckoutSession>;
  /** Parse + authenticate a webhook. Must throw WebhookAuthError on bad signature. */
  parseWebhook(rawBody: string, headers: Readonly<Record<string, string | undefined>>): PaymentEvent;
}

export class WebhookAuthError extends Error {
  constructor() {
    super("Webhook authentication failed");
    this.name = "WebhookAuthError";
  }
}

export class ProviderError extends Error {
  constructor(public readonly httpStatus: number, message: string) {
    super(message);
    this.name = "ProviderError";
  }
}
