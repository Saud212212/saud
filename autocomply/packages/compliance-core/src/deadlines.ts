/**
 * Filing-deadline calendar. Dates are computed in UTC calendar days.
 * تقويم المواعيد النظامية للإقرارات.
 */
export type VatFilingFrequency = "MONTHLY" | "QUARTERLY";

/** Annual taxable supplies above SAR 40M must file monthly. / أكثر من 40 مليون ريال: شهري. */
export const MONTHLY_VAT_THRESHOLD_HALALAS = 40_000_000 * 100;

export function vatFilingFrequency(annualTaxableSuppliesHalalas: number): VatFilingFrequency {
  return annualTaxableSuppliesHalalas > MONTHLY_VAT_THRESHOLD_HALALAS ? "MONTHLY" : "QUARTERLY";
}

export interface Deadline {
  readonly kind: "VAT_RETURN" | "GOSI_PAYMENT" | "ZAKAT_RETURN" | "WPS_SALARY";
  readonly periodStart: Date;
  readonly periodEnd: Date;
  readonly dueDate: Date;
}

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const lastDayOfMonth = (y: number, m: number) => utc(y, m + 1, 0);

/**
 * VAT return for the period containing `ref`: due on the last day of the month after period end.
 * إقرار ضريبة القيمة المضافة: آخر يوم من الشهر التالي لنهاية الفترة.
 */
export function vatDeadline(ref: Date, freq: VatFilingFrequency): Deadline {
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  const startMonth = freq === "MONTHLY" ? m : m - (m % 3);
  const endMonth = freq === "MONTHLY" ? m : startMonth + 2;
  return {
    kind: "VAT_RETURN",
    periodStart: utc(y, startMonth, 1),
    periodEnd: lastDayOfMonth(y, endMonth),
    dueDate: lastDayOfMonth(y, endMonth + 1),
  };
}

/**
 * Zakat return: within 120 days of the financial year end.
 * الإقرار الزكوي: خلال 120 يوماً من نهاية السنة المالية.
 */
export function zakatDeadline(financialYearEnd: Date): Deadline {
  const end = utc(financialYearEnd.getUTCFullYear(), financialYearEnd.getUTCMonth(), financialYearEnd.getUTCDate());
  const start = utc(end.getUTCFullYear() - 1, end.getUTCMonth(), end.getUTCDate() + 1);
  return { kind: "ZAKAT_RETURN", periodStart: start, periodEnd: end, dueDate: new Date(end.getTime() + 120 * 86_400_000) };
}

/** Whole days from `now` until `due` (negative when overdue). / الأيام المتبقية. */
export function daysUntil(due: Date, now: Date): number {
  const a = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const b = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  return Math.round((b - a) / 86_400_000);
}

/** Reminder offsets from the spec (15/7/3/1 days). / مواعيد التنبيه. */
export const REMINDER_OFFSETS_DAYS = [15, 7, 3, 1] as const;

/** True when today is one of the reminder days for this deadline. / هل اليوم يوم تنبيه؟ */
export function shouldRemind(deadline: Deadline, now: Date): boolean {
  return (REMINDER_OFFSETS_DAYS as readonly number[]).includes(daysUntil(deadline.dueDate, now));
}
