import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { AppContext } from "../app.js";

/** ZATCA onboarding endpoints. / نقاط تسجيل وحدة الفوترة لدى الهيئة. */
export const egsRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  app.post("/onboard", { preHandler: ctx.requires("settings:manage"), config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req, reply) => {
    if (!ctx.onboarding) return reply.status(503).send({ error: "ONBOARDING_UNAVAILABLE" });
    const body = z.object({
      environment: z.enum(["sandbox", "simulation", "production"]),
      otp: z.string().regex(/^\d{6}$/),
      branchName: z.string().regex(/^[\p{L}\p{N} .-]{2,60}$/u),
      industry: z.string().regex(/^[\p{L}\p{N} .-]{2,60}$/u),
      city: z.string().regex(/^[\p{L}\p{N} .-]{2,60}$/u),
      invoiceTypes: z.enum(["1000", "0100", "1100"]).default("1100"),
    }).parse(req.body);
    const a = req.auth!;
    const egs = await ctx.onboarding.onboard(a.tenantId, body);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "egs.onboard", entity: "egs", entityId: egs.id, ip: req.ip, metadata: { environment: body.environment } });
    return { id: egs.id, status: egs.status, environment: egs.environment };
  });

  app.get("/", { preHandler: ctx.requires("invoice:read") }, async (req) => {
    const egs = await ctx.store.getActiveEgs(req.auth!.tenantId);
    return egs ? { id: egs.id, name: egs.name, status: egs.status, environment: egs.environment } : null;
  });

  /**
   * Run the compliance samples and, if all pass, switch the unit to its production CSID.
   * تشغيل نماذج فحص الامتثال ثم التحويل إلى شهادة الإنتاج عند نجاحها.
   */
  app.post("/activate", { preHandler: ctx.requires("settings:manage"), config: { rateLimit: { max: 3, timeWindow: "1 minute" } } }, async (req, reply) => {
    if (!ctx.activation) return reply.status(503).send({ error: "ACTIVATION_UNAVAILABLE" });
    const b = z.object({ invoiceTypes: z.enum(["1000", "0100", "1100"]).default("1100") }).parse(req.body ?? {});
    const profiles = [...(b.invoiceTypes[0] === "1" ? ["standard" as const] : []), ...(b.invoiceTypes[1] === "1" ? ["simplified" as const] : [])];
    const a = req.auth!;
    const r = await ctx.activation.activate(a.tenantId, profiles, ctx.now());
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "egs.activate", entity: "egs", entityId: r.egs.id, ip: req.ip, metadata: { activated: r.activated, failed: r.samples.filter((s) => !s.passed).length } });
    return reply.status(r.activated ? 200 : 422).send({ activated: r.activated, status: r.egs.status, samples: r.samples });
  });
};
