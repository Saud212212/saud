import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  buildVatReturn, computeWithholding, halalas, computeZakat, estimateZakatBase, isValidVatNumber, monthlyWithholding, simulateVat,
  WHT_LABELS_AR, WHT_RATES_BP, type WhtPaymentType,
} from "@autocomply/compliance-core";
import { parseInvoiceText, parseZatcaQr } from "@autocomply/ai";
import type { AppContext } from "../app.js";
import { DomainError } from "../services/invoicing.js";
import { idParam, isoDate, monthRange, nonNegSar, periodSchema, plainText, sar } from "./schemas.js";

const WHT_TYPES = Object.keys(WHT_RATES_BP) as [WhtPaymentType, ...WhtPaymentType[]];

/**
 * Tax & zakat: VAT return draft, what-if simulator, purchases (input VAT) with OCR/QR capture,
 * withholding tax and zakat estimate.
 * الضريبة والزكاة: مسودة الإقرار والمحاكاة والمشتريات وقراءتها آلياً والاستقطاع والزكاة.
 */
export const taxRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  const read = [ctx.requires("tax:read"), ctx.entitled("vat")];
  const write = [ctx.requires("tax:write"), ctx.entitled("vat")];

  const periodBounds = async (tenantId: string, q: { period?: "current" | "previous" | undefined; from?: Date | undefined; to?: Date | undefined }) => {
    if (q.from && q.to) {
      if (q.to <= q.from) throw new DomainError("INVALID_RANGE", 400, "to must be after from");
      return { from: q.from, to: q.to, dueDate: null as Date | null };
    }
    const settings = await ctx.modules.getSettings(tenantId);
    const p = ctx.insights.vatPeriod(ctx.now(), settings, q.period ?? "current");
    return { from: p.periodStart, to: new Date(p.periodEnd.getTime() + 86_400_000), dueDate: p.dueDate };
  };
  const rangeQuery = z.object({ period: z.enum(["current", "previous"]).optional(), from: isoDate.optional(), to: isoDate.optional() });

  app.get("/vat-return", { preHandler: read }, async (req) => {
    const q = rangeQuery.extend({ corrections: sar.optional(), creditCarriedForward: nonNegSar.optional() }).parse(req.query);
    const tid = req.auth!.tenantId;
    const r = await periodBounds(tid, q);
    const [sales, purchases] = await Promise.all([ctx.modules.listSalesLines(tid, r.from, r.to), ctx.modules.listPurchases(tid, r.from, r.to)]);
    try {
      const draft = buildVatReturn(sales, purchases, { ...(q.corrections !== undefined ? { corrections: q.corrections } : {}), ...(q.creditCarriedForward !== undefined ? { creditCarriedForward: q.creditCarriedForward } : {}) });
      return { periodStart: r.from, periodEnd: new Date(r.to.getTime() - 86_400_000), dueDate: r.dueDate, ...draft, disclaimer: "Draft for review; file and pay on the ZATCA portal." };
    } catch (e) {
      if (e instanceof RangeError) throw new DomainError("CORRECTION_TOO_LARGE", 422, e.message);
      throw e;
    }
  });

  app.post("/vat-simulate", { preHandler: read }, async (req) => {
    const b = z.object({
      period: z.enum(["current", "previous"]).default("current"),
      salesChangePct: z.number().min(-100).max(1000).default(0),
      extraDomesticPurchases: nonNegSar.default(halalas(0)),
      registeredSupplierSharePct: z.number().min(0).max(100).default(100),
    }).strict().parse(req.body);
    const tid = req.auth!.tenantId;
    const r = await periodBounds(tid, { period: b.period });
    const [sales, purchases] = await Promise.all([ctx.modules.listSalesLines(tid, r.from, r.to), ctx.modules.listPurchases(tid, r.from, r.to)]);
    return simulateVat(sales, purchases, { salesChangePct: b.salesChangePct, extraDomesticPurchases: b.extraDomesticPurchases, registeredSupplierSharePct: b.registeredSupplierSharePct });
  });

  // ---- Purchases / المشتريات ----
  const purchaseSchema = z.object({
    supplierName: plainText(200),
    supplierVatNumber: z.string().refine(isValidVatNumber, "Invalid VAT number").nullable().default(null),
    invoiceNumber: z.string().max(60).nullable().default(null),
    issueDate: isoDate,
    type: z.enum(["DOMESTIC", "IMPORT_CUSTOMS", "IMPORT_REVERSE_CHARGE"]).default("DOMESTIC"),
    category: z.enum(["S", "Z", "E", "O"]).default("S"),
    netAmount: nonNegSar,
    vatAmount: nonNegSar,
    source: z.enum(["MANUAL", "OCR", "QR"]).default("MANUAL"),
  }).strict();

  app.get("/purchases", { preHandler: read }, async (req) => {
    const q = rangeQuery.parse(req.query);
    const tid = req.auth!.tenantId;
    const r = await periodBounds(tid, q);
    return { items: await ctx.modules.listPurchases(tid, r.from, r.to) };
  });

  app.post("/purchases", { preHandler: write }, async (req, reply) => {
    const b = purchaseSchema.parse(req.body);
    // Input VAT is recoverable only with a tax invoice from a VAT-registered supplier.
    // ضريبة المدخلات قابلة للخصم فقط بفاتورة ضريبية من مورد مسجل.
    const deductible = b.type !== "DOMESTIC" || (b.category === "S" && !!b.supplierVatNumber);
    if (b.category !== "S" && b.vatAmount > 0) throw new DomainError("VAT_ON_NON_STANDARD", 422, "Zero-rated / exempt purchases carry no VAT");
    const a = req.auth!;
    const p = await ctx.modules.createPurchase(a.tenantId, { ...b, deductible });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "purchase.create", entity: "purchase", entityId: p.id, ip: req.ip });
    return reply.status(201).send(p);
  });

  app.delete("/purchases/:id", { preHandler: write }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const a = req.auth!;
    if (!(await ctx.modules.deletePurchase(a.tenantId, id))) return reply.status(404).send({ error: "NOT_FOUND" });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "purchase.delete", entity: "purchase", entityId: id, ip: req.ip });
    return reply.status(204).send();
  });

  /**
   * Read a supplier invoice from its ZATCA QR payload or an image (OCR). Returns the extracted
   * fields for the user to confirm; nothing is saved.
   * قراءة فاتورة مورد من رمز QR أو صورة، وإرجاع الحقول للتأكيد قبل الحفظ.
   */
  app.post("/purchases/capture", { preHandler: [ctx.requires("tax:write"), ctx.entitled("ai_assistant")], bodyLimit: 8 * 1024 * 1024, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (req) => {
    const b = z.union([
      z.object({ qr: z.string().min(10).max(2_000) }).strict(),
      z.object({ imageBase64: z.string().min(100).max(7 * 1024 * 1024), mimeType: z.enum(["image/png", "image/jpeg", "image/tiff"]) }).strict(),
    ]).parse(req.body);
    if ("qr" in b) {
      try {
        return parseZatcaQr(b.qr);
      } catch {
        throw new DomainError("QR_INVALID", 422, "Not a ZATCA QR payload");
      }
    }
    if (!ctx.ocr) throw new DomainError("OCR_UNAVAILABLE", 503, "OCR engine is not configured");
    const img = Buffer.from(b.imageBase64, "base64");
    const magic = img.subarray(0, 4).toString("hex");
    const ok = (b.mimeType === "image/png" && magic === "89504e47") || (b.mimeType === "image/jpeg" && magic.startsWith("ffd8")) || (b.mimeType === "image/tiff" && (magic === "49492a00" || magic === "4d4d002a"));
    if (!ok) throw new DomainError("IMAGE_INVALID", 422, "File content does not match its type");
    return parseInvoiceText(await ctx.ocr.recognize(img, b.mimeType));
  });

  // ---- Withholding tax / الاستقطاع ----
  app.get("/wht/types", { preHandler: read }, async () => WHT_TYPES.map((t) => ({ type: t, rateBp: WHT_RATES_BP[t], labelAr: WHT_LABELS_AR[t] })));

  app.get("/wht", { preHandler: read }, async (req) => {
    const { period } = z.object({ period: periodSchema }).parse(req.query);
    const r = monthRange(period);
    const items = await ctx.modules.listWhtPayments(req.auth!.tenantId, r.from, r.to);
    const [y, m] = period.split("-").map(Number) as [number, number];
    const m2 = monthlyWithholding(items.map((i) => ({ type: i.type as WhtPaymentType, amount: halalas(i.amount), paidAt: i.paidAt, relatedParty: i.relatedParty, ...(i.treatyRateBp !== null ? { treatyRateBp: i.treatyRateBp } : {}) })), { year: y, month: m });
    return { items, totalPaid: m2.totalPaid, totalTax: m2.totalTax, dueDate: m2.dueDate };
  });

  app.post("/wht", { preHandler: write }, async (req, reply) => {
    const b = z.object({
      payeeName: plainText(200), country: z.string().regex(/^[A-Z]{2}$/).refine((c) => c !== "SA", "WHT applies to non-residents"),
      type: z.enum(WHT_TYPES), relatedParty: z.boolean().default(false), treatyRateBp: z.number().int().min(0).max(2000).nullable().default(null),
      amount: nonNegSar, paidAt: isoDate,
    }).strict().parse(req.body);
    const r = computeWithholding({ type: b.type, amount: b.amount, relatedParty: b.relatedParty, paidAt: b.paidAt, ...(b.treatyRateBp !== null ? { treatyRateBp: b.treatyRateBp } : {}) });
    const a = req.auth!;
    const p = await ctx.modules.createWhtPayment(a.tenantId, { ...b, tax: r.tax });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "wht.create", entity: "wht", entityId: p.id, ip: req.ip });
    return reply.status(201).send({ ...p, rateBp: r.rateBp, dueDate: r.dueDate });
  });

  // ---- Zakat / الزكاة ----
  app.post("/zakat-estimate", { preHandler: read }, async (req) => {
    const b = z.object({
      paidUpCapital: nonNegSar, retainedEarnings: sar, statutoryReserves: nonNegSar, provisionsBeginningOfYear: nonNegSar, longTermLiabilities: nonNegSar,
      adjustedNetProfit: sar, netFixedAssets: nonNegSar, longTermInvestments: nonNegSar, accumulatedLosses: nonNegSar,
    }).strict().parse(req.body);
    const settings = await ctx.modules.getSettings(req.auth!.tenantId);
    const base = estimateZakatBase(b);
    return { ...base, calendar: settings.zakatCalendar, zakat: computeZakat(base.zakatBase, settings.zakatCalendar), disclaimer: "Planning estimate; the filed base follows ZATCA Zakat Regulations." };
  });
};
