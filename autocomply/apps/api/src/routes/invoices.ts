import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { fromSar, isValidVatNumber } from "@autocomply/compliance-core";
import type { AppContext } from "../app.js";
import { buildZip, csvCell } from "../services/zip.js";

/** Most invoices one export may hold; ask for a shorter period beyond it. / الحد الأعلى للتصدير. */
export const EXPORT_LIMIT = 2000;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).transform((v, c) => {
  const d = new Date(`${v}T00:00:00+03:00`); // Riyadh calendar days / أيام بتوقيت الرياض
  if (Number.isNaN(d.getTime())) { c.addIssue({ code: "custom", message: "Invalid date" }); return z.NEVER; }
  return d;
});
const sarText = (h: number) => (h / 100).toFixed(2);

const sar = z.union([z.string(), z.number()]).transform((v, c) => {
  try {
    return fromSar(v);
  } catch {
    c.addIssue({ code: "custom", message: "Invalid SAR amount (max 2 decimals)" });
    return z.NEVER;
  }
});

const addressSchema = z.object({
  street: z.string().min(1).max(200), buildingNumber: z.string().regex(/^\d{4}$/), citySubdivision: z.string().min(1).max(100),
  city: z.string().min(1).max(100), postalZone: z.string().regex(/^\d{5}$/), countryCode: z.string().regex(/^[A-Z]{2}$/).default("SA"),
});

export const createInvoiceSchema = z.object({
  profile: z.enum(["standard", "simplified"]),
  kind: z.enum(["invoice", "credit_note", "debit_note"]).default("invoice"),
  buyer: z.object({
    registrationName: z.string().trim().min(1).max(200),
    vatNumber: z.string().refine(isValidVatNumber, "Invalid VAT number").optional(),
    address: addressSchema.optional(),
  }).optional(),
  lines: z.array(z.object({
    name: z.string().trim().min(1).max(300),
    quantity: z.number().positive().max(1e9),
    unitPrice: sar,
    discount: sar.optional(),
    category: z.enum(["S", "Z", "E", "O"]).default("S"),
    exemptionReasonCode: z.string().regex(/^VATEX-SA-[A-Z0-9-]+$/).optional(),
    exemptionReason: z.string().max(300).optional(),
  })).min(1).max(500),
  billingReferenceId: z.string().max(100).optional(),
  noteReason: z.string().max(500).optional(),
  paymentMeansCode: z.enum(["10", "30", "42", "48", "1"]).optional(),
});

/**
 * Invoices: issue (sign + submit), list, read, download XML, create payment link.
 * الفواتير: الإصدار والاستعراض وتنزيل XML وإنشاء رابط دفع.
 */
