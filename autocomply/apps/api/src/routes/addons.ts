import { timingSafeEqual } from "node:crypto";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppContext } from "../app.js";
import { ADDON_CATALOG, addonTotal, buildFinancialReport, catalogItem } from "../services/addons.js";
import type { AddonOrderRecord } from "../store/modules-types.js";
import { idParam, isoDate, plainText } from "./schemas.js";

/**
 * Add-ons: catalog, ordering with gateway checkout, and delivery (the report is generated at
 * payment; consulting and courses are scheduled by the operations team through /v1/ops).
 * الخدمات الإضافية: الطلب والدفع والتسليم.
 */
const DAY = 86_400_000;

const consultingDetails = z.object({
  topic: plainText(1000),
  preferredTimes: z.array(plainText(100)).min(1).max(3),
  phone: z.string().regex(/^\+?\d{9,15}$/).optional(),
}).strict();
const reportDetails = z.object({ from: isoDate, to: isoDate }).strict();
const courseDetails = z.object({ attendees: z.array(plainText(120)).min(1).max(20) }).strict();

/** Public view: the report body is returned only by GET /orders/:id. / بدون محتوى التقرير. */
const summary = ({ result, tenantId: _t, ...o }: AddonOrderRecord) => ({ ...o, hasResult: result !== null && result !== undefined });

export const addonRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  const manage = [ctx.requires("billing:manage")];

  app.get("/catalog", { preHandler: ctx.requires("invoice:read") }, async () =>
    ADDON_CATALOG.map((i) => ({ ...i, priceWithVat: addonTotal(i.unitPrice, 1) })));

  app.post("/orders", { preHandler: manage, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = z.object({ sku: z.string().max(40), quantity: z.number().int().min(1).default(1), details: z.record(z.string(), z.unknown()) }).strict().parse(req.body);
    const item = catalogItem(body.sku);
    if (!item) return reply.status(404).send({ error: "UNKNOWN_SKU" });
    if (body.quantity > item.maxQuantity) return reply.status(400).send({ error: "QUANTITY", max: item.maxQuantity });
    let details: Record<string, unknown>;
    if (item.product === "consulting") details = consultingDetails.parse(body.details);
    else if (item.product === "course") {
      const d = courseDetails.parse(body.details);
      if (d.attendees.length !== body.quantity) return reply.status(400).send({ error: "ATTENDEES_COUNT" });
      details = d;
    } else {
      const d = reportDetails.parse(body.details);
      const today = ctx.now();
      if (d.from > d.to || d.to > today || d.to.getTime() - d.from.getTime() > 366 * DAY) return reply.status(400).send({ error: "REPORT_RANGE" });
      details = { from: d.from.toISOString().slice(0, 10), to: d.to.toISOString().slice(0, 10) };
    }
    const a = req.auth!;
    const amount = addonTotal(item.unitPrice, body.quantity);
    const order = await ctx.modules.createAddonOrder(a.tenantId, { userId: a.userId, product: item.product, sku: item.sku, quantity: body.quantity, unitPrice: item.unitPrice, amount, details });
    let session;
    try {
      session = await ctx.payments.createCheckout({
        amount, currency: "SAR", description: `${ctx.brandName ?? "AutoComply"} ${item.nameEn} x${body.quantity}`,
        reference: `addon:${a.tenantId}:${order.id}`, callbackUrl: `${ctx.publicAppUrl}/addons?order=${order.id}`,
      });
    } catch (e) {
      // No payment page: cancel so no unpayable order is left behind. / إلغاء الطلب عند تعذّر فتح الدفع.
      await ctx.modules.updateAddonOrder(a.tenantId, order.id, { status: "CANCELED" });
      req.log.error({ err: e, orderId: order.id }, "addon checkout failed");
      return reply.status(502).send({ error: "PAYMENT_GATEWAY_ERROR" });
    }
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "addon.order", entity: "addon_order", entityId: order.id, ip: req.ip, metadata: { sku: item.sku, quantity: body.quantity, amount } });
    return reply.status(201).send({ order: summary(order), url: session.url });
  });

  app.get("/orders", { preHandler: manage }, async (req) => ({ items: (await ctx.modules.listAddonOrders(req.auth!.tenantId)).map(summary) }));

  app.get("/orders/:id", { preHandler: manage }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const tid = req.auth!.tenantId;
    let order = await ctx.modules.getAddonOrder(tid, id);
    if (!order) return reply.status(404).send({ error: "NOT_FOUND" });
    // A paid report whose generation failed at webhook time is generated on first view.
    if (order.product === "report" && order.status === "PAID") {
      await fulfilReport(ctx, order);
      order = (await ctx.modules.getAddonOrder(tid, id))!;
    }
    const { tenantId: _t, ...rest } = order;
    return rest;
  });
};

/** Build and store the paid report. / إنشاء التقرير المدفوع وحفظه. */
export async function fulfilReport(ctx: AppContext, order: AddonOrderRecord) {
  const d = order.details as { from: string; to: string };
  const now = ctx.now();
  const report = await buildFinancialReport(ctx.store, ctx.modules, ctx.insights, order.tenantId, new Date(`${d.from}T00:00:00Z`), new Date(`${d.to}T00:00:00Z`), now);
  await ctx.modules.updateAddonOrder(order.tenantId, order.id, { status: "FULFILLED", result: report, fulfilledAt: now });
}

/**
 * Operations team endpoints (consulting and course scheduling), authenticated with OPS_API_TOKEN.
 * Disabled when the token is not configured. / واجهات فريق التشغيل لجدولة الاستشارات والدورات.
 */
export const opsRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  const token = ctx.opsApiToken;
  const authorized = (req: FastifyRequest) => {
    if (!token) return false;
    const given = Buffer.from(String(req.headers.authorization ?? ""));
    const want = Buffer.from(`Bearer ${token}`);
    return given.length === want.length && timingSafeEqual(given, want);
  };
  app.addHook("onRequest", async (req, reply) => {
    if (!authorized(req)) return reply.status(401).send({ error: "UNAUTHORIZED" });
  });

  app.get("/addons", async (req) => {
    const q = z.object({ product: z.enum(["consulting", "course", "report"]), status: z.enum(["PAID", "SCHEDULED"]).optional() }).parse(req.query);
    return { items: await ctx.modules.listAddonOrdersForOps(q.product, q.status ? [q.status] : ["PAID", "SCHEDULED"]) };
  });

  app.patch("/addons/:id", async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = z.object({ status: z.enum(["SCHEDULED", "FULFILLED", "CANCELED"]), opsNote: plainText(1000).nullable() }).strict().parse(req.body);
    const o = await ctx.modules.opsUpdateAddonOrder(id, { status: body.status, opsNote: body.opsNote, ...(body.status === "FULFILLED" ? { fulfilledAt: ctx.now() } : {}) });
    if (!o) return reply.status(404).send({ error: "NOT_FOUND" });
    await ctx.store.appendAudit(o.tenantId, { actorUserId: null, action: `addon.${body.status.toLowerCase()}`, entity: "addon_order", entityId: o.id, ip: req.ip, metadata: { by: "ops" } });
    return o;
  });
};
