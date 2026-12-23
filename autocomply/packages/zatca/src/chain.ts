import { INITIAL_PIH } from "./hash.js";

/**
 * Per-EGS invoice chain state. ZATCA requires every invoice to carry an incrementing counter
 * (ICV) and the hash of the previous invoice (PIH). The chain must be advanced atomically
 * (e.g. SELECT ... FOR UPDATE on the EGS row) so concurrent requests never fork it.
 * حالة سلسلة الفواتير لكل وحدة إصدار: العداد وتجزئة الفاتورة السابقة.
 */
export interface ChainState {
  readonly lastIcv: number;
  readonly lastInvoiceHash: string;
}

export const GENESIS: ChainState = { lastIcv: 0, lastInvoiceHash: INITIAL_PIH };

/** Values to stamp on the next invoice. / قيم الفاتورة التالية. */
export function nextLink(state: ChainState): { icv: number; previousInvoiceHash: string } {
  return { icv: state.lastIcv + 1, previousInvoiceHash: state.lastInvoiceHash };
}

/** New state after an invoice with `icv`/`hash` was issued. / تحديث الحالة بعد الإصدار. */
export function advance(state: ChainState, icv: number, hash: string): ChainState {
  if (icv !== state.lastIcv + 1) throw new Error(`Chain fork: expected ICV ${state.lastIcv + 1}, got ${icv}`);
  return { lastIcv: icv, lastInvoiceHash: hash };
}
