import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { reconcile } from "@autocomply/payments";
import type { AppContext } from "../app.js";
import { parseStatementCsv } from "../services/banking.js";
import { DomainError } from "../services/invoicing.js";

/**
 * Banking: statement import, auto-reconciliation with invoices, cash-flow projection and the
 * Open Banking connection status.
 * البنوك: استيراد كشف الحساب والمطابقة التلقائية والتدفق النقدي وحالة الربط المصرفي المفتوح.
 */
export const bankingRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  const read = [ctx.requires("payment:read"), ctx.entitled("open_banking")];
  const write = [ctx.requires("payment:write"), ctx.entitled("open_banking")];

  app.get("/open-banking", { preHandler: read }, async () => ({
    available: ctx.openBanking.available,
    provider: ctx.openBanking.name,
    noteAr: ctx.openBanking.available ? null : "الربط المباشر بالحسابات يتطلب مزوداً مرخصاً من البنك المركزي السعودي ضمن إطار الخدمات المصرفية المفتوحة. حتى ذلك الحين ارفع كشف الحساب بصيغة CSV.",
  }));

  app.post("/open-banking/consent", { preHandler: write }, async (req) => {
    if (!ctx.openBanking.available) throw new DomainError("OPEN_BANKING_UNAVAILABLE", 503, "No SAMA-licensed account-information provider is configured");
    return ctx.openBanking.createConsent(req.auth!.tenantId, `${ctx.publicAppUrl}/banking?consent=done`);
  });

  app.post("/statements", { preHandler: write, bodyLimit: 4 * 1024 * 1024, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const { csv } = z.object({ csv: z.string().min(10).max(3 * 1024 * 1024) }).strict().parse(req.body);
    const rows = parseStatementCsv(csv);
    const a = req.auth!;
    const inserted = await ctx.modules.importBankTransactions(a.tenantId, rows);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "bank.import", entity: "bank_statement", entityId: null, ip: req.ip, metadata: { rows: rows.length, inserted } });
    return { rows: rows.length, inserted, duplicates: rows.length - inserted };
  });

  app.get("/transactions", { preHandler: read }, async (req) => {
    const q = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }).parse(req.query);
    return { items: await ctx.modules.listBankTransactions(req.auth!.tenantId, q.limit) };
  });

  /** Match unmatched incoming credits to open invoices and record the payments. / المطابقة التلقائية. */
  app.post("/reconcile", { preHandler: write }, async (req) => {
    const a = req.auth!;
    const [txs, open] = await Promise.all([ctx.modules.listBankTransactions(a.tenantId, 500), ctx.modules.listOpenReceivables(a.tenantId)]);
    const credits = txs.filter((t) => t.amount > 0 && !t.matchedInvoiceId);
    const result = reconcile(
      open.map((i) => ({ id: i.id, number: i.number, customerId: null, outstanding: i.totalInclVat - i.amountPaid, issuedAt: i.issuedAt })),
      credits.map((t) => ({ id: t.id, amount: t.amount, reference: t.reference, narrative: t.description, receivedAt: t.bookedAt })),
    );
    const byId = new Map(credits.map((t) => [t.id, t]));
    let recorded = 0;
    for (const m of result.matches) {
      const tx = byId.get(m.transactionId)!;
      const fresh = await ctx.store.recordInvoicePayment(a.tenantId, m.invoiceId, { provider: "bank", providerPaymentId: tx.externalId, amount: m.amountApplied, platformFee: 0, method: "bank_transfer", receivedAt: tx.bookedAt });
      await ctx.modules.matchBankTransaction(a.tenantId, tx.id, m.invoiceId);
      if (fresh) recorded++;
    }
    await ctx.store.appendAudit(a.tenantId, { actorUserId: a.userId, action: "bank.reconcile", entity: "bank_statement", entityId: null, ip: req.ip, metadata: { matched: result.matches.length } });
    return { matches: result.matches, unmatched: result.unmatched.length, paymentsRecorded: recorded };
  });

  app.get("/cashflow", { preHandler: read }, async (req) => {
    const now = ctx.now();
    const snap = await ctx.insights.snapshot(req.auth!.tenantId, now);
    const c = ctx.insights.cashflow(snap, now);
    return { openingBalance: snap.settings.bankOpeningBalance, balanceAt: snap.settings.bankBalanceAt, weeks: c.weeks, lowBalanceWeek: c.lowBalanceWeek, ageing: c.ageing };
  });
};
