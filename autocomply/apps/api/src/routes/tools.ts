import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { computeEndOfService, computeGosi, computeVatTotals, computeZakat, fromSar } from "@autocomply/compliance-core";
import type { AppContext } from "../app.js";

const sar = z.union([z.string(), z.number()]).transform((v) => fromSar(v));

/** Stateless calculators. / حاسبات فورية بدون حفظ. */
export const toolRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  app.post("/gosi", { preHandler: ctx.requires("hr:read") }, async (req) => {
    const b = z.object({ nationality: z.enum(["SAUDI", "NON_SAUDI"]), basicWage: sar, housingAllowance: sar.default(fromSar(0)) }).parse(req.body);
    return computeGosi({ nationality: b.nationality, basicWage: b.basicWage, housingAllowance: b.housingAllowance });
  });
  app.post("/end-of-service", { preHandler: ctx.requires("hr:read") }, async (req) => {
    const b = z.object({ lastMonthlyWage: sar, serviceDays: z.number().int().min(0).max(365 * 60), reason: z.enum(["TERMINATION_OR_CONTRACT_END", "RESIGNATION"]) }).parse(req.body);
    return { award: computeEndOfService(b) };
  });
  app.post("/zakat", { preHandler: ctx.requires("invoice:read") }, async (req) => {
    const b = z.object({ zakatBase: sar, calendar: z.enum(["HIJRI", "GREGORIAN"]) }).parse(req.body);
    return { zakat: computeZakat(b.zakatBase, b.calendar), disclaimer: "Estimate only; the zakat base must follow ZATCA Zakat Regulations." };
  });
  app.post("/vat", { preHandler: ctx.requires("invoice:read") }, async (req) => {
    const b = z.object({ lines: z.array(z.object({ quantity: z.number().positive(), unitPrice: sar, category: z.enum(["S", "Z", "E", "O"]), exemptionReasonCode: z.string().optional() })).min(1).max(500) }).parse(req.body);
    return computeVatTotals(b.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, category: l.category, ...(l.exemptionReasonCode ? { exemptionReasonCode: l.exemptionReasonCode } : {}) })));
  });
};
