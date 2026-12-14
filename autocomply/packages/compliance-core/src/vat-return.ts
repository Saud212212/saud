import { halalas, type Halalas } from "./money.js";
import type { VatCategory } from "./vat.js";

/**
 * Draft VAT return built from the period's e-invoices (output VAT) and recorded purchases
 * (input VAT), laid out like the ZATCA VAT return form (boxes 1–16). It is a draft for review:
 * the taxpayer files it on the ZATCA portal.
 * مسودة إقرار ضريبة القيمة المضافة بترتيب خانات نموذج الهيئة، للمراجعة قبل التقديم في البوابة.
 */

/** One sales line as stored on an issued invoice. Credit notes carry their own sign. / بند مبيعات. */
export interface SalesLine {
  readonly kind: "invoice" | "credit_note" | "debit_note";
  readonly category: VatCategory;
  readonly exemptionReasonCode: string | null;
  readonly netAmount: number;
  readonly vatAmount: number;
}

export type PurchaseType = "DOMESTIC" | "IMPORT_CUSTOMS" | "IMPORT_REVERSE_CHARGE";

/** A recorded purchase / expense with VAT. / مشتريات مسجّلة. */
export interface PurchaseLine {
  readonly type: PurchaseType;
  readonly category: VatCategory;
  readonly netAmount: number;
  readonly vatAmount: number;
  /** Input VAT is only deductible with a valid tax invoice from a VAT-registered supplier. */
  readonly deductible: boolean;
}

export interface VatBox {
  readonly box: number;
  readonly labelAr: string;
  readonly labelEn: string;
  readonly amount: Halalas;
  readonly adjustment: Halalas;
  readonly vat: Halalas;
}

export interface VatReturnDraft {
  readonly boxes: readonly VatBox[];
  readonly totalOutputVat: Halalas;
  readonly totalInputVat: Halalas;
  readonly netVatDue: Halalas;
  /** Lines we could not place automatically (e.g. out-of-scope "O"). / بنود خارج النطاق. */
  readonly outOfScopeSales: Halalas;
  readonly nonDeductibleInputVat: Halalas;
}

const EXPORT_CODES = new Set(["VATEX-SA-32", "VATEX-SA-33"]);
const CITIZEN_HEALTH_EDU = new Set(["VATEX-SA-HEA", "VATEX-SA-EDU"]);

const LABELS: Record<number, [string, string]> = {
  1: ["المبيعات الخاضعة للنسبة الأساسية", "Standard rated sales"],
  2: ["مبيعات الرعاية الصحية والتعليم الخاص للمواطنين", "Private healthcare / education sales to citizens"],
  3: ["المبيعات المحلية الخاضعة للنسبة الصفرية", "Zero rated domestic sales"],
  4: ["الصادرات", "Exports"],
  5: ["المبيعات المعفاة", "Exempt sales"],
  6: ["إجمالي المبيعات", "Total sales"],
  7: ["المشتريات المحلية الخاضعة للنسبة الأساسية", "Standard rated domestic purchases"],
  8: ["الواردات الخاضعة للضريبة المدفوعة في الجمارك", "Imports subject to VAT paid at customs"],
  9: ["الواردات الخاضعة لآلية الاحتساب العكسي", "Imports subject to VAT via reverse charge"],
  10: ["المشتريات الخاضعة للنسبة الصفرية", "Zero rated purchases"],
  11: ["المشتريات المعفاة", "Exempt purchases"],
  12: ["إجمالي المشتريات", "Total purchases"],
  13: ["إجمالي ضريبة القيمة المضافة المستحقة عن الفترة", "Total VAT due for current period"],
  14: ["تصحيحات من الفترات السابقة (±5,000 ريال)", "Corrections from previous period (±SAR 5,000)"],
  15: ["الرصيد الدائن المرحّل من الفترات السابقة", "VAT credit carried forward"],
  16: ["صافي الضريبة المستحقة (أو المطالب بها)", "Net VAT due (or claimed)"],
};

interface Acc { amount: number; adjustment: number; vat: number }
const acc = (): Acc => ({ amount: 0, adjustment: 0, vat: 0 });

function salesBox(l: SalesLine): number | null {
  if (l.category === "S") return 1;
  if (l.category === "E") return 5;
  if (l.category === "O") return null;
  if (l.exemptionReasonCode && EXPORT_CODES.has(l.exemptionReasonCode)) return 4;
  if (l.exemptionReasonCode && CITIZEN_HEALTH_EDU.has(l.exemptionReasonCode)) return 2;
  return 3;
}

function purchaseBox(p: PurchaseLine): number {
  if (p.type === "IMPORT_CUSTOMS") return 8;
  if (p.type === "IMPORT_REVERSE_CHARGE") return 9;
  if (p.category === "Z") return 10;
  if (p.category === "E" || p.category === "O") return 11;
  return 7;
}

/** Corrections must stay within ±SAR 5,000; larger ones need a voluntary disclosure. / حد التصحيح. */
export const MAX_CORRECTION_HALALAS = 5_000 * 100;

