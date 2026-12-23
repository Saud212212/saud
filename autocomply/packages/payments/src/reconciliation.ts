import { applyRateBp, halalas, type Halalas } from "@autocomply/compliance-core";

/**
 * Auto-reconciliation between issued invoices and received money (gateway or bank feed).
 * المطابقة التلقائية بين الفواتير والمدفوعات.
 */
export interface OpenInvoice {
  readonly id: string;
  readonly number: string;
  readonly customerId: string | null;
  /** Outstanding amount in halalas. */
  readonly outstanding: number;
  readonly issuedAt: Date;
}

export interface IncomingTransaction {
  readonly id: string;
  readonly amount: number;
  readonly reference: string | null;
  /** Free-text narrative from the bank statement. / وصف العملية البنكية. */
  readonly narrative?: string;
  readonly customerId?: string | null;
  readonly receivedAt: Date;
}

export type MatchKind = "REFERENCE" | "INVOICE_NUMBER" | "AMOUNT_CUSTOMER";

export interface Match {
  readonly transactionId: string;
  readonly invoiceId: string;
  readonly kind: MatchKind;
  readonly amountApplied: number;
  /** "PAID" when fully settled, "PARTIAL" otherwise; overpayment yields "OVERPAID". */
  readonly result: "PAID" | "PARTIAL" | "OVERPAID";
}

export interface ReconciliationResult {
  readonly matches: readonly Match[];
  readonly unmatched: readonly string[];
}

/**
 * Match transactions to invoices with deterministic priority:
 * 1) explicit reference = invoice id, 2) invoice number found in the narrative,
 * 3) exact amount + same customer when exactly one candidate exists.
 * أولوية المطابقة: المرجع، ثم رقم الفاتورة في الوصف، ثم المبلغ والعميل عند وجود مرشح وحيد.
 */
export function reconcile(invoices: readonly OpenInvoice[], txs: readonly IncomingTransaction[]): ReconciliationResult {
  const remaining = new Map(invoices.map((i) => [i.id, i.outstanding]));
  const matches: Match[] = [];
  const unmatched: string[] = [];

  const apply = (tx: IncomingTransaction, inv: OpenInvoice, kind: MatchKind) => {
    const out = remaining.get(inv.id) ?? 0;
    const applied = Math.min(tx.amount, out);
    remaining.set(inv.id, out - applied);
    const result = tx.amount > out ? "OVERPAID" : tx.amount === out ? "PAID" : "PARTIAL";
    matches.push({ transactionId: tx.id, invoiceId: inv.id, kind, amountApplied: applied, result });
  };

  const open = () => invoices.filter((i) => (remaining.get(i.id) ?? 0) > 0);

  for (const tx of [...txs].sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime())) {
    const byRef = tx.reference ? open().find((i) => i.id === tx.reference) : undefined;
    if (byRef) { apply(tx, byRef, "REFERENCE"); continue; }
    const narrative = tx.narrative?.toUpperCase() ?? "";
    const byNumber = narrative ? open().find((i) => new RegExp(`(^|[^A-Z0-9])${escapeRe(i.number.toUpperCase())}([^A-Z0-9]|$)`).test(narrative)) : undefined;
    if (byNumber) { apply(tx, byNumber, "INVOICE_NUMBER"); continue; }
    const candidates = open().filter((i) => remaining.get(i.id) === tx.amount && (tx.customerId ? i.customerId === tx.customerId : true));
    const [only] = candidates;
    if (candidates.length === 1 && only) { apply(tx, only, "AMOUNT_CUSTOMER"); continue; }
    unmatched.push(tx.id);
  }
  return { matches, unmatched };
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Platform transaction fee: 0.5% (50 bp). / عمولة المنصة 0.5٪. */
export const PLATFORM_FEE_BP = 50;

export function platformFee(amount: number): Halalas {
  return applyRateBp(halalas(amount), PLATFORM_FEE_BP);
}
