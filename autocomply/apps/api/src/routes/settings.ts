import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { AppContext } from "../app.js";
import { isSafeWebhookUrl } from "../services/notifier.js";
import { isoDate, sar } from "./schemas.js";

const threshold = z.union([z.number().min(0).max(100), z.object({ a: z.number().min(-100).max(100), b: z.number().min(-100).max(100) })]);

/** Tenant compliance settings. / إعدادات الامتثال. */
export const settingsRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  app.get("/", { preHandler: ctx.requires("invoice:read") }, async (req) => ctx.modules.getSettings(req.auth!.tenantId));

  app.put("/", { preHandler: ctx.requires("settings:manage") }, async (req) => {
    const b = z.object({
      vatFrequency: z.enum(["MONTHLY", "QUARTERLY"]).optional(),
      zakatCalendar: z.enum(["HIJRI", "GREGORIAN"]).optional(),
      nitaqatThresholds: z.object({ LOW_GREEN: threshold, MID_GREEN: threshold, HIGH_GREEN: threshold, PLATINUM: threshold }).nullable().optional(),
      nitaqatActivity: z.string().max(200).nullable().optional(),
      salaryDueDay: z.number().int().min(1).max(28).optional(),
      molEstablishmentId: z.string().regex(/^[\d-]{1,20}$/).nullable().optional(),
      alertWebhookUrl: z.string().max(500).refine(isSafeWebhookUrl, "Must be a public https URL").nullable().optional(),
      bankOpeningBalance: sar.optional(),
      bankBalanceAt: isoDate.nullable().optional(),
    }).strict().parse(req.body);
    const a = req.auth!;
    const patch = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined));
    const updated = await ctx.modules.updateSettings(a.tenantId, patch);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "settings.update", entity: "settings", entityId: null, ip: req.ip, metadata: { keys: Object.keys(patch) } });
    return updated;
  });
};
