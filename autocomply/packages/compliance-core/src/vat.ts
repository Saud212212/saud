import { applyRateBp, halalas, sum, type Halalas } from "./money.js";

/**
 * ZATCA VAT category codes (UNCL5305 subset used in KSA).
 * S = standard 15%, Z = zero-rated, E = exempt, O = out of scope.
 * رموز فئات ضريبة القيمة المضافة المعتمدة لدى الهيئة.
 */
export type VatCategory = "S" | "Z" | "E" | "O";

/** Standard KSA VAT rate since 1 July 2020, in basis points. / النسبة الأساسية 15٪. */
export const STANDARD_VAT_RATE_BP = 1500;

/** Rate (bp) for each category. / النسبة لكل فئة. */
export function vatRateBp(category: VatCategory): number {
  return category === "S" ? STANDARD_VAT_RATE_BP : 0;
}

/** A priced line before tax. / بند فاتورة قبل الضريبة. */
export interface VatLineInput {
  readonly quantity: number;
  /** Unit price excluding VAT, in halalas. / سعر الوحدة بدون ضريبة بالهللة. */
  readonly unitPrice: Halalas;
  /** Line discount in halalas (excl. VAT). / الخصم على البند. */
  readonly discount?: Halalas;
  readonly category: VatCategory;
  /** Exemption reason code (required for Z/E/O, e.g. "VATEX-SA-29"). / سبب الإعفاء. */
  readonly exemptionReasonCode?: string;
}

export interface VatLineResult {
  readonly netAmount: Halalas;
  readonly vatRateBp: number;
  readonly vatAmount: Halalas;
  readonly grossAmount: Halalas;
  readonly category: VatCategory;
}

/**
 * Compute VAT for a single line (rounded to the halala per line, per ZATCA BR-KSA-50 style rules).
 * حساب ضريبة بند واحد مع التقريب لأقرب هللة.
 */
export function computeVatLine(line: VatLineInput): VatLineResult {
  if (!(line.quantity > 0)) throw new RangeError("quantity must be > 0");
  if (line.unitPrice < 0) throw new RangeError("unitPrice must be >= 0");
  if (line.category !== "S" && !line.exemptionReasonCode) {
    throw new Error(`Category ${line.category} requires an exemption reason code`);
  }
  const gross = Math.round(line.quantity * line.unitPrice);
  const netAmount = halalas(gross - (line.discount ?? 0));
  if (netAmount < 0) throw new RangeError("discount exceeds line amount");
  const rate = vatRateBp(line.category);
  const vatAmount = applyRateBp(netAmount, rate);
  return { netAmount, vatRateBp: rate, vatAmount, grossAmount: halalas(netAmount + vatAmount), category: line.category };
}

export interface VatBreakdown {
  readonly category: VatCategory;
  readonly rateBp: number;
  readonly taxableAmount: Halalas;
  readonly taxAmount: Halalas;
}

export interface VatTotals {
  readonly lines: readonly VatLineResult[];
  readonly breakdown: readonly VatBreakdown[];
  readonly totalExclVat: Halalas;
  readonly totalVat: Halalas;
  readonly totalInclVat: Halalas;
}

/**
 * Compute invoice totals and the per-category VAT breakdown (cac:TaxSubtotal).
 * حساب إجماليات الفاتورة وتفصيل الضريبة لكل فئة.
 */
export function computeVatTotals(lines: readonly VatLineInput[]): VatTotals {
  if (lines.length === 0) throw new Error("Invoice must have at least one line");
  const results = lines.map(computeVatLine);
  const groups = new Map<string, { category: VatCategory; rateBp: number; taxable: number; tax: number }>();
  for (const r of results) {
    const key = `${r.category}:${r.vatRateBp}`;
    const g = groups.get(key) ?? { category: r.category, rateBp: r.vatRateBp, taxable: 0, tax: 0 };
    g.taxable += r.netAmount;
    g.tax += r.vatAmount;
    groups.set(key, g);
  }
  const breakdown = [...groups.values()].map((g) => ({
    category: g.category,
    rateBp: g.rateBp,
    taxableAmount: halalas(g.taxable),
    taxAmount: halalas(g.tax),
  }));
  const totalExclVat = sum(results.map((r) => r.netAmount));
  const totalVat = sum(results.map((r) => r.vatAmount));
  return { lines: results, breakdown, totalExclVat, totalVat, totalInclVat: halalas(totalExclVat + totalVat) };
}

/**
 * Extract VAT from a VAT-inclusive price (e.g. POS shelf prices).
 * استخراج الضريبة من سعر شامل للضريبة.
 */
export function splitInclusive(amountInclVat: Halalas, rateBp = STANDARD_VAT_RATE_BP): { net: Halalas; vat: Halalas } {
  const net = Math.round((amountInclVat * 10_000) / (10_000 + rateBp));
  return { net: halalas(net), vat: halalas(amountInclVat - net) };
}

/**
 * Validate a KSA VAT registration number: 15 digits, starting and ending with 3.
 * التحقق من الرقم الضريبي: 15 رقماً يبدأ وينتهي بالرقم 3.
 */
export function isValidVatNumber(vat: string): boolean {
  return /^3\d{13}3$/.test(vat);
}
