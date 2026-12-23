/**
 * Pure helpers for the mobile screens (no React Native imports, unit-tested).
 * دوال مساعدة لشاشات الجوال بدون اعتماد على React Native، ومختبرة.
 */

/** A line being typed on the new-invoice screen. / بند يُدخله المستخدم. */
export interface DraftLine { name: string; quantity: string; unitPrice: string }

export type LineError = "NAME" | "QUANTITY" | "PRICE";

/** Arabic-Indic and Persian digits to Latin, comma decimal to dot. / تحويل الأرقام العربية. */
export function normalizeNumber(input: string): string {
  return input.trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٫,]/g, ".");
}

/** SAR string with up to 2 decimals → halalas, or null if invalid. / المبلغ بالهللة. */
export function toHalalas(input: string): number | null {
  const v = normalizeNumber(input);
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(v)) return null;
  const [whole, frac = ""] = v.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

/**
 * Validate draft lines and build the API payload for a simplified (B2C) invoice.
 * The server recomputes VAT; the preview here is for the user only.
 * التحقق من البنود وبناء طلب الفاتورة المبسطة؛ الخادم يعيد حساب الضريبة.
 */
export function buildSimplifiedInvoice(lines: readonly DraftLine[]):
  | { ok: true; payload: { profile: "simplified"; lines: { name: string; quantity: number; unitPrice: string }[] }; preview: { net: number; vat: number; total: number } }
  | { ok: false; errors: { index: number; error: LineError }[] } {
  const errors: { index: number; error: LineError }[] = [];
  const out: { name: string; quantity: number; unitPrice: string }[] = [];
  let net = 0;
  let vat = 0;
  lines.forEach((l, index) => {
    const name = l.name.trim();
    const quantity = Number(normalizeNumber(l.quantity));
    const price = toHalalas(l.unitPrice);
    if (!name || name.length > 300) return errors.push({ index, error: "NAME" });
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1e6) return errors.push({ index, error: "QUANTITY" });
    if (price === null || price <= 0) return errors.push({ index, error: "PRICE" });
    const lineNet = Math.round(quantity * price);
    net += lineNet;
    vat += Math.round(lineNet * 0.15);
    out.push({ name, quantity, unitPrice: (price / 100).toFixed(2) });
    return undefined;
  });
  if (lines.length === 0) errors.push({ index: 0, error: "NAME" });
  if (errors.length) return { ok: false, errors };
  return { ok: true, payload: { profile: "simplified", lines: out }, preview: { net, vat, total: net + vat } };
}

export const LINE_ERROR_AR: Record<LineError, string> = {
  NAME: "اكتب اسم المنتج أو الخدمة",
  QUANTITY: "الكمية يجب أن تكون رقماً أكبر من صفر",
  PRICE: "السعر غير صحيح (مثال: 125.50)",
};

export const INVOICE_STATUS_AR: Record<string, string> = {
  REPORTED: "مُبلَّغ للهيئة", CLEARED: "مُعتمد من الهيئة", SIGNED: "موقّع", PENDING_RETRY: "بانتظار الإرسال", REJECTED: "مرفوض",
};

export const EXPIRY_AR: Record<string, { label: string; tone: "bad" | "warn" | "ok" }> = {
  EXPIRED: { label: "منتهي", tone: "bad" }, CRITICAL: { label: "خلال 15 يوماً", tone: "bad" },
  WARNING: { label: "خلال 30 يوماً", tone: "warn" }, UPCOMING: { label: "خلال 90 يوماً", tone: "warn" }, OK: { label: "سارٍ", tone: "ok" },
};

/** "in N days" / "N days late". / متبقي أو متأخر. */
export function daysLabel(days: number): string {
  if (days === 0) return "اليوم";
  return days < 0 ? `متأخر ${-days} يوم` : `بعد ${days} يوم`;
}

/** Map an API error code to a short Arabic message. / ترجمة رمز الخطأ. */
export function errorAr(code: string): string {
  return ({
    INVALID_CREDENTIALS: "البريد أو كلمة المرور غير صحيحة",
    MFA_CODE_INVALID: "الرمز غير صحيح",
    MFA_TOKEN_INVALID: "انتهت مهلة الدخول، أعد إدخال كلمة المرور",
    ENTITLEMENT_FEATURE: "هذه الوحدة غير متاحة في خطتك الحالية",
    SUBSCRIPTION_INACTIVE: "الاشتراك غير فعّال",
    FORBIDDEN: "لا تملك صلاحية لهذا الإجراء",
    RATE_LIMITED: "محاولات كثيرة، حاول بعد دقيقة",
    EGS_NOT_ONBOARDED: "سجّل وحدة الفوترة من لوحة التحكم أولاً",
    NOT_PAYABLE: "الفاتورة مدفوعة أو لا يمكن تحصيلها",
    PAYMENT_GATEWAY_ERROR: "بوابة الدفع لا تستجيب الآن",
  } as Record<string, string>)[code] ?? "حدث خطأ، حاول مرة أخرى";
}

/** Sum of the receivables ageing buckets. / مجموع الذمم. */
export const ageingTotal = (a: Record<string, number>) => Object.values(a).reduce((x, y) => x + y, 0);