export function buildVatReturn(
  sales: readonly SalesLine[],
  purchases: readonly PurchaseLine[],
  opts: { corrections?: number; creditCarriedForward?: number } = {},
): VatReturnDraft {
  const corrections = opts.corrections ?? 0;
  if (Math.abs(corrections) > MAX_CORRECTION_HALALAS) {
    throw new RangeError("Corrections above SAR 5,000 require a voluntary disclosure, not a return adjustment");
  }
  const b = new Map<number, Acc>();
  const get = (n: number) => b.get(n) ?? (b.set(n, acc()), b.get(n)!);
  let outOfScope = 0;
  for (const l of sales) {
    const box = salesBox(l);
    if (box === null) {
      outOfScope += l.netAmount * (l.kind === "credit_note" ? -1 : 1);
      continue;
    }
    const a = get(box);
    // Credit notes reduce sales through the adjustment column. / الإشعار الدائن يُسجّل كتعديل.
    if (l.kind === "credit_note") {
      a.adjustment -= Math.abs(l.netAmount);
      a.vat -= Math.abs(l.vatAmount);
    } else {
      a.amount += l.netAmount;
      a.vat += l.vatAmount;
    }
  }
  let nonDeductible = 0;
  for (const p of purchases) {
    const a = get(purchaseBox(p));
    a.amount += p.netAmount;
    if (p.deductible) a.vat += p.vatAmount;
    else nonDeductible += p.vatAmount;
  }
  const sumBoxes = (ns: number[]) => ns.reduce<Acc>((s, n) => {
    const x = b.get(n) ?? acc();
    return { amount: s.amount + x.amount, adjustment: s.adjustment + x.adjustment, vat: s.vat + x.vat };
  }, acc());
  b.set(6, sumBoxes([1, 2, 3, 4, 5]));
  b.set(12, sumBoxes([7, 8, 9, 10, 11]));

  // Reverse charge: the importer accounts output VAT and (if deductible) the same input VAT.
  const rcm = b.get(9)?.vat ?? 0;
  const totalOutputVat = (b.get(6)?.vat ?? 0) + rcm;
  const totalInputVat = b.get(12)?.vat ?? 0;
  const due13 = totalOutputVat - totalInputVat;
  const carried = opts.creditCarriedForward ?? 0;
  const net = due13 + corrections - carried;
  b.set(13, { amount: 0, adjustment: 0, vat: due13 });
  b.set(14, { amount: 0, adjustment: 0, vat: corrections });
  b.set(15, { amount: 0, adjustment: 0, vat: -carried });
  b.set(16, { amount: 0, adjustment: 0, vat: net });

  const boxes: VatBox[] = [];
  for (let n = 1; n <= 16; n++) {
    const x = b.get(n) ?? acc();
    const [ar, en] = LABELS[n]!;
    boxes.push({ box: n, labelAr: ar, labelEn: en, amount: halalas(x.amount), adjustment: halalas(x.adjustment), vat: halalas(x.vat) });
  }
  return {
    boxes,
    totalOutputVat: halalas(totalOutputVat),
    totalInputVat: halalas(totalInputVat),
    netVatDue: halalas(net),
    outOfScopeSales: halalas(outOfScope),
    nonDeductibleInputVat: halalas(nonDeductible),
  };
}

/**
 * "What if" planning: re-run the return with sales/purchases scaled or shifted and compare.
 * محاكاة «ماذا لو»: إعادة حساب الإقرار بسيناريو مختلف ومقارنته بالوضع الحالي.
 */
export interface VatScenario {
  /** Percent change applied to standard-rated sales (e.g. +20). / تغيّر المبيعات بالنسبة. */
  readonly salesChangePct?: number;
  /** Extra standard-rated domestic purchases (net, halalas) planned this period. / مشتريات إضافية. */
  readonly extraDomesticPurchases?: number;
  /** Share of extra purchases from VAT-registered suppliers (0–100). / نسبة الموردين المسجلين. */
  readonly registeredSupplierSharePct?: number;
}

export function simulateVat(sales: readonly SalesLine[], purchases: readonly PurchaseLine[], s: VatScenario) {
  const base = buildVatReturn(sales, purchases);
  const factor = 1 + (s.salesChangePct ?? 0) / 100;
  const scaled = sales.map((l) => (l.category === "S" ? { ...l, netAmount: Math.round(l.netAmount * factor), vatAmount: Math.round(l.vatAmount * factor) } : l));
  const extra = s.extraDomesticPurchases ?? 0;
  const regShare = Math.min(100, Math.max(0, s.registeredSupplierSharePct ?? 100)) / 100;
  const extraLines: PurchaseLine[] = extra > 0
    ? [
        { type: "DOMESTIC", category: "S", netAmount: Math.round(extra * regShare), vatAmount: Math.round(extra * regShare * 0.15), deductible: true },
        { type: "DOMESTIC", category: "S", netAmount: Math.round(extra * (1 - regShare)), vatAmount: Math.round(extra * (1 - regShare) * 0.15), deductible: false },
      ]
    : [];
  const scenario = buildVatReturn(scaled, [...purchases, ...extraLines]);
  return {
    baseline: base.netVatDue,
    scenario: scenario.netVatDue,
    difference: halalas(scenario.netVatDue - base.netVatDue),
    /** VAT paid to unregistered suppliers cannot be recovered. / ضريبة غير قابلة للاسترداد. */
    lostInputVat: halalas(scenario.nonDeductibleInputVat - base.nonDeductibleInputVat),
  };
}
