import { randomUUID } from "node:crypto";
import type { Role } from "@autocomply/auth";
import type {
  AuditEntry, ChainContext, DashboardStats, EgsRecord, InvoiceRecord, MonthlyTotal, InvoiceStatus, NewInvoiceData, PaymentInput,
  SessionRecord, SignupInput, Store, SubscriptionRecord, TenantRecord, UserRecord,
} from "./types.js";

export interface StoredInvoice extends InvoiceRecord {
  tenantId: string;
  egsId: string;
  xml: string;
  lines: NewInvoiceData["lines"];
  customerVatNumber: string | null;
  billingReference: string | null;
  retryCount: number;
  lastRetryAt: Date | null;
}

/**
 * In-memory Store for tests and local demos. Not for production.
 * تخزين مؤقت في الذاكرة للاختبارات فقط.
 */
export class MemoryStore implements Store {
  tenants = new Map<string, TenantRecord>();
  users = new Map<string, UserRecord>();
  private mfaState = new Map<string, { secretEnc: string | null; enabledAt: Date | null; lastStep: number | null; hashes: string[] }>();
  memberships: { tenantId: string; userId: string; role: Role }[] = [];
  sessions = new Map<string, SessionRecord>();
  subscriptions = new Map<string, SubscriptionRecord>();
  egs = new Map<string, EgsRecord & { tenantId: string; lastIcv: number; lastInvoiceHash: string }>();
  invoices = new Map<string, StoredInvoice>();
  payments = new Set<string>();
  webhooks = new Set<string>();
  audit: (AuditEntry & { tenantId: string; at: Date })[] = [];

  async createTenantWithOwner(input: SignupInput) {
    if ([...this.users.values()].some((u) => u.email === input.user.email)) throw new Error("UNIQUE:email");
    if ([...this.tenants.values()].some((t) => t.vatNumber === input.tenant.vatNumber)) throw new Error("UNIQUE:vatNumber");
    const tenantId = randomUUID();
    const userId = randomUUID();
    this.tenants.set(tenantId, { id: tenantId, ...input.tenant });
    this.users.set(userId, { id: userId, ...input.user });
    this.memberships.push({ tenantId, userId, role: "OWNER" });
    this.subscriptions.set(tenantId, input.subscription);
    const egsId = randomUUID();
    this.egs.set(egsId, {
      id: egsId, tenantId, name: "Main", environment: "sandbox", status: "PENDING_ONBOARDING", certificate: null,
      privateKeyEnc: null, csidSecretEnc: null, lastIcv: 0, lastInvoiceHash: input.initialInvoiceHash,
    });
    return { tenantId, userId };
  }
  async findUserByEmail(email: string) { return [...this.users.values()].find((u) => u.email === email) ?? null; }
  async getUser(id: string) { return this.users.get(id) ?? null; }
  private mfaOf(userId: string): { secretEnc: string | null; enabledAt: Date | null; lastStep: number | null; hashes: string[] } {
    const u = this.users.get(userId);
    if (!u) throw new Error("NOT_FOUND");
    const state = this.mfaState.get(userId) ?? { secretEnc: null, enabledAt: null, lastStep: null, hashes: [] };
    this.mfaState.set(userId, state);
    return state;
  }
  private syncMfa(userId: string) {
    const u = this.users.get(userId)!;
    const m = this.mfaOf(userId);
    u.mfa = { secretEnc: m.secretEnc, enabledAt: m.enabledAt, lastStep: m.lastStep, recoveryCodesLeft: m.hashes.length };
  }
  async setTotpSecret(userId: string, secretEnc: string | null) { const m = this.mfaOf(userId); m.secretEnc = secretEnc; m.enabledAt = null; m.lastStep = null; m.hashes = []; this.syncMfa(userId); }
  async enableTotp(userId: string, hashes: string[], at: Date) { const m = this.mfaOf(userId); m.enabledAt = at; m.hashes = [...hashes]; this.syncMfa(userId); }
  async disableTotp(userId: string) { const m = this.mfaOf(userId); m.secretEnc = null; m.enabledAt = null; m.lastStep = null; m.hashes = []; this.syncMfa(userId); }
  async claimTotpStep(userId: string, step: number) {
    const m = this.mfaOf(userId);
    if (m.lastStep !== null && step <= m.lastStep) return false;
    m.lastStep = step;
    this.syncMfa(userId);
    return true;
  }
  async consumeRecoveryCode(userId: string, hash: string) {
    const m = this.mfaOf(userId);
    const i = m.hashes.indexOf(hash);
    if (i < 0) return false;
    m.hashes.splice(i, 1);
    this.syncMfa(userId);
    return true;
  }
  async listMemberships(userId: string) {
    return this.memberships.filter((m) => m.userId === userId).map((m) => ({ tenantId: m.tenantId, role: m.role, tenantName: this.tenants.get(m.tenantId)?.legalNameAr ?? "" }));
  }
  async createSession(s: { userId: string; tenantId: string; tokenHash: string; expiresAt: Date }) {
    this.sessions.set(s.tokenHash, { userId: s.userId, tenantId: s.tenantId, expiresAt: s.expiresAt, revokedAt: null });
  }
  async findSession(h: string) { return this.sessions.get(h) ?? null; }
  async revokeSession(h: string) { const s = this.sessions.get(h); if (s && !s.revokedAt) s.revokedAt = new Date(); }
  async revokeAllSessions(userId: string) { for (const s of this.sessions.values()) if (s.userId === userId && !s.revokedAt) s.revokedAt = new Date(); }
  async claimWebhookEvent(id: string, provider: string) {
    const k = `${provider}:${id}`;
    if (this.webhooks.has(k)) return false;
    this.webhooks.add(k);
    return true;
  }

