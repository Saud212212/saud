/**
 * Subscription plans and entitlements (from the AutoComply pricing model).
 * خطط الاشتراك والمزايا المتاحة لكل خطة.
 */
export const PLAN_IDS = ["BASIC", "PROFESSIONAL", "ENTERPRISE"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export type Feature = "einvoicing" | "vat" | "gosi" | "nitaqat" | "wps" | "licensing" | "open_banking" | "ai_assistant" | "api_access" | "erp_integration" | "custom_reports";

export interface Plan {
  readonly id: PlanId;
  readonly nameAr: string;
  readonly nameEn: string;
  /** Monthly price in halalas, excluding VAT. / السعر الشهري بالهللة بدون ضريبة. */
  readonly monthlyPrice: number;
  /** null = unlimited. / null = غير محدود. */
  readonly maxEmployees: number | null;
  readonly maxInvoicesPerMonth: number | null;
  readonly features: ReadonlySet<Feature>;
}

export const PLANS: Record<PlanId, Plan> = {
  BASIC: {
    id: "BASIC", nameAr: "أساسي", nameEn: "Basic", monthlyPrice: 299_00, maxEmployees: 10, maxInvoicesPerMonth: 100,
    features: new Set<Feature>(["einvoicing", "vat", "licensing"]),
  },
  PROFESSIONAL: {
    id: "PROFESSIONAL", nameAr: "محترف", nameEn: "Professional", monthlyPrice: 999_00, maxEmployees: 100, maxInvoicesPerMonth: 1000,
    features: new Set<Feature>(["einvoicing", "vat", "licensing", "gosi", "nitaqat", "wps", "open_banking", "ai_assistant"]),
  },
  ENTERPRISE: {
    id: "ENTERPRISE", nameAr: "مؤسسي", nameEn: "Enterprise", monthlyPrice: 4_999_00, maxEmployees: null, maxInvoicesPerMonth: null,
    features: new Set<Feature>(["einvoicing", "vat", "licensing", "gosi", "nitaqat", "wps", "open_banking", "ai_assistant", "api_access", "erp_integration", "custom_reports"]),
  },
};

export type SubscriptionStatus = "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED";

export interface SubscriptionSnapshot {
  readonly planId: PlanId;
  readonly status: SubscriptionStatus;
  readonly currentPeriodEnd: Date;
}

/** Grace period after a failed renewal before access is cut. / مهلة السداد بعد فشل التجديد. */
export const PAST_DUE_GRACE_DAYS = 7;

/** Is the subscription currently usable? / هل الاشتراك فعّال؟ */
export function isSubscriptionActive(s: SubscriptionSnapshot, now: Date): boolean {
  if (s.status === "CANCELED") return now <= s.currentPeriodEnd;
  if (s.status === "PAST_DUE") return now.getTime() <= s.currentPeriodEnd.getTime() + PAST_DUE_GRACE_DAYS * 86_400_000;
  return now <= s.currentPeriodEnd;
}

export type EntitlementCheck = { ok: true } | { ok: false; reason: "inactive" | "feature" | "invoice_quota" | "employee_quota" };

/**
 * Check a feature/quota against the tenant's plan.
 * التحقق من أحقية المنشأة في ميزة أو حصة.
 */
export function checkEntitlement(
  s: SubscriptionSnapshot,
  now: Date,
  req: { feature?: Feature; invoicesThisMonth?: number; employees?: number },
): EntitlementCheck {
  if (!isSubscriptionActive(s, now)) return { ok: false, reason: "inactive" };
  const plan = PLANS[s.planId];
  if (req.feature && !plan.features.has(req.feature)) return { ok: false, reason: "feature" };
  if (req.invoicesThisMonth !== undefined && plan.maxInvoicesPerMonth !== null && req.invoicesThisMonth >= plan.maxInvoicesPerMonth) {
    return { ok: false, reason: "invoice_quota" };
  }
  if (req.employees !== undefined && plan.maxEmployees !== null && req.employees > plan.maxEmployees) {
    return { ok: false, reason: "employee_quota" };
  }
  return { ok: true };
}

/** Monthly price incl. 15% VAT in halalas. / السعر الشهري شامل الضريبة. */
export function priceWithVat(planId: PlanId): number {
  return Math.round(PLANS[planId].monthlyPrice * 1.15);
}
