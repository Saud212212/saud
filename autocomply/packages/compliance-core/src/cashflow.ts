import { halalas, type Halalas } from "./money.js";

/**
 * Cash-flow view built from receivables (unpaid invoices), scheduled outflows (payroll, GOSI,
 * VAT) and bank balance, bucketed by week.
 * التدفق النقدي: المستحقات والالتزامات القادمة ورصيد البنك موزعة أسبوعياً.
 */
export interface CashItem {
  readonly date: Date;
  /** Positive = inflow, negative = outflow (halalas). */
  readonly amount: number;
  readonly kind: "RECEIVABLE" | "PAYROLL" | "GOSI" | "VAT" | "WHT" | "OTHER";
  readonly label: string;
}

export interface CashWeek {
  readonly weekStart: Date;
  readonly inflow: Halalas;
  readonly outflow: Halalas;
  readonly closingBalance: Halalas;
}

const startOfWeekUtc = (d: Date) => {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  // Saudi work week starts Sunday. / الأسبوع يبدأ الأحد.
  x.setUTCDate(x.getUTCDate() - x.getUTCDay());
  return x;
};

export function projectCashFlow(openingBalance: number, items: readonly CashItem[], now: Date, weeks = 8, lowBalanceThreshold = 0) {
  const start = startOfWeekUtc(now);
  const out: CashWeek[] = [];
  let bal = openingBalance;
  for (let w = 0; w < weeks; w++) {
    const ws = new Date(start.getTime() + w * 7 * 86_400_000);
    const we = new Date(ws.getTime() + 7 * 86_400_000);
    // Overdue receivables land in the first week. / المتأخر يُحتسب في الأسبوع الأول.
    const inWeek = items.filter((i) => (w === 0 ? i.date < we : i.date >= ws && i.date < we));
    const inflow = inWeek.filter((i) => i.amount > 0).reduce((s, i) => s + i.amount, 0);
    const outflow = inWeek.filter((i) => i.amount < 0).reduce((s, i) => s - i.amount, 0);
    bal += inflow - outflow;
    out.push({ weekStart: ws, inflow: halalas(inflow), outflow: halalas(outflow), closingBalance: halalas(bal) });
  }
  const firstLow = out.find((w) => w.closingBalance < lowBalanceThreshold) ?? null;
  return { weeks: out, lowBalanceWeek: firstLow ? firstLow.weekStart : null };
}

/** Receivables ageing buckets. / أعمار الذمم المدينة. */
export function ageReceivables(items: readonly { issuedAt: Date; outstanding: number; dueDays?: number }[], now: Date) {
  const b = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 };
  for (const i of items) {
    if (i.outstanding <= 0) continue;
    const due = new Date(i.issuedAt.getTime() + (i.dueDays ?? 30) * 86_400_000);
    const late = Math.floor((now.getTime() - due.getTime()) / 86_400_000);
    if (late <= 0) b.current += i.outstanding;
    else if (late <= 30) b.d1_30 += i.outstanding;
    else if (late <= 60) b.d31_60 += i.outstanding;
    else if (late <= 90) b.d61_90 += i.outstanding;
    else b.d90plus += i.outstanding;
  }
  return b;
}
