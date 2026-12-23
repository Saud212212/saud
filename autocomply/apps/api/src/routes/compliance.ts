import type { FastifyPluginAsync } from "fastify";
import type { AppContext } from "../app.js";

/**
 * Cross-module alerts and the compliance health score (0–100) with every deduction listed.
 * التنبيهات الموحدة ومؤشر صحة الامتثال مع تفصيل كل خصم.
 */
export const complianceRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  app.get("/overview", { preHandler: ctx.requires("invoice:read") }, async (req) => {
    const now = ctx.now();
    const tid = req.auth!.tenantId;
    const snap = await ctx.insights.snapshot(tid, now);
    const alerts = await ctx.insights.alerts(tid, now, snap);
    return {
      health: ctx.insights.health(snap, alerts, now),
      alerts,
      vat: { periodStart: snap.vat.periodStart, periodEnd: snap.vat.periodEnd, dueDate: snap.vat.dueDate, netVatDue: snap.vatReturn.netVatDue },
      nitaqat: { ratePct: snap.nitaqat.ratePct, band: snap.nitaqat.band, workers: snap.nitaqat.totalWorkers },
      employees: snap.active.length,
    };
  });
};
