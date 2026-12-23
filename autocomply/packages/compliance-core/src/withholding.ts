import { applyRateBp, halalas, type Halalas } from "./money.js";

/**
 * Withholding tax on payments to non-residents (Income Tax Law Art. 68, Implementing Regulations
 * Art. 63). Rates before any double-tax treaty relief. WHT is due by the 10th day of the month
 * after payment.
 * ضريبة الاستقطاع على المدفوعات لغير المقيمين (المادة 68)، قبل أي تخفيض باتفاقية ازدواج ضريبي.
 */
export type WhtPaymentType =
  | "MANAGEMENT_FEES"
  | "ROYALTIES"
  | "RELATED_PARTY_SERVICES"
  | "TECHNICAL_CONSULTING"
  | "INTERNATIONAL_TELECOM"
  | "RENT"
  | "AIR_TICKETS_FREIGHT"
  | "DIVIDENDS"
  | "LOAN_INTEREST"
  | "INSURANCE_PREMIUMS"
  | "OTHER";

export const WHT_RATES_BP: Readonly<Record<WhtPaymentType, number>> = {
  MANAGEMENT_FEES: 2000,
  ROYALTIES: 1500,
  RELATED_PARTY_SERVICES: 1500,
  OTHER: 1500,
  TECHNICAL_CONSULTING: 500,
  INTERNATIONAL_TELECOM: 500,
  RENT: 500,
  AIR_TICKETS_FREIGHT: 500,
  DIVIDENDS: 500,
  LOAN_INTEREST: 500,
  INSURANCE_PREMIUMS: 500,
};

export const WHT_LABELS_AR: Readonly<Record<WhtPaymentType, string>> = {
  MANAGEMENT_FEES: "أتعاب إدارة",
  ROYALTIES: "إتاوات أو ريع",
  RELATED_PARTY_SERVICES: "خدمات لمركز رئيسي أو شركة مرتبطة",
  OTHER: "مدفوعات أخرى",
  TECHNICAL_CONSULTING: "خدمات فنية أو استشارية",
  INTERNATIONAL_TELECOM: "اتصالات دولية",
  RENT: "إيجار",
  AIR_TICKETS_FREIGHT: "تذاكر طيران أو شحن جوي/بحري",
  DIVIDENDS: "أرباح موزعة",
  LOAN_INTEREST: "عوائد قروض",
  INSURANCE_PREMIUMS: "أقساط تأمين أو إعادة تأمين",
};

export interface WhtInput {
  readonly type: WhtPaymentType;
  /** Gross amount paid (halalas). / المبلغ الإجمالي المدفوع. */
  readonly amount: Halalas;
  /** Paid to a related party: technical/telecom services move to the 15% bracket. */
  readonly relatedParty?: boolean;
  /** Reduced rate under a treaty, when the certificate of residence is on file. / نسبة الاتفاقية. */
  readonly treatyRateBp?: number;
  readonly paidAt: Date;
}

export interface WhtResult {
  readonly rateBp: number;
  readonly tax: Halalas;
  readonly dueDate: Date;
}

export function computeWithholding(i: WhtInput): WhtResult {
  if (i.amount < 0) throw new RangeError("amount must be >= 0");
  let rate = WHT_RATES_BP[i.type];
  if (i.relatedParty && (i.type === "TECHNICAL_CONSULTING" || i.type === "INTERNATIONAL_TELECOM")) rate = 1500;
  if (i.treatyRateBp !== undefined) {
    if (!Number.isInteger(i.treatyRateBp) || i.treatyRateBp < 0) throw new RangeError("treatyRateBp must be a non-negative integer");
    rate = Math.min(rate, i.treatyRateBp);
  }
  const due = new Date(Date.UTC(i.paidAt.getUTCFullYear(), i.paidAt.getUTCMonth() + 1, 10));
  return { rateBp: rate, tax: applyRateBp(i.amount, rate), dueDate: due };
}

/** Sum the WHT due for one month (grouped by due date). / إجمالي الاستقطاع المستحق للشهر. */
export function monthlyWithholding(items: readonly WhtInput[], month: { year: number; month: number }) {
  const rows = items
    .filter((i) => i.paidAt.getUTCFullYear() === month.year && i.paidAt.getUTCMonth() + 1 === month.month)
    .map((i) => ({ ...i, ...computeWithholding(i) }));
  return {
    rows,
    totalPaid: halalas(rows.reduce((s, r) => s + r.amount, 0)),
    totalTax: halalas(rows.reduce((s, r) => s + r.tax, 0)),
    dueDate: new Date(Date.UTC(month.year, month.month, 10)),
  };
}
