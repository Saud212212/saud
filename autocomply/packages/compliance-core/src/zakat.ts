import { applyRateBp, halalas, type Halalas } from "./money.js";

/**
 * Simplified zakat estimate. The real base follows ZATCA's Zakat Regulations; this module gives a
 * transparent working draft (sources − deductions, floored at adjusted net profit) and applies the
 * rate. It is an estimate for planning, not a filed return.
 * تقدير مبسّط للزكاة لأغراض التخطيط — ليس إقراراً رسمياً.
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

/** Balance-sheet inputs for the base (halalas). / عناصر الميزانية لحساب الوعاء. */
export interface ZakatBaseInput {
  readonly paidUpCapital: number;
  readonly retainedEarnings: number;
  readonly statutoryReserves: number;
  readonly provisionsBeginningOfYear: number;
  readonly longTermLiabilities: number;
  readonly adjustedNetProfit: number;
  /** Deductions / الحسميات */
  readonly netFixedAssets: number;
  readonly longTermInvestments: number;
  readonly accumulatedLosses: number;
}

export interface ZakatBaseResult {
  readonly sources: Halalas;
  readonly deductions: Halalas;
  readonly baseFromBalanceSheet: Halalas;
  /** The base cannot be lower than adjusted net profit. / لا يقل الوعاء عن صافي الربح المعدّل. */
  readonly zakatBase: Halalas;
  readonly flooredAtProfit: boolean;
}

export function estimateZakatBase(i: ZakatBaseInput): ZakatBaseResult {
  const sources = i.paidUpCapital + i.retainedEarnings + i.statutoryReserves + i.provisionsBeginningOfYear + i.longTermLiabilities + Math.max(0, i.adjustedNetProfit);
  const deductions = i.netFixedAssets + i.longTermInvestments + i.accumulatedLosses;
  const fromBs = sources - deductions;
  const floor = Math.max(0, i.adjustedNetProfit);
  const base = Math.max(fromBs, floor);
  return {
    sources: halalas(sources),
    deductions: halalas(deductions),
    baseFromBalanceSheet: halalas(fromBs),
    zakatBase: halalas(base),
    flooredAtProfit: fromBs < floor,
  };
}
