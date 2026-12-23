/**
 * Invoice error and anomaly detection: arithmetic checks, missing mandatory data, duplicates and
 * statistical outliers (median absolute deviation, robust to a few huge invoices).
 * كشف الأخطاء والشذوذ في الفواتير: الحساب، البيانات الناقصة، التكرار، والقيم الشاذة.
 */
export interface InvoiceForReview {
  readonly id: string;
  readonly number: string;
  readonly profile: "standard" | "simplified";
  readonly kind: "invoice" | "credit_note" | "debit_note";
  readonly status: string;
  readonly issuedAt: Date;
  readonly customerName: string | null;
  readonly customerVatNumber: string | null;
  readonly billingReference: string | null;
  readonly totalExclVat: number;
  readonly totalVat: number;
  readonly lines: readonly { netAmount: number; vatAmount: number; vatRateBp: number; category: string }[];
}

export type FindingCode =
  | "VAT_LINE_MISMATCH"
  | "TOTAL_MISMATCH"
  | "STANDARD_WITHOUT_BUYER_VAT"
  | "NOTE_WITHOUT_REFERENCE"
  | "POSSIBLE_DUPLICATE"
  | "AMOUNT_OUTLIER"
  | "REJECTED_BY_ZATCA"
  | "UNREPORTED_OVER_20H";

export interface Finding {
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly code: FindingCode;
  readonly severity: "HIGH" | "MEDIUM" | "LOW";
  readonly messageAr: string;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export function reviewInvoices(invoices: readonly InvoiceForReview[], now: Date): Finding[] {
  const out: Finding[] = [];
  const add = (i: InvoiceForReview, code: FindingCode, severity: Finding["severity"], messageAr: string) =>
    out.push({ invoiceId: i.id, invoiceNumber: i.number, code, severity, messageAr });

  for (const inv of invoices) {
    for (const [n, l] of inv.lines.entries()) {
      const expected = Math.round((l.netAmount * l.vatRateBp) / 10_000);
      if (Math.abs(expected - l.vatAmount) > 1) add(inv, "VAT_LINE_MISMATCH", "HIGH", `فاتورة ${inv.number}: ضريبة البند ${n + 1} لا تساوي ${l.vatRateBp / 100}٪ من صافي البند.`);
    }
    if (inv.lines.length) {
      const net = inv.lines.reduce((s, l) => s + l.netAmount, 0);
      const vat = inv.lines.reduce((s, l) => s + l.vatAmount, 0);
      if (net !== inv.totalExclVat || vat !== inv.totalVat) add(inv, "TOTAL_MISMATCH", "HIGH", `فاتورة ${inv.number}: مجموع البنود لا يطابق إجمالي الفاتورة.`);
    }
    if (inv.profile === "standard" && !inv.customerVatNumber) add(inv, "STANDARD_WITHOUT_BUYER_VAT", "MEDIUM", `فاتورة ضريبية ${inv.number} بدون رقم ضريبي للمشتري؛ تأكد أن المشتري غير مسجل.`);
    if (inv.kind !== "invoice" && !inv.billingReference) add(inv, "NOTE_WITHOUT_REFERENCE", "HIGH", `إشعار ${inv.number} لا يشير إلى الفاتورة الأصلية.`);
    if (inv.status === "REJECTED") add(inv, "REJECTED_BY_ZATCA", "HIGH", `فاتورة ${inv.number} مرفوضة من الهيئة ويجب تصحيحها وإعادة إصدارها.`);
    if (inv.status === "PENDING_RETRY" && now.getTime() - inv.issuedAt.getTime() > 20 * 3_600_000) {
      add(inv, "UNREPORTED_OVER_20H", "HIGH", `فاتورة ${inv.number} لم تُبلّغ للهيئة منذ أكثر من 20 ساعة (المهلة 24 ساعة).`);
    }
  }

  // Duplicates: same customer + same total within 24h. / التكرار.
  const sorted = [...invoices].filter((i) => i.kind === "invoice").sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime());
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1]!;
    const b = sorted[i]!;
    if (a.customerName && a.customerName === b.customerName && a.totalExclVat === b.totalExclVat && b.issuedAt.getTime() - a.issuedAt.getTime() < 86_400_000) {
      add(b, "POSSIBLE_DUPLICATE", "MEDIUM", `فاتورة ${b.number} تطابق ${a.number} (نفس العميل والمبلغ خلال 24 ساعة).`);
    }
  }

  // Outliers: robust z-score > 6 on invoice totals (needs ≥ 10 invoices). / القيم الشاذة.
  const totals = invoices.filter((i) => i.kind === "invoice").map((i) => i.totalExclVat);
  if (totals.length >= 10) {
    const med = median(totals);
    const mad = median(totals.map((t) => Math.abs(t - med))) || 1;
    for (const inv of invoices) {
      if (inv.kind !== "invoice") continue;
      const z = (0.6745 * (inv.totalExclVat - med)) / mad;
      if (z > 6) add(inv, "AMOUNT_OUTLIER", "LOW", `مبلغ فاتورة ${inv.number} أعلى بكثير من المعتاد؛ تأكد من الكمية والسعر.`);
    }
  }
  return out;
}
