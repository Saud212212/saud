import { computeVatTotals, fromSar, type Halalas, type VatCategory } from "@autocomply/compliance-core";

/**
 * Map e-commerce orders (Salla, Zid) to simplified-invoice lines. Every mapper also returns the
 * store's own order total; the caller issues only when our computed total matches it within one
 * halala per line, and otherwise holds the order for review. Unknown tax setups (non-SAR, zero-rated,
 * mixed rates) are never guessed: they go to review too.
 * تحويل طلبات المتاجر الإلكترونية (سلة، زد) إلى بنود فاتورة مبسطة مع مطابقة الإجمالي قبل الإصدار.
 */
export type StorePlatform = "salla" | "zid";

export interface MappedLine { name: string; quantity: number; unitPrice: number; discount?: number; category: VatCategory }

export type MappedOrder =
  | { action: "issue"; externalOrderId: string; orderNumber: string; customerName: string | null; lines: MappedLine[]; expectedTotalInclVat: number }
  | { action: "wait"; externalOrderId: string; reason: string }
  /** refund: the order was cancelled/refunded after the fact (an issued invoice needs a credit note). */
  | { action: "review"; externalOrderId: string; reason: string; refund?: true }
  | { action: "ignore"; reason: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** SAR major units (number or string, any precision) → halalas, rounded half-up. */
export function toHalalas(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return fromSar(n.toFixed(2));
}

const money = (o: unknown): number | null => (isObj(o) ? toHalalas(o.amount) : toHalalas(o));

/** VAT-inclusive total exactly as the invoice will compute it. / الإجمالي كما ستحسبه الفاتورة. */
export function linesTotalInclVat(lines: MappedLine[]): number {
  return computeVatTotals(lines.map((l) => ({
    quantity: l.quantity, category: l.category, unitPrice: l.unitPrice as Halalas,
    ...(l.discount ? { discount: l.discount as Halalas } : {}),
  }))).totalInclVat;
}

// ---------------------------------------------------------------- Salla
const SALLA_WAIT = new Set(["payment_pending", "under_review", "draft", "pending"]);
const SALLA_DROP = new Set(["canceled", "cancelled", "deleted", "restored", "refunded"]);

/**
 * Salla order webhook (order.created / order.updated / order.status.updated). Salla amounts are
 * excl. VAT: total = (sub_total − discounts + shipping + COD) × (1 + tax%).
 * طلب سلة: المبالغ قبل الضريبة.
 */
export function mapSallaOrder(body: unknown): MappedOrder {
  if (!isObj(body) || !isObj(body.data)) return { action: "ignore", reason: "malformed" };
  const event = text(body.event);
  const order = event === "order.status.updated" && isObj(body.data.order) ? body.data.order : body.data;
  if (!event.startsWith("order.")) return { action: "ignore", reason: `event ${event}` };
  const id = text(order.id);
  if (!id) return { action: "ignore", reason: "no order id" };
  const slug = isObj(order.status) ? text(order.status.slug) : "";
  if (event === "order.refunded" || event === "order.cancelled" || event === "order.deleted" || SALLA_DROP.has(slug)) {
    return { action: "review", externalOrderId: id, reason: `order ${slug || event}: issue a credit note if an invoice exists`, refund: true };
  }
  if (order.draft === true || order.is_pending_payment === true || SALLA_WAIT.has(slug)) return { action: "wait", externalOrderId: id, reason: `status ${slug || "pending"}` };
  if (text(order.currency) !== "SAR") return { action: "review", externalOrderId: id, reason: `currency ${text(order.currency)}` };
  const amounts = isObj(order.amounts) ? order.amounts : {};
  const total = money(amounts.total);
  if (total === null) return { action: "review", externalOrderId: id, reason: "missing total" };
  const lines: MappedLine[] = [];
  for (const it of arr(order.items)) {
    if (!isObj(it)) continue;
    const a = isObj(it.amounts) ? it.amounts : {};
    const qty = Number(it.quantity);
    const unit = money(a.price_without_tax);
    const pct = isObj(a.tax) ? Number(text(a.tax.percent)) : NaN;
    if (!(qty > 0) || unit === null) return { action: "review", externalOrderId: id, reason: "item without price or quantity" };
    if (pct !== 15) return { action: "review", externalOrderId: id, reason: `item tax ${Number.isNaN(pct) ? "unknown" : `${pct}%`}` };
    const disc = money(a.total_discount) ?? 0;
    lines.push({ name: text(it.name).slice(0, 300) || "منتج", quantity: qty, unitPrice: unit, ...(disc > 0 ? { discount: disc } : {}), category: "S" });
  }
  if (lines.length === 0) return { action: "review", externalOrderId: id, reason: "no items" };
  const shipping = (money(amounts.shipping_cost) ?? 0) + (money(amounts.cash_on_delivery) ?? 0);
  if (shipping > 0) lines.push({ name: "الشحن والدفع عند الاستلام", quantity: 1, unitPrice: shipping, category: "S" });
  const c = isObj(order.customer) ? order.customer : {};
  const customerName = `${text(c.first_name)} ${text(c.last_name)}`.trim() || null;
  return { action: "issue", externalOrderId: id, orderNumber: text(order.reference_id) || id, customerName, lines, expectedTotalInclVat: total };
}

// ---------------------------------------------------------------- Zid
const ZID_DROP = new Set(["failed", "refunded", "reversed", "chargeback", "expired", "voided", "cancelled", "denied", "reverse_in_progress"]);

/**
 * Zid order webhook (order.create / order.status.update / order.payment_status.update). Issued once
 * payment_status is "paid". Zid gives a net (excl. VAT) unit price per product.
 * طلب زد: يُصدر عند اكتمال الدفع.
 */
export function mapZidOrder(body: unknown): MappedOrder {
  if (!isObj(body)) return { action: "ignore", reason: "malformed" };
  const order = isObj(body.order) ? body.order : body; // Zid posts the order object itself
  const id = text(order.id);
  if (!id) return { action: "ignore", reason: "no order id" };
  const code = isObj(order.order_status) ? text(order.order_status.code) : "";
  if (ZID_DROP.has(code) || order.payment_status === "refunded" || order.payment_status === "voided") {
    return { action: "review", externalOrderId: id, reason: `order ${code || text(order.payment_status)}: issue a credit note if an invoice exists`, refund: true };
  }
  if (order.payment_status !== "paid") return { action: "wait", externalOrderId: id, reason: `payment ${text(order.payment_status) || "pending"}` };
  if (text(order.currency_code) !== "SAR") return { action: "review", externalOrderId: id, reason: `currency ${text(order.currency_code)}` };
  const total = toHalalas(order.order_total);
  if (total === null) return { action: "review", externalOrderId: id, reason: "missing total" };
  const lines: MappedLine[] = [];
  for (const p of arr(order.products)) {
    if (!isObj(p)) continue;
    const qty = Number(p.quantity);
    const unit = toHalalas(p.net_price_with_additions ?? p.net_price);
    const pct = Number(text(p.tax_percentage));
    if (!(qty > 0) || unit === null) return { action: "review", externalOrderId: id, reason: "product without price or quantity" };
    if (Math.abs(pct - 0.15) > 1e-9) return { action: "review", externalOrderId: id, reason: `product tax ${pct * 100}%` };
    // Discounts: Zid's discounted_total is VAT-inclusive for the whole line.
    const discountedGross = toHalalas(p.discounted_total);
    const fullGross = Math.round(unit * qty * 1.15);
    const disc = discountedGross !== null && discountedGross < fullGross ? Math.round((fullGross - discountedGross) / 1.15) : 0;
    lines.push({ name: text(p.name).slice(0, 300) || "منتج", quantity: qty, unitPrice: unit, ...(disc > 0 ? { discount: disc } : {}), category: "S" });
  }
  if (lines.length === 0) return { action: "review", externalOrderId: id, reason: "no products" };
  // Shipping and other charges are the VAT-inclusive remainder of the order total.
  const remainder = total - linesTotalInclVat(lines);
  if (remainder > lines.length) lines.push({ name: "الشحن ورسوم الطلب", quantity: 1, unitPrice: Math.round(remainder / 1.15), category: "S" });
  const c = isObj(order.customer) ? order.customer : {};
  return { action: "issue", externalOrderId: id, orderNumber: text(order.code) || id, customerName: text(c.name) || null, lines, expectedTotalInclVat: total };
}

export const mapOrder = (platform: StorePlatform, body: unknown): MappedOrder => (platform === "salla" ? mapSallaOrder(body) : mapZidOrder(body));

/** Store id carried by the webhook, to check against the connection. / معرّف المتجر في الإشعار. */
export function storeIdOf(platform: StorePlatform, body: unknown): string | null {
  if (!isObj(body)) return null;
  if (platform === "salla") return text(body.merchant) || null;
  const order = isObj(body.order) ? body.order : body;
  return text(order.store_id) || null;
}
