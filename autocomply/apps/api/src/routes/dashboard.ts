import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { isSubscriptionActive, PLANS } from "@autocomply/auth";
import { daysUntil, vatDeadline, zakatDeadline } from "@autocomply/compliance-core";
import type { AppContext } from "../app.js";

/**
 * Compliance health score (0–100) — transparent, rule-based deductions.
 * مؤشر صحة الامتثال (0–100) بخصومات واضحة.
 */
export function complianceScore(i: { egsOnboarded: boolean; rejected: number; pendingRetry: number; subscriptionActive: boolean; vatDaysLeft: number }) {
  const findings: { code: string; points: number }[] = [];
  if (!i.egsOnboarded) findings.push({ code: "EGS_NOT_ONBOARDED", points: 30 });
  if (i.rejected > 0) findings.push({ code: "REJECTED_INVOICES", points: Math.min(30, i.rejected * 10) });
  if (i.pendingRetry > 0) findings.push({ code: "UNREPORTED_INVOICES", points: 15 });
  if (!i.subscriptionActive) findings.push({ code: "SUBSCRIPTION_INACTIVE", points: 10 });
  if (i.vatDaysLeft >= 0 && i.vatDaysLeft <= 3) findings.push({ code: "VAT_RETURN_DUE_SOON", points: 5 });
  return { score: Math.max(0, 100 - findings.reduce((s, f) => s + f.points, 0)), findings };
}

/**
 * Fill the last `months` calendar months (oldest first), zeros where there were no invoices.
 * سلسلة الأشهر الأخيرة مع أصفار للأشهر الخالية.
 */
export function fillMonths<T extends { month: string }>(rows: T[], now: Date, months: number, empty: (month: string) => T): T[] {
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  return Array.from({ length: months }, (_, k) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1 - k), 1));
    const key = d.toISOString().slice(0, 7);
    return byMonth.get(key) ?? empty(key);
  });
}

export const dashboardRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  /** Monthly series for charts (amounts in halalas). / بيانات الرسوم البيانية الشهرية. */
  app.get("/series", { preHandler: ctx.requires("invoice:read") }, async (req) => {
    const { months } = z.object({ months: z.coerce.number().int().min(1).max(24).default(12) }).parse(req.query);
    const now = ctx.now();
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
    const rows = await ctx.store.monthlyTotals(req.auth!.tenantId, since);
    return { months: fillMonths(rows, now, months, (month) => ({ month, invoices: 0, sales: 0, vat: 0, collected: 0 })) };
  });

  app.get("/", { preHandler: ctx.requires("invoice:read") }, async (req) => {
    const tid = req.auth!.tenantId;
    const now = ctx.now();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [stats, sub, egs] = await Promise.all([ctx.store.dashboard(tid, monthStart), ctx.store.getSubscription(tid), ctx.store.getActiveEgs(tid)]);
    // Most SMEs (< SAR 40M supplies) file quarterly. / أغلب المنشآت الصغيرة تقدّم ربع سنوياً.
    const vat = vatDeadline(now, "QUARTERLY");
    const zakat = zakatDeadline(new Date(Date.UTC(now.getUTCFullYear() - (now.getUTCMonth() < 4 ? 1 : 0), 11, 31)));
    const deadlines = [vat, zakat].map((d) => ({ kind: d.kind, dueDate: d.dueDate.toISOString().slice(0, 10), daysLeft: daysUntil(d.dueDate, now) }));
    const subscriptionActive = sub ? isSubscriptionActive(sub, now) : false;
    // Same score as /v1/compliance/overview (all modules). / نفس مؤشر النظرة الشاملة.
    const snap = await ctx.insights.snapshot(tid, now);
    const health = ctx.insights.health(snap, await ctx.insights.alerts(tid, now, snap), now);
    return {
      stats,
      deadlines,
      subscription: sub && { ...sub, planNameAr: PLANS[sub.planId].nameAr, active: subscriptionActive },
      egs: egs ? { status: egs.status, environment: egs.environment } : null,
      health,
    };
  });
};
