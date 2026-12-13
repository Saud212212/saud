import { applyRateBp, halalas, type Halalas } from "./money.js";

/**
 * Simplified zakat estimate on a computed zakat base. The base itself (equity + long-term
 * liabilities − deductible fixed assets, etc.) must follow ZATCA's Zakat Regulations; this
 * module only applies the rate. It is an estimate, not a filed return.
 * تقدير مبسّط للزكاة على وعاء زكوي محسوب مسبقاً — ليس إقراراً رسمياً.
 */
export const ZAKAT_RATE_HIJRI_BP = 250;

/**
 * Zakat for a period. Gregorian-year filers apply 2.5% × 365/354 ≈ 2.5776%.
 * الزكاة للسنة الهجرية 2.5٪، وللسنة الميلادية 2.5٪ × 365/354.
 */
export function computeZakat(zakatBase: Halalas, calendar: "HIJRI" | "GREGORIAN"): Halalas {
  if (zakatBase <= 0) return halalas(0);
  if (calendar === "HIJRI") return applyRateBp(zakatBase, ZAKAT_RATE_HIJRI_BP);
  return halalas(Math.round((zakatBase * 0.025 * 365) / 354));
}
