import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { AppContext } from "../app.js";
import { decryptSecret, encryptSecret } from "../crypto.js";
import { DomainError } from "../services/invoicing.js";
import { linesTotalInclVat, mapOrder, storeIdOf } from "../services/stores.js";
import { idParam, plainText } from "./schemas.js";

/**
 * E-commerce connectors (Salla, Zid). Each connection has its own webhook URL; a paid order becomes
 * a ZATCA simplified invoice exactly once. Salla webhooks are HMAC-SHA256 signed (X-Salla-Signature);
 * Zid webhooks carry the HTTP Basic credentials set when the webhook was registered.
 * ربط المتاجر الإلكترونية: كل طلب مدفوع يتحول إلى فاتورة مبسطة مرة واحدة فقط.
 */
const ZID_USER = "autocomply";

const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export const storeRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  const manage = [ctx.requires("settings:manage")];
  const read = [ctx.requires("invoice:read")];
  const webhookUrl = (id: string) => `${ctx.publicApiUrl ?? "http://localhost:4000"}/v1/integrations/stores/${id}/webhook`;

  app.get("/", { preHandler: read }, async (req) => ({
    items: (await ctx.modules.listStoreConnections(req.auth!.tenantId)).map((c) => ({ ...c, webhookUrl: webhookUrl(c.id) })),
  }));

  app.post("/", { preHandler: manage, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = z.object({
      platform: z.enum(["salla", "zid"]),
      name: plainText(80),
      externalStoreId: z.string().regex(/^\d{1,20}$/).optional(),
      /** Salla: the webhook signing secret from the Salla Partners dashboard. */
      secret: z.string().min(16).max(200).optional(),
    }).strict().parse(req.body);
    if (body.platform === "salla" && !body.secret) return reply.status(400).send({ error: "SECRET_REQUIRED" });
    const secret = body.platform === "zid" ? randomBytes(24).toString("base64url") : body.secret!;
    const a = req.auth!;
    const rec = await ctx.modules.createStoreConnection(a.tenantId, {
      platform: body.platform, name: body.name, externalStoreId: body.externalStoreId ?? null, secretEnc: encryptSecret(secret, ctx.secretsKey),
    });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "store.connect", entity: "store_connection", entityId: rec.id, ip: req.ip, metadata: { platform: body.platform } });
    return reply.status(201).send({
      ...rec,
      webhookUrl: webhookUrl(rec.id),
      ...(body.platform === "zid"
        ? { basicAuth: { username: ZID_USER, password: secret }, noteAr: "سجّل الويب هوك في زد بهذا الرابط واسم المستخدم وكلمة المرور (للأحداث order.create و order.payment_status.update). كلمة المرور لن تظهر مرة أخرى." }
        : { noteAr: "أضف هذا الرابط في إعدادات الويب هوك لتطبيقك في سلة لأحداث الطلبات (order.created و order.updated)." }),
    });
  });

  app.delete("/:id", { preHandler: manage }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const a = req.auth!;
    if (!(await ctx.modules.deleteStoreConnection(a.tenantId, id))) return reply.status(404).send({ error: "NOT_FOUND" });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "store.disconnect", entity: "store_connection", entityId: id, ip: req.ip });
    return reply.status(204).send();
  });

  app.get("/:id/orders", { preHandler: read }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }).parse(req.query);
    return { items: await ctx.modules.listStoreOrders(req.auth!.tenantId, id, limit) };
  });

  /** Store webhook (no user session: authenticated by signature / basic auth). / إشعار المتجر. */
  app.post("/:id/webhook", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (req, reply) => {
    const parsed = idParam.safeParse(req.params);
    const conn = parsed.success ? await ctx.modules.findStoreConnection(parsed.data.id) : null;
    if (!conn) return reply.status(404).send({ error: "NOT_FOUND" });
    const secret = decryptSecret(conn.secretEnc, ctx.secretsKey);
    const raw = req.rawBody ?? "";
    const authentic = conn.platform === "salla"
      ? safeEq(createHmac("sha256", secret).update(raw).digest("hex"), String(req.headers["x-salla-signature"] ?? "").toLowerCase())
      : safeEq(`Basic ${Buffer.from(`${ZID_USER}:${secret}`).toString("base64")}`, String(req.headers.authorization ?? ""));
    if (!authentic) return reply.status(401).send({ error: "UNAUTHORIZED" });
    const storeId = storeIdOf(conn.platform, req.body);
    if (conn.externalStoreId && storeId && storeId !== conn.externalStoreId) return reply.status(401).send({ error: "STORE_MISMATCH" });

    const t = conn.tenantId;
    await ctx.modules.touchStoreConnection(conn.id, ctx.now());
    const m = mapOrder(conn.platform, req.body);
    if (m.action === "ignore") return reply.status(202).send({ ignored: m.reason });
    if (m.action === "review" && m.refund) {
      await ctx.modules.flagStoreOrder(t, conn.id, m.externalOrderId, m.reason);
      return { status: "REVIEW" };
    }
    if (!(await ctx.modules.claimStoreOrder(t, conn.id, m.externalOrderId))) return { duplicate: true };
    const finish = (status: "ISSUED" | "WAITING" | "REVIEW" | "FAILED", reason: string | null, invoiceId: string | null = null, orderNumber: string | null = null) =>
      ctx.modules.finishStoreOrder(t, conn.id, m.externalOrderId, { status, reason, invoiceId, orderNumber });

    if (m.action === "wait") {
      await finish("WAITING", m.reason);
      return { status: "WAITING" };
    }
    if (m.action === "review") {
      await finish("REVIEW", m.reason);
      return { status: "REVIEW" };
    }
    const ours = linesTotalInclVat(m.lines);
    if (Math.abs(ours - m.expectedTotalInclVat) > Math.max(1, m.lines.length)) {
      await finish("REVIEW", `total mismatch: store ${m.expectedTotalInclVat} vs computed ${ours} halalas`, null, m.orderNumber);
      return { status: "REVIEW" };
    }
    try {
      const inv = await ctx.invoicing.issue(t, { profile: "simplified", kind: "invoice", lines: m.lines });
      await finish("ISSUED", null, inv.id, m.orderNumber);
      await ctx.store.appendAudit(t, { actorUserId: null, action: "store.invoice", entity: "invoice", entityId: inv.id, ip: req.ip, metadata: { platform: conn.platform, order: m.orderNumber } });
      return { status: "ISSUED", invoiceId: inv.id };
    } catch (e) {
      await finish("FAILED", e instanceof DomainError ? e.code : "INTERNAL", null, m.orderNumber);
      if (e instanceof DomainError) return reply.status(202).send({ status: "FAILED", error: e.code });
      throw e;
    }
  });
};
