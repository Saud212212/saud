import { randomUUID } from "node:crypto";
import type { SalesLine } from "@autocomply/compliance-core";
import type { InvoiceForReview } from "@autocomply/ai";
import { strip, type MemoryStore } from "./memory.js";
import {
  DEFAULT_SETTINGS, MAX_RETRIES, retryBackoffMs, type AddonOrderRecord, type AddonStatus, type ApiKeyRecord, type StoreConnectionRecord, type StoreOrderRecord, type StoreOrderStatus, type BankTxData, type BankTxRecord, type EmployeeData, type EmployeeRecord,
  type LicenseData, type LicenseRecord, type ModulesStore, type PayrollItemData, type PayrollRunRecord, type PurchaseData,
  type PurchaseRecord, type SettingsRecord, type SubmissionRecord, type WhtPaymentData, type WhtPaymentRecord,
} from "./modules-types.js";
import type { InvoiceStatus } from "./types.js";

type Owned<T> = T & { tenantId: string };

/**
 * In-memory modules store for tests and demos; shares invoices with the core MemoryStore.
 * تخزين مؤقت لوحدات الامتثال للاختبارات فقط.
 */
export class MemoryModulesStore implements ModulesStore {
  settings = new Map<string, SettingsRecord>();
  employees = new Map<string, Owned<EmployeeRecord>>();
  purchases = new Map<string, Owned<PurchaseRecord>>();
  runs = new Map<string, Owned<PayrollRunRecord>>();
  licenses = new Map<string, Owned<LicenseRecord>>();
  wht = new Map<string, Owned<WhtPaymentRecord>>();
  bank = new Map<string, Owned<BankTxRecord>>();
  complianceIds = new Map<string, string>();
  apiKeys = new Map<string, Owned<ApiKeyRecord> & { keyHash: string }>();
  addonOrders = new Map<string, AddonOrderRecord>();
  archived = new Map<string, { key: string; at: Date }>();
  storeConns = new Map<string, StoreConnectionRecord & { tenantId: string; secretEnc: string }>();
  storeOrders = new Map<string, StoreOrderRecord & { tenantId: string }>();

  constructor(private readonly core: MemoryStore) {}

  private mine<T>(map: Map<string, Owned<T>>, tenantId: string): Owned<T>[] {
    return [...map.values()].filter((v) => v.tenantId === tenantId);
  }
  private static clean<T extends { tenantId: string }>(v: T): Omit<T, "tenantId"> {
    const { tenantId: _t, ...rest } = v;
    return rest;
  }

  async createAddonOrder(t: string, o: { userId: string | null; product: string; sku: string; quantity: number; unitPrice: number; amount: number; details: Record<string, unknown> }) {
    const rec: AddonOrderRecord = { id: randomUUID(), tenantId: t, ...o, status: "PENDING", result: null, opsNote: null, paidAt: null, fulfilledAt: null, createdAt: new Date() };
    this.addonOrders.set(rec.id, rec);
    return { ...rec };
  }
  async getAddonOrder(t: string, id: string) { const o = this.addonOrders.get(id); return o && o.tenantId === t ? { ...o } : null; }
  async listAddonOrders(t: string) {
    return [...this.addonOrders.values()].filter((o) => o.tenantId === t).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((o) => ({ ...o }));
  }
  async markAddonPaid(t: string, id: string, _providerPaymentId: string, at: Date) {
    const o = this.addonOrders.get(id);
    if (!o || o.tenantId !== t || o.status !== "PENDING") return false;
    o.status = "PAID";
    o.paidAt = at;
    return true;
  }
  async updateAddonOrder(t: string, id: string, patch: { status?: AddonStatus; result?: unknown; fulfilledAt?: Date }) {
    const o = this.addonOrders.get(id);
    if (o && o.tenantId === t) Object.assign(o, patch);
  }
  async listAddonOrdersForOps(product: string, statuses: AddonStatus[]) {
    return [...this.addonOrders.values()].filter((o) => o.product === product && statuses.includes(o.status))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((o) => ({ ...o }));
  }
  async opsUpdateAddonOrder(id: string, patch: { status: AddonStatus; opsNote: string | null; fulfilledAt?: Date }) {
    const o = this.addonOrders.get(id);
    if (!o) return null;
    Object.assign(o, patch);
    return { ...o };
  }