export const invoiceRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  app.post("/", { preHandler: ctx.requires("invoice:submit") }, async (req, reply) => {
    const body = createInvoiceSchema.parse(req.body);
    const a = req.auth!;
    const inv = await ctx.invoicing.issue(a.tenantId, body);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "invoice.issue", entity: "invoice", entityId: inv.id, ip: req.ip, metadata: { status: inv.status, number: inv.number } });
    return reply.status(201).send(inv);
  });

  app.get("/", { preHandler: ctx.requires("invoice:read") }, async (req) => {
    const q = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), offset: z.coerce.number().int().min(0).default(0) }).parse(req.query);
    return { items: await ctx.store.listInvoices(req.auth!.tenantId, q.limit, q.offset) };
  });

  /**
   * Export invoices of a period as ZIP: every signed XML plus invoices.csv. For the tax authority,
   * an auditor, or moving to another provider. / تصدير فواتير فترة: ملفات XML الموقعة وملخص CSV.
   */
  app.get("/export", { preHandler: ctx.requires("invoice:read"), config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const q = z.object({ from: day, to: day }).parse(req.query);
    const { from: fromDay, to: toDay } = req.query as { from: string; to: string }; // validated above
    const to = new Date(q.to.getTime() + 86_400_000); // inclusive end day
    if (q.from >= to || to.getTime() - q.from.getTime() > 367 * 86_400_000) return reply.status(400).send({ error: "EXPORT_RANGE", message: "Choose up to one year" });
    const a = req.auth!;
    const rows = await ctx.modules.listInvoicesForExport(a.tenantId, q.from, to, EXPORT_LIMIT + 1);
    if (rows.length > EXPORT_LIMIT) return reply.status(413).send({ error: "EXPORT_TOO_LARGE", limit: EXPORT_LIMIT });
    const head = ["number", "uuid", "issued_at", "profile", "kind", "status", "customer", "billing_reference", "total_excl_vat_sar", "vat_sar", "total_incl_vat_sar", "paid_sar"];
    const csv = [head.map(csvCell).join(","), ...rows.map((r) => [
      r.number, r.uuid, r.issuedAt.toISOString(), r.profile, r.kind, r.status, r.customerName, r.billingReference,
      sarText(r.totalExclVat), sarText(r.totalVat), sarText(r.totalInclVat), sarText(r.amountPaid),
    ].map(csvCell).join(","))].join("\r\n");
    const safe = (n: string) => n.replace(/[^A-Za-z0-9._-]/g, "_");
    const zip = buildZip([
      { name: "invoices.csv", data: `\uFEFF${csv}\r\n` }, // BOM: Excel reads Arabic correctly
      ...rows.map((r) => ({ name: `xml/${safe(r.number)}_${r.uuid}.xml`, data: r.xml, modified: r.issuedAt })),
    ]);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "invoice.export", entity: "invoice", entityId: null, ip: req.ip, metadata: { from: fromDay, to: toDay, count: rows.length } });
    const name = `invoices_${fromDay}_${toDay}.zip`;
    return reply.type("application/zip").header("Content-Disposition", `attachment; filename="${name}"`).send(zip);
  });

  /** How many final invoices are in the write-once archive. / حالة الأرشفة. */
  app.get("/archive-status", { preHandler: ctx.requires("invoice:read") }, async (req) => ctx.modules.archiveBacklog(req.auth!.tenantId));

  app.get("/:id", { preHandler: ctx.requires("invoice:read") }, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const inv = await ctx.store.getInvoice(req.auth!.tenantId, id);
    return inv ?? reply.status(404).send({ error: "NOT_FOUND" });
  });

  /** Lines, buyer and references for the printable invoice. / بيانات الفاتورة للطباعة. */
  app.get("/:id/detail", { preHandler: ctx.requires("invoice:read") }, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const tid = req.auth!.tenantId;
    const [inv, detail, tenant] = await Promise.all([ctx.store.getInvoice(tid, id), ctx.modules.getInvoiceDetail(tid, id), ctx.store.getTenant(tid)]);
    if (!inv || !detail || !tenant) return reply.status(404).send({ error: "NOT_FOUND" });
    return { ...inv, ...detail, seller: { name: tenant.legalNameAr, vatNumber: tenant.vatNumber, crNumber: tenant.crNumber, address: tenant.address } };
  });

  app.get("/:id/xml", { preHandler: ctx.requires("invoice:read") }, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const xml = await ctx.store.getInvoiceXml(req.auth!.tenantId, id);
    if (!xml) return reply.status(404).send({ error: "NOT_FOUND" });
    return reply.type("application/xml; charset=utf-8").header("Content-Disposition", `attachment; filename="${id}.xml"`).send(xml);
  });

  app.post("/:id/payment-link", { preHandler: ctx.requires("payment:write") }, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const a = req.auth!;
    const inv = await ctx.store.getInvoice(a.tenantId, id);
    if (!inv) return reply.status(404).send({ error: "NOT_FOUND" });
    const outstanding = inv.totalInclVat - inv.amountPaid;
    if (inv.kind !== "invoice" || outstanding <= 0 || inv.status === "REJECTED") return reply.status(409).send({ error: "NOT_PAYABLE" });
    const session = await ctx.payments.createCheckout({
      amount: outstanding, currency: "SAR", description: `Invoice ${inv.number}`, reference: `inv:${a.tenantId}:${inv.id}`,
      callbackUrl: `${ctx.publicAppUrl}/invoices/${inv.id}?paid=1`,
    });
    return { url: session.url, amount: outstanding };
  });
};
