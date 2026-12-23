import { withTenant, Prisma, type PrismaClient, type TenantTx } from "@autocomply/db";
import type { BandThresholds, SalesLine } from "@autocomply/compliance-core";
import type { InvoiceForReview } from "@autocomply/ai";
import {
  DEFAULT_SETTINGS, MAX_RETRIES, type BankTxData, type EmployeeData, type EmployeeRecord, type LicenseData, type ModulesStore,
  type PayrollItemData, type PayrollRunRecord, type PurchaseData, type SettingsRecord, type WhtPaymentData, type AddonOrderRecord, type AddonStatus, type StoreConnectionRecord, type StoreOrderRecord, type StoreOrderStatus,
} from "./modules-types.js";
import type { EgsRecord, InvoiceStatus } from "./types.js";

/**
 * PostgreSQL modules store. Tenant queries go through the RLS-bound `app` connection; only the
 * retry worker's cross-tenant listing uses the `system` connection.
 * تخزين الإنتاج لوحدات الامتثال عبر اتصال خاضع لسياسات RLS.
 */
const n = (v: bigint | null) => (v === null ? null : Number(v));
const KEY_FIELDS = { id: true, name: true, prefix: true, lastUsedAt: true, revokedAt: true, createdAt: true } as const;

type EmpRow = Prisma.EmployeeGetPayload<object>;
const toEmployee = (e: EmpRow): EmployeeRecord => ({
  id: e.id, fullName: e.fullName, nationality: e.nationality, nationalId: e.nationalId, gosiNumber: e.gosiNumber, basicWage: Number(e.basicWage),
  housingAllowance: Number(e.housingAllowance), otherAllowances: Number(e.otherAllowances), iban: e.iban, jobTitle: e.jobTitle, hireDate: e.hireDate,
  iqamaExpiry: e.iqamaExpiry, workPermitExpiry: e.workPermitExpiry, contractEndDate: e.contractEndDate, terminatedAt: e.terminatedAt,
  gosiRegisteredWage: n(e.gosiRegisteredWage), gosiFirstRegisteredAt: e.gosiFirstRegisteredAt, gosiHadPriorContribution: e.gosiHadPriorContribution,
  gccNational: e.gccNational, disabled: e.disabled, ftePct: e.ftePct,
});

const empData = (d: Partial<EmployeeData>) => {
  const out: Prisma.EmployeeUncheckedUpdateInput = {};
  for (const [k, v] of Object.entries(d)) {
    if (v === undefined) continue;
    (out as Record<string, unknown>)[k] = ["basicWage", "housingAllowance", "otherAllowances", "gosiRegisteredWage"].includes(k) && v !== null ? BigInt(v as number) : v;
  }
  return out;
};

type RunRow = Prisma.PayrollRunGetPayload<{ include: { items: true } }>;
const toRun = (r: RunRow): PayrollRunRecord => ({
  id: r.id, period: r.period, status: r.status, paidAt: r.paidAt, createdAt: r.createdAt,
  items: r.items.map((i) => ({ employeeId: i.employeeId, fullName: i.fullName, idNumber: i.idNumber, iban: i.iban, basic: Number(i.basic), housing: Number(i.housing), otherAllowances: Number(i.otherAllowances), deductions: Number(i.deductions), net: Number(i.net) })),
});

type AddonRow = { id: string; tenantId: string; userId: string | null; product: string; sku: string; quantity: number; unitPrice: bigint; amount: bigint; status: string; details: Prisma.JsonValue; result: Prisma.JsonValue; opsNote: string | null; paidAt: Date | null; fulfilledAt: Date | null; createdAt: Date };
const toAddon = (o: AddonRow): AddonOrderRecord => ({
  id: o.id, tenantId: o.tenantId, userId: o.userId, product: o.product, sku: o.sku, quantity: o.quantity, unitPrice: Number(o.unitPrice), amount: Number(o.amount),
  status: o.status as AddonStatus, details: (o.details ?? {}) as Record<string, unknown>, result: o.result, opsNote: o.opsNote, paidAt: o.paidAt, fulfilledAt: o.fulfilledAt, createdAt: o.createdAt,
});

