import { PLAN_IDS, type PlanId } from "@autocomply/auth";
import { WebhookAuthError, type CheckoutRequest, type CheckoutSession, type PaymentEvent, type PaymentProvider } from "@autocomply/payments";
import type { Store, SubscriptionRecord } from "../store/types.js";
import { DomainError } from "./invoicing.js";

/**
 * On-premise / contract licensing. The customer pays under a contract, not through a gateway:
 * every tenant on this deployment gets the licensed plan until the licence date, and payment
 * checkout is switched off.
 * الترخيص للتشغيل الداخلي: كل المنشآت على هذا النشر تحصل على الخطة المرخصة حتى تاريخ الترخيص،
 * ويُعطَّل الدفع الإلكتروني.
 */
export interface License { planId: PlanId; until: Date }

export function parseLicense(plan: string | undefined, until: string | undefined): License | null {
  if (!plan && !until) return null;
  if (!plan || !(PLAN_IDS as readonly string[]).includes(plan)) throw new Error(`LICENSE_PLAN must be one of ${PLAN_IDS.join(", ")}`);
  if (!until || !/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error("LICENSE_UNTIL must be YYYY-MM-DD");
  // Valid through the end of that day in Riyadh (UTC+3). / حتى نهاية اليوم بتوقيت الرياض.
  const end = new Date(`${until}T23:59:59.999+03:00`);
  if (Number.isNaN(end.getTime())) throw new Error("LICENSE_UNTIL is not a date");
  return { planId: plan as PlanId, until: end };
}

/**
 * The store with `getSubscription` answered from the licence for every tenant. Everything that
 * checks plans and entitlements keeps working unchanged. Once the licence date passes, the
 * subscription reads as expired and issuance stops, like an unpaid SaaS subscription.
 * المخزن مع اشتراك ثابت من الترخيص لكل المنشآت؛ بعد انتهاء الترخيص يتوقف الإصدار.
 */
export function withLicense<T extends Store>(store: T, license: License): T {
  const sub: SubscriptionRecord = { planId: license.planId, status: "ACTIVE", currentPeriodEnd: license.until };
  return new Proxy(store, {
    get(target, prop, receiver) {
      if (prop === "getSubscription") return async () => ({ ...sub });
      if (prop === "updateSubscription") return async () => undefined;
      const v: unknown = Reflect.get(target, prop, receiver);
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

/** Payment gateway placeholder when payments are off (PAYMENT_PROVIDER=none). / الدفع معطّل. */
export class DisabledPayments implements PaymentProvider {
  readonly name = "none";
  async createCheckout(_req: CheckoutRequest): Promise<CheckoutSession> {
    throw new DomainError("PAYMENTS_DISABLED", 409, "Online payments are not enabled on this deployment");
  }
  parseWebhook(_raw: string, _headers: Readonly<Record<string, string | undefined>>): PaymentEvent {
    throw new WebhookAuthError();
  }
}
