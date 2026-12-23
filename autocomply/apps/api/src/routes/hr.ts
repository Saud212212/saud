import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { checkEntitlement } from "@autocomply/auth";
import {
  BAND_LABELS_AR, computeEndOfService, computePayroll, GENERIC_WPS_CSV, gosiWageMismatches, halalas, isValidSaudiIban,
  nitaqatStatus, saudizationRecommendations, simulateNitaqat, toSarString,
} from "@autocomply/compliance-core";
import type { AppContext } from "../app.js";
import { DomainError } from "../services/invoicing.js";
import { toNitaqatWorker } from "../services/insights.js";
import type { EmployeeData } from "../store/modules-types.js";
import { idParam, isoDate, nonNegSar, periodSchema, plainText } from "./schemas.js";

/** Field validators without defaults, so PATCH never resets omitted fields. / بدون قيم افتراضية للتعديل. */
const employeeFields = z.object({
  fullName: plainText(200),
  nationality: z.enum(["SAUDI", "NON_SAUDI"]),
  nationalId: z.string().regex(/^[12]\d{9}$/, "National ID / Iqama must be 10 digits starting with 1 or 2").nullable(),
  gosiNumber: z.string().regex(/^\d{1,15}$/).nullable(),
  basicWage: nonNegSar,
  housingAllowance: nonNegSar,
  otherAllowances: nonNegSar,
  iban: z.string().transform((v) => v.replace(/\s+/g, "").toUpperCase()).refine(isValidSaudiIban, "Invalid Saudi IBAN").nullable(),
  jobTitle: z.string().max(120).nullable(),
  hireDate: isoDate,
  iqamaExpiry: isoDate.nullable(),
  workPermitExpiry: isoDate.nullable(),
  contractEndDate: isoDate.nullable(),
  terminatedAt: isoDate.nullable(),
  gosiRegisteredWage: nonNegSar.nullable(),
  gosiFirstRegisteredAt: isoDate.nullable(),
  gosiHadPriorContribution: z.boolean(),
  gccNational: z.boolean(),
  disabled: z.boolean(),
  ftePct: z.number().int().min(1).max(100),
}).strict();

const EMPLOYEE_DEFAULTS = {
  nationalId: null, gosiNumber: null, housingAllowance: 0, otherAllowances: 0, iban: null, jobTitle: null, iqamaExpiry: null, workPermitExpiry: null,
  contractEndDate: null, terminatedAt: null, gosiRegisteredWage: null, gosiFirstRegisteredAt: null, gosiHadPriorContribution: false, gccNational: false,
  disabled: false, ftePct: 100,
} as const;

const employeeSchema = employeeFields.partial().required({ fullName: true, nationality: true, basicWage: true, hireDate: true }).transform((v): EmployeeData => {
  const pick = <K extends keyof typeof EMPLOYEE_DEFAULTS>(k: K) => (v[k] === undefined ? EMPLOYEE_DEFAULTS[k] : v[k]) as EmployeeData[K];
  return {
    fullName: v.fullName, nationality: v.nationality, basicWage: v.basicWage, hireDate: v.hireDate,
    nationalId: pick("nationalId"), gosiNumber: pick("gosiNumber"), housingAllowance: pick("housingAllowance"), otherAllowances: pick("otherAllowances"),
    iban: pick("iban"), jobTitle: pick("jobTitle"), iqamaExpiry: pick("iqamaExpiry"), workPermitExpiry: pick("workPermitExpiry"), contractEndDate: pick("contractEndDate"),
    terminatedAt: pick("terminatedAt"), gosiRegisteredWage: pick("gosiRegisteredWage"), gosiFirstRegisteredAt: pick("gosiFirstRegisteredAt"),
    gosiHadPriorContribution: pick("gosiHadPriorContribution"), gccNational: pick("gccNational"), disabled: pick("disabled"), ftePct: pick("ftePct"),
  };
});

const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => { const v = String(c); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(",")).join("\r\n") + "\r\n";

/**
 * HR compliance: employees, GOSI, payroll/WPS and Nitaqat.
 * الموارد البشرية: الموظفون والتأمينات والرواتب وحماية الأجور ونطاقات.
 */
