import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { PLAN_IDS, PLANS, priceWithVat, type PlanId } from "@autocomply/auth";
import { platformFee, WebhookAuthError, type PaymentProvider } from "@autocomply/payments";
import type { AppContext } from "../app.js";
import { fulfilReport } from "./addons.js";

const BILLING_PERIOD_MS = 30 * 86_400_000;

/**
 * Plans, subscription checkout and the payment-provider webhook.
 * الخطط والاشتراك وإشعارات بوابة الدفع.
 */
export const billingRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  app.get("/billing/plans", async () =>
    PLAN_IDS.map((id) => {
      const p = PLANS[id];
      return { id, nameAr: p.nameAr, nameEn: p.nameEn, monthlyPrice: p.monthlyPrice, monthlyPriceWithVat: priceWithVat(id), maxEmployees: p.maxEmployees, maxInvoicesPerMonth: p.maxInvoicesPerMonth, features: [...p.features] };
    }),
  );

  app.post("/billing/checkout", { preHandler: ctx.requires("billing:manage") }, async (req) => {
    const { plan } = z.object({ plan: z.enum(PLAN_IDS) }).parse(req.body);
    const a = req.auth!;
    const session = await ctx.payments.createCheckout({
      amount: priceWithVat(plan), currency: "SAR", description: `${ctx.brandName ?? "AutoComply"} ${PLANS[plan].nameEn} — monthly`,
      reference: `sub:${a.tenantId}:${plan}`, callbackUrl: `${ctx.publicAppUrl}/billing?status=done`,
    });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "billing.checkout", entity: "subscription", entityId: null, ip: req.ip, metadata: { plan } });
    return { url: session.url };
  });

  /**
   * Gateway webhooks. `/webhooks/payments` is the default gateway; `/webhooks/payments/:provider`
   * serves any configured one (tap, hyperpay, moyasar).
   * استقبال إشعارات بوابات الدفع.
   */
  const gateways = new Map([ctx.payments, ...(ctx.extraPaymentProviders ?? [])].map((p) => [p.name, p]));
  const handle = async (provider: PaymentProvider, req: FastifyRequest, reply: FastifyReply) => {
    let event;
    try {
      event = provider.parseWebhook(req.rawBody ?? "", req.headers as Record<string, string | undefined>);
    } catch (e) {
      if (e instanceof WebhookAuthError) return reply.status(401).send({ error: "UNAUTHORIZED" });
      throw e;
    }
    if (event.status !== "PAID" || !event.reference) return reply.status(202).send({ ignored: true });
    if (!(await ctx.store.claimWebhookEvent(`${event.providerPaymentId}:${event.status}`, provider.name))) return { duplicate: true };
    const [kind, tenantId, target] = event.reference.split(":");
    if (!tenantId || !target || !/^[0-9a-f-]{36}$/i.test(tenantId)) return reply.status(202).send({ ignored: true });

    if (kind === "sub") {
      const plan = target as PlanId;
      // Never trust the amount implicitly: it must equal the plan price. / التحقق من المبلغ.
      if (!PLAN_IDS.includes(plan) || event.amount !== priceWithVat(plan)) return reply.status(202).send({ ignored: true, reason: "amount_mismatch" });
      const current = await ctx.store.getSubscription(tenantId);
      if (!current) return reply.status(202).send({ ignored: true });
      const base = Math.max(ctx.now().getTime(), current.status === "ACTIVE" ? current.currentPeriodEnd.getTime() : 0);
      await ctx.store.updateSubscription(tenantId, { planId: plan, status: "ACTIVE", currentPeriodEnd: new Date(base + BILLING_PERIOD_MS) });
      await ctx.store.appendAudit(tenantId, { actorUserId: null, action: "billing.paid", entity: "subscription", entityId: null, ip: req.ip, metadata: { plan, amount: event.amount } });
      return { ok: true };
    }
    if (kind === "inv") {
      const inv = await ctx.store.getInvoice(tenantId, target);
      if (!inv) return reply.status(202).send({ ignored: true });
      await ctx.store.recordInvoicePayment(tenantId, inv.id, {
        provider: provider.name, providerPaymentId: event.providerPaymentId, amount: event.amount, platformFee: platformFee(event.amount),
        method: event.method, receivedAt: event.occurredAt,
      });
      await ctx.store.appendAudit(tenantId, { actorUserId: null, action: "invoice.paid", entity: "invoice", entityId: inv.id, ip: req.ip, metadata: { amount: event.amount } });
      return { ok: true };
    }
    if (kind === "addon") {
      const order = await ctx.modules.getAddonOrder(tenantId, target);
      // The paid amount must equal what was ordered. / المبلغ يجب أن يطابق الطلب.
      if (!order || event.amount !== order.amount) return reply.status(202).send({ ignored: true, reason: "amount_mismatch" });
      if (!(await ctx.modules.markAddonPaid(tenantId, order.id, event.providerPaymentId, ctx.now()))) return { duplicate: true };
      await ctx.store.appendAudit(tenantId, { actorUserId: null, action: "addon.paid", entity: "addon_order", entityId: order.id, ip: req.ip, metadata: { sku: order.sku, amount: event.amount } });
      if (order.product === "report") {
        // Generated now; if it fails, the order stays PAID and is generated on first view.
        await fulfilReport(ctx, { ...order, status: "PAID" }).catch((e: unknown) => req.log.error({ err: e, orderId: order.id }, "report generation failed"));
      }
      return { ok: true };
    }
    return reply.status(202).send({ ignored: true });
  };

  app.post("/webhooks/payments", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, (req, reply) => handle(ctx.payments, req, reply));
  app.post("/webhooks/payments/:provider", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, (req, reply) => {
    const provider = gateways.get((req.params as { provider: string }).provider);
    if (!provider) return reply.status(404).send({ error: "UNKNOWN_PROVIDER" });
    return handle(provider, req, reply);
  });
};
