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
};