  async getTenant(id: string) { return this.tenants.get(id) ?? null; }
  async getMembershipRole(tenantId: string, userId: string) { return this.memberships.find((m) => m.tenantId === tenantId && m.userId === userId)?.role ?? null; }
  async getSubscription(tenantId: string) { return this.subscriptions.get(tenantId) ?? null; }
  async updateSubscription(tenantId: string, s: SubscriptionRecord) { this.subscriptions.set(tenantId, s); }
  async countInvoicesSince(tenantId: string, since: Date) { return [...this.invoices.values()].filter((i) => i.tenantId === tenantId && i.issuedAt >= since).length; }
  async getActiveEgs(tenantId: string) {
    const e = [...this.egs.values()].find((x) => x.tenantId === tenantId && (x.status === "ACTIVE" || x.status === "COMPLIANCE"));
    return e ? strip(e) : null;
  }
  async upsertEgs(tenantId: string, egs: Omit<EgsRecord, "id"> & { id?: string }) {
    const existing = egs.id ? this.egs.get(egs.id) : [...this.egs.values()].find((x) => x.tenantId === tenantId);
    if (existing && existing.tenantId !== tenantId) throw new Error("NOT_FOUND");
    const id = existing?.id ?? randomUUID();
    const next = { lastIcv: 0, lastInvoiceHash: "", ...existing, ...egs, id, tenantId };
    this.egs.set(id, next);
    return strip(next);
  }
  async issueInvoice(tenantId: string, egsId: string, build: (ctx: ChainContext) => NewInvoiceData) {
    const e = this.egs.get(egsId);
    if (!e || e.tenantId !== tenantId) throw new Error("NOT_FOUND");
    const data = build({ egs: strip(e), icv: e.lastIcv + 1, previousInvoiceHash: e.lastInvoiceHash });
    if ([...this.invoices.values()].some((i) => i.tenantId === tenantId && i.number === data.number)) throw new Error("UNIQUE:number");
    const rec: StoredInvoice = {
      id: randomUUID(), tenantId, egsId, xml: data.xml, lines: data.lines, customerVatNumber: data.customer?.vatNumber ?? null,
      billingReference: data.billingReference, retryCount: 0, lastRetryAt: null, number: data.number, uuid: data.uuid, profile: data.profile, kind: data.kind,
      status: "SIGNED", icv: data.icv, invoiceHash: data.invoiceHash, totalExclVat: data.totalExclVat, totalVat: data.totalVat,
      totalInclVat: data.totalInclVat, amountPaid: 0, issuedAt: data.issuedAt, customerName: data.customer?.registrationName ?? null,
      qr: data.qr, zatcaResponse: null,
    };
    this.invoices.set(rec.id, rec);
    e.lastIcv = data.icv;
    e.lastInvoiceHash = data.invoiceHash;
    return publicInvoice(rec);
  }
  async updateInvoiceSubmission(tenantId: string, id: string, status: InvoiceStatus, response: unknown, xml?: string) {
    const i = this.invoices.get(id);
    if (!i || i.tenantId !== tenantId) throw new Error("NOT_FOUND");
    i.status = status;
    i.zatcaResponse = response;
    if (xml) i.xml = xml;
  }
  async listInvoices(tenantId: string, limit: number, offset: number) {
    return [...this.invoices.values()].filter((i) => i.tenantId === tenantId).sort((a, b) => b.issuedAt.getTime() - a.issuedAt.getTime()).slice(offset, offset + limit).map(publicInvoice);
  }
  async getInvoice(tenantId: string, id: string) { const i = this.invoices.get(id); return i && i.tenantId === tenantId ? publicInvoice(i) : null; }
  async getInvoiceXml(tenantId: string, id: string) { const i = this.invoices.get(id); return i && i.tenantId === tenantId ? i.xml : null; }
  async recordInvoicePayment(tenantId: string, invoiceId: string, p: PaymentInput) {
    const k = `${p.provider}:${p.providerPaymentId}`;
    const i = this.invoices.get(invoiceId);
    if (!i || i.tenantId !== tenantId) throw new Error("NOT_FOUND");
    if (this.payments.has(k)) return false;
    this.payments.add(k);
    i.amountPaid += p.amount;
    return true;
  }
  async dashboard(tenantId: string, monthStart: Date): Promise<DashboardStats> {
    const all = [...this.invoices.values()].filter((i) => i.tenantId === tenantId);
    const month = all.filter((i) => i.issuedAt >= monthStart && i.status !== "REJECTED");
    const sign = (i: InvoiceRecord) => (i.kind === "credit_note" ? -1 : 1);
    return {
      invoicesThisMonth: month.length,
      revenueThisMonth: month.reduce((s, i) => s + sign(i) * i.totalExclVat, 0),
      vatThisMonth: month.reduce((s, i) => s + sign(i) * i.totalVat, 0),
      outstanding: all.filter((i) => i.kind === "invoice" && i.status !== "REJECTED").reduce((s, i) => s + Math.max(i.totalInclVat - i.amountPaid, 0), 0),
      rejected: all.filter((i) => i.status === "REJECTED").length,
      pendingRetry: all.filter((i) => i.status === "PENDING_RETRY").length,
    };
  }
  async monthlyTotals(tenantId: string, since: Date) {
    const by = new Map<string, MonthlyTotal>();
    for (const i of this.invoices.values()) {
      if (i.tenantId !== tenantId || i.issuedAt < since || i.status === "REJECTED") continue;
      const month = i.issuedAt.toISOString().slice(0, 7);
      const m = by.get(month) ?? { month, invoices: 0, sales: 0, vat: 0, collected: 0 };
      const sign = i.kind === "credit_note" ? -1 : 1;
      m.invoices += 1;
      m.sales += sign * i.totalExclVat;
      m.vat += sign * i.totalVat;
      m.collected += i.kind === "invoice" ? i.amountPaid : 0;
      by.set(month, m);
    }
    return [...by.values()].sort((a, b) => a.month.localeCompare(b.month));
  }
  async appendAudit(tenantId: string, e: AuditEntry) { this.audit.push({ ...e, tenantId, at: new Date() }); }
}

export function strip(e: EgsRecord): EgsRecord {
  return { id: e.id, name: e.name, environment: e.environment, status: e.status, certificate: e.certificate, privateKeyEnc: e.privateKeyEnc, csidSecretEnc: e.csidSecretEnc };
}

export function publicInvoice(i: StoredInvoice): InvoiceRecord {
  const { tenantId: _t, egsId: _e, xml: _x, lines: _l, customerVatNumber: _c, billingReference: _b, retryCount: _r, lastRetryAt: _a, ...rest } = i;
  return { ...rest };
}
