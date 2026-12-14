import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { licenseReport, type TrackedItem } from "@autocomply/compliance-core";
import type { AppContext } from "../app.js";
import type { LicenseData } from "../store/modules-types.js";
import { idParam, isoDate, plainText } from "./schemas.js";

const licenseFields = z.object({
  type: z.enum(["COMMERCIAL_REGISTRATION", "CHAMBER", "MUNICIPALITY", "CIVIL_DEFENSE", "OTHER"]),
  name: plainText(200),
  number: z.string().max(60).nullable(),
  issuer: z.string().max(120).nullable(),
  expiresAt: isoDate,
  notes: z.string().max(1_000).nullable(),
}).strict();
const licenseSchema = licenseFields.partial().required({ type: true, name: true, expiresAt: true }).transform((v): LicenseData => ({ type: v.type, name: v.name, expiresAt: v.expiresAt, number: v.number ?? null, issuer: v.issuer ?? null, notes: v.notes ?? null }));

/**
 * Licences tracker. Iqamas and work permits come from employee records automatically.
 * متتبع التراخيص؛ الإقامات ورخص العمل تُقرأ من بيانات الموظفين تلقائياً.
 */
export const licenseRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  const read = [ctx.requires("license:read"), ctx.entitled("licensing")];
  const write = [ctx.requires("license:write"), ctx.entitled("licensing")];

  app.get("/", { preHandler: read }, async (req) => {
    const tid = req.auth!.tenantId;
    const now = ctx.now();
    const [licenses, employees] = await Promise.all([ctx.modules.listLicenses(tid), ctx.modules.listEmployees(tid, false)]);
    const items: TrackedItem[] = [
      ...licenses.map((l) => ({ id: l.id, type: l.type, name: l.name, expiresAt: l.expiresAt })),
      ...employees.flatMap((e) => [
        ...(e.iqamaExpiry ? [{ id: `iqama:${e.id}`, type: "IQAMA" as const, name: e.fullName, expiresAt: e.iqamaExpiry }] : []),
        ...(e.workPermitExpiry ? [{ id: `wp:${e.id}`, type: "WORK_PERMIT" as const, name: e.fullName, expiresAt: e.workPermitExpiry }] : []),
      ]),
    ];
    const byId = new Map(licenses.map((l) => [l.id, l]));
    const report = licenseReport(items, now);
    return { ...report, rows: report.rows.map((r) => ({ ...r, number: byId.get(r.id)?.number ?? null, issuer: byId.get(r.id)?.issuer ?? null, editable: byId.has(r.id) })) };
  });

  app.post("/", { preHandler: write }, async (req, reply) => {
    const b = licenseSchema.parse(req.body);
    const a = req.auth!;
    const l = await ctx.modules.createLicense(a.tenantId, b);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "license.create", entity: "license", entityId: l.id, ip: req.ip });
    return reply.status(201).send(l);
  });

  app.patch("/:id", { preHandler: write }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const patch = licenseFields.partial().parse(req.body);
    const a = req.auth!;
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const l = await ctx.modules.updateLicense(a.tenantId, id, clean);
    if (!l) return reply.status(404).send({ error: "NOT_FOUND" });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "license.update", entity: "license", entityId: id, ip: req.ip });
    return l;
  });

  app.delete("/:id", { preHandler: write }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const a = req.auth!;
    if (!(await ctx.modules.deleteLicense(a.tenantId, id))) return reply.status(404).send({ error: "NOT_FOUND" });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "license.delete", entity: "license", entityId: id, ip: req.ip });
    return reply.status(204).send();
  });
};