  async listUnarchivedInvoices(limit: number) {
    return [...this.core.invoices.values()]
      .filter((i) => (i.status === "CLEARED" || i.status === "REPORTED") && !this.archived.has(i.id))
      .sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime()).slice(0, limit)
      .map((i) => ({ id: i.id, tenantId: i.tenantId, number: i.number, uuid: i.uuid, issuedAt: i.issuedAt, xml: i.xml }));
  }
  async markInvoiceArchived(id: string, key: string, at: Date) { this.archived.set(id, { key, at }); }
  async archiveBacklog(t: string) {
    const final = [...this.core.invoices.values()].filter((i) => i.tenantId === t && (i.status === "CLEARED" || i.status === "REPORTED"));
    const archived = final.filter((i) => this.archived.has(i.id)).length;
    return { archived, pending: final.length - archived };
  }
  async listInvoicesForExport(t: string, from: Date, to: Date, limit: number) {
    return [...this.core.invoices.values()]
      .filter((i) => i.tenantId === t && i.issuedAt >= from && i.issuedAt < to)
      .sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime()).slice(0, limit)
      .map((i) => ({
        number: i.number, uuid: i.uuid, issuedAt: i.issuedAt, profile: i.profile, kind: i.kind, status: i.status, customerName: i.customerName,
        billingReference: i.billingReference, totalExclVat: i.totalExclVat, totalVat: i.totalVat, totalInclVat: i.totalInclVat, amountPaid: i.amountPaid, xml: i.xml,
      }));
  }

  async createStoreConnection(t: string, c: { platform: "salla" | "zid"; name: string; externalStoreId: string | null; secretEnc: string }) {
    const rec = { id: randomUUID(), tenantId: t, ...c, lastEventAt: null, createdAt: new Date() };
    this.storeConns.set(rec.id, rec);
    const { tenantId: _t, secretEnc: _s, ...pub } = rec;
    return pub;
  }
  async listStoreConnections(t: string) {
    return [...this.storeConns.values()].filter((c) => c.tenantId === t).map(({ tenantId: _t, secretEnc: _s, ...pub }) => pub);
  }
  async deleteStoreConnection(t: string, id: string) {
    const c = this.storeConns.get(id);
    if (!c || c.tenantId !== t) return false;
    this.storeConns.delete(id);
    for (const [k, o] of this.storeOrders) if (o.connectionId === id) this.storeOrders.delete(k);
    return true;
  }
  async findStoreConnection(id: string) { const c = this.storeConns.get(id); return c ? { ...c } : null; }
  async touchStoreConnection(id: string, now: Date) { const c = this.storeConns.get(id); if (c) c.lastEventAt = now; }
  async claimStoreOrder(t: string, connectionId: string, externalOrderId: string) {
    const key = `${connectionId}:${externalOrderId}`;
    const o = this.storeOrders.get(key);
    if (!o) {
      this.storeOrders.set(key, { id: randomUUID(), tenantId: t, connectionId, externalOrderId, orderNumber: null, status: "PROCESSING", reason: null, invoiceId: null, updatedAt: new Date() });
      return true;
    }
    if (o.status !== "WAITING" && o.status !== "FAILED") return false;
    o.status = "PROCESSING";
    o.updatedAt = new Date();
    return true;
  }
  async finishStoreOrder(t: string, connectionId: string, externalOrderId: string, r: { status: Exclude<StoreOrderStatus, "PROCESSING">; reason: string | null; invoiceId: string | null; orderNumber: string | null }) {
    const o = this.storeOrders.get(`${connectionId}:${externalOrderId}`);
    if (o && o.tenantId === t) Object.assign(o, r, { updatedAt: new Date() });
  }
  async flagStoreOrder(t: string, connectionId: string, externalOrderId: string, reason: string) {
    const key = `${connectionId}:${externalOrderId}`;
    const o = this.storeOrders.get(key);
    if (!o) {
      const rec = { id: randomUUID(), tenantId: t, connectionId, externalOrderId, orderNumber: null, status: "REVIEW" as const, reason, invoiceId: null, updatedAt: new Date() };
      this.storeOrders.set(key, rec);
      const { tenantId: _t, ...pub } = rec;
      return pub;
    }
    if (o.tenantId !== t) return null;
    o.status = "REVIEW";
    o.reason = reason;
    o.updatedAt = new Date();
    const { tenantId: _t, ...pub } = o;
    return pub;
  }
  async listStoreOrders(t: string, connectionId: string, limit: number) {
    return [...this.storeOrders.values()].filter((o) => o.tenantId === t && o.connectionId === connectionId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, limit).map(({ tenantId: _t, ...pub }) => pub);
  }

  async createApiKey(t: string, k: { name: string; prefix: string; keyHash: string; createdBy: string | null }) {
    const rec = { id: randomUUID(), tenantId: t, name: k.name, prefix: k.prefix, keyHash: k.keyHash, lastUsedAt: null, revokedAt: null, createdAt: new Date() };
    this.apiKeys.set(rec.id, rec);
    const { tenantId: _t, keyHash: _h, ...pub } = rec;
    return pub;
  }
  async listApiKeys(t: string) {
    return [...this.apiKeys.values()].filter((k) => k.tenantId === t).map(({ tenantId: _t, keyHash: _h, ...pub }) => pub);
  }
  async revokeApiKey(t: string, id: string, now: Date) {
    const k = this.apiKeys.get(id);
    if (!k || k.tenantId !== t || k.revokedAt) return false;
    k.revokedAt = now;
    return true;
  }
  async findApiKey(keyHash: string) {
    const k = [...this.apiKeys.values()].find((x) => x.keyHash === keyHash);
    return k ? { id: k.id, tenantId: k.tenantId, revokedAt: k.revokedAt } : null;
  }
  async touchApiKey(id: string, now: Date) { const k = this.apiKeys.get(id); if (k) k.lastUsedAt = now; }

  async getInvoiceDetail(t: string, id: string) {
    const i = this.core.invoices.get(id);
    if (!i || i.tenantId !== t) return null;
    return {
      id, billingReference: i.billingReference, noteReason: null,
      customer: i.customerName ? { registrationName: i.customerName, vatNumber: i.customerVatNumber } : null,
      lines: i.lines.map((l) => ({ name: l.name, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, category: l.category, vatRateBp: l.vatRateBp, netAmount: l.netAmount, vatAmount: l.vatAmount })),
    };
  }

  async getSettings(t: string) { return { ...DEFAULT_SETTINGS, ...this.settings.get(t) }; }
  async updateSettings(t: string, patch: Partial<SettingsRecord>) {
    const next = { ...(await this.getSettings(t)), ...patch };
    this.settings.set(t, next);
    return next;
  }

  async listEmployees(t: string, includeTerminated: boolean) {
    return this.mine(this.employees, t).filter((e) => includeTerminated || !e.terminatedAt).map(MemoryModulesStore.clean);
  }
  async getEmployee(t: string, id: string) { const e = this.employees.get(id); return e && e.tenantId === t ? MemoryModulesStore.clean(e) : null; }
  async createEmployee(t: string, data: EmployeeData) {
    const rec = { ...data, id: randomUUID(), tenantId: t };
    this.employees.set(rec.id, rec);
    return MemoryModulesStore.clean(rec);
  }
  async updateEmployee(t: string, id: string, patch: Partial<EmployeeData>) {
    const e = this.employees.get(id);
    if (!e || e.tenantId !== t) return null;
    Object.assign(e, patch);
    return MemoryModulesStore.clean(e);
  }

  async listPurchases(t: string, from: Date, to: Date) {
    return this.mine(this.purchases, t).filter((p) => p.issueDate >= from && p.issueDate < to).map(MemoryModulesStore.clean);
  }
  async createPurchase(t: string, data: PurchaseData) {
    const rec = { ...data, id: randomUUID(), tenantId: t };
    this.purchases.set(rec.id, rec);
    return MemoryModulesStore.clean(rec);
  }
  async deletePurchase(t: string, id: string) {
    const p = this.purchases.get(id);
    if (!p || p.tenantId !== t) return false;
    return this.purchases.delete(id);
  }

  private invoicesOf(t: string) { return [...this.core.invoices.values()].filter((i) => i.tenantId === t); }

  async listSalesLines(t: string, from: Date, to: Date): Promise<SalesLine[]> {
    return this.invoicesOf(t)
      .filter((i) => i.issuedAt >= from && i.issuedAt < to && i.status !== "REJECTED")
      .flatMap((i) => i.lines.map((l) => ({ kind: i.kind, category: l.category, exemptionReasonCode: l.exemptionReasonCode, netAmount: l.netAmount, vatAmount: l.vatAmount })));
  }
  async listInvoicesForReview(t: string, since: Date): Promise<InvoiceForReview[]> {
    return this.invoicesOf(t).filter((i) => i.issuedAt >= since).map((i) => ({
      id: i.id, number: i.number, profile: i.profile, kind: i.kind, status: i.status, issuedAt: i.issuedAt, customerName: i.customerName,
      customerVatNumber: i.customerVatNumber, billingReference: i.billingReference, totalExclVat: i.totalExclVat, totalVat: i.totalVat,
      lines: i.lines.map((l) => ({ netAmount: l.netAmount, vatAmount: l.vatAmount, vatRateBp: l.vatRateBp, category: l.category })),
    }));
  }
  async listOpenReceivables(t: string) {
    return this.invoicesOf(t)
      .filter((i) => i.kind === "invoice" && i.status !== "REJECTED" && i.totalInclVat > i.amountPaid)
      .map((i) => ({ id: i.id, number: i.number, issuedAt: i.issuedAt, totalInclVat: i.totalInclVat, amountPaid: i.amountPaid, customerName: i.customerName }));
  }

  async getPayrollRun(t: string, id: string) { const r = this.runs.get(id); return r && r.tenantId === t ? MemoryModulesStore.clean(r) : null; }
  async listPayrollRuns(t: string) { return this.mine(this.runs, t).sort((a, b) => b.period.localeCompare(a.period)).map(MemoryModulesStore.clean); }
  async createPayrollRun(t: string, period: string, items: PayrollItemData[]) {
    if (this.mine(this.runs, t).some((r) => r.period === period)) throw new Error("UNIQUE:period");
    const rec = { id: randomUUID(), tenantId: t, period, status: "DRAFT" as const, paidAt: null, createdAt: new Date(), items };
    this.runs.set(rec.id, rec);
    return MemoryModulesStore.clean(rec);
  }
  async setPayrollStatus(t: string, id: string, status: PayrollRunRecord["status"], paidAt: Date | null) {
    const r = this.runs.get(id);
    if (!r || r.tenantId !== t) return null;
    r.status = status;
    r.paidAt = paidAt;
    return MemoryModulesStore.clean(r);
  }

  async listLicenses(t: string) { return this.mine(this.licenses, t).map(MemoryModulesStore.clean); }
  async createLicense(t: string, data: LicenseData) {
    const rec = { ...data, id: randomUUID(), tenantId: t };
    this.licenses.set(rec.id, rec);
    return MemoryModulesStore.clean(rec);
  }
  async updateLicense(t: string, id: string, patch: Partial<LicenseData>) {
    const l = this.licenses.get(id);
    if (!l || l.tenantId !== t) return null;
    Object.assign(l, patch);
    return MemoryModulesStore.clean(l);
  }
  async deleteLicense(t: string, id: string) {
    const l = this.licenses.get(id);
    if (!l || l.tenantId !== t) return false;
    return this.licenses.delete(id);
  }

  async listWhtPayments(t: string, from: Date, to: Date) {
    return this.mine(this.wht, t).filter((w) => w.paidAt >= from && w.paidAt < to).map(MemoryModulesStore.clean);
  }
  async createWhtPayment(t: string, data: WhtPaymentData) {
    const rec = { ...data, id: randomUUID(), tenantId: t };
    this.wht.set(rec.id, rec);
    return MemoryModulesStore.clean(rec);
  }

  async importBankTransactions(t: string, rows: BankTxData[]) {
    const seen = new Set(this.mine(this.bank, t).map((b) => b.externalId));
    let n = 0;
    for (const r of rows) {
      if (seen.has(r.externalId)) continue;
      seen.add(r.externalId);
      const rec = { ...r, id: randomUUID(), tenantId: t, matchedInvoiceId: null };
      this.bank.set(rec.id, rec);
      n++;
    }
    return n;
  }
  async listBankTransactions(t: string, limit: number) {
    return this.mine(this.bank, t).sort((a, b) => b.bookedAt.getTime() - a.bookedAt.getTime()).slice(0, limit).map(MemoryModulesStore.clean);
  }
  async matchBankTransaction(t: string, txId: string, invoiceId: string) {
    const b = this.bank.get(txId);
    if (!b || b.tenantId !== t) throw new Error("NOT_FOUND");
    b.matchedInvoiceId = invoiceId;
  }

  async setComplianceRequestId(t: string, egsId: string, requestId: string) {
    const e = this.core.egs.get(egsId);
    if (!e || e.tenantId !== t) throw new Error("NOT_FOUND");
    this.complianceIds.set(egsId, requestId);
  }
  async getComplianceRequestId(t: string, egsId: string) {
    const e = this.core.egs.get(egsId);
    return e && e.tenantId === t ? this.complianceIds.get(egsId) ?? null : null;
  }

  async listInvoicesDueForRetry(now: Date, limit: number) {
    return [...this.core.invoices.values()]
      .filter((i) => i.status === "PENDING_RETRY" && i.retryCount < MAX_RETRIES && now.getTime() - (i.lastRetryAt ?? i.issuedAt).getTime() >= retryBackoffMs(i.retryCount))
      .sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime())
      .slice(0, limit)
      .map((i) => ({ tenantId: i.tenantId, invoiceId: i.id }));
  }
  async getSubmission(t: string, id: string): Promise<SubmissionRecord | null> {
    const i = this.core.invoices.get(id);
    if (!i || i.tenantId !== t) return null;
    const e = this.core.egs.get(i.egsId);
    if (!e) return null;
    return { id: i.id, uuid: i.uuid, invoiceHash: i.invoiceHash, xml: i.xml, profile: i.profile, status: i.status, retryCount: i.retryCount, issuedAt: i.issuedAt, egs: strip(e) };
  }
  async recordRetry(t: string, id: string, status: InvoiceStatus, response: unknown, now: Date, clearedXml?: string) {
    const i = this.core.invoices.get(id);
    if (!i || i.tenantId !== t) throw new Error("NOT_FOUND");
    i.status = status;
    i.zatcaResponse = response;
    i.retryCount += 1;
    i.lastRetryAt = now;
    if (clearedXml) i.xml = clearedXml;
  }
  async listTenantIds() { return [...this.core.tenants.keys()]; }
}