const toConn = (c: { id: string; platform: string; name: string; externalStoreId: string | null; lastEventAt: Date | null; createdAt: Date }): StoreConnectionRecord => ({
  id: c.id, platform: c.platform === "zid" ? "zid" : "salla", name: c.name, externalStoreId: c.externalStoreId, lastEventAt: c.lastEventAt, createdAt: c.createdAt,
});
const toOrder = (o: { id: string; connectionId: string; externalOrderId: string; orderNumber: string | null; status: string; reason: string | null; invoiceId: string | null; updatedAt: Date }): StoreOrderRecord => ({
  id: o.id, connectionId: o.connectionId, externalOrderId: o.externalOrderId, orderNumber: o.orderNumber, status: o.status as StoreOrderStatus, reason: o.reason, invoiceId: o.invoiceId, updatedAt: o.updatedAt,
});

export class PrismaModulesStore implements ModulesStore {
  constructor(private readonly system: PrismaClient, private readonly app: PrismaClient) {}
  private t<T>(tenantId: string, fn: (tx: TenantTx) => Promise<T>) { return withTenant(this.app, tenantId, fn); }

  async createAddonOrder(tenantId: string, o: { userId: string | null; product: string; sku: string; quantity: number; unitPrice: number; amount: number; details: Record<string, unknown> }) {
    return this.t(tenantId, async (tx) => toAddon(await tx.addonOrder.create({
      data: { tenantId, userId: o.userId, product: o.product, sku: o.sku, quantity: o.quantity, unitPrice: BigInt(o.unitPrice), amount: BigInt(o.amount), status: "PENDING", details: o.details as Prisma.InputJsonValue },
    })));
  }
  async getAddonOrder(tenantId: string, id: string) {
    const o = await this.t(tenantId, (tx) => tx.addonOrder.findFirst({ where: { id, tenantId } }));
    return o ? toAddon(o) : null;
  }
  async listAddonOrders(tenantId: string) {
    return this.t(tenantId, async (tx) => (await tx.addonOrder.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 200 })).map(toAddon));
  }
  async markAddonPaid(tenantId: string, id: string, providerPaymentId: string, at: Date) {
    const r = await this.t(tenantId, (tx) => tx.addonOrder.updateMany({ where: { id, tenantId, status: "PENDING" }, data: { status: "PAID", paidAt: at, providerPaymentId } }));
    return r.count === 1;
  }
  async updateAddonOrder(tenantId: string, id: string, patch: { status?: AddonStatus; result?: unknown; fulfilledAt?: Date }) {
    await this.t(tenantId, (tx) => tx.addonOrder.updateMany({
      where: { id, tenantId },
      data: { ...(patch.status ? { status: patch.status } : {}), ...(patch.result !== undefined ? { result: patch.result as Prisma.InputJsonValue } : {}), ...(patch.fulfilledAt ? { fulfilledAt: patch.fulfilledAt } : {}) },
    }));
  }
  async listAddonOrdersForOps(product: string, statuses: AddonStatus[]) {
    return (await this.system.addonOrder.findMany({ where: { product, status: { in: statuses } }, orderBy: { createdAt: "asc" }, take: 500 })).map(toAddon);
  }
  async opsUpdateAddonOrder(id: string, patch: { status: AddonStatus; opsNote: string | null; fulfilledAt?: Date }) {
    const o = await this.system.addonOrder.update({ where: { id }, data: patch }).catch(() => null);
    return o ? toAddon(o) : null;
  }

  async listUnarchivedInvoices(limit: number) {
    return this.system.invoice.findMany({
      where: { archivedAt: null, status: { in: ["CLEARED", "REPORTED"] } }, orderBy: { issuedAt: "asc" }, take: limit,
      select: { id: true, tenantId: true, number: true, uuid: true, issuedAt: true, xml: true },
    });
  }
  async markInvoiceArchived(id: string, key: string, at: Date) {
    await this.system.invoice.update({ where: { id }, data: { archivedAt: at, archiveKey: key } });
  }
  async archiveBacklog(tenantId: string) {
    const final = { tenantId, status: { in: ["CLEARED", "REPORTED"] as ("CLEARED" | "REPORTED")[] } };
    const [archived, pending] = await this.t(tenantId, (tx) => Promise.all([
      tx.invoice.count({ where: { ...final, archivedAt: { not: null } } }),
      tx.invoice.count({ where: { ...final, archivedAt: null } }),
    ]));
    return { archived, pending };
  }
  async listInvoicesForExport(tenantId: string, from: Date, to: Date, limit: number) {
    const rows = await this.t(tenantId, (tx) => tx.invoice.findMany({
      where: { tenantId, issuedAt: { gte: from, lt: to } }, orderBy: { issuedAt: "asc" }, take: limit,
      include: { customer: { select: { registrationName: true } } },
    }));
    return rows.map((i) => ({
      number: i.number, uuid: i.uuid, issuedAt: i.issuedAt, profile: i.profile, kind: i.kind, status: i.status, customerName: i.customer?.registrationName ?? null,
      billingReference: i.billingReference, totalExclVat: Number(i.totalExclVat), totalVat: Number(i.totalVat), totalInclVat: Number(i.totalInclVat), amountPaid: Number(i.amountPaid), xml: i.xml,
    }));
  }

  async createStoreConnection(tenantId: string, c: { platform: "salla" | "zid"; name: string; externalStoreId: string | null; secretEnc: string }) {
    return this.t(tenantId, async (tx) => toConn(await tx.storeConnection.create({ data: { tenantId, ...c } })));
  }
  async listStoreConnections(tenantId: string) {
    return this.t(tenantId, async (tx) => (await tx.storeConnection.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" } })).map(toConn));
  }
  async deleteStoreConnection(tenantId: string, id: string) {
    const r = await this.t(tenantId, (tx) => tx.storeConnection.deleteMany({ where: { id, tenantId } }));
    return r.count === 1;
  }
  async findStoreConnection(id: string) {
    const c = await this.system.storeConnection.findUnique({ where: { id } });
    return c ? { ...toConn(c), tenantId: c.tenantId, secretEnc: c.secretEnc } : null;
  }
  async touchStoreConnection(id: string, now: Date) {
    await this.system.storeConnection.update({ where: { id }, data: { lastEventAt: now } });
  }
  async claimStoreOrder(tenantId: string, connectionId: string, externalOrderId: string) {
    return this.t(tenantId, async (tx) => {
      const n = await tx.$executeRaw`
        INSERT INTO store_orders (id, "tenantId", "connectionId", "externalOrderId", status, "updatedAt")
        VALUES (gen_random_uuid(), ${tenantId}::uuid, ${connectionId}::uuid, ${externalOrderId}, 'PROCESSING', now())
        ON CONFLICT ("connectionId", "externalOrderId") DO UPDATE SET status = 'PROCESSING', "updatedAt" = now()
        WHERE store_orders.status IN ('WAITING', 'FAILED')`;
      return n === 1;
    });
  }
  async finishStoreOrder(tenantId: string, connectionId: string, externalOrderId: string, r: { status: Exclude<StoreOrderStatus, "PROCESSING">; reason: string | null; invoiceId: string | null; orderNumber: string | null }) {
    await this.t(tenantId, (tx) => tx.storeOrder.updateMany({ where: { tenantId, connectionId, externalOrderId }, data: r }));
  }
  async flagStoreOrder(tenantId: string, connectionId: string, externalOrderId: string, reason: string) {
    return this.t(tenantId, async (tx) => toOrder(await tx.storeOrder.upsert({
      where: { connectionId_externalOrderId: { connectionId, externalOrderId } },
      create: { tenantId, connectionId, externalOrderId, status: "REVIEW", reason },
      update: { status: "REVIEW", reason },
    })));
  }
  async listStoreOrders(tenantId: string, connectionId: string, limit: number) {
    return this.t(tenantId, async (tx) => (await tx.storeOrder.findMany({ where: { tenantId, connectionId }, orderBy: { updatedAt: "desc" }, take: limit })).map(toOrder));
  }

  async createApiKey(tenantId: string, k: { name: string; prefix: string; keyHash: string; createdBy: string | null }) {
    return this.t(tenantId, (tx) => tx.apiKey.create({ data: { tenantId, ...k }, select: KEY_FIELDS }));
  }
  async listApiKeys(tenantId: string) {
    return this.t(tenantId, (tx) => tx.apiKey.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, select: KEY_FIELDS }));
  }
  async revokeApiKey(tenantId: string, id: string, now: Date) {
    const r = await this.t(tenantId, (tx) => tx.apiKey.updateMany({ where: { id, tenantId, revokedAt: null }, data: { revokedAt: now } }));
    return r.count > 0;
  }
  findApiKey(keyHash: string) {
    return this.system.apiKey.findUnique({ where: { keyHash }, select: { id: true, tenantId: true, revokedAt: true } });
  }
  async touchApiKey(id: string, now: Date) {
    await this.system.apiKey.update({ where: { id }, data: { lastUsedAt: now } });
  }

  async getInvoiceDetail(tenantId: string, id: string) {
    const i = await this.t(tenantId, (tx) => tx.invoice.findFirst({ where: { id, tenantId }, include: { customer: { select: { registrationName: true, vatNumber: true } }, lines: { orderBy: { position: "asc" } } } }));
    if (!i) return null;
    return {
      id: i.id, billingReference: i.billingReference, noteReason: i.noteReason, customer: i.customer,
      lines: i.lines.map((l) => ({ name: l.name, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), discount: Number(l.discount), category: l.category, vatRateBp: l.vatRateBp, netAmount: Number(l.netAmount), vatAmount: Number(l.vatAmount) })),
    };
  }

  async getSettings(tenantId: string): Promise<SettingsRecord> {
    const s = await this.t(tenantId, (tx) => tx.tenantSettings.findUnique({ where: { tenantId } }));
    if (!s) return { ...DEFAULT_SETTINGS };
    return {
      vatFrequency: s.vatFrequency === "MONTHLY" ? "MONTHLY" : "QUARTERLY", zakatCalendar: s.zakatCalendar === "HIJRI" ? "HIJRI" : "GREGORIAN",
      nitaqatThresholds: (s.nitaqatThresholds as BandThresholds | null) ?? null, nitaqatActivity: s.nitaqatActivity, salaryDueDay: s.salaryDueDay,
      molEstablishmentId: s.molEstablishmentId, alertWebhookUrl: s.alertWebhookUrl, bankOpeningBalance: Number(s.bankOpeningBalance), bankBalanceAt: s.bankBalanceAt,
    };
  }
  async updateSettings(tenantId: string, patch: Partial<SettingsRecord>) {
    const data: Prisma.TenantSettingsUncheckedUpdateInput = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      if (k === "bankOpeningBalance") data.bankOpeningBalance = BigInt(v as number);
      else if (k === "nitaqatThresholds") data.nitaqatThresholds = v === null ? Prisma.JsonNull : (v as Prisma.InputJsonValue);
      else (data as Record<string, unknown>)[k] = v;
    }
    await this.t(tenantId, (tx) => tx.tenantSettings.upsert({ where: { tenantId }, create: { tenantId, ...(data as object) } as Prisma.TenantSettingsUncheckedCreateInput, update: data }));
    return this.getSettings(tenantId);
  }

  async listEmployees(tenantId: string, includeTerminated: boolean) {
    const rows = await this.t(tenantId, (tx) => tx.employee.findMany({ where: { tenantId, ...(includeTerminated ? {} : { terminatedAt: null }) }, orderBy: { createdAt: "asc" } }));
    return rows.map(toEmployee);
  }
  async getEmployee(tenantId: string, id: string) {
    const e = await this.t(tenantId, (tx) => tx.employee.findFirst({ where: { id, tenantId } }));
    return e ? toEmployee(e) : null;
  }
  async createEmployee(tenantId: string, d: EmployeeData) {
    const e = await this.t(tenantId, (tx) => tx.employee.create({ data: { ...(empData(d) as object), tenantId } as Prisma.EmployeeUncheckedCreateInput }));
    return toEmployee(e);
  }
  async updateEmployee(tenantId: string, id: string, patch: Partial<EmployeeData>) {
    return this.t(tenantId, async (tx) => {
      const r = await tx.employee.updateMany({ where: { id, tenantId }, data: empData(patch) });
      if (r.count === 0) return null;
      return toEmployee(await tx.employee.findUniqueOrThrow({ where: { id } }));
    });
  }

  async listPurchases(tenantId: string, from: Date, to: Date) {
    const rows = await this.t(tenantId, (tx) => tx.purchase.findMany({ where: { tenantId, issueDate: { gte: from, lt: to } }, orderBy: { issueDate: "desc" } }));
    return rows.map((p) => ({ id: p.id, supplierName: p.supplierName, supplierVatNumber: p.supplierVatNumber, invoiceNumber: p.invoiceNumber, issueDate: p.issueDate, type: p.type, category: p.category, netAmount: Number(p.netAmount), vatAmount: Number(p.vatAmount), deductible: p.deductible, source: p.source as PurchaseData["source"] }));
  }
  async createPurchase(tenantId: string, d: PurchaseData) {
    const p = await this.t(tenantId, (tx) => tx.purchase.create({ data: { ...d, tenantId, netAmount: BigInt(d.netAmount), vatAmount: BigInt(d.vatAmount) } }));
    return { ...d, id: p.id };
  }
  async deletePurchase(tenantId: string, id: string) {
    const r = await this.t(tenantId, (tx) => tx.purchase.deleteMany({ where: { id, tenantId } }));
    return r.count > 0;
  }

  async listSalesLines(tenantId: string, from: Date, to: Date): Promise<SalesLine[]> {
    const rows = await this.t(tenantId, (tx) => tx.invoiceLine.findMany({
      where: { tenantId, invoice: { issuedAt: { gte: from, lt: to }, status: { not: "REJECTED" } } },
      select: { category: true, exemptionReasonCode: true, netAmount: true, vatAmount: true, invoice: { select: { kind: true } } },
    }));
    return rows.map((l) => ({ kind: l.invoice.kind, category: l.category, exemptionReasonCode: l.exemptionReasonCode, netAmount: Number(l.netAmount), vatAmount: Number(l.vatAmount) }));
  }
  async listInvoicesForReview(tenantId: string, since: Date): Promise<InvoiceForReview[]> {
    const rows = await this.t(tenantId, (tx) => tx.invoice.findMany({
      where: { tenantId, issuedAt: { gte: since } }, orderBy: { issuedAt: "asc" }, take: 5_000,
      include: { customer: { select: { registrationName: true, vatNumber: true } }, lines: { select: { netAmount: true, vatAmount: true, vatRateBp: true, category: true } } },
    }));
    return rows.map((i) => ({
      id: i.id, number: i.number, profile: i.profile, kind: i.kind, status: i.status, issuedAt: i.issuedAt, customerName: i.customer?.registrationName ?? null,
      customerVatNumber: i.customer?.vatNumber ?? null, billingReference: i.billingReference, totalExclVat: Number(i.totalExclVat), totalVat: Number(i.totalVat),
      lines: i.lines.map((l) => ({ netAmount: Number(l.netAmount), vatAmount: Number(l.vatAmount), vatRateBp: l.vatRateBp, category: l.category })),
    }));
  }
  async listOpenReceivables(tenantId: string) {
    const rows = await this.t(tenantId, (tx) => tx.$queryRaw<{ id: string; number: string; issuedAt: Date; totalInclVat: bigint; amountPaid: bigint; customerName: string | null }[]>`
      SELECT i.id, i.number, i."issuedAt", i."totalInclVat", i."amountPaid", c."registrationName" AS "customerName"
      FROM invoices i LEFT JOIN customers c ON c.id = i."customerId"
      WHERE i."tenantId" = ${tenantId}::uuid AND i.kind = 'invoice' AND i.status <> 'REJECTED' AND i."totalInclVat" > i."amountPaid"
      ORDER BY i."issuedAt" ASC LIMIT 2000`);
    return rows.map((r) => ({ ...r, totalInclVat: Number(r.totalInclVat), amountPaid: Number(r.amountPaid) }));
  }

  async getPayrollRun(tenantId: string, id: string) {
    const r = await this.t(tenantId, (tx) => tx.payrollRun.findFirst({ where: { id, tenantId }, include: { items: true } }));
    return r ? toRun(r) : null;
  }
  async listPayrollRuns(tenantId: string) {
    const rows = await this.t(tenantId, (tx) => tx.payrollRun.findMany({ where: { tenantId }, orderBy: { period: "desc" }, include: { items: true }, take: 36 }));
    return rows.map(toRun);
  }
  async createPayrollRun(tenantId: string, period: string, items: PayrollItemData[]) {
    try {
      const r = await this.t(tenantId, (tx) => tx.payrollRun.create({
        data: {
          tenantId, period,
          items: { create: items.map((i) => ({ tenantId, employeeId: i.employeeId, fullName: i.fullName, idNumber: i.idNumber, iban: i.iban, basic: BigInt(i.basic), housing: BigInt(i.housing), otherAllowances: BigInt(i.otherAllowances), deductions: BigInt(i.deductions), net: BigInt(i.net) })) },
        },
        include: { items: true },
      }));
      return toRun(r);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new Error("UNIQUE:period");
      throw e;
    }
  }
  async setPayrollStatus(tenantId: string, id: string, status: PayrollRunRecord["status"], paidAt: Date | null) {
    return this.t(tenantId, async (tx) => {
      const r = await tx.payrollRun.updateMany({ where: { id, tenantId }, data: { status, paidAt } });
      if (!r.count) return null;
      return toRun(await tx.payrollRun.findUniqueOrThrow({ where: { id }, include: { items: true } }));
    });
  }

  async listLicenses(tenantId: string) {
    return this.t(tenantId, (tx) => tx.license.findMany({ where: { tenantId }, orderBy: { expiresAt: "asc" }, select: { id: true, type: true, name: true, number: true, issuer: true, expiresAt: true, notes: true } }));
  }
  async createLicense(tenantId: string, d: LicenseData) {
    const l = await this.t(tenantId, (tx) => tx.license.create({ data: { ...d, tenantId } }));
    return { ...d, id: l.id };
  }
  async updateLicense(tenantId: string, id: string, patch: Partial<LicenseData>) {
    return this.t(tenantId, async (tx) => {
      const r = await tx.license.updateMany({ where: { id, tenantId }, data: patch });
      if (!r.count) return null;
      return tx.license.findUniqueOrThrow({ where: { id }, select: { id: true, type: true, name: true, number: true, issuer: true, expiresAt: true, notes: true } });
    });
  }
  async deleteLicense(tenantId: string, id: string) {
    const r = await this.t(tenantId, (tx) => tx.license.deleteMany({ where: { id, tenantId } }));
    return r.count > 0;
  }

  async listWhtPayments(tenantId: string, from: Date, to: Date) {
    const rows = await this.t(tenantId, (tx) => tx.whtPayment.findMany({ where: { tenantId, paidAt: { gte: from, lt: to } }, orderBy: { paidAt: "asc" } }));
    return rows.map((w) => ({ id: w.id, payeeName: w.payeeName, country: w.country, type: w.type, relatedParty: w.relatedParty, treatyRateBp: w.treatyRateBp, amount: Number(w.amount), tax: Number(w.tax), paidAt: w.paidAt }));
  }
  async createWhtPayment(tenantId: string, d: WhtPaymentData) {
    const w = await this.t(tenantId, (tx) => tx.whtPayment.create({ data: { ...d, tenantId, amount: BigInt(d.amount), tax: BigInt(d.tax) } }));
    return { ...d, id: w.id };
  }

  async importBankTransactions(tenantId: string, rows: BankTxData[]) {
    if (!rows.length) return 0;
    const r = await this.t(tenantId, (tx) => tx.bankTransaction.createMany({ data: rows.map((x) => ({ ...x, tenantId, amount: BigInt(x.amount) })), skipDuplicates: true }));
    return r.count;
  }
  async listBankTransactions(tenantId: string, limit: number) {
    const rows = await this.t(tenantId, (tx) => tx.bankTransaction.findMany({ where: { tenantId }, orderBy: { bookedAt: "desc" }, take: limit }));
    return rows.map((b) => ({ id: b.id, bookedAt: b.bookedAt, amount: Number(b.amount), description: b.description, reference: b.reference, externalId: b.externalId, source: b.source as BankTxData["source"], matchedInvoiceId: b.matchedInvoiceId }));
  }
  async matchBankTransaction(tenantId: string, txId: string, invoiceId: string) {
    const r = await this.t(tenantId, (tx) => tx.bankTransaction.updateMany({ where: { id: txId, tenantId }, data: { matchedInvoiceId: invoiceId } }));
    if (!r.count) throw new Error("NOT_FOUND");
  }

  async setComplianceRequestId(tenantId: string, egsId: string, requestId: string) {
    const r = await this.t(tenantId, (tx) => tx.egsUnit.updateMany({ where: { id: egsId, tenantId }, data: { complianceRequestId: requestId } }));
    if (!r.count) throw new Error("NOT_FOUND");
  }
  async getComplianceRequestId(tenantId: string, egsId: string) {
    const e = await this.t(tenantId, (tx) => tx.egsUnit.findFirst({ where: { id: egsId, tenantId }, select: { complianceRequestId: true } }));
    return e?.complianceRequestId ?? null;
  }

  async listInvoicesDueForRetry(now: Date, limit: number) {
    // Back-off: 1, 2, 4 … 60 minutes after the last attempt (or issuance). / تأخير متزايد.
    return this.system.$queryRaw<{ tenantId: string; invoiceId: string }[]>`
      SELECT "tenantId", id AS "invoiceId" FROM invoices
      WHERE status = 'PENDING_RETRY' AND "retryCount" < ${MAX_RETRIES}
        AND COALESCE("lastRetryAt", "issuedAt") <= ${now}::timestamp - (LEAST(60, power(2, LEAST("retryCount", 6))) * interval '1 minute')
      ORDER BY "issuedAt" ASC LIMIT ${limit}`;
  }
  async getSubmission(tenantId: string, invoiceId: string) {
    const i = await this.t(tenantId, (tx) => tx.invoice.findFirst({ where: { id: invoiceId, tenantId }, include: { egsUnit: true } }));
    if (!i) return null;
    const e = i.egsUnit;
    const egs: EgsRecord = { id: e.id, name: e.name, environment: e.environment, status: e.status, certificate: e.certificate, privateKeyEnc: e.privateKeyEnc, csidSecretEnc: e.csidSecretEnc };
    return { id: i.id, uuid: i.uuid, invoiceHash: i.invoiceHash, xml: i.xml, profile: i.profile, status: i.status, retryCount: i.retryCount, issuedAt: i.issuedAt, egs };
  }
  async recordRetry(tenantId: string, invoiceId: string, status: InvoiceStatus, response: unknown, now: Date, clearedXml?: string) {
    await this.t(tenantId, (tx) => tx.invoice.update({
      where: { id: invoiceId },
      data: { status, zatcaResponse: (response ?? Prisma.JsonNull) as Prisma.InputJsonValue, retryCount: { increment: 1 }, lastRetryAt: now, submittedAt: now, ...(clearedXml ? { xml: clearedXml } : {}) },
    }));
  }
  async listTenantIds() {
    const rows = await this.system.tenant.findMany({ select: { id: true } });
    return rows.map((r) => r.id);
  }
}