export const hrRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  const gosi = [ctx.requires("hr:read"), ctx.entitled("gosi")];
  const gosiWrite = [ctx.requires("hr:write"), ctx.entitled("gosi")];

  // ---- Employees / الموظفون ----
  app.get("/employees", { preHandler: gosi }, async (req) => {
    const q = z.object({ all: z.enum(["true", "false"]).default("false") }).parse(req.query);
    return { items: await ctx.modules.listEmployees(req.auth!.tenantId, q.all === "true") };
  });

  app.post("/employees", { preHandler: gosiWrite }, async (req, reply) => {
    const body = employeeSchema.parse(req.body);
    const a = req.auth!;
    const sub = await ctx.store.getSubscription(a.tenantId);
    const active = (await ctx.modules.listEmployees(a.tenantId, false)).length;
    const ent = sub ? checkEntitlement(sub, ctx.now(), { employees: active + 1 }) : { ok: false as const, reason: "inactive" as const };
    if (!ent.ok) throw new DomainError(`ENTITLEMENT_${ent.reason.toUpperCase()}`, 402, "Plan employee limit reached");
    if (body.nationality === "NON_SAUDI" && body.nationalId?.startsWith("1")) throw new DomainError("ID_MISMATCH", 422, "Non-Saudi employees carry an Iqama number starting with 2");
    const e = await ctx.modules.createEmployee(a.tenantId, body);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "employee.create", entity: "employee", entityId: e.id, ip: req.ip });
    return reply.status(201).send(e);
  });

  app.patch("/employees/:id", { preHandler: gosiWrite }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const patch = employeeFields.partial().parse(req.body);
    const a = req.auth!;
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<EmployeeData>;
    const e = await ctx.modules.updateEmployee(a.tenantId, id, clean);
    if (!e) return reply.status(404).send({ error: "NOT_FOUND" });
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "employee.update", entity: "employee", entityId: id, ip: req.ip, metadata: { keys: Object.keys(clean) } });
    return e;
  });

  app.get("/employees/:id/end-of-service", { preHandler: gosi }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const q = z.object({ reason: z.enum(["TERMINATION_OR_CONTRACT_END", "RESIGNATION"]).default("TERMINATION_OR_CONTRACT_END"), asOf: isoDate.optional() }).parse(req.query);
    const e = await ctx.modules.getEmployee(req.auth!.tenantId, id);
    if (!e) return reply.status(404).send({ error: "NOT_FOUND" });
    const end = q.asOf ?? e.terminatedAt ?? ctx.now();
    const serviceDays = Math.max(0, Math.floor((end.getTime() - e.hireDate.getTime()) / 86_400_000));
    const wage = halalas(e.basicWage + e.housingAllowance + e.otherAllowances);
    return { serviceDays, lastMonthlyWage: wage, reason: q.reason, award: computeEndOfService({ lastMonthlyWage: wage, serviceDays, reason: q.reason }) };
  });

  // ---- GOSI / التأمينات ----
  app.get("/gosi", { preHandler: gosi }, async (req) => {
    const tid = req.auth!.tenantId;
    const now = ctx.now();
    const active = await ctx.modules.listEmployees(tid, false);
    const totals = ctx.insights.gosiTotals(active, now);
    const mismatches = gosiWageMismatches(active.map((e) => ({ employeeId: e.id, paidBasicPlusHousing: e.basicWage + e.housingAllowance, gosiRegisteredWage: e.gosiRegisteredWage })));
    return { ...totals, mismatches, note: "Contributory wage = basic + housing, capped at SAR 45,000 and floored at SAR 1,500 for Saudis." };
  });

  app.get("/gosi/file", { preHandler: gosi }, async (req, reply) => {
    const tid = req.auth!.tenantId;
    const active = await ctx.modules.listEmployees(tid, false);
    const t = ctx.insights.gosiTotals(active, ctx.now());
    const byId = new Map(active.map((e) => [e.id, e]));
    const body = csv([
      ["GosiNumber", "IdNumber", "Name", "Nationality", "RateTable", "ContributoryWage", "EmployerShare", "EmployeeShare"],
      ...t.rows.map((r) => [byId.get(r.employeeId)?.gosiNumber ?? "", byId.get(r.employeeId)?.nationalId ?? "", r.fullName, r.nationality, r.rateTableId, toSarString(r.contributoryWage), toSarString(r.employerTotal), toSarString(r.employeeTotal)]),
    ]);
    return reply.type("text/csv; charset=utf-8").header("Content-Disposition", 'attachment; filename="gosi-contributions.csv"').send(`﻿${body}`);
  });

  // ---- Payroll & WPS / الرواتب وحماية الأجور ----
  const wps = [ctx.requires("hr:read"), ctx.entitled("wps")];
  const wpsWrite = [ctx.requires("hr:write"), ctx.entitled("wps")];

  app.get("/payroll", { preHandler: wps }, async (req) => ({ items: await ctx.modules.listPayrollRuns(req.auth!.tenantId) }));

  app.post("/payroll", { preHandler: wpsWrite }, async (req, reply) => {
    const b = z.object({ period: periodSchema, deductions: z.record(z.uuid(), nonNegSar).default({}) }).strict().parse(req.body);
    const a = req.auth!;
    const emps = await ctx.modules.listEmployees(a.tenantId, false);
    if (!emps.length) throw new DomainError("NO_EMPLOYEES", 409, "Add employees first");
    const p = computePayroll(emps.map((e) => ({
      employeeId: e.id, fullName: e.fullName, idNumber: e.nationalId ?? "", iban: e.iban ?? "", basic: e.basicWage, housing: e.housingAllowance,
      otherAllowances: e.otherAllowances, deductions: b.deductions[e.id] ?? 0,
    })));
    try {
      const run = await ctx.modules.createPayrollRun(a.tenantId, b.period, p.rows.map((r) => ({ employeeId: r.employeeId, fullName: r.fullName, idNumber: r.idNumber, iban: r.iban, basic: r.basic, housing: r.housing, otherAllowances: r.otherAllowances, deductions: r.deductions, net: r.net })));
      await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "payroll.create", entity: "payroll", entityId: run.id, ip: req.ip, metadata: { period: b.period } });
      return reply.status(201).send({ run, totals: { gross: p.totalGross, net: p.totalNet }, issues: p.rows.filter((r) => r.issues.length).map((r) => ({ employeeId: r.employeeId, fullName: r.fullName, issues: r.issues })) });
    } catch (e) {
      if (e instanceof Error && e.message === "UNIQUE:period") throw new DomainError("PAYROLL_EXISTS", 409, "A payroll run already exists for this period");
      throw e;
    }
  });

  app.post("/payroll/:id/approve", { preHandler: wpsWrite }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const a = req.auth!;
    const run = await ctx.modules.getPayrollRun(a.tenantId, id);
    if (!run) return reply.status(404).send({ error: "NOT_FOUND" });
    if (run.status !== "DRAFT") throw new DomainError("INVALID_STATE", 409, `Run is ${run.status}`);
    const issues = computePayroll(run.items).rows.filter((r) => r.issues.length);
    if (issues.length) throw new DomainError("PAYROLL_HAS_ISSUES", 422, "Fix IBAN / ID issues before approval", issues.map((r) => ({ employeeId: r.employeeId, issues: r.issues })));
    const updated = await ctx.modules.setPayrollStatus(a.tenantId, id, "APPROVED", null);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "payroll.approve", entity: "payroll", entityId: id, ip: req.ip });
    return updated;
  });

  app.post("/payroll/:id/paid", { preHandler: wpsWrite }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ paidAt: isoDate }).strict().parse(req.body);
    const a = req.auth!;
    const run = await ctx.modules.getPayrollRun(a.tenantId, id);
    if (!run) return reply.status(404).send({ error: "NOT_FOUND" });
    if (run.status !== "APPROVED") throw new DomainError("INVALID_STATE", 409, "Approve the run before marking it paid");
    const updated = await ctx.modules.setPayrollStatus(a.tenantId, id, "PAID", b.paidAt);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "payroll.paid", entity: "payroll", entityId: id, ip: req.ip });
    return updated;
  });

  app.get("/payroll/:id/wps-file", { preHandler: wps }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const a = req.auth!;
    const run = await ctx.modules.getPayrollRun(a.tenantId, id);
    if (!run) return reply.status(404).send({ error: "NOT_FOUND" });
    if (run.status === "DRAFT") throw new DomainError("INVALID_STATE", 409, "Approve the run before exporting the salary file");
    const [tenant, settings] = await Promise.all([ctx.store.getTenant(a.tenantId), ctx.modules.getSettings(a.tenantId)]);
    const body = GENERIC_WPS_CSV.format({ employerCr: tenant?.crNumber ?? "", employerMolId: settings.molEstablishmentId, period: run.period, payDate: run.paidAt ?? ctx.now(), rows: computePayroll(run.items).rows });
    return reply.type("text/csv; charset=utf-8").header("Content-Disposition", `attachment; filename="${GENERIC_WPS_CSV.fileName(run.period)}"`).send(body);
  });

  // ---- Nitaqat / نطاقات ----
  const nit = [ctx.requires("hr:read"), ctx.entitled("nitaqat")];
  app.get("/nitaqat", { preHandler: nit }, async (req) => {
    const tid = req.auth!.tenantId;
    const now = ctx.now();
    const [emps, settings] = await Promise.all([ctx.modules.listEmployees(tid, true), ctx.modules.getSettings(tid)]);
    const workers = emps.map((e) => toNitaqatWorker(e, now));
    const status = nitaqatStatus(workers, settings.nitaqatThresholds);
    return {
      ...status, bandLabelAr: status.band ? BAND_LABELS_AR[status.band] : null, thresholdsConfigured: !!settings.nitaqatThresholds,
      recommendations: saudizationRecommendations(workers, status),
    };
  });

  app.post("/nitaqat/simulate", { preHandler: nit }, async (req) => {
    const b = z.object({
      hire: z.array(z.object({ national: z.boolean(), gosiWage: nonNegSar, disabled: z.boolean().default(false) })).max(500).default([]),
      removeIds: z.array(z.uuid()).max(500).default([]),
    }).strict().parse(req.body);
    const tid = req.auth!.tenantId;
    const now = ctx.now();
    const [emps, settings] = await Promise.all([ctx.modules.listEmployees(tid, true), ctx.modules.getSettings(tid)]);
    return simulateNitaqat(emps.map((e) => toNitaqatWorker(e, now)), { hire: b.hire, removeIds: b.removeIds }, settings.nitaqatThresholds);
  });
};
