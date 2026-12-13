import { halalas, type Halalas } from "./money.js";

/**
 * End-of-service award per Saudi Labor Law Art. 84 (and Art. 85 for resignation).
 * مكافأة نهاية الخدمة وفق المادة 84 (والمادة 85 عند الاستقالة) من نظام العمل.
 */
export type SeparationReason = "TERMINATION_OR_CONTRACT_END" | "RESIGNATION";

export interface EndOfServiceInput {
  /** Last monthly wage (basic + regular allowances) in halalas. / آخر أجر شهري. */
  readonly lastMonthlyWage: Halalas;
  /** Total service in days. / مدة الخدمة بالأيام. */
  readonly serviceDays: number;
  readonly reason: SeparationReason;
}

/**
 * Half a month per year for the first 5 years, a full month per year after; partial years pro-rata.
 * Resignation: 0 (<2y), 1/3 (2–5y), 2/3 (5–10y), full (≥10y).
 * نصف شهر عن كل سنة من الخمس الأولى، وشهر كامل عن كل سنة بعدها، مع احتساب أجزاء السنة.
 */
export function computeEndOfService(input: EndOfServiceInput): Halalas {
  if (input.serviceDays < 0) throw new RangeError("serviceDays must be >= 0");
  const years = input.serviceDays / 365;
  const firstFive = Math.min(years, 5);
  const rest = Math.max(years - 5, 0);
  const full = input.lastMonthlyWage * (firstFive * 0.5 + rest);
  let factor = 1;
  if (input.reason === "RESIGNATION") {
    factor = years < 2 ? 0 : years < 5 ? 1 / 3 : years < 10 ? 2 / 3 : 1;
  }
  return halalas(Math.round(full * factor));
}
