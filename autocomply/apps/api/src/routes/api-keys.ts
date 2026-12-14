import { createHash, randomBytes } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { AppContext } from "../app.js";
import { idParam, plainText } from "./schemas.js";

/**
 * Integration API keys (Enterprise "API access"): a POS, online store or ERP issues e-invoices
 * with `Authorization: Bearer ak_live_…`. The key is shown once; only its SHA-256 is stored, and
 * it can only call /v1/invoices.
 * مفاتيح الربط: تُعرض مرة واحدة، وتُخزَّن تجزئتها فقط، وتقتصر على مسارات الفواتير.
 */
export const API_KEY_PREFIX = "ak_live_";
export const hashApiKey = (key: string) => createHash("sha256").update(key).digest("hex");

export const apiKeyRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  const manage = [ctx.requires("settings:manage"), ctx.entitled("api_access")];

  app.get("/", { preHandler: manage }, async (req) => ({ items: await ctx.modules.listApiKeys(req.auth!.tenantId) }));

  app.post("/", { preHandler: manage, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { name } = z.object({ name: plainText(80) }).strict().parse(req.body);
    const a = req.auth!;
    const key = `${API_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
    const rec = await ctx.modules.createApiKey(a.tenantId, { name, prefix: key.slice(0, 14), keyHash: hashApiKey(key), createdBy: a.userId });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "apikey.create", entity: "api_key", entityId: rec.id, ip: req.ip, metadata: { name } });
    return reply.status(201).send({ ...rec, key, noteAr: "انسخ المفتاح الآن؛ لن يُعرض مرة أخرى." });
  });

  app.delete("/:id", { preHandler: manage }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const a = req.auth!;
    if (!(await ctx.modules.revokeApiKey(a.tenantId, id, ctx.now()))) return reply.status(404).send({ error: "NOT_FOUND" });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "apikey.revoke", entity: "api_key", entityId: id, ip: req.ip });
    return reply.status(204).send();
  });
};
